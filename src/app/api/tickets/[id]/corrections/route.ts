import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { isUuid } from "@/lib/validations/correction";
import { resolveCorrections } from "@/lib/corrections";

interface CorrectionRouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Appends agent category/urgency corrections.
 *
 * The AI prediction is never updated: corrections go to
 * `public.ticket_corrections`, and `ticket_queue_view` derives the effective
 * value. Workspace membership is enforced by RLS and re-checked here, and the
 * role is verified server-side before any write.
 */
export async function POST(request: Request, context: CorrectionRouteContext) {
  const { id } = await context.params;

  if (!isUuid(id)) {
    return NextResponse.json(
      { ok: false, message: "Invalid ticket id." },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, message: "Supabase is not configured." },
      { status: 503 }
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  const supabase = await createClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json(
      { ok: false, message: "You must be signed in to change a ticket." },
      { status: 401 }
    );
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("workspace_id, role")
    .eq("id", user.id)
    .maybeSingle<{ workspace_id: string; role: string }>();

  if (profileError || !profile) {
    return NextResponse.json(
      { ok: false, message: "No workspace profile is available for this account." },
      { status: 403 }
    );
  }

  // RLS already scopes this read; a ticket outside the workspace is "not found".
  const { data: ticket, error: ticketError } = await supabase
    .from("ticket_queue_view")
    .select(
      "id, workspace_id, ai_category, ai_urgency, effective_category, effective_urgency"
    )
    .eq("id", id)
    .maybeSingle<{
      id: string;
      workspace_id: string;
      ai_category: string | null;
      ai_urgency: string | null;
      effective_category: string | null;
      effective_urgency: string | null;
    }>();

  if (ticketError || !ticket) {
    return NextResponse.json(
      { ok: false, message: "Ticket not found." },
      { status: 404 }
    );
  }

  const resolution = resolveCorrections({
    ticket: {
      id: ticket.id,
      workspaceId: ticket.workspace_id,
      aiCategory: ticket.ai_category,
      aiUrgency: ticket.ai_urgency,
      effectiveCategory: ticket.effective_category,
      effectiveUrgency: ticket.effective_urgency,
    },
    actor: {
      userId: user.id,
      workspaceId: profile.workspace_id,
      role: profile.role,
    },
    payload,
  });

  if (!resolution.ok) {
    return NextResponse.json(
      { ok: false, message: resolution.message },
      { status: resolution.status }
    );
  }

  if (resolution.rows.length === 0) {
    return NextResponse.json({
      ok: true,
      saved: 0,
      message: "No changes to save.",
    });
  }

  const { data: inserted, error: insertError } = await supabase
    .from("ticket_corrections")
    .insert(resolution.rows)
    .select("id, field, original_value, corrected_value, created_at");

  if (insertError || !inserted) {
    return NextResponse.json(
      { ok: false, message: "The correction could not be saved. Try again." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    saved: inserted.length,
    message:
      inserted.length === 1
        ? "Correction saved. The AI prediction is unchanged."
        : "Corrections saved. The AI predictions are unchanged.",
    corrections: inserted,
  });
}
