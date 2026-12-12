"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Plus, ShieldAlert } from "lucide-react";
import { createTicketSchema } from "@/lib/validations/ticket";
import {
  TRIAGE_CATEGORY_LABELS,
  TRIAGE_TEAM_LABELS,
  TRIAGE_URGENCY_LABELS,
  type TriageCategory,
  type TriageTeam,
  type TriageUrgency,
} from "@/lib/validations/triage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface TriageSummary {
  status: "triaged" | "needs_human_review" | "failed";
  category: string | null;
  urgency: string | null;
  team: string | null;
  confidence: number | null;
  reason: string | null;
  needsHumanCheck: boolean;
  message: string;
}

interface TicketResult {
  ticketId: string;
  triage: TriageSummary | null;
}

function getDefaultLocalDateTime(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

function categoryLabel(value: string | null): string {
  if (!value) return "—";
  return TRIAGE_CATEGORY_LABELS[value as TriageCategory] ?? value;
}

function urgencyLabel(value: string | null): string {
  if (!value) return "—";
  return TRIAGE_URGENCY_LABELS[value as TriageUrgency] ?? value;
}

function teamLabel(value: string | null): string {
  if (!value) return "—";
  return TRIAGE_TEAM_LABELS[value as TriageTeam] ?? value;
}

function urgencyVariant(
  value: string | null
): "neutral" | "low" | "medium" | "high" | "critical" {
  return value === "low" || value === "medium" || value === "high" || value === "critical"
    ? value
    : "neutral";
}

function statusLabel(triage: TriageSummary): string {
  if (triage.status === "triaged") return "Triaged";
  if (triage.status === "needs_human_review") return "Needs human review";
  return "Triage failed";
}

function statusVariant(
  triage: TriageSummary
): "neutral" | "blue" | "critical" | "high" | "medium" | "low" {
  if (triage.status === "triaged") return "blue";
  if (triage.status === "needs_human_review") return "medium";
  return "critical";
}

function ConfidenceValue({ value }: { value: number | null }) {
  if (value === null) {
    return <span className="text-slate-400">—</span>;
  }
  return <span className="tabular-nums">{Math.round(value * 100)}%</span>;
}

export function CreateTicketForm() {
  const router = useRouter();
  const [subject, setSubject] = React.useState("");
  const [sender, setSender] = React.useState("");
  // Intentionally empty during render: reading the current time here would run
  // `Date.now()` inside the prerender of /queue (Cache Components rejects it)
  // and would also produce the server's timezone instead of the user's. The
  // default is filled in on the client after hydration.
  const [receivedAt, setReceivedAt] = React.useState("");
  const [body, setBody] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<
    Partial<Record<"subject" | "sender" | "receivedAt" | "body", string>>
  >({});
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(
    null
  );
  const [result, setResult] = React.useState<TicketResult | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Client-only: sets the "now" default after hydration so prerendering and
  // hydration never observe an unstable value. A server-computed default would
  // use the server's timezone (UTC in production) and break the datetime input.
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time post-hydration init, not a derived-state cascade
    setReceivedAt((current) => current || getDefaultLocalDateTime());
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setResult(null);
    setFieldErrors({});

    const parsed = createTicketSchema.safeParse({
      subject,
      sender,
      receivedAt,
      body,
    });

    if (!parsed.success) {
      const errors = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        subject: errors.subject?.[0],
        sender: errors.sender?.[0],
        receivedAt: errors.receivedAt?.[0],
        body: errors.body?.[0],
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/tickets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(parsed.data),
      });

      const payload = (await response.json()) as {
        message?: string;
        details?: Partial<
          Record<"subject" | "sender" | "receivedAt" | "body", string[]>
        >;
        ticket?: { id?: string };
        triage?: TriageSummary | null;
      };

      if (!response.ok) {
        if (payload.details) {
          setFieldErrors({
            subject: payload.details.subject?.[0],
            sender: payload.details.sender?.[0],
            receivedAt: payload.details.receivedAt?.[0],
            body: payload.details.body?.[0],
          });
        }
        setErrorMessage(
          payload.message ?? "Unable to create ticket. Please try again."
        );
        return;
      }

      setSubject("");
      setSender("");
      setBody("");
      setReceivedAt(getDefaultLocalDateTime());
      setSuccessMessage(
        payload.message ?? "Ticket created with status awaiting_triage."
      );
      setResult(
        payload.ticket?.id
          ? {
              ticketId: payload.ticket.id,
              triage: payload.triage ?? null,
            }
          : null
      );
      router.refresh();
    } catch {
      setErrorMessage("Network error while submitting ticket.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-5"
    >
      <div className="border-b border-slate-100 pb-4">
        <h2 className="text-base font-semibold text-slate-900">
          Create Support Ticket
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Submit a ticket into the workspace intake queue and receive an AI
          triage classification.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="ticket-subject">Subject</Label>
          <Input
            id="ticket-subject"
            name="subject"
            placeholder="e.g., Payment failed during checkout"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            hasError={Boolean(fieldErrors.subject)}
            disabled={isSubmitting}
            required
          />
          {fieldErrors.subject && (
            <p className="text-xs text-red-600">{fieldErrors.subject}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ticket-sender">Sender Email</Label>
          <Input
            id="ticket-sender"
            name="sender"
            type="email"
            placeholder="customer@company.com"
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            hasError={Boolean(fieldErrors.sender)}
            disabled={isSubmitting}
            required
          />
          {fieldErrors.sender && (
            <p className="text-xs text-red-600">{fieldErrors.sender}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ticket-received-at">Received Time</Label>
          <Input
            id="ticket-received-at"
            name="receivedAt"
            type="datetime-local"
            value={receivedAt}
            onChange={(e) => setReceivedAt(e.target.value)}
            hasError={Boolean(fieldErrors.receivedAt)}
            disabled={isSubmitting}
            required
          />
          {fieldErrors.receivedAt && (
            <p className="text-xs text-red-600">{fieldErrors.receivedAt}</p>
          )}
        </div>

        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="ticket-body">Ticket Body</Label>
          <Textarea
            id="ticket-body"
            name="body"
            placeholder="Describe the customer's issue or paste the incoming message..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            hasError={Boolean(fieldErrors.body)}
            disabled={isSubmitting}
            required
          />
          {fieldErrors.body && (
            <p className="text-xs text-red-600">{fieldErrors.body}</p>
          )}
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {result?.triage && (
        <section
          aria-label="AI triage result"
          className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                AI triage
              </p>
              <p className="mt-0.5 font-mono text-xs text-slate-600">
                Ticket {result.ticketId.slice(0, 8)}
              </p>
            </div>
            <Badge variant={statusVariant(result.triage)}>
              {statusLabel(result.triage)}
            </Badge>
          </div>

          {result.triage.needsHumanCheck && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{result.triage.message}</span>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-4">
            <div>
              <dt className="font-medium text-slate-500">Category</dt>
              <dd className="mt-0.5 text-slate-900">
                {categoryLabel(result.triage.category)}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">Urgency</dt>
              <dd className="mt-0.5">
                {result.triage.urgency ? (
                  <Badge variant={urgencyVariant(result.triage.urgency)}>
                    {urgencyLabel(result.triage.urgency)}
                  </Badge>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">Assigned team</dt>
              <dd className="mt-0.5 text-slate-900">
                {teamLabel(result.triage.team)}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">Confidence</dt>
              <dd className="mt-0.5 text-slate-900">
                <ConfidenceValue value={result.triage.confidence} />
              </dd>
            </div>
          </dl>

          {result.triage.reason && (
            <p className="border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-600">
              {result.triage.reason}
            </p>
          )}
        </section>
      )}

      <div className="flex justify-end">
        <Button type="submit" variant="accent" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Triaging Ticket...
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" />
              Create Ticket
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
