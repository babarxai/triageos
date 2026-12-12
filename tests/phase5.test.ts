import test from "node:test";
import assert from "node:assert/strict";

import {
  EVAL_DATASET,
  EVAL_DATASET_SIZE,
  EVAL_DATASET_VERSION,
  evalDatasetTicketSchema,
  validateEvalDataset,
} from "../src/lib/eval/dataset";
import {
  buildConfusionMatrix,
  computeEvalMetrics,
  formatAccuracy,
  isTicketFullyCorrect,
  listIncorrectPredictions,
  mismatchedFields,
  UNCLASSIFIED_LABEL,
  type EvalEvaluatedTicket,
  type EvalMetrics,
} from "../src/lib/eval/metrics";
import {
  buildPromptComparison,
  accuracyDelta,
} from "../src/lib/eval/comparison";
import {
  canAccessEvalWorkspace,
  canRunEvaluations,
  canTransitionEvalRun,
  evaluationProgress,
  formatRunStatus,
  isTerminalEvalRunStatus,
  type EvalRunStatus,
} from "../src/lib/eval/run-state";
import {
  evalRunStepSchema,
  resolveEvalBatchSize,
  startEvalRunSchema,
} from "../src/lib/validations/eval";
import {
  aggregateDashboardTickets,
  countDraftApprovals,
  dashboardRangeStartIso,
  formatTriageDuration,
  parseDashboardRange,
  type DashboardReplyRow,
  type DashboardTicketRow,
} from "../src/lib/dashboard/aggregate";
import type {
  EvalPredictionRecord,
  EvalRunItemRecord,
  EvalRunRecord,
  EvalRunSummary,
} from "../src/lib/eval/types";
import {
  DEFAULT_TRIAGE_PROMPT_VERSION,
  TRIAGE_PROMPT_VERSIONS,
  isTriagePromptVersion,
} from "../src/lib/prompt-versions";

const NOW = Date.UTC(2026, 11, 12, 12, 0, 0); // 2026-12-12T12:00:00Z

function evaluatedTicket(
  overrides: Partial<EvalEvaluatedTicket> = {}
): EvalEvaluatedTicket {
  return {
    dataset_key: "eval-001",
    subject: "Invoice amount is wrong",
    expected_category: "billing",
    expected_urgency: "high",
    expected_team: "billing",
    predicted_category: "billing",
    predicted_urgency: "high",
    predicted_team: "billing",
    status: "success",
    confidence: 0.9,
    reason: "invoice",
    error_code: null,
    latency_ms: 120,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Dataset integrity and validation
// ---------------------------------------------------------------------------

test("eval dataset: contains exactly 100 valid, uniquely keyed tickets", () => {
  assert.equal(EVAL_DATASET.length, EVAL_DATASET_SIZE);
  assert.equal(EVAL_DATASET_SIZE, 100);
  assert.match(EVAL_DATASET_VERSION, /^\d{4}-\d{2}-\d{2}$/);

  const validation = validateEvalDataset();
  assert.equal(validation.ok, true, validation.errors.join(" "));

  const keys = new Set(EVAL_DATASET.map((ticket) => ticket.key));
  assert.equal(keys.size, EVAL_DATASET_SIZE);
});

test("eval dataset: covers every category, urgency and team at least once", () => {
  for (const category of [
    "billing",
    "bug",
    "account",
    "feature_request",
    "general",
  ]) {
    assert.ok(
      EVAL_DATASET.some((ticket) => ticket.expectedCategory === category),
      `missing expected category ${category}`
    );
  }
  for (const urgency of ["low", "medium", "high", "critical"]) {
    assert.ok(
      EVAL_DATASET.some((ticket) => ticket.expectedUrgency === urgency),
      `missing expected urgency ${urgency}`
    );
  }
  for (const team of ["billing", "tech", "success"]) {
    assert.ok(
      EVAL_DATASET.some((ticket) => ticket.expectedTeam === team),
      `missing expected team ${team}`
    );
  }
});

test("eval dataset: rows are strict and reject unknown labels or extra keys", () => {
  const valid = EVAL_DATASET[0];
  assert.equal(evalDatasetTicketSchema.safeParse(valid).success, true);

  assert.equal(
    evalDatasetTicketSchema.safeParse({
      ...valid,
      expectedCategory: "unknown",
    }).success,
    false
  );

  assert.equal(
    evalDatasetTicketSchema.safeParse({ ...valid, extra: true }).success,
    false
  );
});

test("eval dataset: validation reports duplicates and wrong length", () => {
  const duplicate = [EVAL_DATASET[0], EVAL_DATASET[0]];
  const duplicateResult = validateEvalDataset(duplicate);
  assert.equal(duplicateResult.ok, false);
  assert.ok(
    duplicateResult.errors.some((message) => message.includes("exactly 100"))
  );
  assert.ok(
    duplicateResult.errors.some((message) => message.includes("Duplicate"))
  );
});

// ---------------------------------------------------------------------------
// Accuracy and confusion matrices
// ---------------------------------------------------------------------------

test("metrics: exact matches are correct and mismatches are incorrect", () => {
  const tickets = [
    evaluatedTicket(),
    evaluatedTicket({
      dataset_key: "eval-002",
      expected_category: "bug",
      expected_urgency: "medium",
      expected_team: "tech",
      predicted_category: "bug",
      predicted_urgency: "high",
      predicted_team: "tech",
    }),
    evaluatedTicket({
      dataset_key: "eval-003",
      expected_category: "account",
      expected_urgency: "low",
      expected_team: "success",
      predicted_category: "general",
      predicted_urgency: "low",
      predicted_team: "success",
    }),
  ];

  const metrics = computeEvalMetrics(tickets);
  assert.equal(metrics.total, 3);
  assert.equal(metrics.category.correct, 2);
  assert.equal(metrics.category.incorrect, 1);
  assert.equal(metrics.urgency.correct, 2);
  assert.equal(metrics.team.correct, 3);
  assert.equal(metrics.overall.correct, 1);
  assert.equal(metrics.failedCount, 0);
  assert.ok(Math.abs((metrics.overall.accuracy ?? 0) - 1 / 3) < 1e-9);
});

test("metrics: failed calls count as incorrect and never shrink the denominator", () => {
  const metrics = computeEvalMetrics([
    evaluatedTicket(),
    evaluatedTicket({
      dataset_key: "eval-002",
      status: "failed",
      predicted_category: null,
      predicted_urgency: null,
      predicted_team: null,
      confidence: null,
      reason: null,
      error_code: "timeout",
      latency_ms: 4500,
    }),
  ]);

  assert.equal(metrics.total, 2);
  assert.equal(metrics.successCount, 1);
  assert.equal(metrics.failedCount, 1);
  assert.equal(metrics.category.correct, 1);
  assert.equal(metrics.category.incorrect, 1);
  assert.equal(metrics.overall.accuracy, 0.5);
  assert.equal(metrics.averageLatencyMs, 2310);
});

test("metrics: empty input yields null accuracy, never 0%", () => {
  const metrics = computeEvalMetrics([]);
  assert.equal(metrics.category.accuracy, null);
  assert.equal(metrics.urgency.accuracy, null);
  assert.equal(metrics.team.accuracy, null);
  assert.equal(metrics.overall.accuracy, null);
  assert.equal(metrics.averageLatencyMs, null);
  assert.equal(formatAccuracy(null), "—");
  assert.equal(formatAccuracy(0.5), "50%");
});

test("confusion matrix: expected rows count predicted columns, nulls are unclassified", () => {
  const tickets = [
    evaluatedTicket(),
    evaluatedTicket({
      dataset_key: "eval-002",
      expected_category: "bug",
      predicted_category: "bug",
      expected_urgency: "medium",
      predicted_urgency: "medium",
      expected_team: "tech",
      predicted_team: "tech",
    }),
    evaluatedTicket({
      dataset_key: "eval-003",
      expected_category: "bug",
      predicted_category: "billing",
      expected_urgency: "medium",
      predicted_urgency: "low",
      expected_team: "tech",
      predicted_team: "billing",
    }),
    evaluatedTicket({
      dataset_key: "eval-004",
      expected_category: "billing",
      status: "failed",
      predicted_category: null,
      predicted_urgency: null,
      predicted_team: null,
      error_code: "provider_error",
    }),
  ];

  const category = buildConfusionMatrix(tickets, "category");
  const billingRow = category.rows.find((row) => row.expected === "billing");
  const bugRow = category.rows.find((row) => row.expected === "bug");
  assert.ok(billingRow);
  assert.ok(bugRow);

  assert.equal(category.columnLabels.includes(UNCLASSIFIED_LABEL), true);
  assert.equal(
    billingRow.counts[category.columnLabels.indexOf("billing")],
    1
  );
  assert.equal(
    billingRow.counts[category.columnLabels.indexOf(UNCLASSIFIED_LABEL)],
    1
  );
  assert.equal(bugRow.counts[category.columnLabels.indexOf("bug")], 1);
  assert.equal(bugRow.counts[category.columnLabels.indexOf("billing")], 1);
  assert.equal(category.total, 4);

  const urgency = buildConfusionMatrix(tickets, "urgency");
  assert.equal(urgency.columnLabels.includes(UNCLASSIFIED_LABEL), true);
});

test("incorrect list: only fully correct predictions are excluded", () => {
  const correct = evaluatedTicket();
  const oneFieldOff = evaluatedTicket({
    dataset_key: "eval-002",
    predicted_team: "tech",
  });
  const failed = evaluatedTicket({
    dataset_key: "eval-003",
    status: "failed",
    predicted_category: null,
    predicted_urgency: null,
    predicted_team: null,
    error_code: "timeout",
  });

  assert.equal(isTicketFullyCorrect(correct), true);
  const incorrect = listIncorrectPredictions([correct, oneFieldOff, failed]);
  assert.deepEqual(
    incorrect.map((ticket) => ticket.dataset_key),
    ["eval-002", "eval-003"]
  );
  assert.deepEqual(mismatchedFields(oneFieldOff), ["team"]);
  assert.deepEqual(mismatchedFields(failed), ["category", "urgency", "team"]);
});

// ---------------------------------------------------------------------------
// Run state transitions and authorization
// ---------------------------------------------------------------------------

test("run state: only running may become terminal, terminal runs are immutable", () => {
  assert.equal(canTransitionEvalRun("running", "completed"), true);
  assert.equal(canTransitionEvalRun("running", "failed"), true);
  assert.equal(canTransitionEvalRun("running", "running"), true);
  assert.equal(canTransitionEvalRun("completed", "running"), false);
  assert.equal(canTransitionEvalRun("completed", "failed"), false);
  assert.equal(canTransitionEvalRun("failed", "completed"), false);

  assert.equal(isTerminalEvalRunStatus("completed"), true);
  assert.equal(isTerminalEvalRunStatus("failed"), true);
  assert.equal(isTerminalEvalRunStatus("running"), false);
});

test("run state: progress clamps to bounds and reports completion", () => {
  assert.deepEqual(evaluationProgress(5, 100), {
    processed: 5,
    total: 100,
    remaining: 95,
    percent: 5,
    done: false,
  });
  const done = evaluationProgress(100, 100);
  assert.equal(done.done, true);
  assert.equal(done.percent, 100);
  assert.equal(evaluationProgress(150, 100).processed, 100);
  assert.equal(evaluationProgress(0, 0).percent, 0);
  assert.equal(evaluationProgress(0, 0).done, false);
});

test("run state: evaluation roles and workspace scoping are enforced", () => {
  assert.equal(canRunEvaluations("agent"), true);
  assert.equal(canRunEvaluations("lead"), true);
  assert.equal(canRunEvaluations("viewer"), false);

  const workspace = "11111111-1111-1111-1111-111111111111";
  assert.equal(canAccessEvalWorkspace(workspace, workspace), true);
  assert.equal(
    canAccessEvalWorkspace(
      workspace,
      "22222222-2222-2222-2222-222222222222"
    ),
    false
  );
  assert.equal(canAccessEvalWorkspace(null, workspace), false);
});

test("run state: status labels are human readable", () => {
  const statuses: EvalRunStatus[] = ["running", "completed", "failed"];
  assert.deepEqual(statuses.map(formatRunStatus), [
    "Running",
    "Completed",
    "Failed",
  ]);
});

test("eval validation: start payloads are strict and version-bound", () => {
  assert.equal(startEvalRunSchema.safeParse({ prompt_version: "v1" }).success, true);
  assert.equal(startEvalRunSchema.safeParse({ prompt_version: "v2" }).success, true);
  assert.equal(startEvalRunSchema.safeParse({ prompt_version: "v3" }).success, true);
  assert.equal(startEvalRunSchema.safeParse({ prompt_version: "v4" }).success, false);
  assert.equal(
    startEvalRunSchema.safeParse({ prompt_version: "v1", extra: 1 }).success,
    false
  );

  assert.equal(evalRunStepSchema.safeParse({}).success, true);
  assert.equal(evalRunStepSchema.safeParse({ batch_size: 5 }).success, true);
  assert.equal(evalRunStepSchema.safeParse({ batch_size: 6 }).success, false);
  assert.equal(evalRunStepSchema.safeParse({ batch_size: 0 }).success, false);
  assert.equal(resolveEvalBatchSize(undefined), 5);
  assert.equal(resolveEvalBatchSize({ batch_size: 2 }), 2);
});

test("prompt registry: v1 is the runtime default and versions are explicit", () => {
  assert.deepEqual([...TRIAGE_PROMPT_VERSIONS], ["v1", "v2", "v3"]);
  assert.equal(DEFAULT_TRIAGE_PROMPT_VERSION, "v1");
  assert.equal(isTriagePromptVersion("v2"), true);
  assert.equal(isTriagePromptVersion("v9"), false);
});

// ---------------------------------------------------------------------------
// Prompt comparison
// ---------------------------------------------------------------------------

function completedMetrics(accuracy: number, total = 100): EvalMetrics {
  const correct = Math.round(accuracy * total);
  return {
    total,
    successCount: total,
    failedCount: 0,
    rateLimitedCount: 0,
    averageLatencyMs: 900,
    category: { correct, incorrect: total - correct, total, accuracy },
    urgency: { correct, incorrect: total - correct, total, accuracy },
    team: { correct, incorrect: total - correct, total, accuracy },
    overall: { correct, incorrect: total - correct, total, accuracy },
    confusion: {
      category: {
        rowLabels: [],
        columnLabels: [],
        rows: [],
        columnTotals: [],
        total,
      },
      urgency: {
        rowLabels: [],
        columnLabels: [],
        rows: [],
        columnTotals: [],
        total,
      },
    },
  };
}

function runRecord(
  overrides: Partial<EvalRunRecord> = {}
): EvalRunRecord {
  return {
    id: "run-1",
    workspace_id: "11111111-1111-1111-1111-111111111111",
    prompt_version: "v1",
    provider: "gemini",
    model: "gemini-test",
    status: "completed",
    dataset_version: EVAL_DATASET_VERSION,
    dataset_size: 100,
    processed_count: 100,
    started_at: "2026-12-12T10:00:00.000Z",
    completed_at: "2026-12-12T10:05:00.000Z",
    created_by: null,
    created_at: "2026-12-12T10:00:00.000Z",
    ...overrides,
  };
}

function summary(
  run: EvalRunRecord,
  metrics: EvalMetrics | null
): EvalRunSummary {
  return { run, metrics, evaluatedCount: metrics?.total ?? 0 };
}

test("comparison: not comparable until both versions have completed runs", () => {
  const v1Only = buildPromptComparison([
    summary(runRecord(), completedMetrics(0.7)),
  ]);
  assert.equal(v1Only.comparable, false);
  assert.ok(v1Only.v1);
  assert.equal(v1Only.v1?.metrics.overall.accuracy, 0.7);
  assert.equal(v1Only.v2, null);

  const both = buildPromptComparison([
    summary(runRecord(), completedMetrics(0.7)),
    summary(
      runRecord({
        id: "run-2",
        prompt_version: "v2",
        completed_at: "2026-12-12T11:00:00.000Z",
      }),
      completedMetrics(0.8)
    ),
  ]);
  assert.equal(both.comparable, true);
  assert.equal(both.v2?.metrics.overall.accuracy, 0.8);
});

test("comparison: failed and running runs are excluded, latest completed wins", () => {
  const comparison = buildPromptComparison([
    summary(runRecord(), completedMetrics(0.6)),
    summary(
      runRecord({
        id: "run-newer",
        completed_at: "2026-12-12T12:00:00.000Z",
      }),
      completedMetrics(0.75)
    ),
    summary(
      runRecord({ id: "run-failed", status: "failed" }),
      completedMetrics(0.99)
    ),
    summary(runRecord({ id: "run-running", status: "running", completed_at: null }), null),
    summary(
      runRecord({
        id: "run-v2",
        prompt_version: "v2",
        completed_at: "2026-12-12T13:00:00.000Z",
      }),
      completedMetrics(0.8)
    ),
  ]);

  assert.equal(comparison.comparable, true);
  assert.equal(comparison.v1?.latestRun.id, "run-newer");
  assert.equal(comparison.v1?.metrics.overall.accuracy, 0.75);
  assert.equal(comparison.v1?.completedRunCount, 2);
  assert.equal(comparison.v2?.latestRun.id, "run-v2");
});

test("comparison: delta is percentage points and null-safe", () => {
  assert.equal(accuracyDelta(0.7, 0.8), 10);
  assert.equal(accuracyDelta(0.8, 0.7), -10);
  assert.equal(accuracyDelta(null, 0.8), null);
  assert.equal(accuracyDelta(0.7, null), null);
});

// ---------------------------------------------------------------------------
// Dashboard aggregation
// ---------------------------------------------------------------------------

function ticketRow(
  overrides: Partial<DashboardTicketRow> = {}
): DashboardTicketRow {
  return {
    received_at: "2026-12-12T09:00:00.000Z",
    triaged_at: "2026-12-12T09:00:30.000Z",
    effective_category: "billing",
    effective_urgency: "high",
    team: "billing",
    status: "triaged",
    needs_human_check: false,
    ...overrides,
  };
}

test("dashboard range: parsing defaults and bounds", () => {
  assert.equal(parseDashboardRange("7d"), "7d");
  assert.equal(parseDashboardRange("all"), "all");
  assert.equal(parseDashboardRange("bogus"), "30d");
  assert.equal(parseDashboardRange(undefined), "30d");

  assert.equal(dashboardRangeStartIso("all", NOW), null);
  assert.equal(
    dashboardRangeStartIso("7d", NOW),
    "2026-12-06T00:00:00.000Z"
  );
  assert.equal(
    dashboardRangeStartIso("30d", NOW),
    "2026-11-13T00:00:00.000Z"
  );
});

test("dashboard aggregation: totals, breakdowns and average triage time", () => {
  const rows: DashboardTicketRow[] = [
    ticketRow(),
    ticketRow({
      received_at: "2026-12-11T09:00:00.000Z",
      triaged_at: "2026-12-11T09:01:00.000Z",
      effective_category: "bug",
      effective_urgency: "critical",
      team: "tech",
      status: "in_review",
      needs_human_check: true,
    }),
    ticketRow({
      effective_category: null,
      effective_urgency: null,
      team: null,
      triaged_at: null,
      status: "awaiting_triage",
    }),
  ];

  const metrics = aggregateDashboardTickets(rows, "7d", NOW);
  assert.equal(metrics.total, 3);
  assert.equal(metrics.triagedCount, 2);
  assert.equal(metrics.averageTriageSeconds, 45);

  assert.equal(
    metrics.byCategory.find((entry) => entry.key === "billing")?.count,
    1
  );
  assert.equal(
    metrics.byCategory.find((entry) => entry.key === "unclassified")?.count,
    1
  );
  assert.equal(
    metrics.byUrgency.find((entry) => entry.key === "critical")?.count,
    1
  );
  assert.equal(metrics.byTeam.find((entry) => entry.key === "tech")?.count, 1);
});

test("dashboard aggregation: volume buckets include empty days", () => {
  const rows = [
    ticketRow({ received_at: "2026-12-12T08:00:00.000Z" }),
    ticketRow({ received_at: "2026-12-10T08:00:00.000Z" }),
    ticketRow({ received_at: "2026-12-10T18:00:00.000Z" }),
  ];

  const volume = aggregateDashboardTickets(rows, "7d", NOW).volume;
  assert.equal(volume.granularity, "day");
  assert.equal(volume.buckets.length, 7);
  assert.equal(volume.buckets[volume.buckets.length - 1].key, "2026-12-12");
  assert.equal(volume.buckets[volume.buckets.length - 1].count, 1);
  const dec10 = volume.buckets.find((bucket) => bucket.key === "2026-12-10");
  assert.equal(dec10?.count, 2);

  const all = aggregateDashboardTickets([], "all", NOW).volume;
  assert.equal(all.granularity, "month");
  assert.equal(all.buckets.length, 12);
});

test("dashboard drafts: approved-without-edit requires an unchanged final body", () => {
  const replies: DashboardReplyRow[] = [
    { status: "approved", draft_body: "Same", final_body: "Same" },
    { status: "approved", draft_body: "Draft", final_body: "Edited" },
    { status: "approved", draft_body: "Draft", final_body: null },
    { status: "rejected", draft_body: "Draft", final_body: "Draft" },
    { status: "draft", draft_body: "Draft", final_body: null },
  ];

  const metrics = countDraftApprovals(replies);
  assert.equal(metrics.approved, 3);
  assert.equal(metrics.unchanged, 1);
  assert.equal(metrics.changed, 2);
  assert.ok(
    metrics.unchangedPercent !== null &&
      Math.abs(metrics.unchangedPercent - 33.3) < 0.1
  );

  const empty = countDraftApprovals([]);
  assert.equal(empty.unchangedPercent, null);
});

test("dashboard formatting: triage durations degrade gracefully", () => {
  assert.equal(formatTriageDuration(null), "—");
  assert.equal(formatTriageDuration(45), "45s");
  assert.equal(formatTriageDuration(125), "2m 05s");
  assert.equal(formatTriageDuration(3_725), "1h 02m");
});

// ---------------------------------------------------------------------------
// Prediction records remain separate from expected labels
// ---------------------------------------------------------------------------

test("eval types: prediction rows never carry expected labels", () => {
  const item: EvalRunItemRecord = {
    id: "item-1",
    run_id: "run-1",
    workspace_id: "ws-1",
    dataset_key: "eval-001",
    subject: "Invoice",
    expected_category: "billing",
    expected_urgency: "high",
    expected_team: "billing",
    position: 0,
    created_at: "2026-12-12T10:00:00.000Z",
  };
  const prediction: EvalPredictionRecord = {
    id: "prediction-1",
    run_id: "run-1",
    run_item_id: "item-1",
    workspace_id: "ws-1",
    predicted_category: "billing",
    predicted_urgency: "high",
    predicted_team: "billing",
    confidence: 0.9,
    reason: "invoice",
    status: "success",
    error_code: null,
    latency_ms: 100,
    created_at: "2026-12-12T10:00:01.000Z",
  };

  assert.equal("expected_category" in prediction, false);
  assert.equal(item.expected_category, "billing");
});
