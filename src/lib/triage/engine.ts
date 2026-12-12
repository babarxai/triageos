import { toAiErrorCode, type AiErrorCode } from "@/lib/ai/errors";
import type { AiProvider, PromptMessages } from "@/lib/ai/types";
import { TRIAGE_PROMPT_VERSION } from "@/lib/ai/prompts/triage-v1";
import {
  getTriagePromptDefinition,
  type TriagePromptDefinition,
} from "@/lib/ai/prompts/triage-prompts";
import type { TriagePromptVersion } from "@/lib/prompt-versions";
import {
  triageClassificationSchema,
  type TriageClassification,
} from "@/lib/validations/triage";
import type { AiLogStatus } from "./types";

export interface RunTriageInput {
  subject: string;
  body: string;
  provider: AiProvider;
  /** Confidence below this value flags the ticket for human review. */
  threshold: number;
  /** Overall budget shared by the first attempt and the one schema retry. */
  timeoutMs: number;
  /** Per-call ceiling; always reduced by the remaining overall budget. */
  attemptTimeoutMs?: number;
  /**
   * Prompt version to execute. Runtime intake omits this (v1 default);
   * evaluation runs may select v2 without changing intake behaviour.
   */
  promptVersion?: TriagePromptVersion;
}

export interface TriageRunSuccess {
  status: "triaged" | "needs_human_review";
  classification: TriageClassification;
  provider: string;
  model: string;
  promptVersion: string;
  attempts: number;
  latencyMs: number;
  startedAt: string;
  completedAt: string;
  errorCode: null;
  logStatus: "success";
}

export interface TriageRunFailure {
  status: "failed";
  classification: null;
  provider: string;
  model: string;
  promptVersion: string;
  attempts: number;
  latencyMs: number;
  startedAt: string;
  completedAt: string;
  errorCode: AiErrorCode;
  logStatus: AiLogStatus;
}

export type TriageRunResult = TriageRunSuccess | TriageRunFailure;

const MAX_ATTEMPTS = 2;

/**
 * Extract a JSON object from untrusted model text.
 * Tolerates code fences and surrounding prose, rejects everything else.
 */
export function extractJsonObject(raw: string): unknown | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const direct = asJsonObject(trimmed);
  if (direct !== undefined) {
    return direct;
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const fencedValue = asJsonObject(fenced[1].trim());
    if (fencedValue !== undefined) {
      return fencedValue;
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    const sliced = asJsonObject(trimmed.slice(start, end + 1));
    if (sliced !== undefined) {
      return sliced;
    }
  }

  return null;
}

/** Only a JSON object is acceptable model output. */
function asJsonObject(value: string): unknown | undefined {
  const parsed = tryParse(value);
  if (
    parsed !== undefined &&
    parsed !== null &&
    typeof parsed === "object" &&
    !Array.isArray(parsed)
  ) {
    return parsed;
  }
  return undefined;
}

function tryParse(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

export function isLowConfidence(confidence: number, threshold: number): boolean {
  return confidence < threshold;
}

function buildMessages(
  prompt: TriagePromptDefinition,
  input: RunTriageInput,
  attempt: number,
  previousReply: string | null
): PromptMessages {
  const userBase = prompt.buildUserMessage({
    subject: input.subject,
    body: input.body,
  });

  if (attempt === 1 || !previousReply) {
    return { system: prompt.getSystemPrompt(attempt), user: userBase };
  }

  return {
    system: prompt.getSystemPrompt(attempt),
    user: [
      userBase,
      "",
      "Your previous reply was rejected by schema validation. It was:",
      "<<<PREVIOUS_REPLY_START>>>",
      previousReply,
      "<<<PREVIOUS_REPLY_END>>>",
      "",
      "Reply again with ONLY the corrected JSON object.",
    ].join("\n"),
  };
}

function logStatusFor(errorCode: AiErrorCode): AiLogStatus {
  switch (errorCode) {
    case "invalid_json":
    case "schema_validation_failed":
      return "invalid_response";
    case "timeout":
      return "timeout";
    case "rate_limited":
      return "rate_limited";
    case "missing_credentials":
    case "unsupported_provider":
      return "config_error";
    default:
      return "provider_error";
  }
}

/**
 * Classifies one ticket. Never throws: every outcome is a typed result.
 *
 * Retry policy: malformed JSON or schema failures get exactly one corrective
 * retry (same prompt version). Provider errors, timeouts and rate limits are not
 * retried, so a slow provider cannot blow the 5-second budget.
 */
export async function runTriage(input: RunTriageInput): Promise<TriageRunResult> {
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();
  const attemptTimeout = Math.max(1, input.attemptTimeoutMs ?? input.timeoutMs);
  const prompt = getTriagePromptDefinition(
    input.promptVersion ?? TRIAGE_PROMPT_VERSION
  );

  let attempts = 0;
  let lastError: AiErrorCode = "provider_error";
  let previousReply: string | null = null;
  let lastModel = input.provider.model;

  while (attempts < MAX_ATTEMPTS) {
    const remaining = input.timeoutMs - (Date.now() - startedAtMs);
    if (remaining <= 0) {
      lastError = "timeout";
      break;
    }

    attempts += 1;

    let content: string;
    try {
      const completion = await input.provider.complete(
        buildMessages(prompt, input, attempts, previousReply),
        { timeoutMs: Math.min(attemptTimeout, remaining) }
      );
      content = completion.content;
      lastModel = completion.model || input.provider.model;
    } catch (error) {
      // Provider-level failure: no retry, keep the remaining budget unused.
      lastError = toAiErrorCode(error);
      break;
    }

    previousReply = content;

    const parsedJson = extractJsonObject(content);
    if (parsedJson === null) {
      lastError = "invalid_json";
      continue;
    }

    const validated = triageClassificationSchema.safeParse(parsedJson);
    if (!validated.success) {
      lastError = "schema_validation_failed";
      continue;
    }

    const classification = validated.data;
    const completedAt = new Date().toISOString();
    const latencyMs = Date.now() - startedAtMs;
    const needsReview = isLowConfidence(classification.confidence, input.threshold);

    return {
      status: needsReview ? "needs_human_review" : "triaged",
      classification,
      provider: input.provider.name,
      model: lastModel,
      promptVersion: prompt.version,
      attempts,
      latencyMs,
      startedAt,
      completedAt,
      errorCode: null,
      logStatus: "success",
    };
  }

  return {
    status: "failed",
    classification: null,
    provider: input.provider.name,
    model: lastModel,
    promptVersion: prompt.version,
    attempts,
    latencyMs: Date.now() - startedAtMs,
    startedAt,
    completedAt: new Date().toISOString(),
    errorCode: lastError,
    logStatus: logStatusFor(lastError),
  };
}
