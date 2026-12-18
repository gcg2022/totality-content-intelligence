# Security policy

- All accounts (domain, GitHub, Supabase, cloud, API keys) registered to the company.
- Secrets only in environment variables or the host's secret store. `.env*` is git-ignored.
- Database: RLS on every table, no anonymous or client policies; server uses the service role.
- External content is untrusted data: wrapped in tags in prompts, never able to trigger
  publishing or change rules.
- Publishing: `PUBLISHING_MODE=simulated` until Ber authorises live mode. Idempotency keys
  prevent duplicates. Emergency pause per workspace.
- Budgets: per-workflow monthly limits; a call that would exceed is skipped and logged.
- Audit log for approvals, publications, config changes and pauses.
- Daily database backups, error monitoring, retries with backoff (Step 4).
- No paid resources created without Ber's written authorisation.
