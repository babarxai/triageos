import { AiProviderError } from "./errors";
import type { EnvLike } from "@/lib/env";
import type { AiCompletion, AiProvider, AiRequestOptions, PromptMessages } from "./types";

const DEFAULT_BASE_URL = "https://api.deepseek.com";
export const DEFAULT_DEEPSEEK_MODEL = "deepseek-chat";

export interface DeepSeekConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface DeepSeekProviderOptions {
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

interface DeepSeekChatResponse {
  model?: unknown;
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    total_tokens?: unknown;
  };
}

function toTokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * DeepSeek implementation of the OpenAI-compatible chat completions API.
 *
 * Provider-specific request shape, auth headers, timeout handling and response
 * parsing stay in this file. No API key, request body, or provider error text is
 * ever logged or returned to the client.
 */
export class DeepSeekProvider implements AiProvider {
  readonly name = "deepseek";
  readonly model: string;

  private readonly config: DeepSeekConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: DeepSeekConfig, options: DeepSeekProviderOptions = {}) {
    this.config = config;
    this.model = config.model;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async complete(
    messages: PromptMessages,
    options: AiRequestOptions
  ): Promise<AiCompletion> {
    const controller = new AbortController();
    const timeoutMs = Math.max(1, Math.floor(options.timeoutMs));
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(
        `${this.config.baseUrl.replace(/\/+$/, "")}/chat/completions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.config.apiKey}`,
          },
          body: JSON.stringify({
            model: this.config.model,
            temperature: 0,
            max_tokens: options.maxOutputTokens ?? 400,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: messages.system },
              { role: "user", content: messages.user },
            ],
          }),
          signal: controller.signal,
        }
      );
    } catch (error) {
      if (controller.signal.aborted) {
        throw new AiProviderError("timeout", `DeepSeek request exceeded ${timeoutMs}ms`);
      }
      throw new AiProviderError(
        "network_error",
        error instanceof Error ? error.message : "DeepSeek request failed"
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 429) {
      throw new AiProviderError("rate_limited", "DeepSeek rate limit", 429);
    }

    if (!response.ok) {
      throw new AiProviderError(
        "provider_error",
        `DeepSeek returned HTTP ${response.status}`,
        response.status
      );
    }

    let payload: DeepSeekChatResponse;
    try {
      payload = (await response.json()) as DeepSeekChatResponse;
    } catch {
      throw new AiProviderError("provider_error", "DeepSeek returned invalid JSON envelope");
    }

    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim().length === 0) {
      throw new AiProviderError("provider_error", "DeepSeek returned an empty completion");
    }

    return {
      content,
      model: typeof payload.model === "string" && payload.model.trim() ? payload.model : this.model,
      usage: payload.usage
        ? {
            promptTokens: toTokenCount(payload.usage.prompt_tokens),
            completionTokens: toTokenCount(payload.usage.completion_tokens),
            totalTokens: toTokenCount(payload.usage.total_tokens),
          }
        : undefined,
    };
  }
}

export function getDeepSeekConfig(
  env: EnvLike = process.env
): { config: DeepSeekConfig } | { error: "missing_credentials" } {
  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    return { error: "missing_credentials" };
  }

  const model = env.DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL;
  const baseUrl = env.DEEPSEEK_BASE_URL?.trim() || DEFAULT_BASE_URL;

  return { config: { apiKey, model, baseUrl } };
}

export const DEFAULT_DEEPSEEK_BASE_URL = DEFAULT_BASE_URL;
