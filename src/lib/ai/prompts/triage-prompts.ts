import type { TriagePromptVersion } from "@/lib/prompt-versions";
import {
  buildTriageUserMessage as buildV1UserMessage,
  getTriageSystemPrompt as getV1SystemPrompt,
  TRIAGE_PROMPT_VERSION as V1_VERSION,
  TRIAGE_SYSTEM_PROMPT as V1_SYSTEM_PROMPT,
} from "./triage-v1";
import {
  buildTriageUserMessage as buildV2UserMessage,
  getTriageSystemPrompt as getV2SystemPrompt,
  TRIAGE_PROMPT_VERSION as V2_VERSION,
  TRIAGE_SYSTEM_PROMPT as V2_SYSTEM_PROMPT,
} from "./triage-v2";
import {
  buildTriageUserMessage as buildV3UserMessage,
  getTriageSystemPrompt as getV3SystemPrompt,
  TRIAGE_PROMPT_VERSION as V3_VERSION,
  TRIAGE_SYSTEM_PROMPT as V3_SYSTEM_PROMPT,
} from "./triage-v3";

export interface TriagePromptDefinition {
  version: TriagePromptVersion;
  systemPrompt: string;
  buildUserMessage: (ticket: { subject: string; body: string }) => string;
  getSystemPrompt: (attempt: number) => string;
}

const V1_DEFINITION: TriagePromptDefinition = {
  version: V1_VERSION,
  systemPrompt: V1_SYSTEM_PROMPT,
  buildUserMessage: buildV1UserMessage,
  getSystemPrompt: getV1SystemPrompt,
};

const V2_DEFINITION: TriagePromptDefinition = {
  version: V2_VERSION,
  systemPrompt: V2_SYSTEM_PROMPT,
  buildUserMessage: buildV2UserMessage,
  getSystemPrompt: getV2SystemPrompt,
};

const V3_DEFINITION: TriagePromptDefinition = {
  version: V3_VERSION,
  systemPrompt: V3_SYSTEM_PROMPT,
  buildUserMessage: buildV3UserMessage,
  getSystemPrompt: getV3SystemPrompt,
};

const DEFINITIONS: Record<TriagePromptVersion, TriagePromptDefinition> = {
  v1: V1_DEFINITION,
  v2: V2_DEFINITION,
  v3: V3_DEFINITION,
};

/**
 * Resolves a prompt version to its text and message builders.
 *
 * The runtime path passes no version and therefore stays on v1. Evaluation runs
 * may select v2 or v3 explicitly; nothing falls back silently to another
 * version.
 */
export function getTriagePromptDefinition(
  version: TriagePromptVersion
): TriagePromptDefinition {
  return DEFINITIONS[version];
}
