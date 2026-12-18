# System architecture

Decided 2026-12-18 (Ber chose the recommended defaults; all reversible).

## Shape

One TypeScript codebase holds everything that matters: prompts, rules, workflows,
approval logic, budgets. n8n is optional glue (Telegram, quick integrations) and never
holds business logic. Reason: testability, one source of truth, and n8n's Sustainable
Use Licence would block offering the platform to other companies.

| Layer | Choice |
|---|---|
| Dashboard and API | Next.js (App Router), server-side only access to the database |
| Database and memory | Supabase Postgres, pgvector for semantic search and repetition checks |
| Jobs | Postgres-backed queue in this repo, cron in Asia/Dubai (`src/worker/schedule.ts`) |
| AI | Claude API: Haiku 5.5 scanning, Sonnet 5.5 company drafts, Opus 5.5 Ber's voice, articles, planning and compliance (`src/lib/ai/models.ts`) |
| Images | Code templates (SVG to PNG) for anything with numbers or brand marks; one image API for editorial visuals |
| Storage | S3-compatible object storage for assets and archived source documents |
| Publishing | LinkedIn Posts API (own app), WordPress REST, manual packages for articles |
| Alerts | Telegram bot |
| Hosting | VPS (Docker) + Supabase cloud to start |

## Flow

```
deals-sync, research-scan (daily)
  -> research_items, deals
planner (25th monthly, Sunday weekly)
  -> content_items with brief, objective, CTA, UTM
writer (brand prompt + writing rules + approved facts and opinions)
  -> content_versions with citations and questions for Ber
lint (deterministic) -> editor (Opus) -> pass or back to writer
creative (templates, image API) -> assets
approval queue (Ber) -> approved hash
publisher (API, manual package, or simulated) -> publications
collector (24h, 72h, 7d, 30d) -> metrics_snapshots -> reports -> planner
```
