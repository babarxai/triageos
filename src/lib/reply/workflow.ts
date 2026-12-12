import { canCorrectTickets } from "@/lib/corrections";
import {
  replyApproveInputSchema,
  replyEditInputSchema,
} from "@/lib/validations/reply";

export type ReplyStatus = "draft" | "approved" | "rejected";

export interface ReplyRecord {
  id: string;
  workspace_id: string;
  ticket_id: string;
  draft_body: string;
  final_body: string | null;
  status: ReplyStatus;
  grounded: boolean;
  ai_reason: string | null;
  missing_information: string[];
  model: string;
  prompt_version: string;
  source_document_ids: string[];
  created_by: string | null;
  approved_by: string | null;
  rejected_by: string | null;
  created_at: string;
  updated_at: string;
  approved_at: string | null;
  rejected_at: string | null;
}

export interface ReplyActor {
  userId: string;
  workspaceId: string;
  role: string;
}

export type WorkflowDecision<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 403 | 409; code: string; message: string };

export function canManageReplies(role: string): boolean {
  return canCorrectTickets(role);
}

export function resolveDraftEdit(input: {
  reply: Pick<ReplyRecord, "id" | "workspace_id" | "ticket_id" | "status">;
  ticketId: string;
  actor: ReplyActor;
  payload: unknown;
}): WorkflowDecision<{ final_body: string }> {
  const { reply, ticketId, actor, payload } = input;

  if (!canManageReplies(actor.role)) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Your role cannot edit ticket replies.",
    };
  }
  if (reply.workspace_id !== actor.workspaceId || reply.ticket_id !== ticketId) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "This reply does not belong to your workspace or ticket.",
    };
  }
  if (reply.status !== "draft") {
    return {
      ok: false,
      status: 409,
      code: "reply_already_finalized",
      message: `Cannot edit a reply that has already been ${reply.status}.`,
    };
  }

  const parsed = replyEditInputSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "invalid_input",
      message: parsed.error.issues[0]?.message ?? "Invalid reply text.",
    };
  }

  return { ok: true, value: { final_body: parsed.data.final_body } };
}

export function resolveReplyApproval(input: {
  reply: Pick<
    ReplyRecord,
    "id" | "workspace_id" | "ticket_id" | "status" | "draft_body" | "final_body"
  >;
  ticketId: string;
  actor: ReplyActor;
  payload: unknown;
}): WorkflowDecision<{ final_body: string }> {
  const { reply, ticketId, actor, payload } = input;

  if (!canManageReplies(actor.role)) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Your role cannot approve ticket replies.",
    };
  }
  if (reply.workspace_id !== actor.workspaceId || reply.ticket_id !== ticketId) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "This reply does not belong to your workspace or ticket.",
    };
  }
  if (reply.status === "approved") {
    return {
      ok: false,
      status: 409,
      code: "duplicate_approval",
      message: "This reply has already been approved.",
    };
  }
  if (reply.status === "rejected") {
    return {
      ok: false,
      status: 409,
      code: "already_rejected",
      message: "Rejected drafts cannot be approved. Generate a new draft instead.",
    };
  }

  const parsed = replyApproveInputSchema.safeParse(payload ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "invalid_input",
      message: parsed.error.issues[0]?.message ?? "Invalid approval payload.",
    };
  }

  const finalBody = (
    parsed.data.final_body ??
    reply.final_body ??
    reply.draft_body
  ).trim();

  if (!finalBody) {
    return {
      ok: false,
      status: 400,
      code: "empty_reply",
      message: "Cannot approve an empty reply.",
    };
  }

  return { ok: true, value: { final_body: finalBody } };
}

export function resolveReplyRejection(input: {
  reply: Pick<ReplyRecord, "id" | "workspace_id" | "ticket_id" | "status">;
  ticketId: string;
  actor: ReplyActor;
}): WorkflowDecision<{ status: "rejected" }> {
  const { reply, ticketId, actor } = input;

  if (!canManageReplies(actor.role)) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Your role cannot reject ticket replies.",
    };
  }
  if (reply.workspace_id !== actor.workspaceId || reply.ticket_id !== ticketId) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "This reply does not belong to your workspace or ticket.",
    };
  }
  if (reply.status === "approved") {
    return {
      ok: false,
      status: 409,
      code: "already_approved",
      message: "Approved replies cannot be rejected.",
    };
  }
  if (reply.status === "rejected") {
    return {
      ok: false,
      status: 409,
      code: "already_rejected",
      message: "This draft has already been rejected.",
    };
  }

  return { ok: true, value: { status: "rejected" } };
}

/**
 * Guard against any attempt to send an unapproved reply (or send externally in
 * this demo). Unapproved drafts are always blocked; approved replies record
 * that external email delivery is not connected.
 */
export function guardReplySendAttempt(reply: Pick<ReplyRecord, "status">): {
  allowed: false;
  status: 409 | 501;
  code: "unapproved_reply_cannot_be_sent" | "email_delivery_not_connected";
  message: string;
} {
  if (reply.status !== "approved") {
    return {
      allowed: false,
      status: 409,
      code: "unapproved_reply_cannot_be_sent",
      message: "Unapproved replies cannot be sent.",
    };
  }

  return {
    allowed: false,
    status: 501,
    code: "email_delivery_not_connected",
    message:
      "Reply is approved and recorded, but external email delivery is not connected in this demo.",
  };
}
