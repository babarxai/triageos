"use client";

import * as React from "react";
import { AlertCircle, Loader2, LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { hardNavigate } from "@/lib/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";

interface AccountUnavailableProps {
  email: string;
  reason: "missing" | "query_failed";
}

export function AccountUnavailable({ email, reason }: AccountUnavailableProps) {
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } finally {
      // Full navigation so the server sees the cleared session cookies.
      hardNavigate("/login");
    }
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-white px-6 py-12">
      <div className="w-full max-w-[400px]">
        <div className="flex flex-col items-center text-center mb-6">
          <BrandLogo variant="dark" className="mb-4 h-10 w-10" />
          <h1 className="text-[22px] font-semibold tracking-tight text-slate-950">
            Workspace access not ready
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            You are signed in as {email || "this account"}, but TriageOS could
            not load a workspace profile for it.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="space-y-1.5 leading-relaxed">
            {reason === "missing" ? (
              <>
                <p className="font-medium">No profile row found</p>
                <p className="text-amber-800/90">
                  New accounts get a profile automatically through the
                  <code className="mx-1 rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                    on_auth_user_created
                  </code>
                  trigger. Apply the Supabase migrations in
                  <span className="font-medium"> supabase/migrations</span>, or
                  ask a Support Lead to provision this account.
                </p>
              </>
            ) : (
              <>
                <p className="font-medium">Profile lookup failed</p>
                <p className="text-amber-800/90">
                  The workspace profile could not be read (database or RLS
                  error). Check Supabase status and the profiles RLS policies,
                  then reload this page.
                </p>
              </>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => window.location.reload()}
            className="w-full h-10"
          >
            Retry
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="w-full h-10"
          >
            {isSigningOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
