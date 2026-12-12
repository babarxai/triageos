import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Inbox,
  ShieldAlert,
  Timer,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getAuthState } from "@/lib/auth";
import {
  DASHBOARD_RANGE_LABELS,
  DASHBOARD_RANGES,
  formatTriageDuration,
  parseDashboardRange,
  type BreakdownEntry,
  type DashboardRange,
  type VolumeBucket,
} from "@/lib/dashboard/aggregate";
import { getDashboardData } from "@/lib/dashboard/queries";
import { requestNowMs } from "@/lib/queue/clock";
import { formatWaitingTime } from "@/lib/queue/display";
import { cn } from "@/lib/utils";

const URGENCY_BAR_CLASSES: Record<string, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-yellow-400",
  low: "bg-blue-500",
  unclassified: "bg-slate-300",
};

function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "default" | "warn";
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
          {label}
        </p>
        <span
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md border",
            tone === "warn"
              ? "border-amber-200 bg-amber-50 text-amber-700"
              : "border-slate-200 bg-slate-50 text-slate-500"
          )}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
        {value}
      </p>
      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{detail}</p>
    </div>
  );
}

function BreakdownList({
  title,
  description,
  entries,
  tone,
}: {
  title: string;
  description: string;
  entries: BreakdownEntry[];
  tone: "category" | "urgency" | "team";
}) {
  const visible = entries.filter((entry) => entry.count > 0);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <header>
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <p className="mt-0.5 text-[11px] text-slate-500">{description}</p>
      </header>
      {visible.length === 0 ? (
        <p className="mt-6 text-xs text-slate-500">
          No classified tickets in this range yet.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {entries.map((entry) => {
            const barClass =
              tone === "urgency"
                ? URGENCY_BAR_CLASSES[entry.key] ?? "bg-slate-300"
                : tone === "team"
                  ? "bg-slate-600"
                  : "bg-blue-600";
            return (
              <li key={entry.key}>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-700">{entry.label}</span>
                  <span className="tabular-nums text-slate-500">
                    {entry.count} · {entry.percent}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={cn("h-full rounded-full", barClass)}
                    style={{ width: `${Math.max(0, Math.min(100, entry.percent))}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function VolumeChart({
  buckets,
  granularity,
}: {
  buckets: VolumeBucket[];
  granularity: "day" | "month";
}) {
  const max = buckets.reduce((value, bucket) => Math.max(value, bucket.count), 0);
  const labelEvery = buckets.length > 14 ? Math.ceil(buckets.length / 8) : 1;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Ticket volume
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Tickets received per {granularity}
            {granularity === "month" ? " (last 12 months)" : ""}, from real
            workspace data.
          </p>
        </div>
        <Badge variant="neutral">
          {buckets.reduce((sum, bucket) => sum + bucket.count, 0)} tickets
        </Badge>
      </header>
      <div className="mt-5 flex h-[180px] items-end gap-1.5 overflow-x-auto pb-1">
        {buckets.map((bucket, index) => {
          const height = max === 0 ? 0 : Math.round((bucket.count / max) * 100);
          return (
            <div
              key={bucket.key}
              className="flex min-w-[14px] flex-1 flex-col items-center justify-end gap-1"
              title={`${bucket.label}: ${bucket.count} ticket(s)`}
            >
              <div className="flex h-[140px] w-full items-end">
                <div
                  className={cn(
                    "w-full rounded-t-sm transition-[height]",
                    bucket.count === 0 ? "bg-slate-100" : "bg-blue-500/80"
                  )}
                  style={{ height: `${Math.max(height, bucket.count === 0 ? 2 : 6)}%` }}
                />
              </div>
              {index % labelEvery === 0 ? (
                <span className="whitespace-nowrap text-[9px] text-slate-400">
                  {bucket.label}
                </span>
              ) : (
                <span className="h-[12px]" aria-hidden />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function EmptyDashboard() {
  return (
    <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-6 py-16 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white">
        <Inbox className="h-5 w-5 text-slate-400" aria-hidden />
      </span>
      <h2 className="mt-3 text-sm font-semibold text-slate-900">
        No operational data in this range
      </h2>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
        Metrics appear once this workspace has received and triaged tickets. No
        placeholder numbers are shown.
      </p>
      <Link
        href="/queue/new"
        className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition-colors hover:bg-blue-700"
      >
        Create a ticket
      </Link>
    </div>
  );
}

function DashboardErrorState() {
  return (
    <div
      role="alert"
      className="mt-6 flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs"
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-red-200 bg-red-50">
        <AlertCircle className="h-5 w-5 text-red-600" aria-hidden />
      </span>
      <h2 className="mt-3 text-sm font-semibold text-slate-900">
        Dashboard metrics could not be loaded
      </h2>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
        The workspace queries failed. No counts are shown while the data source
        is unavailable — refresh the page to try again.
      </p>
      <Link
        href="/dashboard"
        className="mt-4 inline-flex h-8 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
      >
        Reload dashboard
      </Link>
    </div>
  );
}

function RangeSelector({ active }: { active: DashboardRange }) {
  return (
    <nav aria-label="Dashboard date range" className="flex flex-wrap items-center gap-1">
      {DASHBOARD_RANGES.map((range) => (
        <Link
          key={range}
          href={`/dashboard?range=${range}`}
          aria-current={range === active ? "page" : undefined}
          className={cn(
            "inline-flex h-8 items-center rounded-md border px-2.5 text-xs font-medium transition-colors",
            range === active
              ? "border-blue-200 bg-blue-50 text-blue-700"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          )}
        >
          {DASHBOARD_RANGE_LABELS[range]}
        </Link>
      ))}
    </nav>
  );
}

async function DashboardContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await io();

  const state = await getAuthState();
  if (state.status === "unauthenticated") {
    redirect("/login");
  }
  if (state.status !== "authenticated") {
    return null;
  }

  const user = state.context;
  const range = parseDashboardRange((await searchParams).range);
  const nowMs = requestNowMs();
  const data = await getDashboardData(user.workspaceId, range, nowMs);
  const { tickets, triage, drafts } = data;

  return (
    <div className="mx-auto max-w-[1200px] px-8 py-7">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
            Dashboard
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Operational metrics for {user.workspaceName}, computed from the
            tickets, drafts and AI logs in this workspace.
          </p>
        </div>
        <RangeSelector active={range} />
      </header>

      {data.error ? (
        <DashboardErrorState />
      ) : data.empty ? (
        <EmptyDashboard />
      ) : (
        <>
          <section className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard
              label="Total tickets"
              value={String(tickets.total)}
              detail={`Received in ${DASHBOARD_RANGE_LABELS[range].toLowerCase()}`}
              icon={Inbox}
            />
            <StatCard
              label="Average triage time"
              value={formatTriageDuration(tickets.averageTriageSeconds)}
              detail={`${tickets.triagedCount} triaged ticket(s)`}
              icon={Timer}
            />
            <StatCard
              label="Awaiting triage"
              value={String(triage.awaiting)}
              detail="Tickets without a completed triage"
              icon={Clock3}
              tone={triage.awaiting > 0 ? "warn" : "default"}
            />
            <StatCard
              label="Human review"
              value={String(triage.humanReview)}
              detail="Flagged by the triage engine"
              icon={ShieldAlert}
              tone={triage.humanReview > 0 ? "warn" : "default"}
            />
            <StatCard
              label="Approved without edits"
              value={
                drafts.unchangedPercent === null
                  ? "—"
                  : `${drafts.unchangedPercent}%`
              }
              detail={`${drafts.unchanged} of ${drafts.approved} approved draft(s) unchanged`}
              icon={CheckCircle2}
            />
          </section>

          <section className="mt-5">
            <VolumeChart
              buckets={tickets.volume.buckets}
              granularity={tickets.volume.granularity}
            />
          </section>

          <section className="mt-5 grid gap-4 lg:grid-cols-3">
            <BreakdownList
              title="Category breakdown"
              description="Effective category (agent corrections applied)."
              entries={tickets.byCategory}
              tone="category"
            />
            <BreakdownList
              title="Urgency breakdown"
              description="Effective urgency, using the project urgency colours."
              entries={tickets.byUrgency}
              tone="urgency"
            />
            <BreakdownList
              title="Team breakdown"
              description="Owning team assigned by triage."
              entries={tickets.byTeam}
              tone="team"
            />
          </section>

          <section className="mt-5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Recent AI activity
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Metadata only — no ticket content or credentials are shown.
                </p>
              </div>
              <Badge variant="neutral">{data.aiCalls.length} recent call(s)</Badge>
            </header>
            {data.aiCalls.length === 0 ? (
              <p className="px-4 py-8 text-sm text-slate-500">
                No AI calls recorded in this range.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                      <th scope="col" className="px-4 py-2 font-medium">Operation</th>
                      <th scope="col" className="px-3 py-2 font-medium">Ticket</th>
                      <th scope="col" className="px-3 py-2 font-medium">Model</th>
                      <th scope="col" className="px-3 py-2 font-medium">Status</th>
                      <th scope="col" className="px-3 py-2 font-medium">Latency</th>
                      <th scope="col" className="px-4 py-2 font-medium">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.aiCalls.map((call) => (
                      <tr
                        key={call.id}
                        className="border-b border-slate-100 last:border-0"
                      >
                        <td className="px-4 py-2.5 text-slate-700">
                          {call.operation === "reply_draft"
                            ? "Reply draft"
                            : "Triage"}
                        </td>
                        <td className="max-w-[260px] truncate px-3 py-2.5 text-slate-600">
                          {call.ticket_subject ?? "—"}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {call.provider} / {call.model}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              call.status === "success"
                                ? "low"
                                : call.status === "invalid_response"
                                  ? "medium"
                                  : "critical"
                            }
                          >
                            {call.status.replaceAll("_", " ")}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-600">
                          {call.latency_ms} ms
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                          {formatWaitingTime(call.created_at, nowMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1200px] px-8 py-7 text-sm text-slate-500">
          Loading dashboard...
        </div>
      }
    >
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}
