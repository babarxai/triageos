# Architecture — TriageOS

## 1. System Overview

TriageOS uses Next.js App Router with Server Components by default, paired with Supabase Auth and Supabase PostgreSQL.

```text
Browser (Client Components only where interactive)
  │
  ├── /login (LoginForm) ──► Supabase Auth (signInWithPassword)
  │
  ├── /(app)/* (Protected Shell + Sidebar)
  │     ├── Server Layout: verifies session + loads profile/role + real queue count
  │     ├── /queue: workspace-scoped list (filters, search, urgency sort, paging)
  │     ├── /queue/new: Phase 1 intake form (ticket saved before AI runs)
  │     ├── /queue/[id]: ticket message, status stepper, AI details, corrections, reply copilot
  │     ├── /knowledge-base: FAQ/policy documents used to ground reply drafts
  │     ├── /eval: user-initiated prompt evaluation over a labelled 100-ticket dataset
  │     └── /dashboard: real workspace metrics, volume, breakdowns and AI activity
  │
  ├── POST /api/tickets
  │     ├── Auth check (supabase.auth.getUser)
  │     ├── Zod payload validation
  │     ├── Profile lookup (workspace_id)
  │     ├── Insert into public.tickets (status = 'awaiting_triage')
  │     ├── AI triage (Gemini by default; prompt v1, bounded timeout)
  │     │     ├── Parse JSON → Zod triage schema → optional single retry
  │     │     ├── Update ticket (category/urgency/team/confidence/reason/flags)
  │     │     └── Insert one row into public.ai_call_logs
  │     └── 201 response with ticket id + triage summary (or review flag)
  │
  ├── POST /api/tickets/[id]/corrections
  │     ├── UUID check → isSupabaseConfigured() check
  │     ├── Auth check + profile (workspace_id, role)
  │     ├── Ticket read through ticket_queue_view (RLS scoped)
  │     ├── Zod correction payload → role/workspace/original-value rules
  │     └── Insert append-only row(s) into public.ticket_corrections
  │
  ├── /api/tickets/[id]/replies (+ /[replyId], /approve, /reject)
  │     ├── Auth + workspace-scoped ticket/reply checks
  │     ├── Grounded draft generation from active knowledge documents
  │     └── Approve/edit/reject while preserving the original AI draft body
  │
  ├── /api/knowledge-base (+ /[id])
  │     └── Workspace-scoped FAQ/policy CRUD with Zod validation and role checks
  │
  └── /api/eval/runs (+ /[id]/step)
        ├── Authenticated, role-checked, Zod-validated
        ├── Create run + copy expected labels from the immutable dataset
        └── Evaluate the next bounded batch (max 5) through runTriage
```

### Runtime Boundaries

- Browser code never imports `src/lib/ai/*` or `src/lib/triage/*`, so provider
  credentials and prompt text cannot reach the client bundle.
- `AI_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, the DeepSeek equivalents
  and the triage tuning variables are read with `process.env` inside Route
  Handlers only.

## 2. Authentication & Route Protection

- **Session Management**: `@supabase/ssr` with HTTP cookies (`createServerClient` in Server Components / Route Handlers / Proxy-Middleware, `createBrowserClient` in Client Components).
- **Protected Routes**: Unauthenticated requests to `/`, `/queue`, `/eval`, `/dashboard`, or `/knowledge-base` are redirected to `/login`. Authenticated requests to `/login` are redirected to `/queue`.
- **Profile & Role Retrieval**: Server-side helper `getAuthenticatedUserContext()` fetches `auth.user` and queries `public.profiles` joined with `public.workspaces` to return `userId`, `email`, `fullName`, `role` (`agent` | `lead`), `workspaceId`, and `workspaceName`.
- **Security**: Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are used in browser/app code. Service-role keys are never exposed to the client.

## 3. Database Schema

### `public.workspaces`
- `id` `uuid` PK (`gen_random_uuid()`)
- `name` `text` NOT NULL
- `created_at` `timestamptz` NOT NULL DEFAULT `now()`

### `public.profiles`
- `id` `uuid` PK REFERENCES `auth.users(id)` ON DELETE CASCADE
- `workspace_id` `uuid` NOT NULL REFERENCES `public.workspaces(id)` ON DELETE RESTRICT
- `full_name` `text` NOT NULL
- `role` `text` NOT NULL CHECK (`role IN ('agent', 'lead')`)
- `created_at` `timestamptz` NOT NULL DEFAULT `now()`

### `public.tickets`
- `id` `uuid` PK (`gen_random_uuid()`)
- `workspace_id` `uuid` NOT NULL REFERENCES `public.workspaces(id)` ON DELETE CASCADE
- `subject` `text` NOT NULL
- `body` `text` NOT NULL
- `sender` `text` NOT NULL
- `received_at` `timestamptz` NOT NULL
- `source` `text` NOT NULL DEFAULT `'manual'`
- `status` `text` NOT NULL DEFAULT `'awaiting_triage'` CHECK (`status IN ('awaiting_triage', 'triaged', 'in_review', 'approved', 'closed')`)
- `created_by` `uuid` REFERENCES `public.profiles(id)` ON DELETE SET NULL
- `created_at` `timestamptz` NOT NULL DEFAULT `now()`
- `updated_at` `timestamptz` NOT NULL DEFAULT `now()`
- **Phase 2 triage columns**: `category`, `urgency`, `team`, `confidence` `numeric(3,2)`, `triage_reason`, `needs_human_check` `boolean` DEFAULT `false`, `triaged_at`, `triage_model`, `triage_prompt_version`, `triage_status` (`pending` | `triaged` | `needs_human_review` | `failed`)

### Row Level Security (RLS)
- RLS is enabled on `workspaces`, `profiles`, `tickets`, `ai_call_logs`, `ticket_corrections`, `knowledge_documents`, `ticket_replies`, `eval_runs`, `eval_run_items`, and `eval_predictions`.
- A `SECURITY DEFINER` helper `public.current_workspace_id()` resolves the authenticated user's `workspace_id` from `public.profiles`.
- Users can only `SELECT` their own workspace and workspace members' profiles, and can only `SELECT`, `INSERT`, and `UPDATE` tickets belonging to their `workspace_id`.
- `ai_call_logs` is append-only for application roles: `SELECT`/`INSERT` are workspace-scoped, and there is no update/delete policy.
- Evaluation tables are workspace-scoped and append-only where the record is evidence: runs may be updated only from `running` to a terminal state; run items and predictions have no update/delete policies.

### `public.ai_call_logs` (Phase 2)
- `id` `uuid` PK
- `workspace_id` `uuid` NOT NULL → `workspaces`
- `ticket_id` `uuid` NOT NULL → `tickets` (ON DELETE CASCADE)
- `provider`, `model`, `prompt_version` `text` NOT NULL
- `status` `text` CHECK (`success`, `invalid_response`, `provider_error`, `timeout`, `rate_limited`, `config_error`)
- `started_at`, `completed_at` `timestamptz`, `latency_ms` `integer`
- `cost_usd` `numeric(10,6)` NULL — NULL means "not reliably available", never a guess
- `error_code` `text` NULL — bounded code, never a stack trace or provider body
- No ticket subject/body, prompt text, API key, or customer content is stored.

Indexes: `(workspace_id, needs_human_check, received_at desc)`,
`(workspace_id, triage_status)`, `(workspace_id, category)`,
`(workspace_id, created_at desc)` and `(ticket_id)` on the log.

### `public.knowledge_documents` (Phase 4)
- `id` `uuid` PK, `workspace_id` → `workspaces`, `title`, `content`,
  `document_type` (`faq` | `policy`), `tags text[]`, `is_active`,
  `created_by`/`updated_by`, timestamps.
- Workspace-scoped `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies; tags are
  indexed with GIN. Reply drafting reads only active documents.

### `public.ticket_replies` (Phase 4)
- `id` `uuid` PK, `workspace_id` → `workspaces`, `ticket_id` → `tickets`,
  `draft_body` (immutable AI draft), `final_body`, `status`
  (`draft` | `approved` | `rejected`), `grounded`, `ai_reason`,
  `missing_information text[]`, `model`, `prompt_version`,
  `source_document_ids uuid[]`, actor ids, and created/approved/rejected
  timestamps.
- A guard trigger prevents `draft_body` from being overwritten, so approval
  history always retains the original model output.

### `public.eval_runs`, `public.eval_run_items`, `public.eval_predictions` (Phase 5–6)
- `eval_runs`: one row per prompt-version run (`prompt_version`
  `v1`/`v2`/`v3` after Migration 8, `provider`, `model`, `status`
  `running`/`completed`/`failed`, `dataset_version`, `dataset_size`,
  `processed_count`, timestamps, creator). A guard trigger freezes terminal
  runs, forbids backward progress, and requires all items to be processed
  before `completed`.
- `eval_run_items`: expected labels copied from
  `src/lib/eval/dataset.ts` when a run starts (`dataset_key`, `subject`,
  `expected_category`, `expected_urgency`, `expected_team`, `position`).
  Immutable after insert.
- `eval_predictions`: model output only (`predicted_category`/`urgency`/`team`,
  `confidence`, `reason`, `status`, `error_code`, `latency_ms`), one row per run
  item. Predictions never store or overwrite expected labels.
- A `completed` run requires `processed_count = dataset_size`; failed provider
  calls are stored as `status = 'failed'` with a bounded `error_code`.
- Migration 8 only widens the prompt-version check to include `v3`; it does not
  add tables, change RLS, or touch existing rows.

## 4. AI Triage Pipeline (Phase 2)

```text
POST /api/tickets
  └─ src/lib/ticket-intake.ts        orchestration + Phase 1 intake rules
       ├─ insert ticket               (status 'awaiting_triage', triage_status 'pending')
       ├─ triage.execute              src/lib/triage/service.ts
       │    ├─ resolveAiProvider      src/lib/ai/provider.ts  (AI_PROVIDER, default gemini)
       │    │    ├─ GeminiProvider    src/lib/ai/gemini.ts    (@google/genai, timeout, usage)
       │    │    └─ DeepSeekProvider  src/lib/ai/deepseek.ts  (alternate provider)
       │    └─ runTriage              src/lib/triage/engine.ts
       │         ├─ prompt registry   src/lib/ai/prompts/triage-prompts.ts
       │         │    └─ v1 runtime default (v2/v3 are evaluation-only)
       │         ├─ extractJsonObject + triageClassificationSchema
       │         └─ one corrective retry on invalid JSON/schema
       ├─ triage.persist              buildTicketTriageUpdate → tickets update
       └─ triage.log                  one ai_call_logs row per attempt group
```

- **Providers**: `AI_PROVIDER=gemini` (default, Google AI Studio key via
  `GEMINI_API_KEY`) or `AI_PROVIDER=deepseek`. Gemini requests JSON output with
  a response schema derived from the same enums as the Zod validator, and
  thinking is minimized for Gemini 3 / disabled for Gemini 2.5 so a short
  classification stays inside the 5-second budget. Triage does not persist token
  usage (no triage token write, and cost is never estimated); grounded reply
  drafts store provider-reported prompt/completion/total token counts on their
  `ai_call_logs` row.

- **Module boundaries**: routes never build prompts; providers never touch the
  database; the engine never talks to Supabase. Every layer is unit-testable.
- **Retry policy**: only invalid JSON or schema failures are retried (exactly
  once, with a correction instruction containing the rejected reply). Provider
  errors, timeouts and rate limits fail immediately and flag human review.
- **Budgets**: `TRIAGE_TIMEOUT_MS` (default 5000) is the whole AI stage;
  `TRIAGE_ATTEMPT_TIMEOUT_MS` (default 4500) is per call and is always clamped to
  the remaining budget. Normal calls complete well under 5 seconds.
- **Threshold**: `TRIAGE_CONFIDENCE_THRESHOLD` (default 0.70) is an initial
  operating threshold for routing to human review, not a calibrated probability.
- **No fabrication**: without credentials, on timeout, on rate limit or on
  repeated schema failure the ticket keeps its data, `needs_human_check = true`,
  `triage_status = 'failed'`, and the attempt is logged.

## 5. Evaluation, Prompt Optimization & Dashboard (Phase 5–6)

```text
/eval (Server Component)
  └─ await io() → getAuthState() → getEvalPageData(workspaceId, ?run=id)
       ├─ eval_runs (workspace-scoped, latest 10)
       ├─ eval_run_items + eval_predictions (joined by run_id)
       ├─ computeEvalMetrics → accuracy, counts, confusion matrices
       ├─ buildPromptComparison → completed runs only (v1 vs v2)
       └─ buildOptimizationResults → baseline v1 vs newest candidate

EvalClient (Client Component)
  ├─ POST /api/eval/runs        create run + copy 100 expected labels (no AI call)
  ├─ POST /api/eval/runs/:id/step  runTriage on ≤5 items, insert predictions
  └─ router.refresh()          reload persisted history/metrics

/dashboard (Server Component)
  └─ await io() → getAuthState() → getDashboardData(workspaceId, range, now)
       ├─ ticket_queue_view     totals, breakdowns, triage times, volume
       ├─ ticket_replies        approved-without-edit drafts
       └─ ai_call_logs          recent AI activity metadata
```

- **Ground truth**: expected labels live in the immutable dataset module and are
  copied into `eval_run_items` when a run starts. Metrics join predictions back
  to those stored labels; model output is never treated as expected.
- **User-initiated**: `/eval` renders persisted history only. AI calls begin on
  the start button and continue in bounded batches, so no provider call happens
  during page load or prerendering.
- **Prompt versions**: `runTriage` accepts an optional `promptVersion` and
  defaults to the runtime `v1`. The eval route may select `v2` or `v3`; the
  intake path does not pass a version, so Phase 2 behaviour is unchanged.
- **Prompt registry**: `src/lib/ai/prompts/triage-prompts.ts` resolves every
  registered version to its own system prompt and message builders.
  `src/lib/prompt-versions.ts` is the client-safe registry (order, labels,
  descriptions, default). Prompt files are immutable once their results are
  recorded; a new candidate is a new file plus a registry entry.
- **V3 candidate**: the Phase 6 prompt adds an explicit decision order, tighter
  billing/bug/account boundaries, evidence-based urgency rules that resist
  tone/keyword inflation, category-driven team assignment, a confidence rubric,
  and stricter JSON-shape instructions. It is evaluation-only.
- **No invented comparison**: V1 vs V2 appears only when both versions have
  completed runs with real predictions. Failed/running runs are excluded.
- **Optimization results**: `src/lib/eval/optimization.ts` derives per-category
  accuracy from each run's category confusion matrix, field deltas, improved/
  degraded/unchanged categories, failed-call deltas, top confusions, and the
  best measured prompt. Baseline is the pinned runtime version and candidate is
  the newest registered version; an unrun candidate is shown as pending.
- **Same-dataset rule**: deltas, category changes and the best-prompt call are
  withheld unless baseline and candidate share `dataset_version` and
  `dataset_size`. A mismatch is reported, never averaged.
- **Dashboard honesty**: every number is aggregated from rows visible under
  RLS. With no rows the page shows an explicit empty state; when a query fails
  it shows no metrics at all.
- **Prompt comparison runs on the same dataset**: the latest completed run per
  version is used, and the UI notes when the dataset versions differ.
- **Runtime default is not automatic**: the optimization view never changes
  `DEFAULT_TRIAGE_PROMPT_VERSION`. Switching from V1 requires a completed,
  same-dataset benchmark and explicit approval.

## 6. Design Reference Mapping

- **Sidebar (`01-sidebar-pointsale.jpg`)**: Collapsible left rail with workspace brand header, collapse toggle, navigation group (`Queue`, `Eval`, `Dashboard`, `Knowledge Base`) with active pill card, real count badge on `Queue`, and bottom user profile + role + logout menu.
- **Login (`02-login-ailabs.webp`)**: Centered single-column form section (no right-side illustration), clean label/input stack, password visibility toggle, inline error alert, and dark charcoal primary submit button.
- **Queue (`03-queue-supportai.png`)**: Dense table, urgency-first ordering, critical-row tint, confidence and human-review markers.
- **Ticket Detail (`04-ticket-detail-intercom.webp`, `05-ticket-detail-helpdesk.webp`)**: Details/Copilot tabs, right-side panel, priority badges, status stepper, details grid.
- **Eval (`06-eval-supportai.png`)**: Stat cards, confusion matrices, V1 vs V2 comparison, incorrect-ticket table.
- **Dashboard (`07-dashboard-northstar.webp`)**: Top statistic cards and restrained chart styling.
- **Knowledge Base (`08-knowledge-base-jasper.png`)**: Search, filters, tags, and a document table.

## 7. Provisioning First Support Agent & Support Lead Accounts

Public signup is disabled. To provision the initial accounts:
1. Apply `supabase/migrations/20261211000001_phase1_foundation.sql` to create the tables, RLS policies, and the seeded `TriageOS Demo Workspace` (`00000000-0000-0000-0000-000000000001`).
2. Create two users in **Supabase Dashboard -> Authentication -> Users -> Add User** (e.g., `agent@triageos.local` and `lead@triageos.local`).
3. Insert corresponding rows into `public.profiles` with `role = 'agent'` and `role = 'lead'` referencing their `auth.users.id` and `workspace_id = '00000000-0000-0000-0000-000000000001'` (see `supabase/README.md` for the SQL snippet).
