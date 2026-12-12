/**
 * Controlled live triage check — one ticket, one provider pass.
 *
 * Runs the real Phase 2 pipeline (provider factory -> prompt v1 -> engine ->
 * Zod validation) against the configured AI provider. It does NOT touch
 * Supabase and writes nothing, so it is safe to run before migration 4 is
 * applied. Requires a server-side provider key in the environment:
 *
 *   node --env-file=.env.local --import tsx scripts/live-triage-check.ts
 *
 * Never prints credentials or raw provider payloads.
 */
import { createTriageRuntime, executeTriage } from "../src/lib/triage/service";

const TICKET = {
  subject: "Charged twice for the same invoice",
  body: "Hi, my card was charged twice this month for invoice #1042. Please refund the duplicate charge. I am on the Growth plan.",
};

async function main(): Promise<void> {
  const runtime = createTriageRuntime(process.env);

  if (!runtime.provider) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          provider: runtime.providerName,
          model: runtime.model,
          errorCode: runtime.providerErrorCode,
          message: "Provider is not configured; no live call was made.",
        },
        null,
        2
      )
    );
    process.exitCode = 1;
    return;
  }

  const wallClockStart = Date.now();
  const execution = await executeTriage(TICKET, runtime);

  console.log(
    JSON.stringify(
      {
        ok: execution.status !== "failed",
        provider: execution.provider,
        model: execution.model,
        promptVersion: execution.promptVersion,
        status: execution.status,
        attempts: execution.attempts,
        elapsedMs: Date.now() - wallClockStart,
        latencyMs: execution.latencyMs,
        classification: execution.classification,
        needsHumanCheck: execution.needsHumanCheck,
        errorCode: execution.errorCode,
        logStatus: execution.logStatus,
      },
      null,
      2
    )
  );

  if (execution.status === "failed") {
    process.exitCode = 1;
  }
}

void main();
