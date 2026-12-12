import { z } from "zod";
import { UUID_PATTERN } from "@/lib/validations/correction";

export const REPLY_DRAFT_MAX_LENGTH = 4000;
export const REPLY_REASON_MAX_LENGTH = 400;

/**
 * Strict schema for AI-generated reply drafts (`reply-v1`).
 * Nothing is persisted or shown to the agent before this passes.
 */
export const replyOutputSchema = z
  .object({
    reply_draft: z
      .string()
      .trim()
      .min(1, "reply_draft cannot be empty.")
      .max(REPLY_DRAFT_MAX_LENGTH),
    grounded: z.boolean(),
    reason: z
      .string()
      .trim()
      .min(1, "reason cannot be empty.")
      .max(REPLY_REASON_MAX_LENGTH),
    used_source_ids: z
      .array(z.string().regex(UUID_PATTERN, "Invalid source document id"))
      .max(10),
    missing_information: z
      .array(z.string().trim().min(1).max(200))
      .max(10),
  })
  .strict();

export type ReplyOutput = z.infer<typeof replyOutputSchema>;

export const REPLY_RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    reply_draft: {
      type: "string",
      description:
        "Customer-facing reply grounded strictly in the supplied knowledge documents, or a polite clarification/holding reply asking for missing details.",
    },
    grounded: {
      type: "boolean",
      description:
        "True only when every factual claim in reply_draft is directly supported by the supplied knowledge documents.",
    },
    reason: {
      type: "string",
      description:
        "One concise factual note explaining how the draft was grounded or what knowledge/information is missing.",
    },
    used_source_ids: {
      type: "array",
      items: { type: "string" },
      description:
        "UUIDs of the supplied knowledge documents actually used to write reply_draft.",
    },
    missing_information: {
      type: "array",
      items: { type: "string" },
      description:
        "Specific facts, policies, or customer details needed to answer fully.",
    },
  },
  required: [
    "reply_draft",
    "grounded",
    "reason",
    "used_source_ids",
    "missing_information",
  ],
  additionalProperties: false,
} as const;

export const replyEditInputSchema = z
  .object({
    final_body: z
      .string()
      .trim()
      .min(1, "Reply text cannot be empty.")
      .max(REPLY_DRAFT_MAX_LENGTH),
  })
  .strict();

export const replyApproveInputSchema = z
  .object({
    final_body: z
      .string()
      .trim()
      .min(1, "Cannot approve an empty reply.")
      .max(REPLY_DRAFT_MAX_LENGTH)
      .optional(),
  })
  .strict();

export const replyRejectInputSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
