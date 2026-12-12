# Tasks — TriageOS

## Phase 1: Foundation, Login & Sidebar

- [x] Inspect workspace and all 8 design reference images in `/design-references/`
- [x] Scaffold Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui + Supabase + Zod + Lucide
- [x] Create documentation (`AGENTS.md`, `docs/frd.md`, `docs/architecture.md`, `docs/tasks.md`, `docs/decisions.md`, `docs/results.md`)
- [x] Create Supabase migrations (`workspaces`, `profiles`, `tickets`, RLS policies, indexes, demo workspace seed)
- [x] Create `.env.example` and environment configuration check helpers
- [x] Implement Supabase browser/server/middleware clients and profile/role retrieval
- [x] Implement Login page following `02-login-ailabs.webp` (form section only)
- [x] Implement protected App Shell & collapsible Sidebar following `01-sidebar-pointsale.jpg`
- [x] Implement `POST /api/tickets` intake endpoint with Zod validation and workspace scoping
- [x] Implement basic Create Ticket form on `/queue` placeholder
- [x] Add automated tests for validation, auth/role/route guards, and ticket API error handling
- [x] Run TypeScript check, ESLint, unit tests, and production build

## Phase 1.1: Auth Stability, Signup & Google OAuth

- [x] Fix proxy session-cookie loss on redirects and the `/queue` ↔ `/login` redirect loop
- [x] Split session state from profile state; add terminal "Workspace access not ready" screen
- [x] Add Supabase Google OAuth with `/auth/callback` (PKCE, relative redirects, error states)
- [x] Add signup + automatic profile provisioning trigger (migration `...0002` / corrective `...0003`)
- [x] Fix Cache Components `Date.now()` prerender errors (`io()` in the shell and `/queue`)

## Phase 2: AI Triage Engine & Schema Validation

- [x] Inspect Phase 1 schema, intake API, form, validations, env and auth helpers before changes
- [x] Add `20261211000004_phase2_ai_triage.sql` (triage columns, `ai_call_logs`, RLS, indexes)
- [x] Create provider-agnostic AI layer (`src/lib/ai/`) with a pluggable provider factory
- [x] Add versioned prompt `v1` (`src/lib/ai/prompts/triage-v1.ts`)
- [x] Add strict Zod triage schema (category, urgency, team, confidence, reason)
- [x] Implement triage engine with one corrective retry, bounded timeout and typed failures
- [x] Wire AI triage into `POST /api/tickets` without changing Phase 1 intake semantics
- [x] Flag low-confidence and failed classifications with `needs_human_check`
- [x] Log every AI attempt to `public.ai_call_logs` (no ticket content, no cost guessing)
- [x] Add minimal post-submit triage feedback to the existing Create Ticket form
- [x] Extend automated tests with mocked providers (valid/invalid/low-confidence/retry/timeout/config)
- [x] Run TypeScript check, ESLint, unit tests, and production build

## Phase 2.1: Switch Runtime Provider to Gemini

- [x] Inspect the existing provider interface, DeepSeek adapter, engine, prompt and logging before changes
- [x] Add `src/lib/ai/gemini.ts` on the official `@google/genai` SDK (structured JSON output, timeout/abort, bounded error mapping)
- [x] Keep prompt v1, the Zod schema, enums, threshold, retry count, review logic and logging unchanged
- [x] Make Gemini the default `AI_PROVIDER`; preserve DeepSeek as a selectable provider
- [x] Add `GEMINI_API_KEY` / `GEMINI_MODEL` config and update `.env.example`
- [x] Capture provider token usage in the adapter without persisting or estimating cost
- [x] Add mocked Gemini tests (success, invalid JSON, provider error, timeout, missing key, usage)
- [x] Run TypeScript check, ESLint, unit tests, and production build
- [x] Controlled live triage: `gemini-3.5-flash` returned a valid classification in 1.9s
- [x] Investigate the `7adbcd0d` triage timeout: the configured `gemini-3.5-flash` crossed the 4,500 ms per-call ceiling in most repeated live runs; fixed by defaulting to the measured `gemini-3.5-flash-lite` (no budget, retry or fallback changes)
- [x] Live triage on the default `gemini-3.5-flash-lite`: 5/5 valid classifications in 1.3–1.8 s

## Phase 3: Queue, Ticket Detail & Agent Corrections

- [x] Add `supabase/migrations/20261211000005_phase3_queue_corrections.sql` (`ticket_corrections`, `tickets_guard_ai_predictions()` trigger, `ticket_queue_view` with `security_invoker = true`)
- [x] Implement Queue page (`/queue`) following `03-queue-supportai.png` with real Supabase records, search, category/team/status filters, urgency sorting (`urgency_rank`, `received_at`), critical row styling, confidence display, human-review indicators, and loading/empty/error states
- [x] Implement Ticket Detail page (`/queue/[id]`) combining `04-ticket-detail-intercom.webp` (Details/Copilot right panel) and `05-ticket-detail-helpdesk.webp` (priority badges, status stepper, details grid)
- [x] Implement Agent Corrections (`POST /api/tickets/[id]/corrections`, `CorrectionForm`, `resolveCorrections`) preserving original AI predictions and append-only correction history with workspace & role authorization
- [x] Add Phase 3 unit tests (`tests/phase3.test.ts`, 30 tests) and Playwright smoke/API QA script (`scripts/qa-phase3.mjs`)
- [x] Run TypeScript check, ESLint, unit tests, production build, and Phase 3 QA script

## Phase 4: Reply Drafting, Approval & Knowledge Base

- [x] Inspect Phase 1–3 schema, AI layer, queue/detail UI, auth and test patterns before changes
- [x] Add `supabase/migrations/20261212000006_phase4_knowledge_replies.sql` (`knowledge_documents`, `ticket_replies`, AI-log `operation`/token columns, RLS, indexes, draft guard trigger)
- [x] Implement workspace-scoped Knowledge Base CRUD (`GET/POST /api/knowledge-base`, `GET/PATCH/DELETE /api/knowledge-base/[id]`) with Zod validation, role checks, and document search/filter/tag helpers
- [x] Implement grounded AI reply drafting (`POST /api/tickets/[id]/replies`) using active FAQ/policy documents and the shared AI provider layer
- [x] Implement edit/approve/reject workflow (`PATCH`/approve/reject routes) preserving the original AI `draft_body`, final body, approver, and timestamps
- [x] Build the Knowledge Base UI following `08-knowledge-base-jasper.png` (search, type/tag/status filters, document table, editor)
- [x] Build the Ticket Detail Copilot reply panel (draft, edit, approve/reject, sources, missing-information states)
- [x] Apply and verify Migration 6 (PostgREST schema probe: `knowledge_documents` 11/11 columns, `ticket_replies` 19/19, `ai_call_logs` 4 new + 13 base columns, 8/8 FK embeds, all objects reachable)
- [x] Run TypeScript check, ESLint, unit tests (76/76), and production build

## Phase 5: Evaluation Suite & Operational Dashboard

- [x] Inspect Phase 1–4 eval/dashboard placeholders, triage engine, prompt v1, provider layer, auth, UI and migration conventions
- [x] Add `supabase/migrations/20261212000007_phase5_eval.sql` (`eval_runs`, `eval_run_items`, `eval_predictions`, RLS, indexes, lifecycle triggers, grants)
- [x] Add a fixed 100-ticket labelled dataset (`src/lib/eval/dataset.ts`) with strict dataset validation; expected labels stay separate from predictions
- [x] Add pure metric helpers (`src/lib/eval/metrics.ts`): field/overall accuracy, correct-incorrect counts, category/urgency confusion matrices, incorrect list, bounded failed-call handling
- [x] Add run lifecycle helpers (`src/lib/eval/run-state.ts`) and prompt comparison (`src/lib/eval/comparison.ts`) backed only by completed runs
- [x] Add eval-only prompt `v2` and prompt registry while keeping `v1` as the runtime default (`runTriage` prompt-version parameter, default v1)
- [x] Implement authenticated, Zod-validated eval APIs: create run (`POST /api/eval/runs`) and bounded batch execution (`POST /api/eval/runs/[id]/step`); no AI call on page load
- [x] Build `/eval` following `06-eval-supportai.png`: stat cards, run history, progress, accuracy bars, category/urgency confusion matrices, incorrect-ticket review, V1 vs V2 comparison, loading/error/empty states
- [x] Build `/dashboard` following `07-dashboard-northstar.webp` using real workspace ticket/reply/AI-log data: total tickets, average triage time, awaiting/review counts, approved-without-edit drafts, volume chart, category/urgency/team breakdowns, recent AI activity, range filter and empty state
- [x] Add `tests/phase5.test.ts` (24 tests) covering dataset validation, accuracy, confusion matrices, run transitions, prompt comparison, dashboard aggregation, draft approvals, and workspace authorization
- [x] Run TypeScript check, ESLint, unit tests (100/100), and production build
- [x] Update `docs/frd.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/tasks.md`, `docs/results.md`, and `supabase/README.md`

## Phase 6: Prompt Optimization & Performance Results

- [x] Inspect the Phase 5 evaluation infrastructure, prompt registry, V1/V2 prompts, dataset and results view before changes
- [x] Review V1/V2 weaknesses against the labelled dataset: category boundary collisions, urgency inflation from tone/keywords, team ambiguity, and JSON-shape retries
- [x] Add immutable evaluation candidate `src/lib/ai/prompts/triage-v3.ts` (decision order, category boundaries, evidence-based urgency, category-driven teams, confidence rubric, stricter output shape)
- [x] Register `v3` in `src/lib/prompt-versions.ts` and `src/lib/ai/prompts/triage-prompts.ts` without editing V1/V2; keep V1 as `DEFAULT_TRIAGE_PROMPT_VERSION`
- [x] Add `src/lib/eval/optimization.ts`: baseline/candidate selection, per-category performance, field deltas, improved/degraded/unchanged categories, failed-call deltas, top confusions, best measured prompt, and same-dataset enforcement
- [x] Extend `/eval` with the prompt optimization results view (baseline vs candidate, deltas, category table, weaknesses, best measured prompt, pending/mismatch states)
- [x] Add `supabase/migrations/20261212000008_phase6_prompt_versions.sql` widening `eval_runs.prompt_version` to `v1|v2|v3`
- [x] Add `tests/phase6.test.ts` (18 tests) for registry, immutability hashes, benchmark consistency, accuracy comparison, improvement/degradation, failed predictions, results aggregation, and API authorization
- [x] Run TypeScript check, ESLint, unit tests (118/118), and production build
- [x] Document that live V1/V2/V3 benchmarks remain pending until Migration 7 and 8 are applied and runs are executed; no benchmark numbers are claimed
- [x] Update `docs/frd.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/tasks.md`, `docs/results.md`, and `supabase/README.md`
