"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { PencilLine, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  HumanReviewIndicator,
  UrgencyBadge,
} from "@/components/tickets/status-badges";
import {
  confidencePercent,
  formatDateTime,
  formatWaitingTime,
  isCorrected,
  isCriticalUrgency,
  queueAccentCellClass,
  queueRowClassName,
} from "@/lib/queue/display";
import type { QueueTicketRow } from "@/lib/queue/types";
import {
  TRIAGE_CATEGORY_LABELS,
  TRIAGE_TEAM_LABELS,
  type TriageCategory,
  type TriageTeam,
} from "@/lib/validations/triage";
import { cn } from "@/lib/utils";

function categoryLabel(value: string | null): string {
  if (!value) return "—";
  return TRIAGE_CATEGORY_LABELS[value as TriageCategory] ?? value;
}

function teamLabel(value: string | null): string {
  if (!value) return "—";
  return TRIAGE_TEAM_LABELS[value as TriageTeam] ?? value;
}

export function QueueRow({
  ticket,
  nowMs,
}: {
  ticket: QueueTicketRow;
  nowMs: number;
}) {
  const router = useRouter();
  const href = `/queue/${ticket.id}`;

  const confidence = confidencePercent(ticket.confidence);
  const urgencyCorrected = isCorrected(ticket.ai_urgency, ticket.effective_urgency);
  const categoryCorrected = isCorrected(ticket.ai_category, ticket.effective_category);
  const critical = isCriticalUrgency(ticket.effective_urgency);

  return (
    <tr
      onClick={() => router.push(href)}
      data-testid="queue-row"
      data-ticket-id={ticket.id}
      data-urgency={ticket.effective_urgency ?? "unclassified"}
      data-critical={critical ? "true" : undefined}
      className={cn("cursor-pointer align-middle", queueRowClassName(ticket.effective_urgency))}
    >
      <td className={cn("w-[104px] px-4 py-3", queueAccentCellClass(ticket.effective_urgency))}>
        {ticket.effective_urgency ? (
          <UrgencyBadge value={ticket.effective_urgency} />
        ) : (
          <Badge variant="neutral">Pending</Badge>
        )}
      </td>

      <td className="px-4 py-3">
        <Link
          href={href}
          onClick={(event) => event.stopPropagation()}
          className="line-clamp-1 text-[13.5px] font-medium text-slate-900 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30 rounded-sm"
        >
          {ticket.subject}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          <span className="font-mono text-slate-400">
            #{ticket.id.slice(0, 8)}
          </span>
          {ticket.triage_status === "failed" ? (
            <span className="inline-flex items-center gap-1 font-medium text-red-600">
              <ShieldAlert className="h-3 w-3" aria-hidden />
              Triage failed
            </span>
          ) : ticket.needs_human_check ? (
            <HumanReviewIndicator />
          ) : ticket.triage_status === "pending" ? (
            <span className="text-slate-400">Awaiting triage</span>
          ) : null}
          {urgencyCorrected && (
            <span
              className="inline-flex items-center gap-1 text-slate-500"
              title={`AI urgency: ${ticket.ai_urgency ?? "none"} · effective: ${ticket.effective_urgency ?? "none"}`}
            >
              <PencilLine className="h-3 w-3" aria-hidden />
              Urgency adjusted
            </span>
          )}
          {categoryCorrected && (
            <span
              className="inline-flex items-center gap-1 text-slate-500"
              title={`AI category: ${ticket.ai_category ?? "none"} · effective: ${ticket.effective_category ?? "none"}`}
            >
              <PencilLine className="h-3 w-3" aria-hidden />
              Category adjusted
            </span>
          )}
        </div>
      </td>

      <td className="max-w-[220px] px-4 py-3">
        <span className="block truncate text-[13px] text-slate-600" title={ticket.sender}>
          {ticket.sender}
        </span>
      </td>

      <td className="whitespace-nowrap px-4 py-3 text-[13px] text-slate-700">
        {categoryLabel(ticket.effective_category)}
      </td>

      <td className="whitespace-nowrap px-4 py-3 text-[13px] text-slate-700">
        {teamLabel(ticket.team)}
      </td>

      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="w-8 text-right text-xs tabular-nums text-slate-700">
            {confidence === null ? "—" : `${confidence}%`}
          </span>
          {confidence !== null && (
            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200" aria-hidden>
              <span
                className="block h-full rounded-full bg-blue-600"
                style={{ width: `${confidence}%` }}
              />
            </span>
          )}
        </div>
      </td>

      <td className="whitespace-nowrap px-4 py-3 text-[13px] tabular-nums text-slate-600">
        <span title={formatDateTime(ticket.received_at)}>
          {formatWaitingTime(ticket.received_at, nowMs)}
        </span>
      </td>
    </tr>
  );
}
