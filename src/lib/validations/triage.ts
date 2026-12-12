import { z } from "zod";

/**
 * Stored/API enum for the "account" category.
 *
 * The FRD prose says "account/login" while its JSON example says "account".
 * `account` is the single stored value; the UI may render it as
 * "Account / Login". See docs/decisions.md (TD-012).
 */
export const TRIAGE_CATEGORIES = [
  "billing",
  "bug",
  "account",
  "feature_request",
  "general",
] as const;

export const TRIAGE_URGENCIES = ["low", "medium", "high", "critical"] as const;

export const TRIAGE_TEAMS = ["billing", "tech", "success"] as const;

export const TRIAGE_CATEGORY_LABELS: Record<
  (typeof TRIAGE_CATEGORIES)[number],
  string
> = {
  billing: "Billing",
  bug: "Bug",
  account: "Account / Login",
  feature_request: "Feature Request",
  general: "General",
};

export const TRIAGE_URGENCY_LABELS: Record<
  (typeof TRIAGE_URGENCIES)[number],
  string
> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const TRIAGE_TEAM_LABELS: Record<
  (typeof TRIAGE_TEAMS)[number],
  string
> = {
  billing: "Billing",
  tech: "Tech",
  success: "Success",
};

/**
 * Strict contract for model output. Nothing reaches the database or the UI
 * until it passes this schema:
 *  - missing fields, unknown keys, unknown enum values, wrong types all fail
 *  - confidence must be a finite number in [0, 1]
 *  - reason must be a non-empty single line, at most 280 characters
 */
export const triageClassificationSchema = z
  .object({
    category: z.enum(TRIAGE_CATEGORIES),
    urgency: z.enum(TRIAGE_URGENCIES),
    team: z.enum(TRIAGE_TEAMS),
    confidence: z
      .number()
      .finite()
      .min(0, "Confidence must be between 0 and 1")
      .max(1, "Confidence must be between 0 and 1"),
    reason: z
      .string()
      .trim()
      .min(3, "Reason must be at least 3 characters")
      .max(280, "Reason must be 280 characters or fewer")
      .refine((value) => !/[\r\n]/.test(value), {
        message: "Reason must be a single line",
      }),
  })
  .strict();

export type TriageClassification = z.infer<typeof triageClassificationSchema>;
export type TriageCategory = (typeof TRIAGE_CATEGORIES)[number];
export type TriageUrgency = (typeof TRIAGE_URGENCIES)[number];
export type TriageTeam = (typeof TRIAGE_TEAMS)[number];

export function isTriageCategory(value: unknown): value is TriageCategory {
  return (
    typeof value === "string" &&
    (TRIAGE_CATEGORIES as readonly string[]).includes(value)
  );
}
