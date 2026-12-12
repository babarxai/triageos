export const EVAL_RUN_STATUSES = ["running", "completed", "failed"] as const;
export type EvalRunStatus = (typeof EVAL_RUN_STATUSES)[number];

export const EVAL_ROLES = ["agent", "lead"] as const;

/** How many dataset tickets one step request evaluates. Bounded for timeouts. */
export const EVAL_BATCH_SIZE = 5;

export function isEvalRunStatus(value: unknown): value is EvalRunStatus {
  return (
    typeof value === "string" &&
    (EVAL_RUN_STATUSES as readonly string[]).includes(value)
  );
}

export function isTerminalEvalRunStatus(status: EvalRunStatus): boolean {
  return status === "completed" || status === "failed";
}

/**
 * Terminal runs are immutable. A running run may only become completed or
 * failed; it can never return to running or flip between terminal states.
 */
export function canTransitionEvalRun(
  from: EvalRunStatus,
  to: EvalRunStatus
): boolean {
  if (from === to) return true;
  return from === "running" && (to === "completed" || to === "failed");
}

export interface EvalProgress {
  processed: number;
  total: number;
  remaining: number;
  percent: number;
  done: boolean;
}

export function evaluationProgress(
  processed: number,
  total: number
): EvalProgress {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const safeProcessed = Number.isFinite(processed)
    ? Math.min(safeTotal, Math.max(0, Math.floor(processed)))
    : 0;

  return {
    processed: safeProcessed,
    total: safeTotal,
    remaining: Math.max(0, safeTotal - safeProcessed),
    percent:
      safeTotal === 0 ? 0 : Math.round((safeProcessed / safeTotal) * 100),
    done: safeTotal > 0 && safeProcessed >= safeTotal,
  };
}

export function canRunEvaluations(role: string): boolean {
  return (EVAL_ROLES as readonly string[]).includes(role);
}

/** Defence in depth on top of workspace-scoped RLS. */
export function canAccessEvalWorkspace(
  actorWorkspaceId: string | null | undefined,
  targetWorkspaceId: string | null | undefined
): boolean {
  return Boolean(
    actorWorkspaceId &&
      targetWorkspaceId &&
      actorWorkspaceId === targetWorkspaceId
  );
}

export function formatRunStatus(status: EvalRunStatus | string): string {
  switch (status) {
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    default:
      return status;
  }
}
