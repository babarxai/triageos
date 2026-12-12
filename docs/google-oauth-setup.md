# Google OAuth Setup (Supabase + Google Cloud Console)

TriageOS uses **Supabase Auth as the OAuth broker**. The Google Client ID/Secret
live in Supabase, never in this repository and never in client-side code. The app
only holds the public Supabase URL and publishable (anon) key.

The app callback route is:

- Local: `http://localhost:3000/auth/callback`
- Production: `https://<your-production-domain>/auth/callback`

The button sends the browser to Google via Supabase with
`redirectTo = <current origin>/auth/callback`, and `/auth/callback` exchanges the
PKCE code for a session server-side.

---

## 1. Create Google OAuth credentials (Google Cloud Console)

1. Open <https://console.cloud.google.com/> and select (or create) a project.
2. Go to **APIs & Services -> OAuth consent screen**.
   - User type: **External** (or Internal for a Workspace-only deployment).
   - App name: `TriageOS`
   - Support email: your address.
   - Authorized domains: `supabase.co` and your production domain.
   - Scopes: `userinfo.email`, `userinfo.profile` (non-sensitive, no verification
     review required).
   - Add test users while the app is in **Testing** mode.
3. Go to **APIs & Services -> Credentials -> Create credentials -> OAuth client ID**.
   - Application type: **Web application**
   - Name: `TriageOS Supabase`
   - **Authorized JavaScript origins**
     - `http://localhost:3000`
     - `https://<your-production-domain>`
   - **Authorized redirect URIs** (this is the *Supabase* callback, not the app
     callback):
     - `https://<project-ref>.supabase.co/auth/v1/callback`
4. Copy the **Client ID** and **Client Secret**.

> Common mistake: pasting `https://<app-domain>/auth/callback` into Google. That
> URL belongs in Supabase. Google must call
> `https://<project-ref>.supabase.co/auth/v1/callback`.

## 2. Configure the Google provider in Supabase

1. Open your project -> **Authentication -> Providers -> Google**.
2. Enable it and paste the **Client ID** and **Client Secret**.
3. Save.
4. Confirm it took effect:

   ```bash
   curl "https://<project-ref>.supabase.co/auth/v1/settings" \
     -H "apikey: <publishable-anon-key>"
   ```

   `external.google` must be `true`. The login page reads this same endpoint and
   shows a setup notice while it is `false`.

## 3. Set redirect URLs in Supabase

**Authentication -> URL Configuration**

- **Site URL**
  - Local: `http://localhost:3000`
  - Production: `https://<your-production-domain>`
- **Redirect URLs** (one per line)
  - `http://localhost:3000/auth/callback`
  - `https://<your-production-domain>/auth/callback`

Supabase refuses any `redirectTo` value that is not in this list, which is the
second layer of open-redirect protection (the app also validates its own `next`
parameter).

If you run the app on a different local port (`npm run dev -- -p 3005`), add that
origin too: `http://localhost:3005/auth/callback`.

## 4. New Google users

Nothing to configure manually. `public.handle_new_user()` (migration
`20261211000002_phase1_1_signup_profile_trigger.sql`) fires on every insert into
`auth.users`, including OAuth sign-ups, and creates exactly one profile row:

- `workspace_id = '00000000-0000-0000-0000-000000000001'` (TriageOS Demo Workspace)
- `role = 'agent'`
- `full_name` from the Google profile (`full_name`), falling back to the email
  local-part.

The trigger uses `on conflict (id) do nothing`, so repeat Google logins never
overwrite an existing role or profile. Role changes remain an admin/SQL action
via `public.profiles` (blocked for self-service by
`prevent_profile_privilege_escalation`).

## 5. Verify

1. `npm run dev`
2. Open `http://localhost:3000/login`
3. Click **Continue with Google** -> choose an account.
4. You should land on `/queue` with the sidebar showing your name and
   `Support Agent`.
5. Reload `/queue` — the session must survive.
6. Sign out — you should land on `/login`.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Login page shows "Google sign-in is not enabled for this Supabase project yet." | Provider disabled / no Client ID | Steps 1–2 |
| Google shows `redirect_uri_mismatch` | Google redirect URI is wrong | It must be `https://<project-ref>.supabase.co/auth/v1/callback` |
| Back on `/login` with "could not complete Google sign-in" | `redirectTo` not allowlisted, or code already consumed | Step 3, retry from `/login` |
| `profile_unavailable` / "Workspace access not ready" | Trigger/RLS missing for the project | Apply `supabase/migrations/*.sql` |
