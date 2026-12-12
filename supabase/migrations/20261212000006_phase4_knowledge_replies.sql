-- TriageOS Phase 4 Migration: Knowledge Base, Ticket Replies & Reply AI Logging
-- ---------------------------------------------------------------------------
-- Additive and idempotent. Does not drop or rename existing tables, does not
-- weaken existing RLS policies, and preserves all existing tickets, AI triage
-- predictions, and agent corrections.
-- ---------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- 1. Knowledge Base documents
-- ---------------------------------------------------------------------------
create table if not exists public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  content text not null check (char_length(trim(content)) between 1 and 20000),
  document_type text not null check (document_type in ('faq', 'policy')),
  tags text[] not null default '{}'::text[],
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_knowledge_documents_workspace_active
  on public.knowledge_documents (workspace_id, is_active, updated_at desc);

create index if not exists idx_knowledge_documents_workspace_type
  on public.knowledge_documents (workspace_id, document_type);

create index if not exists idx_knowledge_documents_tags
  on public.knowledge_documents using gin (tags);

drop trigger if exists trg_knowledge_documents_set_updated_at on public.knowledge_documents;
create trigger trg_knowledge_documents_set_updated_at
  before update on public.knowledge_documents
  for each row
  execute function public.set_updated_at();

alter table public.knowledge_documents enable row level security;

drop policy if exists "knowledge_documents_select_workspace" on public.knowledge_documents;
create policy "knowledge_documents_select_workspace"
  on public.knowledge_documents
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "knowledge_documents_insert_workspace" on public.knowledge_documents;
create policy "knowledge_documents_insert_workspace"
  on public.knowledge_documents
  for insert
  to authenticated
  with check (workspace_id = public.current_workspace_id());

drop policy if exists "knowledge_documents_update_workspace" on public.knowledge_documents;
create policy "knowledge_documents_update_workspace"
  on public.knowledge_documents
  for update
  to authenticated
  using (workspace_id = public.current_workspace_id())
  with check (workspace_id = public.current_workspace_id());

drop policy if exists "knowledge_documents_delete_workspace" on public.knowledge_documents;
create policy "knowledge_documents_delete_workspace"
  on public.knowledge_documents
  for delete
  to authenticated
  using (workspace_id = public.current_workspace_id());

grant select, insert, update, delete on table public.knowledge_documents to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Ticket replies (AI draft + edited final + approval/rejection history)
-- ---------------------------------------------------------------------------
create table if not exists public.ticket_replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  draft_body text not null check (char_length(trim(draft_body)) > 0),
  final_body text,
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  grounded boolean not null default false,
  ai_reason text,
  missing_information text[] not null default '{}'::text[],
  model text not null,
  prompt_version text not null,
  source_document_ids uuid[] not null default '{}'::uuid[],
  created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  rejected_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  rejected_at timestamptz
);

create index if not exists idx_ticket_replies_ticket_created
  on public.ticket_replies (ticket_id, created_at desc);

create index if not exists idx_ticket_replies_workspace_status
  on public.ticket_replies (workspace_id, status, created_at desc);

drop trigger if exists trg_ticket_replies_set_updated_at on public.ticket_replies;
create trigger trg_ticket_replies_set_updated_at
  before update on public.ticket_replies
  for each row
  execute function public.set_updated_at();

-- Preserve the original AI-generated draft_body once stored.
create or replace function public.ticket_replies_guard_draft()
returns trigger
language plpgsql
as $$
begin
  if new.draft_body is distinct from old.draft_body then
    raise exception 'AI reply draft_body is immutable once created'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_ticket_replies_guard_draft on public.ticket_replies;
create trigger trg_ticket_replies_guard_draft
  before update on public.ticket_replies
  for each row
  execute function public.ticket_replies_guard_draft();

alter table public.ticket_replies enable row level security;

drop policy if exists "ticket_replies_select_workspace" on public.ticket_replies;
create policy "ticket_replies_select_workspace"
  on public.ticket_replies
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "ticket_replies_insert_workspace" on public.ticket_replies;
create policy "ticket_replies_insert_workspace"
  on public.ticket_replies
  for insert
  to authenticated
  with check (
    workspace_id = public.current_workspace_id()
    and exists (
      select 1
      from public.tickets t
      where t.id = ticket_replies.ticket_id
        and t.workspace_id = public.current_workspace_id()
    )
  );

drop policy if exists "ticket_replies_update_workspace" on public.ticket_replies;
create policy "ticket_replies_update_workspace"
  on public.ticket_replies
  for update
  to authenticated
  using (workspace_id = public.current_workspace_id())
  with check (
    workspace_id = public.current_workspace_id()
    and exists (
      select 1
      from public.tickets t
      where t.id = ticket_replies.ticket_id
        and t.workspace_id = public.current_workspace_id()
    )
  );

-- Approval and rejection history is preserved: no delete policy for authenticated.
grant select, insert, update on table public.ticket_replies to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Extend ai_call_logs additively for reply-drafting calls & token usage
-- ---------------------------------------------------------------------------
alter table public.ai_call_logs
  add column if not exists operation text not null default 'triage',
  add column if not exists prompt_tokens integer,
  add column if not exists completion_tokens integer,
  add column if not exists total_tokens integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ai_call_logs_operation_check'
  ) then
    alter table public.ai_call_logs
      add constraint ai_call_logs_operation_check
      check (operation in ('triage', 'reply_draft'));
  end if;
end $$;

create index if not exists idx_ai_call_logs_workspace_operation
  on public.ai_call_logs (workspace_id, operation, created_at desc);

notify pgrst, 'reload schema';

commit;
