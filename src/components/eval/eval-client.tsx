"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Play,
  Timer,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatAccuracy,
  mismatchedFields,
  type EvalEvaluatedTicket,
  type EvalFieldMetrics,
  type EvalMetrics,
  type ConfusionMatrix,
} from "@/lib/eval/metrics";
import type { PromptComparison } from "@/lib/eval/comparison";
import {
  formatPercentagePointDelta,
  type CategoryComparison,
  type FieldComparison,
  type OptimizationResults,
  type PromptBenchmark,
} from "@/lib/eval/optimization";
import type { EvalRunRecord, EvalRunSummary } from "@/lib/eval/types";
import {
  formatRunStatus,
  type EvalRunStatus,
} from "@/lib/eval/run-state";
import {
  EvalRunLock,
  runEvalLoop,
  type EvalLoopPhase,
} from "@/lib/eval/reliability";
import {
  TRIAGE_CATEGORY_LABELS,
  TRIAGE_TEAM_LABELS,
  TRIAGE_URGENCY_LABELS,
  type TriageCategory,
  type TriageTeam,
  type TriageUrgency,
} from "@/lib/validations/triage";
import {
  DEFAULT_TRIAGE_PROMPT_VERSION,
  TRIAGE_PROMPT_VERSION_DESCRIPTIONS,
  TRIAGE_PROMPT_VERSION_LABELS,
  TRIAGE_PROMPT_VERSIONS,
  type TriagePromptVersion,
} from "@/lib/prompt-versions";
import { formatDateTime } from "@/lib/queue/display";
import { EVAL_MAX_STEP_BATCH } from "@/lib/validations/eval";
import { cn } from "@/lib/utils";

export interface EvalClientSelected {
  run: EvalRunRecord;
  metrics: EvalMetrics | null;
  evaluatedCount: number;
  inaccurate: EvalEvaluatedTicket[];
}

interface EvalClientProps {
  runs: EvalRunSummary[];
  selected: EvalClientSelected | null;
  comparison: PromptComparison;
  optimization: OptimizationResults;
  dataset: { size: number; version: string };
  canRun: boolean;
  initialError: boolean;
  /** Pause between step requests, resolved on the server (default 20 s). */
  stepDelayMs: number;
}

interface ProgressState {
  processed: number;
  total: number;
  version: TriagePromptVersion;
  phase: EvalLoopPhase;
}

function statusVariant(
  status: EvalRunStatus
): "neutral" | "blue" | "critical" {
  if (status === "running") return "blue";
  if (status === "failed") return "critical";
  return "neutral";
}

function fieldLabel(field: "category" | "urgency" | "team"): string {
  if (field === "category") return "Category";
  if (field === "urgency") return "Urgency";
  return "Team";
}

function categoryLabel(value: string | null): string {
  if (!value) return "Unclassified";
  return TRIAGE_CATEGORY_LABELS[value as TriageCategory] ?? value;
}

function urgencyLabel(value: string | null): string {
  if (!value) return "Unclassified";
  return TRIAGE_URGENCY_LABELS[value as TriageUrgency] ?? value;
}

function teamLabel(value: string | null): string {
  if (!value) return "Unclassified";
  return TRIAGE_TEAM_LABELS[value as TriageTeam] ?? value;
}

function AccuracyStat({
  label,
  metrics,
  detail,
}: {
  label: string;
  metrics: EvalFieldMetrics;
  detail?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
        {formatAccuracy(metrics.accuracy)}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        {metrics.correct} correct · {metrics.incorrect} incorrect
        {detail ? ` · ${detail}` : ""}
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-blue-600"
          style={{ width: `${Math.round((metrics.accuracy ?? 0) * 100)}%` }}
        />
      </div>
    </div>
  );
}

function ConfusionTable({
  title,
  matrix,
  labels,
}: {
  title: string;
  matrix: ConfusionMatrix;
  labels: Record<string, string>;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <header className="border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Rows are the dataset’s expected label; columns are the model output.
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              <th scope="col" className="px-3 py-2 font-medium text-slate-500">
                Expected ↓ / Predicted →
              </th>
              {matrix.columnLabels.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="whitespace-nowrap px-3 py-2 text-right font-medium text-slate-500"
                >
                  {labels[column] ?? column}
                </th>
              ))}
              <th
                scope="col"
                className="whitespace-nowrap px-3 py-2 text-right font-medium text-slate-700"
              >
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.expected} className="border-b border-slate-100 last:border-0">
                <th scope="row" className="whitespace-nowrap px-3 py-2 font-medium text-slate-700">
                  {labels[row.expected] ?? row.expected}
                </th>
                {matrix.columnLabels.map((column, index) => {
                  const count = row.counts[index];
                  const correct = column === row.expected;
                  return (
                    <td
                      key={column}
                      className={cn(
                        "whitespace-nowrap px-3 py-2 text-right tabular-nums",
                        correct && count > 0
                          ? "bg-blue-50 font-semibold text-blue-700"
                          : count > 0
                            ? "text-slate-700"
                            : "text-slate-300"
                      )}
                    >
                      {count}
                    </td>
                  );
                })}
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                  {row.total}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50/60">
              <th scope="row" className="px-3 py-2 text-left font-medium text-slate-700">
                Predicted total
              </th>
              {matrix.columnTotals.map((total, index) => (
                <td
                  key={matrix.columnLabels[index]}
                  className="px-3 py-2 text-right font-medium tabular-nums text-slate-700"
                >
                  {total}
                </td>
              ))}
              <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                {matrix.total}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function ComparisonColumn({
  version,
  summary,
  other,
}: {
  version: TriagePromptVersion;
  summary: PromptComparison["v1"] | null;
  other: TriagePromptVersion;
}) {
  if (!summary) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-5">
        <p className="text-sm font-semibold text-slate-900">
          {TRIAGE_PROMPT_VERSION_LABELS[version]}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          No completed {TRIAGE_PROMPT_VERSION_LABELS[version]} run yet. Run{" "}
          {TRIAGE_PROMPT_VERSION_LABELS[version]} on the 100-ticket dataset to
          compare it with {TRIAGE_PROMPT_VERSION_LABELS[other]}. No numbers are
          estimated before a run exists.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-900">
          {TRIAGE_PROMPT_VERSION_LABELS[version]}
        </p>
        <Badge variant="neutral">{summary.completedRunCount} run(s)</Badge>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div>
          <dt className="text-slate-500">Overall accuracy</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(summary.metrics.overall.accuracy)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Category</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(summary.metrics.category.accuracy)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Urgency</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(summary.metrics.urgency.accuracy)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Team</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(summary.metrics.team.accuracy)}
          </dd>
        </div>
      </dl>
      <p className="mt-4 text-[11px] text-slate-500">
        Latest completed run · {formatDateTime(summary.latestRun.completed_at)}
      </p>
      <p className="mt-1 text-[11px] text-slate-500">
        {summary.metrics.successCount} successful · {summary.metrics.failedCount}{" "}
        failed calls
      </p>
    </div>
  );
}

function BenchmarkCard({
  benchmark,
  version,
  role,
}: {
  benchmark: PromptBenchmark | null;
  version: TriagePromptVersion;
  role: "Baseline" | "Candidate";
}) {
  if (!benchmark) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-5">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-slate-900">
            {TRIAGE_PROMPT_VERSION_LABELS[version]}
          </p>
          <Badge variant="neutral">{role}</Badge>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          No completed {TRIAGE_PROMPT_VERSION_LABELS[version]} run yet. Nothing
          is estimated; run this version on the labelled dataset to populate it.
        </p>
      </div>
    );
  }

  const metrics = benchmark.metrics;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {TRIAGE_PROMPT_VERSION_LABELS[version]}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {TRIAGE_PROMPT_VERSION_DESCRIPTIONS[version]}
          </p>
        </div>
        <Badge variant={role === "Baseline" ? "neutral" : "blue"}>{role}</Badge>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div>
          <dt className="text-slate-500">Overall accuracy</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(metrics.overall.accuracy)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Category</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(metrics.category.accuracy)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Urgency</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(metrics.urgency.accuracy)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Team</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-950">
            {formatAccuracy(metrics.team.accuracy)}
          </dd>
        </div>
      </dl>
      <p className="mt-4 text-[11px] text-slate-500">
        Latest completed run · {formatDateTime(benchmark.run.completed_at)}
      </p>
      <p className="mt-1 text-[11px] text-slate-500">
        {metrics.successCount} successful · {metrics.failedCount} failed/invalid
        calls · dataset {benchmark.run.dataset_version}
      </p>
    </div>
  );
}

function FieldDeltaCard({ comparison }: { comparison: FieldComparison }) {
  const label =
    comparison.field === "overall"
      ? "Overall"
      : comparison.field === "category"
        ? "Category"
        : comparison.field === "urgency"
          ? "Urgency"
          : "Team";

  const deltaClass =
    comparison.deltaPp === null
      ? "text-slate-400"
      : comparison.deltaPp > 0
        ? "text-blue-700"
        : comparison.deltaPp < 0
          ? "text-red-700"
          : "text-slate-600";

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {label} change
      </p>
      <p className={cn("mt-1 text-2xl font-semibold tracking-tight", deltaClass)}>
        {formatPercentagePointDelta(comparison.deltaPp)}
      </p>
      <p className="mt-1 text-[11px] text-slate-500">
        {formatAccuracy(comparison.baseline)} → {formatAccuracy(comparison.candidate)}
      </p>
    </div>
  );
}

function categoryName(value: string): string {
  if (value === "unclassified") return "Unclassified";
  return TRIAGE_CATEGORY_LABELS[value as TriageCategory] ?? value;
}

function urgencyName(value: string): string {
  if (value === "unclassified") return "Unclassified";
  return TRIAGE_URGENCY_LABELS[value as TriageUrgency] ?? value;
}

function CategoryChangeBadge({ comparison }: { comparison: CategoryComparison }) {
  if (comparison.change === "improved") {
    return <Badge variant="blue">Improved</Badge>;
  }
  if (comparison.change === "degraded") {
    return <Badge variant="critical">Degraded</Badge>;
  }
  if (comparison.change === "unchanged") {
    return <Badge variant="neutral">Unchanged</Badge>;
  }
  return <Badge variant="neutral">Not compared</Badge>;
}

function OptimizationBreakdown({
  title,
  rows,
  emptyLabel,
}: {
  title: string;
  rows: CategoryComparison[];
  emptyLabel: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {title}
      </p>
      {rows.length === 0 ? (
        <p className="mt-1.5 text-xs text-slate-500">{emptyLabel}</p>
      ) : (
        <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
          {rows.map((row) => (
            <li key={row.category} className="flex items-center justify-between gap-2">
              <span>{categoryName(row.category)}</span>
              <span className="tabular-nums text-slate-500">
                {formatPercentagePointDelta(row.deltaPp)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OptimizationSection({
  optimization,
}: {
  optimization: OptimizationResults;
}) {
  return (
    <section className="mt-6">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Prompt optimization results
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Baseline{" "}
            {TRIAGE_PROMPT_VERSION_LABELS[optimization.baselineVersion]} vs
            candidate{" "}
            {TRIAGE_PROMPT_VERSION_LABELS[optimization.candidateVersion]},
            measured on the same labelled dataset. Nothing is estimated.
          </p>
        </div>
        {optimization.bestPerforming && (
          <Badge variant="blue">
            Best measured:{" "}
            {TRIAGE_PROMPT_VERSION_LABELS[optimization.bestPerforming.version]} ·{" "}
            {formatAccuracy(optimization.bestPerforming.accuracy)}
          </Badge>
        )}
      </div>

      {optimization.pendingReason && (
        <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
          {optimization.pendingReason}
        </p>
      )}

      {optimization.excludedRunNote &&
        optimization.excludedRunNote !== optimization.pendingReason && (
          <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700">
            {optimization.excludedRunNote}
          </p>
        )}

      <div className="grid gap-4 sm:grid-cols-2">
        <BenchmarkCard
          benchmark={optimization.baseline}
          version={optimization.baselineVersion}
          role="Baseline"
        />
        <BenchmarkCard
          benchmark={optimization.candidate}
          version={optimization.candidateVersion}
          role="Candidate"
        />
      </div>

      {optimization.comparable && (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {optimization.fields.map((field) => (
              <FieldDeltaCard key={field.field} comparison={field} />
            ))}
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Per-category performance
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {optimization.datasetNote} Failed calls count as incorrect.
                </p>
              </div>
              <span className="text-[11px] text-slate-500">
                {optimization.failedDelta === null
                  ? ""
                  : `Failed calls: ${
                      optimization.failedDelta > 0 ? "+" : ""
                    }${optimization.failedDelta} vs baseline`}
              </span>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                    <th scope="col" className="px-4 py-2 font-medium">Category</th>
                    <th scope="col" className="px-3 py-2 font-medium">Baseline</th>
                    <th scope="col" className="px-3 py-2 font-medium">Candidate</th>
                    <th scope="col" className="px-3 py-2 font-medium">Change</th>
                    <th scope="col" className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {optimization.categories.map((row) => (
                    <tr
                      key={row.category}
                      className="border-b border-slate-100 last:border-0"
                    >
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {categoryName(row.category)}
                        <span className="ml-1 text-[11px] font-normal text-slate-500">
                          ({row.baselineTotal} baseline · {row.candidateTotal} candidate)
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-700">
                        {formatAccuracy(row.baseline)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-700">
                        {formatAccuracy(row.candidate)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-700">
                        {formatPercentagePointDelta(row.deltaPp)}
                      </td>
                      <td className="px-4 py-2.5">
                        <CategoryChangeBadge comparison={row} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <OptimizationBreakdown
              title="Categories improved"
              rows={optimization.improvedCategories}
              emptyLabel="No category improved on this dataset."
            />
            <OptimizationBreakdown
              title="Categories degraded"
              rows={optimization.degradedCategories}
              emptyLabel="No category degraded on this dataset."
            />
            <OptimizationBreakdown
              title="Unchanged / not comparable"
              rows={optimization.unchangedCategories}
              emptyLabel="No category scored identically without a data gap."
            />
          </div>
        </>
      )}

      {!optimization.comparable && optimization.datasetNote && (
        <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
          {optimization.datasetNote} Deltas, category changes and the best-prompt
          call are withheld until both runs share one dataset.
        </p>
      )}

      {optimization.weaknesses.length > 0 && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">
            Remaining classification weaknesses
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Most frequent off-diagonal confusions in the{" "}
            {optimization.candidate
              ? TRIAGE_PROMPT_VERSION_LABELS[optimization.candidate.version]
              : TRIAGE_PROMPT_VERSION_LABELS[optimization.baselineVersion]}{" "}
            run.
          </p>
          <ul className="mt-2 space-y-1 text-xs text-slate-700">
            {optimization.weaknesses.map((pair) => (
              <li
                key={`${pair.field}-${pair.expected}-${pair.predicted}`}
                className="flex flex-wrap items-center gap-1.5"
              >
                <Badge variant="neutral">
                  {pair.field === "category" ? "Category" : "Urgency"}
                </Badge>
                <span>
                  {pair.field === "category"
                    ? categoryName(pair.expected)
                    : urgencyName(pair.expected)}{" "}
                  →{" "}
                  {pair.field === "category"
                    ? categoryName(pair.predicted)
                    : urgencyName(pair.predicted)}
                </span>
                <span className="text-slate-500">
                  {pair.count} ticket(s)
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
        Production triage remains on{" "}
        {TRIAGE_PROMPT_VERSION_LABELS[DEFAULT_TRIAGE_PROMPT_VERSION]}. A prompt
        becomes the runtime default only after a completed run on the full
        dataset shows an evidence-backed improvement and the switch is explicitly
        approved; this view never changes the default by itself.
      </p>
    </section>
  );
}

const evalRunLock = new EvalRunLock();

export function EvalClient({
  runs,
  selected,
  comparison,
  optimization,
  dataset,
  canRun,
  initialError,
  stepDelayMs,
}: EvalClientProps) {
  const router = useRouter();
  const [version, setVersion] = React.useState<TriagePromptVersion>(
    TRIAGE_PROMPT_VERSIONS[TRIAGE_PROMPT_VERSIONS.length - 1]
  );
  const [isRunning, setIsRunning] = React.useState(false);
  const [progress, setProgress] = React.useState<ProgressState | null>(null);
  const [waitingMs, setWaitingMs] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const countdownRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const stopStepCountdown = React.useCallback(() => {
    if (countdownRef.current !== null) {
      clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
    setWaitingMs(null);
  }, []);

  const startStepCountdown = React.useCallback((waitMs: number) => {
    if (countdownRef.current !== null) {
      clearInterval(countdownRef.current);
    }
    const startedAt = Date.now();
    setWaitingMs(waitMs);
    countdownRef.current = setInterval(() => {
      const remaining = waitMs - (Date.now() - startedAt);
      if (remaining <= 0) {
        if (countdownRef.current !== null) {
          clearInterval(countdownRef.current);
          countdownRef.current = null;
        }
        setWaitingMs(0);
        return;
      }
      setWaitingMs(remaining);
    }, 500);
  }, []);

  React.useEffect(() => {
    return () => {
      if (countdownRef.current !== null) {
        clearInterval(countdownRef.current);
      }
    };
  }, []);

  async function advanceRun(
    runId: string,
    promptVersion: TriagePromptVersion,
    initialProcessed: number
  ) {
    if (!evalRunLock.tryAcquire(runId)) {
      throw new Error(
        "An evaluation loop is already running for this run. Wait for it to finish, then continue."
      );
    }

    try {
      const result = await runEvalLoop({
        initialProcessed,
        total: dataset.size,
        delayMs: stepDelayMs,
        step: async (processedSoFar) => {
          const stepResponse = await fetch(`/api/eval/runs/${runId}/step`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ batch_size: EVAL_MAX_STEP_BATCH }),
          });
          const step: unknown = await stepResponse.json().catch(() => null);
          const stepRecord =
            step && typeof step === "object"
              ? (step as Record<string, unknown>)
              : null;

          const rawStatus = stepRecord?.status;
          const status: "running" | "completed" | "failed" =
            rawStatus === "completed" || rawStatus === "failed"
              ? rawStatus
              : "running";

          return {
            ok: stepResponse.ok && stepRecord?.ok === true,
            status,
            processed:
              typeof stepRecord?.processed === "number"
                ? stepRecord.processed
                : processedSoFar,
            total: dataset.size,
            done: stepRecord?.done === true,
            rateLimited:
              typeof stepRecord?.rateLimited === "number"
                ? stepRecord.rateLimited
                : 0,
            message:
              typeof stepRecord?.message === "string"
                ? stepRecord.message
                : null,
          };
        },
        onProgress: ({ processed, phase }) =>
          setProgress({
            processed,
            total: dataset.size,
            version: promptVersion,
            phase,
          }),
        onWaiting: (waitMs) => startStepCountdown(waitMs),
      });

      if (result.status === "failed") {
        if (result.rateLimited > 0) {
          throw new Error(
            `The AI provider rate-limited ${result.rateLimited} call(s). The run was marked failed after ${result.processed} of ${result.total} tickets, and its stored predictions are kept for review. Start a new run once the provider quota window resets.`
          );
        }
        throw new Error(result.message ?? "The evaluation run failed.");
      }

      setProgress({
        processed: result.processed,
        total: result.total,
        version: promptVersion,
        phase: "running",
      });
    } finally {
      stopStepCountdown();
      evalRunLock.release(runId);
    }
  }

  async function startEvaluation() {
    if (isRunning) return;

    setIsRunning(true);
    setError(null);
    setProgress({ processed: 0, total: dataset.size, version, phase: "running" });

    try {
      const createResponse = await fetch("/api/eval/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt_version: version }),
      });
      const created: unknown = await createResponse.json().catch(() => null);
      const createdRecord =
        created && typeof created === "object"
          ? (created as Record<string, unknown>)
          : null;

      if (
        !createResponse.ok ||
        !createdRecord ||
        createdRecord.ok !== true ||
        typeof createdRecord.runId !== "string"
      ) {
        throw new Error(
          typeof createdRecord?.message === "string"
            ? createdRecord.message
            : "The evaluation run could not be started."
        );
      }

      await advanceRun(createdRecord.runId, version, 0);

      // Drop any ?run= selection so the refresh selects the newest run.
      router.replace("/eval");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "The evaluation run failed."
      );
      // The step route may have marked the run failed; reload its stored state.
      router.refresh();
    } finally {
      setIsRunning(false);
    }
  }

  async function continueEvaluation() {
    if (!selected || selected.run.status !== "running" || isRunning) return;

    setIsRunning(true);
    setError(null);
    setProgress({
      processed: selected.run.processed_count,
      total: selected.run.dataset_size,
      version: selected.run.prompt_version,
      phase: "running",
    });

    try {
      await advanceRun(
        selected.run.id,
        selected.run.prompt_version,
        selected.run.processed_count
      );
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "The evaluation run failed."
      );
      router.refresh();
    } finally {
      setIsRunning(false);
    }
  }

  const selectedMetrics = selected?.metrics ?? null;

  return (
    <div className="mx-auto max-w-[1200px] px-8 py-7">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
            Eval
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Evaluate triage accuracy against a labelled {dataset.size}-ticket
            dataset. Expected labels are stored separately from model
            predictions, and runs only start when you ask for one.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="neutral">Dataset {dataset.version}</Badge>
          <Badge variant="neutral">{dataset.size} tickets</Badge>
        </div>
      </header>

      <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Start an evaluation run
            </h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">
              Runs call the configured AI provider only after you press the
              button, in bounded batches of {EVAL_MAX_STEP_BATCH}. Each run is
              stored with its prompt version, model, timestamps and status.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="prompt-version" className="text-xs font-medium text-slate-600">
              Prompt
            </label>
            <select
              id="prompt-version"
              value={version}
              disabled={isRunning}
              onChange={(event) =>
                setVersion(event.target.value as TriagePromptVersion)
              }
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15"
            >
              {TRIAGE_PROMPT_VERSIONS.map((option) => (
                <option key={option} value={option}>
                  {TRIAGE_PROMPT_VERSION_LABELS[option]}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={startEvaluation}
              disabled={!canRun || isRunning}
            >
              {isRunning ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Play className="h-4 w-4" aria-hidden />
              )}
              {isRunning ? "Running…" : "Run evaluation"}
            </Button>
          </div>
        </div>

        {!canRun && (
          <p className="mt-3 text-xs text-amber-700">
            Your role can view evaluations but not start runs.
          </p>
        )}

        {progress && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                {TRIAGE_PROMPT_VERSION_LABELS[progress.version]} run ·{" "}
                {progress.processed} of {progress.total} tickets evaluated
              </span>
              <span className="tabular-nums">
                {Math.round((progress.processed / progress.total) * 100)}%
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-blue-600 transition-[width] duration-300"
                style={{
                  width: `${Math.round(
                    (progress.processed / progress.total) * 100
                  )}%`,
                }}
              />
            </div>
            {waitingMs !== null && (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {waitingMs > 0
                  ? `Pacing: next batch in ${Math.ceil(
                      waitingMs / 1000
                    )}s so the run stays inside the provider rate limit.`
                  : "Pacing complete — starting the next batch…"}
              </p>
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}
      </section>

      {initialError && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            Evaluation history could not be loaded. No metrics are shown while
            the data source is unavailable.
          </span>
        </div>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Run history</h2>
            <span className="text-[11px] text-slate-500">
              Latest {runs.length} run(s)
            </span>
          </header>
          {runs.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50">
                <FlaskConical className="h-4 w-4 text-slate-400" aria-hidden />
              </span>
              <p className="mt-3 text-sm font-semibold text-slate-900">
                No evaluation runs yet
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
                Start a run above to score the current triage prompt against the
                labelled dataset.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                    <th scope="col" className="px-4 py-2 font-medium">Prompt</th>
                    <th scope="col" className="px-3 py-2 font-medium">Status</th>
                    <th scope="col" className="px-3 py-2 font-medium">Progress</th>
                    <th scope="col" className="px-3 py-2 font-medium">Accuracy</th>
                    <th scope="col" className="px-4 py-2 font-medium">Started</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((summary) => {
                    const isSelected =
                      selected?.run.id === summary.run.id;
                    return (
                      <tr
                        key={summary.run.id}
                        className={cn(
                          "border-b border-slate-100 last:border-0",
                          isSelected ? "bg-blue-50/60" : "hover:bg-slate-50/70"
                        )}
                      >
                        <td className="px-4 py-2.5">
                          <Link
                            href={`/eval?run=${summary.run.id}`}
                            className="font-medium text-blue-700 hover:text-blue-800 hover:underline"
                          >
                            {TRIAGE_PROMPT_VERSION_LABELS[summary.run.prompt_version]}
                          </Link>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {summary.run.model}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              (summary.metrics?.rateLimitedCount ?? 0) > 0
                                ? "critical"
                                : statusVariant(summary.run.status)
                            }
                          >
                            {(summary.metrics?.rateLimitedCount ?? 0) > 0
                              ? "Invalid benchmark"
                              : formatRunStatus(summary.run.status)}
                          </Badge>
                          {(summary.metrics?.rateLimitedCount ?? 0) > 0 && (
                            <p className="mt-0.5 whitespace-nowrap text-[10px] font-medium text-red-600">
                              {summary.metrics?.rateLimitedCount} rate-limited
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-600">
                          {summary.run.processed_count}/{summary.run.dataset_size}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700">
                          {summary.metrics &&
                          (summary.metrics.rateLimitedCount ?? 0) === 0
                            ? formatAccuracy(summary.metrics.overall.accuracy)
                            : summary.evaluatedCount > 0
                              ? "—"
                              : "Not scored"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                          {formatDateTime(summary.run.started_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Selected run
            </h2>
            {selected && (
              <Badge
                variant={
                  (selected.metrics?.rateLimitedCount ?? 0) > 0
                    ? "critical"
                    : statusVariant(selected.run.status)
                }
              >
                {(selected.metrics?.rateLimitedCount ?? 0) > 0
                  ? "Invalid benchmark"
                  : formatRunStatus(selected.run.status)}
              </Badge>
            )}
          </div>
          {selected ? (
            <>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <dt className="text-slate-500">Prompt version</dt>
                  <dd className="font-medium text-slate-900">
                    {TRIAGE_PROMPT_VERSION_LABELS[selected.run.prompt_version]}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Provider / model</dt>
                  <dd className="truncate font-medium text-slate-900">
                    {selected.run.provider} / {selected.run.model}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Dataset</dt>
                  <dd className="font-medium text-slate-900">
                    {selected.run.dataset_version}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Evaluated</dt>
                  <dd className="font-medium text-slate-900">
                    {selected.evaluatedCount} / {selected.run.dataset_size}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Started</dt>
                  <dd className="font-medium text-slate-900">
                    {formatDateTime(selected.run.started_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Completed</dt>
                  <dd className="font-medium text-slate-900">
                    {formatDateTime(selected.run.completed_at)}
                  </dd>
                </div>
              </dl>
              {selected.run.status === "running" && (
                <div className="mt-3 space-y-2">
                  <p className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-2 text-[11px] leading-relaxed text-blue-800">
                    This run is still in progress. Accuracy below is interim and
                    covers only the tickets evaluated so far.
                  </p>
                  {canRun && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={continueEvaluation}
                      disabled={isRunning}
                    >
                      {isRunning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden />
                      )}
                      Continue this run
                    </Button>
                  )}
                </div>
              )}
              {selected.run.status === "failed" && (
                <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] leading-relaxed text-red-700">
                  This run failed. Its predictions are shown for review but it is
                  excluded from the prompt comparison.
                </p>
              )}
              {(selectedMetrics?.rateLimitedCount ?? 0) > 0 && (
                <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] leading-relaxed text-red-700">
                  {selectedMetrics?.rateLimitedCount} provider call(s) were
                  rate-limited (HTTP 429). Those calls are not prompt mistakes:
                  they are excluded from every accuracy denominator, and this run
                  is not treated as a valid benchmark.
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Start a run to see its configuration and metrics.
            </p>
          )}
        </section>
      </div>

      {selectedMetrics && selected && (
        <>
          <section className="mt-6">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              Accuracy
              <span className="ml-2 font-normal text-slate-500">
                {selectedMetrics.rateLimitedCount > 0
                  ? "Excluded from comparison"
                  : selected.run.status === "completed"
                    ? "Completed run"
                    : "Interim result"}
              </span>
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <AccuracyStat
                label="Overall (all three fields)"
                metrics={selectedMetrics.overall}
                detail={`${selectedMetrics.successCount} successful calls`}
              />
              <AccuracyStat label="Category" metrics={selectedMetrics.category} />
              <AccuracyStat label="Urgency" metrics={selectedMetrics.urgency} />
              <AccuracyStat
                label="Team"
                metrics={selectedMetrics.team}
                detail={
                  selectedMetrics.averageLatencyMs === null
                    ? undefined
                    : `${selectedMetrics.averageLatencyMs} ms avg`
                }
              />
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Failed model calls count as incorrect predictions (
              {selectedMetrics.failedCount} in this run) and are never dropped
              from the denominator. Rate-limited calls are counted separately (
              {selectedMetrics.rateLimitedCount}) and excluded from accuracy,
              because a quota rejection says nothing about the prompt.
            </p>
          </section>
        </>
      )}

      {!initialError && runs.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">
            V1 vs V2 prompt comparison
          </h2>
          {comparison.comparable ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <ComparisonColumn
                  version="v1"
                  summary={comparison.v1}
                  other="v2"
                />
                <ComparisonColumn
                  version="v2"
                  summary={comparison.v2}
                  other="v1"
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Comparing the latest completed run of each prompt version.
                Both runs used the same {dataset.size}-ticket dataset
                {comparison.v1 && comparison.v2 &&
                (comparison.v1.latestRun.dataset_version !==
                  comparison.v2.latestRun.dataset_version)
                  ? " version, but not the same dataset version — treat the delta with caution."
                  : ` (${dataset.version}).`}
              </p>
            </>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <ComparisonColumn version="v1" summary={comparison.v1} other="v2" />
              <ComparisonColumn version="v2" summary={comparison.v2} other="v1" />
            </div>
          )}
        </section>
      )}

      {!initialError && <OptimizationSection optimization={optimization} />}

      {selectedMetrics && selected && (
        <>
          <section className="mt-6 grid gap-4 xl:grid-cols-2">
            <ConfusionTable
              title="Category confusion matrix"
              matrix={selectedMetrics.confusion.category}
              labels={TRIAGE_CATEGORY_LABELS}
            />
            <ConfusionTable
              title="Urgency confusion matrix"
              matrix={selectedMetrics.confusion.urgency}
              labels={TRIAGE_URGENCY_LABELS}
            />
          </section>

          <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Incorrect predictions
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Expected labels come from the dataset; predicted values come
                  from the model. Nothing here is used as ground truth.
                </p>
              </div>
              <Badge variant={selected.inaccurate.length > 0 ? "high" : "neutral"}>
                {selected.inaccurate.length} ticket(s)
              </Badge>
            </header>
            {selected.inaccurate.length === 0 ? (
              <div className="flex items-center gap-2 px-4 py-8 text-sm text-slate-600">
                <CheckCircle2 className="h-4 w-4 text-blue-600" aria-hidden />
                No incorrect predictions in the evaluated tickets.
              </div>
            ) : (
              <div className="max-h-[460px] overflow-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th scope="col" className="px-4 py-2 font-medium">Ticket</th>
                      <th scope="col" className="px-3 py-2 font-medium">Field</th>
                      <th scope="col" className="px-3 py-2 font-medium">Expected</th>
                      <th scope="col" className="px-3 py-2 font-medium">Predicted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.inaccurate.map((ticket) => {
                      const fields = mismatchedFields(ticket);
                      return (
                        <tr
                          key={ticket.dataset_key}
                          className="border-b border-slate-100 last:border-0"
                        >
                          <td className="px-4 py-2.5 align-top">
                            <p className="font-medium text-slate-900">
                              {ticket.subject}
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {ticket.dataset_key}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 align-top text-slate-600">
                            {ticket.status === "failed" ? (
                              <span className="inline-flex items-center gap-1 text-red-700">
                                <XCircle className="h-3 w-3" aria-hidden />
                                {ticket.error_code ?? "call failed"}
                              </span>
                            ) : (
                              fields.map((field) => fieldLabel(field)).join(", ")
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="space-y-1 text-slate-700">
                              <p>{categoryLabel(ticket.expected_category)}</p>
                              <p>{urgencyLabel(ticket.expected_urgency)}</p>
                              <p>{teamLabel(ticket.expected_team)}</p>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="space-y-1">
                              <p
                                className={
                                  ticket.predicted_category ===
                                  ticket.expected_category
                                    ? "text-slate-400"
                                    : "font-medium text-red-700"
                                }
                              >
                                {categoryLabel(ticket.predicted_category)}
                              </p>
                              <p
                                className={
                                  ticket.predicted_urgency ===
                                  ticket.expected_urgency
                                    ? "text-slate-400"
                                    : "font-medium text-red-700"
                                }
                              >
                                {urgencyLabel(ticket.predicted_urgency)}
                              </p>
                              <p
                                className={
                                  ticket.predicted_team === ticket.expected_team
                                    ? "text-slate-400"
                                    : "font-medium text-red-700"
                                }
                              >
                                {teamLabel(ticket.predicted_team)}
                              </p>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {!selected && runs.length > 0 && !initialError && (
        <div className="mt-6 flex items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-sm text-slate-600">
          <ArrowRight className="h-4 w-4" aria-hidden />
          Select a run from the history to inspect its accuracy and errors.
        </div>
      )}
    </div>
  );
}
