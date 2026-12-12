import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import {
  DEFAULT_POST_AUTH_PATH,
  sanitizeRedirectPath,
} from "@/lib/oauth";

/**
 * Relative redirects keep the browser on the exact origin it started on.
 *
 * `request.nextUrl` in a route handler is resolved from the server's own origin
 * (e.g. http://localhost:3000) rather than the inbound Host header, so building
 * an absolute URL from it would move the user to a different origin and drop the
 * Supabase PKCE cookies (code verifier) that were scoped to the original host.
 * A relative Location is inherently same-origin and cannot be an open redirect.
 */
function redirectTo(path: string): NextResponse {
  return new NextResponse(null, {
    status: 307,
    headers: { Location: path },
  });
}

function loginRedirect(errorCode: string): NextResponse {
  const query = new URLSearchParams({ auth_error: errorCode }).toString();
  return redirectTo(`/login?${query}`);
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  // Google returns `error`/`error_description` when the user cancels consent or
  // the provider rejects the request.
  const providerError = searchParams.get("error");
  if (providerError) {
    return loginRedirect(
      providerError === "access_denied" ? "cancelled" : "provider_error"
    );
  }

  const code = searchParams.get("code");
  if (!code) {
    return loginRedirect("missing_code");
  }

  if (!isSupabaseConfigured()) {
    return loginRedirect("unconfigured");
  }

  try {
    // Server-side PKCE exchange: the session lands in Supabase auth cookies via
    // the server client, so no tokens ever touch client-side code.
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return loginRedirect("exchange_failed");
    }
  } catch {
    return loginRedirect("exchange_failed");
  }

  return redirectTo(
    sanitizeRedirectPath(searchParams.get("next")) ?? DEFAULT_POST_AUTH_PATH
  );
}
