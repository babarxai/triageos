"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileUp,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  SearchX,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  collectKnowledgeTags,
  filterKnowledgeDocuments,
  type KnowledgeDocumentRecord,
} from "@/lib/knowledge/shared";
import {
  KNOWLEDGE_DOCUMENT_TYPES,
  KNOWLEDGE_DOCUMENT_TYPE_LABELS,
  parseTagsInput,
  type KnowledgeDocumentType,
  type KnowledgeFilters,
} from "@/lib/validations/knowledge";
import { formatDateTime } from "@/lib/queue/display";
import { cn } from "@/lib/utils";

interface KnowledgeBaseClientProps {
  initialDocuments: KnowledgeDocumentRecord[];
  initialError: boolean;
  workspaceName: string;
}

interface EditorState {
  mode: "create" | "edit";
  id?: string;
  title: string;
  content: string;
  documentType: KnowledgeDocumentType;
  tagsInput: string;
  isActive: boolean;
}

const EMPTY_EDITOR: EditorState = {
  mode: "create",
  title: "",
  content: "",
  documentType: "faq",
  tagsInput: "",
  isActive: true,
};

export function KnowledgeBaseClient({
  initialDocuments,
  initialError,
  workspaceName,
}: KnowledgeBaseClientProps) {
  const router = useRouter();
  const [documents, setDocuments] =
    React.useState<KnowledgeDocumentRecord[]>(initialDocuments);
  const [loadError, setLoadError] = React.useState(initialError);
  const [syncedProps, setSyncedProps] = React.useState({
    documents: initialDocuments,
    error: initialError,
  });

  if (
    syncedProps.documents !== initialDocuments ||
    syncedProps.error !== initialError
  ) {
    setSyncedProps({ documents: initialDocuments, error: initialError });
    setDocuments(initialDocuments);
    setLoadError(initialError);
  }

  const [filters, setFilters] = React.useState<KnowledgeFilters>({
    q: "",
    type: "all",
    tag: "all",
    status: "all",
  });

  const [editor, setEditor] = React.useState<EditorState | null>(null);
  const [deleteTarget, setDeleteTarget] =
    React.useState<KnowledgeDocumentRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [bannerError, setBannerError] = React.useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = React.useState<string | null>(null);
  const [modalError, setModalError] = React.useState<string | null>(null);

  const allTags = React.useMemo(
    () => collectKnowledgeTags(documents),
    [documents]
  );

  const filtered = React.useMemo(
    () => filterKnowledgeDocuments(documents, filters),
    [documents, filters]
  );

  const hasFilters =
    filters.q.trim().length > 0 ||
    filters.type !== "all" ||
    filters.tag !== "all" ||
    filters.status !== "all";

  function openCreate() {
    setModalError(null);
    setEditor({ ...EMPTY_EDITOR });
  }

  function openEdit(doc: KnowledgeDocumentRecord) {
    setModalError(null);
    setEditor({
      mode: "edit",
      id: doc.id,
      title: doc.title,
      content: doc.content,
      documentType: doc.document_type,
      tagsInput: doc.tags.join(", "),
      isActive: doc.is_active,
    });
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !editor) return;

    if (file.size > 200_000) {
      setModalError("File is too large. Upload a .txt or .md file under 200 KB.");
      return;
    }

    try {
      const text = await file.text();
      const baseTitle = file.name.replace(/\.(md|markdown|txt)$/i, "");
      setEditor((prev) =>
        prev
          ? {
              ...prev,
              title: prev.title.trim() ? prev.title : baseTitle,
              content: text.slice(0, 20_000),
            }
          : prev
      );
      setModalError(null);
    } catch {
      setModalError("Could not read the selected file.");
    } finally {
      event.target.value = "";
    }
  }

  async function handleSaveEditor(event: React.FormEvent) {
    event.preventDefault();
    if (!editor || isSubmitting) return;

    setModalError(null);
    setBannerError(null);
    setBannerSuccess(null);
    setIsSubmitting(true);

    const payload = {
      title: editor.title.trim(),
      content: editor.content.trim(),
      document_type: editor.documentType,
      tags: parseTagsInput(editor.tagsInput),
      is_active: editor.isActive,
    };

    try {
      const isCreate = editor.mode === "create";
      const url = isCreate
        ? "/api/knowledge-base"
        : `/api/knowledge-base/${editor.id}`;
      const response = await fetch(url, {
        method: isCreate ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        document?: KnowledgeDocumentRecord;
      } | null;

      if (!response.ok || !body?.ok || !body.document) {
        setModalError(
          body?.message ?? "Could not save the knowledge document."
        );
        return;
      }

      const savedDoc = body.document;
      setDocuments((prev) =>
        isCreate
          ? [savedDoc, ...prev]
          : prev.map((item) => (item.id === savedDoc.id ? savedDoc : item))
      );
      setEditor(null);
      setBannerSuccess(
        isCreate
          ? `Added "${savedDoc.title}" to the Knowledge Base.`
          : `Updated "${savedDoc.title}".`
      );
      router.refresh();
    } catch {
      setModalError("Network error while saving the document.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleToggleActive(doc: KnowledgeDocumentRecord) {
    if (busyId) return;
    setBusyId(doc.id);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const response = await fetch(`/api/knowledge-base/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !doc.is_active }),
      });

      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        document?: KnowledgeDocumentRecord;
      } | null;

      if (!response.ok || !body?.ok || !body.document) {
        setBannerError(
          body?.message ?? "Could not update document status."
        );
        return;
      }

      const updated = body.document;
      setDocuments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setBannerSuccess(
        updated.is_active
          ? `Activated "${updated.title}".`
          : `Deactivated "${updated.title}".`
      );
      router.refresh();
    } catch {
      setBannerError("Network error while updating document status.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || isSubmitting) return;
    setIsSubmitting(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const response = await fetch(`/api/knowledge-base/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;

      if (!response.ok || !body?.ok) {
        setBannerError(body?.message ?? "Could not delete document.");
        setDeleteTarget(null);
        return;
      }

      const deletedTitle = deleteTarget.title;
      setDocuments((prev) =>
        prev.filter((item) => item.id !== deleteTarget.id)
      );
      setDeleteTarget(null);
      setBannerSuccess(`Deleted "${deletedTitle}".`);
      router.refresh();
    } catch {
      setBannerError("Network error while deleting document.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1200px] px-8 py-7">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
            Knowledge Base
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Manage company FAQs and policies used to ground AI customer reply
            drafts in {workspaceName}.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          data-testid="add-knowledge-btn"
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add Knowledge
        </button>
      </header>

      {/* Filter pills & search bar inspired by 08-knowledge-base-jasper.png */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(["all", "faq", "policy"] as const).map((typeOption) => {
            const active = filters.type === typeOption;
            return (
              <button
                key={typeOption}
                type="button"
                onClick={() =>
                  setFilters((prev) => ({ ...prev, type: typeOption }))
                }
                className={cn(
                  "h-8 cursor-pointer rounded-full border px-3 text-xs font-medium transition-colors",
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                )}
              >
                {typeOption === "all"
                  ? "All"
                  : KNOWLEDGE_DOCUMENT_TYPE_LABELS[typeOption]}
              </button>
            );
          })}

          <select
            aria-label="Filter by tag"
            value={filters.tag}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, tag: event.target.value }))
            }
            className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:border-blue-600 focus-visible:outline-none"
          >
            <option value="all">All tags</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={filters.status}
            onChange={(event) =>
              setFilters((prev) => ({
                ...prev,
                status: event.target.value as KnowledgeFilters["status"],
              }))
            }
            className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:border-blue-600 focus-visible:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() =>
                setFilters({ q: "", type: "all", tag: "all", status: "all" })
              }
              className="h-8 cursor-pointer rounded-lg px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              Clear
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-auto">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden
          />
          <input
            type="search"
            value={filters.q}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, q: event.target.value }))
            }
            placeholder="Search title or content…"
            aria-label="Search knowledge documents"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-8 text-[13px] text-slate-900 placeholder:text-slate-400 focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15 sm:w-[280px]"
          />
          {filters.q.length > 0 && (
            <button
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, q: "" }))}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span>{bannerError}</span>
        </div>
      )}

      {bannerSuccess && (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          <span>{bannerSuccess}</span>
        </div>
      )}

      <div className="mt-4">
        {loadError ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-red-200 bg-red-50">
              <AlertCircle className="h-5 w-5 text-red-600" aria-hidden />
            </span>
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              Knowledge Base could not be loaded
            </h2>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
              Ensure the Phase 4 database migration has been applied and refresh
              the page.
            </p>
          </div>
        ) : (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left">
                <caption className="sr-only">
                  Workspace Knowledge Base documents
                </caption>
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80">
                    <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Title
                    </th>
                    <th className="w-[100px] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Type
                    </th>
                    <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Tags
                    </th>
                    <th className="w-[100px] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Status
                    </th>
                    <th className="w-[180px] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Last updated
                    </th>
                    <th className="w-[140px] px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-14 text-center">
                        {hasFilters ? (
                          <div className="flex flex-col items-center">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50">
                              <SearchX
                                className="h-5 w-5 text-slate-400"
                                aria-hidden
                              />
                            </span>
                            <p className="mt-3 text-sm font-semibold text-slate-900">
                              No documents match these filters
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              Try a different search term or clear your filters.
                            </p>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50">
                              <BookOpen
                                className="h-5 w-5 text-slate-400"
                                aria-hidden
                              />
                            </span>
                            <p className="mt-3 text-sm font-semibold text-slate-900">
                              No Knowledge Base documents yet
                            </p>
                            <p className="mt-1 max-w-sm text-xs text-slate-500">
                              Add company FAQs and policies so the AI Copilot can
                              draft grounded replies without inventing details.
                            </p>
                            <button
                              type="button"
                              onClick={openCreate}
                              className="mt-4 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden />
                              Add Knowledge
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filtered.map((doc) => {
                      const busy = busyId === doc.id;
                      return (
                        <tr
                          key={doc.id}
                          data-testid="knowledge-row"
                          className="bg-white transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3">
                            <p className="text-[13.5px] font-medium text-slate-900">
                              {doc.title}
                            </p>
                            <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-slate-500">
                              {doc.content}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={
                                doc.document_type === "policy" ? "blue" : "neutral"
                              }
                            >
                              {KNOWLEDGE_DOCUMENT_TYPE_LABELS[doc.document_type]}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            {doc.tags.length === 0 ? (
                              <span className="text-xs text-slate-400">—</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {doc.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={doc.is_active ? "low" : "neutral"}
                              className={
                                doc.is_active
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : undefined
                              }
                            >
                              {doc.is_active ? "Active" : "Inactive"}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-slate-500">
                            {formatDateTime(doc.updated_at)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEdit(doc)}
                                disabled={busy}
                                aria-label={`Edit ${doc.title}`}
                                title="Edit document"
                                className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(doc)}
                                disabled={busy}
                                aria-label={
                                  doc.is_active
                                    ? `Deactivate ${doc.title}`
                                    : `Activate ${doc.title}`
                                }
                                title={doc.is_active ? "Deactivate" : "Activate"}
                                className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Power className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(doc)}
                                disabled={busy}
                                aria-label={`Delete ${doc.title}`}
                                title="Delete document"
                                className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-500">
              <span>
                Showing {filtered.length} of {documents.length}{" "}
                {documents.length === 1 ? "document" : "documents"}
              </span>
              <span>Only active documents are used for AI reply drafts</span>
            </div>
          </section>
        )}
      </div>

      {/* Add / Edit Document Modal */}
      {editor && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kb-editor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2
                id="kb-editor-title"
                className="text-sm font-semibold text-slate-900"
              >
                {editor.mode === "create"
                  ? "Add Knowledge Document"
                  : "Edit Knowledge Document"}
              </h2>
              <button
                type="button"
                onClick={() => !isSubmitting && setEditor(null)}
                aria-label="Close modal"
                className="cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditor} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_140px]">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-700">
                    Title
                  </span>
                  <input
                    type="text"
                    required
                    value={editor.title}
                    onChange={(event) =>
                      setEditor((prev) =>
                        prev ? { ...prev, title: event.target.value } : prev
                      )
                    }
                    placeholder="e.g. Refund Policy — Annual Plans"
                    className="h-9 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-700">
                    Type
                  </span>
                  <select
                    value={editor.documentType}
                    onChange={(event) =>
                      setEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              documentType: event.target
                                .value as KnowledgeDocumentType,
                            }
                          : prev
                      )
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 focus-visible:border-blue-600 focus-visible:outline-none"
                  >
                    {KNOWLEDGE_DOCUMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {KNOWLEDGE_DOCUMENT_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  Tags (comma-separated)
                </span>
                <input
                  type="text"
                  value={editor.tagsInput}
                  onChange={(event) =>
                    setEditor((prev) =>
                      prev ? { ...prev, tagsInput: event.target.value } : prev
                    )
                  }
                  placeholder="billing, refunds, sla"
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">
                    Content
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                    <FileUp className="h-3.5 w-3.5" aria-hidden />
                    Upload .txt / .md
                    <input
                      type="file"
                      accept=".txt,.md,text/plain,text/markdown"
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
                <textarea
                  required
                  rows={8}
                  value={editor.content}
                  onChange={(event) =>
                    setEditor((prev) =>
                      prev ? { ...prev, content: event.target.value } : prev
                    )
                  }
                  placeholder="Paste FAQ or company policy text here..."
                  className="w-full rounded-lg border border-slate-200 p-3 text-[13px] leading-relaxed text-slate-900 focus-visible:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/15"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={editor.isActive}
                  onChange={(event) =>
                    setEditor((prev) =>
                      prev ? { ...prev, isActive: event.target.checked } : prev
                    )
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Active (available for AI reply grounding)
              </label>

              {modalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  disabled={isSubmitting}
                  className="h-8 cursor-pointer rounded-md border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {isSubmitting && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {editor.mode === "create" ? "Save Document" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kb-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <h2
              id="kb-delete-title"
              className="text-sm font-semibold text-slate-900"
            >
              Delete knowledge document?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Are you sure you want to delete{" "}
              <span className="font-medium text-slate-800">
                {deleteTarget.title}
              </span>
              ? Existing reply drafts that referenced it will keep their
              recorded text, but it will no longer be available for new drafts.
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isSubmitting}
                className="h-8 cursor-pointer rounded-md border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isSubmitting}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isSubmitting && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
