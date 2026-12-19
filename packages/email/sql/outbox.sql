-- @simplexit/email: the outbox and the suppression list (PLATFORM-STANDARD §7, after Restful's notifications_outbox and
-- TatamiWay's 0062 email_outbox). Copy into the platform's next numbered migration. Idempotent. Service role only.
--   status: pending, sent, suppressed, skipped, expired, failed. A row is claimed by moving send_after ahead (a lease).
--   data:   what the template needs (ids and values), not a rendered body, unless the platform renders at queue time.
--   dedupe_key: optional; one row per key (a reminder queued twice is one reminder).
create schema if not exists platform;
create extension if not exists pgcrypto;
create table if not exists platform.email_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid,
  to_address text not null,
  template text not null,
  data jsonb not null default '{}'::jsonb,
  category text not null default 'transactional' check (category in ('transactional', 'marketing')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'suppressed', 'skipped', 'expired', 'failed')),
  attempts int not null default 0,
  send_after timestamptz not null default now(),
  expires_at timestamptz,
  attempted_at timestamptz,
  sent_at timestamptz,
  provider_id text,
  last_error text,
  dedupe_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists email_outbox_due on platform.email_outbox (send_after) where status = 'pending';
create index if not exists email_outbox_tenant on platform.email_outbox (tenant_id, created_at desc);
create unique index if not exists email_outbox_dedupe on platform.email_outbox (dedupe_key) where dedupe_key is not null;
alter table platform.email_outbox enable row level security;

-- Fed by the provider's bounce and complaint webhook (suppressionFrom). A marketing unsubscribe is a tenant's own
-- list, never this one (Restful D204).
create table if not exists platform.email_suppressions (
  email text primary key check (email = lower(email)),
  reason text not null check (reason in ('bounced', 'complained', 'manual')),
  at timestamptz not null default now()
);
alter table platform.email_suppressions enable row level security;
