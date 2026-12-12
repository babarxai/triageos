import type {
  KnowledgeDocumentType,
  KnowledgeFilters,
} from "@/lib/validations/knowledge";

export interface KnowledgeDocumentRecord {
  id: string;
  workspace_id: string;
  title: string;
  content: string;
  document_type: KnowledgeDocumentType;
  tags: string[];
  is_active: boolean;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Pure filter helper shared between unit tests and UI/server filtering.
 */
export function filterKnowledgeDocuments(
  documents: ReadonlyArray<KnowledgeDocumentRecord>,
  filters: KnowledgeFilters
): KnowledgeDocumentRecord[] {
  const needle = filters.q.trim().toLowerCase();

  return documents.filter((doc) => {
    if (filters.type !== "all" && doc.document_type !== filters.type) {
      return false;
    }
    if (filters.status === "active" && !doc.is_active) {
      return false;
    }
    if (filters.status === "inactive" && doc.is_active) {
      return false;
    }
    if (
      filters.tag !== "all" &&
      !doc.tags.some((tag) => tag.toLowerCase() === filters.tag)
    ) {
      return false;
    }
    if (needle.length > 0) {
      const inTitle = doc.title.toLowerCase().includes(needle);
      const inContent = doc.content.toLowerCase().includes(needle);
      const inTags = doc.tags.some((tag) => tag.toLowerCase().includes(needle));
      if (!inTitle && !inContent && !inTags) {
        return false;
      }
    }
    return true;
  });
}

export function collectKnowledgeTags(
  documents: ReadonlyArray<Pick<KnowledgeDocumentRecord, "tags">>
): string[] {
  const set = new Set<string>();
  for (const doc of documents) {
    for (const tag of doc.tags) {
      if (tag) set.add(tag);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}
