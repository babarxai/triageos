/**
 * Provider-agnostic AI types. Nothing in this file knows about HTTP, Next.js,
 * Supabase, or any specific vendor.
 */

export interface PromptMessages {
  system: string;
  user: string;
}

export interface AiCompletion {
  /** Raw assistant text, still untrusted. */
  content: string;
  /** Model reported by the provider (falls back to the configured model). */
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface AiRequestOptions {
  /** Hard ceiling for this single provider call, in milliseconds. */
  timeoutMs: number;
  /** Optional structured JSON schema override (defaults to triage schema). */
  responseJsonSchema?: Record<string, unknown>;
  /** Optional output token ceiling (defaults to 400). */
  maxOutputTokens?: number;
}

export interface AiProvider {
  /** Stable provider id persisted in ai_call_logs.provider. */
  readonly name: string;
  /** Configured model id persisted in ai_call_logs.model. */
  readonly model: string;
  complete(
    messages: PromptMessages,
    options: AiRequestOptions
  ): Promise<AiCompletion>;
}
