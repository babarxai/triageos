import { DeepSeekProvider, DEFAULT_DEEPSEEK_MODEL, getDeepSeekConfig } from "./deepseek";
import {
  DEFAULT_GEMINI_MODEL,
  GeminiProvider,
  getGeminiConfig,
  type GeminiGenerateFn,
} from "./gemini";
import type { AiProvider } from "./types";
import type { EnvLike } from "@/lib/env";

export type AiProviderErrorCode = "missing_credentials" | "unsupported_provider";

export type AiProviderResolution =
  | { ok: true; provider: AiProvider }
  | { ok: false; code: AiProviderErrorCode; provider: string; model: string };

export interface ResolveAiProviderOptions {
  fetchImpl?: typeof fetch;
  /** Injectable Gemini SDK call, used by tests so no network or key is needed. */
  geminiGenerate?: GeminiGenerateFn;
}

/** Gemini is the runtime provider; DeepSeek stays available via AI_PROVIDER. */
export const DEFAULT_AI_PROVIDER = "gemini";

/**
 * Runtime provider factory. `AI_PROVIDER` selects the implementation; `gemini`
 * and `deepseek` are supported. Adding a provider means adding one branch here
 * and one module next to `gemini.ts` — API routes, the triage engine and the UI
 * stay untouched.
 */
export function resolveAiProvider(
  env: EnvLike = process.env,
  options: ResolveAiProviderOptions = {}
): AiProviderResolution {
  const providerName = (env.AI_PROVIDER?.trim() || DEFAULT_AI_PROVIDER).toLowerCase();

  if (providerName === "gemini") {
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
    const resolved = getGeminiConfig(env);
    if ("error" in resolved) {
      return { ok: false, code: resolved.error, provider: providerName, model };
    }

    return {
      ok: true,
      provider: new GeminiProvider(resolved.config, {
        generate: options.geminiGenerate,
      }),
    };
  }

  if (providerName === "deepseek") {
    const model = env.DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL;
    const resolved = getDeepSeekConfig(env);
    if ("error" in resolved) {
      return { ok: false, code: resolved.error, provider: providerName, model };
    }

    return {
      ok: true,
      provider: new DeepSeekProvider(resolved.config, { fetchImpl: options.fetchImpl }),
    };
  }

  // Unknown value: never guess a credential or a model for it. The configured
  // model is reported only for the failure log row; no provider is constructed.
  return {
    ok: false,
    code: "unsupported_provider",
    provider: providerName,
    model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
  };
}
