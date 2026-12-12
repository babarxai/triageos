import { GoogleGenAI, ApiError, ThinkingLevel } from "@google/genai";
import type { GenerateContentParameters, ThinkingConfig } from "@google/genai";
import { AiProviderError } from "./errors";
import type { AiCompletion, AiProvider, AiRequestOptions, PromptMessages } from "./types";
import type { EnvLike } from "@/lib/env";
import {
  TRIAGE_CATEGORIES,
  TRIAGE_TEAMS,
  TRIAGE_URGENCIES,
} from "@/lib/validations/triage";

/**
 * Gemini Developer API (Google AI Studio) model.
 *
 * Flash-Lite is the default because it is the model that consistently stayed
 * inside the triage budget in live measurements (0.8–1.4 s for the v1 prompt).
 * `GEMINI_MODEL` can still point at any model enabled for the project.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

/** Subset of the SDK response this adapter relies on. */
export interface GeminiRawResponse {
  text?: string;
  modelVersion?: string;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

/**
 * The single SDK call used by the adapter, injectable so tests never touch the
 * network. Production wiring uses `@google/genai`'s `models.generateContent`.
 */
export type GeminiGenerateFn = (
  params: GenerateContentParameters
) => Promise<GeminiRawResponse>;

export interface GeminiProviderOptions {
  generate?: GeminiGenerateFn;
}

/**
 * JSON Schema handed to Gemini as a generation constraint.
 *
 * This is a hint for the provider, NOT validation: the triage engine still
 * parses and validates every reply with the strict Zod schema, and still owns
 * the single corrective retry. Enum values come from the same source as the
 * Zod schema so the two cannot drift.
 *
 * Only keywords supported by Gemini structured output are used here.
 */
export const TRIAGE_RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    category: { type: "string", enum: [...TRIAGE_CATEGORIES] },
    urgency: { type: "string", enum: [...TRIAGE_URGENCIES] },
    team: { type: "string", enum: [...TRIAGE_TEAMS] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    reason: {
      type: "string",
      description: "One factual line explaining the classification.",
    },
  },
  required: ["category", "urgency", "team", "confidence", "reason"],
  additionalProperties: false,
} as const;

function toTokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function httpStatusOf(error: unknown): number | null {
  if (error instanceof ApiError) {
    return error.status;
  }
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

function isAbort(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === "AbortError");
}

/**
 * Keep classification inside the 5-second triage budget.
 *
 * Gemini 3 models think by default, and thinking tokens are spent before any
 * output; on a short classification prompt that alone can exceed the per-call
 * timeout. Gemini 3.8 is the first release that rejects `MINIMAL`, so it gets
 * the lowest level it accepts instead. Gemini 2.5 uses a token budget rather
 * than a level. Older models have no thinking mode, so no config is sent.
 */
function thinkingConfigFor(model: string): ThinkingConfig | undefined {
  if (/gemini-3\.(?:[89]|\d{2,})/i.test(model)) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  if (/gemini-3/i.test(model)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (/gemini-2\.5/i.test(model)) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

/**
 * Google Gemini implementation of the provider interface.
 *
 * Keeps the SDK call, structured-output config, timeout handling and response
 * parsing in one file. The API key is read from the server environment and is
 * never logged, returned, or included in error messages.
 */
export class GeminiProvider implements AiProvider {
  readonly name = "gemini";
  readonly model: string;

  private readonly generate: GeminiGenerateFn;

  constructor(config: GeminiConfig, options: GeminiProviderOptions = {}) {
    this.model = config.model;
    this.generate = options.generate ?? createSdkGenerate(config.apiKey);
  }

  async complete(
    messages: PromptMessages,
    options: AiRequestOptions
  ): Promise<AiCompletion> {
    const controller = new AbortController();
    const timeoutMs = Math.max(1, Math.floor(options.timeoutMs));
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: GeminiRawResponse;
    try {
      const thinkingConfig = thinkingConfigFor(this.model);
      response = await this.generate({
        model: this.model,
        contents: messages.user,
        config: {
          systemInstruction: messages.system,
          temperature: 0,
          maxOutputTokens: options.maxOutputTokens ?? 400,
          responseMimeType: "application/json",
          responseJsonSchema:
            options.responseJsonSchema ?? TRIAGE_RESPONSE_JSON_SCHEMA,
          abortSignal: controller.signal,
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      });
    } catch (error) {
      if (isAbort(error, controller.signal)) {
        throw new AiProviderError("timeout", `Gemini request exceeded ${timeoutMs}ms`);
      }

      const status = httpStatusOf(error);
      if (status === 429) {
        throw new AiProviderError("rate_limited", "Gemini rate limit", 429);
      }
      if (status !== null) {
        throw new AiProviderError(
          "provider_error",
          `Gemini returned HTTP ${status}`,
          status
        );
      }

      throw new AiProviderError(
        "network_error",
        error instanceof Error ? error.message : "Gemini request failed"
      );
    } finally {
      clearTimeout(timer);
    }

    const content = response.text;
    if (typeof content !== "string" || content.trim().length === 0) {
      throw new AiProviderError("provider_error", "Gemini returned an empty completion");
    }

    const usage = response.usageMetadata;
    return {
      content,
      model:
        typeof response.modelVersion === "string" && response.modelVersion.trim()
          ? response.modelVersion
          : this.model,
      usage: usage
        ? {
            promptTokens: toTokenCount(usage.promptTokenCount),
            completionTokens: toTokenCount(usage.candidatesTokenCount),
            totalTokens: toTokenCount(usage.totalTokenCount),
          }
        : undefined,
    };
  }
}

/** Lazily-created SDK caller; no request is made until `complete` runs. */
function createSdkGenerate(apiKey: string): GeminiGenerateFn {
  let client: GoogleGenAI | null = null;
  return (params) => {
    client ??= new GoogleGenAI({ apiKey });
    return client.models.generateContent(params);
  };
}

export function getGeminiConfig(
  env: EnvLike = process.env
): { config: GeminiConfig } | { error: "missing_credentials" } {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { error: "missing_credentials" };
  }

  const model = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  return { config: { apiKey, model } };
}
