import { MISSING_SUPABASE_ENV_MESSAGE } from "@/lib/env";

export const OAUTH_CALLBACK_PATH = "/auth/callback";

export const DEFAULT_POST_AUTH_PATH = "/queue";

export const GOOGLE_SETUP_MESSAGE =
  "Google sign-in is not configured for this Supabase project. Enable the Google provider in Supabase (Authentication -> Providers -> Google) with your Google Client ID and Client Secret, then add the /auth/callback redirect URL. See docs/google-oauth-setup.md.";

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  cancelled:
    "Google sign-in was cancelled. You can try again or sign in with email and password.",
  provider_error:
    "Google sign-in failed before it reached TriageOS. Please try again.",
  missing_code:
    "Google sign-in did not complete. Please try again.",
  exchange_failed:
    "We could not complete Google sign-in. Please try again or use your email and password.",
  unconfigured: MISSING_SUPABASE_ENV_MESSAGE,
};

export function describeAuthError(
  code: string | null | undefined
): string | null {
  if (!code) {
    return null;
  }

  return (
    AUTH_ERROR_MESSAGES[code] ??
    "Sign-in could not be completed. Please try again."
  );
}

/**
 * Maps the errors returned by `supabase.auth.signInWithOAuth()` to a message a
 * human can act on — in particular the "provider is not enabled" case, which is
 * a configuration problem rather than a user error.
 */
export function describeOAuthInitError(message: string): string {
  const lower = message.toLowerCase();

  if (
    lower.includes("provider is not enabled") ||
    lower.includes("unsupported provider") ||
    lower.includes("missing oauth secret") ||
    lower.includes("validation_failed")
  ) {
    return GOOGLE_SETUP_MESSAGE;
  }

  return "Unable to start Google sign-in right now. Please try again.";
}

const AUTH_PATH_PREFIX = "/auth";

/**
 * Accepts only same-origin, absolute-path redirect targets. Rejects protocol
 * relative (`//evil.com`), encoded, backslash, and control-character variants so
 * the OAuth callback can never be used as an open redirect.
 */
export function sanitizeRedirectPath(
  raw: string | null | undefined
): string | null {
  if (!raw) {
    return null;
  }

  let value: string;
  try {
    value = decodeURIComponent(raw).trim();
  } catch {
    return null;
  }

  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }

  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return null;
  }

  const base = "https://triageos.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }

  if (url.origin !== base) {
    return null;
  }

  if (
    url.pathname.startsWith(AUTH_PATH_PREFIX) ||
    url.pathname === "/login" ||
    url.pathname === "/signup"
  ) {
    return null;
  }

  return `${url.pathname}${url.search}`;
}
