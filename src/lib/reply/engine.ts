import { AiProviderError } from "@/lib/ai/errors";
import { resolveAiProvider, type ResolveAiProviderOptions } from "@/lib/ai/provider";
import {
  buildReplyPromptV1,
  REPLY_PROMPT_VERSION,
  type ReplyPromptInput,
} from "@/lib/ai/prompts/reply-v1";
import type { AiCompletion, AiProvider } from "@/lib/ai/types";
import type { EnvLike } from "@/lib/env";
import { extractJsonObject } from "@/lib/triage/engine";
import { getTriageConfig } from "@/lib/triage/config";
import type { AiLogStatus } from "@/lib/triage/types";
import {
  replyOutputSchema,
  REPLY_RESPONSE_JSON_SCHEMA,
  type ReplyOutput,
} from "@/lib/validations/reply";

const REPLY_TIMEOUT_MS = 10_000;
const REPLY_ATTEMPT_TIMEOUT_MS = 8_000;
const REPLY_MAX_OUTPUT_TOKENS = 900;

export interface ReplyExecution {
  ok: boolean;
  output: ReplyOutput | null;
  provider: string;
  model: string;
  promptVersion: string;
  logStatus: AiLogStatus;
  errorCode: string | null;
  startedAt: string;
  completedAt: string;
  latencyMs: number;
  usage?: AiCompletion["usage"];
}

export interface ReplyAiCallLogEntry {
  workspace_id: string;
  ticket_id: string;
  provider: string;
  model: string;
  prompt_version: string;
  operation: "reply_draft";
  status: AiLogStatus;
  started_at: string;
  completed_at: string;
  latency_ms: number;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  cost_usd: null;
  error_code: string | null;
}

export interface RunReplyGenerationOptions {
  provider?: AiProvider;
  env?: EnvLike;
  providerOptions?: ResolveAiProviderOptions;
  timeoutMs?: number;
  attemptTimeoutMs?: number;
  now?: () => number;
}

function validateReplyResponse(
  rawContent: string,
  allowedSourceIds: ReadonlySet<string>
):
  | { ok: true; value: ReplyOutput }
  | { ok: false; code: "invalid_json" | "schema_validation_failed"; detail: string } {
  const parsedJson = extractJsonObject(rawContent);
  if (parsedJson === null) {
    return {
      ok: false,
      code: "invalid_json",
      detail: "The response was not valid JSON.",
    };
  }

  const validated = replyOutputSchema.safeParse(parsedJson);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    return {
      ok: false,
      code: "schema_validation_failed",
      detail: issue
        ? `${issue.path.join(".") || "root"}: ${issue.message}`
        : "Schema validation failed.",
    };
  }

  // Never trust hallucinated document IDs from the model: keep only IDs that
  // were actually supplied in the retrieval context.
  const filteredIds = Array.from(
    new Set(validated.data.used_source_ids.filter((id) => allowedSourceIds.has(id)))
  );

  // If no knowledge documents were supplied or none were used, the reply cannot
  // claim to be grounded in company knowledge.
  const grounded =
    allowedSourceIds.size > 0 && filteredIds.length > 0
      ? validated.data.grounded
      : false;

  return {
    ok: true,
    value: {
      ...validated.data,
      used_source_ids: filteredIds,
      grounded,
    },
  };
}

function toLogStatus(code: AiProviderError["code"]): AiLogStatus {
  if (code === "timeout") return "timeout";
  if (code === "rate_limited") return "rate_limited";
  return "provider_error";
}

export async function runReplyGeneration(
  input: ReplyPromptInput,
  options: RunReplyGenerationOptions = {}
): Promise<ReplyExecution> {
  const now = options.now ?? Date.now;
  const startedMs = now();
  const startedAt = new Date(startedMs).toISOString();

  // Respect env overrides if configured, with a slightly higher ceiling for
  // multi-sentence reply drafting.
  const baseConfig = getTriageConfig(options.env);
  const timeoutMs = options.timeoutMs ?? Math.max(baseConfig.timeoutMs, REPLY_TIMEOUT_MS);
  const attemptTimeoutMs =
    options.attemptTimeoutMs ?? Math.max(baseConfig.attemptTimeoutMs, REPLY_ATTEMPT_TIMEOUT_MS);

  let provider = options.provider;
  if (!provider) {
    const resolution = resolveAiProvider(options.env, options.providerOptions);
    if (!resolution.ok) {
      const completedMs = now();
      return {
        ok: false,
        output: null,
        provider: resolution.provider,
        model: resolution.model,
        promptVersion: REPLY_PROMPT_VERSION,
        logStatus: "config_error",
        errorCode: resolution.code,
        startedAt,
        completedAt: new Date(completedMs).toISOString(),
        latencyMs: Math.max(0, completedMs - startedMs),
      };
    }
    provider = resolution.provider;
  }

  const baseMessages = buildReplyPromptV1(input);
  const allowedSourceIds = new Set(input.knowledgeDocuments.map((doc) => doc.id));
  const deadlineMs = startedMs + timeoutMs;

  let lastErrorCode: string | null = null;
  let lastLogStatus: AiLogStatus = "provider_error";
  let observedModel = provider.model;
  let observedUsage: AiCompletion["usage"];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remainingMs = deadlineMs - now();
    if (remainingMs <= 0) {
      lastLogStatus = "timeout";
      lastErrorCode = "timeout";
      break;
    }

    const messages =
      attempt === 0
        ? baseMessages
        : {
            system: baseMessages.system,
            user: `${baseMessages.user}\n\nYour previous reply failed validation (${lastErrorCode}). Return ONLY one valid JSON object matching the exact schema.`,
          };

    try {
      const completion = await provider.complete(messages, {
        timeoutMs: Math.min(attemptTimeoutMs, remainingMs),
        responseJsonSchema: REPLY_RESPONSE_JSON_SCHEMA,
        maxOutputTokens: REPLY_MAX_OUTPUT_TOKENS,
      });

      observedModel = completion.model || provider.model;
      observedUsage = completion.usage;

      const check = validateReplyResponse(completion.content, allowedSourceIds);
      if (check.ok) {
        const completedMs = now();
        return {
          ok: true,
          output: check.value,
          provider: provider.name,
          model: observedModel,
          promptVersion: REPLY_PROMPT_VERSION,
          logStatus: "success",
          errorCode: null,
          startedAt,
          completedAt: new Date(completedMs).toISOString(),
          latencyMs: Math.max(0, completedMs - startedMs),
          usage: observedUsage,
        };
      }

      lastLogStatus = "invalid_response";
      lastErrorCode = check.code;
    } catch (error) {
      if (error instanceof AiProviderError) {
        lastLogStatus = toLogStatus(error.code);
        lastErrorCode = error.code;
      } else {
        lastLogStatus = "provider_error";
        lastErrorCode = "provider_error";
      }
      // Never retry provider errors, timeouts, or rate limits.
      break;
    }
  }

  const completedMs = now();
  return {
    ok: false,
    output: null,
    provider: provider.name,
    model: observedModel,
    promptVersion: REPLY_PROMPT_VERSION,
    logStatus: lastLogStatus,
    errorCode: lastErrorCode ?? "unknown_error",
    startedAt,
    completedAt: new Date(completedMs).toISOString(),
    latencyMs: Math.max(0, completedMs - startedMs),
    usage: observedUsage,
  };
}

export function toReplyAiCallLogEntry(
  execution: ReplyExecution,
  ids: { ticketId: string; workspaceId: string }
): ReplyAiCallLogEntry {
  return {
    workspace_id: ids.workspaceId,
    ticket_id: ids.ticketId,
    provider: execution.provider,
    model: execution.model,
    prompt_version: execution.promptVersion,
    operation: "reply_draft",
    status: execution.logStatus,
    started_at: execution.startedAt,
    completed_at: execution.completedAt,
    latency_ms: Math.max(0, Math.round(execution.latencyMs)),
    prompt_tokens: execution.usage?.promptTokens ?? null,
    completion_tokens: execution.usage?.completionTokens ?? null,
    total_tokens: execution.usage?.totalTokens ?? null,
    cost_usd: null,
    error_code: execution.errorCode,
  };
}
