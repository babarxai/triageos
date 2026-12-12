import { describeTriageFailure } from "@/lib/ai/errors";
import type { TriageExecution, TriageStatus } from "./types";

export interface TriageApiPayload {
  status: TriageStatus;
  category: string | null;
  urgency: string | null;
  team: string | null;
  confidence: number | null;
  reason: string | null;
  needsHumanCheck: boolean;
  errorCode: string | null;
  model: string;
  promptVersion: string;
  latencyMs: number;
  /** Whether the classification reached the database. */
  storageStatus: "saved" | "failed";
  message: string;
}

export interface TriageApiPayloadOptions {
  storageStatus: "saved" | "failed";
}

/**
 * Client-safe triage summary. Contains the validated classification and bounded
 * error codes only — never raw model output, provider messages, or stack traces.
 */
export function buildTriageApiPayload(
  execution: TriageExecution,
  options: TriageApiPayloadOptions
): TriageApiPayload {
  const classification = execution.classification;
  const storageFailed = options.storageStatus === "failed";

  let message: string;
  if (storageFailed) {
    message =
      "Ticket created, but the AI triage result could not be saved. The ticket requires human review.";
  } else if (execution.status === "triaged") {
    message = "Ticket created and triaged automatically.";
  } else if (execution.status === "needs_human_review") {
    message =
      "Ticket created. AI confidence was below the review threshold, so a human review is required.";
  } else {
    message = describeTriageFailure(execution.errorCode);
  }

  return {
    status: execution.status,
    category: classification?.category ?? null,
    urgency: classification?.urgency ?? null,
    team: classification?.team ?? null,
    confidence: classification?.confidence ?? null,
    reason: classification?.reason ?? null,
    needsHumanCheck: execution.needsHumanCheck || storageFailed,
    errorCode: execution.errorCode,
    model: execution.model,
    promptVersion: execution.promptVersion,
    latencyMs: execution.latencyMs,
    storageStatus: options.storageStatus,
    message,
  };
}
