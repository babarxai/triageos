"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, PencilLine } from "lucide-react";
import {
  TRIAGE_CATEGORIES,
  TRIAGE_CATEGORY_LABELS,
  TRIAGE_URGENCIES,
  TRIAGE_URGENCY_LABELS,
  type TriageUrgency,
} from "@/lib/validations/triage";
import { cn } from "@/lib/utils";

interface CorrectionFormProps {
  ticketId: string;
  aiCategory: string | null;
  aiUrgency: string | null;
  effectiveCategory: string | null;
  effectiveUrgency: string | null;
  canCorrect: boolean;
}

function labelFor<T extends string>(
  labels: Record<T, string>,
  value: string | null
): string {
  return value && value in labels ? labels[value as T] : "—";
}

export function CorrectionForm({
  ticketId,
  aiCategory,
  aiUrgency,
  effectiveCategory,
  effectiveUrgency,
  canCorrect,
}: CorrectionFormProps) {
  const router = useRouter();
  const [category, setCategory] = React.useState(effectiveCategory ?? "");
  const [urgency, setUrgency] = React.useState(effectiveUrgency ?? "");
  const [synced, setSynced] = React.useState({
    category: effectiveCategory,
    urgency: effectiveUrgency,
  });

  // Adopt values after router.refresh() without an effect cascade.
  if (
    synced.category !== effectiveCategory ||
    synced.urgency !== effectiveUrgency
  ) {
    setSynced({ category: effectiveCategory, urgency: effectiveUrgency });
    setCategory(effectiveCategory ?? "");
    setUrgency(effectiveUrgency ?? "");
  }

  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const categoryChanged = category !== (effectiveCategory ?? "");
  const urgencyChanged = urgency !== (effectiveUrgency ?? "");
  const hasChanges = categoryChanged || urgencyChanged;
  const missingPrediction = aiCategory === null || aiUrgency === null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCorrect || !hasChanges || isSaving) return;

    setError(null);
    setSuccess(null);
    setIsSaving(true);

    const payload: Record<string, string> = {};
    if (categoryChanged) payload.category = category;
    if (urgencyChanged) payload.urgency = urgency;

    try {
      const response = await fetch(`/api/tickets/${ticketId}/corrections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; saved?: number }
        | null;

      if (!response.ok || !body?.ok) {
        setError(
          body?.message ?? "The correction could not be saved. Try again."
        );
        return;
      }

      setSuccess(
        body.message ??
          (body.saved
            ? "Correction saved. The AI prediction is unchanged."
            : "No changes to save.")
      );
      router.refresh();
    } catch {
      setError("Network error while saving the correction.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-900">
            Agent correction
          </h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
            Corrections are appended as history. The original AI prediction is
            never overwritten.
          </p>
        </div>
        <PencilLine className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      </div>

      {!canCorrect && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          Your role cannot change ticket classifications.
        </p>
      )}

      {missingPrediction && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          This ticket has no AI classification yet, so there is no original
          prediction to preserve. Correction is unavailable.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3">
        <label className="space-y-1">
          <span className="flex items-baseline justify-between text-[11px] font-medium text-slate-600">
            Category
            {categoryChanged && effectiveCategory && (
              <span className="text-[10px] font-normal text-slate-400">
                AI: {labelFor(TRIAGE_CATEGORY_LABELS, aiCategory)}
              </span>
            )}
          </span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            disabled={!canCorrect || missingPrediction || isSaving}
            className={cn(
              "h-9 w-full cursor-pointer rounded-lg border bg-white px-2.5 text-[13px] text-slate-800 transition-colors focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500",
              categoryChanged ? "border-blue-300" : "border-slate-200"
            )}
          >
            <option value="" disabled>
              Select a category
            </option>
            {TRIAGE_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {TRIAGE_CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="flex items-baseline justify-between text-[11px] font-medium text-slate-600">
            Urgency
            {urgencyChanged && effectiveUrgency && (
              <span className="text-[10px] font-normal text-slate-400">
                AI: {labelFor(TRIAGE_URGENCY_LABELS, aiUrgency)}
              </span>
            )}
          </span>
          <select
            value={urgency}
            onChange={(event) => setUrgency(event.target.value)}
            disabled={!canCorrect || missingPrediction || isSaving}
            className={cn(
              "h-9 w-full cursor-pointer rounded-lg border bg-white px-2.5 text-[13px] text-slate-800 transition-colors focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500",
              urgencyChanged ? "border-blue-300" : "border-slate-200"
            )}
          >
            <option value="" disabled>
              Select an urgency
            </option>
            {TRIAGE_URGENCIES.map((value) => (
              <option key={value} value={value}>
                {TRIAGE_URGENCY_LABELS[value as TriageUrgency]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{success}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <p className="text-[10px] text-slate-400">
          {hasChanges ? "Unsaved changes" : "Showing effective values"}
        </p>
        <button
          type="submit"
          disabled={
            !canCorrect || missingPrediction || !hasChanges || isSaving
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {isSaving ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Saving…
            </>
          ) : (
            "Save correction"
          )}
        </button>
      </div>
    </form>
  );
}
