import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { processTicketIntake } from "@/lib/ticket-intake";
import { createTriageRuntime, executeTriage } from "@/lib/triage/service";
import { buildTicketTriageUpdate } from "@/lib/triage/persist";

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Bad Request",
        message: "Request body must be valid JSON.",
      },
      { status: 400 }
    );
  }

  const result = await processTicketIntake(rawBody, {
    isConfigured: isSupabaseConfigured,
    getUserAndWorkspace: async () => {
      const supabase = await createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        return null;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("workspace_id")
        .eq("id", user.id)
        .maybeSingle<{ workspace_id: string }>();

      if (profileError || !profile) {
        return null;
      }

      return {
        userId: user.id,
        workspaceId: profile.workspace_id,
      };
    },
    insertTicket: async (payload) => {
      const supabase = await createClient();
      const { data, error } = await supabase
        .from("tickets")
        .insert(payload)
        .select(
          "id, workspace_id, subject, body, sender, received_at, source, status, created_by, created_at, updated_at"
        )
        .single();

      if (error) {
        return { data: null, error: error.message };
      }

      return { data, error: null };
    },
    triage: {
      execute: async ({ subject, body }) => {
        // Provider keys are read from the server environment only.
        const runtime = createTriageRuntime();
        return executeTriage({ subject, body }, runtime);
      },
      persist: async ({ ticketId, workspaceId, execution }) => {
        const supabase = await createClient();
        const update = buildTicketTriageUpdate(execution);

        // Workspace filter is defence in depth on top of RLS; `.select()`
        // distinguishes "updated" from "no row matched".
        const { data, error } = await supabase
          .from("tickets")
          .update(update)
          .eq("id", ticketId)
          .eq("workspace_id", workspaceId)
          .select("id");

        if (error) {
          return { error: error.message };
        }

        if (!data || data.length === 0) {
          return { error: "Triage update matched no ticket." };
        }

        return { error: null };
      },
      log: async (entry) => {
        const supabase = await createClient();
        const { error } = await supabase.from("ai_call_logs").insert(entry);
        return { error: error ? error.message : null };
      },
    },
  });

  return NextResponse.json(result.body, { status: result.status });
}
