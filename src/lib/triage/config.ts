import type { EnvLike } from "@/lib/env";

export const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;
export const DEFAULT_TRIAGE_TIMEOUT_MS = 5000;
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 4500;

export interface TriageRuntimeConfig {
  /** Tickets below this confidence are flagged for human review. */
  threshold: number;
  /** Overall budget for the AI stage (attempts + retry), in milliseconds. */
  timeoutMs: number;
  /** Per-call ceiling, always clamped to the remaining overall budget. */
  attemptTimeoutMs: number;
}

function parseNumber(value: string | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * TRIAGE_CONFIDENCE_THRESHOLD is an initial operating threshold, not a
 * statistically calibrated probability. It only decides when a human should
 * double-check the classification.
 */
export function getTriageConfig(
  env: EnvLike = process.env
): TriageRuntimeConfig {
  const rawThreshold = parseNumber(env.TRIAGE_CONFIDENCE_THRESHOLD);
  const threshold =
    rawThreshold === null ? DEFAULT_CONFIDENCE_THRESHOLD : Math.min(1, Math.max(0, rawThreshold));

  const rawTimeout = parseNumber(env.TRIAGE_TIMEOUT_MS);
  const timeoutMs =
    rawTimeout === null
      ? DEFAULT_TRIAGE_TIMEOUT_MS
      : Math.min(30_000, Math.max(1000, Math.floor(rawTimeout)));

  const rawAttempt = parseNumber(env.TRIAGE_ATTEMPT_TIMEOUT_MS);
  const attemptTimeoutMs =
    rawAttempt === null
      ? Math.min(DEFAULT_ATTEMPT_TIMEOUT_MS, timeoutMs)
      : Math.min(30_000, Math.max(500, Math.floor(rawAttempt)));

  return { threshold, timeoutMs, attemptTimeoutMs };
}
