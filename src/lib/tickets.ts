import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { QueueTicketRow } from "@/lib/queue/types";
import {
  buildQueueQueryPlan,
  queuePageCount,
  QUEUE_PAGE_SIZE,
  type QueueFilters,
} from "@/lib/queue/filters";

export type { QueueTicketRow } from "@/lib/queue/types";

const QUEUE_COLUMNS = [
  "id",
  "workspace_id",
  "subject",
  "body",
  "sender",
  "received_at",
  "source",
  "status",
  "created_by",
  "created_at",
  "updated_at",
  "ai_category",
  "ai_urgency",
  "team",
  "confidence",
  "triage_reason",
  "needs_human_check",
  "triaged_at",
  "triage_model",
  "triage_prompt_version",
  "triage_status",
  "effective_category",
  "effective_urgency",
  "urgency_rank",
].join(", ");

export interface TicketCorrectionRecord {
  id: string;
  field: string;
  original_value: string;
  corrected_value: string;
  created_at: string;
  agent_name: string | null;
}

export async function getAwaitingTriageCount(
  workspaceId: string
): Promise<number | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabase = await createClient();
  const { count, error } = await supabase
    .from("tickets")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .eq("status", "awaiting_triage");

  if (error) {
    return null;
  }

  return count ?? 0;
}

export interface QueuePageResult {
  rows: QueueTicketRow[];
  total: number;
  page: number;
  error: boolean;
}

/**
 * Workspace-scoped queue read. Filtering, urgency ordering, search and
 * pagination all run in Postgres through the Phase 3 view; RLS plus the view's
 * workspace predicate keep other workspaces out of the result.
 */
export async function getQueuePage(
  workspaceId: string,
  filters: QueueFilters
): Promise<QueuePageResult> {
  if (!isSupabaseConfigured()) {
    return { rows: [], total: 0, page: filters.page, error: true };
  }

  const supabase = await createClient();
  const plan = buildQueueQueryPlan(workspaceId, filters);

  async function run(range: { from: number; to: number }) {
    let query = supabase
      .from("ticket_queue_view")
      .select(QUEUE_COLUMNS, { count: "exact" });

    for (const [column, value] of Object.entries(plan.eq)) {
      query = query.eq(column, value);
    }
    if (plan.search) {
      query = query.or(plan.search);
    }
    for (const order of plan.order) {
      query = query.order(order.column, { ascending: order.ascending });
    }

    return query.range(range.from, range.to);
  }

  const first = await run(plan.range);
  if (first.error) {
    return { rows: [], total: 0, page: filters.page, error: true };
  }

  const total = first.count ?? 0;
  const maxPage = queuePageCount(total, QUEUE_PAGE_SIZE);
  let rows = (first.data ?? []) as unknown as QueueTicketRow[];
  let page = filters.page;

  // A stale ?page= link must not render an empty table while tickets exist.
  if (rows.length === 0 && total > 0 && page > maxPage) {
    page = maxPage;
    const offset = (page - 1) * QUEUE_PAGE_SIZE;
    const retried = await run({ from: offset, to: offset + QUEUE_PAGE_SIZE - 1 });
    if (retried.error) {
      return { rows: [], total: 0, page: filters.page, error: true };
    }
    rows = (retried.data ?? []) as unknown as QueueTicketRow[];
  }

  return { rows, total, page, error: false };
}

export async function getQueueTicket(ticketId: string): Promise<QueueTicketRow | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ticket_queue_view")
    .select(QUEUE_COLUMNS)
    .eq("id", ticketId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return data as unknown as QueueTicketRow;
}

function agentNameFrom(value: unknown): string | null {
  if (!value) return null;
  const record = Array.isArray(value) ? value[0] : value;
  if (record && typeof record === "object" && "full_name" in record) {
    const name = (record as { full_name?: unknown }).full_name;
    return typeof name === "string" && name.trim() ? name : null;
  }
  return null;
}

export async function getTicketCorrections(
  ticketId: string
): Promise<{ corrections: TicketCorrectionRecord[]; error: boolean }> {
  if (!isSupabaseConfigured()) {
    return { corrections: [], error: true };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ticket_corrections")
    .select(
      "id, field, original_value, corrected_value, created_at, agent:profiles(full_name)"
    )
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error || !data) {
    return { corrections: [], error: Boolean(error) };
  }

  const rows = data as unknown as Array<{
    id: string;
    field: string;
    original_value: string;
    corrected_value: string;
    created_at: string;
    agent: unknown;
  }>;

  return {
    corrections: rows.map((row) => ({
      id: row.id,
      field: row.field,
      original_value: row.original_value,
      corrected_value: row.corrected_value,
      created_at: row.created_at,
      agent_name: agentNameFrom(row.agent),
    })),
    error: false,
  };
}
