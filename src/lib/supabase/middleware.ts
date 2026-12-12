import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "@/lib/env";
import { resolveAuthRedirect } from "@/lib/auth-routes";

/**
 * Redirect while keeping every cookie Supabase wrote during the session refresh.
 *
 * `supabase.auth.getUser()` refreshes an expired access token and hands the new
 * cookies to the `setAll` callback below. Discarding them on a redirect response
 * leaves the browser holding a refresh token that the Auth server has already
 * rotated, which silently signs the user out (the classic "login worked, then a
 * reload/navigation dropped me back to /login" symptom).
 */
function redirectWithRefreshedCookies(
  request: NextRequest,
  pathname: string,
  response: NextResponse
): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";

  const redirect = NextResponse.redirect(url);
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));

  return redirect;
}

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // The OAuth callback exchanges a PKCE code for a session. It must receive the
  // code-verifier cookie untouched, so no session refresh or redirect logic runs
  // for /auth/* routes.
  if (pathname.startsWith("/auth/")) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({
    request,
  });

  const env = getSupabaseEnv();

  if (!env) {
    const redirectTarget = resolveAuthRedirect(pathname, false);
    if (redirectTarget) {
      return redirectWithRefreshedCookies(request, redirectTarget, response);
    }
    return response;
  }

  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const redirectTarget = resolveAuthRedirect(pathname, Boolean(user));
  if (redirectTarget) {
    return redirectWithRefreshedCookies(request, redirectTarget, response);
  }

  return response;
}
