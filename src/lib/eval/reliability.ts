/**
 * Evaluation-only reliability helpers.
 *
 * These keep benchmark runs inside the provider's per-minute quota without
 * touching production triage: the triage engine still fails a rate-limited call
 * immediately, and nothing here is imported by runtime ticket intake.
 *
 * The module is intentionally free of React and Supabase imports so the pacing,
 * sequencing and duplicate-protection rules can be unit tested directly.
 */

/** Default pause between two step requests (5 provider calls each). */
export const DEFAULT_EVAL_STEP_DELAY_MS = 20_000;

/** Upper bound so a misconfigured delay cannot park a run for an hour. */
export const MAX_EVAL_STEP_DELAY_MS = 180_000;

/** The one provider error code that means "quota, not model output". */
export const RATE_LIMIT_ERROR_CODE = "rate_limited";

/**
 * Resolve the configurable inter-step delay.
 *
 * Accepts a number (tests/props) or a string (environment variables). Invalid,
 * negative or absent values fall back to the 20-second default; valid values are
 * clamped to a safe range.
 */
export function resolveEvalStepDelayMs(value?: unknown): number {
  if (value === null || value === undefined) {
    return DEFAULT_EVAL_STEP_DELAY_MS;
  }

  const raw =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value.trim())
        : Number.NaN;

  if (!Number.isFinite(raw)) {
    return DEFAULT_EVAL_STEP_DELAY_MS;
  }

  return Math.min(
    MAX_EVAL_STEP_DELAY_MS,
    Math.max(0, Math.floor(raw as number))
  );
}

export function isRateLimitedErrorCode(
  code: string | null | undefined
): boolean {
  return code === RATE_LIMIT_ERROR_CODE;
}

export interface EvalBatchOutcome {
  status: "success" | "failed";
  errorCode: string | null;
}

export interface EvalBatchSummary {
  total: number;
  successes: number;
  rateLimited: number;
  otherFailures: number;
  /** True when this batch must stop the run instead of completing it. */
  blockedByRateLimit: boolean;
}

/** Count one batch's outcomes, separating quota rejections from model failures. */
export function summarizeEvalBatch(
  outcomes: ReadonlyArray<EvalBatchOutcome>
): EvalBatchSummary {
  let successes = 0;
  let rateLimited = 0;

  for (const outcome of outcomes) {
    if (outcome.status === "success") {
      successes += 1;
    } else if (isRateLimitedErrorCode(outcome.errorCode)) {
      rateLimited += 1;
    }
  }

  return {
    total: outcomes.length,
    successes,
    rateLimited,
    otherFailures: outcomes.length - successes - rateLimited,
    blockedByRateLimit: rateLimited > 0,
  };
}

/**
 * Items that still need a prediction.
 *
 * `doneIds` comes from stored predictions, so repeating or resuming a step can
 * never send the same dataset item to the provider twice.
 */
export function selectPendingItems<T extends { id: string }>(
  items: ReadonlyArray<T>,
  doneIds: ReadonlySet<string>
): T[] {
  return items.filter((item) => !doneIds.has(item.id));
}

/** Postgres unique-violation code, produced by the one-prediction-per-item key. */
export function isDuplicatePredictionError(
  error: { code?: string | null } | null | undefined
): boolean {
  return error?.code === "23505";
}

/**
 * In-memory guard that allows at most one evaluation loop per run id.
 *
 * A browser tab that is already advancing a run cannot start a second loop, and
 * two panel actions cannot interleave provider calls. The database's unique
 * `run_item_id` constraint remains the hard backstop across tabs.
 */
export class EvalRunLock {
  private readonly active = new Set<string>();

  tryAcquire(runId: string): boolean {
    if (!runId || this.active.has(runId)) {
      return false;
    }
    this.active.add(runId);
    return true;
  }

  release(runId: string): void {
    this.active.delete(runId);
  }

  isActive(runId: string): boolean {
    return this.active.has(runId);
  }

  activeRunIds(): string[] {
    return [...this.active];
  }
}

export interface EvalStepOutcome {
  ok: boolean;
  status: "running" | "completed" | "failed";
  processed: number;
  total: number;
  done: boolean;
  /** Provider calls rejected with HTTP 429 in this batch. */
  rateLimited: number;
  message: string | null;
}

export type EvalLoopPhase = "running" | "waiting";

export interface EvalLoopProgress {
  processed: number;
  total: number;
  phase: EvalLoopPhase;
}

export interface RunEvalLoopOptions {
  initialProcessed: number;
  total: number;
  /** Pause between step requests; defaults to 20 s. */
  delayMs?: number;
  step: (processed: number) => Promise<EvalStepOutcome>;
  wait?: (ms: number) => Promise<void>;
  onProgress?: (progress: EvalLoopProgress) => void;
  /** Called with the delay just before the loop pauses. */
  onWaiting?: (delayMs: number) => void;
  maxAttempts?: number;
  /** Cooperative interruption (unmount, navigation). */
  isAborted?: () => boolean;
}

export interface EvalLoopResult {
  status: "completed" | "failed";
  processed: number;
  total: number;
  rateLimited: number;
  attempts: number;
  message: string | null;
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampCount(value: number, total: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(total, Math.max(0, Math.floor(value)));
}

/**
 * Advance a run with strictly sequential step requests.
 *
 * Rules:
 * - one request in flight at a time (the next starts only after the previous
 *   resolved and the pacing delay elapsed);
 * - the delay is applied *between* batches, never before the first one;
 * - a rate-limited batch ends the loop immediately with the 429 count, so the
 *   caller can mark the run failed instead of reporting a benchmark;
 * - a step that makes no progress ends the loop instead of spinning.
 */
export async function runEvalLoop(
  options: RunEvalLoopOptions
): Promise<EvalLoopResult> {
  const total = Math.max(0, Math.floor(options.total));
  let processed = clampCount(options.initialProcessed, total);
  const delayMs = resolveEvalStepDelayMs(options.delayMs);
  const wait = options.wait ?? defaultWait;
  const maxAttempts =
    options.maxAttempts ?? Math.max(1, Math.ceil(total / 1) + 5);

  let attempts = 0;
  let rateLimited = 0;

  if (total === 0 || processed >= total) {
    return {
      status: "completed",
      processed,
      total,
      rateLimited,
      attempts,
      message: null,
    };
  }

  while (processed < total) {
    if (options.isAborted?.()) {
      return {
        status: "failed",
        processed,
        total,
        rateLimited,
        attempts,
        message: "The evaluation was interrupted before it finished.",
      };
    }

    attempts += 1;
    if (attempts > maxAttempts) {
      return {
        status: "failed",
        processed,
        total,
        rateLimited,
        attempts,
        message: "The evaluation stopped making progress.",
      };
    }

    options.onProgress?.({ processed, total, phase: "running" });
    const outcome = await options.step(processed);

    rateLimited += Math.max(0, Math.floor(outcome.rateLimited || 0));

    if (!outcome.ok) {
      return {
        status: "failed",
        processed,
        total,
        rateLimited,
        attempts,
        message: outcome.message ?? "The evaluation batch failed.",
      };
    }

    const next = Math.max(processed, clampCount(outcome.processed, total));
    const stalled = next <= processed && outcome.done !== true;
    processed = next;

    if (outcome.status === "failed" || outcome.rateLimited > 0) {
      return {
        status: "failed",
        processed,
        total,
        rateLimited,
        attempts,
        message: outcome.message,
      };
    }

    if (stalled) {
      return {
        status: "failed",
        processed,
        total,
        rateLimited,
        attempts,
        message: "The evaluation stopped making progress.",
      };
    }

    if (outcome.done) {
      return {
        status: "completed",
        processed,
        total,
        rateLimited,
        attempts,
        message: null,
      };
    }

    options.onProgress?.({ processed, total, phase: "waiting" });
    if (delayMs > 0) {
      options.onWaiting?.(delayMs);
      await wait(delayMs);
    }
  }

  return {
    status: "completed",
    processed,
    total,
    rateLimited,
    attempts,
    message: null,
  };
}
