# Deployment & Release Preparation — TriageOS

This is the checklist for publishing TriageOS as a portfolio project. It does
not apply migrations and does not touch the hosted database.

## 1. Runtime Requirements

- Node.js 20+ (Next.js 16 requirement).
- npm 10+ (the repository uses `package-lock.json`).
- A Supabase project with migrations `20261211000001` through
  `20261212000008` applied.
- A Gemini API key for runtime triage and evaluation.

## 2. Production Environment Variable Names

Set these in Vercel → Project → Settings → Environment Variables. **Names only —
never commit values.** Copy `.env.example` to `.env.local` for local work.

### Required

| Name | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anon key (RLS applies) |
| `GEMINI_API_KEY` | Server only | Gemini provider credential |

`AI_PROVIDER` defaults to `gemini`. If it is set to `deepseek`, then
`DEEPSEEK_API_KEY` is required instead of `GEMINI_API_KEY`.

### Recommended / optional

| Name | Default | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `gemini` | `gemini` or `deepseek` |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model id |
| `DEEPSEEK_API_KEY` | — | Required only for `deepseek` |
| `DEEPSEEK_MODEL` | `deepseek-chat` | DeepSeek model id |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | OpenAI-compatible gateway |
| `NEXT_PUBLIC_ENABLE_PUBLIC_SIGNUP` | `false` | Keep `false` in production |
| `TRIAGE_CONFIDENCE_THRESHOLD` | `0.70` | Routing threshold, not accuracy |
| `TRIAGE_TIMEOUT_MS` | `5000` | Overall AI budget per ticket |
| `TRIAGE_ATTEMPT_TIMEOUT_MS` | `4500` | Per-attempt ceiling |
| `EVAL_STEP_DELAY_MS` | `20000` | Pause between eval step requests |

### Never expose

- `SUPABASE_SERVICE_ROLE_KEY` — not used by the application. If you add it for
  administration, keep it server-only and never prefix it with `NEXT_PUBLIC_`.
- Passwords, OAuth client secrets, API keys, tokens or cookies.

## 3. Repository Prerequisites

- `.gitignore` ignores `.env*` but explicitly keeps `!.env.example`, so the
  value-free template is the only env file that can be committed.
- `.env.local`, `.next/`, `node_modules/`, `artifacts/`, `*.tsbuildinfo` and
  `next-env.d.ts` are ignored.
- Before the first push, confirm:
  - `git status --porcelain` lists no `.env.local` or secret file.
  - `git check-ignore -v .env.local` exits 0.
  - `git ls-files | findstr .env` shows only `.env.example` (if tracked).

## 4. Supabase Prerequisites

- Apply migrations in order. Migration 8 widens the eval prompt-version check to
  accept `v3`.
- Confirm the demo workspace row exists:
  `00000000-0000-0000-0000-000000000001`.
- Confirm `public.handle_new_user()` and the `on_auth_user_created` trigger are
  present so demo accounts get a profile.
- Set **Authentication → URL Configuration → Site URL** to the production URL.
- Add `https://<production-domain>/auth/callback` to **Redirect URLs**.
- Keep RLS enabled on every table. Do not disable policies for the demo.
- The evaluation tables are workspace-scoped and append-only. Do not seed or
  rewrite historical runs.

## 5. Vercel Prerequisites

- Import the GitHub repository into Vercel.
- Framework preset: **Next.js** (auto-detected).
- Build command: `npm run build`.
- Install command: `npm install` (or `npm ci` in CI).
- Output: Next.js default (`.next`).
- Node.js version: 20 or newer.
- Add every required environment variable from section 2 to **Production** and
  **Preview** as appropriate.
- Do not use `NEXT_PUBLIC_ENABLE_PUBLIC_SIGNUP=true` for a public deployment.
- The app uses the Next.js Proxy (middleware) at `src/proxy.ts`; no custom
  `vercel.json` or rewrite is needed.
- No hardcoded production URLs exist in application code. OAuth redirects are
  built from `window.location.origin`, so the deployed domain is used
  automatically.

## 6. Release Validation

Run locally before pushing:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

Expected: all test files pass, TypeScript exits 0, ESLint exits 0, and the
production build completes.

## 7. Demo Data

Follow `docs/demo-data.md`:

1. Review `supabase/seed/demo-data.sql`.
2. Run it manually in the Supabase SQL editor (not in CI, not automatically).
3. Create the demo account through the Supabase Dashboard.
4. Promote it to `lead` only through privileged SQL if lead views are needed.

The seed is idempotent, insert-only and scoped to the demo workspace.

## 8. Known Limitations

- Gemini free-tier per-minute quotas can interrupt evaluation runs. The
  evaluation UI paces step requests and marks a rate-limited run as failed and
  invalid for benchmarking; it never converts HTTP 429 into a prompt error.
- External email delivery is intentionally not connected. Approving a reply
  records the approval but sends nothing.
- The app is desktop-first with tablet support. It is not a phone-first UI.
- A separate demo workspace is not supported without a schema change; use a
  dedicated demo account in the existing workspace.
