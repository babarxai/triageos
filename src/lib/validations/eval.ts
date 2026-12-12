import { z } from "zod";
import {
  TRIAGE_PROMPT_VERSIONS,
  type TriagePromptVersion,
} from "@/lib/prompt-versions";

export const evalPromptVersionSchema = z.enum(TRIAGE_PROMPT_VERSIONS);

export const startEvalRunSchema = z
  .object({
    prompt_version: evalPromptVersionSchema,
  })
  .strict();

export type StartEvalRunInput = z.infer<typeof startEvalRunSchema>;

const MAX_STEP_BATCH = 5;
export const EVAL_MAX_STEP_BATCH = MAX_STEP_BATCH;

export const evalRunStepSchema = z
  .object({
    batch_size: z.number().int().min(1).max(MAX_STEP_BATCH).optional(),
  })
  .strict();

export type EvalRunStepInput = z.infer<typeof evalRunStepSchema>;

export function resolveEvalBatchSize(input?: EvalRunStepInput): number {
  return input?.batch_size ?? MAX_STEP_BATCH;
}

export function isEvalPromptVersion(value: unknown): value is TriagePromptVersion {
  return evalPromptVersionSchema.safeParse(value).success;
}
