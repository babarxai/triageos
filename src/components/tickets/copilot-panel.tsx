"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { TicketReplyView } from "@/lib/reply/queries";
import { formatDateTime } from "@/lib/queue/display";

interface CopilotPanelProps {
  ticketId: string;
  initialReplies: TicketReplyView[];
  initialError: boolean;
  canManage: boolean;
}

export function CopilotPanel({
  ticketId,
  initialReplies,
  initialError,
  canManage,
}: CopilotPanelProps) {
  const router = useRouter();
  const [replies, setReplies] = React.useState<TicketReplyView[]>(initialReplies);
  const [syncedReplies, setSyncedReplies] =
    React.useState<TicketReplyView[]>(initialReplies);

  if (syncedReplies !== initialReplies) {
    setSyncedReplies(initialReplies);
    setReplies(initialReplies);
  }

  const latest = replies[0] ?? null;

  const [draftText, setDraftText] = React.useState(
    latest ? (latest.final_body ?? latest.draft_body) : ""
  );
  const [syncedReplyId, setSyncedReplyId] = React.useState<string | null>(
    latest?.id ?? null
  );
  const [syncedFinal, setSyncedFinal] = React.useState<string | null>(
    latest?.final_body ?? null
  );

  if (
    (latest?.id ?? null) !== syncedReplyId ||
    (latest?.final_body ?? null) !== syncedFinal
  ) {
    setSyncedReplyId(latest?.id ?? null);
    setSyncedFinal(latest?.final_body ?? null);
    setDraftText(latest ? (latest.final_body ?? latest.draft_body) : "");
  }

  const [isGenerating, setIsGenerating] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isApproving, setIsApproving] = React.useState(false);
  const [isRejecting, setIsRejecting] = React.useState(false);
  const [showOriginalDraft, setShowOriginalDraft] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const busy = isGenerating || isSaving || isApproving || isRejecting;
  const isDraft = latest?.status === "draft";
  const currentStoredText = latest ? (latest.final_body ?? latest.draft_body) : "";
  const isDirty = Boolean(latest && draftText !== currentStoredText);
  const wasEdited = Boolean(
    latest &&
      latest.final_body !== null &&
      latest.final_body !== latest.draft_body
  );

  async function handleGenerate() {
    if (!canManage || busy) return;
    setError(null);
    setNotice(null);
    setIsGenerating(true);

    try {
      const response = await fetch(`/api/tickets/${ticketId}/replies`, {
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        retrievedCount?: number;
      } | null;

      if (!response.ok || !body?.ok) {
        setError(body?.message ?? "Could not generate an AI reply draft.");
        return;
      }

      setNotice(
        body.retrievedCount === 0
          ? "Draft generated with no matching Knowledge Base docs — review carefully."
          : `Draft generated using ${body.retrievedCount} Knowledge Base ${
              body.retrievedCount === 1 ? "source" : "sources"
            }.`
      );
      router.refresh();
    } catch {
      setError("Network error while generating reply draft.");
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleSaveEdit() {
    if (!latest || !isDraft || !canManage || busy) return;
    setError(null);
    setNotice(null);
    setIsSaving(true);

    try {
      const response = await fetch(
        `/api/tickets/${ticketId}/replies/${latest.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ final_body: draftText }),
        }
      );
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;

      if (!response.ok || !body?.ok) {
        setError(body?.message ?? "Could not save reply edit.");
        return;
      }

      setNotice(body.message ?? "Draft edit saved.");
      router.refresh();
    } catch {
      setError("Network error while saving edit.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleApprove() {
    if (!latest || !isDraft || !canManage || busy) return;
    setError(null);
    setNotice(null);
    setIsApproving(true);

    try {
      const response = await fetch(
        `/api/tickets/${ticketId}/replies/${latest.id}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ final_body: draftText }),
        }
      );
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;

      if (!response.ok || !body?.ok) {
        setError(body?.message ?? "Could not approve reply.");
        return;
      }

      setNotice(
        body.message ??
          "Reply approved. External email delivery is not connected in this demo."
      );
      router.refresh();
    } catch {
      setError("Network error while approving reply.");
    } finally {
      setIsApproving(false);
    }
  }

  async function handleReject() {
    if (!latest || !isDraft || !canManage || busy) return;
    setError(null);
    setNotice(null);
    setIsRejecting(true);

    try {
      const response = await fetch(
        `/api/tickets/${ticketId}/replies/${latest.id}/reject`,
        {
          method: "POST",
        }
      );
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;

      if (!response.ok || !body?.ok) {
        setError(body?.message ?? "Could not reject draft.");
        return;
      }

      setNotice(body.message ?? "Draft rejected. Nothing was sent.");
      router.refresh();
    } catch {
      setError("Network error while rejecting draft.");
    } finally {
      setIsRejecting(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="copilot-panel">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[13px] font-semibold text-slate-900">
            AI Reply Copilot
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Grounded in active workspace Knowledge Base docs. Human approval is
            required.
          </p>
        </div>

        <button
          type="button"
          onClick={handleGenerate}
          disabled={!canManage || busy}
          data-testid="generate-reply-btn"
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Drafting…
            </>
          ) : latest ? (
            <>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              Regenerate
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Generate Reply
            </>
          )}
        </button>
      </div>

      {initialError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Reply drafts could not be loaded. Ensure the Phase 4 migration is
            applied.
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {!latest ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center">
          <p className="text-xs font-medium text-slate-700">
            No reply draft yet
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            Click Generate Reply to draft a response using active Knowledge Base
            FAQs and policies.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Status & AI grounding indicators */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="blue">AI-generated draft</Badge>
            <Badge
              variant={latest.grounded ? "low" : "medium"}
              className={
                latest.grounded
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : undefined
              }
            >
              {latest.grounded
                ? "Grounded in Knowledge Base"
                : "Needs human verification"}
            </Badge>
            <Badge
              variant={
                latest.status === "approved"
                  ? "low"
                  : latest.status === "rejected"
                    ? "critical"
                    : "neutral"
              }
              className={
                latest.status === "approved"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : undefined
              }
            >
              {latest.status === "approved"
                ? "Approved"
                : latest.status === "rejected"
                  ? "Rejected"
                  : "Pending approval"}
            </Badge>
          </div>

          {latest.status === "approved" && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-relaxed text-emerald-900">
              <p className="font-semibold">
                Approved by {latest.approved_by_name ?? "Agent"} ·{" "}
                {formatDateTime(latest.approved_at)}
              </p>
              <p className="mt-0.5 text-emerald-800">
                External email delivery is not connected in this demo — no email
                was sent.
              </p>
            </div>
          )}

          {latest.status === "rejected" && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] leading-relaxed text-red-800">
              <p className="font-semibold">
                Rejected by {latest.rejected_by_name ?? "Agent"} ·{" "}
                {formatDateTime(latest.rejected_at)}
              </p>
              <p className="mt-0.5">
                This draft was rejected and nothing was sent. Click Regenerate
                to create a new draft.
              </p>
            </div>
          )}

          {!latest.grounded && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div>
                <p className="font-medium">
                  Insufficient Knowledge Base coverage
                </p>
                {latest.missing_information.length > 0 && (
                  <ul className="mt-1 list-disc pl-4">
                    {latest.missing_information.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {latest.ai_reason && (
            <p className="text-[11px] leading-relaxed text-slate-600">
              <span className="font-medium text-slate-700">AI note:</span>{" "}
              {latest.ai_reason}
            </p>
          )}

          {/* Knowledge sources used */}
          <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
              <BookOpen className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              Knowledge sources used ({latest.sources.length})
            </p>
            {latest.sources.length === 0 ? (
              <p className="mt-1 text-[11px] text-slate-500">
                No Knowledge Base documents were cited for this draft.
              </p>
            ) : (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {latest.sources.map((src) => (
                  <li
                    key={src.id}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700"
                  >
                    <span className="font-medium">{src.title}</span>
                    <span className="text-[10px] uppercase text-slate-400">
                      {src.document_type}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Editable reply textarea */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="copilot-reply-textarea"
                className="text-[11px] font-medium text-slate-700"
              >
                Reply text
              </label>
              {wasEdited && (
                <button
                  type="button"
                  onClick={() => setShowOriginalDraft((prev) => !prev)}
                  className="cursor-pointer text-[10px] font-medium text-blue-700 hover:underline"
                >
                  {showOriginalDraft
                    ? "Hide original AI draft"
                    : "View original AI draft"}
                </button>
              )}
            </div>

            <textarea
              id="copilot-reply-textarea"
              rows={7}
              value={draftText}
              onChange={(event) => setDraftText(event.target.value)}
              disabled={!isDraft || !canManage || busy}
              data-testid="reply-textarea"
              className="w-full rounded-lg border border-slate-200 p-2.5 text-[12.5px] leading-relaxed text-slate-800 focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15 disabled:bg-slate-50 disabled:text-slate-600"
            />

            {showOriginalDraft && wasEdited && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
                <p className="font-semibold text-slate-700">
                  Original AI draft (preserved)
                </p>
                <p className="mt-1 whitespace-pre-wrap">{latest.draft_body}</p>
              </div>
            )}
          </div>

          {/* Workflow action buttons */}
          {isDraft && canManage && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={!isDirty || !draftText.trim() || busy}
                data-testid="save-draft-btn"
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving && <Loader2 className="h-3 w-3 animate-spin" />}
                Save edit
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReject}
                  disabled={busy}
                  data-testid="reject-reply-btn"
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isRejecting ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" aria-hidden />
                  )}
                  Reject
                </button>
                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={!draftText.trim() || busy}
                  data-testid="approve-reply-btn"
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {isApproving ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  )}
                  Approve Reply
                </button>
              </div>
            </div>
          )}

          {/* Previous reply history */}
          {replies.length > 1 && (
            <div className="border-t border-slate-100 pt-3">
              <p className="text-[11px] font-semibold text-slate-700">
                Reply history ({replies.length})
              </p>
              <ul className="mt-2 space-y-1.5">
                {replies.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 text-[11px] text-slate-500"
                  >
                    <span className="capitalize font-medium text-slate-700">
                      {entry.status} · {entry.prompt_version}
                    </span>
                    <span className="tabular-nums">
                      {formatDateTime(
                        entry.approved_at ??
                          entry.rejected_at ??
                          entry.created_at
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
