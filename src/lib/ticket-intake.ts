import { createTicketSchema } from "./validations/ticket";
import type { AiCallLogEntry, TriageExecution } from "./triage/types";
import { TRIAGE_PROMPT_VERSION } from "./ai/prompts/triage-v1";
import {
  buildTriageApiPayload,
  type TriageApiPayload,
} from "./triage/response";

export interface TicketIntakeDeps {
  isConfigured: () => boolean;
  getUserAndWorkspace: () => Promise<{
    userId: string;
    workspaceId: string;
  } | null>;
  insertTicket: (payload: {
    workspace_id: string;
    subject: string;
    body: string;
    sender: string;
    received_at: string;
    source: string;
    status: string;
    created_by: string;
  }) => Promise<{ data: Record<string, unknown> | null; error: string | null }>;
  /**
   * Optional Phase 2 triage hooks. When omitted (legacy callers/tests) the
   * endpoint behaves exactly like Phase 1: the ticket is stored and queued.
   */
  triage?: {
    execute: (input: {
      ticketId: string;
      workspaceId: string;
      subject: string;
      body: string;
    }) => Promise<TriageExecution>;
    persist: (input: {
      ticketId: string;
      workspaceId: string;
      execution: TriageExecution;
    }) => Promise<{ error: string | null }>;
    log: (entry: AiCallLogEntry) => Promise<{ error: string | null }>;
  };
}

export interface TicketIntakeResult {
  status: number;
  body: Record<string, unknown>;
}

function failedExecution(errorCode: string): TriageExecution {
  const now = new Date().toISOString();
  return {
    status: "failed",
    needsHumanCheck: true,
    classification: null,
    provider: "unknown",
    model: "unknown",
    promptVersion: TRIAGE_PROMPT_VERSION,
    attempts: 0,
    latencyMs: 0,
    startedAt: now,
    completedAt: now,
    errorCode,
    logStatus: "provider_error",
  };
}

export async function processTicketIntake(
  rawBody: unknown,
  deps: TicketIntakeDeps
): Promise<TicketIntakeResult> {
  if (!deps.isConfigured()) {
    return {
      status: 503,
      body: {
        error: "Service Unavailable",
        message:
          "Supabase environment variables are not configured. Ticket intake requires a configured Supabase project.",
      },
    };
  }

  const parsed = createTicketSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "Validation Error",
        message: "Invalid ticket payload.",
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  const actor = await deps.getUserAndWorkspace();
  if (!actor) {
    return {
      status: 401,
      body: {
        error: "Unauthorized",
        message: "Authentication and a valid workspace profile are required.",
      },
    };
  }

  const receivedIso = new Date(parsed.data.receivedAt).toISOString();

  const { data, error } = await deps.insertTicket({
    workspace_id: actor.workspaceId,
    subject: parsed.data.subject,
    body: parsed.data.body,
    sender: parsed.data.sender,
    received_at: receivedIso,
    source: "manual",
    status: "awaiting_triage",
    created_by: actor.userId,
  });

  // The ticket must never be lost because AI failed, so the insert happens
  // before any provider call and its failure is the only hard failure here.
  if (error || !data) {
    return {
      status: 500,
      body: {
        error: "Database Error",
        message: error ?? "Failed to store ticket in database.",
      },
    };
  }

  const ticketId = typeof data.id === "string" ? data.id : String(data.id ?? "");

  if (!deps.triage || !ticketId) {
    return {
      status: 201,
      body: {
        ticket: data,
        triage: null,
        message: "Ticket created and queued for triage.",
      },
    };
  }

  let execution: TriageExecution;
  try {
    execution = await deps.triage.execute({
      ticketId,
      workspaceId: actor.workspaceId,
      subject: parsed.data.subject,
      body: parsed.data.body,
    });
  } catch {
    // The engine is designed not to throw; this is a last-resort guard so a
    // programming error cannot turn a saved ticket into a 500.
    execution = failedExecution("provider_error");
  }

  let storageStatus: "saved" | "failed" = "saved";
  try {
    const persisted = await deps.triage.persist({
      ticketId,
      workspaceId: actor.workspaceId,
      execution,
    });
    if (persisted.error) {
      storageStatus = "failed";
    }
  } catch {
    storageStatus = "failed";
  }

  // Every attempt is logged, including failures and config errors. A logging
  // failure must never change the API outcome.
  try {
    await deps.triage.log({
      workspace_id: actor.workspaceId,
      ticket_id: ticketId,
      provider: execution.provider,
      model: execution.model,
      prompt_version: execution.promptVersion,
      status: execution.logStatus,
      started_at: execution.startedAt,
      completed_at: execution.completedAt,
      latency_ms: Math.max(0, Math.round(execution.latencyMs)),
      cost_usd: null,
      error_code: execution.errorCode,
    });
  } catch {
    // Ignored on purpose (see above).
  }

  const triagePayload: TriageApiPayload = buildTriageApiPayload(execution, {
    storageStatus,
  });

  return {
    status: 201,
    body: {
      ticket: data,
      triage: triagePayload,
      message: triagePayload.message,
    },
  };
}
