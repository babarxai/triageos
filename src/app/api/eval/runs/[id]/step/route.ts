import { NextResponse } from "next/server";
import { runTriage } from "@/lib/triage/engine";
import { createTriageRuntime } from "@/lib/triage/service";
import { getEvalDatasetTicket } from "@/lib/eval/dataset";
import {
  EVAL_BATCH_SIZE,
  canRunEvaluations,
  evaluationProgress,
} from "@/lib/eval/run-state";
import {
  isDuplicatePredictionError,
  selectPendingItems,
  summarizeEvalBatch,
} from "@/lib/eval/reliability";
import { authenticateEvalActor } from "@/lib/eval/server";
import type { EvalRunRecord } from "@/lib/eval/types";
import { isUuid } from "@/lib/validations/correction";
import {
  evalRunStepSchema,
  resolveEvalBatchSize,
} from "@/lib/validations/eval";

interface StepRouteContext {
  params: Promise<{ id: string }>;
}

async function parseStepBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * Evaluates the next bounded batch of dataset tickets for one run.
 *
 * Batch size is capped at 5 so a request stays well inside serverless timeouts.
 * Every item produces exactly one prediction row (success or bounded failure);
 * the client repeats this endpoint until the run is completed.
 */
export async function POST(request: Request, context: StepRouteContext) {
  const { id } = await context.params;

  if (!isUuid(id)) {
    return NextResponse.json(
      { ok: false, message: "Invalid evaluation run id." },
      { status: 400 }
    );
  }

  const auth = await authenticateEvalActor();
  if (!auth.ok) return auth.response;

  if (!canRunEvaluations(auth.actor.role)) {
    return NextResponse.json(
      { ok: false, message: "Your role cannot run evaluations." },
      { status: 403 }
    );
  }

  const payload = await parseStepBody(request);
  if (payload === null) {
    return NextResponse.json(
      { ok: false, message: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const parsed = evalRunStepSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid step payload.",
      },
      { status: 400 }
    );
  }

  const { data: runRow, error: runError } = await auth.supabase
    .from("eval_runs")
    .select(
      "id, workspace_id, prompt_version, provider, model, status, dataset_version, dataset_size, processed_count, started_at, completed_at, created_by, created_at"
    )
    .eq("id", id)
    .eq("workspace_id", auth.actor.workspaceId)
    .maybeSingle();

  if (runError) {
    return NextResponse.json(
      { ok: false, message: "The evaluation run could not be loaded." },
      { status: 500 }
    );
  }

  if (!runRow) {
    return NextResponse.json(
      { ok: false, message: "Evaluation run not found." },
      { status: 404 }
    );
  }

  const run = runRow as unknown as EvalRunRecord;

  if (run.status !== "running") {
    const progress = evaluationProgress(run.processed_count, run.dataset_size);
    return NextResponse.json({
      ok: true,
      runId: run.id,
      processed: progress.processed,
      total: progress.total,
      percent: progress.percent,
      status: run.status,
      done: true,
      rateLimited: 0,
    });
  }

  const runtime = createTriageRuntime();
  if (!runtime.provider) {
    return NextResponse.json(
      {
        ok: false,
        code: runtime.providerErrorCode,
        message:
          "The AI provider is not configured. The run is paused and can be continued later.",
      },
      { status: 503 }
    );
  }

  const [itemsResult, predictionsResult] = await Promise.all([
    auth.supabase
      .from("eval_run_items")
      .select("id, run_id, dataset_key, subject, position")
      .eq("run_id", run.id)
      .eq("workspace_id", auth.actor.workspaceId)
      .order("position", { ascending: true }),
    auth.supabase
      .from("eval_predictions")
      .select("run_item_id")
      .eq("run_id", run.id)
      .eq("workspace_id", auth.actor.workspaceId),
  ]);

  if (itemsResult.error || predictionsResult.error) {
    return NextResponse.json(
      { ok: false, message: "Evaluation progress could not be loaded." },
      { status: 500 }
    );
  }

  type StepItem = {
    id: string;
    run_id: string;
    dataset_key: string;
    subject: string;
    position: number;
  };

  const items = (itemsResult.data ?? []) as unknown as StepItem[];
  const doneIds = new Set(
    ((predictionsResult.data ?? []) as Array<{ run_item_id: string }>).map(
      (prediction) => prediction.run_item_id
    )
  );
  const remaining = selectPendingItems(items, doneIds);
  const batch = remaining.slice(0, resolveEvalBatchSize(parsed.data));

  if (batch.length === 0) {
    const { count } = await auth.supabase
      .from("eval_predictions")
      .select("id", { count: "exact", head: true })
      .eq("run_id", run.id)
      .eq("workspace_id", auth.actor.workspaceId);

    const processed = Math.min(count ?? 0, run.dataset_size);
    const done = processed >= run.dataset_size;

    if (done) {
      await auth.supabase
        .from("eval_runs")
        .update({
          processed_count: processed,
          status: "completed",
          completed_at: new Date().toISOString(),
        })
        .eq("id", run.id)
        .eq("workspace_id", auth.actor.workspaceId);
    }

    return NextResponse.json({
      ok: true,
      runId: run.id,
      processed,
      total: run.dataset_size,
      percent: evaluationProgress(processed, run.dataset_size).percent,
      status: done ? "completed" : "running",
      done,
    });
  }

  interface PendingPrediction extends Record<string, unknown> {
    run_item_id: string;
  }

  const predictions: PendingPrediction[] = [];

  for (const item of batch) {
    const datasetTicket = getEvalDatasetTicket(item.dataset_key);

    if (!datasetTicket) {
      predictions.push({
        run_id: run.id,
        run_item_id: item.id,
        workspace_id: auth.actor.workspaceId,
        predicted_category: null,
        predicted_urgency: null,
        predicted_team: null,
        confidence: null,
        reason: null,
        status: "failed",
        error_code: "dataset_entry_missing",
        latency_ms: 0,
      });
      continue;
    }

    const result = await runTriage({
      subject: item.subject,
      body: datasetTicket.body,
      provider: runtime.provider,
      threshold: runtime.config.threshold,
      timeoutMs: runtime.config.timeoutMs,
      attemptTimeoutMs: runtime.config.attemptTimeoutMs,
      promptVersion: run.prompt_version,
    });

    const success = result.status !== "failed" && result.classification !== null;

    predictions.push({
      run_id: run.id,
      run_item_id: item.id,
      workspace_id: auth.actor.workspaceId,
      predicted_category: success ? result.classification?.category : null,
      predicted_urgency: success ? result.classification?.urgency : null,
      predicted_team: success ? result.classification?.team : null,
      confidence: success ? result.classification?.confidence : null,
      reason: success ? result.classification?.reason : null,
      status: success ? "success" : "failed",
      error_code: success ? null : result.errorCode,
      latency_ms: Math.max(0, Math.round(result.latencyMs)),
    });
  }

  const batchSummary = summarizeEvalBatch(
    predictions.map((prediction) => ({
      status: prediction.status === "success" ? "success" : "failed",
      errorCode:
        typeof prediction.error_code === "string" ? prediction.error_code : null,
    }))
  );

  let { error: insertError } = await auth.supabase
    .from("eval_predictions")
    .insert(predictions);

  // A second loop (another tab or a retried request) may have stored some of
  // these items first. `eval_predictions.run_item_id` is unique, so the batch is
  // rejected; keep the stored rows and insert only the items still missing.
  if (insertError && isDuplicatePredictionError(insertError)) {
    const { data: existingRows, error: existingError } = await auth.supabase
      .from("eval_predictions")
      .select("run_item_id")
      .eq("run_id", run.id)
      .eq("workspace_id", auth.actor.workspaceId);

    if (existingError) {
      insertError = existingError;
    } else {
      const storedIds = new Set(
        ((existingRows ?? []) as Array<{ run_item_id: string }>).map(
          (row) => row.run_item_id
        )
      );
      const missing = predictions.filter(
        (prediction) => !storedIds.has(prediction.run_item_id)
      );

      if (missing.length === 0) {
        insertError = null;
      } else {
        const retry = await auth.supabase
          .from("eval_predictions")
          .insert(missing);
        insertError = retry.error;
      }
    }
  }

  if (insertError) {
    return NextResponse.json(
      { ok: false, message: "Evaluation predictions could not be saved." },
      { status: 500 }
    );
  }

  const { count: processedCount, error: countError } = await auth.supabase
    .from("eval_predictions")
    .select("id", { count: "exact", head: true })
    .eq("run_id", run.id)
    .eq("workspace_id", auth.actor.workspaceId);

  if (countError) {
    return NextResponse.json(
      { ok: false, message: "Evaluation progress could not be counted." },
      { status: 500 }
    );
  }

  const processed = Math.min(processedCount ?? 0, run.dataset_size);

  // A quota rejection is not a model answer. Stop the run and mark it failed so
  // it can never be reported as a completed benchmark; stored predictions stay.
  if (batchSummary.blockedByRateLimit) {
    const { error: failError } = await auth.supabase
      .from("eval_runs")
      .update({
        processed_count: processed,
        status: "failed",
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id)
      .eq("workspace_id", auth.actor.workspaceId);

    if (failError) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Rate-limited predictions were saved, but the run could not be marked failed. It cannot be completed safely.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      runId: run.id,
      processed,
      total: run.dataset_size,
      percent: evaluationProgress(processed, run.dataset_size).percent,
      status: "failed",
      done: true,
      rateLimited: batchSummary.rateLimited,
      message: `The provider rate-limited ${batchSummary.rateLimited} of ${batchSummary.total} calls in the last batch. The run was marked failed and is excluded from prompt comparisons.`,
    });
  }

  const done = processed >= run.dataset_size;

  const { error: updateError } = await auth.supabase
    .from("eval_runs")
    .update(
      done
        ? {
            processed_count: processed,
            status: "completed",
            completed_at: new Date().toISOString(),
          }
        : { processed_count: processed }
    )
    .eq("id", run.id)
    .eq("workspace_id", auth.actor.workspaceId);

  if (updateError) {
    return NextResponse.json(
      { ok: false, message: "Evaluation run progress could not be updated." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    runId: run.id,
    processed,
    total: run.dataset_size,
    percent: evaluationProgress(processed, run.dataset_size).percent,
    batchSize: EVAL_BATCH_SIZE,
    status: done ? "completed" : "running",
    done,
    rateLimited: 0,
  });
}
