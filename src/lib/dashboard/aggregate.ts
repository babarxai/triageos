import {
  TRIAGE_CATEGORY_LABELS,
  TRIAGE_TEAM_LABELS,
  TRIAGE_URGENCY_LABELS,
  TRIAGE_CATEGORIES,
  TRIAGE_TEAMS,
  TRIAGE_URGENCIES,
} from "@/lib/validations/triage";

export const DASHBOARD_RANGES = ["7d", "30d", "90d", "all"] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const DEFAULT_DASHBOARD_RANGE: DashboardRange = "30d";

export const DASHBOARD_RANGE_LABELS: Record<DashboardRange, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  all: "All time",
};

export interface DashboardTicketRow {
  received_at: string;
  triaged_at: string | null;
  effective_category: string | null;
  effective_urgency: string | null;
  team: string | null;
  status: string;
  needs_human_check: boolean;
}

export interface DashboardReplyRow {
  status: string;
  draft_body: string;
  final_body: string | null;
}

export interface BreakdownEntry {
  key: string;
  label: string;
  count: number;
  percent: number;
}

export interface VolumeBucket {
  key: string;
  label: string;
  count: number;
}

export interface DashboardTicketMetrics {
  total: number;
  triagedCount: number;
  averageTriageSeconds: number | null;
  byCategory: BreakdownEntry[];
  byUrgency: BreakdownEntry[];
  byTeam: BreakdownEntry[];
  volume: {
    granularity: "day" | "month";
    buckets: VolumeBucket[];
  };
}

export interface DraftApprovalMetrics {
  approved: number;
  unchanged: number;
  changed: number;
  unchangedPercent: number | null;
}

export function parseDashboardRange(value: unknown): DashboardRange {
  const candidate = Array.isArray(value) ? value[0] : value;
  return typeof candidate === "string" &&
    (DASHBOARD_RANGES as readonly string[]).includes(candidate)
    ? (candidate as DashboardRange)
    : DEFAULT_DASHBOARD_RANGE;
}

export function dashboardRangeDays(range: DashboardRange): number | null {
  switch (range) {
    case "7d":
      return 7;
    case "30d":
      return 30;
    case "90d":
      return 90;
    default:
      return null;
  }
}

function utcDayStartMs(nowMs: number, offsetDays = 0): number {
  const now = new Date(nowMs);
  return Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - offsetDays
  );
}

/** Inclusive UTC start of the selected range; null means all time. */
export function dashboardRangeStartIso(
  range: DashboardRange,
  nowMs: number
): string | null {
  const days = dashboardRangeDays(range);
  if (days === null) return null;
  return new Date(utcDayStartMs(nowMs, days - 1)).toISOString();
}

function percent(count: number, total: number): number {
  return total === 0 ? 0 : Math.round((count / total) * 1000) / 10;
}

function breakdown(
  rows: ReadonlyArray<DashboardTicketRow>,
  key: "effective_category" | "effective_urgency" | "team",
  labels: Record<string, string>,
  knownValues: readonly string[],
  includeUnclassified: boolean
): BreakdownEntry[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const raw = row[key];
    const value = raw && raw in labels ? raw : "unclassified";
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const entries = knownValues.map((value) => ({
    key: value,
    label: labels[value] ?? value,
    count: counts.get(value) ?? 0,
    percent: percent(counts.get(value) ?? 0, rows.length),
  }));

  if (includeUnclassified && (counts.get("unclassified") ?? 0) > 0) {
    entries.push({
      key: "unclassified",
      label: "Unclassified",
      count: counts.get("unclassified") ?? 0,
      percent: percent(counts.get("unclassified") ?? 0, rows.length),
    });
  }

  return entries;
}

const DAY_LABEL = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const MONTH_LABEL = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});

export function buildVolumeSeries(
  rows: ReadonlyArray<Pick<DashboardTicketRow, "received_at">>,
  range: DashboardRange,
  nowMs: number
): DashboardTicketMetrics["volume"] {
  const days = dashboardRangeDays(range);
  const counts = new Map<string, number>();

  if (days !== null) {
    const keys: string[] = [];
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const key = new Date(utcDayStartMs(nowMs, offset)).toISOString().slice(0, 10);
      keys.push(key);
      counts.set(key, 0);
    }

    for (const row of rows) {
      const parsed = Date.parse(row.received_at);
      if (!Number.isFinite(parsed)) continue;
      const key = new Date(parsed).toISOString().slice(0, 10);
      if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return {
      granularity: "day",
      buckets: keys.map((key) => ({
        key,
        label: DAY_LABEL.format(Date.parse(`${key}T00:00:00.000Z`)),
        count: counts.get(key) ?? 0,
      })),
    };
  }

  // All time: last 12 UTC months.
  const now = new Date(nowMs);
  const keys: string[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const date = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1)
    );
    const key = date.toISOString().slice(0, 7);
    keys.push(key);
    counts.set(key, 0);
  }

  for (const row of rows) {
    const parsed = Date.parse(row.received_at);
    if (!Number.isFinite(parsed)) continue;
    const key = new Date(parsed).toISOString().slice(0, 7);
    if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return {
    granularity: "month",
    buckets: keys.map((key) => ({
      key,
      label: MONTH_LABEL.format(Date.parse(`${key}-01T00:00:00.000Z`)),
      count: counts.get(key) ?? 0,
    })),
  };
}

export function aggregateDashboardTickets(
  rows: ReadonlyArray<DashboardTicketRow>,
  range: DashboardRange,
  nowMs: number
): DashboardTicketMetrics {
  let triagedCount = 0;
  let triageSecondsTotal = 0;
  let triageSamples = 0;

  for (const row of rows) {
    if (!row.triaged_at) continue;
    triagedCount += 1;

    const received = Date.parse(row.received_at);
    const triaged = Date.parse(row.triaged_at);
    if (!Number.isFinite(received) || !Number.isFinite(triaged)) continue;
    const seconds = (triaged - received) / 1000;
    if (seconds < 0) continue;
    triageSecondsTotal += seconds;
    triageSamples += 1;
  }

  return {
    total: rows.length,
    triagedCount,
    averageTriageSeconds:
      triageSamples === 0
        ? null
        : Math.round(triageSecondsTotal / triageSamples),
    byCategory: breakdown(
      rows,
      "effective_category",
      TRIAGE_CATEGORY_LABELS,
      TRIAGE_CATEGORIES,
      true
    ),
    byUrgency: breakdown(
      rows,
      "effective_urgency",
      TRIAGE_URGENCY_LABELS,
      TRIAGE_URGENCIES,
      true
    ),
    byTeam: breakdown(rows, "team", TRIAGE_TEAM_LABELS, TRIAGE_TEAMS, true),
    volume: buildVolumeSeries(rows, range, nowMs),
  };
}

/**
 * "Approved without changes" means the stored final body equals the AI draft.
 * A missing final body is not counted as unchanged — there is nothing to prove.
 */
export function countDraftApprovals(
  rows: ReadonlyArray<DashboardReplyRow>
): DraftApprovalMetrics {
  const approved = rows.filter((row) => row.status === "approved");
  const unchanged = approved.filter(
    (row) => row.final_body !== null && row.final_body === row.draft_body
  ).length;

  return {
    approved: approved.length,
    unchanged,
    changed: approved.length - unchanged,
    unchangedPercent:
      approved.length === 0
        ? null
        : Math.round((unchanged / approved.length) * 1000) / 10,
  };
}

export function formatTriageDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  if (minutes < 60) return `${minutes}m ${String(remainder).padStart(2, "0")}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
}
