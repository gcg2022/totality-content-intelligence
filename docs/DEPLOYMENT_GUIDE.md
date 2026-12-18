# Deployment guide

Not deployed. Nothing here costs money until Ber approves a server and a Supabase plan.

Target: one VPS (Hetzner, 2 to 4 vCPU and 4 to 8 GB RAM, about EUR 6 to 9 a month)
running Docker with the dashboard, the worker, Postgres 16 with pgvector, nightly
backups and Caddy for HTTPS. Images are stored on the server's disk (`storage` volume).
Estimated USD 10 to 15 a month with off-server backup storage. Supabase Pro (USD 25 a
month and up) is the managed alternative: set `DATABASE_URL` to it and drop the `db`
and `backup` services. No code changes either way.

Files: `Dockerfile` (one image for app and worker, with fonts for the cards),
`docker-compose.yml`, `Caddyfile`, `src/scripts/migrate.ts`.

## Steps

1. Database: nothing to create for the self-hosted setup. (Supabase instead: create the
   project in the region closest to Dubai and copy the direct connection string.)
2. Create the VPS with plain Ubuntu 24.04 LTS (no control panel; Hostinger KVM 2 or
   Hetzner both work) and point a domain (for example `content.totalityestates.com`) at
   its IP. Install Docker, signed in as root: `curl -fsSL https://get.docker.com | sh`.
   Then check: `docker compose version`.
3. On the server: `git clone` the repo, then create `.env` from `.env.example`:
   - `POSTGRES_PASSWORD` (long, random) and
     `DATABASE_URL=postgresql://tci:<that password>@db:5432/tci`, `ANTHROPIC_API_KEY`, `DASHBOARD_PASSWORD`, `SESSION_SECRET` (32+
     random characters), `DASHBOARD_DOMAIN`, optionally `TELEGRAM_BOT_TOKEN` and
     `TELEGRAM_CHAT_ID`, `DEALS_IMPORT_PATH`.
   - Leave `PUBLISHING_MODE=simulated`.
   - The `.env` file stays on the server. It is never committed.
4. Database: `docker compose run --rm worker npm run db:migrate`. Applies each migration
   once (tracked in `schema_migrations`), then the seed. Safe to re-run.
5. Start: `docker compose up -d --build`. Caddy fetches the TLS certificate.
6. Check: open the dashboard, sign in, run `docker compose exec worker npm run worker -- print`.
7. RSS: for each source with a feed, test the URL from the server, then add `feed:` to
   `config/sources.yaml`, `npm run seed:build`, commit, redeploy and re-run step 4.

## Updating

`git pull && docker compose up -d --build && docker compose run --rm worker npm run db:migrate`.

## Backups

The `backup` service writes `tci-YYYYMMDD.sql.gz` to the `backups` volume at 02:00 Dubai
time and keeps 14 days. Copy that volume and the `storage` volume (images) off the
server every night, for example to Hetzner Storage Box or S3-compatible storage.
Restore: `gunzip -c tci-YYYYMMDD.sql.gz | docker compose exec -T db psql -U tci -d tci`.
