import type { TriageUrgency } from "@/lib/validations/triage";

export type UrgencyTone = "critical" | "high" | "medium" | "low" | "neutral";

export function urgencyTone(value: string | null | undefined): UrgencyTone {
  return value === "critical" || value === "high" || value === "medium" || value === "low"
    ? value
    : "neutral";
}

export function isCriticalUrgency(value: string | null | undefined): boolean {
  return value === "critical";
}

/**
 * Critical tickets get a full-row tint, not just a badge (SupportAI reference).
 * The left accent bar is applied to the first cell by `queueAccentCellClass`.
 */
export const CRITICAL_ROW_CLASS =
  "bg-red-50/80 hover:bg-red-100/70 transition-colors";
export const DEFAULT_ROW_CLASS = "bg-white hover:bg-slate-50/80 transition-colors";

export function queueRowClassName(urgency: string | null | undefined): string {
  return isCriticalUrgency(urgency) ? CRITICAL_ROW_CLASS : DEFAULT_ROW_CLASS;
}

export function queueAccentCellClass(urgency: string | null | undefined): string {
  return isCriticalUrgency(urgency) ? "border-l-2 border-l-red-500" : "border-l-2 border-l-transparent";
}

export type TriageTone = "ok" | "review" | "danger" | "pending";

export interface TriageState {
  label: string;
  tone: TriageTone;
  needsReview: boolean;
}

/**
 * Maps the stored triage state onto what the agent sees. `failed` and the
 * review flag are never hidden: a ticket without a validated classification
 * must not look triaged.
 */
export function triageStateFor(ticket: {
  triage_status: string;
  needs_human_check: boolean;
}): TriageState {
  if (ticket.triage_status === "failed") {
    return { label: "Triage failed", tone: "danger", needsReview: true };
  }
  if (ticket.triage_status === "needs_human_review" || ticket.needs_human_check) {
    return { label: "Needs review", tone: "review", needsReview: true };
  }
  if (ticket.triage_status === "triaged") {
    return { label: "Triaged", tone: "ok", needsReview: false };
  }
  return { label: "Awaiting triage", tone: "pending", needsReview: false };
}

export const TRIAGE_TONE_CLASSES: Record<TriageTone, string> = {
  ok: "border-blue-200 bg-blue-50 text-blue-700",
  review: "border-amber-200 bg-amber-50 text-amber-800",
  danger: "border-red-200 bg-red-50 text-red-700",
  pending: "border-slate-200 bg-slate-100 text-slate-600",
};

export const URGENCY_BADGE_CLASSES: Record<UrgencyTone, string> = {
  critical: "border-red-200 bg-red-50 text-red-700",
  high: "border-orange-200 bg-orange-50 text-orange-700",
  medium: "border-yellow-200 bg-yellow-50 text-yellow-800",
  low: "border-blue-200 bg-blue-50 text-blue-700",
  neutral: "border-slate-200 bg-slate-100 text-slate-600",
};

/** Confidence is AI-reported; render nothing (not a guess) when absent. */
export function confidencePercent(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const bounded = Math.min(1, Math.max(0, value));
  return Math.round(bounded * 100);
}

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

/** Stored timestamps are timestamptz; display them explicitly as UTC. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "—";
  return `${DATE_FORMATTER.format(parsed)} · ${TIME_FORMATTER.format(parsed)} UTC`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "—";
  return DATE_FORMATTER.format(parsed);
}

/** Waiting time comes from `received_at` and is computed at request time. */
export function formatWaitingTime(receivedAt: string, nowMs: number): string {
  const received = Date.parse(receivedAt);
  if (!Number.isFinite(received)) return "—";

  const minutes = Math.max(0, Math.floor((nowMs - received) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  return formatDate(receivedAt);
}

/** The effective value differs from the immutable AI prediction. */
export function isCorrected(
  aiValue: string | null | undefined,
  effectiveValue: string | null | undefined
): boolean {
  return Boolean(aiValue) && Boolean(effectiveValue) && aiValue !== effectiveValue;
}

export function urgencyLabel(value: string | null | undefined): string {
  switch (value) {
    case "critical":
      return "Critical";
    case "high":
      return "High";
    case "medium":
      return "Medium";
    case "low":
      return "Low";
    default:
      return "—";
  }
}

export function urgencyRank(value: string | null | undefined): number {
  const tone: UrgencyTone = urgencyTone(value);
  switch (tone) {
    case "critical":
      return 1;
    case "high":
      return 2;
    case "medium":
      return 3;
    case "low":
      return 4;
    default:
      return 5;
  }
}

export function normalizeUrgency(value: string | null | undefined): TriageUrgency | null {
  return value === "low" || value === "medium" || value === "high" || value === "critical"
    ? value
    : null;
}
