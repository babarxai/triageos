import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { getAuthState, isAuthenticated } from "@/lib/auth";
import { getAwaitingTriageCount } from "@/lib/tickets";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AccountUnavailable } from "@/components/auth/account-unavailable";

async function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  // Supabase reads the clock while loading a stored session (access-token
  // expiry checks and refresh), and that read happens *after* `cookies()`.
  // With `partialPrefetching`, `cookies()` resolves during runtime
  // prerendering, so that `Date.now()` would run inside a prerender and fail
  // the unstable-value check for every route in this group (/queue, /eval, …).
  // Marking the request-dependent work as IO keeps the read at request time;
  // the surrounding Suspense boundary in AppShellLayout still ships the shell.
  await io();

  const state = await getAuthState();

  // Only a genuine absence of a session may redirect. Redirecting a session
  // that simply lacks a readable profile would bounce forever against the proxy
  // rule that sends authenticated visitors from /login back to /queue.
  if (state.status === "unauthenticated") {
    redirect("/login");
  }

  if (!isAuthenticated(state)) {
    return (
      <AccountUnavailable email={state.email} reason={state.reason} />
    );
  }

  const user = state.context;
  const queueCount = await getAwaitingTriageCount(user.workspaceId);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-white">
      <AppSidebar user={user} queueCount={queueCount} />
      {/* min-w-0 keeps wide tables inside their own scroll container instead of
          stretching the flex child past the viewport. */}
      <main className="min-w-0 flex-1 overflow-y-auto bg-white">{children}</main>
    </div>
  );
}

export default function AppShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<div className="min-h-screen w-full bg-white" />}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}
