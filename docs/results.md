# Results — TriageOS

## Status

- Phase 1 (foundation, auth, shell) — complete.
- Phase 1.1 (session stability, signup, Google OAuth, prerender fixes) — complete.
- Phase 2 (AI triage engine + schema validation) — complete.
- Phase 2.1 (runtime provider switched to Gemini, DeepSeek preserved) — complete;
  live classification verified on `gemini-3.5-flash-lite` (see the timeout
  investigation below).
- Phase 3 (Queue, Ticket Detail `/queue/[id]`, and Agent Corrections) — complete.
- Phase 4 (Knowledge Base, grounded AI reply drafting, approve/edit/reject workflow) — complete.
- Phase 5 (Evaluation suite `/eval`, operational dashboard `/dashboard`, tests, docs) — complete.
- Phase 6 (immutable V3 candidate, prompt optimization results view, benchmark comparison tests, docs) — complete.
- Migrations 4–8 are present in `supabase/migrations/`. Migration 6 was
  applied and verified at the PostgREST level (column counts, FK embeds, object
  reachability). Migrations 7 (`...0007_phase5_eval.sql`) and 8
  (`...0008_phase6_prompt_versions.sql`) are additive and must be applied before
  `/eval` can persist runs or accept a V3 run.
- Current verification: **118/118 unit tests**, `npm run typecheck` exit 0,
  `npm run lint` exit 0, `npm run build` exit 0.

## Phase 2 Verification

- **Unit tests (`npm test`)**: 46/46 passing
  - 10 Phase 1 tests (auth schema, route guards, profile normalization, intake)
  - 24 Phase 2 tests (`tests/phase2.test.ts`): all allowed enum combinations,
    invalid category/urgency/team, confidence out of range / NaN / Infinity /
    wrong type, missing fields, extra keys, empty and over-long reasons,
    malformed JSON, fenced/prose JSON extraction, valid classification,
    low-confidence flagging, one corrective retry, retry exhaustion,
    timeout/rate-limit/provider-error handling, bounded deadline, threshold
    configuration, missing credentials, unsupported provider, DeepSeek adapter
    HTTP/timeout mapping, ticket persistence when AI fails, triage-write
    failure, AI log contents, and workspace scoping.
  - 12 Gemini tests (`tests/gemini.test.ts`): prompt/structured-output request
    shape, thinking-level mapping per model family, token usage mapping and
    missing usage, invalid JSON handled by the engine's single retry, retry
    exhaustion, HTTP 429/5xx and network error mapping, no retry on provider
    error, abort/timeout, empty completion, default provider and model
    overrides, DeepSeek still resolvable, missing API key, unsupported provider.
- **TypeScript (`npm run typecheck`)**: passed (`tsc --noEmit`, exit 0).
- **ESLint (`npm run lint`)**: passed (exit 0, no warnings).
- **Production build (`npm run build`)**: passed with the Google GenAI SDK
  bundled into the server route. `/api/tickets` remains dynamic; `/queue` and
  `/eval` remain partially prerendered; the `io()` fixes from Phase 1.1 are
  untouched.

## Runtime Provider (Phase 2.1)

- `AI_PROVIDER=gemini` is the default; `AI_PROVIDER=deepseek` still works.
- Gemini uses the official `@google/genai` SDK with `GEMINI_API_KEY` and
  `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
- The adapter requests JSON output with a response schema derived from the Zod
  enums, minimizes thinking on Gemini 3 (Gemini 3.8 rejects `MINIMAL`, so it
  gets `LOW`), disables thinking on Gemini 2.5, adds no transport-level retries
  on top of the engine's single corrective retry, maps HTTP 429 to
  `rate_limited`, other HTTP failures to `provider_error`, aborts to `timeout`,
  and transport failures to `network_error`.
- Token usage is captured on the normalized completion only when the provider
  reports finite numbers. It is not persisted, and `cost_usd` remains NULL.

## Live AI Test

Performed with the configured server-side key through the real pipeline
(provider factory → prompt v1 → engine → Zod validation) using
`scripts/live-triage-check.ts`. The script makes one provider call, writes
nothing to Supabase, and prints no credentials.

- **Default model `gemini-3.5-flash-lite`**: 5/5 valid classifications in
  1,342–1,837 ms, one attempt each, `needsHumanCheck = false`,
  `logStatus = success`.
- **`gemini-3.5-flash`** (same key, `GEMINI_MODEL` overridden for the check):
  valid classification in 1,866 ms when it answered, but 4 of 6 repeated runs
  aborted at the 4,500 ms per-call ceiling — the same signature as the
  `7adbcd0d` incident below.
- **`gemini-3.8-flash`**: not usable for triage. The provider returned HTTP `503`
  ("high demand") on most attempts, took 4,531 ms with no thinking config, and
  rejects `thinkingLevel: MINIMAL` with HTTP `400` ("Thinking level MINIMAL is
  not supported for this model"). The adapter now sends `LOW` for 3.8, which the
  model accepts.

No cost figure is reported because none is reliably available. To re-run the
check later:

```powershell
node --env-file=.env.local --import tsx scripts/live-triage-check.ts
```

## Incident: Ticket `7adbcd0d` Triage Timeout

The ticket was saved but triage timed out and was flagged for human review.

**What the code does.** The ticket row is inserted before any AI call; the AI
stage then gets one 5,000 ms budget (`TRIAGE_TIMEOUT_MS`) with a 4,500 ms
per-call ceiling (`TRIAGE_ATTEMPT_TIMEOUT_MS`). Only a malformed-schema reply is
retried, so a provider timeout is a single call. Triage persistence and
`ai_call_logs` inserts run after the AI stage and do not consume its budget.

**Where the time went.** A failed run reports `latencyMs` equal to the ceiling
(4,504–4,523 ms) with `errorCode = timeout`, which is the abort firing while the
provider was still generating — not database or logging time. Reproduced
through the real pipeline: 4 of 6 runs on `gemini-3.5-flash` ended that way,
against 1,210–3,611 ms on the runs that answered. The provider list, direct
SDK probes and the app pipeline were compared to rule out other causes.

**Ruled out.**

- *Hidden SDK retries.* The `@google/genai` client only retries when
  `httpOptions.retryOptions` is passed; without it, `apiCall` makes exactly one
  request. A synthetic 429 produced one HTTP call and an immediate error in both
  modes, so retries were not consuming the budget.
- *Thinking tokens.* Thinking is already bounded (`MINIMAL` on Gemini 3,
  `budget: 0` on Gemini 2.5). Per-call latency still varied by more than 3 s on
  `gemini-3.5-flash` with identical input.
- *Ticket insertion / persistence / logging.* Those are separate awaited
  database round trips outside the AI budget, and the failed-run latency matches
  the 4,500 ms ceiling exactly rather than a database timeout.

**Cause.** The configured model (`gemini-3.5-flash`) had a latency distribution
that regularly crossed the 4,500 ms per-call ceiling. The timeout, the human
review flag and the `timeout` log status were all correct behaviour; the model
choice was not viable for a 5-second budget.

**Fix (minimal).**

- Default model is now `gemini-3.5-flash-lite`: 5/5 live runs at 1.3–1.8 s,
  structured output valid every time. `GEMINI_MODEL` still overrides it.
- Gemini 3.8 gets `thinkingLevel: LOW` instead of `MINIMAL`, so configuring it
  fails on provider capacity at worst instead of systematically returning 400.
- No change to the 5,000/4,500 ms budgets, the retry policy, the threshold, the
  human-review fallback, the prompt, the schema or the logging shape. An earlier
  attempt to set `retryOptions` was reverted after the SDK was found not to
  retry by default.

**Not verified.** The `ai_call_logs` row for `7adbcd0d` could not be read: the
table is workspace-scoped by RLS, the project has no service-role key available
locally, and signups require email confirmation. The conclusion above comes from
the code path plus a live reproduction of the identical failure signature. To
confirm the row, run in the SQL Editor:

```sql
select provider, model, status, latency_ms, error_code, started_at, completed_at
from public.ai_call_logs
where ticket_id::text like '7adbcd0d%'
order by created_at;
```

## Database State (through Phase 6)

- Migrations applied manually in order: `...0001` through `...0006`; the Phase 5
  and 6 migrations `...0007` and `...0008` are the remaining manual steps.
- Post-migration REST verification for Migration 6 passed: `knowledge_documents`
  11/11 columns, `ticket_replies` 19/19 columns, `ai_call_logs` 4 new + 13 base
  columns, all 8 FK embeds resolved, and all three objects were reachable via
  PostgREST after a schema reload.
- Catalog-level checks (RLS flags, policy definitions, triggers, indexes,
  grants) still require a database connection string, service-role key, or
  Supabase access token; none is available locally. `supabase/README.md`
  includes read-only verification SQL for each migration.
- Existing tickets, RLS policies, status values and auth flows are unchanged by
  Migrations 5–8.

## Remaining Blockers / Notes

- Apply Migration 7 before starting an evaluation run; without
  `eval_runs`/`eval_run_items`/`eval_predictions`, `/eval` shows its load error
  and no run can be created.
- Apply Migration 8 before running V3; Migration 7's `prompt_version` check only
  allows `v1`/`v2`.
- Do not put `gemini-3.8-flash` or `gemini-3.5-flash` on the triage path: 3.8 is
  capacity-limited and 3.5 crossed the 4,500 ms per-call ceiling in repeated
  live runs. `gemini-3.5-flash-lite` is the verified default; re-measure before
  switching to any other model.
- Authenticated browser QA for Phase 4/5 (knowledge CRUD, reply drafting,
  approve/reject, starting a real eval run, dashboard with live data) still
  needs a signed-in test account; no credentials are stored in the repository.

## Phase 3 Verification

- **Unit tests (`npm test`)**: 76/76 passing (10 Phase 1, 24 Phase 2, 12 Gemini, 30 Phase 3).
  Phase 3 tests (`tests/phase3.test.ts`) cover filter parsing, PostgREST search
  sanitization, workspace-scoped query planning, pagination bounds, urgency
  ranking/tones, triage state mapping, confidence formatting, waiting time
  formatting, correction validation, role/workspace authorization, immutable
  `original_value` preservation, and ticket status stepper helpers.
- **TypeScript (`npm run typecheck`)**: passed (`tsc --noEmit`, exit 0).
- **ESLint (`npm run lint`)**: passed (exit 0).
- **Production build (`npm run build`)**: passed (`next@16.5.1` Turbopack,
  `cacheComponents: true`, `partialPrefetching: true`). `/queue`, `/queue/[id]`,
  and `/queue/new` remain partially prerendered with `io()` intact;
  `/api/tickets/[id]/corrections` is dynamic.
- **Playwright & API QA (`node --env-file=.env.local scripts/qa-phase3.mjs`)**: passed (exit 0).
  Verified unauthenticated redirects (`/queue`, `/queue/new`, `/queue/[id]` -> `/login`
  with no loops), malformed ID rejection, desktop `/login` rendering without
  horizontal overflow (`1440x900` and `1280x800`), unauthenticated corrections API
  guards (`400` malformed ID, `401` anonymous, `400` invalid JSON, `405` GET),
  and live Supabase REST schema probe (`ticket_corrections` -> `200`,
  `ticket_queue_view` -> `200`).
- **Remaining manual tests (authenticated session)**: end-to-end signed-in QA
  for Queue rendering with live rows, search/filter URL updates, Critical row
  styling, Ticket Detail navigation, category/urgency correction persistence &
  history, and cross-workspace isolation.

## Phase 4 Verification

- **TypeScript (`npm run typecheck`)**, **ESLint (`npm run lint`)**, and
  **production build (`npm run build`)** passed before Phase 5 started.
- **Existing unit tests**: 76/76 passing at the Phase 4 baseline.
- **Migration 6 applied manually**; PostgREST verification confirmed
  `knowledge_documents` (11 columns), `ticket_replies` (19 columns),
  `ai_call_logs` additions (`operation`, `prompt_tokens`, `completion_tokens`,
  `total_tokens`), all 8 FK embeds, and object reachability.
- **Not verified:** catalog-level RLS/trigger/index inspection and authenticated
  end-to-end knowledge/reply QA (no database credentials or signed-in test user).

## Phase 5 Verification

- **Unit tests (`npm test`)**: **100/100 passing** (10 Phase 1, 24 Phase 2,
  12 Gemini, 30 Phase 3, 24 Phase 5). `tests/phase5.test.ts` covers:
  - dataset size, unique keys/subjects, strict row validation, category/urgency/
    team coverage, and duplicate detection;
  - field and overall accuracy, correct/incorrect counts, failed calls staying in
    the denominator, null accuracy for empty runs, confusion matrices (including
    the explicit `unclassified` column), and incorrect-ticket listing;
  - run state transitions (only `running -> completed|failed`, terminal runs
    frozen), progress clamping, agent/lead role checks, workspace authorization,
    and status labels;
  - strict start/step payload validation and batch bounds;
  - prompt comparison (both versions required, completed runs only, latest run
    wins, failed/running runs excluded, null-safe percentage delta);
  - dashboard range parsing, category/urgency/team breakdowns, average triage
    time, volume buckets for 7-day and all-time ranges, approved-without-edit
    drafts (missing final body is not “unchanged”), and duration formatting;
  - prompt registry defaults (`v1` runtime, `v2` eval-only) and physical
    separation of prediction records from expected labels.
- **TypeScript (`npm run typecheck`)**: passed (`tsc --noEmit`, exit 0).
- **ESLint (`npm run lint`)**: passed (exit 0, no warnings).
- **Production build (`npm run build`)**: passed on `next@16.5.1` (Turbopack,
  Cache Components, Partial Prefetching). `/eval` and `/dashboard` are partially
  prerendered with `await io()` before session/data reads; the two eval API
  routes are dynamic.
- **No AI call on page load**: `/eval` only reads stored runs. Provider calls
  begin from the explicit run button and process at most 5 dataset tickets per
  step request.
- **Migration 7** is written and documented but **not applied** to the hosted
  project during this work.

## Phase 5 Limitations

- V1 vs V2 comparison is empty until a completed run exists for both versions.
  This is intentional; no placeholder percentages are rendered.
- Evaluation metrics cover category, urgency, and team accuracy exactly as
  labelled. They are not a measure of reply quality or customer satisfaction.
- The dashboard aggregates up to 5,000 ticket rows and 2,000 reply rows per
  range read in the browser session. That is sufficient for the demo workspace;
  server-side rollups would be needed at much larger volumes.
- `ticket_replies.created_at` is the range filter for approved-without-edit
  drafts (replies created in the selected window), not `approved_at`.
- Authenticated end-to-end QA of a live evaluation run still requires a signed-in
  account and applied Migrations 7 and 8.

## Phase 6 Prompt Review

V1/V2 were reviewed against the 100 labelled tickets (billing 25, bug 25,
account 20, feature_request 15, general 15). The review identified these
instruction-level risks; it is a qualitative review, **not** a measured result:

- **Billing vs bug**: V2's "choose the outcome" rule is directionally right but
  leaves charge-caused-by-defect cases under-specified. V3 makes the customer's
  requested outcome the first decision.
- **Account vs bug**: V2 says "login is broken is account unless broader
  outage", which can misclassify a login page server error (`bug`) or an
  identity-provider lockout (`account`). V3 separates functional login-route
  failures from credential/MFA/invitation/per-workspace access problems.
- **Feature request vs general**: V2 does not distinguish asking for a new
  capability from asking how to use an existing one. V3 adds that boundary.
- **Team assignment**: V2 sends all integrations and exports to `tech`, but the
  dataset assigns Slack/CSV/SSO/export feature requests to `success` and only
  API/webhook/developer-platform requests to `tech`. V3 narrows the exception.
- **Urgency inflation**: V1/V2 mention ignoring angry tone but still define
  urgency loosely. V3 ties every level to stated evidence and explicitly rejects
  "urgent"/"ASAP"/capitalisation as escalation signals.
- **Output reliability**: V3 states the exact key order, forbids extra keys and
  requires the reply to start with `{` and end with `}`, reducing schema retries
  (unmeasured until a live run exists).

The dataset was not changed, so V1, V2 and V3 remain directly comparable on
`dataset_version = 2026-12-12`.

## Phase 6 Verification

- **Unit tests (`npm test`)**: **118/118 passing** (10 Phase 1, 24 Phase 2,
  12 Gemini, 30 Phase 3, 24 Phase 5, 18 Phase 6). `tests/phase6.test.ts` covers:
  - registry order, labels/descriptions, V1 runtime default, and resolution of a
    distinct prompt definition for every registered version;
  - prompt immutability via pinned SHA-256 hashes for V1, V2 and V3, and
    correction-prompt behaviour;
  - benchmark consistency (same dataset version **and** size), completed-run
    exclusion, and pending/unrun candidate handling;
  - field and per-category accuracy comparison, signed percentage-point deltas,
    improved/degraded/unchanged category separation, failed-call denominators
    and failed-call deltas, best-prompt tie-breaking, and confusion weaknesses;
  - API authorization (agent/lead roles, workspace boundaries) and strict
    prompt-version validation, including acceptance of `v3` and rejection of
    unregistered versions.
- **TypeScript (`npm run typecheck`)**: passed (`tsc --noEmit`, exit 0).
- **ESLint (`npm run lint`)**: passed (exit 0, no warnings).
- **Production build (`npm run build`)**: passed on `next@16.5.1`; `/eval` remains
  a partial prerender with `await io()` before the session/data read.
- **V3 is evaluation-only**: `DEFAULT_TRIAGE_PROMPT_VERSION` is still `v1`, and
  the intake path does not pass a prompt version. V3 is selectable from `/eval`.
- **No live benchmark results**: Migrations 7 and 8 are not applied to the hosted
  project and no signed-in test account exists locally, so no real V1/V2/V3
  accuracy, delta or best-prompt figures were produced. The unit-test figures
  use synthetic fixtures to verify the math; they are **not** production
  benchmark results and must not be reported as such.

## Phase 6 Limitations

- The optimization view compares the pinned baseline (V1) with the newest
  registered candidate (V3). Older candidates remain visible in the Phase 5
  V1-vs-V2 panel but are not the Phase 6 headline comparison.
- Per-category accuracy is derived from the stored category confusion matrix.
  Categories with zero expected tickets show `—` and are excluded from deltas.
- A candidate run and baseline run must share both dataset version and size.
  Otherwise deltas, category changes and the best-prompt call are withheld by
  design.
- "Best measured prompt" is a descriptive ranking of the latest completed run
  per version; it is not a statistical significance test.
- V3 has not been executed against the live provider, so its classification
  quality is unknown until a completed run exists. The runtime default must not
  change based on the pending state.
- Migration 8 only widens the prompt-version check; catalog-level verification
  still requires database credentials.

