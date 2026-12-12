import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_QUEUE_FILTERS,
  QUEUE_PAGE_SIZE,
  buildQueueHref,
  buildQueueQueryPlan,
  buildQueueSearchExpression,
  hasActiveQueueFilters,
  parseQueueFilters,
  queuePageCount,
  queueResultBounds,
  sanitizeSearchTerm,
  type QueueFilters,
} from "../src/lib/queue/filters";
import {
  confidencePercent,
  formatWaitingTime,
  isCorrected,
  triageStateFor,
  urgencyRank,
  urgencyTone,
} from "../src/lib/queue/display";
import {
  canCorrectTickets,
  resolveCorrections,
  type CorrectionTicketSnapshot,
} from "../src/lib/corrections";
import {
  correctionInputSchema,
  isUuid,
} from "../src/lib/validations/correction";
import {
  isTicketStatus,
  stepStateFor,
  ticketStatusIndex,
} from "../src/lib/ticket-status";

const WORKSPACE = "11111111-1111-1111-1111-111111111111";
const TICKET = "22222222-2222-2222-2222-222222222222";
const AGENT = "33333333-3333-3333-3333-333333333333";

const ticket: CorrectionTicketSnapshot = {
  id: TICKET,
  workspaceId: WORKSPACE,
  aiCategory: "billing",
  aiUrgency: "high",
  effectiveCategory: "billing",
  effectiveUrgency: "high",
};

const actor = { userId: AGENT, workspaceId: WORKSPACE, role: "agent" };

// ---------------------------------------------------------------------------
// Queue filters, search, ordering, pagination
// ---------------------------------------------------------------------------

test("parseQueueFilters: empty input yields the documented defaults", () => {
  assert.deepEqual(parseQueueFilters({}), DEFAULT_QUEUE_FILTERS);
});

test("parseQueueFilters: valid values are preserved", () => {
  const filters = parseQueueFilters({
    q: "refund",
    category: "billing",
    team: "tech",
    status: "in_review",
    page: "3",
  });

  assert.equal(filters.q, "refund");
  assert.equal(filters.category, "billing");
  assert.equal(filters.team, "tech");
  assert.equal(filters.status, "in_review");
  assert.equal(filters.page, 3);
});

test("parseQueueFilters: unknown enum values fall back to all", () => {
  const filters = parseQueueFilters({
    category: "billing%2Cadmin",
    team: "not-a-team",
    status: "open",
  });

  assert.equal(filters.category, "all");
  assert.equal(filters.team, "all");
  assert.equal(filters.status, "all");
});

test("parseQueueFilters: JSON/PostgREST operators in q are neutralised", () => {
  const raw = `a,b(c)%_'*:\\"d`;
  const filters = parseQueueFilters({ q: raw });
  assert.equal(filters.q, "a b c d");
  for (const char of [",", "(", ")", "%", "_", "'", "*", ":", "\\", '"']) {
    assert.ok(!filters.q.includes(char), `q still contains ${char}`);
  }
});

test("parseQueueFilters: page must be a positive integer", () => {
  for (const value of ["0", "-2", "abc", "1.5", ""]) {
    assert.equal(parseQueueFilters({ page: value }).page, 1, `page=${value}`);
  }
  assert.equal(parseQueueFilters({ page: ["4", "9"] }).page, 4);
});

test("parseQueueFilters: first value wins for repeated params", () => {
  assert.equal(parseQueueFilters({ status: ["triaged", "closed"] }).status, "triaged");
});

test("sanitizeSearchTerm: trims, collapses whitespace and caps length", () => {
  assert.equal(sanitizeSearchTerm("  hello   world  "), "hello world");
  assert.equal(sanitizeSearchTerm("tab\tnew\nline"), "tab new line");
  assert.equal(sanitizeSearchTerm("x".repeat(120)).length, 80);
  assert.equal(sanitizeSearchTerm("\u0000\u001f"), "");
});

test("buildQueueSearchExpression: null for empty, ilike for three columns", () => {
  assert.equal(buildQueueSearchExpression(""), null);
  assert.equal(buildQueueSearchExpression("   "), null);

  const expression = buildQueueSearchExpression("refund");
  assert.ok(expression);
  assert.equal(
    expression,
    "subject.ilike.%refund%,sender.ilike.%refund%,body.ilike.%refund%"
  );
});

test("buildQueueQueryPlan: always workspace-scoped, filters applied", () => {
  const plan = buildQueueQueryPlan(WORKSPACE, DEFAULT_QUEUE_FILTERS);

  assert.equal(plan.eq.workspace_id, WORKSPACE);
  assert.equal(plan.eq.effective_category, undefined);
  assert.equal(plan.eq.team, undefined);
  assert.equal(plan.eq.status, undefined);
  assert.equal(plan.search, null);
  assert.deepEqual(plan.range, { from: 0, to: QUEUE_PAGE_SIZE - 1 });
  assert.deepEqual(plan.order, [
    { column: "urgency_rank", ascending: true },
    { column: "received_at", ascending: false },
  ]);
});

test("buildQueueQueryPlan: uses effective_category, team, status and paging", () => {
  const filters: QueueFilters = {
    q: "login",
    category: "account",
    team: "success",
    status: "triaged",
    page: 2,
  };
  const plan = buildQueueQueryPlan(WORKSPACE, filters);

  assert.deepEqual(plan.eq, {
    workspace_id: WORKSPACE,
    effective_category: "account",
    team: "success",
    status: "triaged",
  });
  assert.match(plan.search ?? "", /subject\.ilike\.%login%/);
  assert.deepEqual(plan.range, {
    from: QUEUE_PAGE_SIZE,
    to: QUEUE_PAGE_SIZE * 2 - 1,
  });
});

test("buildQueueQueryPlan: clamps an out-of-range page argument", () => {
  const plan = buildQueueQueryPlan(WORKSPACE, DEFAULT_QUEUE_FILTERS, 10, 0);
  assert.deepEqual(plan.range, { from: 0, to: 9 });
});

test("buildQueueHref: defaults, round-trip, and page omission", () => {
  assert.equal(buildQueueHref(DEFAULT_QUEUE_FILTERS), "/queue");

  const filters: QueueFilters = {
    q: "refund",
    category: "billing",
    team: "billing",
    status: "triaged",
    page: 2,
  };
  const href = buildQueueHref(filters);
  assert.equal(
    href,
    "/queue?q=refund&category=billing&team=billing&status=triaged&page=2"
  );

  const parsed = new URL(href, "http://localhost");
  assert.deepEqual(
    parseQueueFilters(Object.fromEntries(parsed.searchParams)),
    filters
  );

  assert.equal(buildQueueHref(filters, { page: 1 }), "/queue?q=refund&category=billing&team=billing&status=triaged");
});

test("hasActiveQueueFilters: search or any non-all filter counts", () => {
  assert.equal(hasActiveQueueFilters(DEFAULT_QUEUE_FILTERS), false);
  assert.equal(
    hasActiveQueueFilters({ ...DEFAULT_QUEUE_FILTERS, q: "x" }),
    true
  );
  assert.equal(
    hasActiveQueueFilters({ ...DEFAULT_QUEUE_FILTERS, category: "bug" }),
    true
  );
  assert.equal(
    hasActiveQueueFilters({ ...DEFAULT_QUEUE_FILTERS, team: "tech" }),
    true
  );
  assert.equal(
    hasActiveQueueFilters({ ...DEFAULT_QUEUE_FILTERS, status: "closed" }),
    true
  );
});

test("queuePageCount and queueResultBounds use real totals only", () => {
  assert.equal(queuePageCount(0), 1);
  assert.equal(queuePageCount(20), 1);
  assert.equal(queuePageCount(21), 2);
  assert.equal(queuePageCount(43), 3);

  assert.deepEqual(queueResultBounds(0, 1), { from: 0, to: 0 });
  assert.deepEqual(queueResultBounds(43, 1), { from: 1, to: 20 });
  assert.deepEqual(queueResultBounds(43, 2), { from: 21, to: 40 });
  assert.deepEqual(queueResultBounds(43, 3), { from: 41, to: 43 });
  assert.deepEqual(queueResultBounds(43, 9), { from: 0, to: 0 });
});

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

test("urgencyTone and urgencyRank follow Critical > High > Medium > Low", () => {
  assert.equal(urgencyTone("critical"), "critical");
  assert.equal(urgencyTone("bogus"), "neutral");
  assert.equal(urgencyTone(null), "neutral");

  assert.ok(urgencyRank("critical") < urgencyRank("high"));
  assert.ok(urgencyRank("high") < urgencyRank("medium"));
  assert.ok(urgencyRank("medium") < urgencyRank("low"));
  assert.equal(urgencyRank(null), 5);
});

test("triageStateFor never hides failure or the review flag", () => {
  assert.deepEqual(
    triageStateFor({ triage_status: "failed", needs_human_check: false }),
    { label: "Triage failed", tone: "danger", needsReview: true }
  );
  assert.deepEqual(
    triageStateFor({ triage_status: "triaged", needs_human_check: true }),
    { label: "Needs review", tone: "review", needsReview: true }
  );
  assert.deepEqual(
    triageStateFor({ triage_status: "needs_human_review", needs_human_check: false }),
    { label: "Needs review", tone: "review", needsReview: true }
  );
  assert.deepEqual(
    triageStateFor({ triage_status: "triaged", needs_human_check: false }),
    { label: "Triaged", tone: "ok", needsReview: false }
  );
  assert.deepEqual(
    triageStateFor({ triage_status: "pending", needs_human_check: false }),
    { label: "Awaiting triage", tone: "pending", needsReview: false }
  );
});

test("confidencePercent reports only a real bounded number", () => {
  assert.equal(confidencePercent(0.923), 92);
  assert.equal(confidencePercent(0), 0);
  assert.equal(confidencePercent(1), 100);
  assert.equal(confidencePercent(1.4), 100);
  assert.equal(confidencePercent(-0.2), 0);
  assert.equal(confidencePercent(null), null);
  assert.equal(confidencePercent(Number.NaN), null);
  assert.equal(confidencePercent(undefined), null);
});

test("formatWaitingTime is derived from received_at", () => {
  const now = Date.parse("2026-12-11T12:00:00.000Z");
  assert.equal(formatWaitingTime("2026-12-11T11:59:30.000Z", now), "Just now");
  assert.equal(formatWaitingTime("2026-12-11T11:55:00.000Z", now), "5m ago");
  assert.equal(formatWaitingTime("2026-12-11T10:00:00.000Z", now), "2h ago");
  assert.equal(formatWaitingTime("2026-12-08T12:00:00.000Z", now), "3d ago");
  assert.equal(formatWaitingTime("not-a-date", now), "—");
});

test("isCorrected: only true when both values exist and differ", () => {
  assert.equal(isCorrected("high", "critical"), true);
  assert.equal(isCorrected("high", "high"), false);
  assert.equal(isCorrected(null, "high"), false);
  assert.equal(isCorrected("high", null), false);
});

// ---------------------------------------------------------------------------
// Correction rules
// ---------------------------------------------------------------------------

test("canCorrectTickets: agent and lead only", () => {
  assert.equal(canCorrectTickets("agent"), true);
  assert.equal(canCorrectTickets("lead"), true);
  assert.equal(canCorrectTickets("viewer"), false);
  assert.equal(canCorrectTickets(""), false);
});

test("correctionInputSchema: strict, at least one field", () => {
  assert.equal(correctionInputSchema.safeParse({ category: "bug" }).success, true);
  assert.equal(correctionInputSchema.safeParse({ urgency: "critical" }).success, true);
  assert.equal(correctionInputSchema.safeParse({}).success, false);
  assert.equal(
    correctionInputSchema.safeParse({ category: "bug", agentId: AGENT }).success,
    false
  );
  assert.equal(
    correctionInputSchema.safeParse({ category: "not-a-category" }).success,
    false
  );
  assert.equal(
    correctionInputSchema.safeParse({ category: "bug", urgency: "critical" }).success,
    true
  );
});

test("isUuid: rejects malformed route ids", () => {
  assert.equal(isUuid(TICKET), true);
  assert.equal(isUuid(TICKET.toUpperCase()), true);
  assert.equal(isUuid("abc"), false);
  assert.equal(isUuid(""), false);
  assert.equal(isUuid(undefined), false);
  assert.equal(isUuid("22222222-2222-2222-2222-22222222222z"), false);
});

test("resolveCorrections: rejects a role that cannot correct", () => {
  const result = resolveCorrections({
    ticket,
    actor: { ...actor, role: "viewer" },
    payload: { category: "bug" },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 403);
    assert.equal(result.code, "forbidden");
  }
});

test("resolveCorrections: rejects a ticket from another workspace", () => {
  const result = resolveCorrections({
    ticket: { ...ticket, workspaceId: "44444444-4444-4444-4444-444444444444" },
    actor,
    payload: { category: "bug" },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 403);
    assert.equal(result.code, "forbidden");
  }
});

test("resolveCorrections: rejects invalid payloads before any write", () => {
  for (const payload of [
    {},
    { category: "billing", extra: true },
    { urgency: "urgent" },
    { category: 5 },
  ]) {
    const result = resolveCorrections({ ticket, actor, payload });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
      assert.equal(result.code, "invalid_input");
    }
  }
});

test("resolveCorrections: unchanged values produce no rows", () => {
  const result = resolveCorrections({
    ticket,
    actor,
    payload: { category: "billing", urgency: "high" },
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.rows, []);
  }
});

test("resolveCorrections: no AI prediction means no correction", () => {
  const result = resolveCorrections({
    ticket: { ...ticket, aiCategory: null, effectiveCategory: "billing" },
    actor,
    payload: { category: "bug" },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 409);
    assert.equal(result.code, "missing_ai_prediction");
  }
});

test("resolveCorrections: original_value is always the AI value, not the previous correction", () => {
  const result = resolveCorrections({
    ticket: {
      ...ticket,
      aiCategory: "billing",
      effectiveCategory: "bug", // already corrected once
    },
    actor,
    payload: { category: "general" },
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.rows.length, 1);
    assert.deepEqual(result.rows[0], {
      workspace_id: WORKSPACE,
      ticket_id: TICKET,
      agent_id: AGENT,
      field: "category",
      original_value: "billing",
      corrected_value: "general",
    });
  }
});

test("resolveCorrections: both fields produce one row each", () => {
  const result = resolveCorrections({
    ticket,
    actor,
    payload: { category: "bug", urgency: "critical" },
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.rows.length, 2);
    assert.deepEqual(
      result.rows.map((row) => [row.field, row.original_value, row.corrected_value]),
      [
        ["category", "billing", "bug"],
        ["urgency", "high", "critical"],
      ]
    );
    for (const row of result.rows) {
      assert.equal(row.workspace_id, WORKSPACE);
      assert.equal(row.ticket_id, TICKET);
      assert.equal(row.agent_id, AGENT);
    }
  }
});

// ---------------------------------------------------------------------------
// Ticket lifecycle
// ---------------------------------------------------------------------------

test("ticket status helpers map the stored lifecycle", () => {
  assert.equal(isTicketStatus("awaiting_triage"), true);
  assert.equal(isTicketStatus("triaged"), true);
  assert.equal(isTicketStatus("open"), false);

  assert.equal(ticketStatusIndex("awaiting_triage"), 0);
  assert.equal(ticketStatusIndex("triaged"), 1);
  assert.equal(ticketStatusIndex("closed"), 4);
  assert.equal(ticketStatusIndex("unknown"), 0);

  assert.equal(stepStateFor("triaged", 0), "complete");
  assert.equal(stepStateFor("triaged", 1), "current");
  assert.equal(stepStateFor("triaged", 2), "upcoming");
  assert.equal(stepStateFor("unknown", 0), "current");
  assert.equal(stepStateFor("closed", 0), "complete");
});
