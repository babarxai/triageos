/**
 * The ticket lifecycle that already exists in the database
 * (`tickets.status` check constraint). Phase 3 only *displays* it: no state
 * transitions and no approve/reject actions are introduced.
 */
export const TICKET_STATUSES = [
  "awaiting_triage",
  "triaged",
  "in_review",
  "approved",
  "closed",
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_LIFECYCLE: ReadonlyArray<{
  value: TicketStatus;
  label: string;
  description: string;
}> = [
  {
    value: "awaiting_triage",
    label: "Awaiting triage",
    description: "Ticket saved; no AI classification yet",
  },
  {
    value: "triaged",
    label: "Triaged",
    description: "Classified by AI",
  },
  {
    value: "in_review",
    label: "In review",
    description: "Flagged for a human decision",
  },
  {
    value: "approved",
    label: "Approved",
    description: "Reviewed and approved",
  },
  {
    value: "closed",
    label: "Closed",
    description: "No further action",
  },
];

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  awaiting_triage: "Awaiting triage",
  triaged: "Triaged",
  in_review: "In review",
  approved: "Approved",
  closed: "Closed",
};

const STATUS_INDEX = new Map<string, number>(
  TICKET_LIFECYCLE.map((step, index) => [step.value, index])
);

export function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === "string" && STATUS_INDEX.has(value);
}

export function ticketStatusIndex(status: string): number {
  return STATUS_INDEX.get(status) ?? 0;
}

export type StepState = "complete" | "current" | "upcoming";

/** Steps before the current one are complete; unknown statuses show as step 1. */
export function stepStateFor(status: string, index: number): StepState {
  const current = ticketStatusIndex(status);
  if (index < current) return "complete";
  if (index === current) return "current";
  return "upcoming";
}
