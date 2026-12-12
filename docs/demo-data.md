# Demo Data & Demo Account — TriageOS

This document covers the portfolio demo dataset and the safest way to create a
separate demo login. It is a manual, review-first procedure. Nothing here is
executed by the application, `npm run build`, or the migrations.

## 1. Demo Seed File

**File:** `supabase/seed/demo-data.sql`

It inserts:

- **15 synthetic tickets** covering every category (`billing`, `bug`, `account`,
  `feature_request`, `general`), every urgency (`critical`, `high`, `medium`,
  `low`), every team (`billing`, `tech`, `success`) and every workflow status
  (`awaiting_triage`, `triaged`, `in_review`, `approved`, `closed`).
- **7 Knowledge Base documents** (FAQs and policies) with realistic tags.
- One ticket deliberately left `awaiting_triage` with no AI prediction so the
  pending state is visible.
- Two low-confidence tickets flagged `needs_human_review` so the human-review
  path is visible.

The AI fields are sample labels, not live provider output. No provider call or
`ai_call_logs` row is created by the seed.

### Safety properties

- Idempotent: fixed UUIDs plus `on conflict (id) do nothing`. Re-running is safe.
- Insert-only: no `update`, `delete`, `truncate` or DDL.
- Workspace-scoped: every row uses the existing demo workspace
  `00000000-0000-0000-0000-000000000001`.
- Does not touch `auth.users`, `profiles`, RLS policies, schema or other
  workspaces.

### How to run it (manual review required)

1. Read the file and confirm the workspace id is the one you intend to seed.
2. Open the Supabase Dashboard for the target project.
3. Go to **SQL Editor**, paste the file, and run it with a privileged session.
4. Run the read-only verification queries at the bottom of the file.
5. Sign in as the demo account and confirm **Queue**, **Knowledge Base**, and
   **Dashboard** show the seeded rows.

> Do not run this against a database that contains real customer data. If you
> must seed another workspace, change the workspace id in a reviewed copy.

### Why SQL instead of the application API

The ticket intake API always calls the AI provider and always starts from
`awaiting_triage`. It cannot create tickets that are already `triaged`,
`in_review`, `approved` or `closed`, and it cannot attach pre-recorded AI
predictions. The seed file is therefore the only way to produce a realistic
workflow snapshot without spending provider quota. Normal runtime data still
goes through the existing APIs and RLS.

### Dedicated demo workspace

The current architecture provisions every profile into the single demo
workspace through `public.handle_new_user()`. A separate workspace would require
a schema/trigger change, which this release intentionally does not make. Use a
**dedicated demo account** (below) instead of a separate workspace.

## 2. Demo Account

Create the demo user through the Supabase Dashboard, not through public signup.

1. In Supabase, open **Authentication → Users → Add user**.
2. Enter a dedicated demo email (for example `demo@your-domain.example`).
3. Set a strong, unique password in the dashboard. **Never** commit it, paste it
   into source control, or put it in a README.
4. Enable **Auto Confirm User** so the account can sign in immediately.
5. Save the password in a password manager. Rotate it before sharing the demo.
6. The existing `on_auth_user_created` trigger creates the profile
   automatically in the demo workspace with role `agent`.

### Optional: make the demo user a Support Lead

Leads can run evaluations and see lead-only views. Promote only through a
privileged SQL session (service_role / SQL editor), never from client code:

```sql
-- Review the target user first.
select u.id, u.email, p.role
from auth.users u
left join public.profiles p on p.id = u.id
where u.email = 'demo@your-domain.example';

-- Then promote that exact id.
update public.profiles
set role = 'lead'
where id = '<user-id-from-the-query>';
```

Do not weaken RLS, do not add an insert policy for `profiles`, and do not expose
the service-role key to the browser.

### Google sign-in (optional)

If the demo uses Google OAuth, configure the provider in Supabase and add the
production callback URL to **Authentication → URL Configuration → Redirect
URLs**:

```text
https://<production-domain>/auth/callback
```

Local development may additionally use `http://localhost:3000/auth/callback`.
See `docs/google-oauth-setup.md` for the full walkthrough.

## 3. Sharing the Demo Safely

- Share the demo password out-of-band (password manager or private message).
- Keep `NEXT_PUBLIC_ENABLE_PUBLIC_SIGNUP=false` in production so visitors cannot
  create their own accounts.
- If the demo is public, use a throwaway account and rotate the password after
  the review period.
- The seed contains synthetic companies and emails only. Do not replace it with
  real customer data.
