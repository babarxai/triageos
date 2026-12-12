import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedSession } from "@/lib/auth";

async function HomeRedirect() {
  // Session presence decides where to go. Profile problems are rendered by the
  // app shell as a terminal state instead of bouncing between / and /login.
  const session = await getAuthenticatedSession();
  redirect(session ? "/queue" : "/login");
  return null;
}

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <HomeRedirect />
    </Suspense>
  );
}
