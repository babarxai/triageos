import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import {
  EVAL_DATASET_SIZE,
  EVAL_DATASET_VERSION,
} from "@/lib/eval/dataset";
import {
  computeEvalMetrics,
  listIncorrectPredictions,
  type EvalEvaluatedTicket,
  type EvalMetrics,
} from "@/lib/eval/metrics";
import {
  buildPromptComparison,
  type PromptComparison,
} from "@/lib/eval/comparison";
import type {
  EvalPredictionRecord,
  EvalRunDetail,
  EvalRunItemRecord,
  EvalRunRecord,
  EvalRunSummary,
} from "@/lib/eval/types";

const RUN_COLUMNS = [
  "id",
  "workspace_id",
  "prompt_version",
  "provider",
  "model",
  "status",
  "dataset_version",
  "dataset_size",
  "processed_count",
  "started_at",
  "completed_at",
  "created_by",
  "created_at",
].join(", ");

const ITEM_COLUMNS = [
  "id",
  "run_id",
  "workspace_id",
  "dataset_key",
  "subject",
  "expected_category",
  "expected_urgency",
  "expected_team",
  "position",
  "created_at",
].join(", ");

const PREDICTION_COLUMNS = [
  "id",
  "run_id",
  "run_item_id",
  "workspace_id",
  "predicted_category",
  "predicted_urgency",
  "predicted_team",
  "confidence",
  "reason",
  "status",
  "error_code",
  "latency_ms",
  "created_at",
].join(", ");

const MAX_HISTORY_RUNS = 10;

export interface EvalSelectedRun extends EvalRunDetail {
  inaccurate: EvalEvaluatedTicket[];
}

export interface EvalPageData {
  configured: boolean;
  error: boolean;
  dataset: { size: number; version: string };
  runs: EvalRunSummary[];
  selected: EvalSelectedRun | null;
  comparison: PromptComparison;
}

function joinEvaluated(
  items: ReadonlyArray<EvalRunItemRecord>,
  predictions: ReadonlyArray<EvalPredictionRecord>
): EvalEvaluatedTicket[] {
  const itemsById = new Map(items.map((item) => [item.id, item]));

  return predictions.flatMap((prediction) => {
    const item = itemsById.get(prediction.run_item_id);
    if (!item) return [];

    return [
      {
        dataset_key: item.dataset_key,
        subject: item.subject,
        expected_category: item.expected_category,
        expected_urgency: item.expected_urgency,
        expected_team: item.expected_team,
        predicted_category: prediction.predicted_category,
        predicted_urgency: prediction.predicted_urgency,
        predicted_team: prediction.predicted_team,
        status: prediction.status,
        confidence: prediction.confidence,
        reason: prediction.reason,
        error_code: prediction.error_code,
        latency_ms: prediction.latency_ms,
      },
    ];
  });
}

function metricsFor(tickets: EvalEvaluatedTicket[]): EvalMetrics | null {
  return tickets.length === 0 ? null : computeEvalMetrics(tickets);
}

export async function getEvalPageData(
  workspaceId: string,
  selectedRunId?: string
): Promise<EvalPageData> {
  const fallback: EvalPageData = {
    configured: isSupabaseConfigured(),
    error: false,
    dataset: { size: EVAL_DATASET_SIZE, version: EVAL_DATASET_VERSION },
    runs: [],
    selected: null,
    comparison: { v1: null, v2: null, comparable: false },
  };

  if (!isSupabaseConfigured()) {
    return { ...fallback, error: true };
  }

  const supabase = await createClient();
  const { data: runRows, error: runError } = await supabase
    .from("eval_runs")
    .select(RUN_COLUMNS)
    .eq("workspace_id", workspaceId)
    .order("started_at", { ascending: false })
    .limit(MAX_HISTORY_RUNS);

  if (runError) {
    return { ...fallback, error: true };
  }

  const runs = (runRows ?? []) as unknown as EvalRunRecord[];
  if (runs.length === 0) {
    return { ...fallback, configured: true };
  }

  const runIds = runs.map((run) => run.id);
  const [itemsResult, predictionsResult] = await Promise.all([
    supabase
      .from("eval_run_items")
      .select(ITEM_COLUMNS)
      .eq("workspace_id", workspaceId)
      .in("run_id", runIds)
      .limit(1000),
    supabase
      .from("eval_predictions")
      .select(PREDICTION_COLUMNS)
      .eq("workspace_id", workspaceId)
      .in("run_id", runIds)
      .limit(1000),
  ]);

  const queryError = Boolean(itemsResult.error || predictionsResult.error);
  const items = (itemsResult.data ?? []) as unknown as EvalRunItemRecord[];
  const predictions = (predictionsResult.data ?? []) as unknown as EvalPredictionRecord[];

  const itemsByRun = new Map<string, EvalRunItemRecord[]>();
  for (const item of items) {
    const list = itemsByRun.get(item.run_id);
    if (list) list.push(item);
    else itemsByRun.set(item.run_id, [item]);
  }

  const predictionsByRun = new Map<string, EvalPredictionRecord[]>();
  for (const prediction of predictions) {
    const list = predictionsByRun.get(prediction.run_id);
    if (list) list.push(prediction);
    else predictionsByRun.set(prediction.run_id, [prediction]);
  }

  const summaries: EvalRunSummary[] = runs.map((run) => {
    const runItems = itemsByRun.get(run.id) ?? [];
    const runPredictions = predictionsByRun.get(run.id) ?? [];
    const evaluated = joinEvaluated(runItems, runPredictions);
    return {
      run,
      metrics: metricsFor(evaluated),
      evaluatedCount: evaluated.length,
    };
  });

  const selectedSummary =
    summaries.find((summary) => summary.run.id === selectedRunId) ?? summaries[0];
  const selectedItems = itemsByRun.get(selectedSummary.run.id) ?? [];
  const selectedPredictions = predictionsByRun.get(selectedSummary.run.id) ?? [];
  const selectedEvaluated = joinEvaluated(selectedItems, selectedPredictions);

  const selected: EvalSelectedRun = {
    ...selectedSummary,
    items: selectedItems,
    predictions: selectedPredictions,
    inaccurate: listIncorrectPredictions(selectedEvaluated),
  };

  return {
    configured: true,
    error: queryError,
    dataset: { size: EVAL_DATASET_SIZE, version: EVAL_DATASET_VERSION },
    runs: summaries,
    selected,
    comparison: buildPromptComparison(summaries),
  };
}
