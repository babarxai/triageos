-- TriageOS Phase 5 Migration: Evaluation runs, expected-label items, predictions
-- ---------------------------------------------------------------------------
-- Additive and idempotent. Creates three new workspace-scoped tables. It does
-- not alter, rename or drop any Phase 1–4 object and never touches ticket or
-- reply data.
--
-- Design rule: expected labels and model predictions live in separate tables.
-- `eval_run_items` is copied from the immutable in-code dataset when a run
-- starts; `eval_predictions` stores only model output. Metrics always join back
-- to the stored expected label, never to another prediction.
-- ---------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- 1. Evaluation runs (one row per prompt-version run in a workspace)
-- ---------------------------------------------------------------------------
create table if not exists public.eval_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prompt_version text not null check (prompt_version in ('v1', 'v2')),
  provider text not null,
  model text not null,
  status text not null default 'running'
    check (status in ('running', 'completed', 'failed')),
  dataset_version text not null,
  dataset_size integer not null check (dataset_size between 1 and 500),
  processed_count integer not null default 0 check (processed_count >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint eval_runs_processed_within_size_check
    check (processed_count <= dataset_size),
  constraint eval_runs_completion_check
    check (
      (status = 'running' and completed_at is null)
      or (status in ('completed', 'failed') and completed_at is not null)
    ),
  constraint eval_runs_completed_size_check
    check (status <> 'completed' or processed_count = dataset_size)
);

create index if not exists idx_eval_runs_workspace_started
  on public.eval_runs (workspace_id, started_at desc);

drop trigger if exists trg_eval_runs_set_updated_at on public.eval_runs;
create trigger trg_eval_runs_set_updated_at
  before update on public.eval_runs
  for each row
  execute function public.set_updated_at();

-- A terminal run is final. Progress may only increase, and completion requires
-- every item to have been evaluated at least once.
create or replace function public.eval_runs_guard_terminal()
returns trigger
language plpgsql
as $$
begin
  if old.status in ('completed', 'failed') and new.status is distinct from old.status then
    raise exception 'Evaluation run status is final once terminal'
      using errcode = 'check_violation';
  end if;

  if new.processed_count < old.processed_count then
    raise exception 'Evaluation progress cannot move backwards'
      using errcode = 'check_violation';
  end if;

  if new.status = 'completed' and new.processed_count <> new.dataset_size then
    raise exception 'Evaluation run cannot complete before every item is processed'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_eval_runs_guard_terminal on public.eval_runs;
create trigger trg_eval_runs_guard_terminal
  before update on public.eval_runs
  for each row
  execute function public.eval_runs_guard_terminal();

alter table public.eval_runs enable row level security;

drop policy if exists "eval_runs_select_workspace" on public.eval_runs;
create policy "eval_runs_select_workspace"
  on public.eval_runs
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "eval_runs_insert_workspace" on public.eval_runs;
create policy "eval_runs_insert_workspace"
  on public.eval_runs
  for insert
  to authenticated
  with check (
    workspace_id = public.current_workspace_id()
    and created_by = auth.uid()
  );

drop policy if exists "eval_runs_update_workspace" on public.eval_runs;
create policy "eval_runs_update_workspace"
  on public.eval_runs
  for update
  to authenticated
  using (workspace_id = public.current_workspace_id())
  with check (workspace_id = public.current_workspace_id());

-- No delete policy: evaluation history is retained.

grant select, insert, update on table public.eval_runs to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Expected labels for one run (copied from the dataset when the run starts)
-- ---------------------------------------------------------------------------
create table if not exists public.eval_run_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.eval_runs(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  dataset_key text not null,
  subject text not null,
  expected_category text not null
    check (expected_category in ('billing', 'bug', 'account', 'feature_request', 'general')),
  expected_urgency text not null
    check (expected_urgency in ('low', 'medium', 'high', 'critical')),
  expected_team text not null
    check (expected_team in ('billing', 'tech', 'success')),
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  constraint eval_run_items_run_key_unique unique (run_id, dataset_key),
  constraint eval_run_items_run_position_unique unique (run_id, position)
);

create index if not exists idx_eval_run_items_run_position
  on public.eval_run_items (run_id, position);

create index if not exists idx_eval_run_items_workspace
  on public.eval_run_items (workspace_id, run_id);

alter table public.eval_run_items enable row level security;

drop policy if exists "eval_run_items_select_workspace" on public.eval_run_items;
create policy "eval_run_items_select_workspace"
  on public.eval_run_items
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "eval_run_items_insert_workspace" on public.eval_run_items;
create policy "eval_run_items_insert_workspace"
  on public.eval_run_items
  for insert
  to authenticated
  with check (
    workspace_id = public.current_workspace_id()
    and exists (
      select 1
      from public.eval_runs r
      where r.id = eval_run_items.run_id
        and r.workspace_id = public.current_workspace_id()
    )
  );

-- No update/delete policy: expected labels are immutable for the life of a run.

grant select, insert on table public.eval_run_items to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Model predictions (one per run item, success or bounded failure)
-- ---------------------------------------------------------------------------
create table if not exists public.eval_predictions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.eval_runs(id) on delete cascade,
  run_item_id uuid not null unique references public.eval_run_items(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  predicted_category text
    check (predicted_category is null or predicted_category in ('billing', 'bug', 'account', 'feature_request', 'general')),
  predicted_urgency text
    check (predicted_urgency is null or predicted_urgency in ('low', 'medium', 'high', 'critical')),
  predicted_team text
    check (predicted_team is null or predicted_team in ('billing', 'tech', 'success')),
  confidence numeric(3, 2)
    check (confidence is null or (confidence >= 0 and confidence <= 1)),
  reason text,
  status text not null check (status in ('success', 'failed')),
  error_code text,
  latency_ms integer not null default 0 check (latency_ms >= 0),
  created_at timestamptz not null default now(),
  constraint eval_predictions_outcome_check
    check (
      (status = 'success'
        and predicted_category is not null
        and predicted_urgency is not null
        and predicted_team is not null
        and confidence is not null
        and error_code is null)
      or (status = 'failed' and error_code is not null)
    )
);

create index if not exists idx_eval_predictions_run
  on public.eval_predictions (run_id);

create index if not exists idx_eval_predictions_workspace_run
  on public.eval_predictions (workspace_id, run_id);

alter table public.eval_predictions enable row level security;

drop policy if exists "eval_predictions_select_workspace" on public.eval_predictions;
create policy "eval_predictions_select_workspace"
  on public.eval_predictions
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "eval_predictions_insert_workspace" on public.eval_predictions;
create policy "eval_predictions_insert_workspace"
  on public.eval_predictions
  for insert
  to authenticated
  with check (
    workspace_id = public.current_workspace_id()
    and exists (
      select 1
      from public.eval_runs r
      where r.id = eval_predictions.run_id
        and r.workspace_id = public.current_workspace_id()
    )
    and exists (
      select 1
      from public.eval_run_items i
      where i.id = eval_predictions.run_item_id
        and i.run_id = eval_predictions.run_id
        and i.workspace_id = public.current_workspace_id()
    )
  );

-- No update/delete policy: predictions are append-only evaluation evidence.

grant select, insert on table public.eval_predictions to authenticated;

notify pgrst, 'reload schema';

commit;
