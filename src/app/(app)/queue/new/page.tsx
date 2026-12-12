import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getAuthState } from "@/lib/auth";
import { CreateTicketForm } from "@/components/tickets/create-ticket-form";

async function NewTicketContent() {
  await io();

  const state = await getAuthState();
  if (state.status === "unauthenticated") {
    redirect("/login");
  }
  if (state.status !== "authenticated") {
    return null;
  }

  return (
    <div className="mx-auto max-w-3xl px-8 py-7">
      <Link
        href="/queue"
        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800"
      >
        <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
        Back to queue
      </Link>
      <header className="mt-3 border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
          Create Ticket
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Submit a ticket to {state.context.workspaceName}. It is saved before
          the AI runs, so a provider failure never loses the ticket.
        </p>
      </header>
      <div className="mt-5">
        <CreateTicketForm />
      </div>
    </div>
  );
}

export default function NewTicketPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl px-8 py-7 text-sm text-slate-500">
          Loading ticket form...
        </div>
      }
    >
      <NewTicketContent />
    </Suspense>
  );
}
