import { getSupabaseEnv } from "@/lib/env";

/**
 * Reads the public Supabase Auth settings endpoint to know whether the Google
 * provider is enabled before we send the user to it. Without this the browser
 * lands on a raw GoTrue error page ("Unsupported provider: provider is not
 * enabled") with no way back into the app.
 *
 * Returns `null` when the check itself cannot be performed, so the UI can still
 * offer Google sign-in and surface the real error if the attempt fails.
 */
export async function getGoogleProviderStatus(): Promise<boolean | null> {
  const env = getSupabaseEnv();
  if (!env) {
    return null;
  }

  try {
    const response = await fetch(`${env.url}/auth/v1/settings`, {
      headers: { apikey: env.anonKey },
      next: { revalidate: 60 },
    });

    if (!response.ok) {
      return null;
    }

    const settings = (await response.json()) as {
      external?: { google?: boolean };
    };

    return settings.external?.google === true;
  } catch {
    return null;
  }
}
