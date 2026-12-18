# Progress

## 2026-12-18
- Step 2 started on recommended defaults (Ber's decision).
- Built: schema (26 tables, RLS), brand configs, source registry (draft, 47 sources),
  writing rules from Ber's humanize standard, editorial lint, lifecycle with
  approval-by-hash, simulated LinkedIn publisher, distressed deals readout and card,
  schedule, config page, docs.
- Tests: 26 passing. Build passing. Migration and seed verified on Postgres 16 + pgvector.
- Known: Next.js warns that reading config from disk traces the whole project; goes away
  when pages read from the database in Step 3.

## 2026-12-18 (Step 3)
- Approval dashboard: sign-in, overview with publishing pause, queue with bulk approve,
  content studio (LinkedIn preview with image, edit, sources, checks, approve, revise,
  reject, reschedule), month calendar in Dubai time, knowledge page (questions for Ber,
  writing samples).
- Claude client: budget check per workflow before every call, structured output,
  refusal fallbacks, cached system prompts, tokens and cost in agent_runs.
- Workflows: monthly planner (slots from cadence in code, topics from Opus), writer
  (Opus for Ber and articles, Sonnet for company posts), editor (Opus, findings stored
  as checks, blocked drafts go back once), research scan (RSS + Haiku triage), deals
  sync (JSON/CSV import) and Monday readout with a PNG card drawn by code, simulated
  publishing with idempotency and the pause switch.
- Worker: cron in Dubai time, each job once per slot (job_runs table).
- Tests: 48 passing, including Postgres integration tests with a fake Claude client.
- Not yet: image generation for non-deals visuals, metrics collection, reports,
  live LinkedIn publishing, website backend adapter for deals.

## 2026-12-19 (Step 4)
- Analytics page: upload LinkedIn exports (.xlsx or .csv) per account; per-post and
  daily follower numbers; median impressions, engagement rate, top posts.
- Leads page with attribution by content code.
- Weekly and monthly reports with a number check on the written summary.
- Data cards drawn by code from cited figures; image upload in the studio.
- Telegram alerts (daily approval digest, job failures, reports), off until configured.
- Dockerfile, docker-compose with Caddy, migration runner, deployment guide. The image
  was not built here (no Docker daemon in this environment).
- Tests: 62 passing with Postgres.
- Not yet: generated photos or illustrations, LinkedIn API metrics, live publishing,
  deals backend adapter, object storage.

## Waiting on Ber
- Approval to rent the VPS (about USD 10 to 15 a month with Postgres on the server; Supabase Pro would add USD 25)
- LinkedIn analytics exports for all three accounts
- Choice of image service for photos and illustrations, if any
- A company Anthropic API key, set as a secret on the server (never in chat)
- RSS feed URLs to confirm from the server (none are set in `config/sources.yaml` yet)
- LinkedIn exports, writing samples, reference photos, brand assets
- Where the distressed deals data lives; Trakheesi permits per deal
- Source registry answers; Totality Capital regulatory confirmation
