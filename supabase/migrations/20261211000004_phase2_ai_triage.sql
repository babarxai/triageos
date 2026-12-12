-- TriageOS Phase 2 Migration: AI triage results + AI call log
-- ---------------------------------------------------------------------------
-- Additive and idempotent. It does not create, rename, or drop an existing
-- table, does not remove or weaken any existing RLS policy, and does not change
-- the existing ticket `status` values or their meaning.
--
-- New ticket columns hold the validated classification for one AI attempt.
-- `public.ai_call_logs` records one row per AI provider call. It intentionally
-- stores no ticket subject/body and no credentials.
-- ---------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- 1. Triage result columns on public.tickets
-- ---------------------------------------------------------------------------
alter table public.tickets
  add column if not exists category text,
  add column if not exists urgency text,
  add column if not exists team text,
  add column if not exists confidence numeric(3, 2),
  add column if not exists triage_reason text,
  add column if not exists needs_human_check boolean not null default false,
  add column if not exists triaged_at timestamptz,
  add column if not exists triage_model text,
  add column if not exists triage_prompt_version text,
  add column if not exists triage_status text not null default 'pending';

-- Validated enum domains (nullable: a ticket may never have been classified)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tickets_category_check'
  ) then
    alter table public.tickets
      add constraint tickets_category_check
      check (
        category is null
        or category in ('billing', 'bug', 'account', 'feature_request', 'general')
      );
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'tickets_urgency_check'
  ) then
    alter table public.tickets
      add constraint tickets_urgency_check
      check (urgency is null or urgency in ('low', 'medium', 'high', 'critical'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'tickets_team_check'
  ) then
    alter table public.tickets
      add constraint tickets_team_check
      check (team is null or team in ('billing', 'tech', 'success'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'tickets_confidence_check'
  ) then
    alter table public.tickets
      add constraint tickets_confidence_check
      check (confidence is null or (confidence >= 0 and confidence <= 1));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'tickets_triage_status_check'
  ) then
    alter table public.tickets
      add constraint tickets_triage_status_check
      check (triage_status in ('pending', 'triaged', 'needs_human_review', 'failed'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'tickets_triage_reason_length_check'
  ) then
    alter table public.tickets
      add constraint tickets_triage_reason_length_check
      check (triage_reason is null or char_length(triage_reason) between 1 and 280);
  end if;
end $$;

create index if not exists idx_tickets_workspace_human_check
  on public.tickets (workspace_id, needs_human_check, received_at desc);

create index if not exists idx_tickets_workspace_triage_status
  on public.tickets (workspace_id, triage_status);

create index if not exists idx_tickets_workspace_category
  on public.tickets (workspace_id, category)
  where category is not null;

-- ---------------------------------------------------------------------------
-- 2. AI activity log (one row per provider call)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_call_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  provider text not null,
  model text not null,
  prompt_version text not null,
  status text not null
    check (status in ('success', 'invalid_response', 'provider_error', 'timeout', 'rate_limited', 'config_error')),
  started_at timestamptz not null,
  completed_at timestamptz not null,
  latency_ms integer not null check (latency_ms >= 0),
  -- NULL means "not reliably available"; never populate with a guess.
  cost_usd numeric(10, 6) check (cost_usd is null or cost_usd >= 0),
  error_code text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_call_logs_workspace_created
  on public.ai_call_logs (workspace_id, created_at desc);

create index if not exists idx_ai_call_logs_ticket
  on public.ai_call_logs (ticket_id);

create index if not exists idx_ai_call_logs_status
  on public.ai_call_logs (workspace_id, status);

-- ---------------------------------------------------------------------------
-- 3. Workspace-scoped RLS for the new table
-- ---------------------------------------------------------------------------
alter table public.ai_call_logs enable row level security;

drop policy if exists "ai_call_logs_select_workspace" on public.ai_call_logs;
create policy "ai_call_logs_select_workspace"
  on public.ai_call_logs
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "ai_call_logs_insert_workspace" on public.ai_call_logs;
create policy "ai_call_logs_insert_workspace"
  on public.ai_call_logs
  for insert
  to authenticated
  with check (
    workspace_id = public.current_workspace_id()
    and exists (
      select 1
      from public.tickets t
      where t.id = ai_call_logs.ticket_id
        and t.workspace_id = public.current_workspace_id()
    )
  );

-- The log is append-only for application roles: no update/delete policies.
grant select, insert on table public.ai_call_logs to authenticated;

commit;
