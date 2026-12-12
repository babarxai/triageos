# Technical Decisions — TriageOS

## TD-001: Single Demo Workspace Model for Phase 1
- **Decision**: Seed a single default workspace (`TriageOS Demo Workspace`) in SQL migrations and associate all Phase 1 profiles and tickets with it via `workspace_id`.
- **Rationale**: Multi-company administration is explicitly out of scope for Phase 1, while keeping `workspace_id` + RLS in place ensures tenant isolation from day one.

## TD-002: Real Supabase Auth Only (No Public Signup or Mock Auth)
- **Decision**: Use Supabase `signInWithPassword` exclusively for authentication; do not expose public `/signup` or fake local auth bypasses.
- **Rationale**: Enterprise support operations require controlled account provisioning. First Support Agent and Support Lead accounts are created via Supabase Auth Dashboard/CLI and linked to `public.profiles` with `role` set to `'agent'` or `'lead'`.

## TD-003: Design Reference Fidelity & File Mapping
- **Decision**: Map `01-sidebar-pointsale.jpg` strictly to the collapsible App Sidebar (excluding PointSale domain labels and promo card) and `02-login-ailabs.webp` strictly to the centered Login form (excluding the right-side illustration and OAuth buttons).
- **Rationale**: Preserves clean enterprise SaaS aesthetics while keeping Phase 1 focused and uncluttered. Note that in `/design-references/`, `04-ticket-detail-intercom.webp` contains the Helpdesk stepper/details layout and `05-ticket-detail-helpdesk.webp` contains the Intercom Details/Copilot right panel; both will be combined in Phase 2 Ticket Detail.

## TD-004: Graceful Handling of Unconfigured Supabase Environments
- **Decision**: When `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` is missing, display a clear configuration banner on `/login` and return structured `503` JSON from `/api/tickets` rather than crashing with unhandled exceptions.
- **Rationale**: Allows the app to build, run locally, and communicate setup requirements clearly before credentials are provided.

## TD-005: Initial Ticket Status `awaiting_triage`
- **Decision**: New tickets created via `POST /api/tickets` default to `status = 'awaiting_triage'` and `source = 'manual'`.
- **Rationale**: Separates Phase 1 intake from Phase 2 AI classification while establishing the full lifecycle constraint in PostgreSQL.

## TD-006: Session Presence and Profile Presence Are Separate Auth States
- **Decision**: `getAuthState()` returns `unauthenticated`, `profile_unavailable`, or `authenticated`. Redirects (`proxy.ts`, `/`, `/login`, `/signup`) depend only on session presence. The `(app)` shell renders a terminal "Workspace access not ready" screen with retry/sign-out when a session exists but its profile cannot be read.
- **Rationale**: The previous single nullable context made a missing profile look like "signed out", so `/queue` redirected to `/login`, while the proxy redirected any authenticated session from `/login` back to `/queue` — an infinite loop. A session with a broken profile is a data/provisioning problem, not a reason to redirect.

## TD-007: Refreshed Supabase Cookies Survive Proxy Redirects
- **Decision**: `updateSession()` copies every cookie written by `supabase.auth.getUser()` onto the redirect response it returns.
- **Rationale**: Supabase rotates refresh tokens. Returning a bare `NextResponse.redirect()` discarded the new cookies, leaving the browser with an already-consumed refresh token — the user appeared randomly signed out after a navigation or reload.

## TD-008: Hard Navigation for Auth Transitions
- **Decision**: Sign-in, sign-up-with-session, sign-out, and the account-unavailable screen use `hardNavigate()` (document-level navigation) instead of `router.replace()` + `router.refresh()`.
- **Rationale**: Auth transitions change the cookies the server reads. A single document request guarantees the next render is produced with the new session state and discards any RSC payload fetched while signed out. It removes the replace/refresh race that produced "sometimes queue, sometimes login".

## TD-009: Google OAuth via Supabase, Relative Callback Redirects
- **Decision**: The login page starts Supabase OAuth (`provider: "google"`, `redirectTo: <origin>/auth/callback`); `/auth/callback` exchanges the code server-side and redirects with a relative `Location`. The Google Client ID/Secret exist only in the Supabase dashboard. Provider availability is read from the public `/auth/v1/settings` endpoint so an unconfigured project shows a setup error instead of a raw GoTrue page.
- **Rationale**: Keeps tokens server-side, avoids putting OAuth secrets in the frontend, prevents open redirects (single-segment `next` validation + relative Location), and keeps the browser on the origin where the PKCE verifier cookie was set.

## TD-010: `await io()` in `AuthenticatedShell`, Not in `AppShellLayout`
- **Decision**: The protected shell calls `await io()` from `next/cache` immediately before `getAuthState()`. The outer `AppShellLayout` keeps only the `<Suspense>` fallback, which remains prerenderable.
- **Rationale**: With `partialPrefetching: true`, `cookies()` resolves during runtime prerendering, so Supabase's session load (`__loadSession()` compares `expires_at * 1000` with `Date.now()`) executed inside a prerender and failed the Cache Components unstable-value check on **every** route in the group (`/queue`, `/eval`, …). `io()` is the documented fix for "synchronous IO after request data" and marks only the request-dependent region as dynamic; the static shell still ships instantly. Putting `io()` in `AppShellLayout` would have made the fallback depend on IO for no reason.
- **Note**: Route-level time reads are still avoided where possible — the ticket form initialises its `datetime-local` default after hydration (browser timezone), and ticket timestamps are parsed from database values rather than generated.

## TD-011: `account` Is the Stored Category; UI Shows "Account / Login"
- **Decision**: Triage categories are stored as `billing | bug | account | feature_request | general`. "account" covers login/access issues; the UI label is "Account / Login".
- **Rationale**: The FRD prose says "account/login" but its JSON example says "account". A single stable enum keeps the database, API, prompts and tests aligned; presentation can change without a migration.

## TD-012: Provider-Agnostic AI Layer, DeepSeek as the First Runtime Provider
- **Decision**: `src/lib/ai/` contains provider types, error codes, the DeepSeek adapter and a `resolveAiProvider()` factory. API routes depend on the `AiProvider` interface only. Credentials (`DEEPSEEK_API_KEY`) are read from `process.env` in Route Handler code and never imported by Client Components.
- **Rationale**: Model/provider churn is expected. Isolating HTTP shape, auth headers, timeout handling and response parsing keeps the engine and routes vendor-neutral, and keeps secrets out of the browser bundle. Selecting a different model is an env change (`DEEPSEEK_MODEL`).
- **Update**: The runtime provider is now Gemini (TD-018). DeepSeek remains implemented and selectable with `AI_PROVIDER=deepseek`; the interface and factory described here are unchanged.

## TD-013: Strict Zod Validation of Every Model Response
- **Decision**: Model output is parsed as JSON, then validated by `triageClassificationSchema` (strict object, exact enums, finite confidence in [0, 1], one-line reason 3–280 chars). Unvalidated output is never persisted or returned.
- **Rationale**: LLM output is untrusted input. Unknown keys, wrong types, out-of-range confidence and empty/verbose reasons are the realistic failure modes, and each has a deterministic rejection path.

## TD-014: One Corrective Retry, Only for Invalid JSON or Schema Failures
- **Decision**: A malformed or schema-invalid reply is retried exactly once with a correction instruction that includes the rejected reply. Provider errors, timeouts and rate limits fail immediately.
- **Rationale**: Prompt-format mistakes are cheap to correct and often transient; retrying a down/rate-limited provider burns the latency budget and risks duplicate spend. Bounded retries keep the AI stage inside `TRIAGE_TIMEOUT_MS` and prevent duplicate calls beyond the single intended correction.

## TD-015: 0.70 Is an Operating Threshold, Not a Calibrated Probability
- **Decision**: `TRIAGE_CONFIDENCE_THRESHOLD` defaults to `0.70`. Below it, `needs_human_check = true` and ticket status becomes `in_review`; confident automation sets `triaged`; a failed attempt keeps `awaiting_triage` with `triage_status = 'failed'`. Existing Phase 1 status values and meanings are unchanged.
- **Rationale**: The model's self-reported confidence is not statistically calibrated. The threshold only decides routing to a human; it must be tunable from configuration and documented as an initial operating value.

## TD-016: Append-Only AI Call Log, No Content and No Invented Cost
- **Decision**: `public.ai_call_logs` stores one row per provider call: workspace/ticket ids, provider, model, prompt version, bounded status, timestamps, latency, `error_code`, and `cost_usd` (NULL unless reliably known). It stores no ticket subject/body, prompt text, credentials, or stack traces. RLS grants workspace-scoped `SELECT`/`INSERT` only.
- **Rationale**: Operational visibility without turning the log into a second copy of customer data or leaking cost figures we cannot verify. Append-only prevents retroactive tampering with audit records.

## TD-017: One Triage Run per Ticket, Ticket Persisted First
- **Decision**: The ticket is inserted before any provider call. The intake handler invokes triage once per newly created ticket; the only additional provider call is the engine's single schema correction. Repeated AI calls are impossible inside one request because retries never re-enter intake.
- **Rationale**: A slow or failing provider must never lose a submitted ticket or trigger a duplicate classification. Persisting first makes "saved but untriaged" a valid, reviewable state.

## TD-018: Gemini (Google AI Studio) Is the Runtime Provider; DeepSeek Is Preserved
- **Decision**: `AI_PROVIDER=gemini` (the default) selects `src/lib/ai/gemini.ts`, built on the official `@google/genai` SDK with a Google AI Studio API key (`GEMINI_API_KEY`) and a configurable model (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`). `AI_PROVIDER=deepseek` still selects the existing adapter. Both implement the unchanged `AiProvider` interface.
- **Rationale**: The product needs a current runtime provider without reworking the triage engine. Keeping one adapter per vendor — and one factory branch — means prompt, Zod validation, retry policy, threshold and persistence stay provider-neutral. DeepSeek is retained rather than deleted so switching back is an env change.
- **Structured output**: Gemini is asked for `application/json` with a response schema whose enums are imported from `src/lib/validations/triage.ts`, so the generation constraint cannot drift from the validator. This is a hint only: the engine still parses and Zod-validates every reply and still owns the single corrective retry.
- **Thinking budget**: Gemini 3 models think before emitting output, which alone can exhaust the 4.5-second per-call budget. The adapter requests the minimal thinking level for Gemini 3 and disables thinking for Gemini 2.5; older models get no thinking config. Gemini 3.8 rejects `MINIMAL` with HTTP 400, so models from 3.8 onward get `LOW`, the lowest level they accept. No non-Gemini provider is affected.
- **Retry ownership**: the adapter passes no `httpOptions.retryOptions`, so the SDK makes exactly one HTTP request per `complete()` call. The SDK only retries when retry options are supplied, and transport retries would silently multiply provider calls the engine and `ai_call_logs` record as one attempt.
- **Usage and cost**: Provider-reported prompt/candidate/total token counts are mapped onto `AiCompletion.usage` when finite. They are not persisted and `cost_usd` stays NULL; no token or price figure is ever estimated.
- **Live status**: `gemini-3.5-flash-lite` answered 5/5 controlled live runs in 1.3–1.8 s with a valid classification. `gemini-3.5-flash` crossed the 4,500 ms per-call ceiling in most repeated runs and `gemini-3.8-flash` was capacity-limited (HTTP 503), which is why the default is the lite model. Model behaviour must be re-measured before changing `GEMINI_MODEL`.



## TD-019: Knowledge Grounding and an Immutable Reply Draft
- **Decision**: Reply drafting reads only active `knowledge_documents`; the generated `draft_body` is stored once and protected by a trigger, while agents edit `final_body` and set `approved` / `rejected`.
- **Rationale**: Grounding answers in workspace-owned FAQ/policy documents reduces invented support advice. Preserving the AI draft separately from the human-edited final body makes "approved without edits" measurable on the dashboard and keeps an audit trail of what the model actually said.

## TD-020: Evaluation Ground Truth Lives Only in the Dataset
- **Decision**: The 100-ticket labelled dataset in `src/lib/eval/dataset.ts` is the single source of expected category/urgency/team. A run copies those labels into `eval_run_items`; `eval_predictions` stores model output only. Metrics join predictions to stored expected labels.
- **Rationale**: Using model output as expected data would make every prompt look perfect. Physical separation prevents accidental label leakage and makes the data model explainable during review.

## TD-021: Evaluation Runs Are User-Initiated and Batched
- **Decision**: `/eval` loads stored history only. Starting a run is an explicit button action; the client then advances the run in batches of at most 5 tickets through `POST /api/eval/runs/[id]/step`.
- **Rationale**: Running 100 provider calls during page load would be slow, costly, and impossible to cancel. Batching keeps requests inside serverless timeouts, surfaces progress, and preserves partial results if a later batch fails.

## TD-022: Prompt V2 Is Evaluation-Only; V1 Stays the Runtime Default
- **Decision**: `runTriage` accepts an optional prompt version and defaults to `v1`. Intake does not pass a version. Evaluation runs may select `v2` from the prompt registry.
- **Rationale**: Changing the runtime prompt while evaluating it would mix product traffic with the experiment and could regress Phase 2 behaviour. Keeping a registry and explicit version parameter allows comparison without changing intake semantics.

## TD-023: Prompt Comparison Uses Completed Runs Only
- **Decision**: V1 vs V2 displays the latest completed run per version. Running or failed runs are excluded. If one version has no completed run, the UI explains what is missing instead of showing a placeholder percentage.
- **Rationale**: Partial or failed runs have different denominators, so comparing them would misrepresent quality. Real, completed evidence is the only honest basis for a prompt decision.

## TD-024: Dashboard Metrics Are Real Workspace Aggregates
- **Decision**: `/dashboard` aggregates `ticket_queue_view`, `ticket_replies`, and `ai_call_logs` for the signed-in workspace. A range filter selects UTC day starts (7/30/90 days or all time). Empty results show an empty state; query failures show no metrics.
- **Rationale**: Operational dashboards are trusted for prioritisation, so fabricated or silently stale numbers are worse than an empty state. Deriving everything from RLS-visible rows keeps the dashboard consistent with the Queue.

## TD-025: Evaluation Records Are Workspace-Scoped, Append-Only Evidence
- **Decision**: `eval_runs`, `eval_run_items`, and `eval_predictions` are protected by workspace-scoped RLS. Runs transition only `running -> completed|failed`; terminal runs are frozen. Items and predictions have no update/delete policy.
- **Rationale**: Evaluation history should not be editable after the fact. Append-only predictions plus immutable expected labels make metrics reproducible and prevent cross-workspace reads even if a route forgets a filter.

## TD-026: Prompt Versions Are Immutable Files, Never Edited in Place
- **Decision**: V1 and V2 prompt text is frozen and pinned by SHA-256 in `tests/phase6.test.ts`. Phase 6 adds `triage-v3.ts` as a new file plus a registry entry in `triage-prompts.ts` and `prompt-versions.ts`. Any further change is a new version file.
- **Rationale**: Evaluation results are only meaningful if the prompt that produced them is recoverable and unchanged. Editing a recorded prompt would silently invalidate every historical comparison and make regressions impossible to attribute.

## TD-027: V3 Is an Evaluation Candidate; V1 Stays the Runtime Default
- **Decision**: `DEFAULT_TRIAGE_PROMPT_VERSION` remains `v1`. Intake never passes a prompt version. V3 is selectable only from `/eval`, and the results view cannot change the default.
- **Rationale**: Prompt optimization must not leak into production traffic before it is measured. Keeping the runtime default pinned prevents an unverified candidate from changing customer-facing triage, and an explicit approval step keeps the switch auditable.

## TD-028: Deltas Require One Dataset; Otherwise They Are Withheld
- **Decision**: `buildOptimizationResults` only produces percentage-point deltas, category changes and a best-prompt call when baseline and candidate completed runs share both `dataset_version` and `dataset_size`. Mismatches render the two runs with a warning and no comparison.
- **Rationale**: Accuracy differences across different datasets or denominators are not improvements, they are different questions. Withholding the delta is more honest than presenting an apples-to-oranges percentage.

## TD-029: The Optimization View Targets the Newest Registered Candidate
- **Decision**: The baseline is always the pinned runtime version. The candidate is the newest registered version (currently V3), even when only an older candidate has completed runs. An unrun newest candidate is shown as pending with an instruction to run it.
- **Rationale**: Phase 6 exists to evaluate its new candidate. Falling back to a previously compared version would hide the fact that V3 is still unmeasured. Deterministic selection also keeps tests and screenshots reproducible.
