export interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
}

/** Minimal env shape so functions can be unit-tested without a full ProcessEnv. */
export type EnvLike = Record<string, string | undefined>;

export function getSupabaseEnv(): SupabaseEnvConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseEnv() !== null;
}

/**
 * Public signup is disabled by default (especially in production) and must be
 * explicitly opted in via NEXT_PUBLIC_ENABLE_PUBLIC_SIGNUP="true".
 */
export function isPublicSignupEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_PUBLIC_SIGNUP?.trim().toLowerCase() === "true";
}

export const MISSING_SUPABASE_ENV_MESSAGE =
  "Supabase environment variables are not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local (see .env.example).";
