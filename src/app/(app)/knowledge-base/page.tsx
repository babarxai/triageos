import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { getAuthState } from "@/lib/auth";
import { listKnowledgeDocuments } from "@/lib/knowledge/documents";
import { KnowledgeBaseClient } from "@/components/knowledge-base/knowledge-base-client";

async function KnowledgeBaseContent() {
  await io();

  const state = await getAuthState();
  if (state.status === "unauthenticated") {
    redirect("/login");
  }
  if (state.status !== "authenticated") {
    return null;
  }

  const user = state.context;
  const { documents, error } = await listKnowledgeDocuments(user.workspaceId);

  return (
    <KnowledgeBaseClient
      initialDocuments={documents}
      initialError={error}
      workspaceName={user.workspaceName}
    />
  );
}

export default function KnowledgeBasePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1200px] px-8 py-7 text-sm text-slate-500">
          Loading knowledge base...
        </div>
      }
    >
      <KnowledgeBaseContent />
    </Suspense>
  );
}
