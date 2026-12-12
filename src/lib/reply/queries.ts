import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { ReplyRecord } from "@/lib/reply/workflow";

export interface ReplySourceSummary {
  id: string;
  title: string;
  document_type: "faq" | "policy";
  is_active: boolean;
}

export interface TicketReplyView extends ReplyRecord {
  created_by_name: string | null;
  approved_by_name: string | null;
  rejected_by_name: string | null;
  sources: ReplySourceSummary[];
}

function profileName(value: unknown): string | null {
  if (!value) return null;
  const record = Array.isArray(value) ? value[0] : value;
  if (record && typeof record === "object" && "full_name" in record) {
    const name = (record as { full_name?: unknown }).full_name;
    return typeof name === "string" && name.trim() ? name : null;
  }
  return null;
}

export async function getTicketReplies(
  ticketId: string
): Promise<{ replies: TicketReplyView[]; error: boolean }> {
  if (!isSupabaseConfigured()) {
    return { replies: [], error: true };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ticket_replies")
    .select(
      [
        "id",
        "workspace_id",
        "ticket_id",
        "draft_body",
        "final_body",
        "status",
        "grounded",
        "ai_reason",
        "missing_information",
        "model",
        "prompt_version",
        "source_document_ids",
        "created_by",
        "approved_by",
        "rejected_by",
        "created_at",
        "updated_at",
        "approved_at",
        "rejected_at",
        "creator:profiles!ticket_replies_created_by_fkey(full_name)",
        "approver:profiles!ticket_replies_approved_by_fkey(full_name)",
        "rejector:profiles!ticket_replies_rejected_by_fkey(full_name)",
      ].join(", ")
    )
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error || !data) {
    return { replies: [], error: Boolean(error) };
  }

  const rows = data as unknown as Array<
    ReplyRecord & {
      creator: unknown;
      approver: unknown;
      rejector: unknown;
    }
  >;

  const allSourceIds = Array.from(
    new Set(rows.flatMap((row) => row.source_document_ids ?? []))
  );

  const sourceMap = new Map<string, ReplySourceSummary>();
  if (allSourceIds.length > 0) {
    const { data: docs } = await supabase
      .from("knowledge_documents")
      .select("id, title, document_type, is_active")
      .in("id", allSourceIds);

    if (docs) {
      for (const doc of docs as unknown as ReplySourceSummary[]) {
        sourceMap.set(doc.id, doc);
      }
    }
  }

  return {
    replies: rows.map((row) => ({
      id: row.id,
      workspace_id: row.workspace_id,
      ticket_id: row.ticket_id,
      draft_body: row.draft_body,
      final_body: row.final_body,
      status: row.status,
      grounded: row.grounded,
      ai_reason: row.ai_reason,
      missing_information: row.missing_information ?? [],
      model: row.model,
      prompt_version: row.prompt_version,
      source_document_ids: row.source_document_ids ?? [],
      created_by: row.created_by,
      approved_by: row.approved_by,
      rejected_by: row.rejected_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
      approved_at: row.approved_at,
      rejected_at: row.rejected_at,
      created_by_name: profileName(row.creator),
      approved_by_name: profileName(row.approver),
      rejected_by_name: profileName(row.rejector),
      sources: (row.source_document_ids ?? [])
        .map((id) => sourceMap.get(id))
        .filter((item): item is ReplySourceSummary => Boolean(item)),
    })),
    error: false,
  };
}
