import { ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  TRIAGE_TONE_CLASSES,
  triageStateFor,
  urgencyTone,
} from "@/lib/queue/display";
import { TRIAGE_URGENCY_LABELS, type TriageUrgency } from "@/lib/validations/triage";
import { cn } from "@/lib/utils";

/** Urgency badge with the project-wide Critical/High/Medium/Low colours. */
export function UrgencyBadge({ value }: { value: string | null | undefined }) {
  const tone = urgencyTone(value);
  const label =
    value && value in TRIAGE_URGENCY_LABELS
      ? TRIAGE_URGENCY_LABELS[value as TriageUrgency]
      : "Unclassified";

  return <Badge variant={tone === "neutral" ? "neutral" : tone}>{label}</Badge>;
}

export function TriageStatusBadge({
  triageStatus,
  needsHumanCheck,
}: {
  triageStatus: string;
  needsHumanCheck: boolean;
}) {
  const state = triageStateFor({
    triage_status: triageStatus,
    needs_human_check: needsHumanCheck,
  });

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
        TRIAGE_TONE_CLASSES[state.tone]
      )}
    >
      {state.needsReview && <ShieldAlert className="h-3 w-3" aria-hidden />}
      {state.label}
    </span>
  );
}

/** Compact inline marker used next to a queue subject. */
export function HumanReviewIndicator({ label = "Human review" }: { label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700"
      title="Flagged for human review"
    >
      <ShieldAlert className="h-3 w-3" aria-hidden />
      {label}
    </span>
  );
}
