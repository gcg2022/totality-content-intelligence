# Database schema

`supabase/migrations/0001_init.sql`. Postgres 16 + pgvector. Row level security on all
26 tables with no client policies: only the server (service role) reads or writes.

| Area | Tables |
|---|---|
| Tenancy | workspaces (incl. emergency publishing pause), brands, accounts |
| Knowledge | knowledge_facts (versioned, verified vs unverified, review date), model_interpretations (kept apart from facts), opinions, writing_samples |
| Sources | sources, source_documents (archived copies), research_items |
| Deals | deals (incl. dld_verified, trakheesi_permit) |
| Content | campaigns, content_items, content_versions (hash), content_citations, editorial_checks, approvals (tied to hash), assets |
| Publishing | publications (unique idempotency key), metrics_snapshots |
| Outcomes | leads, attributions (direct, assisted, unknown) |
| Operations | agent_runs (tokens, cost), budgets, audit_log, embeddings |

`supabase/seed.sql` is generated from `config/` by `npm run seed:build` and is idempotent.
