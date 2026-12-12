import test from "node:test";
import assert from "node:assert/strict";

import {
  TRIAGE_CATEGORIES,
  TRIAGE_TEAMS,
  TRIAGE_URGENCIES,
  triageClassificationSchema,
  type TriageClassification,
} from "../src/lib/validations/triage";
import { AiProviderError } from "../src/lib/ai/errors";
import { DeepSeekProvider } from "../src/lib/ai/deepseek";
import type { AiProvider, PromptMessages } from "../src/lib/ai/types";
import { extractJsonObject, runTriage } from "../src/lib/triage/engine";
import { getTriageConfig, DEFAULT_CONFIDENCE_THRESHOLD } from "../src/lib/triage/config";
import { createTriageRuntime, executeTriage } from "../src/lib/triage/service";
import { buildTicketTriageUpdate, toAiCallLogEntry } from "../src/lib/triage/persist";
import { buildTriageApiPayload } from "../src/lib/triage/response";
import { processTicketIntake } from "../src/lib/ticket-intake";

const VALID: TriageClassification = {
  category: "billing",
  urgency: "high",
  team: "billing",
  confidence: 0.92,
  reason: "Customer was charged twice for the same invoice.",
};

const validJson = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({ ...VALID, ...overrides });

class MockProvider implements AiProvider {
  readonly name = "mock";
  readonly model = "mock-model";
  readonly calls: PromptMessages[] = [];
  private readonly replies: Array<string | Error>;

  constructor(replies: Array<string | Error>) {
    this.replies = [...replies];
  }

  async complete(messages: PromptMessages): Promise<{ content: string; model: string }> {
    this.calls.push(messages);
    const next = this.replies.shift();
    if (next === undefined) {
      throw new AiProviderError("provider_error", "No scripted reply left");
    }
    if (next instanceof Error) {
      throw next;
    }
    return { content: next, model: this.model };
  }
}

function runtimeFor(provider: AiProvider) {
  return {
    provider,
    providerErrorCode: null as null,
    providerName: provider.name,
    model: provider.model,
    config: getTriageConfig({}),
  };
}

const TICKET = {
  subject: "Charged twice",
  body: "I was billed two times for invoice #1042.",
};

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

test("triage schema accepts every allowed category, urgency and team", () => {
  for (const category of TRIAGE_CATEGORIES) {
    for (const urgency of TRIAGE_URGENCIES) {
      for (const team of TRIAGE_TEAMS) {
        const parsed = triageClassificationSchema.safeParse({
          category,
          urgency,
          team,
          confidence: 0.75,
          reason: `Triage for ${category}/${urgency}/${team}.`,
        });
        assert.equal(parsed.success, true, `${category}/${urgency}/${team} should be valid`);
      }
    }
  }
});

test("triage schema rejects invalid enums, confidence, reason and extra keys", () => {
  const cases: Array<[string, unknown]> = [
    ["unknown category", { ...VALID, category: "shipping" }],
    ["unknown urgency", { ...VALID, urgency: "urgent" }],
    ["unknown team", { ...VALID, team: "sales" }],
    ["confidence below 0", { ...VALID, confidence: -0.01 }],
    ["confidence above 1", { ...VALID, confidence: 1.01 }],
    ["confidence as string", { ...VALID, confidence: "0.9" }],
    ["confidence NaN", { ...VALID, confidence: Number.NaN }],
    ["confidence Infinity", { ...VALID, confidence: Number.POSITIVE_INFINITY }],
    ["missing category", { ...VALID, category: undefined }],
    ["missing urgency", { ...VALID, urgency: undefined }],
    ["missing team", { ...VALID, team: undefined }],
    ["missing confidence", { ...VALID, confidence: undefined }],
    ["missing reason", { ...VALID, reason: undefined }],
    ["empty reason", { ...VALID, reason: "   " }],
    ["reason too long", { ...VALID, reason: "x".repeat(281) }],
    ["multi-line reason", { ...VALID, reason: "Line one.\nLine two." }],
    ["extra key", { ...VALID, notes: "extra" }],
  ];

  for (const [label, value] of cases) {
    assert.equal(
      triageClassificationSchema.safeParse(value).success,
      false,
      `${label} must be rejected`
    );
  }
});

test("triage JSON extraction tolerates fences and prose but rejects garbage", () => {
  assert.deepEqual(extractJsonObject(validJson()), VALID);
  assert.deepEqual(
    extractJsonObject("```json\n" + validJson() + "\n```"),
    VALID
  );
  assert.deepEqual(
    extractJsonObject(`Sure, here it is: ${validJson()} — done.`),
    VALID
  );
  assert.equal(extractJsonObject("not json at all"), null);
  assert.equal(extractJsonObject(""), null);
  assert.equal(extractJsonObject("{ broken"), null);
  assert.equal(extractJsonObject("[1,2,3]"), null);
});

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

test("engine returns a valid classification on the first attempt", async () => {
  const provider = new MockProvider([validJson()]);
  const result = await runTriage({
    ...TICKET,
    provider,
    threshold: DEFAULT_CONFIDENCE_THRESHOLD,
    timeoutMs: 5000,
  });

  assert.equal(result.status, "triaged");
  assert.equal(result.attempts, 1);
  assert.equal(result.logStatus, "success");
  assert.equal(result.errorCode, null);
  assert.deepEqual(result.classification, VALID);
  assert.equal(provider.calls.length, 1);
});

test("engine flags low-confidence output for human review", async () => {
  const provider = new MockProvider([validJson({ confidence: 0.42 })]);
  const result = await runTriage({
    ...TICKET,
    provider,
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(result.status, "needs_human_review");
  assert.equal(result.classification?.confidence, 0.42);
  assert.equal(result.logStatus, "success");
});

test("engine retries once with a correction instruction after a schema failure", async () => {
  const provider = new MockProvider([
    JSON.stringify({ category: "billing", urgency: "high" }),
    validJson(),
  ]);
  const result = await runTriage({
    ...TICKET,
    provider,
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(result.status, "triaged");
  assert.equal(result.attempts, 2);
  assert.equal(provider.calls.length, 2);
  assert.match(provider.calls[1].user, /rejected by schema validation/i);
  assert.match(provider.calls[1].system, /CORRECTION/);
});

test("engine fails after the retry when validation keeps failing", async () => {
  const provider = new MockProvider(["not json", JSON.stringify({ ...VALID, team: "sales" })]);
  const result = await runTriage({
    ...TICKET,
    provider,
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(result.status, "failed");
  assert.equal(result.attempts, 2);
  assert.equal(result.errorCode, "schema_validation_failed");
  assert.equal(result.logStatus, "invalid_response");
});

test("engine fails after the retry when the model returns malformed JSON", async () => {
  const provider = new MockProvider(["{oops", "<<<not json>>>"]);
  const result = await runTriage({
    ...TICKET,
    provider,
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(result.status, "failed");
  assert.equal(result.attempts, 2);
  assert.equal(result.errorCode, "invalid_json");
  assert.equal(result.logStatus, "invalid_response");
});

test("engine does not retry provider timeouts and reports the timeout code", async () => {
  const provider = new MockProvider([new AiProviderError("timeout", "slow")]);
  const result = await runTriage({
    ...TICKET,
    provider,
    threshold: 0.7,
    timeoutMs: 5000,
  });

  assert.equal(result.status, "failed");
  assert.equal(result.attempts, 1);
  assert.equal(result.errorCode, "timeout");
  assert.equal(result.logStatus, "timeout");
});

test("engine maps rate limiting and provider errors to bounded log statuses", async () => {
  const limited = await runTriage({
    ...TICKET,
    provider: new MockProvider([new AiProviderError("rate_limited", "429")]),
    threshold: 0.7,
    timeoutMs: 5000,
  });
  assert.equal(limited.status, "failed");
  assert.equal(limited.logStatus, "rate_limited");

  const broken = await runTriage({
    ...TICKET,
    provider: new MockProvider([new AiProviderError("provider_error", "500")]),
    threshold: 0.7,
    timeoutMs: 5000,
  });
  assert.equal(broken.logStatus, "provider_error");
});

test("engine respects the overall deadline", async () => {
  const provider = new MockProvider([validJson(), validJson()]);
  const result = await runTriage({
    ...TICKET,
    provider,
    threshold: 0.7,
    // No budget left: the engine must not call the provider at all.
    timeoutMs: 0,
    attemptTimeoutMs: 1,
  });

  assert.equal(result.status, "failed");
  assert.equal(result.attempts, 0);
  assert.equal(result.errorCode, "timeout");
  assert.equal(provider.calls.length, 0);
});

// ---------------------------------------------------------------------------
// Config / credentials
// ---------------------------------------------------------------------------

test("triage config defaults and clamps the documented threshold", () => {
  const defaults = getTriageConfig({});
  assert.equal(defaults.threshold, 0.7);
  assert.equal(defaults.timeoutMs, 5000);

  assert.equal(getTriageConfig({ TRIAGE_CONFIDENCE_THRESHOLD: "0.85" }).threshold, 0.85);
  assert.equal(getTriageConfig({ TRIAGE_CONFIDENCE_THRESHOLD: "2" }).threshold, 1);
  assert.equal(getTriageConfig({ TRIAGE_CONFIDENCE_THRESHOLD: "-1" }).threshold, 0);
  assert.equal(getTriageConfig({ TRIAGE_CONFIDENCE_THRESHOLD: "nope" }).threshold, 0.7);
});

test("missing credentials produce a failed execution without calling a provider", async () => {
  const runtime = createTriageRuntime({ AI_PROVIDER: "deepseek" });
  assert.equal(runtime.provider, null);

  const execution = await executeTriage(TICKET, runtime);
  assert.equal(execution.status, "failed");
  assert.equal(execution.needsHumanCheck, true);
  assert.equal(execution.errorCode, "missing_credentials");
  assert.equal(execution.logStatus, "config_error");
  assert.equal(execution.attempts, 0);
});

test("unsupported AI_PROVIDER is reported as a configuration error", async () => {
  const runtime = createTriageRuntime({ AI_PROVIDER: "openai", DEEPSEEK_API_KEY: "x" });
  assert.equal(runtime.provider, null);
  assert.equal(runtime.providerErrorCode, "unsupported_provider");
});

// ---------------------------------------------------------------------------
// DeepSeek adapter
// ---------------------------------------------------------------------------

test("DeepSeek adapter maps HTTP responses and timeouts", async () => {
  const okFetch = (async () =>
    new Response(
      JSON.stringify({
        model: "deepseek-chat",
        choices: [{ message: { content: validJson() } }],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )) as unknown as typeof fetch;

  const provider = new DeepSeekProvider(
    { apiKey: "test-key", model: "deepseek-chat", baseUrl: "https://example.test" },
    { fetchImpl: okFetch }
  );
  const completion = await provider.complete(
    { system: "s", user: "u" },
    { timeoutMs: 1000 }
  );
  assert.equal(completion.content, validJson());
  assert.equal(completion.model, "deepseek-chat");

  const limited = new DeepSeekProvider(
    { apiKey: "k", model: "m", baseUrl: "https://example.test" },
    { fetchImpl: (async () => new Response("{}", { status: 429 })) as unknown as typeof fetch }
  );
  await assert.rejects(
    () => limited.complete({ system: "s", user: "u" }, { timeoutMs: 1000 }),
    (error: unknown) =>
      error instanceof AiProviderError && error.code === "rate_limited"
  );

  const network = new DeepSeekProvider(
    { apiKey: "k", model: "m", baseUrl: "https://example.test" },
    {
      fetchImpl: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    }
  );
  await assert.rejects(
    () => network.complete({ system: "s", user: "u" }, { timeoutMs: 1000 }),
    (error: unknown) =>
      error instanceof AiProviderError && error.code === "network_error"
  );

  const hangingFetch = ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }))
      );
    })) as unknown as typeof fetch;

  const slow = new DeepSeekProvider(
    { apiKey: "k", model: "m", baseUrl: "https://example.test" },
    { fetchImpl: hangingFetch }
  );
  await assert.rejects(
    () => slow.complete({ system: "s", user: "u" }, { timeoutMs: 25 }),
    (error: unknown) => error instanceof AiProviderError && error.code === "timeout"
  );
});

// ---------------------------------------------------------------------------
// Intake integration (mocked AI, no network, no Supabase)
// ---------------------------------------------------------------------------

interface IntakeCapture {
  insert: Record<string, unknown> | null;
  persist: { ticketId: string; workspaceId: string; execution: unknown } | null;
  log: Record<string, unknown> | null;
  executeCalls: number;
}

async function runIntake(
  provider: AiProvider,
  options: { persistError?: string; unauthorized?: boolean } = {}
): Promise<{ result: Awaited<ReturnType<typeof processTicketIntake>>; capture: IntakeCapture }> {
  const capture: IntakeCapture = { insert: null, persist: null, log: null, executeCalls: 0 };
  const runtime = runtimeFor(provider);

  const result = await processTicketIntake(
    {
      subject: TICKET.subject,
      body: TICKET.body,
      sender: "customer@example.com",
      receivedAt: "2026-12-11T10:00:00Z",
    },
    {
      isConfigured: () => true,
      getUserAndWorkspace: async () =>
        options.unauthorized ? null : { userId: "user-1", workspaceId: "ws-1" },
      insertTicket: async (payload) => {
        capture.insert = payload;
        return { data: { id: "ticket-1", ...payload }, error: null };
      },
      triage: {
        execute: async (input) => {
          capture.executeCalls += 1;
          return executeTriage(
            { subject: input.subject, body: input.body },
            runtime
          );
        },
        persist: async (input) => {
          capture.persist = {
            ticketId: input.ticketId,
            workspaceId: input.workspaceId,
            execution: input.execution,
          };
          return { error: options.persistError ?? null };
        },
        log: async (entry) => {
          capture.log = entry as unknown as Record<string, unknown>;
          return { error: null };
        },
      },
    }
  );

  return { result, capture };
}

test("intake persists a validated classification, update and AI log", async () => {
  const { result, capture } = await runIntake(new MockProvider([validJson()]));

  assert.equal(result.status, 201);
  const body = result.body as {
    ticket: { id: string };
    triage: { status: string; category: string; urgency: string; team: string; confidence: number; needsHumanCheck: boolean; storageStatus: string };
  };

  assert.equal(body.ticket.id, "ticket-1");
  assert.equal(body.triage.status, "triaged");
  assert.equal(body.triage.category, "billing");
  assert.equal(body.triage.urgency, "high");
  assert.equal(body.triage.team, "billing");
  assert.equal(body.triage.confidence, 0.92);
  assert.equal(body.triage.needsHumanCheck, false);
  assert.equal(body.triage.storageStatus, "saved");

  // Ticket insert keeps Phase 1 semantics and is workspace-scoped server-side.
  assert.equal(capture.insert?.workspace_id, "ws-1");
  assert.equal(capture.insert?.status, "awaiting_triage");
  assert.equal(capture.insert?.source, "manual");

  assert.equal(capture.persist?.ticketId, "ticket-1");
  assert.equal(capture.persist?.workspaceId, "ws-1");

  const update = capture.persist?.execution
    ? buildTicketTriageUpdate(capture.persist.execution as never)
    : null;
  assert.equal(update?.status, "triaged");
  assert.equal(update?.triage_status, "triaged");
  assert.equal(update?.needs_human_check, false);
  assert.equal(update?.category, "billing");

  // The AI log holds metadata only — never ticket content or credentials.
  const log = capture.log as Record<string, unknown>;
  assert.equal(log.workspace_id, "ws-1");
  assert.equal(log.ticket_id, "ticket-1");
  assert.equal(log.provider, "mock");
  assert.equal(log.prompt_version, "v1");
  assert.equal(log.status, "success");
  assert.equal(log.cost_usd, null);
  assert.equal(log.error_code, null);
  for (const forbidden of ["subject", "body", "api_key", "authorization"]) {
    assert.equal(forbidden in log, false, `log must not contain ${forbidden}`);
  }
});

test("intake flags low-confidence classifications for human review", async () => {
  const { result, capture } = await runIntake(
    new MockProvider([validJson({ confidence: 0.31 })])
  );

  const body = result.body as { triage: { status: string; needsHumanCheck: boolean } };
  assert.equal(result.status, 201);
  assert.equal(body.triage.status, "needs_human_review");
  assert.equal(body.triage.needsHumanCheck, true);

  const update = buildTicketTriageUpdate(capture.persist?.execution as never);
  assert.equal(update.status, "in_review");
  assert.equal(update.triage_status, "needs_human_review");
  assert.equal(update.needs_human_check, true);
  assert.equal(update.confidence, 0.31);
});

test("a provider timeout keeps the ticket, flags review and logs the failure", async () => {
  const { result, capture } = await runIntake(
    new MockProvider([new AiProviderError("timeout", "slow")])
  );

  const body = result.body as {
    ticket: { id: string };
    triage: { status: string; needsHumanCheck: boolean; errorCode: string };
  };
  assert.equal(result.status, 201);
  assert.equal(body.ticket.id, "ticket-1");
  assert.equal(body.triage.status, "failed");
  assert.equal(body.triage.needsHumanCheck, true);
  assert.equal(body.triage.errorCode, "timeout");

  const update = buildTicketTriageUpdate(capture.persist?.execution as never);
  assert.equal(update.status, "awaiting_triage");
  assert.equal(update.triage_status, "failed");
  assert.equal(update.needs_human_check, true);
  assert.equal(update.category, null);

  assert.equal((capture.log as Record<string, unknown>).status, "timeout");
});

test("missing credentials keep the ticket and log a config error", async () => {
  const runtime = createTriageRuntime({});
  const capture: IntakeCapture = { insert: null, persist: null, log: null, executeCalls: 0 };

  const result = await processTicketIntake(
    {
      subject: TICKET.subject,
      body: TICKET.body,
      sender: "customer@example.com",
      receivedAt: "2026-12-11T10:00:00Z",
    },
    {
      isConfigured: () => true,
      getUserAndWorkspace: async () => ({ userId: "user-1", workspaceId: "ws-1" }),
      insertTicket: async (payload) => {
        capture.insert = payload;
        return { data: { id: "ticket-2", ...payload }, error: null };
      },
      triage: {
        execute: async (input) => {
          capture.executeCalls += 1;
          return executeTriage({ subject: input.subject, body: input.body }, runtime);
        },
        persist: async (input) => {
          capture.persist = { ticketId: input.ticketId, workspaceId: input.workspaceId, execution: input.execution };
          return { error: null };
        },
        log: async (entry) => {
          capture.log = entry as unknown as Record<string, unknown>;
          return { error: null };
        },
      },
    }
  );

  const body = result.body as { ticket: { id: string }; triage: { status: string; errorCode: string; message: string } };
  assert.equal(result.status, 201);
  assert.equal(body.ticket.id, "ticket-2");
  assert.equal(body.triage.status, "failed");
  assert.equal(body.triage.errorCode, "missing_credentials");
  assert.match(body.triage.message, /not configured/i);

  const log = capture.log as Record<string, unknown>;
  assert.equal(log.status, "config_error");
  assert.equal(log.error_code, "missing_credentials");
});

test("a failed triage write is reported without losing the ticket", async () => {
  const { result } = await runIntake(new MockProvider([validJson()]), {
    persistError: "column does not exist",
  });

  const body = result.body as {
    ticket: { id: string };
    triage: { storageStatus: string; needsHumanCheck: boolean; message: string };
  };
  assert.equal(result.status, 201);
  assert.equal(body.ticket.id, "ticket-1");
  assert.equal(body.triage.storageStatus, "failed");
  assert.equal(body.triage.needsHumanCheck, true);
  assert.match(body.triage.message, /could not be saved/i);
});

test("unauthenticated intake never invokes triage or writes a ticket", async () => {
  const { result, capture } = await runIntake(new MockProvider([validJson()]), {
    unauthorized: true,
  });

  assert.equal(result.status, 401);
  assert.equal(capture.executeCalls, 0);
  assert.equal(capture.insert, null);
  assert.equal(capture.persist, null);
  assert.equal(capture.log, null);
});

test("triage updates and logs stay inside the authenticated workspace", async () => {
  const { capture } = await runIntake(new MockProvider([validJson()]));

  assert.equal(capture.insert?.workspace_id, "ws-1");
  assert.equal(capture.persist?.workspaceId, "ws-1");
  assert.equal((capture.log as Record<string, unknown>).workspace_id, "ws-1");
  assert.equal((capture.log as Record<string, unknown>).ticket_id, "ticket-1");
});

test("the API payload never exposes model output, stacks or credentials", async () => {
  const execution = await executeTriage(TICKET, runtimeFor(new MockProvider([validJson()])));
  const payload = buildTriageApiPayload(execution, { storageStatus: "saved" });

  assert.equal(payload.status, "triaged");
  assert.equal(payload.category, "billing");
  assert.equal(payload.reason, VALID.reason);
  assert.deepEqual(Object.keys(payload).sort(), [
    "category",
    "confidence",
    "errorCode",
    "latencyMs",
    "message",
    "model",
    "needsHumanCheck",
    "promptVersion",
    "reason",
    "status",
    "storageStatus",
    "team",
    "urgency",
  ]);
});

test("AI log entry mapping includes timings and never fabricates cost", async () => {
  const execution = await executeTriage(TICKET, runtimeFor(new MockProvider([validJson()])));
  const entry = toAiCallLogEntry(execution, { ticketId: "ticket-1", workspaceId: "ws-1" });

  assert.equal(entry.latency_ms >= 0, true);
  assert.equal(entry.cost_usd, null);
  assert.match(entry.started_at, /^\d{4}-/);
  assert.match(entry.completed_at, /^\d{4}-/);
  assert.equal(entry.prompt_version, "v1");
});
