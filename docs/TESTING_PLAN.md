# Testing plan

- Unit (vitest, `tests/`): config validation, lint rules, lifecycle and approval hash,
  deals statistics and card, publisher validation and idempotency. Run on every commit.
- Schema: migration and seed applied to Postgres 16 + pgvector; seed run twice to prove
  it is idempotent.
- Step 3: golden-set tests for writer and editor (drafts that must be blocked, drafts that
  must pass), and a 30-item dry run per brand reviewed by Ber.
- Step 4: publishing against LinkedIn's test tier, duplicate-publish test, pause test,
  restore-from-backup drill.
