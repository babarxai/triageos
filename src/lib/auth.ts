import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import {
  formatUserRoleLabel,
  normalizeProfileContext,
  type AuthenticatedUserContext,
  type ProfileRow,
  type UserRole,
} from "@/lib/auth-profile";

export {
  formatUserRoleLabel,
  normalizeProfileContext,
  type AuthenticatedUserContext,
  type ProfileRow,
  type UserRole,
};

export type ProfileUnavailableReason = "missing" | "query_failed";

/**
 * Authentication state kept deliberately separate from profile state.
 *
 * "Has a valid session" and "has a readable profile row" are different facts.
 * Collapsing them into a single nullable value is what makes auth guards
 * redirect in circles: a session without a profile gets bounced from /queue to
 * /login, while the proxy bounces any authenticated session from /login back to
 * /queue.
 */
export type AuthState =
  | { status: "unauthenticated" }
  | {
      status: "profile_unavailable";
      email: string;
      reason: ProfileUnavailableReason;
    }
  | { status: "authenticated"; context: AuthenticatedUserContext };

export function isAuthenticated(
  state: AuthState
): state is { status: "authenticated"; context: AuthenticatedUserContext } {
  return state.status === "authenticated";
}

export interface AuthenticatedSession {
  userId: string;
  email: string;
}

/**
 * Session-only check. Use this for redirect decisions (proxy parity), so a
 * missing profile can never send the user back into an authenticated redirect.
 */
export async function getAuthenticatedSession(): Promise<AuthenticatedSession | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return null;
  }

  return { userId: user.id, email: user.email };
}

export async function getAuthState(): Promise<AuthState> {
  if (!isSupabaseConfigured()) {
    return { status: "unauthenticated" };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user || !user.email) {
    return { status: "unauthenticated" };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, workspace_id, full_name, role, workspaces(name)")
    .eq("id", user.id)
    .maybeSingle<ProfileRow>();

  if (profileError) {
    return {
      status: "profile_unavailable",
      email: user.email,
      reason: "query_failed",
    };
  }

  const context = normalizeProfileContext(user.id, user.email, profile);
  if (!context) {
    return {
      status: "profile_unavailable",
      email: user.email,
      reason: "missing",
    };
  }

  return { status: "authenticated", context };
}

export async function getAuthenticatedUserContext(): Promise<AuthenticatedUserContext | null> {
  const state = await getAuthState();
  return isAuthenticated(state) ? state.context : null;
}
