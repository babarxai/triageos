import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { AlertCircle, Inbox, Plus, SearchX } from "lucide-react";
import { getAuthState } from "@/lib/auth";
import { getQueuePage } from "@/lib/tickets";
import {
  buildQueueHref,
  hasActiveQueueFilters,
  parseQueueFilters,
  type QueueFilters,
} from "@/lib/queue/filters";
import { QueueTable } from "@/components/queue/queue-table";
import { QueuePagination } from "@/components/queue/queue-pagination";
import { requestNowMs } from "@/lib/queue/clock";
import {
  QueueFilterBar,
  QueueSearch,
} from "@/components/queue/queue-controls";

async function QueueContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // This page is its own Suspense boundary, so the app shell's `io()` does not
  // cover it. Supabase reads the clock (access-token expiry) while loading the
  // stored session, after `cookies()` has resolved — and with
  // `partialPrefetching`, `cookies()` resolves during runtime prerendering, so
  // that read would fail the unstable-value check for /queue. Mark this
  // boundary's request-dependent work as IO before the session read; the page
  // shell and its "Loading queue..." fallback stay prerenderable.
  await io();

  const state = await getAuthState();

  if (state.status === "unauthenticated") {
    redirect("/login");
  }

  // The app shell renders the account notice for this case; never redirect here.
  if (state.status !== "authenticated") {
    return null;
  }

  const filters = parseQueueFilters(await searchParams);
  const user = state.context;
  const nowMs = requestNowMs();
  const result = await getQueuePage(user.workspaceId, filters);
  const filtersActive = hasActiveQueueFilters(filters);

  return (
    <div className="mx-auto max-w-[1200px] px-8 py-7">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
            Queue
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Triage every incoming ticket. Sorted by urgency, then newest first.
          </p>
        </div>
        <Link
          href="/queue/new"
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Create Ticket
        </Link>
      </header>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <QueueFilterBar filters={filters} />
        <QueueSearch filters={filters} />
      </div>

      <div className="mt-4">
        {result.error ? (
          <QueueErrorState />
        ) : (
          <QueueTable
            rows={result.rows}
            nowMs={nowMs}
            emptyState={
              filtersActive ? (
                <QueueNoResults filters={filters} />
              ) : (
                <QueueEmptyState workspaceName={user.workspaceName} />
              )
            }
            footer={
              <QueuePagination
                filters={filters}
                total={result.total}
                page={result.page}
              />
            }
          />
        )}
      </div>
    </div>
  );
}

function QueueEmptyState({ workspaceName }: { workspaceName: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50">
        <Inbox className="h-5 w-5 text-slate-400" aria-hidden />
      </span>
      <h2 className="mt-3 text-sm font-semibold text-slate-900">
        No tickets in this workspace yet
      </h2>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
        Tickets submitted to {workspaceName} appear here with their AI
        classification. Create one to see the queue in action.
      </p>
      <Link
        href="/queue/new"
        className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition-colors hover:bg-blue-700"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
        Create Ticket
      </Link>
    </div>
  );
}

function QueueNoResults({ filters }: { filters: QueueFilters }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50">
        <SearchX className="h-5 w-5 text-slate-400" aria-hidden />
      </span>
      <h2 className="mt-3 text-sm font-semibold text-slate-900">
        No tickets match these filters
      </h2>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
        Try a different search term, or clear the category, team, and status
        filters.
      </p>
      <Link
        href={buildQueueHref(filters, {
          q: "",
          category: "all",
          team: "all",
          status: "all",
          page: 1,
        })}
        className="mt-4 text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline"
      >
        Clear filters
      </Link>
    </div>
  );
}

function QueueErrorState() {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs"
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-red-200 bg-red-50">
        <AlertCircle className="h-5 w-5 text-red-600" aria-hidden />
      </span>
      <h2 className="mt-3 text-sm font-semibold text-slate-900">
        The queue could not be loaded
      </h2>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
        The ticket query failed. No counts are shown while the data source is
        unavailable — refresh the page to try again.
      </p>
      <Link
        href="/queue"
        className="mt-4 inline-flex h-8 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
      >
        Reload queue
      </Link>
    </div>
  );
}

export default function QueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1200px] px-8 py-7 text-sm text-slate-500">
          Loading queue...
        </div>
      }
    >
      <QueueContent searchParams={searchParams} />
    </Suspense>
  );
}
