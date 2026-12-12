import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { KnowledgeDocumentRecord } from "@/lib/knowledge/shared";

export type { KnowledgeDocumentRecord } from "@/lib/knowledge/shared";

const KNOWLEDGE_COLUMNS = [
  "id",
  "workspace_id",
  "title",
  "content",
  "document_type",
  "tags",
  "is_active",
  "created_by",
  "updated_by",
  "created_at",
  "updated_at",
].join(", ");

export async function listKnowledgeDocuments(
  workspaceId: string
): Promise<{ documents: KnowledgeDocumentRecord[]; error: boolean }> {
  if (!isSupabaseConfigured()) {
    return { documents: [], error: true };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("knowledge_documents")
    .select(KNOWLEDGE_COLUMNS)
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false })
    .order("title", { ascending: true });

  if (error || !data) {
    return { documents: [], error: Boolean(error) };
  }

  return {
    documents: data as unknown as KnowledgeDocumentRecord[],
    error: false,
  };
}

export async function listActiveKnowledgeDocuments(
  workspaceId: string
): Promise<{ documents: KnowledgeDocumentRecord[]; error: boolean }> {
  if (!isSupabaseConfigured()) {
    return { documents: [], error: true };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("knowledge_documents")
    .select(KNOWLEDGE_COLUMNS)
    .eq("workspace_id", workspaceId)
    .eq("is_active", true)
    .order("updated_at", { ascending: false });

  if (error || !data) {
    return { documents: [], error: Boolean(error) };
  }

  return {
    documents: data as unknown as KnowledgeDocumentRecord[],
    error: false,
  };
}
