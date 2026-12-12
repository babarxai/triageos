import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_EVAL_STEP_DELAY_MS,
  EvalRunLock,
  MAX_EVAL_STEP_DELAY_MS,
  isDuplicatePredictionError,
  isRateLimitedErrorCode,
  resolveEvalStepDelayMs,
  runEvalLoop,
  selectPendingItems,
  summarizeEvalBatch,
  type EvalStepOutcome,
} from "../src/lib/eval/reliability";
import {
  computeEvalMetrics,
  isBenchmarkValid,
  isRateLimitedTicket,
  isScoredTicket,
  listIncorrectPredictions,
  type EvalEvaluatedTicket,
  type EvalMetrics,
} from "../src/lib/eval/metrics";
import { buildPromptComparison } from "../src/lib/eval/comparison";
import { buildOptimizationResults } from "../src/lib/eval/optimization";
import type { EvalRunRecord, EvalRunSummary } from "../src/lib/eval/types";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function ticket(
  overrides: Partial<EvalEvaluatedTicket> = {}
): EvalEvaluatedTicket {
  return {
    dataset_key: "k",
    subject: "s",
    expected_category: "billing",
    expected_urgency: "low",
    expected_team: "billing",
    predicted_category: "billing",
    predicted_urgency: "low",
    predicted_team: "billing",
    status: "success",
    confidence: 0.9,
    reason: "r",
    error_code: null,
    latency_ms: 900,
    ...overrides,
  };
}

function rateLimitedTicket(): EvalEvaluatedTicket {
  return ticket({
    status: "failed",
    predicted_category: null,
    predicted_urgency: null,
    predicted_team: null,
    confidence: null,
    reason: null,
    error_code: "rate_limited",
    latency_ms: 398,
  });
}

function timeoutTicket(): EvalEvaluatedTicket {
  return ticket({
    status: "failed",
    predicted_category: null,
    predicted_urgency: null,
    predicted_team: null,
    confidence: null,
    reason: null,
    error_code: "timeout",
    latency_ms: 4500,
  });
}

function runRecord(overrides: Partial<EvalRunRecord> = {}): EvalRunRecord {
  return {
    id: "run-1",
    workspace_id: "ws-1",
    prompt_version: "v1",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    status: "completed",
    dataset_version: "eval-v1",
    dataset_size: 4,
    processed_count: 4,
    started_at: "2026-12-12T00:00:00.000Z",
    completed_at: "2026-12-12T00:01:00.000Z",
    created_by: null,
    created_at: "2026-12-12T00:00:00.000Z",
    ...overrides,
  };
}

function summary(metrics: EvalMetrics, run = runRecord()): EvalRunSummary {
  return { run, metrics, evaluatedCount: metrics.total };
}

function outcome(overrides: Partial<EvalStepOutcome> = {}): EvalStepOutcome {
  return {
    ok: true,
    status: "running",
    processed: 1,
    total: 3,
    done: false,
    rateLimited: 0,
    message: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Pacing configuration
// ---------------------------------------------------------------------------

test("pacing: 20 second default, numeric strings, clamping", () => {
  assert.equal(DEFAULT_EVAL_STEP_DELAY_MS, 20_000);
  assert.equal(resolveEvalStepDelayMs(undefined), 20_000);
  assert.equal(resolveEvalStepDelayMs(null), 20_000);
  assert.equal(resolveEvalStepDelayMs(""), 20_000);
  assert.equal(resolveEvalStepDelayMs("not-a-number"), 20_000);
  assert.equal(resolveEvalStepDelayMs(5_000), 5_000);
  assert.equal(resolveEvalStepDelayMs("2500"), 2_500);
  assert.equal(resolveEvalStepDelayMs(0), 0);
  assert.equal(resolveEvalStepDelayMs(-1), 0);
  assert.equal(resolveEvalStepDelayMs(MAX_EVAL_STEP_DELAY_MS + 1), MAX_EVAL_STEP_DELAY_MS);
});

// ---------------------------------------------------------------------------
// Rate-limit detection
// ---------------------------------------------------------------------------

test("rate limit: only HTTP 429 code is treated as a quota rejection", () => {
  assert.equal(isRateLimitedErrorCode("rate_limited"), true);
  assert.equal(isRateLimitedErrorCode("timeout"), false);
  assert.equal(isRateLimitedErrorCode("invalid_json"), false);
  assert.equal(isRateLimitedErrorCode(null), false);

  const batch = summarizeEvalBatch([
    { status: "success", errorCode: null },
    { status: "success", errorCode: null },
    { status: "failed", errorCode: "rate_limited" },
    { status: "failed", errorCode: "timeout" },
  ]);

  assert.deepEqual(batch, {
    total: 4,
    successes: 2,
    rateLimited: 1,
    otherFailures: 1,
    blockedByRateLimit: true,
  });

  const clean = summarizeEvalBatch([{ status: "success", errorCode: null }]);
  assert.equal(clean.blockedByRateLimit, false);
  assert.equal(clean.rateLimited, 0);
});

// ---------------------------------------------------------------------------
// Duplicate protection
// ---------------------------------------------------------------------------

test("duplicates: stored predictions remove items from the next batch", () => {
  const items = [{ id: "i1" }, { id: "i2" }, { id: "i3" }];
  const done = new Set<string>();

  assert.deepEqual(selectPendingItems(items, done), items);

  done.add("i1");
  const second = selectPendingItems(items, done);
  assert.deepEqual(
    second.map((item) => item.id),
    ["i2", "i3"]
  );

  // Repeating the same request cannot resend an item that already has a row.
  done.add("i2");
  done.add("i3");
  assert.deepEqual(selectPendingItems(items, done), []);
});

test("duplicates: unique-violation errors are recognised", () => {
  assert.equal(isDuplicatePredictionError({ code: "23505" }), true);
  assert.equal(isDuplicatePredictionError({ code: "23503" }), false);
  assert.equal(isDuplicatePredictionError(null), false);
  assert.equal(isDuplicatePredictionError(undefined), false);
});

// ---------------------------------------------------------------------------
// Concurrency lock
// ---------------------------------------------------------------------------

test("lock: one loop per run id, independent runs, release allows reuse", () => {
  const lock = new EvalRunLock();

  assert.equal(lock.tryAcquire("run-a"), true);
  assert.equal(lock.tryAcquire("run-a"), false, "same run must not start twice");
  assert.equal(lock.isActive("run-a"), true);
  assert.deepEqual(lock.activeRunIds(), ["run-a"]);

  assert.equal(lock.tryAcquire("run-b"), true);
  assert.deepEqual(lock.activeRunIds().sort(), ["run-a", "run-b"]);

  lock.release("run-a");
  assert.equal(lock.isActive("run-a"), false);
  assert.equal(lock.tryAcquire("run-a"), true);

  assert.equal(lock.tryAcquire(""), false);
});

// ---------------------------------------------------------------------------
// Sequential execution and pacing
// ---------------------------------------------------------------------------

test("loop: requests are strictly sequential and paced between batches", async () => {
  const order: string[] = [];
  const waits: number[] = [];
  const phases: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const steps = [
    outcome({ processed: 1 }),
    outcome({ processed: 2 }),
    outcome({ processed: 3, done: true, status: "completed" }),
  ];
  let index = 0;

  const result = await runEvalLoop({
    initialProcessed: 0,
    total: 3,
    delayMs: 20_000,
    step: async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      order.push(`step-${index + 1}`);
      await Promise.resolve();
      inFlight -= 1;
      return steps[index++];
    },
    wait: async (ms) => {
      order.push(`wait-${ms}`);
      waits.push(ms);
    },
    onProgress: (progress) => phases.push(progress.phase),
  });

  assert.equal(result.status, "completed");
  assert.equal(result.processed, 3);
  assert.equal(result.attempts, 3);
  assert.equal(maxInFlight, 1, "no overlapping step requests");
  assert.deepEqual(waits, [20_000, 20_000], "delay between batches only");
  assert.deepEqual(order, [
    "step-1",
    "wait-20000",
    "step-2",
    "wait-20000",
    "step-3",
  ]);
  assert.deepEqual(phases, ["running", "waiting", "running", "waiting", "running"]);
});

test("loop: resumes from stored progress without re-running tickets", async () => {
  let calls = 0;
  let seenInitial = -1;

  const result = await runEvalLoop({
    initialProcessed: 5,
    total: 6,
    delayMs: 0,
    step: async (processed) => {
      calls += 1;
      seenInitial = processed;
      return outcome({ processed: 6, total: 6, done: true, status: "completed" });
    },
    wait: async () => {},
  });

  assert.equal(calls, 1);
  assert.equal(seenInitial, 5);
  assert.equal(result.status, "completed");
  assert.equal(result.processed, 6);
});

test("loop: a zero delay still runs sequentially", async () => {
  const waits: number[] = [];
  const steps = [
    outcome({ processed: 1 }),
    outcome({ processed: 2, done: true, status: "completed" }),
  ];
  let index = 0;

  await runEvalLoop({
    initialProcessed: 0,
    total: 2,
    delayMs: 0,
    step: async () => steps[index++],
    wait: async (ms) => {
      waits.push(ms);
    },
  });

  assert.deepEqual(waits, []);
});

// ---------------------------------------------------------------------------
// Rate-limited and failed runs
// ---------------------------------------------------------------------------

test("loop: a rate-limited batch stops the run and reports the 429 count", async () => {
  let calls = 0;
  const result = await runEvalLoop({
    initialProcessed: 0,
    total: 100,
    delayMs: 20_000,
    step: async () => {
      calls += 1;
      return outcome({
        processed: 5,
        total: 100,
        done: true,
        status: "failed",
        rateLimited: 5,
        message: "rate limited",
      });
    },
    wait: async () => {},
  });

  assert.equal(calls, 1, "no further batches after a rate limit");
  assert.equal(result.status, "failed");
  assert.equal(result.rateLimited, 5);
  assert.equal(result.processed, 5);
});

test("loop: a failed step without rate limiting still stops", async () => {
  let calls = 0;
  const result = await runEvalLoop({
    initialProcessed: 0,
    total: 10,
    delayMs: 20_000,
    step: async () => {
      calls += 1;
      return outcome({
        ok: false,
        processed: 0,
        total: 10,
        message: "The evaluation batch failed.",
      });
    },
    wait: async () => {},
  });

  assert.equal(calls, 1);
  assert.equal(result.status, "failed");
  assert.equal(result.message, "The evaluation batch failed.");
});

test("loop: no progress is a failure instead of an infinite spin", async () => {
  let calls = 0;
  const result = await runEvalLoop({
    initialProcessed: 0,
    total: 10,
    delayMs: 0,
    step: async () => {
      calls += 1;
      return outcome({ processed: 0, total: 10, done: false });
    },
    wait: async () => {},
  });

  assert.equal(calls, 1);
  assert.equal(result.status, "failed");
  assert.equal(result.message, "The evaluation stopped making progress.");
});

test("loop: interruption aborts before the next provider batch", async () => {
  let calls = 0;
  const result = await runEvalLoop({
    initialProcessed: 0,
    total: 10,
    isAborted: () => true,
    step: async () => {
      calls += 1;
      return outcome({ processed: 1 });
    },
  });

  assert.equal(calls, 0);
  assert.equal(result.status, "failed");
  assert.match(result.message ?? "", /interrupted/i);
});

// ---------------------------------------------------------------------------
// Metrics: rate limits are not prompt mistakes
// ---------------------------------------------------------------------------

function mixedMetrics(): EvalMetrics {
  return computeEvalMetrics([
    ticket({ dataset_key: "a" }),
    ticket({ dataset_key: "b" }),
    timeoutTicket(),
    rateLimitedTicket(),
  ]);
}

test("metrics: rate-limited calls are counted separately and excluded from accuracy", () => {
  const metrics = mixedMetrics();

  assert.equal(metrics.total, 4);
  assert.equal(metrics.successCount, 2);
  assert.equal(metrics.rateLimitedCount, 1);
  assert.equal(metrics.failedCount, 1, "timeout stays a failed model call");
  assert.equal(metrics.overall.total, 3, "denominator excludes the 429");
  assert.equal(metrics.overall.correct, 2);
  assert.equal(metrics.category.total, 3);
  assert.equal(metrics.confusion.category.total, 3);

  assert.equal(isBenchmarkValid(metrics), false);
});

test("metrics: non-rate-limit failures still count as incorrect predictions", () => {
  const metrics = computeEvalMetrics([ticket({ dataset_key: "a" }), timeoutTicket()]);

  assert.equal(metrics.rateLimitedCount, 0);
  assert.equal(metrics.failedCount, 1);
  assert.equal(metrics.overall.total, 2);
  assert.equal(metrics.overall.correct, 1);
  assert.equal(metrics.overall.accuracy, 0.5);
  assert.equal(isBenchmarkValid(metrics), true);
});

test("metrics: rate-limited tickets are excluded from the incorrect-prediction list", () => {
  const tickets = [
    ticket({ dataset_key: "a" }),
    ticket({ dataset_key: "b", predicted_category: "bug" }),
    rateLimitedTicket(),
  ];

  assert.equal(isRateLimitedTicket(tickets[2]), true);
  assert.equal(isScoredTicket(tickets[2]), false);

  const incorrect = listIncorrectPredictions(tickets);
  assert.equal(incorrect.length, 1);
  assert.equal(incorrect[0].dataset_key, "b");
});

test("metrics: an empty run is not a valid benchmark", () => {
  assert.equal(isBenchmarkValid(computeEvalMetrics([])), false);
});

// ---------------------------------------------------------------------------
// Comparison / optimization exclusion
// ---------------------------------------------------------------------------

test("comparison: a rate-limited completed run never becomes a baseline", () => {
  const comparison = buildPromptComparison([summary(mixedMetrics())]);
  assert.equal(comparison.v1, null);
  assert.equal(comparison.comparable, false);

  const clean = computeEvalMetrics([ticket(), ticket()]);
  const valid = buildPromptComparison([summary(clean)]);
  assert.notEqual(valid.v1, null);
  assert.equal(valid.v1?.metrics.rateLimitedCount, 0);
});

test("optimization: rate-limited runs are excluded with an explicit note", () => {
  const results = buildOptimizationResults([summary(mixedMetrics())]);

  assert.equal(results.baseline, null);
  assert.equal(results.comparable, false);
  assert.notEqual(results.excludedRunNote, null);
  assert.match(results.excludedRunNote ?? "", /rate-limited/);
  assert.equal(results.pendingReason, results.excludedRunNote);
});
