# Supabase Setup & Account Provisioning

## 1. Run Migrations
Apply the migrations in order in your Supabase project (via Supabase SQL Editor or `supabase db push`):
1. `supabase/migrations/20261211000001_phase1_foundation.sql`
2. `supabase/migrations/20261211000002_phase1_1_signup_profile_trigger.sql`
3. `supabase/migrations/20261211000003_phase1_2_profile_provisioning_fix.sql`
4. `supabase/migrations/20261211000004_phase2_ai_triage.sql`
5. `supabase/migrations/20261211000005_phase3_queue_corrections.sql`
6. `supabase/migrations/20261212000006_phase4_knowledge_replies.sql`
7. `supabase/migrations/20261212000007_phase5_eval.sql`
8. `supabase/migrations/20261212000008_phase6_prompt_versions.sql`

> Migration 3 is the corrective, idempotent version of migration 2. It creates
> both trigger functions/triggers if they are missing, backfills profiles for
> auth users that lack one, and never overwrites existing profiles or roles.
> If a project only ever applied migration 1, running migration 3 is sufficient;
> running 2 and then 3 is also safe. If migration 2 is replayed after 3, re-run 3
> so the stricter insert guard is restored.

This creates:
- `public.workspaces` (seeded with `TriageOS Demo Workspace`, ID `00000000-0000-0000-0000-000000000001`)
- `public.profiles` and `public.tickets` with workspace-scoped RLS policies
- `public.handle_new_user()` trigger on `auth.users` that automatically creates a `public.profiles` row with `role = 'agent'` and `workspace_id = '00000000-0000-0000-0000-000000000001'`
- `public.prevent_profile_privilege_escalation()` trigger blocking authenticated users from modifying their own `role` or `workspace_id`

## 2. Manually Provision a Support Lead Account
Self-signup always assigns the `agent` role. To promote an existing user to `lead` (or provision a Support Lead directly), run in **Supabase Dashboard -> SQL Editor** (trusted admin context):

```sql
-- Option A: Promote an existing signed-up user to Support Lead
update public.profiles
set role = 'lead'
where id = '<AUTH_USER_UUID>';

-- Option B: Provision a Support Lead after creating the user in Authentication -> Users
insert into public.profiles (id, workspace_id, full_name, role)
values (
  '<AUTH_USER_UUID_LEAD>',
  '00000000-0000-0000-0000-000000000001',
  'Jordan Chen',
  'lead'
)
on conflict (id) do update
set role = 'lead';
```

## 3. Apply the Phase 2 Triage Migration

`20261211000004_phase2_ai_triage.sql` adds the triage result columns to
`public.tickets` and the append-only `public.ai_call_logs` table. It is additive
and idempotent: it never drops a table, never disables RLS, and never touches
existing rows or policies.

1. Supabase Dashboard -> **SQL Editor** -> **New query**.
2. Paste the whole migration file and click **Run**.
3. Expected result: `Success. No rows returned`.

Verification (read-only):

```sql
-- New columns exist with defaults
select column_name, data_type, column_default, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'tickets'
  and column_name in (
    'category', 'urgency', 'team', 'confidence', 'triage_reason',
    'needs_human_check', 'triaged_at', 'triage_model',
    'triage_prompt_version', 'triage_status'
  )
order by column_name;

-- RLS enabled on the log table, two policies, no update/delete policies
select relrowsecurity from pg_class where oid = 'public.ai_call_logs'::regclass;
select policyname, cmd from pg_policies
where schemaname = 'public' and tablename = 'ai_call_logs'
order by policyname;
```

Expected: all ten columns present, `needs_human_check` default `false`,
`triage_status` default `'pending'`, `relrowsecurity = true`, and exactly two
policies (`SELECT`, `INSERT`).

> Tickets created before this migration keep their data and start at
> `triage_status = 'pending'` with `needs_human_check = false`. They are not
> retroactively triaged; Phase 2 only classifies new intake.

## 4. Apply the Phase 3 Queue & Corrections Migration

`20261211000005_phase3_queue_corrections.sql` is additive and idempotent. It
adds:

- `public.ticket_corrections`: append-only agent corrections (`field`,
  `original_value`, `corrected_value`, `agent_id`, `created_at`), workspace-scoped
  RLS, insert-only for `authenticated`, no update/delete policy.
- `public.tickets_guard_ai_predictions()` trigger: after triage, the AI
  prediction columns (`category`, `urgency`, `team`, `confidence`,
  `triage_reason`, `triaged_at`, `triage_model`, `triage_prompt_version`) cannot
  be changed by an `UPDATE`.
- `public.ticket_queue_view`: immutable AI values (`ai_category`, `ai_urgency`)
  plus `effective_category` / `effective_urgency` (latest correction, else AI)
  and `urgency_rank` for Critical → High → Medium → Low ordering. The view is
  `security_invoker = true` and also filters on `current_workspace_id()`.

1. Supabase Dashboard -> **SQL Editor** -> **New query**.
2. Paste the whole migration file and click **Run**.
3. Expected result: `Success. No rows returned`.

Verification (read-only):

```sql
select relrowsecurity from pg_class
where oid = 'public.ticket_corrections'::regclass;

select policyname, cmd from pg_policies
where schemaname = 'public' and tablename = 'ticket_corrections'
order by policyname;

select count(*) as correction_entries from public.ticket_corrections;
select id, ai_category, ai_urgency, effective_category, effective_urgency,
       urgency_rank, triage_status
from public.ticket_queue_view
order by urgency_rank, received_at desc
limit 5;
```

Expected: `relrowsecurity = true`, exactly two policies (`SELECT`, `INSERT`),
zero corrections on a fresh install, and the view returns only the signed-in
user's workspace. If PostgREST still reports `PGRST205` for
`ticket_queue_view`, run `notify pgrst, 'reload schema';` once (the migration
already does this).

## 5. Apply the Phase 4 Knowledge Base & Replies Migration

`20261212000006_phase4_knowledge_replies.sql` is additive and idempotent. It
creates:

- `public.knowledge_documents`: FAQ/policy content with `tags text[]`,
  `document_type` (`faq` | `policy`), `is_active`, workspace-scoped RLS for
  `SELECT`/`INSERT`/`UPDATE`/`DELETE`, GIN tag index, and an `updated_at`
  trigger.
- `public.ticket_replies`: AI draft (`draft_body`), human `final_body`, status
  (`draft` | `approved` | `rejected`), grounding metadata, source document ids,
  approval history, workspace-scoped RLS, and a trigger that prevents
  `draft_body` from being overwritten.
- Four `ai_call_logs` columns: `operation` (default `'triage'`, checked against
  `'triage' | 'reply_draft'`), `prompt_tokens`, `completion_tokens`, and
  `total_tokens`, plus a workspace/operation index.

1. Supabase Dashboard -> **SQL Editor** -> **New query**.
2. Paste the whole migration file and click **Run**.
3. Expected result: `Success. No rows returned`.

Verification (read-only):

```sql
select table_name, count(*) as columns
from information_schema.columns
where table_schema = 'public'
  and table_name in ('knowledge_documents', 'ticket_replies')
group by table_name;

select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'ai_call_logs'
  and column_name in ('operation', 'prompt_tokens', 'completion_tokens', 'total_tokens');

select relrowsecurity from pg_class
where oid in ('public.knowledge_documents'::regclass, 'public.ticket_replies'::regclass);
```

Expected: `knowledge_documents` 11 columns, `ticket_replies` 19 columns, all four
AI-log columns present, and `relrowsecurity = true` on both tables. If
PostgREST still reports `PGRST205`, run `notify pgrst, 'reload schema';` once
(the migration already does this).

## 6. Apply the Phase 5 Evaluation Migration

`20261212000007_phase5_eval.sql` is additive and idempotent. It creates:

- `public.eval_runs`: prompt version (`v1` | `v2`), provider, model, status
  (`running` | `completed` | `failed`), dataset version/size, processed count,
  timestamps, and creator. A trigger freezes terminal runs, blocks backward
  progress, and requires every item to be processed before completion.
- `public.eval_run_items`: expected labels copied from the immutable 100-ticket
  dataset (`dataset_key`, `subject`, expected category/urgency/team, position).
  Unique per run and position; no update/delete policy.
- `public.eval_predictions`: model output only (predicted category/urgency/team,
  confidence, reason, status, bounded error code, latency). One row per run
  item; no update/delete policy.
- Workspace-scoped RLS on all three tables, indexes for run history, and
  `notify pgrst, 'reload schema';`.

1. Supabase Dashboard -> **SQL Editor** -> **New query**.
2. Paste the whole migration file and click **Run**.
3. Expected result: `Success. No rows returned`.

Verification (read-only):

```sql
select table_name, count(*) as columns
from information_schema.columns
where table_schema = 'public'
  and table_name in ('eval_runs', 'eval_run_items', 'eval_predictions')
group by table_name;

select relrowsecurity from pg_class
where oid in (
  'public.eval_runs'::regclass,
  'public.eval_run_items'::regclass,
  'public.eval_predictions'::regclass
);

select policyname, cmd from pg_policies
where schemaname = 'public'
  and tablename in ('eval_runs', 'eval_run_items', 'eval_predictions')
order by tablename, policyname;
```

Expected: the three tables exist, `relrowsecurity = true` for each, and policies
include workspace-scoped `SELECT`/`INSERT` (plus `UPDATE` on `eval_runs` only).
No delete policies exist because evaluation history is retained.

> Phase 5 does not seed evaluation predictions. Runs start from `/eval` and are
> executed against the configured provider. Expected labels are seeded into the
> run when it starts, never read back from model output.

## 7. Apply the Phase 6 Prompt-Version Migration

`20261212000008_phase6_prompt_versions.sql` is additive and idempotent. It only
replaces the `eval_runs.prompt_version` check so the evaluation-only V3 candidate
can be stored. It creates no tables, changes no RLS policy, and does not touch
tickets, replies, knowledge documents, expected labels or predictions.

Run it **after** the Phase 5 evaluation migration.

1. Supabase Dashboard -> **SQL Editor** -> **New query**.
2. Paste the whole migration file and click **Run**.
3. Expected result: `Success. No rows returned`.

Verification (read-only):

```sql
select pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.eval_runs'::regclass
  and conname = 'eval_runs_prompt_version_check';
```

Expected: the definition allows `v1`, `v2` and `v3`. Existing runs remain
valid, and V1 stays the runtime default in code (`DEFAULT_TRIAGE_PROMPT_VERSION`
in `src/lib/prompt-versions.ts`). No database setting selects the production
prompt.

## 8. AI Provider Configuration (runtime)

The application never reads AI credentials from the browser. Set them in
`.env.local` (local) or the hosting provider's server environment (production):

```env
AI_PROVIDER=gemini
GEMINI_API_KEY=...             # server-only, Google AI Studio
GEMINI_MODEL=gemini-3.5-flash-lite
```

DeepSeek is still available as an alternate provider:

```env
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=sk-...        # server-only
DEEPSEEK_MODEL=deepseek-chat
```

The Gemini key is created in Google AI Studio; the DeepSeek key in the DeepSeek
platform console. Both are separate from any model access used by coding tools.
Without a key, tickets are still saved and every attempt is logged with
`status = 'config_error'` and `error_code = 'missing_credentials'` — no
classification is fabricated. `GEMINI_MODEL` must name a model enabled for the
project; the app does not fall back to another model silently.


