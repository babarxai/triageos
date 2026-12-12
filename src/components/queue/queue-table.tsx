import type { ReactNode } from "react";
import { QueueRow } from "@/components/queue/queue-row";
import type { QueueTicketRow } from "@/lib/queue/types";

const HEADERS = [
  "Urgency",
  "Subject",
  "Sender",
  "Category",
  "Team",
  "AI Confidence",
  "Waiting Time",
];

export function QueueTable({
  rows,
  nowMs,
  emptyState,
  footer,
}: {
  rows: QueueTicketRow[];
  nowMs: number;
  emptyState: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-left">
          <caption className="sr-only">
            Support ticket queue sorted by urgency, then newest first
          </caption>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              {HEADERS.map((header, index) => (
                <th
                  key={header}
                  scope="col"
                  className={
                    index === 0
                      ? "w-[104px] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                      : "px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                  }
                >
                  {header === "Waiting Time" ? (
                    <span className="inline-flex items-center gap-1">
                      Waiting Time
                      <svg className="h-3 w-3 text-slate-400" viewBox="0 0 16 16" fill="none" aria-hidden>
                        <path d="M8 4v8M8 12l-3-3M8 12l3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  ) : (
                    header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={HEADERS.length} className="px-4 py-0">
                  {emptyState}
                </td>
              </tr>
            ) : (
              rows.map((ticket) => (
                <QueueRow key={ticket.id} ticket={ticket} nowMs={nowMs} />
              ))
            )}
          </tbody>
        </table>
      </div>
      {footer}
    </section>
  );
}
