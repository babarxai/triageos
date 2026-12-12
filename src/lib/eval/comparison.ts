import type { TriagePromptVersion } from "@/lib/prompt-versions";
import type { EvalMetrics } from "@/lib/eval/metrics";
import type { EvalRunRecord, EvalRunSummary } from "@/lib/eval/types";

export interface PromptVersionSummary {
  version: TriagePromptVersion;
  /** Most recent completed run for this version. */
  latestRun: EvalRunRecord;
  metrics: EvalMetrics;
  completedRunCount: number;
}

export interface PromptComparison {
  v1: PromptVersionSummary | null;
  v2: PromptVersionSummary | null;
  /** True only when both versions have a completed run with real predictions. */
  comparable: boolean;
}

function isCompletedWithMetrics(
  entry: EvalRunSummary
): entry is EvalRunSummary & { metrics: EvalMetrics } {
  return (
    entry.run.status === "completed" &&
    entry.metrics !== null &&
    entry.metrics.total > 0 &&
    // A run with provider quota rejections is not a valid benchmark: its
    // accuracy cannot represent prompt quality, so it never feeds a comparison.
    entry.metrics.rateLimitedCount === 0
  );
}

export type CompletedEvalRunSummary = EvalRunSummary & { metrics: EvalMetrics };

/**
 * The most recent completed run per prompt version.
 *
 * Shared with the Phase 6 optimization view so both comparisons select from the
 * same evidence. Runs that are still running, failed, or have no predictions
 * are ignored instead of being extrapolated.
 */
export function latestCompletedByVersion(
  runs: ReadonlyArray<EvalRunSummary>
): Map<TriagePromptVersion, { count: number; latest: CompletedEvalRunSummary }> {
  const byVersion = new Map<
    TriagePromptVersion,
    { count: number; latest: CompletedEvalRunSummary }
  >();

  for (const entry of runs) {
    if (!isCompletedWithMetrics(entry)) continue;

    const existing = byVersion.get(entry.run.prompt_version);
    if (!existing) {
      byVersion.set(entry.run.prompt_version, { count: 1, latest: entry });
      continue;
    }

    existing.count += 1;
    const existingAt =
      Date.parse(existing.latest.run.completed_at ?? existing.latest.run.started_at) || 0;
    const candidateAt =
      Date.parse(entry.run.completed_at ?? entry.run.started_at) || 0;
    if (candidateAt > existingAt) {
      existing.latest = entry;
    }
  }

  return byVersion;
}

/**
 * Builds the V1 vs V2 comparison from actual completed runs only.
 *
 * Uses the most recent completed run per version (same 100-ticket dataset), not
 * a pooled average of runs against different datasets. Missing versions stay
 * `null`; nothing is extrapolated or invented.
 */
export function buildPromptComparison(
  runs: ReadonlyArray<EvalRunSummary>
): PromptComparison {
  const byVersion = latestCompletedByVersion(runs);

  function summaryFor(version: TriagePromptVersion): PromptVersionSummary | null {
    const entry = byVersion.get(version);
    if (!entry) return null;

    return {
      version,
      latestRun: entry.latest.run,
      metrics: entry.latest.metrics,
      completedRunCount: entry.count,
    };
  }

  const v1 = summaryFor("v1");
  const v2 = summaryFor("v2");

  return {
    v1,
    v2,
    comparable: Boolean(v1 && v2 && v1.metrics.total > 0 && v2.metrics.total > 0),
  };
}

/** Accuracy delta in percentage points, or null when either side is missing. */
export function accuracyDelta(
  from: number | null,
  to: number | null
): number | null {
  if (from === null || to === null) return null;
  return Math.round((to - from) * 1000) / 10;
}
