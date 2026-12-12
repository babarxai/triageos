# Functional Requirements Document (FRD) — TriageOS

## 1. Product Vision

**TriageOS** is an AI-powered support operations platform for desktop-first web usage (with tablet compatibility). It ingests customer support tickets, classifies them using AI, drafts grounded responses, and enables human Support Agents and Support Leads to review, edit, and approve replies.

## 2. User Roles

1. **Support Agent (`agent`)**
   - Authenticates via email and password.
   - Views workspace navigation (`Queue`, `Eval`, `Dashboard`, `Knowledge Base`).
   - Submits new support tickets via the Ticket Intake form (`POST /api/tickets`).
   - Reviews the triage queue, corrects AI category/urgency, and drafts, edits, approves, or rejects replies.

2. **Support Lead (`lead`)**
   - Inherits all Support Agent capabilities.
   - Reviews evaluation metrics, prompt version comparisons, and team-wide triage performance.

## 3. Implementation Phases

### Phase 1: Foundation, Login & Sidebar *(Complete)*
- Project scaffolding, documentation, and design tokens.
- Supabase PostgreSQL schema (`workspaces`, `profiles`, `tickets`) with RLS and demo workspace seed.
- Real Supabase email/password authentication, session persistence, protected routes, profile/role retrieval, and logout.
- Login screen matching `02-login-ailabs.webp` (form section only).
- Application shell and collapsible Sidebar matching `01-sidebar-pointsale.jpg` with exact navigation items: `Queue`, `Eval`, `Dashboard`, `Knowledge Base`.
- Ticket Intake API (`POST /api/tickets`) with Zod validation, auth check, workspace association, and basic Create Ticket form.
- Placeholder destination pages for `Queue`, `Eval`, `Dashboard`, and `Knowledge Base` (no fake analytics or premature features).

### Phase 1.1: Auth Stability, Signup & Google OAuth *(Complete)*
- Session-cookie preservation on redirects; no `/queue` ↔ `/login` loop.
- Signup with automatic profile provisioning, plus Google OAuth via `/auth/callback`.
- Cache Components prerender fixes for the app shell and `/queue`.

### Phase 2: AI Triage Engine & Schema Validation *(Complete)*
- Provider-agnostic AI layer with Google Gemini as the runtime provider and DeepSeek preserved as an alternate (server-only credentials).
- Versioned triage prompt (`v1`) producing category, urgency, team, confidence, and a one-line reason.
- Strict Zod validation of model output, with one corrective retry on malformed or schema-invalid replies.
- Triage results persisted on `tickets`; low-confidence and failed classifications flagged for human review.
- Every AI attempt logged to `ai_call_logs` (no ticket content, no invented cost).
- No reply drafting in this phase.

### Phase 3: Queue & Ticket Detail *(Complete)*
- Full Queue table (`03-queue-supportai.png`), surfacing the Phase 2 triage fields and review flags.
- Ticket Detail view combining `04-ticket-detail-intercom.webp` and `05-ticket-detail-helpdesk.webp`.
- Search, category/team/status filters, urgency ordering, critical-row styling, and agent category/urgency corrections with append-only history.

### Phase 4: Reply Drafting, Approval & Knowledge Base *(Complete)*
- Knowledge Base documents (FAQ/policy) with tags, search, filters, and workspace-scoped CRUD.
- AI reply drafting grounded in active knowledge documents.
- Human review workflow: edit, approve, or reject a draft while preserving the original AI body and approval history.

### Phase 5: Evaluation & Dashboard *(Complete)*
- Eval suite (`06-eval-supportai.png`): user-initiated runs over a fixed 100-ticket labelled dataset, category/urgency/team/overall accuracy, correct/incorrect counts, category and urgency confusion matrices, incorrect prediction review, and real V1 vs V2 prompt comparison.
- Dashboard (`07-dashboard-northstar.webp`): top statistic cards, ticket volume chart, category/urgency/team breakdowns, approved-without-edit drafts, and recent AI activity from real workspace data.
- The Knowledge Base UI delivered in Phase 4 satisfies the `08-knowledge-base-jasper.png` reference.

### Phase 6: Prompt Optimization & Performance Results *(Complete)*
- Reviewed the Phase 5 evaluation infrastructure and the V1/V2 prompts, then added immutable evaluation candidate **V3** with a single decision order, category boundaries, evidence-based urgency definitions, category-driven team rules, a confidence rubric, and stricter output-shape instructions.
- V1 remains the runtime default. V3 is offered only for evaluation runs; the default is never switched by the results view.
- `/eval` adds a **prompt optimization results** view: baseline (V1) vs newest candidate (V3), field-level accuracy deltas, per-category performance, improved/degraded/unchanged categories, failed-call counts, remaining confusion weaknesses, and the best measured prompt.
- Deltas and the best-prompt call are withheld unless both runs completed on the same dataset version and size. Missing or failed runs are reported as pending, never estimated.
- Migration 8 widens the evaluation `prompt_version` constraint to accept `v3`.

## 4. Phase 1 Acceptance Criteria

- Application runs locally via Next.js App Router.
- Real Supabase Auth login/logout and route protection work when Supabase is configured; missing configuration is clearly explained.
- Authenticated user's profile and role (`agent` or `lead`) are retrieved and displayed in the sidebar.
- `POST /api/tickets` validates input with Zod, requires authentication, associates the ticket with the user's `workspace_id`, and persists the ticket with `awaiting_triage` status.
- TypeScript, ESLint, and production build pass cleanly.

## 5. Phase 5 Acceptance Criteria

- The evaluation dataset contains exactly 100 labelled tickets. Expected category, urgency, and team are stored separately from every model prediction; predicted values are never used as ground truth.
- Evaluation runs start only from an explicit user action and call the existing provider abstraction/triage engine. No AI call happens on page load for `/eval` or `/dashboard`.
- A run persists its prompt version, provider, model, dataset version, status, timestamps, processed count, and one prediction row per evaluated ticket.
- Metrics include category, urgency, team, and overall accuracy, correct/incorrect counts, category and urgency confusion matrices, and an incorrect-ticket list showing expected vs predicted values.
- Failed provider calls count as incorrect predictions and remain visible; accuracy is shown as `—` (not 0%) when there is nothing to divide by.
- V1 vs V2 comparison appears only when both versions have completed runs with real predictions. Missing versions show an explanation, never fabricated percentages.
- The dashboard reports real workspace-scoped Supabase data: total tickets, category breakdown, average triage time, approved-without-edit drafts, urgency/team breakdowns, volume over time, and recent AI activity. Empty data renders an explicit empty state.
- Evaluation records are isolated by workspace through RLS plus server-side authorization. API input is validated with Zod.
- TypeScript, ESLint, unit tests, and production build pass cleanly.

## 6. Phase 6 Acceptance Criteria

- Prompt versions are immutable: V1 and V2 text is unchanged, V3 is a new file registered in the prompt registry, and no historical version is overwritten.
- V1 (`DEFAULT_TRIAGE_PROMPT_VERSION`) remains the runtime default. No runtime triage path passes V2 or V3 unless an evaluation explicitly selects it.
- Benchmarks use the same labelled dataset for every comparison. A delta is produced only when baseline and candidate completed runs share the dataset version and size.
- The results view reports the baseline prompt, candidate prompt, field-level accuracy differences, per-category performance, improved/degraded/unchanged categories, failed and invalid prediction counts, remaining confusion weaknesses, and the best measured prompt.
- Failed provider calls count as incorrect and never shrink the denominator. Missing candidate runs, failed runs and dataset mismatches are shown as pending or withheld, never as invented percentages.
- The production default prompt is not changed automatically. A switch requires a completed, same-dataset benchmark and explicit approval.
- Evaluation APIs keep workspace authorization and Zod validation. The evaluation tables remain workspace-scoped by RLS.
- Tests cover the prompt registry, prompt immutability, benchmark consistency, accuracy comparison, improvement/degradation calculation, failed-prediction handling, results aggregation, and API authorization.
- TypeScript, ESLint, unit tests, and production build pass cleanly.
