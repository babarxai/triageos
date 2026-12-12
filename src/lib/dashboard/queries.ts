import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import {
  aggregateDashboardTickets,
  countDraftApprovals,
  dashboardRangeStartIso,
  type DashboardRange,
  type DashboardReplyRow,
  type DashboardTicketMetrics,
  type DashboardTicketRow,
  type DraftApprovalMetrics,
} from "@/lib/dashboard/aggregate";

export interface DashboardTriageSummary {
  triaged: number;
  awaiting: number;
  humanReview: number;
}

export interface DashboardAiCallRow {
  id: string;
  operation: string;
  provider: string;
  model: string;
  status: string;
  latency_ms: number;
  created_at: string;
  ticket_subject: string | null;
}

export interface DashboardData {
  configured: boolean;
  error: boolean;
  range: DashboardRange;
  nowMs: number;
  tickets: DashboardTicketMetrics;
  triage: DashboardTriageSummary;
  drafts: DraftApprovalMetrics;
  aiCalls: DashboardAiCallRow[];
  /** True when the workspace has no tickets and no drafts in this range. */
  empty: boolean;
}

const TICKET_COLUMNS = [
  "received_at",
  "triaged_at",
  "effective_category",
  "effective_urgency",
  "team",
  "status",
  "needs_human_check",
].join(", ");

const REPLY_COLUMNS = ["status", "draft_body", "final_body"].join(", ");

const AI_CALL_COLUMNS = [
  "id",
  "operation",
  "provider",
  "model",
  "status",
  "latency_ms",
  "created_at",
  "ticket:tickets(subject)",
].join(", ");

const MAX_TICKET_ROWS = 5_000;
const MAX_REPLY_ROWS = 2_000;
const RECENT_AI_LIMIT = 8;

function emptyTickets(range: DashboardRange, nowMs: number): DashboardTicketMetrics {
  return aggregateDashboardTickets([], range, nowMs);
}

function ticketSubject(value: unknown): string | null {
  if (!value) return null;
  const record = Array.isArray(value) ? value[0] : value;
  if (record && typeof record === "object" && "subject" in record) {
    const subject = (record as { subject?: unknown }).subject;
    return typeof subject === "string" && subject.trim() ? subject : null;
  }
  return null;
}

/**
 * Workspace-scoped dashboard read.
 *
 * All numbers come from rows the signed-in user can already see through RLS.
 * Nothing is estimated: when a query fails, `error` is true and the UI shows no
 * metrics rather than stale or invented values.
 */
export async function getDashboardData(
  workspaceId: string,
  range: DashboardRange,
  nowMs: number
): Promise<DashboardData> {
  const startIso = dashboardRangeStartIso(range, nowMs);
  const fallback: DashboardData = {
    configured: isSupabaseConfigured(),
    error: false,
    range,
    nowMs,
    tickets: emptyTickets(range, nowMs),
    triage: { triaged: 0, awaiting: 0, humanReview: 0 },
    drafts: { approved: 0, unchanged: 0, changed: 0, unchangedPercent: null },
    aiCalls: [],
    empty: true,
  };

  if (!isSupabaseConfigured()) {
    return { ...fallback, error: true };
  }

  const supabase = await createClient();

  let ticketQuery = supabase
    .from("ticket_queue_view")
    .select(TICKET_COLUMNS)
    .eq("workspace_id", workspaceId)
    .order("received_at", { ascending: false })
    .limit(MAX_TICKET_ROWS);

  let replyQuery = supabase
    .from("ticket_replies")
    .select(REPLY_COLUMNS)
    .eq("workspace_id", workspaceId)
    .limit(MAX_REPLY_ROWS);

  let aiQuery = supabase
    .from("ai_call_logs")
    .select(AI_CALL_COLUMNS)
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(RECENT_AI_LIMIT);

  if (startIso) {
    ticketQuery = ticketQuery.gte("received_at", startIso);
    replyQuery = replyQuery.gte("created_at", startIso);
    aiQuery = aiQuery.gte("created_at", startIso);
  }

  const [ticketsResult, repliesResult, aiResult] = await Promise.all([
    ticketQuery,
    replyQuery,
    aiQuery,
  ]);

  if (ticketsResult.error || repliesResult.error) {
    return { ...fallback, configured: true, error: true, range, nowMs };
  }

  const ticketRows = (ticketsResult.data ?? []) as unknown as DashboardTicketRow[];
  const replyRows = (repliesResult.data ?? []) as unknown as DashboardReplyRow[];

  const triaged = ticketRows.filter((row) => row.triaged_at !== null).length;
  const aiCalls =
    aiResult.error || !aiResult.data
      ? []
      : (aiResult.data as unknown as Array<Record<string, unknown>>).map((row) => ({
          id: String(row.id),
          operation: String(row.operation ?? "triage"),
          provider: String(row.provider ?? "—"),
          model: String(row.model ?? "—"),
          status: String(row.status ?? "—"),
          latency_ms: Number(row.latency_ms ?? 0),
          created_at: String(row.created_at),
          ticket_subject: ticketSubject(row.ticket),
        }));

  return {
    configured: true,
    error: false,
    range,
    nowMs,
    tickets: aggregateDashboardTickets(ticketRows, range, nowMs),
    triage: {
      triaged,
      awaiting: ticketRows.length - triaged,
      humanReview: ticketRows.filter((row) => row.needs_human_check).length,
    },
    drafts: countDraftApprovals(replyRows),
    aiCalls,
    empty: ticketRows.length === 0 && replyRows.length === 0,
  };
}
