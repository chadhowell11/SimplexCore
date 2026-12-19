-- The Presence Score as a shared service (D11). Companies scanned from the console (any industry), their scans with the
-- facts, the result and the industry profile they were scored with, the link from a platform's tenant to a company,
-- and the spend on the AI design grade against a monthly budget. Nothing here is written by or to a platform: a
-- platform reads approved scans through the signed feed (routes/feed.js).

create table if not exists core.companies (
  id          bigserial primary key,
  name        text not null check (length(name) between 1 and 200),
  website     text,                                   -- the address scanned, as served
  host        text,                                   -- its host without www., to find the same company again
  place_id    text,                                   -- Google's id for its listing, when it has one
  industry    text not null default 'general',        -- the profile its latest scan was scored with (profiles.js)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists companies_place on core.companies (place_id) where place_id is not null;
create index if not exists companies_host on core.companies (host) where host is not null;

create table if not exists core.presence_scans (
  id                bigserial primary key,
  company_id        bigint not null references core.companies(id) on delete restrict,
  source            text not null default 'console' check (source in ('console', 'monthly')),
  -- A scan is a draft until an operator approves it; only an approved scan reaches a platform. Withdrawn stays on record.
  status            text not null default 'draft' check (status in ('draft', 'approved', 'withdrawn')),
  rubric_version    int not null,
  profile_key       text not null,
  profile_version   int not null,
  industry_source   text not null check (industry_source in ('detected', 'operator')),
  industry_why      text,
  industry_confidence text check (industry_confidence in ('high', 'medium', 'low')),
  score             int check (score between 0 and 100),
  level             text,
  checked_points    int not null,
  facts             jsonb not null,
  result            jsonb not null,
  google_pruned_at  timestamptz,
  is_baseline       boolean not null default false,
  created_by        uuid references core.operators(id),
  created_at        timestamptz not null default now(),
  approved_by       uuid references core.operators(id),
  approved_at       timestamptz,
  withdrawn_by      uuid references core.operators(id),
  withdrawn_at      timestamptz,
  withdraw_reason   text,
  check ((status = 'approved') = (approved_at is not null) or status = 'withdrawn')
);
create index if not exists presence_scans_company on core.presence_scans (company_id, created_at desc);
create index if not exists presence_scans_recent on core.presence_scans (created_at desc);
create index if not exists presence_scans_prune on core.presence_scans (created_at) where google_pruned_at is null;
-- One baseline per company: its score before a platform helped it.
create unique index if not exists presence_scans_baseline on core.presence_scans (company_id) where is_baseline;

-- Which company a platform's tenant is. One company per tenant; a company may be a tenant on several platforms.
create table if not exists core.company_links (
  product_key  text not null references core.products(key) on delete cascade,
  tenant_id    text not null check (length(tenant_id) between 1 and 200),
  company_id   bigint not null references core.companies(id) on delete cascade,
  linked_by    uuid references core.operators(id),
  linked_at    timestamptz not null default now(),
  primary key (product_key, tenant_id)
);
create index if not exists company_links_company on core.company_links (company_id);

-- Spend on the model, reserved before each call (the most it could cost) and settled at what it did cost (lib/ai.js).
create table if not exists core.ai_usage (
  id               bigserial primary key,
  purpose          text not null,
  month            date not null,
  reserved_micros  bigint not null check (reserved_micros >= 0),
  cost_micros      bigint check (cost_micros >= 0),
  model            text,
  input_tokens     int, output_tokens int, cache_read_tokens int, cache_write_tokens int,
  outcome          text check (outcome in ('ok', 'refused', 'truncated', 'error')),
  created_at       timestamptz not null default now(),
  settled_at       timestamptz
);
create index if not exists ai_usage_month on core.ai_usage (purpose, month);
