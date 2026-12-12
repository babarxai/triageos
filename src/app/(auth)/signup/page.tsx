import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedSession } from "@/lib/auth";
import { isPublicSignupEnabled, isSupabaseConfigured } from "@/lib/env";
import { SignupForm } from "@/components/auth/signup-form";

async function SignupGate() {
  const configured = isSupabaseConfigured();
  const signupEnabled = isPublicSignupEnabled();

  if (configured) {
    const session = await getAuthenticatedSession();
    if (session) {
      redirect("/queue");
    }
  }

  return <SignupForm isConfigured={configured} signupEnabled={signupEnabled} />;
}

export default function SignupPage() {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-white px-6 py-12">
      <Suspense fallback={<div className="w-full max-w-[360px]" />}>
        <SignupGate />
      </Suspense>
    </main>
  );
}
