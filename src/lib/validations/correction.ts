import { z } from "zod";
import { TRIAGE_CATEGORIES, TRIAGE_URGENCIES } from "@/lib/validations/triage";

/**
 * Payload for an agent correction. Only the fields the agent actually changed
 * are required; unknown keys are rejected so a request can never smuggle in a
 * ticket id, an agent id, or an "original value".
 */
export const correctionInputSchema = z
  .object({
    category: z.enum(TRIAGE_CATEGORIES).optional(),
    urgency: z.enum(TRIAGE_URGENCIES).optional(),
  })
  .strict()
  .refine((value) => value.category !== undefined || value.urgency !== undefined, {
    message: "Select a category or an urgency to correct.",
  });

export type CorrectionInput = z.infer<typeof correctionInputSchema>;

export const CORRECTION_FIELD_LABELS = {
  category: "Category",
  urgency: "Urgency",
} as const;

export type CorrectionField = keyof typeof CORRECTION_FIELD_LABELS;

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Route ids arrive from the URL, so they are validated before any query. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}
