-- 0001 The Core Kit's tables, copied unchanged from the @simplexit packages' sql/ folders (audit, ops, email, stripe).
-- Upgrading a package whose SQL changed means a new numbered migration here, never an edit to this file.

-- @simplexit/audit: the audit log and its trigger (PLATFORM-STANDARD §8, after Restful's migration 0001).
-- Copy into the platform's next numbered migration. Idempotent. Then attach it to each tenant table:
--   select platform.attach_audit('public.orders');
-- A row change records {from, to} for the fields that changed (an insert has only `to`, a delete only `from`);
-- updated_at is left out and columns named like a password, token, secret or key show '[hidden]'.
-- Bookkeeping never fails the write it records: a failed insert is raised as a WARNING (the server log) and the write
-- proceeds. Who did it: the signed-in user from the request's JWT (Supabase), else null (a job or the service role).
create schema if not exists platform;
create table if not exists platform.audit_log (
  id bigserial primary key,
  tenant_id uuid,
  user_id uuid,
  table_name text not null,
  row_id text,
  action text not null,
  diff jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index if not exists audit_log_tenant_at on platform.audit_log (tenant_id, at desc);
create index if not exists audit_log_row on platform.audit_log (table_name, row_id, at desc);
alter table platform.audit_log enable row level security;

create or replace function platform.audit_user() returns uuid language plpgsql stable as $$
declare c text := nullif(current_setting('request.jwt.claims', true), '');
begin
  return nullif(c::jsonb->>'sub', '')::uuid;
exception when others then return null;
end $$;

create or replace function platform.audit_mask(j jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, case when k ~* '(pass(word)?|secret|token|api_?key|private|credential|totp|otp)' then to_jsonb('[hidden]'::text) else v end), '{}'::jsonb)
  from jsonb_each(coalesce(j, '{}'::jsonb) - 'updated_at') as e(k, v)
$$;

create or replace function platform.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  d jsonb;
begin
  begin
    if tg_op = 'UPDATE' then
      select jsonb_build_object(
        'from', coalesce(jsonb_object_agg(k, o->k) filter (where o->k is distinct from n->k), '{}'::jsonb),
        'to', coalesce(jsonb_object_agg(k, n->k) filter (where o->k is distinct from n->k), '{}'::jsonb))
        into d from jsonb_object_keys(n) as k where k <> 'updated_at';
      if d->'to' = '{}'::jsonb then return new; end if;   -- nothing changed but updated_at
      d := jsonb_build_object('from', platform.audit_mask(d->'from'), 'to', platform.audit_mask(d->'to'));
    elsif tg_op = 'INSERT' then d := jsonb_build_object('to', platform.audit_mask(n));
    else d := jsonb_build_object('from', platform.audit_mask(o));
    end if;
    insert into platform.audit_log (tenant_id, user_id, table_name, row_id, action, diff)
    values (nullif(r->>'tenant_id', '')::uuid, platform.audit_user(), tg_table_schema || '.' || tg_table_name, r->>'id', lower(tg_op), d);
  exception when others then
    raise warning 'audit_log insert failed for %.% %: % (%)', tg_table_schema, tg_table_name, r->>'id', sqlerrm, sqlstate;
  end;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function platform.attach_audit(t regclass) returns void language plpgsql as $$
begin
  execute format('drop trigger if exists audit_row on %s', t);
  execute format('create trigger audit_row after insert or update or delete on %s for each row execute function platform.audit()', t);
end $$;

-- @simplexit/ops: the one row the /healthz write probe upserts (TatamiWay 0061, Restful's platform.heartbeat).
-- Copy into the platform's next numbered migration. Idempotent. Service role only.
create schema if not exists platform;
create table if not exists platform.health_checks (id int primary key check (id = 1), checked_at timestamptz not null);
alter table platform.health_checks enable row level security;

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
