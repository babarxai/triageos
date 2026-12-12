import {
  correctionInputSchema,
  type CorrectionField,
} from "@/lib/validations/correction";

export const CORRECTION_ROLES = ["agent", "lead"] as const;

export interface CorrectionTicketSnapshot {
  id: string;
  workspaceId: string;
  /** Immutable Phase 2 prediction. */
  aiCategory: string | null;
  aiUrgency: string | null;
  /** AI value or the latest agent correction, whichever applies. */
  effectiveCategory: string | null;
  effectiveUrgency: string | null;
}

export interface CorrectionActor {
  userId: string;
  workspaceId: string;
  role: string;
}

export interface CorrectionInsert {
  workspace_id: string;
  ticket_id: string;
  agent_id: string;
  field: CorrectionField;
  /** The AI prediction, never the previously corrected value. */
  original_value: string;
  corrected_value: string;
}

export type CorrectionResolution =
  | { ok: true; rows: CorrectionInsert[] }
  | {
      ok: false;
      status: 400 | 403 | 409;
      code: "invalid_input" | "forbidden" | "missing_ai_prediction";
      message: string;
    };

export function canCorrectTickets(role: string): boolean {
  return (CORRECTION_ROLES as readonly string[]).includes(role);
}

/**
 * Builds the append-only correction rows for one request.
 *
 * Rules:
 *  - only workspace members with an agent/lead profile may correct;
 *  - the ticket must belong to the actor's workspace (RLS is the outer guard);
 *  - unchanged fields produce no row;
 *  - `original_value` is always the immutable AI prediction, so correcting twice
 *    keeps the original AI value on every history row;
 *  - a ticket whose AI classification is missing (failed triage) cannot be
 *    "corrected", because there is no original prediction to preserve.
 */
export function resolveCorrections(input: {
  ticket: CorrectionTicketSnapshot;
  actor: CorrectionActor;
  payload: unknown;
}): CorrectionResolution {
  const { ticket, actor } = input;

  if (!canCorrectTickets(actor.role)) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Your role cannot change ticket classifications.",
    };
  }

  if (ticket.workspaceId !== actor.workspaceId) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "This ticket does not belong to your workspace.",
    };
  }

  const parsed = correctionInputSchema.safeParse(input.payload);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "invalid_input",
      message: parsed.error.issues[0]?.message ?? "Invalid correction payload.",
    };
  }

  const changes: Array<{ field: CorrectionField; corrected: string; original: string | null }> = [];
  if (parsed.data.category !== undefined && parsed.data.category !== ticket.effectiveCategory) {
    changes.push({
      field: "category",
      corrected: parsed.data.category,
      original: ticket.aiCategory,
    });
  }
  if (parsed.data.urgency !== undefined && parsed.data.urgency !== ticket.effectiveUrgency) {
    changes.push({
      field: "urgency",
      corrected: parsed.data.urgency,
      original: ticket.aiUrgency,
    });
  }

  if (changes.length === 0) {
    return { ok: true, rows: [] };
  }

  if (changes.some((change) => change.original === null)) {
    return {
      ok: false,
      status: 409,
      code: "missing_ai_prediction",
      message:
        "This ticket has no AI classification yet, so there is no original prediction to keep.",
    };
  }

  return {
    ok: true,
    rows: changes.map((change) => ({
      workspace_id: ticket.workspaceId,
      ticket_id: ticket.id,
      agent_id: actor.userId,
      field: change.field,
      original_value: change.original as string,
      corrected_value: change.corrected,
    })),
  };
}
