# TriageOS

**AI-assisted support operations, with a human in control.**

TriageOS is a desktop-first support operations workspace. Incoming tickets are
saved first, classified by an AI triage layer, and then reviewed by support
agents. Agents can correct classifications, generate grounded reply drafts from
a Knowledge Base, approve or reject those drafts, evaluate prompt quality, and
monitor real workspace metrics — without any AI action being able to silently
overwrite human data.

Built with Next.js App Router, TypeScript, Tailwind CSS, Supabase Auth/Postgres
and a provider-agnostic AI layer (Gemini by default, DeepSeek available).

---

## What it demonstrates

| Area | Implementation |
| --- | --- |
| **Secure intake** | Ticket row is written before any AI call; provider failures never lose a ticket. |
| **Validated AI output** | Strict Zod schema; one bounded corrective retry; terminal failure flags human review. |
| **Human corrections** | Append-only correction history; AI predictions stay immutable. |
| **Grounded replies** | Retrieval from active Knowledge Base documents; original AI draft preserved after edits. |
| **Evaluation** | 100-ticket labelled dataset, V1/V2/V3 prompt versions, accuracy, confusion matrices and prompt comparison. |
| **Honest analytics** | Dashboard metrics come from real workspace rows; empty states replace fabricated numbers. |
| **Reliability** | Paced evaluation runs, duplicate-prediction protection and explicit rate-limit handling. |
| **Security** | Supabase RLS on every table; service-role key never reaches the browser. |

## Screens

- **Login** — email/password plus optional Google OAuth.
- **Queue** — filterable, searchable, urgency-sorted ticket list with paging.
- **Ticket detail** — message, status stepper, AI classification, reasoning,
  corrections and the reply Copilot.
- **Knowledge Base** — FAQ/policy CRUD with search, type, tag and status filters.
- **Eval** — run prompt versions against the labelled dataset, inspect accuracy,
  confusion matrices, incorrect predictions and V1-vs-V2 comparison.
- **Dashboard** — ticket volume, triage time, human-review load, breakdowns and
  recent AI activity.

## Tech stack

- Next.js 16 (App Router, Server Components by default)
- React 19 + TypeScript
- Tailwind CSS 4 + shadcn-style UI primitives + Lucide icons
- Supabase Auth, PostgreSQL and Row Level Security
- Zod validation
- Node's built-in test runner via `tsx`

## Getting started

```bash
npm install
cp .env.example .env.local
# fill in the names documented in .env.example
npm run dev
```

Open `http://localhost:3000` and sign in with a provisioned account. Public
signup is disabled by default.

### Required environment variables

Names only — never commit values:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `GEMINI_API_KEY` (or `DEEPSEEK_API_KEY` when `AI_PROVIDER=deepseek`)

Everything else is optional and documented in `.env.example`. Do not add
`SUPABASE_SERVICE_ROLE_KEY` to the client bundle.

### Database

Apply the SQL files in `supabase/migrations/` in filename order. They create the
workspace, profile, ticket, correction, Knowledge Base, reply, AI log and
evaluation schema, plus RLS policies and the demo workspace.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Node test suites (no live provider calls) |

## Project structure

```text
src/
  app/            Routes, protected shell, API handlers
  components/     UI, layout, queue, ticket, eval, knowledge components
  lib/
    ai/           Provider adapters + immutable prompt files
    triage/       Engine, config, persistence mapping
    eval/         Dataset, metrics, reliability, comparison, optimization
    dashboard/    Workspace-scoped aggregation
    queue/        Filters, display helpers, request clock
    validations/  Zod schemas
supabase/
  migrations/     Applied schema and RLS migrations
  seed/           Manual, idempotent demo data (never auto-applied)
tests/            Unit and contract tests with mocked AI providers
docs/             Architecture, FRD, decisions, results and release guides
```

## Evaluation reliability

Evaluation is intentionally separate from runtime triage:

- A run evaluates the labelled dataset in bounded batches.
- Step requests are serialized and paced (`EVAL_STEP_DELAY_MS`, default 20 s).
- HTTP 429 responses are **not** retried inside the triage engine and are never
  scored as prompt mistakes. The run is marked failed, the rate-limited count is
  shown, and the run is excluded from prompt comparison.
- `eval_predictions.run_item_id` is unique, so duplicate submissions are
  rejected at the database level; the UI filters already-stored items before
  sending a batch.

Runtime ticket triage keeps its own bounded timeout/retry policy and is not
affected by evaluation pacing.

## Security model

- Authentication is real Supabase email/password (plus optional Google OAuth).
  There is no fake auth and no public signup by default.
- Every workspace-scoped table uses RLS. The app also checks workspace ids and
  roles server-side.
- Provider keys and prompt text live only in server modules. Client Components
  never import `src/lib/ai/*` or `src/lib/triage/*`.
- AI output is untrusted until it passes the Zod triage schema.
- AI call logs store metadata only: no ticket subject, body, prompt text or
  credentials.
- Corrections and evaluation predictions are append-only.

## Demo data and deployment

- Demo dataset and demo account: [`docs/demo-data.md`](docs/demo-data.md)
- Deployment, environment names and prerequisites:
  [`docs/deployment.md`](docs/deployment.md)
- Architecture: [`docs/architecture.md`](docs/architecture.md)
- Decisions: [`docs/decisions.md`](docs/decisions.md)

## Known limitations

- External email delivery is not connected. Approving a reply records the
  approval but sends nothing.
- Free-tier Gemini quotas can interrupt evaluation runs; those runs are marked
  invalid rather than reported as prompt quality.
- The UI is desktop-first with tablet support, not a phone-first product.
- A separate demo workspace would require a schema change; use a dedicated demo
  account in the existing workspace.

## License

Portfolio project. Add a license before redistributing.
