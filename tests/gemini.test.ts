import test from "node:test";
import assert from "node:assert/strict";
import type { GenerateContentParameters } from "@google/genai";

import { AiProviderError } from "../src/lib/ai/errors";
import {
  DEFAULT_GEMINI_MODEL,
  GeminiProvider,
  TRIAGE_RESPONSE_JSON_SCHEMA,
  getGeminiConfig,
  type GeminiGenerateFn,
} from "../src/lib/ai/gemini";
import { DEFAULT_AI_PROVIDER, resolveAiProvider } from "../src/lib/ai/provider";
import { runTriage } from "../src/lib/triage/engine";
import { createTriageRuntime, executeTriage } from "../src/lib/triage/service";
import {
  TRIAGE_CATEGORIES,
  TRIAGE_TEAMS,
  TRIAGE_URGENCIES,
  type TriageClassification,
} from "../src/lib/validations/triage";

const VALID: TriageClassification = {
  category: "account",
  urgency: "high",
  team: "success",
  confidence: 0.88,
  reason: "Customer cannot sign in after enabling two-factor authentication.",
};

const validJson = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({ ...VALID, ...overrides });

const TICKET = {
  subject: "Locked out of my account",
  body: "2FA codes are rejected and I cannot sign in.",
};

const providerWith = (generate: GeminiGenerateFn, model = DEFAULT_GEMINI_MODEL) =>
  new GeminiProvider({ apiKey: "test-key", model }, { generate });

const isCode = (code: string) => (error: unknown) =>
  error instanceof AiProviderError && error.code === code;

// ---------------------------------------------------------------------------
// Request shape + successful structured response
// ---------------------------------------------------------------------------

test("Gemini provider sends the existing prompt as structured JSON output", async () => {
  const calls: GenerateContentParameters[] = [];
  const generate: GeminiGenerateFn = async (params) => {
    calls.push(params);
    return {
      text: validJson(),
      modelVersion: "gemini-3.5-flash-lite-001",
      usageMetadata: {
        promptTokenCount: 120,
        candidatesTokenCount: 24,
        totalTokenCount: 144,
      },
    };
  };

  const provider = providerWith(generate);
  const completion = await provider.complete(
    { system: "SYSTEM PROMPT", user: "USER PROMPT" },
    { timeoutMs: 1000 }
  );

  assert.equal(completion.content, validJson());
  assert.equal(completion.model, "gemini-3.5-flash-lite-001");
  assert.deepEqual(completion.usage, {
    promptTokens: 120,
    completionTokens: 24,
    totalTokens: 144,
  });

  assert.equal(calls.length, 1);
  const params = calls[0];
  assert.equal(params.model, DEFAULT_GEMINI_MODEL);
  assert.equal(params.contents, "USER PROMPT");
  assert.equal(params.config?.systemInstruction, "SYSTEM PROMPT");
  assert.equal(params.config?.responseMimeType, "application/json");
  assert.equal(params.config?.temperature, 0);
  assert.equal(params.config?.maxOutputTokens, 400);
  assert.equal(params.config?.thinkingConfig?.thinkingLevel, "MINIMAL");
  // The SDK only retries when retryOptions is supplied; the adapter must not
  // add hidden transport retries beyond the engine's single corrective retry.
  assert.equal(params.config?.httpOptions, undefined);
  assert.ok(params.config?.abortSignal instanceof AbortSignal);

  const schema = params.config?.responseJsonSchema as typeof TRIAGE_RESPONSE_JSON_SCHEMA;
  assert.equal(schema.type, "object");
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, [
    "category",
    "urgency",
    "team",
    "confidence",
    "reason",
  ]);
  assert.deepEqual(schema.properties.category.enum, [...TRIAGE_CATEGORIES]);
  assert.deepEqual(schema.properties.urgency.enum, [...TRIAGE_URGENCIES]);
  assert.deepEqual(schema.properties.team.enum, [...TRIAGE_TEAMS]);
  assert.equal(schema.properties.confidence.minimum, 0);
  assert.equal(schema.properties.confidence.maximum, 1);
});

test("Gemini provider maps token usage only when it is a finite number", async () => {
  const noUsage = providerWith(async () => ({ text: validJson() }));
  const completion = await noUsage.complete(
    { system: "s", user: "u" },
    { timeoutMs: 1000 }
  );
  assert.equal(completion.usage, undefined);
  // Falls back to the configured model when the provider reports none.
  assert.equal(completion.model, DEFAULT_GEMINI_MODEL);

  const partial = providerWith(async () => ({
    text: validJson(),
    usageMetadata: {
      promptTokenCount: Number.NaN,
      candidatesTokenCount: 7,
      totalTokenCount: Number.POSITIVE_INFINITY,
    },
  }));
  const partialCompletion = await partial.complete(
    { system: "s", user: "u" },
    { timeoutMs: 1000 }
  );
  assert.deepEqual(partialCompletion.usage, {
    promptTokens: undefined,
    completionTokens: 7,
    totalTokens: undefined,
  });
});

test("Gemini thinking config is bounded per model family", async () => {
  const seen: Array<{ model: string; thinking?: unknown; budget?: unknown }> = [];
  const generate: GeminiGenerateFn = async (params) => {
    seen.push({
      model: params.model,
      thinking: params.config?.thinkingConfig?.thinkingLevel,
      budget: params.config?.thinkingConfig?.thinkingBudget,
    });
    return { text: validJson() };
  };

  await providerWith(generate, "gemini-3.5-flash").complete(
    { system: "s", user: "u" },
    { timeoutMs: 1000 }
  );
  await providerWith(generate, "gemini-3.8-flash").complete(
    { system: "s", user: "u" },
    { timeoutMs: 1000 }
  );
  await providerWith(generate, "gemini-2.5-flash").complete(
    { system: "s", user: "u" },
    { timeoutMs: 1000 }
  );
  await providerWith(generate, "gemini-1.5-flash").complete(
    { system: "s", user: "u" },
    { timeoutMs: 1000 }
  );

  assert.deepEqual(seen[0], { model: "gemini-3.5-flash", thinking: "MINIMAL", budget: undefined });
  // 3.8 rejects MINIMAL with HTTP 400, so it gets the lowest level it accepts.
  assert.deepEqual(seen[1], { model: "gemini-3.8-flash", thinking: "LOW", budget: undefined });
  assert.deepEqual(seen[2], { model: "gemini-2.5-flash", thinking: undefined, budget: 0 });
  assert.deepEqual(seen[3], { model: "gemini-1.5-flash", thinking: undefined, budget: undefined });
});

// ---------------------------------------------------------------------------
// Engine integration: JSON validity and retries stay in the engine
// ---------------------------------------------------------------------------

test("invalid Gemini JSON triggers exactly one corrective retry in the engine", async () => {
  let call = 0;
  const generate: GeminiGenerateFn = async () => {
    call += 1;
    return { text: call === 1 ? "{not valid json" : validJson() };
  };

  const result = await runTriage({
    ...TICKET,
    provider: providerWith(generate),
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(call, 2);
  assert.equal(result.attempts, 2);
  assert.equal(result.status, "triaged");
  assert.equal(result.provider, "gemini");
  assert.equal(result.model, DEFAULT_GEMINI_MODEL);
  assert.deepEqual(result.classification, VALID);
  assert.equal(result.logStatus, "success");
});

test("Gemini output that stays invalid fails after the retry without inventing a result", async () => {
  const result = await runTriage({
    ...TICKET,
    provider: providerWith(async () => ({ text: "still not json" })),
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(result.attempts, 2);
  assert.equal(result.status, "failed");
  assert.equal(result.classification, null);
  assert.equal(result.errorCode, "invalid_json");
  assert.equal(result.logStatus, "invalid_response");
});

// ---------------------------------------------------------------------------
// Provider errors, timeouts, malformed envelopes
// ---------------------------------------------------------------------------

test("Gemini provider maps HTTP failures and network errors to bounded codes", async () => {
  const limited = providerWith(async () => {
    throw Object.assign(new Error("quota"), { status: 429 });
  });
  await assert.rejects(
    () => limited.complete({ system: "s", user: "u" }, { timeoutMs: 1000 }),
    isCode("rate_limited")
  );

  const serverError = providerWith(async () => {
    throw Object.assign(new Error("boom"), { status: 503 });
  });
  await assert.rejects(
    () => serverError.complete({ system: "s", user: "u" }, { timeoutMs: 1000 }),
    (error: unknown) =>
      error instanceof AiProviderError &&
      error.code === "provider_error" &&
      error.httpStatus === 503
  );

  const network = providerWith(async () => {
    throw new TypeError("fetch failed");
  });
  await assert.rejects(
    () => network.complete({ system: "s", user: "u" }, { timeoutMs: 1000 }),
    isCode("network_error")
  );
});

test("engine does not retry a Gemini provider error", async () => {
  let call = 0;
  const result = await runTriage({
    ...TICKET,
    provider: providerWith(async () => {
      call += 1;
      throw Object.assign(new Error("boom"), { status: 500 });
    }),
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(call, 1);
  assert.equal(result.attempts, 1);
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "provider_error");
  assert.equal(result.logStatus, "provider_error");
});

test("Gemini timeout aborts the request and reports a timeout", async () => {
  const hanging: GeminiGenerateFn = (params) =>
    new Promise((_resolve, reject) => {
      params.config?.abortSignal?.addEventListener("abort", () => {
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      });
    });

  await assert.rejects(
    () => providerWith(hanging).complete({ system: "s", user: "u" }, { timeoutMs: 25 }),
    isCode("timeout")
  );
});

test("Gemini empty completion is a provider error, not a schema retry", async () => {
  await assert.rejects(
    () => providerWith(async () => ({ text: "   " })).complete(
      { system: "s", user: "u" },
      { timeoutMs: 1000 }
    ),
    isCode("provider_error")
  );
});

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

test("Gemini is the default provider and stays configurable", () => {
  assert.equal(DEFAULT_AI_PROVIDER, "gemini");
  assert.equal(DEFAULT_GEMINI_MODEL, "gemini-3.5-flash-lite");

  const byDefault = resolveAiProvider({ GEMINI_API_KEY: "k" });
  assert.equal(byDefault.ok, true);
  if (byDefault.ok) {
    assert.equal(byDefault.provider.name, "gemini");
    assert.equal(byDefault.provider.model, "gemini-3.5-flash-lite");
  }

  const custom = resolveAiProvider({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "k", GEMINI_MODEL: "gemini-3.8-pro" });
  assert.equal(custom.ok, true);
  if (custom.ok) {
    assert.equal(custom.provider.model, "gemini-3.8-pro");
  }

  const deepseek = resolveAiProvider({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "k" });
  assert.equal(deepseek.ok, true);
  if (deepseek.ok) {
    assert.equal(deepseek.provider.name, "deepseek");
  }
});

test("missing Gemini credentials are a configuration error, never a fabricated result", async () => {
  assert.deepEqual(getGeminiConfig({}), { error: "missing_credentials" });

  const resolution = resolveAiProvider({ AI_PROVIDER: "gemini" });
  assert.equal(resolution.ok, false);
  if (!resolution.ok) {
    assert.equal(resolution.code, "missing_credentials");
    assert.equal(resolution.provider, "gemini");
  }

  const runtime = createTriageRuntime({ AI_PROVIDER: "gemini" });
  assert.equal(runtime.provider, null);

  const execution = await executeTriage(TICKET, runtime);
  assert.equal(execution.status, "failed");
  assert.equal(execution.needsHumanCheck, true);
  assert.equal(execution.provider, "gemini");
  assert.equal(execution.errorCode, "missing_credentials");
  assert.equal(execution.logStatus, "config_error");
  assert.equal(execution.attempts, 0);
  assert.equal(execution.classification, null);
});

test("an unsupported provider is still reported without constructing a client", () => {
  const resolution = resolveAiProvider({ AI_PROVIDER: "anthropic", GEMINI_API_KEY: "k" });
  assert.equal(resolution.ok, false);
  if (!resolution.ok) {
    assert.equal(resolution.code, "unsupported_provider");
    assert.equal(resolution.provider, "anthropic");
  }
});
