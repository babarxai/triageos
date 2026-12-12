import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseEnv, MISSING_SUPABASE_ENV_MESSAGE } from "@/lib/env";

export async function createClient() {
  const env = getSupabaseEnv();
  if (!env) {
    throw new Error(MISSING_SUPABASE_ENV_MESSAGE);
  }

  const cookieStore = await cookies();

  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component where setting cookies is a no-op.
        }
      },
    },
  });
}
