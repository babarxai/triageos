-- TriageOS Phase 1.1 Migration: Automatic Profile Creation & RLS Privilege Hardening

-- ---------------------------------------------------------------------------
-- 1. Ensure Demo Workspace Exists
-- ---------------------------------------------------------------------------
insert into public.workspaces (id, name)
values ('00000000-0000-0000-0000-000000000001', 'TriageOS Demo Workspace')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Automatic Profile Creation on Supabase Auth Signup
-- ---------------------------------------------------------------------------
-- Security invariants:
--   * Always assigns default workspace ('00000000-0000-0000-0000-000000000001').
--   * Always assigns default role ('agent'), ignoring any client-supplied role metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_name text;
begin
  resolved_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  if resolved_name is null then
    resolved_name := split_part(coalesce(new.email, 'Support Agent'), '@', 1);
  end if;

  insert into public.profiles (id, workspace_id, full_name, role)
  values (
    new.id,
    '00000000-0000-0000-0000-000000000001',
    resolved_name,
    'agent'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 3. Prevent Self-Escalation of Role or Workspace via Profile Updates
-- ---------------------------------------------------------------------------
-- Authenticated users may update their own full_name, but never role or workspace_id.
-- Trusted server-side SQL / service_role admin operations (where auth.uid() is null)
-- remain able to promote an agent to 'lead'.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    if new.role is distinct from old.role then
      raise exception 'Users cannot modify their own role';
    end if;
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'Users cannot modify their workspace_id';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_prevent_privilege_escalation on public.profiles;
create trigger trg_profiles_prevent_privilege_escalation
  before update on public.profiles
  for each row
  execute function public.prevent_profile_privilege_escalation();

-- Tighten tickets insert policy to require a non-null resolved workspace_id
drop policy if exists "tickets_insert_workspace" on public.tickets;
create policy "tickets_insert_workspace"
  on public.tickets
  for insert
  to authenticated
  with check (
    public.current_workspace_id() is not null
    and workspace_id = public.current_workspace_id()
  );
