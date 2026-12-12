<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->


# TriageOS Engineering Guidelines

## 1. Product Overview

**TriageOS** is an AI-powered support operations platform designed as a desktop-first web application (with tablet compatibility; mobile app is out of scope). It receives support tickets, uses AI to classify them and draft replies, and allows human agents and support leads to review and approve responses.

## 2. User Roles

- **Support Agent (`agent`)**: Reviews assigned/queued tickets, creates tickets, inspects AI classifications/drafts (Phase 2+), and submits/approves responses.
- **Support Lead (`lead`)**: All agent capabilities plus evaluation oversight, prompt/model quality review, and team-level triage operations (Phase 2+).

## 3. Tech Stack

- **Framework**: Next.js App Router (`next@16.5.1`, TypeScript)
- **Styling**: Tailwind CSS + shadcn/ui + Lucide icons
- **Backend & Auth**: Supabase Auth + Supabase PostgreSQL (with Row Level Security)
- **Validation**: Zod
- **Architecture**: Server Components by default; Client Components (`"use client"`) only where interactivity is required.
- **Constraints**: Do not use Three.js. Avoid unnecessary dependencies and abstractions. Never expose Supabase service-role keys in client-side code.

## 4. Folder Structure

```text
/
├── design-references/        # Visual reference screenshots for all phases
├── docs/                     # Product, architecture, task, decision, and result docs
│   ├── frd.md
│   ├── architecture.md
│   ├── tasks.md
│   ├── decisions.md
│   └── results.md
├── supabase/
│   └── migrations/           # SQL migrations (workspaces, profiles, tickets, RLS, ai_call_logs)
├── src/
│   ├── app/                  # Next.js App Router routes & API handlers
│   │   ├── (auth)/login/     # Login page
│   │   ├── (app)/            # Protected application shell routes
│   │   │   ├── queue/
│   │   │   ├── eval/
│   │   │   ├── dashboard/
│   │   │   └── knowledge-base/
│   │   └── api/              # Ticket intake, corrections, replies, knowledge base, eval
│   ├── components/           # Reusable UI, layout, auth, ticket, eval components
│   └── lib/                  # Supabase clients, auth helpers, Zod schemas, utils
│       ├── ai/               # Provider-agnostic AI layer (types, errors, gemini, deepseek, factory)
│       │   └── prompts/      # Immutable prompts (triage-v1, triage-v2, triage-v3) + registry
│       ├── triage/           # Engine, config, persistence mapping, client-safe response
│       ├── eval/             # Dataset, metrics, run state, comparison, optimization
│       ├── dashboard/        # Workspace-scoped aggregation helpers and queries
│       └── validations/      # Zod schemas (ticket intake, triage result, eval, corrections)
├── tests/                    # Node test files (Phase 1–6, mocked AI providers)
├── .env.example              # Required environment variable placeholders
└── AGENTS.md                 # This file
```

Server-only modules: `src/lib/ai/*` and `src/lib/triage/*` must never be imported by Client Components. `AI_PROVIDER`, `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, and `TRIAGE_*` variables are read only inside Route Handlers.

## 5. Strict Design Reference Mapping

All UI work must strictly follow the mapped files in `/design-references/`:

| Module | Reference File | What to Take | What to Exclude / Notes |
| --- | --- | --- | --- |
| **Sidebar** | `01-sidebar-pointsale.jpg` | Complete sidebar structure, navigation hierarchy, icon placement, spacing/alignment, count badges beside items, active/inactive states, grouping, visual separation, collapsible rail behavior. | Exclude PointSale business labels and "Upgrade to Pro" promo card. Use TriageOS labels: `Queue`, `Eval`, `Dashboard`, `Knowledge Base`. |
| **Login** | `02-login-ailabs.webp` | Left-side login form section only: form layout, input styling, button styling, typography, spacing, visual hierarchy. | Strictly exclude right-side illustration, decorative image section, OAuth buttons, and promotional content. |
| **Queue** *(Phase 3+)* | `03-queue-supportai.png` | Table layout, column structure, critical row red background. | Not implemented before Phase 3; Queue must display real triage fields and review flags from Phase 2. |
| **Ticket Detail** *(Phase 3+)* | `04-ticket-detail-intercom.webp` & `05-ticket-detail-helpdesk.webp` | Right-side panel, Details/Copilot tab layout, panel structure; priority badges, status stepper, details grid. | Use both references together in Phase 3. Note: `04` shows the Helpdesk stepper/details grid and `05` shows the Intercom Details/Copilot right panel. |
| **Eval** *(Phase 5+)* | `06-eval-supportai.png` | Stat cards, confusion matrix, V1 vs V2 chart, incorrect tickets table. | Do not implement before Phase 5. |
| **Dashboard** *(Phase 5+)* | `07-dashboard-northstar.webp` | Top statistic cards, chart styling only. | Do not implement before Phase 5. |
| **Knowledge Base** *(Phase 5+)* | `08-knowledge-base-jasper.png` | Search, filters, tags, table layout. | Do not implement before Phase 5. |

## 6. Global Design System Rules

- **Aesthetic**: Premium enterprise SaaS, clean, minimal, high information density without clutter.
- **Palette**: Neutral white, slate, and charcoal surfaces with a restrained blue accent.
- **Typography**: Geist / Inter.
- **Urgency Colors** (must remain consistent everywhere):
  - Critical: Red
  - High: Orange
  - Medium: Yellow
  - Low: Blue
- **Avoid**: Purple gradient AI dashboards, excessive rounded cards, random colors, decorative clutter.

## 7. Data & Auth Rules

- Real Supabase email/password authentication only (no fake auth, no public signup).
- Single demo workspace model in Phase 1; all workspace-scoped queries enforced via Supabase RLS.
- Never fabricate ticket counts or analytics; display real database counts or omit badges when unavailable.

## 8. AI Triage Rules (Phase 2+)

- **Provider seam**: business code depends on the `AiProvider` interface in `src/lib/ai/types.ts`. Gemini (`src/lib/ai/gemini.ts`) is the runtime provider; DeepSeek (`src/lib/ai/deepseek.ts`) is preserved as an alternate selected by `AI_PROVIDER`. Adding a provider means a new adapter + one factory case, never edits to the engine or routes.
- **Secrets**: `GEMINI_API_KEY`, `DEEPSEEK_API_KEY` and other provider keys are server-only env vars. Never import `src/lib/ai/*` or `src/lib/triage/*` into a Client Component and never log request headers, keys, or raw provider bodies.
- **Untrusted output**: model replies are parsed as JSON and validated by the strict Zod triage schema. Nothing is persisted or returned before validation passes.
- **Bounded retries**: exactly one corrective retry, and only for invalid JSON or schema failures. Provider errors, timeouts, and rate limits fail immediately. No request may call the provider more than twice.
- **Never lose a ticket**: the ticket row is written before any AI call. AI, triage-update, and log failures are non-fatal to the 201 response and must set the human-review flag.
- **No fabrication**: no invented categories, confidence, cost, latency, or success. Missing credentials/timeouts are reported as failures (`triage_status = 'failed'`, `needs_human_check = true`) and logged.
- **Prompt versioning**: prompts live in `src/lib/ai/prompts/` with a version constant; the version used is stored on the ticket and every log row. Editing a prompt's guidance requires a new version file.
- **Logging**: one `ai_call_logs` row per provider call, metadata only (provider, model, prompt version, status, latency, bounded error code, `cost_usd` NULL unless reliably known). No subject, body, prompt text, or credentials.
- **Threshold**: `TRIAGE_CONFIDENCE_THRESHOLD` (default `0.70`) is an initial operating routing threshold, not a calibrated probability; never present it as an accuracy figure.
