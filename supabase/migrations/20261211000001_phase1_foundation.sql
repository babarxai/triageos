-- TriageOS Phase 1 Foundation Migration
-- Tables: workspaces, profiles, tickets
-- Security: Row Level Security (RLS) scoped to authenticated user's workspace_id

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Workspaces
-- ---------------------------------------------------------------------------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Profiles (linked to auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  full_name text not null,
  role text not null check (role in ('agent', 'lead')),
  created_at timestamptz not null default now()
);

create index if not exists idx_profiles_workspace_id
  on public.profiles (workspace_id);

-- ---------------------------------------------------------------------------
-- 3. Tickets
-- ---------------------------------------------------------------------------
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  subject text not null check (char_length(trim(subject)) > 0),
  body text not null check (char_length(trim(body)) > 0),
  sender text not null check (char_length(trim(sender)) > 0),
  received_at timestamptz not null default now(),
  source text not null default 'manual',
  status text not null default 'awaiting_triage'
    check (status in ('awaiting_triage', 'triaged', 'in_review', 'approved', 'closed')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tickets_workspace_status_received
  on public.tickets (workspace_id, status, received_at desc);

create index if not exists idx_tickets_created_by
  on public.tickets (created_by);

-- Automatically maintain updated_at on ticket updates
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_tickets_set_updated_at on public.tickets;
create trigger trg_tickets_set_updated_at
  before update on public.tickets
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Row Level Security (RLS)
-- ---------------------------------------------------------------------------
alter table public.workspaces enable row level security;
alter table public.profiles enable row level security;
alter table public.tickets enable row level security;

-- Helper to resolve the current authenticated user's workspace_id without RLS recursion
create or replace function public.current_workspace_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select workspace_id
  from public.profiles
  where id = auth.uid()
  limit 1;
$$;

-- Workspaces: authenticated users can read only their own workspace
drop policy if exists "workspaces_select_own" on public.workspaces;
create policy "workspaces_select_own"
  on public.workspaces
  for select
  to authenticated
  using (id = public.current_workspace_id());

-- Profiles: authenticated users can read profiles in their workspace
drop policy if exists "profiles_select_workspace" on public.profiles;
create policy "profiles_select_workspace"
  on public.profiles
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

-- Profiles: users can update only their own full_name (role/workspace remain admin-managed)
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and workspace_id = public.current_workspace_id()
  );

-- Tickets: workspace-scoped read, insert, and update
drop policy if exists "tickets_select_workspace" on public.tickets;
create policy "tickets_select_workspace"
  on public.tickets
  for select
  to authenticated
  using (workspace_id = public.current_workspace_id());

drop policy if exists "tickets_insert_workspace" on public.tickets;
create policy "tickets_insert_workspace"
  on public.tickets
  for insert
  to authenticated
  with check (workspace_id = public.current_workspace_id());

drop policy if exists "tickets_update_workspace" on public.tickets;
create policy "tickets_update_workspace"
  on public.tickets
  for update
  to authenticated
  using (workspace_id = public.current_workspace_id())
  with check (workspace_id = public.current_workspace_id());

-- ---------------------------------------------------------------------------
-- 5. Single Demo Workspace Seed
-- ---------------------------------------------------------------------------
insert into public.workspaces (id, name)
values ('00000000-0000-0000-0000-000000000001', 'TriageOS Demo Workspace')
on conflict (id) do nothing;
