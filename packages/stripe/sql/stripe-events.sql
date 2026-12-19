-- @simplexit/stripe: the webhook ledger (PLATFORM-STANDARD §6.3, after Restful's migration 0057).
-- Copy into the platform's next numbered migration. Idempotent. Service role only: no policy grants anyone else a row.
-- One row per Stripe event id, claimed before the event is handled. processed_at is null while a handler runs; a failed
-- handler deletes its claim so Stripe's retry is a real retry. `error` keeps why an event was recorded and not acted on.
create schema if not exists platform;
create table if not exists platform.stripe_events (
  id text primary key,
  mode text not null check (mode in ('test', 'live')),
  tenant_id uuid,
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text
);
create index if not exists stripe_events_tenant on platform.stripe_events (tenant_id, received_at desc);
alter table platform.stripe_events enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on platform.stripe_events from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on platform.stripe_events from authenticated; end if;
end $$;
