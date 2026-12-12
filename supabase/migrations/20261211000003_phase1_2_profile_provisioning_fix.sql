-- TriageOS corrective migration: profile provisioning + escalation guard
-- ---------------------------------------------------------------------------
-- Context (verified against the live project on 2026-12-11):
--   * Phase 1 foundation migration applied: public.workspaces / profiles /
--     tickets exist, demo workspace row exists, RLS is enabled with
--         workspaces: 1 policy (select)
--         profiles:   2 policies (select, update)   <- no insert policy
--         tickets:    3 policies (select, insert, update)
--     and public.current_workspace_id() is present.
--   * Phase 1.1 trigger migration did NOT apply:
--         auth.users -> handle_new_user()            missing
--         profiles   -> prevent_profile_privilege_escalation()  missing
--     so the user created before the migrations
--         f489b48d-7ba1-41ba-8305-63d64ac86020
--         (workforall0000000000@gmail.com, providers: email, google)
--     has no row in public.profiles.
--
-- This migration is additive and idempotent. It does NOT create, alter, drop
-- or recreate any table, and does NOT touch RLS or any existing policy. It
-- only creates/replaces two trigger functions, (re)creates their triggers, and
-- inserts profile rows that do not exist yet. Existing profiles, roles and
-- workspace assignments are never modified.
-- ---------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- 1. Demo workspace (no-op when already seeded by the foundation migration)
-- ---------------------------------------------------------------------------
insert into public.workspaces (id, name)
values ('00000000-0000-0000-0000-000000000001', 'TriageOS Demo Workspace')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Automatic profile creation for email AND OAuth (Google) signups
-- ---------------------------------------------------------------------------
-- Runs after every insert into auth.users, so it fires for password signups,
-- Google OAuth signups, and dashboard/API-created users alike.
-- Security invariants:
--   * workspace is always the demo workspace;
--   * role is always 'agent' — user-supplied metadata can never choose a role;
--   * an existing profile is never overwritten (on conflict do nothing).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_name text;
begin
  resolved_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),   -- Google profile claim
    nullif(trim(split_part(coalesce(new.email, ''), '@', 1)), ''),
    'Support Agent'
  );

  -- Keep the display name within the same bound the signup form enforces.
  resolved_name := left(resolved_name, 100);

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
-- 3. Privilege-escalation protection on public.profiles
-- ---------------------------------------------------------------------------
-- Authenticated sessions may edit their own full_name only. They cannot change
-- role, workspace_id, or the profile id, and cannot self-insert a profile for
-- another account, in another workspace, or with a privileged role. Trusted
-- server-side contexts (service_role / SQL editor, where auth.uid() is null)
-- keep the ability to provision and promote users.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() is null for service_role, migrations, and the auth.users trigger.
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.id is distinct from auth.uid() then
        raise exception 'Users cannot create profiles for other accounts';
      end if;
      if new.workspace_id is distinct from '00000000-0000-0000-0000-000000000001'::uuid then
        raise exception 'Users cannot assign profiles to another workspace';
      end if;
      if new.role is distinct from 'agent' then
        raise exception 'Users cannot assign their own role';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.id is distinct from old.id then
        raise exception 'Users cannot modify profile identity';
      end if;
      if new.role is distinct from old.role then
        raise exception 'Users cannot modify their own role';
      end if;
      if new.workspace_id is distinct from old.workspace_id then
        raise exception 'Users cannot modify their workspace_id';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_prevent_privilege_escalation on public.profiles;
create trigger trg_profiles_prevent_privilege_escalation
  before insert or update on public.profiles
  for each row
  execute function public.prevent_profile_privilege_escalation();

-- ---------------------------------------------------------------------------
-- 4. Backfill profiles for auth users that do not have one yet
-- ---------------------------------------------------------------------------
-- Only inserts rows that are missing (anti-join on profiles.id). Existing
-- profiles — including manually promoted Support Leads — are left untouched.
-- Covers the known user f489b48d-7ba1-41ba-8305-63d64ac86020 and is a no-op
-- once every auth user has a profile.
insert into public.profiles (id, workspace_id, full_name, role)
select
  u.id,
  '00000000-0000-0000-0000-000000000001',
  left(
    coalesce(
      nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
      nullif(trim(split_part(coalesce(u.email, ''), '@', 1)), ''),
      'Support Agent'
    ),
    100
  ),
  'agent'
from auth.users u
where not exists (
  select 1 from public.profiles p where p.id = u.id
);

commit;
