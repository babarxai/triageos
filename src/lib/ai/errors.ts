/**
 * Stable, client-safe error codes. Raw provider messages and stack traces are
 * never returned to the browser; only these codes are persisted/logged.
 */
export type AiErrorCode =
  | "missing_credentials"
  | "unsupported_provider"
  | "timeout"
  | "rate_limited"
  | "network_error"
  | "provider_error"
  | "invalid_json"
  | "schema_validation_failed";

export class AiProviderError extends Error {
  readonly code: AiErrorCode;
  readonly httpStatus: number | null;

  constructor(code: AiErrorCode, message: string, httpStatus: number | null = null) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function isAiProviderError(error: unknown): error is AiProviderError {
  return error instanceof AiProviderError;
}

/** Map an unknown thrown value to a bounded error code (never leaks details). */
export function toAiErrorCode(error: unknown): AiErrorCode {
  if (isAiProviderError(error)) {
    return error.code;
  }
  return "provider_error";
}

/** Client-safe explanation for a failed triage attempt. */
export function describeTriageFailure(code: AiErrorCode | string | null): string {
  switch (code) {
    case "missing_credentials":
    case "unsupported_provider":
      return "AI triage is not configured on the server (missing provider credentials). The ticket was saved and flagged for human review.";
    case "timeout":
      return "AI triage timed out. The ticket was saved and flagged for human review.";
    case "rate_limited":
      return "The AI provider rate-limited the request. The ticket was saved and flagged for human review.";
    case "network_error":
      return "The AI provider could not be reached. The ticket was saved and flagged for human review.";
    case "invalid_json":
      return "The AI provider returned an unreadable response. The ticket was saved and flagged for human review.";
    case "schema_validation_failed":
      return "The AI classification did not match the required schema. The ticket was saved and flagged for human review.";
    default:
      return "AI triage failed. The ticket was saved and flagged for human review.";
  }
}
