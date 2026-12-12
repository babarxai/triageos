import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { canCorrectTickets } from "@/lib/corrections";
import { isUuid } from "@/lib/validations/correction";
import { knowledgeDocumentUpdateSchema } from "@/lib/validations/knowledge";

interface DocumentRouteContext {
  params: Promise<{ id: string }>;
}

async function authenticateForDocument(id: string) {
  if (!isUuid(id)) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { ok: false, message: "Invalid document id." },
        { status: 400 }
      ),
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { ok: false, message: "Supabase is not configured." },
        { status: 503 }
      ),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { ok: false, message: "You must be signed in to modify Knowledge Base documents." },
        { status: 401 }
      ),
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("workspace_id, role")
    .eq("id", user.id)
    .maybeSingle<{ workspace_id: string; role: string }>();

  if (profileError || !profile || !canCorrectTickets(profile.role)) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { ok: false, message: "You are not authorized to modify Knowledge Base documents." },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true as const,
    supabase,
    userId: user.id,
    workspaceId: profile.workspace_id,
  };
}

export async function PATCH(request: Request, context: DocumentRouteContext) {
  const { id } = await context.params;
  const auth = await authenticateForDocument(id);
  if (!auth.ok) return auth.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  const parsed = knowledgeDocumentUpdateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid update payload.",
      },
      { status: 400 }
    );
  }

  const { data: updated, error } = await auth.supabase
    .from("knowledge_documents")
    .update({
      ...parsed.data,
      updated_by: auth.userId,
    })
    .eq("id", id)
    .eq("workspace_id", auth.workspaceId)
    .select(
      "id, workspace_id, title, content, document_type, tags, is_active, created_by, updated_by, created_at, updated_at"
    )
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { ok: false, message: "Failed to update knowledge document." },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { ok: false, message: "Knowledge document not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    document: updated,
    message: "Knowledge document updated.",
  });
}

export async function DELETE(_request: Request, context: DocumentRouteContext) {
  const { id } = await context.params;
  const auth = await authenticateForDocument(id);
  if (!auth.ok) return auth.response;

  const { data: deleted, error } = await auth.supabase
    .from("knowledge_documents")
    .delete()
    .eq("id", id)
    .eq("workspace_id", auth.workspaceId)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { ok: false, message: "Failed to delete knowledge document." },
      { status: 500 }
    );
  }

  if (!deleted) {
    return NextResponse.json(
      { ok: false, message: "Knowledge document not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    message: "Knowledge document deleted.",
  });
}
