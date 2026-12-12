import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { canCorrectTickets } from "@/lib/corrections";
import { knowledgeDocumentCreateSchema } from "@/lib/validations/knowledge";

async function authenticateKnowledgeActor() {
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
        { ok: false, message: "You must be signed in to access the Knowledge Base." },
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
        { ok: false, message: "You are not authorized to manage Knowledge Base documents." },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true as const,
    supabase,
    userId: user.id,
    workspaceId: profile.workspace_id,
    role: profile.role,
  };
}

export async function GET() {
  const auth = await authenticateKnowledgeActor();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from("knowledge_documents")
    .select(
      "id, workspace_id, title, content, document_type, tags, is_active, created_by, updated_by, created_at, updated_at"
    )
    .eq("workspace_id", auth.workspaceId)
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { ok: false, message: "Failed to load Knowledge Base documents." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, documents: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await authenticateKnowledgeActor();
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

  const parsed = knowledgeDocumentCreateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid knowledge document payload.",
      },
      { status: 400 }
    );
  }

  const { data, error } = await auth.supabase
    .from("knowledge_documents")
    .insert({
      workspace_id: auth.workspaceId,
      title: parsed.data.title,
      content: parsed.data.content,
      document_type: parsed.data.document_type,
      tags: parsed.data.tags,
      is_active: parsed.data.is_active,
      created_by: auth.userId,
      updated_by: auth.userId,
    })
    .select(
      "id, workspace_id, title, content, document_type, tags, is_active, created_by, updated_by, created_at, updated_at"
    )
    .single();

  if (error || !data) {
    return NextResponse.json(
      { ok: false, message: "Failed to save knowledge document." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { ok: true, document: data, message: "Knowledge document added." },
    { status: 201 }
  );
}
