import type { KnowledgeDocumentRecord } from "@/lib/knowledge/documents";

export const MAX_RETRIEVED_DOCUMENTS = 5;
export const MAX_RETRIEVED_CONTEXT_CHARS = 8000;
export const MAX_SINGLE_DOCUMENT_CHARS = 2400;

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "for",
  "from",
  "get",
  "got",
  "had",
  "has",
  "have",
  "hello",
  "help",
  "hi",
  "how",
  "i",
  "if",
  "in",
  "is",
  "it",
  "its",
  "me",
  "my",
  "not",
  "of",
  "on",
  "or",
  "our",
  "please",
  "so",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "to",
  "up",
  "us",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
]);

export interface RetrievalQuery {
  subject: string;
  body: string;
  category?: string | null;
  team?: string | null;
}

export interface RetrievedDocument {
  id: string;
  title: string;
  document_type: "faq" | "policy";
  tags: string[];
  /** Truncated excerpt if the full document exceeds MAX_SINGLE_DOCUMENT_CHARS. */
  content: string;
  score: number;
}

export interface RetrievalResult {
  documents: RetrievedDocument[];
  totalActiveCount: number;
  totalContextChars: number;
}

export function tokenizeForRetrieval(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
  const unique = new Set<string>();
  for (const token of matches) {
    if (!STOP_WORDS.has(token)) {
      unique.add(token);
    }
  }
  return Array.from(unique);
}

/**
 * Simple, deterministic keyword + tag overlap retrieval over active workspace
 * knowledge documents. Never returns inactive documents or documents from
 * another workspace, and keeps the supplied context within a bounded size.
 */
export function retrieveRelevantKnowledge(
  activeDocuments: ReadonlyArray<KnowledgeDocumentRecord>,
  query: RetrievalQuery,
  options: {
    maxDocuments?: number;
    maxContextChars?: number;
  } = {}
): RetrievalResult {
  const maxDocuments = options.maxDocuments ?? MAX_RETRIEVED_DOCUMENTS;
  const maxContextChars = options.maxContextChars ?? MAX_RETRIEVED_CONTEXT_CHARS;

  const activeOnly = activeDocuments.filter((doc) => doc.is_active);
  if (activeOnly.length === 0) {
    return { documents: [], totalActiveCount: 0, totalContextChars: 0 };
  }

  const queryText = [
    query.subject,
    query.body,
    query.category ?? "",
    query.team ?? "",
  ].join(" ");
  const queryTokens = tokenizeForRetrieval(queryText);

  if (queryTokens.length === 0) {
    return {
      documents: [],
      totalActiveCount: activeOnly.length,
      totalContextChars: 0,
    };
  }

  const scored: RetrievedDocument[] = [];

  for (const doc of activeOnly) {
    const titleLower = doc.title.toLowerCase();
    const contentLower = doc.content.toLowerCase();
    const tagsLower = doc.tags.map((tag) => tag.toLowerCase());

    let score = 0;
    for (const token of queryTokens) {
      if (titleLower.includes(token)) {
        score += 4;
      }
      if (tagsLower.some((tag) => tag.includes(token) || token.includes(tag))) {
        score += 3;
      }
      if (contentLower.includes(token)) {
        score += 1;
      }
    }

    if (query.category && tagsLower.includes(query.category.toLowerCase())) {
      score += 2;
    }

    if (score > 0) {
      scored.push({
        id: doc.id,
        title: doc.title,
        document_type: doc.document_type,
        tags: doc.tags,
        content: doc.content.slice(0, MAX_SINGLE_DOCUMENT_CHARS),
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

  const selected: RetrievedDocument[] = [];
  let totalContextChars = 0;

  for (const doc of scored) {
    if (selected.length >= maxDocuments) break;
    const remaining = maxContextChars - totalContextChars;
    if (remaining < 120) break;

    const clippedContent =
      doc.content.length <= remaining
        ? doc.content
        : `${doc.content.slice(0, Math.max(0, remaining - 1))}…`;

    selected.push({
      ...doc,
      content: clippedContent,
    });
    totalContextChars += clippedContent.length;
  }

  return {
    documents: selected,
    totalActiveCount: activeOnly.length,
    totalContextChars,
  };
}
