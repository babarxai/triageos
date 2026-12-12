import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  Mail,
  ShieldAlert,
  Tag,
  Users,
} from "lucide-react";
import { getAuthState } from "@/lib/auth";
import { getQueueTicket, getTicketCorrections } from "@/lib/tickets";
import { getTicketReplies } from "@/lib/reply/queries";
import { requestNowMs } from "@/lib/queue/clock";
import { isUuid } from "@/lib/validations/correction";
import { canCorrectTickets } from "@/lib/corrections";
import {
  confidencePercent,
  formatDateTime,
  formatWaitingTime,
  isCorrected,
} from "@/lib/queue/display";
import {
  TriageStatusBadge,
  UrgencyBadge,
} from "@/components/tickets/status-badges";
import { StatusStepper } from "@/components/tickets/status-stepper";
import { CorrectionForm } from "@/components/tickets/correction-form";
import { CopilotPanel } from "@/components/tickets/copilot-panel";
import { TicketDetailTabs } from "@/components/tickets/ticket-detail-tabs";
import { Badge } from "@/components/ui/badge";
import {
  TRIAGE_CATEGORY_LABELS,
  TRIAGE_TEAM_LABELS,
  type TriageCategory,
  type TriageTeam,
} from "@/lib/validations/triage";
import { TICKET_STATUS_LABELS, isTicketStatus } from "@/lib/ticket-status";

function categoryLabel(value: string | null): string {
  if (!value) return "—";
  return TRIAGE_CATEGORY_LABELS[value as TriageCategory] ?? value;
}

function teamLabel(value: string | null): string {
  if (!value) return "—";
  return TRIAGE_TEAM_LABELS[value as TriageTeam] ?? value;
}

async function TicketDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await io();

  const state = await getAuthState();
  if (state.status === "unauthenticated") {
    redirect("/login");
  }
  if (state.status !== "authenticated") {
    return null;
  }

  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const user = state.context;
  const ticket = await getQueueTicket(id);

  // RLS scopes the view; this is defence in depth so a view-owner mistake can
  // never render another workspace's ticket.
  if (!ticket || ticket.workspace_id !== user.workspaceId) {
    notFound();
  }

  const nowMs = requestNowMs();
  const [{ corrections, error: correctionsError }, { replies, error: repliesError }] =
    await Promise.all([
      getTicketCorrections(ticket.id),
      getTicketReplies(ticket.id),
    ]);

  const confidence = confidencePercent(ticket.confidence);
  const urgencyCorrected = isCorrected(
    ticket.ai_urgency,
    ticket.effective_urgency
  );
  const categoryCorrected = isCorrected(
    ticket.ai_category,
    ticket.effective_category
  );
  const triageFailed = ticket.triage_status === "failed";

  return (
    <div
      className="mx-auto max-w-[1200px] px-8 py-6"
      data-testid="ticket-detail"
      data-ticket-id={ticket.id}
    >
      <Link
        href="/queue"
        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        Back to queue
      </Link>

      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1
            className="text-xl font-semibold leading-snug tracking-tight text-slate-950"
            data-testid="ticket-subject"
          >
            {ticket.subject}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              {ticket.sender}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              Received {formatDateTime(ticket.received_at)} ·{" "}
              {formatWaitingTime(ticket.received_at, nowMs)}
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              #{ticket.id.slice(0, 8)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {ticket.effective_urgency ? (
            <UrgencyBadge value={ticket.effective_urgency} />
          ) : (
            <Badge variant="neutral">Unclassified</Badge>
          )}
          <Badge variant="neutral">
            {isTicketStatus(ticket.status)
              ? TICKET_STATUS_LABELS[ticket.status]
              : ticket.status}
          </Badge>
          <TriageStatusBadge
            triageStatus={ticket.triage_status}
            needsHumanCheck={ticket.needs_human_check}
          />
        </div>
      </header>

      <section
        aria-label="Status"
        className="mt-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs"
      >
        <StatusStepper status={ticket.status} />
      </section>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-5">
          <section
            aria-labelledby="ticket-message-heading"
            className="rounded-xl border border-slate-200 bg-white shadow-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <h2
                id="ticket-message-heading"
                className="text-[13px] font-semibold text-slate-900"
              >
                Message
              </h2>
              <span className="text-[11px] text-slate-400">
                {ticket.source}
              </span>
            </div>
            <div className="px-5 py-4">
              <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-700">
                {ticket.body}
              </p>
            </div>
          </section>

          <section
            aria-labelledby="ticket-metadata-heading"
            className="rounded-xl border border-slate-200 bg-white shadow-xs"
          >
            <div className="border-b border-slate-100 px-5 py-3">
              <h2
                id="ticket-metadata-heading"
                className="text-[13px] font-semibold text-slate-900"
              >
                Details
              </h2>
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 text-xs sm:grid-cols-2">
              <MetadataRow label="Ticket ID" value={ticket.id} mono />
              <MetadataRow label="Source" value={ticket.source} />
              <MetadataRow label="Created" value={formatDateTime(ticket.created_at)} />
              <MetadataRow label="Updated" value={formatDateTime(ticket.updated_at)} />
              <MetadataRow label="Triaged" value={formatDateTime(ticket.triaged_at)} />
              <MetadataRow label="Workspace" value={user.workspaceName} />
            </dl>
          </section>

          <section
            aria-labelledby="correction-history-heading"
            className="rounded-xl border border-slate-200 bg-white shadow-xs"
            data-testid="correction-history"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <h2
                id="correction-history-heading"
                className="text-[13px] font-semibold text-slate-900"
              >
                Correction history
              </h2>
              <span className="text-[11px] text-slate-400">
                {corrections.length} recorded
              </span>
            </div>
            <div className="px-5 py-4">
              {correctionsError ? (
                <p className="text-xs text-slate-500">
                  Correction history could not be loaded. The AI prediction and
                  effective values above are unaffected.
                </p>
              ) : corrections.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No agent corrections yet. The effective values above are the
                  original AI prediction.
                </p>
              ) : (
                <ul className="space-y-3">
                  {corrections.map((correction) => (
                    <li
                      key={correction.id}
                      data-testid="correction-entry"
                      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-slate-100 pb-2.5 last:border-b-0 last:pb-0"
                    >
                      <div className="text-xs text-slate-700">
                        <span className="font-medium capitalize">
                          {correction.field}
                        </span>{" "}
                        <span className="text-slate-400">
                          {correction.field === "category"
                            ? categoryLabel(correction.original_value)
                            : correction.original_value}
                        </span>
                        <span aria-hidden className="mx-1.5 text-slate-300">
                          →
                        </span>
                        <span className="font-medium">
                          {correction.field === "category"
                            ? categoryLabel(correction.corrected_value)
                            : correction.corrected_value}
                        </span>
                        <span className="ml-2 text-[11px] text-slate-400">
                          AI value kept as original
                        </span>
                      </div>
                      <span className="text-[11px] tabular-nums text-slate-400">
                        {correction.agent_name ?? "Agent"} ·{" "}
                        {formatDateTime(correction.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <TicketDetailTabs
            details={
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[13px] font-semibold text-slate-900">
                      AI classification
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Model output, validated before it was stored.
                    </p>
                  </div>
                  <TriageStatusBadge
                    triageStatus={ticket.triage_status}
                    needsHumanCheck={ticket.needs_human_check}
                  />
                </div>

                {ticket.needs_human_check && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>
                      {triageFailed
                        ? "Triage failed for this ticket. The classification below is incomplete; review it manually."
                        : "This ticket is flagged for human review. Check the classification before relying on it."}
                    </span>
                  </div>
                )}

                {triageFailed && !ticket.needs_human_check && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] leading-relaxed text-red-700">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>
                      Triage failed for this ticket, so no validated
                      classification exists.
                    </span>
                  </div>
                )}

                <dl className="space-y-2.5 border-y border-slate-100 py-3 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="inline-flex items-center gap-1.5 text-slate-500">
                      <Tag className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                      Category
                    </dt>
                    <dd className="text-right">
                      <span
                        className="font-medium text-slate-900"
                        data-testid="effective-category"
                        data-ai-value={ticket.ai_category ?? ""}
                      >
                        {categoryLabel(ticket.effective_category)}
                      </span>
                      {categoryCorrected && (
                        <span className="mt-0.5 block text-[10px] text-slate-400">
                          AI: {categoryLabel(ticket.ai_category)} · adjusted
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-slate-500">Urgency</dt>
                    <dd className="text-right">
                      <span data-testid="effective-urgency" data-ai-value={ticket.ai_urgency ?? ""}>
                        {ticket.effective_urgency ? (
                          <UrgencyBadge value={ticket.effective_urgency} />
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </span>
                      {urgencyCorrected && (
                        <span className="mt-0.5 block text-[10px] text-slate-400">
                          AI: {ticket.ai_urgency} · adjusted
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <dt className="inline-flex items-center gap-1.5 text-slate-500">
                      <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                      Team
                    </dt>
                    <dd
                      className="font-medium text-slate-900"
                      data-testid="ticket-team"
                    >
                      {teamLabel(ticket.team)}
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-slate-500">Confidence</dt>
                    <dd className="text-right">
                      <span className="font-medium text-slate-900">
                        {confidence === null ? "—" : `${confidence}%`}
                      </span>
                      {confidence !== null && (
                        <span className="mt-1 block h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                          <span
                            className="block h-full rounded-full bg-blue-600"
                            style={{ width: `${confidence}%` }}
                          />
                        </span>
                      )}
                      {confidence === null && (
                        <span className="mt-0.5 block text-[10px] text-slate-400">
                          Not reported
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-slate-500">Model</dt>
                    <dd
                      className="max-w-[60%] break-all text-right font-mono text-[11px] text-slate-700"
                      data-testid="ticket-model"
                    >
                      {ticket.triage_model ?? "—"}
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-slate-500">Prompt version</dt>
                    <dd
                      className="font-mono text-[11px] text-slate-700"
                      data-testid="ticket-prompt-version"
                    >
                      {ticket.triage_prompt_version ?? "—"}
                    </dd>
                  </div>
                </dl>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Reasoning
                  </h3>
                  <p
                    className="mt-1 text-xs leading-relaxed text-slate-600"
                    data-testid="ticket-reason"
                  >
                    {ticket.triage_reason ?? "No reasoning was recorded."}
                  </p>
                </div>

                <div className="border-t border-slate-100 pt-3">
                  <CorrectionForm
                    ticketId={ticket.id}
                    aiCategory={ticket.ai_category}
                    aiUrgency={ticket.ai_urgency}
                    effectiveCategory={ticket.effective_category}
                    effectiveUrgency={ticket.effective_urgency}
                    canCorrect={canCorrectTickets(user.role)}
                  />
                </div>
              </div>
            }
            copilot={
              <CopilotPanel
                ticketId={ticket.id}
                initialReplies={replies}
                initialError={repliesError}
                canManage={canCorrectTickets(user.role)}
              />
            }
          />
        </aside>
      </div>
    </div>
  );
}

function MetadataRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd
        className={
          mono
            ? "truncate font-mono text-[11px] text-slate-700"
            : "truncate text-slate-700"
        }
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

export default function TicketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1200px] px-8 py-6 text-sm text-slate-500">
          Loading ticket...
        </div>
      }
    >
      <TicketDetailContent params={params} />
    </Suspense>
  );
}
