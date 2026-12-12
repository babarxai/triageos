import type { AiCallLogEntry, TriageExecution } from "./types";

export interface TicketTriageUpdate {
  category: string | null;
  urgency: string | null;
  team: string | null;
  confidence: number | null;
  triage_reason: string | null;
  needs_human_check: boolean;
  triaged_at: string | null;
  triage_model: string | null;
  triage_prompt_version: string;
  triage_status: "triaged" | "needs_human_review" | "failed";
  status: "triaged" | "in_review" | "awaiting_triage";
}

/**
 * Maps a triage outcome onto ticket columns.
 *
 * Ticket status semantics are preserved from Phase 1:
 * - `triaged`          successful, confident automation
 * - `in_review`        saved but a human must confirm (low confidence)
 * - `awaiting_triage`  automation failed; still unprocessed
 */
export function buildTicketTriageUpdate(
  execution: TriageExecution
): TicketTriageUpdate {
  const classification = execution.classification;

  if (execution.status === "triaged" && classification) {
    return {
      category: classification.category,
      urgency: classification.urgency,
      team: classification.team,
      confidence: classification.confidence,
      triage_reason: classification.reason,
      needs_human_check: false,
      triaged_at: execution.completedAt,
      triage_model: execution.model,
      triage_prompt_version: execution.promptVersion,
      triage_status: "triaged",
      status: "triaged",
    };
  }

  if (execution.status === "needs_human_review" && classification) {
    return {
      category: classification.category,
      urgency: classification.urgency,
      team: classification.team,
      confidence: classification.confidence,
      triage_reason: classification.reason,
      needs_human_check: true,
      triaged_at: execution.completedAt,
      triage_model: execution.model,
      triage_prompt_version: execution.promptVersion,
      triage_status: "needs_human_review",
      status: "in_review",
    };
  }

  return {
    category: null,
    urgency: null,
    team: null,
    confidence: null,
    triage_reason: null,
    needs_human_check: true,
    triaged_at: null,
    triage_model: execution.model,
    triage_prompt_version: execution.promptVersion,
    triage_status: "failed",
    status: "awaiting_triage",
  };
}

/** One row per provider call. No ticket content, no credentials, no cost guessing. */
export function toAiCallLogEntry(
  execution: TriageExecution,
  ids: { ticketId: string; workspaceId: string }
): AiCallLogEntry {
  return {
    workspace_id: ids.workspaceId,
    ticket_id: ids.ticketId,
    provider: execution.provider,
    model: execution.model,
    prompt_version: execution.promptVersion,
    status: execution.logStatus,
    started_at: execution.startedAt,
    completed_at: execution.completedAt,
    latency_ms: Math.max(0, Math.round(execution.latencyMs)),
    cost_usd: null,
    error_code: execution.errorCode,
  };
}
