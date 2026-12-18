# Totality Content Intelligence

Research, planning, writing, fact-checking, creative, approval, publishing and
performance learning for:

| Account | Type | Goal |
|---|---|---|
| Ber Mitchell | LinkedIn personal profile | Conversations and relationships |
| Totality Real Estate | LinkedIn company page, totalityestates.com | Qualified property investor inquiries |
| Totality Capital Advisory | LinkedIn company page, totalitycapital.ae | Relationships with sophisticated and institutional investors |

Owned and controlled by Totality. Next.js + Supabase (Postgres, pgvector) + Claude API.

## Run locally

```bash
cp .env.example .env.local     # fill in what you have; everything works without keys for now
npm install
npm test
npm run dev                    # http://localhost:3000
```

Database (local Postgres 16 with pgvector, or a Supabase project):

```bash
psql "$DATABASE_URL" -f supabase/migrations/0001_init.sql
npm run seed:build && psql "$DATABASE_URL" -f supabase/seed.sql
```

## What works today (Step 2)

- Schema for the full lifecycle, tested on Postgres 16 + pgvector
- Brand profiles, source registry (47 sources, draft) and writing rules, validated on load
- Editorial lint: em dashes, uncited figures, guaranteed returns, Trakheesi permits,
  Capital Advisory offer language, hashtags, emoji, AI tells, open placeholders
- Approval-by-hash lifecycle and duplicate-safe publishing (simulated)
- Distressed deals readout statistics and image card template
- A read-only page showing the live configuration

Nothing is published and no AI calls are made yet. See `docs/DEVELOPMENT_ROADMAP.md`.
