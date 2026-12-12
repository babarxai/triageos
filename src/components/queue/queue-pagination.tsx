import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  buildQueueHref,
  queuePageCount,
  queueResultBounds,
  QUEUE_PAGE_SIZE,
  type QueueFilters,
} from "@/lib/queue/filters";
import { cn } from "@/lib/utils";

/**
 * Server-rendered pagination. Every control is a real link, so paging works
 * without JavaScript and the URL stays the single source of truth.
 */
export function QueuePagination({
  filters,
  total,
  page,
}: {
  filters: QueueFilters;
  total: number;
  page: number;
}) {
  const pageCount = queuePageCount(total, QUEUE_PAGE_SIZE);
  const bounds = queueResultBounds(total, page, QUEUE_PAGE_SIZE);
  const hasPrevious = page > 1;
  const hasNext = page < pageCount;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/50 px-4 py-2.5">
      <p className="text-[12px] tabular-nums text-slate-500">
        {total === 0
          ? "No tickets"
          : `Showing ${bounds.from}–${bounds.to} of ${total}`}
      </p>

      <div className="flex items-center gap-2">
        <PageLink
          href={buildQueueHref(filters, { page: page - 1 })}
          disabled={!hasPrevious}
          label="Previous page"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          Previous
        </PageLink>

        <span className="px-1 text-[12px] tabular-nums text-slate-600">
          Page {page} of {pageCount}
        </span>

        <PageLink
          href={buildQueueHref(filters, { page: page + 1 })}
          disabled={!hasNext}
          label="Next page"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        </PageLink>
      </div>
    </div>
  );
}

function PageLink({
  href,
  disabled,
  label,
  children,
}: {
  href: string;
  disabled: boolean;
  label: string;
  children: ReactNode;
}) {
  const className = cn(
    "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[12px] font-medium transition-colors",
    disabled
      ? "cursor-not-allowed border-slate-200 bg-white text-slate-300"
      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900"
  );

  if (disabled) {
    return (
      <span aria-disabled="true" aria-label={`${label} (unavailable)`} className={className}>
        {children}
      </span>
    );
  }

  return (
    <Link href={href} aria-label={label} className={className}>
      {children}
    </Link>
  );
}
