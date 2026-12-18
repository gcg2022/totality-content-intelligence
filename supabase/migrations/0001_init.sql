-- Totality Content Intelligence: initial schema
-- Every business table carries workspace_id so the platform can host other
-- clients later (Totality Labs). Row level security is enabled on all tables;
-- the app talks to the database with the service role from the server only.

create extension if not exists vector;
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tenancy and brands
-- ---------------------------------------------------------------------------

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  timezone text not null default 'Asia/Dubai',
  monthly_ai_budget_usd numeric(10,2) not null default 150,
  publishing_paused boolean not null default false, -- emergency stop
  created_at timestamptz not null default now()
);

create table brands (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  slug text not null,                       -- 'ber', 'tre', 'tca'
  name text not null,
  kind text not null check (kind in ('personal', 'company')),
  website_url text,
  config jsonb not null default '{}',       -- loaded from config/brands/*.yaml
  config_version text not null,             -- git sha or hash of the yaml
  created_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_id uuid not null references brands(id) on delete cascade,
  platform text not null check (platform in ('linkedin_member', 'linkedin_org', 'wordpress', 'telegram')),
  external_id text,                         -- urn:li:person:..., urn:li:organization:...
  display_name text not null,
  credential_ref text,                      -- name of the secret, never the secret
  can_publish boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Knowledge: verified facts, Ber's opinions, writing samples
-- ---------------------------------------------------------------------------

create table knowledge_facts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_id uuid references brands(id) on delete cascade,   -- null = shared
  statement text not null,
  status text not null check (status in ('verified', 'unverified', 'retired')),
  source_id uuid,                            -- fk added below
  evidence text,
  verified_by text,
  verified_at timestamptz,
  review_by date,                            -- when it must be re-verified
  version int not null default 1,
  supersedes uuid references knowledge_facts(id),
  created_at timestamptz not null default now()
);

-- Model output kept apart from facts so it never leaks into "verified".
create table model_interpretations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  subject text not null,
  interpretation text not null,
  model text not null,
  agent_run_id uuid,
  created_at timestamptz not null default now()
);

create table opinions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  question text not null,                    -- what the system asked Ber
  answer text,                               -- Ber's own words
  topics text[] not null default '{}',
  status text not null default 'asked' check (status in ('asked', 'answered', 'approved', 'retired')),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create table writing_samples (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_id uuid not null references brands(id) on delete cascade,
  body text not null,
  source_url text,
  published_at date,
  approved_as_style boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Sources and research
-- ---------------------------------------------------------------------------

create table sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  key text not null,                         -- stable key from config/sources.yaml
  name text not null,
  tier text not null check (tier in ('1', '2', '3', '4', 'internal')),
  url text,
  access text not null,                      -- api, rss, download, manual, mcp, internal
  brands text[] not null default '{}',
  reliability smallint not null default 3 check (reliability between 1 and 5),
  banned boolean not null default false,
  notes text,
  unique (workspace_id, key)
);

alter table knowledge_facts
  add constraint knowledge_facts_source_fk foreign key (source_id) references sources(id);

create table source_documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  source_id uuid not null references sources(id),
  title text not null,
  url text,
  storage_path text,                         -- archived copy in object storage
  published_at date,
  period_covered text,                       -- e.g. 'Nov 2026', 'Q3 2026'
  retrieved_at timestamptz not null default now(),
  sha256 text
);

create table research_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  source_id uuid not null references sources(id),
  source_document_id uuid references source_documents(id),
  headline text not null,
  summary text,
  evidence_excerpt text,
  url text,
  published_at timestamptz,
  event_date date,
  geography text,                            -- dubai, abu_dhabi, uae, gcc, global
  brand_angles jsonb not null default '{}',  -- {"ber": "...", "tre": "...", "tca": "..."}
  relevance smallint check (relevance between 1 and 5),
  status text not null default 'new' check (status in ('new', 'shortlisted', 'used', 'discarded')),
  created_at timestamptz not null default now()
);

-- Distressed deals mirrored from totalityestates.com (source of truth stays the website backend)
create table deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  external_id text not null,
  area text not null,
  project text,
  property_type text not null,
  bedrooms smallint,
  size_sqft numeric(10,1),
  asking_aed numeric(14,2) not null,
  original_aed numeric(14,2),
  discount_pct numeric(5,2),
  dld_verified boolean not null default false,
  dld_checked_at timestamptz,
  trakheesi_permit text,                     -- required before a spotlight post
  status text not null default 'live' check (status in ('live', 'sold', 'withdrawn')),
  listed_at date,
  raw jsonb not null default '{}',
  synced_at timestamptz not null default now(),
  unique (workspace_id, external_id)
);

-- ---------------------------------------------------------------------------
-- Content lifecycle
-- ---------------------------------------------------------------------------

create type content_status as enum (
  'idea', 'researching', 'drafting', 'fact_checking', 'creative_production',
  'awaiting_approval', 'revision_requested', 'approved', 'scheduled',
  'published', 'failed', 'performance_review', 'rejected'
);

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  code text not null,                        -- used in utm_campaign
  name text not null,
  objective text,
  starts_on date,
  ends_on date,
  unique (workspace_id, code)
);

create table content_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  content_code text not null,                -- human id, e.g. BER-2027-01-007
  brand_id uuid not null references brands(id),
  account_id uuid references accounts(id),
  campaign_id uuid references campaigns(id),
  format text not null check (format in ('text', 'image', 'multi_image', 'document', 'video', 'link', 'article', 'newsletter')),
  category text not null,
  working_title text not null,
  hook text,
  target_audience text,
  audience_problem text,
  key_message text,
  business_objective text,
  funnel_stage text check (funnel_stage in ('awareness', 'consideration', 'conversion', 'relationship')),
  visual_concept text,
  cta text,
  destination_url text,
  scheduled_for timestamptz,
  status content_status not null default 'idea',
  current_version_id uuid,
  approved_version_hash text,                -- approval is tied to this exact hash
  deal_id uuid references deals(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, content_code)
);

create table content_versions (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references content_items(id) on delete cascade,
  version int not null,
  body text not null,
  headline text,
  asset_ids uuid[] not null default '{}',
  content_hash text not null,                -- sha256 of body + headline + asset ids
  author text not null,                      -- 'agent:writer', 'user:ber'
  created_at timestamptz not null default now(),
  unique (content_item_id, version)
);

alter table content_items
  add constraint content_items_current_version_fk foreign key (current_version_id) references content_versions(id);

create table content_citations (
  id uuid primary key default gen_random_uuid(),
  content_version_id uuid not null references content_versions(id) on delete cascade,
  source_id uuid not null references sources(id),
  source_document_id uuid references source_documents(id),
  research_item_id uuid references research_items(id),
  claim text not null,                       -- the sentence or number used
  figure text,
  period_covered text
);

create table editorial_checks (
  id uuid primary key default gen_random_uuid(),
  content_version_id uuid not null references content_versions(id) on delete cascade,
  check_name text not null,
  severity text not null check (severity in ('info', 'warning', 'blocking')),
  passed boolean not null,
  detail text,
  created_at timestamptz not null default now()
);

create table approvals (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references content_items(id) on delete cascade,
  content_version_id uuid not null references content_versions(id),
  content_hash text not null,
  decision text not null check (decision in ('approved', 'rejected', 'revision_requested')),
  scope text not null default 'final' check (scope in ('calendar', 'final')),
  decided_by text not null,
  feedback text,
  decided_at timestamptz not null default now()
);

create table assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_id uuid references brands(id),
  kind text not null check (kind in ('photo', 'reference_photo', 'ai_image', 'chart', 'card', 'carousel_pdf', 'logo', 'cover')),
  storage_path text not null,
  width int,
  height int,
  alt_text text,
  prompt text,
  generator text,                            -- 'template:deals-card', 'openai:gpt-image', 'upload'
  ai_generated boolean not null default false,
  licence text,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create table publications (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references content_items(id),
  content_version_id uuid not null references content_versions(id),
  account_id uuid not null references accounts(id),
  method text not null check (method in ('api', 'manual', 'simulated')),
  idempotency_key text not null unique,      -- prevents duplicate publication
  external_post_id text,
  external_url text,
  published_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);

create table metrics_snapshots (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references publications(id) on delete cascade,
  window_label text not null check (window_label in ('24h', '72h', '7d', '30d')),
  impressions int, members_reached int, reactions int, comments int, reposts int,
  saves int, sends int, link_clicks int, profile_views int, followers_gained int,
  collected_at timestamptz not null default now(),
  raw jsonb not null default '{}',
  unique (publication_id, window_label)
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_id uuid references brands(id),
  channel text not null,                     -- whatsapp, calendly, form, linkedin_dm, deal_signup
  utm_source text, utm_medium text, utm_campaign text, utm_content text,
  qualified boolean,
  pipeline_value_aed numeric(14,2),
  closed_value_aed numeric(14,2),
  notes text,
  created_at timestamptz not null default now()
);

create table attributions (
  lead_id uuid not null references leads(id) on delete cascade,
  content_item_id uuid not null references content_items(id),
  kind text not null check (kind in ('direct', 'assisted', 'unknown')),
  primary key (lead_id, content_item_id)
);

-- ---------------------------------------------------------------------------
-- Operations: agent runs, costs, audit, embeddings
-- ---------------------------------------------------------------------------

create table agent_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  workflow text not null,                    -- research_scan, planner, writer, editor, creative, publisher, collector
  content_item_id uuid references content_items(id),
  model text,
  input_tokens int, output_tokens int, cache_read_tokens int,
  cost_usd numeric(10,4),
  status text not null check (status in ('running', 'succeeded', 'failed', 'skipped_budget')),
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table budgets (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  workflow text not null,
  monthly_limit_usd numeric(10,2) not null,
  primary key (workspace_id, workflow)
);

create table audit_log (
  id bigserial primary key,
  workspace_id uuid references workspaces(id) on delete cascade,
  actor text not null,
  action text not null,
  entity text,
  entity_id uuid,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);

create table embeddings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  entity text not null,                      -- content_version, hook, research_item, asset, opinion
  entity_id uuid not null,
  model text not null,
  embedding vector(1024) not null,
  created_at timestamptz not null default now(),
  unique (entity, entity_id, model)
);

create index embeddings_hnsw on embeddings using hnsw (embedding vector_cosine_ops);
create index content_items_schedule on content_items (workspace_id, status, scheduled_for);
create index research_items_recent on research_items (workspace_id, created_at desc);
create index agent_runs_month on agent_runs (workspace_id, started_at);

-- Row level security on everything; no policies yet = no client access.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
