-- 0001 SimplexCore's own schema (Phase 1: watch only). Runs at boot under an advisory lock (scripts/migrate.js).
-- Nothing here is a platform's data of record: tenants, domains and activity are copies read from each platform's
-- read-only views (setup/<product>.sql), kept so the console can show the last good read when a platform can't be read.
create extension if not exists pgcrypto;
create schema if not exists core;

create table if not exists core.heartbeat (
  id int primary key default 1 check (id = 1),
  at timestamptz not null
);

-- Operators: the people who sign in to the console (you, later staff). Never an env list.
create table if not exists core.operators (
  id               uuid primary key default gen_random_uuid(),
  email            text not null unique check (email = lower(email) and position('@' in email) > 1),
  name             text not null default '',
  password_hash    text not null,                 -- scrypt$N$r$p$salt$hash (lib/auth/password.js)
  totp_secret_enc  text,                          -- AES-256-GCM under SXC_TOTP_KEY; null until enrolled
  totp_enrolled_at timestamptz,
  totp_last_step   bigint,                        -- the last accepted time step: a code is used once
  disabled_at      timestamptz,
  last_sign_in_at  timestamptz,
  created_at       timestamptz not null default now()
);

-- A session is a random token held in an HttpOnly cookie; only its sha256 is stored.
-- stage 'password' = the password was right, the authenticator code is still owed; 'full' = signed in.
create table if not exists core.sessions (
  token_hash   text primary key,
  operator_id  uuid not null references core.operators(id) on delete cascade,
  stage        text not null check (stage in ('password', 'full')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  last_seen_at timestamptz not null default now(),
  ip           text,
  user_agent   text
);
create index if not exists sessions_operator on core.sessions (operator_id);

create table if not exists core.login_attempts (
  id    bigserial primary key,
  email text not null,
  ip    text,
  ok    boolean not null,
  at    timestamptz not null default now()
);
create index if not exists login_attempts_email_at on core.login_attempts (email, at desc);
create index if not exists login_attempts_ip_at on core.login_attempts (ip, at desc);

-- The product registry. data_scope 'health_only' = SimplexCore reads nothing but the health check (OwnHealth).
create table if not exists core.products (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  name        text not null,
  base_url    text not null check (base_url ~ '^https?://'),
  health_url  text not null check (health_url ~ '^https?://'),
  kind        text not null check (kind in ('multi_tenant', 'single_domain')),
  data_scope  text not null check (data_scope in ('directory', 'health_only')),
  enabled     boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

insert into core.products (key, name, base_url, health_url, kind, data_scope, sort) values
  ('restful',    'Restful',    'https://restful.menu',   'https://restful.menu/healthz',      'multi_tenant',  'directory',   10),
  ('tatamiway',  'TatamiWay',  'https://tatamiway.com',  'https://tatamiway.com/healthz',     'multi_tenant',  'directory',   20),
  ('morphsight', 'MorphSight', 'https://morphsight.net', 'https://morphsight.net/api/health', 'multi_tenant',  'directory',   30),
  ('ownhealth',  'OwnHealth',  'https://ownhealth.fit',  'https://ownhealth.fit/healthz',     'single_domain', 'health_only', 40)
on conflict (key) do nothing;

-- Health: every probe (kept 30 days) and the state the console shows.
create table if not exists core.health_checks (
  id           bigserial primary key,
  product_key  text not null references core.products(key) on delete cascade,
  checked_at   timestamptz not null default now(),
  ok           boolean not null,
  http_status  int,
  latency_ms   int,
  error        text
);
create index if not exists health_checks_product_at on core.health_checks (product_key, checked_at desc);

create table if not exists core.product_status (
  product_key          text primary key references core.products(key) on delete cascade,
  state                text not null check (state in ('unknown', 'up', 'slow', 'degraded', 'down')),
  since                timestamptz not null default now(),
  last_checked_at      timestamptz,
  last_ok_at           timestamptz,
  consecutive_failures int not null default 0,
  last_http_status     int,
  last_latency_ms      int,
  last_error           text
);

-- Each collector's last run per product: "not configured", "could not read" and "read, nothing there" are different.
create table if not exists core.collector_runs (
  product_key     text not null references core.products(key) on delete cascade,
  collector       text not null check (collector in ('directory', 'activity')),
  state           text not null check (state in ('not_configured', 'ok', 'failed')),
  last_attempt_at timestamptz not null,
  last_ok_at      timestamptz,
  last_error      text,
  row_count       int,
  primary key (product_key, collector)
);

-- Copies of each platform's tenants and domains, as of the last good read. gone_at = no longer in the platform's
-- list (kept, never deleted here, so a removed tenant is visible as removed rather than silently missing).
create table if not exists core.tenants (
  product_key   text not null references core.products(key) on delete cascade,
  tenant_id     text not null,
  slug          text,
  name          text not null,
  status        text,
  plan          text,
  created_at    timestamptz,
  first_seen_at timestamptz not null default now(),
  seen_at       timestamptz not null default now(),
  gone_at       timestamptz,
  primary key (product_key, tenant_id)
);

create table if not exists core.domains (
  product_key      text not null references core.products(key) on delete cascade,
  host             text not null,
  tenant_id        text,
  is_primary       boolean not null default false,
  state            text not null,
  verified_at      timestamptz,
  last_check_at    timestamptz,
  last_check_error text,
  first_seen_at    timestamptz not null default now(),
  seen_at          timestamptz not null default now(),
  gone_at          timestamptz,
  primary key (product_key, host)
);

-- One activity snapshot per product per day (the latest read that day wins): counts only, never people.
create table if not exists core.activity_daily (
  product_key text not null references core.products(key) on delete cascade,
  day         date not null,
  users_total int not null,
  active_1d   int not null,
  active_7d   int not null,
  active_30d  int not null,
  new_30d     int not null,
  taken_at    timestamptz not null default now(),
  primary key (product_key, day)
);

-- Console actions. A failure to write here is logged and never fails the action (lib/audit.js).
create table if not exists core.audit_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  operator_id uuid references core.operators(id) on delete set null,
  action      text not null,
  target      text,
  detail      jsonb not null default '{}'::jsonb,
  ip          text
);
create index if not exists audit_log_at on core.audit_log (at desc);

-- Only the server's own role touches the core schema; nothing is exposed to an anonymous API.
revoke all on schema core from public;
