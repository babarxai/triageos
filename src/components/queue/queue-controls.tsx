"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";
import {
  buildQueueHref,
  hasActiveQueueFilters,
  QUEUE_CATEGORY_OPTIONS,
  QUEUE_TEAM_OPTIONS,
  type QueueFilters,
} from "@/lib/queue/filters";
import {
  TRIAGE_CATEGORY_LABELS,
  TRIAGE_TEAM_LABELS,
  type TriageCategory,
  type TriageTeam,
} from "@/lib/validations/triage";
import { TICKET_STATUSES, TICKET_STATUS_LABELS } from "@/lib/ticket-status";
import { cn } from "@/lib/utils";

function useQueueNavigate() {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();

  const navigate = React.useCallback(
    (next: QueueFilters) => {
      startTransition(() => {
        router.replace(buildQueueHref(next), { scroll: false });
      });
    },
    [router]
  );

  return { navigate, isPending };
}

export function QueueSearch({ filters }: { filters: QueueFilters }) {
  const { navigate, isPending } = useQueueNavigate();
  const [query, setQuery] = React.useState(filters.q);
  const [syncedQuery, setSyncedQuery] = React.useState(filters.q);

  // Adopt external changes (Clear filters, back/forward) without an effect.
  if (filters.q !== syncedQuery) {
    setSyncedQuery(filters.q);
    setQuery(filters.q);
  }

  React.useEffect(() => {
    if (query === filters.q) return;

    const timer = setTimeout(() => {
      navigate({ ...filters, q: query, page: 1 });
    }, 300);

    return () => clearTimeout(timer);
  }, [query, filters, navigate]);

  return (
    <div className="relative w-full sm:w-auto">
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        aria-hidden
      />
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search subject, sender or message…"
        aria-label="Search tickets"
        className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-8 text-[13px] text-slate-900 placeholder:text-slate-400 focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15 sm:w-[300px] [&::-webkit-search-cancel-button]:hidden"
      />
      {isPending ? (
        <Loader2
          className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-slate-400"
          aria-hidden
        />
      ) : (
        query.length > 0 && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  disabled: boolean;
}) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={cn(
          "h-9 cursor-pointer appearance-none rounded-lg border bg-white pl-3 pr-8 text-[13px] text-slate-700 transition-colors focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15 disabled:opacity-60",
          value === "all" ? "border-slate-200" : "border-slate-300 bg-slate-50 font-medium text-slate-900"
        )}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <svg
        className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden
      >
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}

export function QueueFilterBar({ filters }: { filters: QueueFilters }) {
  const { navigate, isPending } = useQueueNavigate();

  const update = (changes: Partial<QueueFilters>) => {
    navigate({ ...filters, ...changes, page: 1 });
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <FilterSelect
        label="Filter by category"
        value={filters.category}
        disabled={isPending}
        onChange={(value) =>
          update({ category: value as QueueFilters["category"] })
        }
        options={[
          { value: "all", label: "Category" },
          ...QUEUE_CATEGORY_OPTIONS.map((category) => ({
            value: category,
            label: TRIAGE_CATEGORY_LABELS[category as TriageCategory],
          })),
        ]}
      />

      <FilterSelect
        label="Filter by team"
        value={filters.team}
        disabled={isPending}
        onChange={(value) => update({ team: value as QueueFilters["team"] })}
        options={[
          { value: "all", label: "Team" },
          ...QUEUE_TEAM_OPTIONS.map((team) => ({
            value: team,
            label: TRIAGE_TEAM_LABELS[team as TriageTeam],
          })),
        ]}
      />

      <FilterSelect
        label="Filter by status"
        value={filters.status}
        disabled={isPending}
        onChange={(value) => update({ status: value as QueueFilters["status"] })}
        options={[
          { value: "all", label: "Status" },
          ...TICKET_STATUSES.map((status) => ({
            value: status,
            label: TICKET_STATUS_LABELS[status],
          })),
        ]}
      />

      {hasActiveQueueFilters(filters) && (
        <button
          type="button"
          onClick={() => navigate({ ...filters, q: "", category: "all", team: "all", status: "all", page: 1 })}
          className="h-9 rounded-lg px-2.5 text-[13px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
        >
          Clear filters
        </button>
      )}

      <span className="ml-auto hidden items-center gap-1.5 text-[11px] text-slate-400 sm:inline-flex">
        <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M5 3v10M5 13l-2.5-2.5M5 13l2.5-2.5M11 13V3M11 3 8.5 5.5M11 3l2.5 2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Sorted by urgency, then newest
      </span>
    </div>
  );
}
