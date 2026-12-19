-- Alerts (Phase 1b): an outbox of emails to the owner. A row is written in the same transaction as the change it
-- reports (a platform going down or recovering, a data read failing for an hour or recovering), then sent by
-- lib/alerts.js with the row id as the provider's idempotency key, so a retry never sends twice.
create table if not exists core.alerts (
  id            bigserial primary key,
  product_key   text references core.products(key) on delete cascade,
  kind          text not null check (kind in ('down', 'recovered', 'read_failing', 'read_recovered', 'test')),
  subject       text not null,
  body          text not null,
  state         text not null default 'pending' check (state in ('pending', 'sent', 'failed', 'not_configured')),
  attempts      int not null default 0,
  last_error    text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz
);
create index if not exists alerts_pending on core.alerts (id) where state = 'pending';
create index if not exists alerts_recent on core.alerts (created_at desc);

-- When a read started failing (kept across failed runs), and when we told the owner about it.
alter table core.collector_runs add column if not exists failing_since timestamptz;
alter table core.collector_runs add column if not exists alerted_at timestamptz;
