import {
  TRIAGE_CATEGORIES,
  TRIAGE_TEAMS,
  TRIAGE_URGENCIES,
} from "@/lib/validations/triage";

export type EvalField = "category" | "urgency" | "team";
export type EvalPredictionStatus = "success" | "failed";

/** One evaluated dataset ticket: stored expected labels + one model outcome. */
export interface EvalEvaluatedTicket {
  dataset_key: string;
  subject: string;
  expected_category: string;
  expected_urgency: string;
  expected_team: string;
  predicted_category: string | null;
  predicted_urgency: string | null;
  predicted_team: string | null;
  status: EvalPredictionStatus;
  confidence: number | null;
  reason: string | null;
  error_code: string | null;
  latency_ms: number;
}

export interface EvalFieldMetrics {
  correct: number;
  incorrect: number;
  total: number;
  /** null when there is nothing to divide by — never rendered as 0%. */
  accuracy: number | null;
}

export interface ConfusionMatrix {
  rowLabels: readonly string[];
  columnLabels: readonly string[];
  rows: Array<{
    expected: string;
    counts: number[];
    total: number;
  }>;
  columnTotals: number[];
  total: number;
}

export interface EvalMetrics {
  total: number;
  successCount: number;
  /** Failed calls that are model/provider failures, excluding rate limits. */
  failedCount: number;
  /**
   * Provider calls rejected with HTTP 429. They are evidence, not prompt
   * mistakes, so they are excluded from every accuracy denominator.
   */
  rateLimitedCount: number;
  averageLatencyMs: number | null;
  category: EvalFieldMetrics;
  urgency: EvalFieldMetrics;
  team: EvalFieldMetrics;
  overall: EvalFieldMetrics;
  confusion: {
    category: ConfusionMatrix;
    urgency: ConfusionMatrix;
  };
}

export const UNCLASSIFIED_LABEL = "unclassified";

const FIELD_EXPECTED_KEYS: Record<EvalField, keyof EvalEvaluatedTicket> = {
  category: "expected_category",
  urgency: "expected_urgency",
  team: "expected_team",
};

const FIELD_PREDICTED_KEYS: Record<EvalField, keyof EvalEvaluatedTicket> = {
  category: "predicted_category",
  urgency: "predicted_urgency",
  team: "predicted_team",
};

const FIELD_LABELS: Record<EvalField, readonly string[]> = {
  category: TRIAGE_CATEGORIES,
  urgency: TRIAGE_URGENCIES,
  team: TRIAGE_TEAMS,
};

function fieldMetrics(
  tickets: ReadonlyArray<EvalEvaluatedTicket>,
  field: EvalField
): EvalFieldMetrics {
  const expectedKey = FIELD_EXPECTED_KEYS[field];
  const predictedKey = FIELD_PREDICTED_KEYS[field];

  let correct = 0;
  for (const ticket of tickets) {
    if (
      ticket.status === "success" &&
      ticket[predictedKey] !== null &&
      ticket[predictedKey] === ticket[expectedKey]
    ) {
      correct += 1;
    }
  }

  const total = tickets.length;
  return {
    correct,
    incorrect: total - correct,
    total,
    accuracy: total === 0 ? null : correct / total,
  };
}

export function isTicketFullyCorrect(ticket: EvalEvaluatedTicket): boolean {
  return (
    ticket.status === "success" &&
    ticket.predicted_category === ticket.expected_category &&
    ticket.predicted_urgency === ticket.expected_urgency &&
    ticket.predicted_team === ticket.expected_team
  );
}

/**
 * A provider quota rejection: the model never produced output for this item.
 * It is not a wrong answer and must never be scored as one.
 */
export function isRateLimitedTicket(ticket: EvalEvaluatedTicket): boolean {
  return ticket.status === "failed" && ticket.error_code === "rate_limited";
}

/** Every ticket except provider quota rejections. */
export function isScoredTicket(ticket: EvalEvaluatedTicket): boolean {
  return !isRateLimitedTicket(ticket);
}

/**
 * A run is a valid benchmark only when no provider call was rate-limited.
 * Rate-limited runs keep their predictions as evidence but are excluded from
 * prompt comparisons.
 */
export function isBenchmarkValid(metrics: EvalMetrics): boolean {
  return metrics.total > 0 && metrics.rateLimitedCount === 0;
}

/**
 * Aggregates one run's predictions.
 *
 * Failed model/provider calls stay in the denominator as incorrect predictions:
 * a run must not look more accurate because calls failed. Rate-limit rejections
 * are the exception: they are counted separately and excluded from accuracy,
 * because a 429 says nothing about the prompt. The UI surfaces the count and the
 * run is marked failed by the step route.
 */
export function computeEvalMetrics(
  tickets: ReadonlyArray<EvalEvaluatedTicket>
): EvalMetrics {
  const total = tickets.length;
  const scored = tickets.filter(isScoredTicket);
  const rateLimitedCount = total - scored.length;
  let successCount = 0;
  let failedCount = 0;
  let latencyTotal = 0;
  let latencyCount = 0;

  for (const ticket of tickets) {
    if (ticket.status === "success") {
      successCount += 1;
    } else if (!isRateLimitedTicket(ticket)) {
      failedCount += 1;
    }
    if (Number.isFinite(ticket.latency_ms) && ticket.latency_ms >= 0) {
      latencyTotal += ticket.latency_ms;
      latencyCount += 1;
    }
  }

  const overallCorrect = scored.filter(isTicketFullyCorrect).length;

  return {
    total,
    successCount,
    failedCount,
    rateLimitedCount,
    averageLatencyMs:
      latencyCount === 0 ? null : Math.round(latencyTotal / latencyCount),
    category: fieldMetrics(scored, "category"),
    urgency: fieldMetrics(scored, "urgency"),
    team: fieldMetrics(scored, "team"),
    overall: {
      correct: overallCorrect,
      incorrect: scored.length - overallCorrect,
      total: scored.length,
      accuracy: scored.length === 0 ? null : overallCorrect / scored.length,
    },
    confusion: {
      category: buildConfusionMatrix(scored, "category"),
      urgency: buildConfusionMatrix(scored, "urgency"),
    },
  };
}

/**
 * Expected label → predicted label counts. Null predictions (failed calls) land
 * in an explicit `unclassified` column instead of being dropped.
 */
export function buildConfusionMatrix(
  tickets: ReadonlyArray<EvalEvaluatedTicket>,
  field: EvalField
): ConfusionMatrix {
  const expectedKey = FIELD_EXPECTED_KEYS[field];
  const predictedKey = FIELD_PREDICTED_KEYS[field];

  const rowLabels = FIELD_LABELS[field];
  const columnLabels: string[] = [...rowLabels, UNCLASSIFIED_LABEL];

  const rows = rowLabels.map((expected) => ({
    expected,
    counts: columnLabels.map(() => 0),
    total: 0,
  }));
  const rowIndex = new Map(rows.map((row, index) => [row.expected, index]));
  const columnIndex = new Map(columnLabels.map((label, index) => [label, index]));

  for (const ticket of tickets) {
    const expected = ticket[expectedKey];
    const predicted = ticket[predictedKey];
    const row = rowIndex.get(String(expected));
    if (row === undefined) continue;

    const columnLabel =
      predicted !== null && predicted !== undefined
        ? String(predicted)
        : UNCLASSIFIED_LABEL;
    const column = columnIndex.get(columnLabel);
    if (column === undefined) continue;

    rows[row].counts[column] += 1;
    rows[row].total += 1;
  }

  const columnTotals = columnLabels.map((_, index) =>
    rows.reduce((sum, row) => sum + row.counts[index], 0)
  );

  return {
    rowLabels,
    columnLabels,
    rows,
    columnTotals,
    total: tickets.length,
  };
}

export function isIncorrectPrediction(ticket: EvalEvaluatedTicket): boolean {
  return !isTicketFullyCorrect(ticket);
}

export function listIncorrectPredictions(
  tickets: ReadonlyArray<EvalEvaluatedTicket>
): EvalEvaluatedTicket[] {
  return tickets.filter(isScoredTicket).filter(isIncorrectPrediction);
}

/** Which fields mismatched, for the incorrect-review table. */
export function mismatchedFields(ticket: EvalEvaluatedTicket): EvalField[] {
  const fields: EvalField[] = [];
  if (
    ticket.status !== "success" ||
    ticket.predicted_category !== ticket.expected_category
  ) {
    fields.push("category");
  }
  if (
    ticket.status !== "success" ||
    ticket.predicted_urgency !== ticket.expected_urgency
  ) {
    fields.push("urgency");
  }
  if (
    ticket.status !== "success" ||
    ticket.predicted_team !== ticket.expected_team
  ) {
    fields.push("team");
  }
  return fields;
}

export function formatAccuracy(accuracy: number | null): string {
  if (accuracy === null || !Number.isFinite(accuracy)) return "—";
  return `${Math.round(Math.min(1, Math.max(0, accuracy)) * 100)}%`;
}
