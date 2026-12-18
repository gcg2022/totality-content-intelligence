-- Step 3: research feeds, research dedupe, and a once-only job ledger for the worker.

alter table sources add column if not exists feed_url text;   -- RSS/Atom feed, verified before use

-- the same article is stored once per workspace
create unique index if not exists research_items_workspace_url on research_items (workspace_id, url) where url is not null;

-- Each scheduled job runs at most once per slot, even with two workers running.
create table if not exists job_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  job text not null,
  slot timestamptz not null,               -- the scheduled minute this run belongs to
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed', 'skipped')),
  detail jsonb not null default '{}',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (workspace_id, job, slot)
);
alter table job_runs enable row level security;
