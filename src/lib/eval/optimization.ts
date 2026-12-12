import {
  DEFAULT_TRIAGE_PROMPT_VERSION,
  TRIAGE_PROMPT_VERSIONS,
  promptVersionRank,
  type TriagePromptVersion,
} from "@/lib/prompt-versions";
import type {
  ConfusionMatrix,
  EvalFieldMetrics,
  EvalMetrics,
} from "@/lib/eval/metrics";
import {
  accuracyDelta,
  latestCompletedByVersion,
  type CompletedEvalRunSummary,
} from "@/lib/eval/comparison";
import type { EvalRunRecord, EvalRunSummary } from "@/lib/eval/types";

/**
 * Phase 6 benchmark + optimization aggregation.
 *
 * Everything here is derived from stored evaluation runs. No accuracy figure is
 * estimated or extrapolated: a version without a completed run stays null, and
 * a delta is only produced when both runs used the same dataset version and
 * size.
 */

export type BenchmarkField = "overall" | "category" | "urgency" | "team";

export const BENCHMARK_FIELDS: readonly BenchmarkField[] = [
  "overall",
  "category",
  "urgency",
  "team",
];

export interface CategoryPerformance {
  category: string;
  correct: number;
  incorrect: number;
  total: number;
  /** null when the dataset has no ticket for this category. */
  accuracy: number | null;
}

export interface PromptBenchmark {
  version: TriagePromptVersion;
  run: EvalRunRecord;
  metrics: EvalMetrics;
  completedRunCount: number;
  perCategory: CategoryPerformance[];
}

export interface FieldComparison {
  field: BenchmarkField;
  baseline: number | null;
  candidate: number | null;
  /** Signed percentage points, one decimal. null when not comparable. */
  deltaPp: number | null;
}

export type CategoryChange = "improved" | "degraded" | "unchanged" | "not_compared";

export interface CategoryComparison {
  category: string;
  baseline: number | null;
  candidate: number | null;
  baselineTotal: number;
  candidateTotal: number;
  deltaPp: number | null;
  change: CategoryChange;
}

export interface ConfusionPair {
  field: "category" | "urgency";
  expected: string;
  predicted: string;
  count: number;
}

export interface BestPromptResult {
  version: TriagePromptVersion;
  runId: string;
  /** Overall (all three fields) accuracy, 0–1. */
  accuracy: number;
}

export interface OptimizationResults {
  baselineVersion: TriagePromptVersion;
  candidateVersion: TriagePromptVersion;
  baseline: PromptBenchmark | null;
  candidate: PromptBenchmark | null;
  /** True only when baseline and candidate are completed runs on the same dataset. */
  comparable: boolean;
  datasetConsistent: boolean;
  datasetNote: string | null;
  fields: FieldComparison[];
  categories: CategoryComparison[];
  improvedCategories: CategoryComparison[];
  degradedCategories: CategoryComparison[];
  unchangedCategories: CategoryComparison[];
  weaknesses: ConfusionPair[];
  bestPerforming: BestPromptResult | null;
  /** Difference in failed calls (candidate - baseline); null when unavailable. */
  failedDelta: number | null;
  pendingReason: string | null;
  /**
   * Explanation when a completed run was rejected because the provider
   * rate-limited it. Null when no recorded run was affected.
   */
  excludedRunNote: string | null;
}

export interface BuildOptimizationOptions {
  baselineVersion?: TriagePromptVersion;
  candidateVersion?: TriagePromptVersion;
}

function fieldAccuracy(
  metrics: EvalMetrics,
  field: BenchmarkField
): number | null {
  return metrics[field].accuracy;
}

function datasetKey(run: EvalRunRecord): string {
  return `${run.dataset_version}:${run.dataset_size}`;
}

function completedAtMs(run: EvalRunRecord): number {
  return Date.parse(run.completed_at ?? run.started_at) || 0;
}

/**
 * The most recent completed run rejected for provider rate limiting.
 *
 * Its stored predictions are kept as evidence, but its accuracy cannot be
 * attributed to the prompt, so the view states why it is missing instead of
 * silently reporting it as a benchmark.
 */
function rateLimitedExclusionNote(
  runs: ReadonlyArray<EvalRunSummary>
): string | null {
  const rejected = runs.filter(
    (entry) =>
      entry.run.status === "completed" &&
      (entry.metrics?.rateLimitedCount ?? 0) > 0
  );
  if (rejected.length === 0) return null;

  const latest = rejected.reduce((newest, entry) =>
    completedAtMs(entry.run) > completedAtMs(newest.run) ? entry : newest
  );
  const limited = latest.metrics?.rateLimitedCount ?? 0;
  const total = latest.metrics?.total ?? latest.run.processed_count;

  return `${latest.run.prompt_version.toUpperCase()} run excluded: ${limited} of ${total} provider calls were rate-limited, so its accuracy is not a prompt-quality measurement. Re-run it with pacing before comparing.`;
}

function categoryPerformance(metrics: EvalMetrics): CategoryPerformance[] {
  const matrix: ConfusionMatrix = metrics.confusion.category;

  return matrix.rows.map((row) => {
    const diagonal = matrix.columnLabels.indexOf(row.expected);
    const correct = diagonal === -1 ? 0 : row.counts[diagonal];
    return {
      category: row.expected,
      correct,
      incorrect: row.total - correct,
      total: row.total,
      accuracy: row.total === 0 ? null : correct / row.total,
    };
  });
}

function toBenchmark(
  entry: { count: number; latest: CompletedEvalRunSummary }
): PromptBenchmark {
  return {
    version: entry.latest.run.prompt_version,
    run: entry.latest.run,
    metrics: entry.latest.metrics,
    completedRunCount: entry.count,
    perCategory: categoryPerformance(entry.latest.metrics),
  };
}

function newerVersion(a: TriagePromptVersion, b: TriagePromptVersion): boolean {
  return promptVersionRank(a) > promptVersionRank(b);
}

function pickCandidateVersion(
  baselineVersion: TriagePromptVersion
): TriagePromptVersion {
  const registryCandidates = TRIAGE_PROMPT_VERSIONS.filter(
    (version) => version !== baselineVersion && newerVersion(version, baselineVersion)
  );

  return registryCandidates.length > 0
    ? registryCandidates[registryCandidates.length - 1]
    : baselineVersion;
}

function compareBest(
  a: CompletedEvalRunSummary,
  b: CompletedEvalRunSummary
): number {
  const metricsOrder: Array<(m: EvalMetrics) => EvalFieldMetrics> = [
    (m) => m.overall,
    (m) => m.category,
    (m) => m.urgency,
    (m) => m.team,
  ];

  for (const select of metricsOrder) {
    const left = select(a.metrics).accuracy ?? -1;
    const right = select(b.metrics).accuracy ?? -1;
    if (left !== right) return right - left;
  }

  if (a.metrics.failedCount !== b.metrics.failedCount) {
    return a.metrics.failedCount - b.metrics.failedCount;
  }

  const leftAt = Date.parse(a.run.completed_at ?? a.run.started_at) || 0;
  const rightAt = Date.parse(b.run.completed_at ?? b.run.started_at) || 0;
  return rightAt - leftAt;
}

function topConfusions(
  matrix: ConfusionMatrix,
  field: "category" | "urgency",
  limit: number
): ConfusionPair[] {
  const pairs: ConfusionPair[] = [];

  matrix.rows.forEach((row) => {
    row.counts.forEach((count, index) => {
      const predicted = matrix.columnLabels[index];
      if (predicted === row.expected || count === 0) return;
      pairs.push({ field, expected: row.expected, predicted, count });
    });
  });

  return pairs.sort((a, b) => b.count - a.count).slice(0, limit);
}

function categoryComparisons(
  baseline: PromptBenchmark | null,
  candidate: PromptBenchmark | null,
  comparable: boolean
): CategoryComparison[] {
  const categories = [
    ...new Set([
      ...(baseline?.perCategory.map((row) => row.category) ?? []),
      ...(candidate?.perCategory.map((row) => row.category) ?? []),
    ]),
  ];

  return categories.map((category) => {
    const baselineRow = baseline?.perCategory.find(
      (row) => row.category === category
    );
    const candidateRow = candidate?.perCategory.find(
      (row) => row.category === category
    );
    const baselineAccuracy = baselineRow?.accuracy ?? null;
    const candidateAccuracy = candidateRow?.accuracy ?? null;
    const deltaPp = comparable
      ? accuracyDelta(baselineAccuracy, candidateAccuracy)
      : null;

    let change: CategoryChange = "not_compared";
    if (deltaPp !== null) {
      if (deltaPp > 0) change = "improved";
      else if (deltaPp < 0) change = "degraded";
      else change = "unchanged";
    }

    return {
      category,
      baseline: baselineAccuracy,
      candidate: candidateAccuracy,
      baselineTotal: baselineRow?.total ?? 0,
      candidateTotal: candidateRow?.total ?? 0,
      deltaPp,
      change,
    };
  });
}

/**
 * Builds the Phase 6 baseline vs candidate view.
 *
 * Defaults: baseline is the pinned runtime prompt (v1) and the candidate is the
 * newest registered prompt version. An unrun candidate is reported as pending
 * rather than silently falling back to an older, already-compared version.
 */
export function buildOptimizationResults(
  runs: ReadonlyArray<EvalRunSummary>,
  options: BuildOptimizationOptions = {}
): OptimizationResults {
  const baselineVersion =
    options.baselineVersion ?? DEFAULT_TRIAGE_PROMPT_VERSION;
  const completed = latestCompletedByVersion(runs);

  const candidateVersion =
    options.candidateVersion ?? pickCandidateVersion(baselineVersion);

  const baselineEntry = completed.get(baselineVersion) ?? null;
  const candidateEntry =
    candidateVersion === baselineVersion
      ? null
      : completed.get(candidateVersion) ?? null;

  const baseline = baselineEntry ? toBenchmark(baselineEntry) : null;
  const candidate = candidateEntry ? toBenchmark(candidateEntry) : null;

  const datasetConsistent = Boolean(
    baseline &&
      candidate &&
      datasetKey(baseline.run) === datasetKey(candidate.run)
  );

  const fields: FieldComparison[] = BENCHMARK_FIELDS.map((field) => ({
    field,
    baseline: baseline ? fieldAccuracy(baseline.metrics, field) : null,
    candidate: candidate ? fieldAccuracy(candidate.metrics, field) : null,
    deltaPp:
      datasetConsistent && baseline && candidate
        ? accuracyDelta(
            fieldAccuracy(baseline.metrics, field),
            fieldAccuracy(candidate.metrics, field)
          )
        : null,
  }));

  const categories = categoryComparisons(baseline, candidate, datasetConsistent);

  const fallbackReference = [...completed.values()].sort((a, b) =>
    newerVersion(b.latest.run.prompt_version, a.latest.run.prompt_version) ? 1 : -1
  )[0];
  const referenceKey = baseline
    ? datasetKey(baseline.run)
    : fallbackReference
      ? datasetKey(fallbackReference.latest.run)
      : null;
  const bestPool = [...completed.values()]
    .filter(
      (entry) => !referenceKey || datasetKey(entry.latest.run) === referenceKey
    )
    .sort((a, b) => compareBest(a.latest, b.latest));

  const best = bestPool[0];
  const bestPerforming: BestPromptResult | null =
    baseline && candidate && !datasetConsistent
      ? null
      : best && best.latest.metrics.overall.accuracy !== null
        ? {
            version: best.latest.run.prompt_version,
            runId: best.latest.run.id,
            accuracy: best.latest.metrics.overall.accuracy,
          }
        : null;

  const weaknessSource = candidate ?? baseline;

  let pendingReason: string | null = null;
  if (!baseline) {
    pendingReason = `No completed ${baselineVersion.toUpperCase()} baseline run yet. Run it on the labelled dataset before comparing prompts.`;
  } else if (!candidate) {
    pendingReason = `No completed ${candidateVersion.toUpperCase()} run yet. Run ${candidateVersion.toUpperCase()} on the same dataset to compare it with ${baselineVersion.toUpperCase()}. No numbers are estimated.`;
  } else if (!datasetConsistent) {
    pendingReason = `${baselineVersion.toUpperCase()} and ${candidateVersion.toUpperCase()} were scored on different datasets, so deltas are withheld. Re-run both on the same dataset version.`;
  }

  const excludedRunNote = rateLimitedExclusionNote(runs);
  if ((!baseline || !candidate) && excludedRunNote) {
    pendingReason = excludedRunNote;
  }

  const datasetNote =
    baseline && candidate
      ? datasetConsistent
        ? `Both runs used dataset ${baseline.run.dataset_version} (${baseline.run.dataset_size} tickets).`
        : `Baseline used ${baseline.run.dataset_version} (${baseline.run.dataset_size} tickets); candidate used ${candidate.run.dataset_version} (${candidate.run.dataset_size} tickets).`
      : null;

  return {
    baselineVersion,
    candidateVersion,
    baseline,
    candidate,
    comparable: datasetConsistent,
    datasetConsistent,
    datasetNote,
    fields,
    categories,
    improvedCategories: categories.filter((row) => row.change === "improved"),
    degradedCategories: categories.filter((row) => row.change === "degraded"),
    unchangedCategories: categories.filter((row) => row.change === "unchanged"),
    weaknesses: weaknessSource
      ? [
          ...topConfusions(
            weaknessSource.metrics.confusion.category,
            "category",
            4
          ),
          ...topConfusions(
            weaknessSource.metrics.confusion.urgency,
            "urgency",
            2
          ),
        ].slice(0, 4)
      : [],
    bestPerforming,
    failedDelta:
      baseline && candidate
        ? candidate.metrics.failedCount - baseline.metrics.failedCount
        : null,
    pendingReason,
    excludedRunNote,
  };
}

/** Signed percentage points for the UI, or an em dash when not comparable. */
export function formatPercentagePointDelta(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return "—";
  const rounded = Math.round(delta * 10) / 10;
  if (rounded === 0) return "0.0 pp";
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)} pp`;
}
