import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { isUuid } from "@/lib/validations/correction";
import { resolveReplyApproval, type ReplyRecord } from "@/lib/reply/workflow";

interface ApproveRouteContext {
  params: Promise<{ id: string; replyId: string }>;
}

export async function POST(request: Request, context: ApproveRouteContext) {
  const { id, replyId } = await context.params;

  if (!isUuid(id) || !isUuid(replyId)) {
    return NextResponse.json(
      { ok: false, message: "Invalid ticket or reply id." },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, message: "Supabase is not configured." },
      { status: 503 }
    );
  }

  let payload: unknown = {};
  const rawText = await request.text();
  if (rawText.trim()) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { ok: false, message: "Request body must be valid JSON." },
        { status: 400 }
      );
    }
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json(
      { ok: false, message: "You must be signed in to approve a reply." },
      { status: 401 }
    );
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("workspace_id, role")
    .eq("id", user.id)
    .maybeSingle<{ workspace_id: string; role: string }>();

  if (profileError || !profile) {
    return NextResponse.json(
      { ok: false, message: "No workspace profile is available." },
      { status: 403 }
    );
  }

  const { data: reply, error: replyError } = await supabase
    .from("ticket_replies")
    .select("id, workspace_id, ticket_id, status, draft_body, final_body")
    .eq("id", replyId)
    .eq("ticket_id", id)
    .maybeSingle<
      Pick<
        ReplyRecord,
        "id" | "workspace_id" | "ticket_id" | "status" | "draft_body" | "final_body"
      >
    >();

  if (replyError || !reply) {
    return NextResponse.json(
      { ok: false, message: "Reply draft not found." },
      { status: 404 }
    );
  }

  const decision = resolveReplyApproval({
    reply,
    ticketId: id,
    actor: {
      userId: user.id,
      workspaceId: profile.workspace_id,
      role: profile.role,
    },
    payload,
  });

  if (!decision.ok) {
    return NextResponse.json(
      { ok: false, code: decision.code, message: decision.message },
      { status: decision.status }
    );
  }

  const approvedAt = new Date().toISOString();

  // Atomic guard: only transition from `draft` -> `approved` so concurrent
  // duplicate approvals cannot both succeed.
  const { data: updated, error: updateError } = await supabase
    .from("ticket_replies")
    .update({
      final_body: decision.value.final_body,
      status: "approved",
      approved_by: user.id,
      approved_at: approvedAt,
    })
    .eq("id", reply.id)
    .eq("workspace_id", profile.workspace_id)
    .eq("status", "draft")
    .select(
      "id, workspace_id, ticket_id, draft_body, final_body, status, grounded, ai_reason, missing_information, model, prompt_version, source_document_ids, created_by, approved_by, rejected_by, created_at, updated_at, approved_at, rejected_at"
    )
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { ok: false, message: "Could not approve reply." },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      {
        ok: false,
        code: "duplicate_approval",
        message: "This reply has already been finalized.",
      },
      { status: 409 }
    );
  }

  // Advance ticket lifecycle to 'approved' without touching AI triage columns.
  await supabase
    .from("tickets")
    .update({ status: "approved" })
    .eq("id", id)
    .eq("workspace_id", profile.workspace_id);

  return NextResponse.json({
    ok: true,
    reply: updated,
    deliveryStatus: "not_sent_demo",
    message:
      "Reply approved and recorded. External email delivery is not connected in this demo.",
  });
}
