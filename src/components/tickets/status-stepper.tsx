import { Check } from "lucide-react";
import {
  stepStateFor,
  TICKET_LIFECYCLE,
  TICKET_STATUS_LABELS,
  isTicketStatus,
} from "@/lib/ticket-status";
import { cn } from "@/lib/utils";

/**
 * Renders the ticket lifecycle that is actually stored in `tickets.status`.
 * It is display-only in Phase 3: agents cannot advance a ticket yet, so no
 * step is clickable. Unknown values fall back to the first step rather than
 * inventing a status.
 */
export function StatusStepper({ status }: { status: string }) {
  const safeStatus = isTicketStatus(status) ? status : "awaiting_triage";

  return (
    <ol className="flex w-full items-start" aria-label="Ticket status">
      {TICKET_LIFECYCLE.map((step, index) => {
        const state = stepStateFor(safeStatus, index);
        const isLast = index === TICKET_LIFECYCLE.length - 1;

        return (
          <li key={step.value} className="relative flex-1" aria-current={state === "current" ? "step" : undefined}>
            <div className="flex items-center">
              <span
                className={cn(
                  "relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
                  state === "complete" && "border-blue-600 bg-blue-600 text-white",
                  state === "current" && "border-blue-600 bg-white text-blue-700 ring-2 ring-blue-600/15",
                  state === "upcoming" && "border-slate-200 bg-white text-slate-400"
                )}
              >
                {state === "complete" ? (
                  <Check className="h-3 w-3" aria-hidden />
                ) : (
                  index + 1
                )}
              </span>
              {!isLast && (
                <span
                  aria-hidden
                  className={cn(
                    "h-px w-full",
                    state === "complete" ? "bg-blue-600" : "bg-slate-200"
                  )}
                />
              )}
            </div>
            <div className={cn("mt-1.5 pr-2", isLast && "pr-0")}>
              <p
                className={cn(
                  "text-[11px] font-medium leading-tight",
                  state === "current"
                    ? "text-slate-900"
                    : state === "complete"
                      ? "text-slate-600"
                      : "text-slate-400"
                )}
              >
                {step.label}
              </p>
              {state === "current" && (
                <p className="mt-0.5 text-[10px] leading-tight text-slate-500">
                  {step.description}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function CurrentStatusBadgeText({ status }: { status: string }) {
  return isTicketStatus(status)
    ? TICKET_STATUS_LABELS[status]
    : "Unknown status";
}
