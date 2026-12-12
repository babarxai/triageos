import {
  TRIAGE_CATEGORIES,
  TRIAGE_TEAMS,
  type TriageCategory,
  type TriageTeam,
} from "@/lib/validations/triage";
import { isTicketStatus, type TicketStatus } from "@/lib/ticket-status";

export const QUEUE_PAGE_SIZE = 20;
export const QUEUE_SEARCH_MAX_LENGTH = 80;

export type QueueFilterValue<T extends string> = T | "all";

export interface QueueFilters {
  q: string;
  category: QueueFilterValue<TriageCategory>;
  team: QueueFilterValue<TriageTeam>;
  status: QueueFilterValue<TicketStatus>;
  page: number;
}

export const DEFAULT_QUEUE_FILTERS: QueueFilters = {
  q: "",
  category: "all",
  team: "all",
  status: "all",
  page: 1,
};

export const QUEUE_CATEGORY_OPTIONS = TRIAGE_CATEGORIES;
export const QUEUE_TEAM_OPTIONS = TRIAGE_TEAMS;

/** Supabase/PostgREST query order: effective urgency first, then newest. */
export const QUEUE_ORDER = [
  { column: "urgency_rank", ascending: true },
  { column: "received_at", ascending: false },
] as const;

function firstValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Parse and validate the URL query. Unknown enum values fall back to "all"
 * instead of being forwarded to PostgREST, so a crafted link cannot inject a
 * filter operator.
 */
export function parseQueueFilters(
  input: Record<string, string | string[] | undefined>
): QueueFilters {
  const category = firstValue(input.category);
  const team = firstValue(input.team);
  const status = firstValue(input.status);
  const rawPage = firstValue(input.page);

  const parsedPage = rawPage === undefined ? Number.NaN : Number.parseInt(rawPage, 10);

  return {
    q: sanitizeSearchTerm(firstValue(input.q) ?? ""),
    category: (QUEUE_CATEGORY_OPTIONS as readonly string[]).includes(category ?? "")
      ? (category as TriageCategory)
      : "all",
    team: (QUEUE_TEAM_OPTIONS as readonly string[]).includes(team ?? "")
      ? (team as TriageTeam)
      : "all",
    status: isTicketStatus(status) ? status : "all",
    page: Number.isFinite(parsedPage) && parsedPage > 0 ? Math.floor(parsedPage) : 1,
  };
}

/**
 * Strip everything that has meaning in a PostgREST `or(...)` expression or in a
 * SQL LIKE pattern. The remaining text is used only inside `ilike` values.
 */
export function sanitizeSearchTerm(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[,()"'%_*\\:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, QUEUE_SEARCH_MAX_LENGTH);
}

export function buildQueueSearchExpression(term: string): string | null {
  const safe = sanitizeSearchTerm(term);
  if (!safe) return null;

  return ["subject", "sender", "body"]
    .map((column) => `${column}.ilike.%${safe}%`)
    .join(",");
}

export function hasActiveQueueFilters(filters: QueueFilters): boolean {
  return (
    filters.q.length > 0 ||
    filters.category !== "all" ||
    filters.team !== "all" ||
    filters.status !== "all"
  );
}

export interface QueueQueryPlan {
  /** Workspace + effective-value equality filters. */
  eq: Record<string, string>;
  search: string | null;
  order: ReadonlyArray<{ column: string; ascending: boolean }>;
  range: { from: number; to: number };
}

/**
 * Single source of truth for how the Queue reads the database. Keeping it pure
 * makes the filter/order/pagination semantics testable without a live Supabase.
 */
export function buildQueueQueryPlan(
  workspaceId: string,
  filters: QueueFilters,
  pageSize = QUEUE_PAGE_SIZE,
  page = filters.page
): QueueQueryPlan {
  const eq: Record<string, string> = { workspace_id: workspaceId };
  if (filters.category !== "all") eq.effective_category = filters.category;
  if (filters.team !== "all") eq.team = filters.team;
  if (filters.status !== "all") eq.status = filters.status;

  // Callers normally pass an already-validated page, but the plan is the last
  // place a negative offset could reach PostgREST, so it clamps too.
  const safePage =
    Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const offset = (safePage - 1) * pageSize;

  return {
    eq,
    search: buildQueueSearchExpression(filters.q),
    order: QUEUE_ORDER,
    range: { from: offset, to: offset + pageSize - 1 },
  };
}

export function buildQueueHref(
  filters: Partial<QueueFilters>,
  overrides: Partial<QueueFilters> = {}
): string {
  const merged: QueueFilters = { ...DEFAULT_QUEUE_FILTERS, ...filters, ...overrides };
  const params = new URLSearchParams();

  if (merged.q) params.set("q", merged.q);
  if (merged.category !== "all") params.set("category", merged.category);
  if (merged.team !== "all") params.set("team", merged.team);
  if (merged.status !== "all") params.set("status", merged.status);
  if (merged.page > 1) params.set("page", String(merged.page));

  const query = params.toString();
  return query ? `/queue?${query}` : "/queue";
}

export function queuePageCount(total: number, pageSize = QUEUE_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Human-readable "Showing 1–20 of 43" bounds; real counts only. */
export function queueResultBounds(
  total: number,
  page: number,
  pageSize = QUEUE_PAGE_SIZE
): { from: number; to: number } {
  if (total === 0) return { from: 0, to: 0 };
  const from = (page - 1) * pageSize + 1;
  if (from > total) return { from: 0, to: 0 };
  return { from, to: Math.min(page * pageSize, total) };
}
