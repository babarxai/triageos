import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  DEFAULT_TRIAGE_PROMPT_VERSION,
  TRIAGE_PROMPT_VERSION_DESCRIPTIONS,
  TRIAGE_PROMPT_VERSION_LABELS,
  TRIAGE_PROMPT_VERSIONS,
  isTriagePromptVersion,
  promptVersionRank,
  type TriagePromptVersion,
} from "../src/lib/prompt-versions";
import {
  getTriagePromptDefinition,
} from "../src/lib/ai/prompts/triage-prompts";
import {
  TRIAGE_PROMPT_VERSION as V1_VERSION,
  TRIAGE_SYSTEM_PROMPT as V1_SYSTEM_PROMPT,
} from "../src/lib/ai/prompts/triage-v1";
import {
  TRIAGE_PROMPT_VERSION as V2_VERSION,
  TRIAGE_SYSTEM_PROMPT as V2_SYSTEM_PROMPT,
} from "../src/lib/ai/prompts/triage-v2";
import {
  TRIAGE_PROMPT_VERSION as V3_VERSION,
  TRIAGE_SYSTEM_PROMPT as V3_SYSTEM_PROMPT,
} from "../src/lib/ai/prompts/triage-v3";
import {
  buildOptimizationResults,
  formatPercentagePointDelta,
} from "../src/lib/eval/optimization";
import {
  computeEvalMetrics,
  type EvalEvaluatedTicket,
} from "../src/lib/eval/metrics";
import type { EvalRunRecord, EvalRunSummary } from "../src/lib/eval/types";
import {
  canAccessEvalWorkspace,
  canRunEvaluations,
} from "../src/lib/eval/run-state";
import { startEvalRunSchema } from "../src/lib/validations/eval";
import { EVAL_DATASET_VERSION } from "../src/lib/eval/dataset";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const URGENCY = "medium";
const CATEGORY_TOTALS: Record<string, number> = {
  billing: 20,
  bug: 20,
  account: 20,
  feature_request: 20,
  general: 20,
};
const TEAM_BY_CATEGORY: Record<string, string> = {
  billing: "billing",
  bug: "tech",
  account: "success",
  feature_request: "success",
  general: "success",
};

function runRecord(overrides: Partial<EvalRunRecord> = {}): EvalRunRecord {
  return {
    id: "run-v1",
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

/**
 * Builds category-labelled tickets. `correct` counts how many tickets per
 * category were classified correctly; the rest predict the wrong category
 * (never the expected one). Urgency and team are always correct so category
 * deltas stay easy to reason about.
 */
function categoryTickets(
  correct: Record<string, number>,
  totals: Record<string, number> = CATEGORY_TOTALS
): EvalEvaluatedTicket[] {
  const tickets: EvalEvaluatedTicket[] = [];
  let index = 0;

  for (const category of Object.keys(totals)) {
    for (let i = 0; i < totals[category]; i += 1) {
      index += 1;
      const isCorrect = i < (correct[category] ?? 0);
      const predicted = isCorrect
        ? category
        : category === "general"
          ? "billing"
          : "general";

      tickets.push({
        dataset_key: `ticket-${index}`,
        subject: `Subject ${index}`,
        expected_category: category,
        expected_urgency: URGENCY,
        expected_team: TEAM_BY_CATEGORY[category],
        predicted_category: predicted,
        predicted_urgency: URGENCY,
        predicted_team: TEAM_BY_CATEGORY[category],
        status: "success",
        confidence: 0.9,
        reason: "fixture",
        error_code: null,
        latency_ms: 100,
      });
    }
  }

  return tickets;
}

function failFirst(
  tickets: EvalEvaluatedTicket[],
  count: number
): EvalEvaluatedTicket[] {
  return tickets.map((ticket, index) =>
    index < count
      ? {
          ...ticket,
          predicted_category: null,
          predicted_urgency: null,
          predicted_team: null,
          status: "failed" as const,
          confidence: null,
          reason: null,
          error_code: "provider_timeout",
          latency_ms: 0,
        }
      : ticket
  );
}

/** Fails only already-incorrect tickets so accuracy is unchanged by the failure. */
function failIncorrect(
  tickets: EvalEvaluatedTicket[],
  count: number
): EvalEvaluatedTicket[] {
  let remaining = count;
  return tickets.map((ticket) => {
    if (
      remaining > 0 &&
      ticket.status === "success" &&
      ticket.predicted_category !== ticket.expected_category
    ) {
      remaining -= 1;
      return {
        ...ticket,
        predicted_category: null,
        predicted_urgency: null,
        predicted_team: null,
        status: "failed" as const,
        confidence: null,
        reason: null,
        error_code: "provider_timeout",
        latency_ms: 0,
      };
    }
    return ticket;
  });
}

function summaryFor(
  version: TriagePromptVersion,
  tickets: EvalEvaluatedTicket[],
  overrides: Partial<EvalRunRecord> = {}
): EvalRunSummary {
  return {
    run: runRecord({
      id: `run-${version}`,
      prompt_version: version,
      started_at: `2026-12-12T1${promptVersionRank(version)}:00:00.000Z`,
      completed_at: `2026-12-12T1${promptVersionRank(version)}:05:00.000Z`,
      dataset_size: tickets.length,
      processed_count: tickets.length,
      ...overrides,
    }),
    metrics: computeEvalMetrics(tickets),
    evaluatedCount: tickets.length,
  };
}

const V1_CORRECT = {
  billing: 16,
  bug: 12,
  account: 14,
  feature_request: 8,
  general: 18,
};
const V3_CORRECT = {
  billing: 18,
  bug: 14,
  account: 12,
  feature_request: 8,
  general: 18,
};

// ---------------------------------------------------------------------------
// Prompt version registry
// ---------------------------------------------------------------------------

test("registry: v3 is registered, ordered last, and v1 stays the runtime default", () => {
  assert.deepEqual([...TRIAGE_PROMPT_VERSIONS], ["v1", "v2", "v3"]);
  assert.equal(DEFAULT_TRIAGE_PROMPT_VERSION, "v1");
  assert.equal(isTriagePromptVersion("v3"), true);
  assert.equal(isTriagePromptVersion("v4"), false);
  assert.equal(isTriagePromptVersion(3), false);
  assert.ok(promptVersionRank("v1") < promptVersionRank("v2"));
  assert.ok(promptVersionRank("v2") < promptVersionRank("v3"));
  assert.equal(promptVersionRank("v3"), TRIAGE_PROMPT_VERSIONS.length - 1);
});

test("registry: every version has a distinct label and description", () => {
  const labels = TRIAGE_PROMPT_VERSIONS.map(
    (version) => TRIAGE_PROMPT_VERSION_LABELS[version]
  );
  const descriptions = TRIAGE_PROMPT_VERSIONS.map(
    (version) => TRIAGE_PROMPT_VERSION_DESCRIPTIONS[version]
  );

  assert.equal(new Set(labels).size, TRIAGE_PROMPT_VERSIONS.length);
  for (const description of descriptions) {
    assert.ok(description.length > 0);
  }
});

test("registry: every registered version resolves to its own prompt definition", () => {
  for (const version of TRIAGE_PROMPT_VERSIONS) {
    const definition = getTriagePromptDefinition(version);
    assert.equal(definition.version, version);
    assert.ok(definition.systemPrompt.length > 200);
    assert.equal(definition.getSystemPrompt(1), definition.systemPrompt);

    const correction = definition.getSystemPrompt(2);
    assert.notEqual(correction, definition.systemPrompt);
    assert.match(correction, /CORRECTION/);

    const message = definition.buildUserMessage({
      subject: "Export fails",
      body: "The CSV export returns a 500 error.",
    });
    assert.match(message, /Export fails/);
    assert.match(message, /TICKET_START/);
    assert.match(message, /TICKET_END/);
  }
});

// ---------------------------------------------------------------------------
// Prompt immutability
// ---------------------------------------------------------------------------

const PINNED_PROMPT_HASHES: Record<TriagePromptVersion, string> = {
  // These hashes are the immutability guard for recorded prompt versions.
  // Never update them in place: add a new version file instead.
  v1: "03c532dc56e1bbcfa14dfb70c36670594c17f52dbc00bf44006d3a37898aec8c",
  v2: "4657006d8ddc96c4f21cd4ff3f97d4601958c5f2889a6af2defc0e698b104560",
  v3: "9ffc697dc0c46934a88ae830abf9664abd4c6967cc6284c9106f1b3edda3473f",
};

test("immutability: recorded prompt text keeps its pinned SHA-256 hash", () => {
  const prompts: Record<TriagePromptVersion, string> = {
    v1: V1_SYSTEM_PROMPT,
    v2: V2_SYSTEM_PROMPT,
    v3: V3_SYSTEM_PROMPT,
  };

  for (const version of TRIAGE_PROMPT_VERSIONS) {
    const hash = createHash("sha256").update(prompts[version]).digest("hex");
    assert.equal(
      hash,
      PINNED_PROMPT_HASHES[version],
      `${version} prompt text changed; add a new immutable version instead`
    );
  }

  assert.equal(V1_VERSION, "v1");
  assert.equal(V2_VERSION, "v2");
  assert.equal(V3_VERSION, "v3");
  assert.equal(new Set(Object.values(prompts)).size, 3);
});

// ---------------------------------------------------------------------------
// Benchmark comparison
// ---------------------------------------------------------------------------

test("benchmark: baseline is v1 and the newest completed version is the candidate", () => {
  const results = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v2", categoryTickets(V1_CORRECT)),
    summaryFor("v3", categoryTickets(V3_CORRECT)),
  ]);

  assert.equal(results.baselineVersion, "v1");
  assert.equal(results.candidateVersion, "v3");
  assert.equal(results.comparable, true);
  assert.equal(results.datasetConsistent, true);
  assert.equal(results.pendingReason, null);
  assert.equal(results.baseline?.version, "v1");
  assert.equal(results.candidate?.version, "v3");
  assert.equal(results.baseline?.completedRunCount, 1);
});

test("benchmark: a missing candidate run is reported, never estimated", () => {
  const results = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v2", categoryTickets({ ...V1_CORRECT, general: 10 })),
  ]);

  assert.equal(results.baselineVersion, "v1");
  assert.equal(results.candidateVersion, "v3");
  assert.equal(results.baseline?.metrics.overall.accuracy, 0.68);
  assert.equal(results.candidate, null);
  assert.equal(results.comparable, false);
  assert.match(results.pendingReason ?? "", /No completed V3 run/);
  assert.equal(results.bestPerforming?.version, "v1");
  for (const field of results.fields) {
    assert.equal(field.deltaPp, null);
  }
});

test("benchmark: no completed baseline means no baseline numbers", () => {
  const results = buildOptimizationResults([
    summaryFor("v3", categoryTickets(V3_CORRECT)),
  ]);

  assert.equal(results.baseline, null);
  assert.equal(results.candidate?.version, "v3");
  assert.equal(results.candidateVersion, "v3");
  assert.equal(results.comparable, false);
  assert.equal(results.bestPerforming?.version, "v3");
  assert.match(results.pendingReason ?? "", /No completed V1 baseline run/);
});

test("benchmark: only completed runs with predictions are compared", () => {
  const failed: EvalRunSummary = summaryFor("v3", categoryTickets(V3_CORRECT), {
    status: "failed",
  });
  const running: EvalRunSummary = {
    run: runRecord({
      id: "run-v3-running",
      prompt_version: "v3",
      status: "running",
      completed_at: null,
      processed_count: 10,
    }),
    metrics: null,
    evaluatedCount: 0,
  };

  const results = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    failed,
    running,
  ]);

  assert.equal(results.candidate, null);
  assert.equal(results.candidateVersion, "v3");
});

test("benchmark: differing dataset version or size withholds deltas and the best call", () => {
  const differentVersion = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v3", categoryTickets(V3_CORRECT), {
      dataset_version: "2026-12-01",
    }),
  ]);

  assert.equal(differentVersion.datasetConsistent, false);
  assert.equal(differentVersion.comparable, false);
  assert.equal(differentVersion.bestPerforming, null);
  assert.match(differentVersion.datasetNote ?? "", /Baseline used/);
  for (const field of differentVersion.fields) {
    assert.equal(field.deltaPp, null);
  }
  for (const category of differentVersion.categories) {
    assert.equal(category.change, "not_compared");
    assert.equal(category.deltaPp, null);
  }

  const halfDataset = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v3", categoryTickets(V3_CORRECT, { billing: 10, bug: 10 }), {
      dataset_size: 20,
      processed_count: 20,
    }),
  ]);

  assert.equal(halfDataset.datasetConsistent, false);
  assert.equal(halfDataset.comparable, false);
});

test("benchmark: overall and per-category accuracy deltas are real measurements", () => {
  const results = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v3", categoryTickets(V3_CORRECT)),
  ]);

  const overall = results.fields.find((field) => field.field === "overall");
  assert.ok(overall);
  assert.equal(overall?.baseline, 0.68);
  assert.equal(overall?.candidate, 0.7);
  assert.equal(overall?.deltaPp, 2);

  const category = results.categories.find((row) => row.category === "billing");
  assert.ok(category);
  assert.equal(category?.baseline, 0.8);
  assert.equal(category?.candidate, 0.9);
  assert.equal(category?.deltaPp, 10);
  assert.equal(category?.change, "improved");
  assert.equal(category?.baselineTotal, 20);
  assert.equal(category?.candidateTotal, 20);
});

test("benchmark: improved, degraded and unchanged categories are separated", () => {
  const results = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v3", categoryTickets(V3_CORRECT)),
  ]);

  assert.deepEqual(
    results.improvedCategories.map((row) => row.category).sort(),
    ["billing", "bug"]
  );
  assert.deepEqual(
    results.degradedCategories.map((row) => row.category),
    ["account"]
  );
  assert.deepEqual(
    results.unchangedCategories.map((row) => row.category).sort(),
    ["feature_request", "general"]
  );
  for (const row of results.degradedCategories) {
    assert.ok((row.deltaPp ?? 0) < 0);
  }
});

test("benchmark: failed calls stay in the denominator and are reported", () => {
  const baselineTickets = categoryTickets({
    billing: 20,
    bug: 20,
    account: 20,
    feature_request: 20,
    general: 10,
  });
  const candidateTickets = failFirst(
    categoryTickets({
      billing: 20,
      bug: 20,
      account: 20,
      feature_request: 20,
      general: 15,
    }),
    10
  );

  const results = buildOptimizationResults([
    summaryFor("v1", baselineTickets),
    summaryFor("v3", candidateTickets),
  ]);

  assert.equal(results.baseline?.metrics.failedCount, 0);
  assert.equal(results.candidate?.metrics.failedCount, 10);
  assert.equal(results.failedDelta, 10);
  assert.equal(results.candidate?.metrics.successCount, 90);
  assert.equal(results.candidate?.metrics.total, 100);
  // 85 correct classification outcomes over all 100 evaluated tickets.
  assert.equal(results.candidate?.metrics.overall.accuracy, 0.85);
  assert.equal(
    results.fields.find((field) => field.field === "overall")?.deltaPp,
    -5
  );

  const billing = results.categories.find((row) => row.category === "billing");
  assert.equal(billing?.candidate, 0.5);
});

test("benchmark: best prompt uses accuracy, then fewer failed calls", () => {
  const tie = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v2", failIncorrect(categoryTickets(V3_CORRECT), 10)),
    summaryFor("v3", categoryTickets(V3_CORRECT)),
  ]);

  assert.equal(tie.bestPerforming?.version, "v3");
  assert.equal(tie.bestPerforming?.accuracy, 0.7);
  assert.equal(tie.candidateVersion, "v3");

  const clearWinner = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v3", categoryTickets({
      billing: 20,
      bug: 20,
      account: 20,
      feature_request: 20,
      general: 20,
    })),
  ]);

  assert.equal(clearWinner.bestPerforming?.version, "v3");
  assert.equal(clearWinner.bestPerforming?.accuracy, 1);
});

test("benchmark: remaining weaknesses name the most frequent confusions", () => {
  const results = buildOptimizationResults([
    summaryFor("v1", categoryTickets(V1_CORRECT)),
    summaryFor("v3", categoryTickets(V3_CORRECT)),
  ]);

  assert.ok(results.weaknesses.length > 0);
  assert.ok(results.weaknesses.length <= 4);
  const counts = results.weaknesses.map((pair) => pair.count);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a));
  for (const pair of results.weaknesses) {
    assert.notEqual(pair.expected, pair.predicted);
    assert.ok(pair.count > 0);
  }
});

test("formatting: percentage point deltas are signed and null-safe", () => {
  assert.equal(formatPercentagePointDelta(10), "+10.0 pp");
  assert.equal(formatPercentagePointDelta(-10), "-10.0 pp");
  assert.equal(formatPercentagePointDelta(0), "0.0 pp");
  assert.equal(formatPercentagePointDelta(1.25), "+1.3 pp");
  assert.equal(formatPercentagePointDelta(null), "—");
});

// ---------------------------------------------------------------------------
// API authorization and input validation
// ---------------------------------------------------------------------------

test("authorization: only agent and lead roles may run evaluations", () => {
  assert.equal(canRunEvaluations("agent"), true);
  assert.equal(canRunEvaluations("lead"), true);
  assert.equal(canRunEvaluations("viewer"), false);
  assert.equal(canRunEvaluations(""), false);
});

test("authorization: evaluation records stay inside the actor workspace", () => {
  const workspace = "11111111-1111-1111-1111-111111111111";
  assert.equal(canAccessEvalWorkspace(workspace, workspace), true);
  assert.equal(
    canAccessEvalWorkspace(workspace, "22222222-2222-2222-2222-222222222222"),
    false
  );
  assert.equal(canAccessEvalWorkspace(null, workspace), false);
  assert.equal(canAccessEvalWorkspace(workspace, null), false);
});

test("validation: evaluation start accepts registered versions only", () => {
  for (const version of TRIAGE_PROMPT_VERSIONS) {
    assert.equal(startEvalRunSchema.safeParse({ prompt_version: version }).success, true);
  }
  assert.equal(startEvalRunSchema.safeParse({ prompt_version: "v4" }).success, false);
  assert.equal(startEvalRunSchema.safeParse({ prompt_version: 3 }).success, false);
  assert.equal(
    startEvalRunSchema.safeParse({ prompt_version: "v3", extra: true }).success,
    false
  );
});
