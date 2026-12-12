import type { TriageClassification } from "@/lib/validations/triage";

export type TriageStatus = "triaged" | "needs_human_review" | "failed";

export type AiLogStatus =
  | "success"
  | "invalid_response"
  | "provider_error"
  | "timeout"
  | "rate_limited"
  | "config_error";

/** Everything the persistence layer and the API response need for one ticket. */
export interface TriageExecution {
  status: TriageStatus;
  needsHumanCheck: boolean;
  classification: TriageClassification | null;
  provider: string;
  model: string;
  promptVersion: string;
  attempts: number;
  latencyMs: number;
  startedAt: string;
  completedAt: string;
  errorCode: string | null;
  logStatus: AiLogStatus;
}

export interface AiCallLogEntry {
  workspace_id: string;
  ticket_id: string;
  provider: string;
  model: string;
  prompt_version: string;
  status: AiLogStatus;
  started_at: string;
  completed_at: string;
  latency_ms: number;
  cost_usd: number | null;
  error_code: string | null;
}
