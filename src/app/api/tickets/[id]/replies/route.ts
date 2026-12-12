import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { isUuid } from "@/lib/validations/correction";
import { canManageReplies } from "@/lib/reply/workflow";
import type { KnowledgeDocumentRecord } from "@/lib/knowledge/documents";
import { retrieveRelevantKnowledge } from "@/lib/knowledge/retrieval";
import { runReplyGeneration, toReplyAiCallLogEntry } from "@/lib/reply/engine";

interface ReplyRouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: Request, context: ReplyRouteContext) {
  const { id } = await context.params;

  if (!isUuid(id)) {
    return NextResponse.json(
      { ok: false, message: "Invalid ticket id." },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, message: "Supabase is not configured." },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json(
      { ok: false, message: "You must be signed in to generate a reply." },
      { status: 401 }
    );
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("workspace_id, role")
    .eq("id", user.id)
    .maybeSingle<{ workspace_id: string; role: string }>();

  if (profileError || !profile || !canManageReplies(profile.role)) {
    return NextResponse.json(
      { ok: false, message: "You are not authorized to generate ticket replies." },
      { status: 403 }
    );
  }

  const { data: ticket, error: ticketError } = await supabase
    .from("ticket_queue_view")
    .select(
      "id, workspace_id, subject, body, sender, team, effective_category, effective_urgency"
    )
    .eq("id", id)
    .maybeSingle<{
      id: string;
      workspace_id: string;
      subject: string;
      body: string;
      sender: string;
      team: string | null;
      effective_category: string | null;
      effective_urgency: string | null;
    }>();

  if (ticketError || !ticket || ticket.workspace_id !== profile.workspace_id) {
    return NextResponse.json(
      { ok: false, message: "Ticket not found." },
      { status: 404 }
    );
  }

  const { data: activeDocs, error: docsError } = await supabase
    .from("knowledge_documents")
    .select(
      "id, workspace_id, title, content, document_type, tags, is_active, created_by, updated_by, created_at, updated_at"
    )
    .eq("workspace_id", profile.workspace_id)
    .eq("is_active", true);

  if (docsError) {
    return NextResponse.json(
      { ok: false, message: "Could not load Knowledge Base documents." },
      { status: 500 }
    );
  }

  const retrieval = retrieveRelevantKnowledge(
    (activeDocs ?? []) as unknown as KnowledgeDocumentRecord[],
    {
      subject: ticket.subject,
      body: ticket.body,
      category: ticket.effective_category,
      team: ticket.team,
    }
  );

  const execution = await runReplyGeneration({
    subject: ticket.subject,
    body: ticket.body,
    sender: ticket.sender,
    category: ticket.effective_category,
    urgency: ticket.effective_urgency,
    team: ticket.team,
    knowledgeDocuments: retrieval.documents,
  });

  // Log every AI attempt (success or failure) without blocking or mutating triage.
  const logEntry = toReplyAiCallLogEntry(execution, {
    ticketId: ticket.id,
    workspaceId: profile.workspace_id,
  });
  await supabase.from("ai_call_logs").insert(logEntry);

  if (!execution.ok || !execution.output) {
    const status =
      execution.logStatus === "config_error"
        ? 503
        : execution.logStatus === "timeout"
          ? 504
          : execution.logStatus === "rate_limited"
            ? 429
            : 502;

    return NextResponse.json(
      {
        ok: false,
        code: execution.errorCode,
        message:
          execution.logStatus === "config_error"
            ? "AI provider is not configured. Check server GEMINI_API_KEY."
            : execution.logStatus === "timeout"
              ? "Reply generation timed out. The original ticket is unchanged."
              : execution.logStatus === "rate_limited"
                ? "AI provider rate limit reached. Try again shortly."
                : "AI reply generation failed. The original ticket is unchanged.",
      },
      { status }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("ticket_replies")
    .insert({
      workspace_id: profile.workspace_id,
      ticket_id: ticket.id,
      draft_body: execution.output.reply_draft,
      final_body: null,
      status: "draft",
      grounded: execution.output.grounded,
      ai_reason: execution.output.reason,
      missing_information: execution.output.missing_information,
      model: execution.model,
      prompt_version: execution.promptVersion,
      source_document_ids: execution.output.used_source_ids,
      created_by: user.id,
    })
    .select(
      "id, workspace_id, ticket_id, draft_body, final_body, status, grounded, ai_reason, missing_information, model, prompt_version, source_document_ids, created_by, approved_by, rejected_by, created_at, updated_at, approved_at, rejected_at"
    )
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { ok: false, message: "Generated reply could not be saved." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      reply: inserted,
      retrievedCount: retrieval.documents.length,
      totalActiveKnowledge: retrieval.totalActiveCount,
      message: "AI reply draft generated.",
    },
    { status: 201 }
  );
}
