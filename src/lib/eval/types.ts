import type { TriagePromptVersion } from "@/lib/prompt-versions";
import type { EvalMetrics } from "@/lib/eval/metrics";

/** One `public.eval_runs` row. */
export interface EvalRunRecord {
  id: string;
  workspace_id: string;
  prompt_version: TriagePromptVersion;
  provider: string;
  model: string;
  status: "running" | "completed" | "failed";
  dataset_version: string;
  dataset_size: number;
  processed_count: number;
  started_at: string;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
}

/** One `public.eval_run_items` row: expected labels copied from the dataset. */
export interface EvalRunItemRecord {
  id: string;
  run_id: string;
  workspace_id: string;
  dataset_key: string;
  subject: string;
  expected_category: string;
  expected_urgency: string;
  expected_team: string;
  position: number;
  created_at: string;
}

/** One `public.eval_predictions` row: model output only. */
export interface EvalPredictionRecord {
  id: string;
  run_id: string;
  run_item_id: string;
  workspace_id: string;
  predicted_category: string | null;
  predicted_urgency: string | null;
  predicted_team: string | null;
  confidence: number | null;
  reason: string | null;
  status: "success" | "failed";
  error_code: string | null;
  latency_ms: number;
  created_at: string;
}

export interface EvalRunSummary {
  run: EvalRunRecord;
  metrics: EvalMetrics | null;
  evaluatedCount: number;
}

export interface EvalRunDetail extends EvalRunSummary {
  items: EvalRunItemRecord[];
  predictions: EvalPredictionRecord[];
}
