-- TriageOS Phase 3 Migration: Agent corrections + queue view
-- ---------------------------------------------------------------------------
-- Additive and idempotent. It does not create, rename, or drop an existing
-- table, does not remove or weaken an existing RLS policy, and does not change
-- the Phase 2 triage columns or their meaning.
--
-- Design rule: AI predictions stay immutable. Agent corrections live in their
-- own append-only table, and `public.ticket_queue_view` derives the effective
-- (corrected-else-AI) category and urgency for the Queue and Ticket Detail.
-- ---------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- 1. Ticket corrections (append-only history)
-- ---------------------------------------------------------------------------
create table if not exists public.ticket_corrections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  agent_id uuid not null references public.profiles(id) on delete restrict,
  field text not null check (field in ('category', 'urgency')),
  -- The AI prediction at the time of the correction. Never the corrected value.
  original_value text not null,
  corrected_value text not null,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ticket_corrections_field_check'
  ) then
    alter table public.ticket_corrections
      add constraint ticket_corrections_field_check
      check (field in ('category', 'urgency'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'ticket_corrections_value_check'
  ) then
    alter table public.ticket_corrections
      add constraint ticket_corrections_value_check
      check (
        (field = 'category'
          and original_value in ('billing', 'bug', 'account', 'feature_request', 'general')
          and corrected_value in ('billing', 'bug', 'account', 'feature_request', 'general'))
        or
        (field = 'urgency'
          and original_value in ('low', 'medium', 'high', 'critical')
          and corrected_value in ('low', 'medium', 'high', 'critical'))
      );
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'ticket_corrections_changed_check'
  ) then
    alter table public.ticket_corrections
      add constraint ticket_corrections_changed_check
      check (original_value <> corrected_value);
  end if;
end $$;

create index if not exists idx_ticket_corrections_ticket
  on public.ticket_corrections (ticket_id, created_at desc);

create index if not exists idx_ticket_corrections_workspace
  on public.ticket_corrections (workspace_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. RLS: workspace-scoped read, append-only insert, no update/delete
-- ---------------------------------------------------------------------------
alter table public.ticket_corrections enable row level security;

drop policy if exists "ticket_corrections_select_workspace" on public.ticket_corrections;
create policy "ticket_corrections_select_workspace"
  on public.ticket_corrections
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "ticket_corrections_insert_workspace" on public.ticket_corrections;
create policy "ticket_corrections_insert_workspace"
  on public.ticket_corrections
  for insert
  to authenticated
  with check (
    workspace_id = public.current_workspace_id()
    and agent_id = auth.uid()
    and exists (
      select 1
      from public.tickets t
      where t.id = ticket_corrections.ticket_id
        and t.workspace_id = public.current_workspace_id()
    )
  );

grant select, insert on table public.ticket_corrections to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Guard the AI prediction columns
-- ---------------------------------------------------------------------------
-- The ticket insert starts with `triage_status = 'pending'`; the Phase 2 triage
-- write is the single transition out of that state. After it, the prediction
-- columns can no longer be changed by an UPDATE (agent corrections go to
-- `ticket_corrections` only). This blocks a client from rewriting the AI values
-- through PostgREST even though `tickets_update_workspace` allows status edits.
create or replace function public.tickets_guard_ai_predictions()
returns trigger
language plpgsql
as $$
begin
  if old.triage_status <> 'pending' and (
    new.category is distinct from old.category
    or new.urgency is distinct from old.urgency
    or new.team is distinct from old.team
    or new.confidence is distinct from old.confidence
    or new.triage_reason is distinct from old.triage_reason
    or new.triaged_at is distinct from old.triaged_at
    or new.triage_model is distinct from old.triage_model
    or new.triage_prompt_version is distinct from old.triage_prompt_version
  ) then
    raise exception 'AI triage predictions are immutable after triage'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_tickets_guard_ai_predictions on public.tickets;
create trigger trg_tickets_guard_ai_predictions
  before update on public.tickets
  for each row
  execute function public.tickets_guard_ai_predictions();

-- ---------------------------------------------------------------------------
-- 4. Queue view: AI prediction + latest correction + effective value
-- ---------------------------------------------------------------------------
-- `security_invoker` keeps the base-table RLS in force; the explicit workspace
-- predicate is defence in depth so a view-owner privilege mistake can never
-- return another workspace's rows.
create or replace view public.ticket_queue_view
with (security_invoker = true) as
select
  t.id,
  t.workspace_id,
  t.subject,
  t.body,
  t.sender,
  t.received_at,
  t.source,
  t.status,
  t.created_by,
  t.created_at,
  t.updated_at,
  t.category as ai_category,
  t.urgency as ai_urgency,
  t.team,
  t.confidence,
  t.triage_reason,
  t.needs_human_check,
  t.triaged_at,
  t.triage_model,
  t.triage_prompt_version,
  t.triage_status,
  coalesce(lc.corrected_value, t.category) as effective_category,
  coalesce(lu.corrected_value, t.urgency) as effective_urgency,
  case coalesce(lu.corrected_value, t.urgency)
    when 'critical' then 1
    when 'high' then 2
    when 'medium' then 3
    when 'low' then 4
    else 5
  end as urgency_rank
from public.tickets t
left join lateral (
  select c.corrected_value
  from public.ticket_corrections c
  where c.ticket_id = t.id
    and c.field = 'category'
  order by c.created_at desc, c.id desc
  limit 1
) lc on true
left join lateral (
  select c.corrected_value
  from public.ticket_corrections c
  where c.ticket_id = t.id
    and c.field = 'urgency'
  order by c.created_at desc, c.id desc
  limit 1
) lu on true
where t.workspace_id = public.current_workspace_id();

grant select on public.ticket_queue_view to authenticated;

-- PostgREST caches the exposed schema; ask it to reload after the view appears.
notify pgrst, 'reload schema';

commit;
