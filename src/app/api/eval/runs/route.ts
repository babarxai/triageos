import { NextResponse } from "next/server";
import { createTriageRuntime } from "@/lib/triage/service";
import { canRunEvaluations } from "@/lib/eval/run-state";
import { authenticateEvalActor } from "@/lib/eval/server";
import {
  EVAL_DATASET,
  EVAL_DATASET_SIZE,
  EVAL_DATASET_VERSION,
} from "@/lib/eval/dataset";
import { startEvalRunSchema } from "@/lib/validations/eval";

/**
 * Creates an evaluation run and materializes its expected labels.
 *
 * No AI call happens here; the run starts empty and the client advances it in
 * bounded batches. This keeps provider calls off page load and out of one long
 * request.
 */
export async function POST(request: Request) {
  const auth = await authenticateEvalActor();
  if (!auth.ok) return auth.response;

  if (!canRunEvaluations(auth.actor.role)) {
    return NextResponse.json(
      { ok: false, message: "Your role cannot start evaluation runs." },
      { status: 403 }
    );
  }

  const payload = await request.json().catch(() => null);
  const parsed = startEvalRunSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid evaluation payload.",
      },
      { status: 400 }
    );
  }

  const runtime = createTriageRuntime();
  if (!runtime.provider) {
    return NextResponse.json(
      {
        ok: false,
        code: runtime.providerErrorCode,
        message:
          "The AI provider is not configured. Set its server-side key before running an evaluation.",
      },
      { status: 503 }
    );
  }

  const { data: run, error: runError } = await auth.supabase
    .from("eval_runs")
    .insert({
      workspace_id: auth.actor.workspaceId,
      prompt_version: parsed.data.prompt_version,
      provider: runtime.providerName,
      model: runtime.model,
      status: "running",
      dataset_version: EVAL_DATASET_VERSION,
      dataset_size: EVAL_DATASET_SIZE,
      processed_count: 0,
      created_by: auth.actor.userId,
    })
    .select("id, dataset_size, prompt_version")
    .single();

  if (runError || !run) {
    return NextResponse.json(
      { ok: false, message: "The evaluation run could not be created." },
      { status: 500 }
    );
  }

  const rows = EVAL_DATASET.map((ticket, index) => ({
    run_id: run.id,
    workspace_id: auth.actor.workspaceId,
    dataset_key: ticket.key,
    subject: ticket.subject,
    expected_category: ticket.expectedCategory,
    expected_urgency: ticket.expectedUrgency,
    expected_team: ticket.expectedTeam,
    position: index,
  }));

  const { error: itemsError } = await auth.supabase
    .from("eval_run_items")
    .insert(rows);

  if (itemsError) {
    // Do not leave a run that can never be completed.
    await auth.supabase
      .from("eval_runs")
      .update({
        status: "failed",
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id)
      .eq("workspace_id", auth.actor.workspaceId);

    return NextResponse.json(
      { ok: false, message: "The evaluation dataset could not be prepared." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      runId: run.id,
      total: run.dataset_size,
      promptVersion: run.prompt_version,
      provider: runtime.providerName,
      model: runtime.model,
    },
    { status: 201 }
  );
}
