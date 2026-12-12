import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface EvalActor {
  userId: string;
  workspaceId: string;
  role: string;
}

export type EvalAuthResult =
  | { ok: true; supabase: SupabaseClient; actor: EvalActor }
  | { ok: false; response: NextResponse };

/**
 * Shared server-side guard for evaluation routes.
 *
 * Mirrors the Knowledge Base / corrections routes: configuration check, real
 * Supabase session, then a profile lookup for workspace and role. RLS remains
 * the outer workspace boundary; the profile check only enables useful 401/403
 * responses and role policy.
 */
export async function authenticateEvalActor(): Promise<EvalAuthResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, message: "Supabase is not configured." },
        { status: 503 }
      ),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, message: "You must be signed in to run evaluations." },
        { status: 401 }
      ),
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("workspace_id, role")
    .eq("id", user.id)
    .maybeSingle<{ workspace_id: string; role: string }>();

  if (profileError || !profile) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, message: "Your workspace profile could not be loaded." },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    supabase,
    actor: {
      userId: user.id,
      workspaceId: profile.workspace_id,
      role: profile.role,
    },
  };
}
