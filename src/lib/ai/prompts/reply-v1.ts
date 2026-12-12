import type { PromptMessages } from "@/lib/ai/types";
import type { RetrievedDocument } from "@/lib/knowledge/retrieval";

export const REPLY_PROMPT_VERSION = "reply-v1";

export interface ReplyPromptInput {
  subject: string;
  body: string;
  sender: string;
  category: string | null;
  urgency: string | null;
  team: string | null;
  knowledgeDocuments: ReadonlyArray<RetrievedDocument>;
}

const SYSTEM_PROMPT = `You are TriageOS Copilot, a customer-support reply assistant.
Write a customer reply draft strictly grounded in the supplied company Knowledge Base documents.

CRITICAL RULES:
1. Answer ONLY using facts explicitly present in the supplied Knowledge Base documents.
2. NEVER invent prices, refund amounts, dates, timelines, SLA guarantees, URLs, or policies.
3. NEVER claim or pretend that an action (refund, cancellation, password reset, account change) has already been completed.
4. If the supplied Knowledge Base documents do not answer the customer's question, set "grounded": false, list what is missing in "missing_information", and write a polite, concise clarification or holding draft that acknowledges the customer's issue and asks for any needed details or states that a support specialist will follow up—without inventing any policy or promise.
5. Preserve the customer's original issue and match the customer's language when practical.
6. Use a professional, concise, helpful customer-support tone.
7. In "used_source_ids", include ONLY the exact UUIDs from the supplied Knowledge Base documents that you actually relied on.

Respond with a single JSON object matching this exact schema and nothing else:
{
  "reply_draft": "string",
  "grounded": boolean,
  "reason": "string (<= 400 chars)",
  "used_source_ids": ["uuid"],
  "missing_information": ["string"]
}`;

export function buildReplyPromptV1(input: ReplyPromptInput): PromptMessages {
  const knowledgeSection =
    input.knowledgeDocuments.length === 0
      ? "NO RELEVANT KNOWLEDGE DOCUMENTS AVAILABLE FOR THIS TICKET."
      : input.knowledgeDocuments
          .map(
            (doc) =>
              `[Document ID: ${doc.id}]\nTitle: ${doc.title}\nType: ${doc.document_type.toUpperCase()}\nTags: ${doc.tags.join(", ") || "none"}\nContent:\n${doc.content}`
          )
          .join("\n\n---\n\n");

  const user = [
    "TICKET METADATA:",
    `Sender: ${input.sender}`,
    `Category: ${input.category ?? "unclassified"}`,
    `Urgency: ${input.urgency ?? "unclassified"}`,
    `Team: ${input.team ?? "unassigned"}`,
    "",
    "TICKET SUBJECT:",
    input.subject.trim(),
    "",
    "CUSTOMER MESSAGE:",
    input.body.trim(),
    "",
    "SUPPLIED COMPANY KNOWLEDGE BASE:",
    knowledgeSection,
  ].join("\n");

  return {
    system: SYSTEM_PROMPT,
    user,
  };
}
