import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { getAuthState } from "@/lib/auth";
import { getEvalPageData } from "@/lib/eval/queries";
import { buildOptimizationResults } from "@/lib/eval/optimization";
import { resolveEvalStepDelayMs } from "@/lib/eval/reliability";
import { canRunEvaluations } from "@/lib/eval/run-state";
import { EvalClient } from "@/components/eval/eval-client";

async function EvalContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Keep request-dependent Supabase work out of the static shell, exactly like
  // /queue: the session read touches the clock after `cookies()` resolves.
  await io();

  const state = await getAuthState();
  if (state.status === "unauthenticated") {
    redirect("/login");
  }
  if (state.status !== "authenticated") {
    return null;
  }

  const user = state.context;
  const params = await searchParams;
  const runParam = Array.isArray(params.run) ? params.run[0] : params.run;
  const selectedRunId = typeof runParam === "string" ? runParam : undefined;

  const data = await getEvalPageData(user.workspaceId, selectedRunId);
  const optimization = buildOptimizationResults(data.runs);

  return (
    <EvalClient
      runs={data.runs}
      selected={
        data.selected
          ? {
              run: data.selected.run,
              metrics: data.selected.metrics,
              evaluatedCount: data.selected.evaluatedCount,
              inaccurate: data.selected.inaccurate,
            }
          : null
      }
      comparison={data.comparison}
      optimization={optimization}
      dataset={data.dataset}
      canRun={canRunEvaluations(user.role)}
      initialError={data.error}
      stepDelayMs={resolveEvalStepDelayMs(process.env.EVAL_STEP_DELAY_MS)}
    />
  );
}

export default function EvalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1200px] px-8 py-7 text-sm text-slate-500">
          Loading evaluation suite...
        </div>
      }
    >
      <EvalContent searchParams={searchParams} />
    </Suspense>
  );
}
