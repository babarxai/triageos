import { z } from "zod";

export const KNOWLEDGE_DOCUMENT_TYPES = ["faq", "policy"] as const;
export type KnowledgeDocumentType = (typeof KNOWLEDGE_DOCUMENT_TYPES)[number];

export const KNOWLEDGE_DOCUMENT_TYPE_LABELS: Record<
  KnowledgeDocumentType,
  string
> = {
  faq: "FAQ",
  policy: "Policy",
};

export const KNOWLEDGE_MAX_TITLE_LENGTH = 200;
export const KNOWLEDGE_MAX_CONTENT_LENGTH = 20_000;
export const KNOWLEDGE_MAX_TAGS = 12;
export const KNOWLEDGE_MAX_TAG_LENGTH = 40;

export function normalizeKnowledgeTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return [];

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const item of rawTags) {
    if (typeof item !== "string") continue;
    const cleaned = item
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
      .slice(0, KNOWLEDGE_MAX_TAG_LENGTH);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    normalized.push(cleaned);
    if (normalized.length >= KNOWLEDGE_MAX_TAGS) break;
  }

  return normalized;
}

export function parseTagsInput(raw: string): string[] {
  return normalizeKnowledgeTags(raw.split(","));
}

export const knowledgeDocumentCreateSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Document title is required.")
      .max(
        KNOWLEDGE_MAX_TITLE_LENGTH,
        `Title must be at most ${KNOWLEDGE_MAX_TITLE_LENGTH} characters.`
      ),
    content: z
      .string()
      .trim()
      .min(1, "Document content is required.")
      .max(
        KNOWLEDGE_MAX_CONTENT_LENGTH,
        `Content must be at most ${KNOWLEDGE_MAX_CONTENT_LENGTH} characters.`
      ),
    document_type: z.enum(KNOWLEDGE_DOCUMENT_TYPES, {
      message: "Select FAQ or Policy.",
    }),
    tags: z
      .array(z.string())
      .max(KNOWLEDGE_MAX_TAGS * 2)
      .optional()
      .default([])
      .transform((tags) => normalizeKnowledgeTags(tags)),
    is_active: z.boolean().optional().default(true),
  })
  .strict();

export type KnowledgeDocumentCreateInput = z.infer<
  typeof knowledgeDocumentCreateSchema
>;

export const knowledgeDocumentUpdateSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Document title cannot be empty.")
      .max(KNOWLEDGE_MAX_TITLE_LENGTH)
      .optional(),
    content: z
      .string()
      .trim()
      .min(1, "Document content cannot be empty.")
      .max(KNOWLEDGE_MAX_CONTENT_LENGTH)
      .optional(),
    document_type: z.enum(KNOWLEDGE_DOCUMENT_TYPES).optional(),
    tags: z
      .array(z.string())
      .max(KNOWLEDGE_MAX_TAGS * 2)
      .transform((tags) => normalizeKnowledgeTags(tags))
      .optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.content !== undefined ||
      value.document_type !== undefined ||
      value.tags !== undefined ||
      value.is_active !== undefined,
    { message: "Provide at least one field to update." }
  );

export type KnowledgeDocumentUpdateInput = z.infer<
  typeof knowledgeDocumentUpdateSchema
>;

export interface KnowledgeFilters {
  q: string;
  type: KnowledgeDocumentType | "all";
  tag: string;
  status: "all" | "active" | "inactive";
}

export const DEFAULT_KNOWLEDGE_FILTERS: KnowledgeFilters = {
  q: "",
  type: "all",
  tag: "all",
  status: "all",
};

function firstParam(
  value: string | string[] | undefined
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseKnowledgeFilters(
  input: Record<string, string | string[] | undefined>
): KnowledgeFilters {
  const type = firstParam(input.type);
  const status = firstParam(input.status);
  const tag = firstParam(input.tag)?.trim().toLowerCase() ?? "all";
  const q = (firstParam(input.q) ?? "").trim().slice(0, 80);

  return {
    q,
    type:
      type && (KNOWLEDGE_DOCUMENT_TYPES as readonly string[]).includes(type)
        ? (type as KnowledgeDocumentType)
        : "all",
    tag: tag && tag !== "all" ? tag : "all",
    status:
      status === "active" || status === "inactive" ? status : "all",
  };
}
