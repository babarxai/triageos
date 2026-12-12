/**
 * Client-safe prompt version metadata.
 *
 * The prompt text itself lives in `src/lib/ai/prompts/` and is server-only.
 * This module only exposes stable identifiers and labels so the evaluation UI
 * can offer the same versions the engine can execute.
 *
 * Order matters: the last entry is the newest version. Evaluation candidate
 * selection uses that order, while the runtime default is pinned separately to
 * v1 until an evidence-backed switch is explicitly approved.
 */
export const TRIAGE_PROMPT_VERSIONS = ["v1", "v2", "v3"] as const;

export type TriagePromptVersion = (typeof TRIAGE_PROMPT_VERSIONS)[number];

export const DEFAULT_TRIAGE_PROMPT_VERSION: TriagePromptVersion = "v1";

export const TRIAGE_PROMPT_VERSION_LABELS: Record<TriagePromptVersion, string> = {
  v1: "V1",
  v2: "V2",
  v3: "V3",
};

/**
 * Short, client-safe description of what each version is for. Kept beside the
 * version list so the UI explains a candidate without importing prompt text.
 */
export const TRIAGE_PROMPT_VERSION_DESCRIPTIONS: Record<
  TriagePromptVersion,
  string
> = {
  v1: "Runtime baseline.",
  v2: "Evaluation candidate with explicit category boundaries.",
  v3: "Evaluation candidate with decision order, evidence-based urgency and team rules.",
};

export function isTriagePromptVersion(
  value: unknown
): value is TriagePromptVersion {
  return (
    typeof value === "string" &&
    (TRIAGE_PROMPT_VERSIONS as readonly string[]).includes(value)
  );
}

/** Registry order, newest last. */
export function promptVersionRank(version: TriagePromptVersion): number {
  return TRIAGE_PROMPT_VERSIONS.indexOf(version);
}
