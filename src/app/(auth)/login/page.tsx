import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedSession } from "@/lib/auth";
import { isPublicSignupEnabled, isSupabaseConfigured } from "@/lib/env";
import { getGoogleProviderStatus } from "@/lib/oauth-provider";
import { LoginForm } from "@/components/auth/login-form";

interface LoginPageProps {
  searchParams: Promise<{ auth_error?: string | string[] }>;
}

async function LoginGate({ searchParams }: LoginPageProps) {
  const configured = isSupabaseConfigured();
  const signupEnabled = isPublicSignupEnabled();

  const params = await searchParams;
  const rawError = params.auth_error;
  const authErrorCode = Array.isArray(rawError) ? rawError[0] : rawError;

  if (configured) {
    // Session-only check: a session without a profile is handled by the app
    // shell, so redirecting here can never create a loop.
    const session = await getAuthenticatedSession();
    if (session) {
      redirect("/queue");
    }
  }

  const googleEnabled = configured ? await getGoogleProviderStatus() : null;

  return (
    <LoginForm
      isConfigured={configured}
      signupEnabled={signupEnabled}
      googleEnabled={googleEnabled}
      authErrorCode={authErrorCode ?? null}
    />
  );
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-white px-6 py-12">
      <Suspense fallback={<div className="w-full max-w-[360px]" />}>
        <LoginGate searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
