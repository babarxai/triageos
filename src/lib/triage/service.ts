import { resolveAiProvider } from "@/lib/ai/provider";
import { TRIAGE_PROMPT_VERSION } from "@/lib/ai/prompts/triage-v1";
import type { AiProvider } from "@/lib/ai/types";
import { getTriageConfig, type TriageRuntimeConfig } from "./config";
import { runTriage } from "./engine";
import type { TriageExecution } from "./types";
import type { EnvLike } from "@/lib/env";

export interface TriageRuntime {
  provider: AiProvider | null;
  providerErrorCode: "missing_credentials" | "unsupported_provider" | null;
  providerName: string;
  model: string;
  config: TriageRuntimeConfig;
}

/**
 * Builds the provider + tuning for one request. Missing credentials are a
 * normal, loggable outcome — not a crash and never a fabricated classification.
 */
export function createTriageRuntime(
  env: EnvLike = process.env
): TriageRuntime {
  const resolution = resolveAiProvider(env);
  const config = getTriageConfig(env);

  if (!resolution.ok) {
    return {
      provider: null,
      providerErrorCode: resolution.code,
      providerName: resolution.provider,
      model: resolution.model,
      config,
    };
  }

  return {
    provider: resolution.provider,
    providerErrorCode: null,
    providerName: resolution.provider.name,
    model: resolution.provider.model,
    config,
  };
}

export interface ExecuteTriageInput {
  subject: string;
  body: string;
}

/**
 * Runs the triage engine and normalizes the outcome for persistence. Never
 * throws; provider/config failures become `status: "failed"`.
 */
export async function executeTriage(
  input: ExecuteTriageInput,
  runtime: TriageRuntime
): Promise<TriageExecution> {
  if (!runtime.provider) {
    const now = new Date().toISOString();
    return {
      status: "failed",
      needsHumanCheck: true,
      classification: null,
      provider: runtime.providerName,
      model: runtime.model,
      promptVersion: TRIAGE_PROMPT_VERSION,
      attempts: 0,
      latencyMs: 0,
      startedAt: now,
      completedAt: now,
      errorCode: runtime.providerErrorCode,
      logStatus: "config_error",
    };
  }

  const result = await runTriage({
    subject: input.subject,
    body: input.body,
    provider: runtime.provider,
    threshold: runtime.config.threshold,
    timeoutMs: runtime.config.timeoutMs,
    attemptTimeoutMs: runtime.config.attemptTimeoutMs,
  });

  return {
    ...result,
    needsHumanCheck: result.status !== "triaged",
  };
}
