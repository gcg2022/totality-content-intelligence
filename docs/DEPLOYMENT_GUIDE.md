# Deployment guide

Not deployed. Nothing here costs money until Ber approves a server and a Supabase plan.

Target: one VPS (Hetzner or DigitalOcean, 4 GB RAM is enough to start) running Docker
with the dashboard, the worker and Caddy for HTTPS, plus a Supabase project for Postgres.
Images are stored on the server's disk (`storage` volume) for now; move to S3-compatible
storage when backups are set up. Estimated USD 40 to 60 a month.

Files: `Dockerfile` (one image for app and worker, with fonts for the cards),
`docker-compose.yml`, `Caddyfile`, `src/scripts/migrate.ts`.

## Steps

1. Create the Supabase project (region closest to Dubai). Copy the direct Postgres
   connection string.
2. Create the VPS (Ubuntu LTS), install Docker, point a domain (for example
   `content.totalityestates.com`) at its IP.
3. On the server: `git clone` the repo, then create `.env` from `.env.example`:
   - `DATABASE_URL`, `ANTHROPIC_API_KEY`, `DASHBOARD_PASSWORD`, `SESSION_SECRET` (32+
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

Supabase takes daily backups on paid plans. The `storage` volume holds images: copy it
off the server nightly (to be set up with object storage).
