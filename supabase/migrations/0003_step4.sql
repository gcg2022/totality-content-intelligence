-- Step 4: LinkedIn analytics from Ber's exports, reports.

-- Per-post numbers from a LinkedIn analytics export. Covers posts published
-- before this app existed, so it does not require a publication row.
create table if not exists post_stats (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_id uuid not null references brands(id),
  post_url text not null,
  posted_at date,
  post_text text,                              -- first part of the post, when the export has it
  impressions int, members_reached int, reactions int, comments int, reposts int,
  clicks int, follows int,
  content_item_id uuid references content_items(id),  -- matched when the post came from this app
  import_file text not null,                   -- which export the row came from
  imported_at timestamptz not null default now(),
  raw jsonb not null default '{}',
  unique (workspace_id, brand_id, post_url)
);
alter table post_stats enable row level security;

-- Daily account totals (followers and impressions) from the export.
create table if not exists account_daily_stats (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_id uuid not null references brands(id),
  day date not null,
  impressions int,
  members_reached int,
  new_followers int,
  total_followers int,
  import_file text not null,
  primary key (workspace_id, brand_id, day)
);
alter table account_daily_stats enable row level security;

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  kind text not null check (kind in ('weekly', 'monthly')),
  period_start date not null,
  period_end date not null,                    -- exclusive
  data jsonb not null,                         -- every number in the report, computed in code
  narrative text,                              -- written by the reporter from data only
  created_at timestamptz not null default now(),
  unique (workspace_id, kind, period_start)
);
alter table reports enable row level security;
