-- 0002 Tenants, their domains, the people who run them, and the rules that keep tenants apart.
--
-- Schema `platform` is the server's own: nothing in it is granted to a tenant's requests.
-- Schema `public` holds tenant data. Every table there goes through platform.protect(), which gives it row-level
-- security, a restrictive tenant fence, role rules and the audit trigger. test/db/isolation.test.js fails on one without.

-- The role a tenant's request runs as (lib/db.js). It can't sign in, owns nothing and can't skip row-level security.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'exampleco_app') then create role exampleco_app nologin; end if;
  execute format('grant exampleco_app to %I', current_user);
end $$;

create table if not exists platform.tenants (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'),
  name       text not null check (length(name) between 1 and 120),
  status     text not null default 'setup' check (status in ('setup', 'live', 'archived')),
  plan       text,
  features   jsonb not null default '{}'::jsonb,
  timezone   text not null default 'America/New_York',
  accent     text check (accent ~ '^#[0-9a-f]{6}$'),
  reply_to   text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists platform.tenant_domains (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references platform.tenants(id) on delete cascade,
  host             text not null unique check (host = lower(host)),
  is_primary       boolean not null default false,
  status           text not null default 'pending_dns' check (status in ('pending_dns', 'pending_tls', 'active', 'degraded', 'failed')),
  verify_token     text not null,
  failures         int not null default 0,
  verified_at      timestamptz,
  last_check_at    timestamptz,
  last_check_error text,
  created_at       timestamptz not null default now()
);
create unique index if not exists tenant_domains_one_primary on platform.tenant_domains (tenant_id) where is_primary;

create table if not exists platform.slug_redirects (
  old_slug   text primary key,
  tenant_id  uuid not null references platform.tenants(id) on delete cascade,
  expires_at timestamptz not null
);

-- Platform administrators are rows, never an env list. The first is made by scripts/grant-admin.js.
create table if not exists platform.platform_admins (
  user_id    uuid primary key,
  email      text not null unique check (email = lower(email)),
  created_at timestamptz not null default now()
);

-- What Stripe last said about a tenant's subscription (lib/stripe.js). A mirror, never the truth.
create table if not exists platform.tenant_billing (
  tenant_id          uuid primary key references platform.tenants(id) on delete restrict,
  mode               text not null check (mode in ('test', 'live')),
  stripe_customer_id text unique,
  subscription_id    text,
  status             text,
  updated_at         timestamptz not null default now()
);

-- "Ask Exampleco": a tenant's questions and requests (UI-UX-STANDARD 2.13).
create table if not exists platform.support_requests (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references platform.tenants(id) on delete cascade,
  user_id     uuid not null,
  asker_name  text not null,
  asker_role  text not null,
  reply_to    text not null,
  kind        text not null check (kind in ('question', 'request', 'problem')),
  message     text not null check (length(message) between 1 and 4000),
  page        text,
  status      text not null default 'sent' check (status in ('sent', 'answered', 'closed')),
  outbox_id   uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists support_requests_open on platform.support_requests (status, created_at desc);

-- Days whose visit counts SimplexCore has taken (lib/jobs.js).
create table if not exists platform.telemetry_days (day date primary key, closed_at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['tenants', 'tenant_domains', 'slug_redirects', 'platform_admins', 'tenant_billing', 'support_requests', 'telemetry_days'] loop
    execute format('alter table platform.%I enable row level security', t);
  end loop;
end $$;

-- Who the current statement is for, set by lib/db.js for one transaction. No tenant named = no rows.
create or replace function platform.current_tenant() returns uuid language sql stable as
  $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;
create or replace function platform.member_rank(r text) returns int language sql immutable as
  $$ select case r when 'owner' then 3 when 'manager' then 2 when 'staff' then 1 else 0 end $$;
create or replace function platform.has_role(min_role text) returns boolean language sql stable as
  $$ select platform.member_rank(current_setting('app.member_role', true)) >= platform.member_rank(min_role) $$;

-- platform.protect('public.things', 'staff', 'manager', 'published'):
--   who may add and change rows, who may delete them, and which rows a visitor to the public site may read.
create or replace function platform.protect(t regclass, write_role text, delete_role text, public_when text default 'false') returns void language plpgsql as $$
declare r text;
begin
  if platform.member_rank(write_role) = 0 or platform.member_rank(delete_role) = 0 then raise exception 'protect: % and % must be staff, manager or owner', write_role, delete_role; end if;
  execute format('alter table %s alter column tenant_id set not null, alter column tenant_id drop default, enable row level security', t);
  foreach r in array array['anon', 'authenticated'] loop -- Supabase's own API roles: this platform doesn't use them
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on %s from %I', t, r); end if;
  end loop;
  execute format('revoke all on %s from public', t);
  execute format('grant select, insert, update, delete on %s to exampleco_app', t);
  foreach r in array array['tenant_fence', 'read_rows', 'insert_rows', 'update_rows', 'delete_rows'] loop execute format('drop policy if exists %I on %s', r, t); end loop;
  execute format('create policy tenant_fence on %s as restrictive for all to exampleco_app using (tenant_id = platform.current_tenant()) with check (tenant_id = platform.current_tenant())', t);
  execute format('create policy read_rows on %s for select to exampleco_app using (platform.has_role(''staff'') or (%s))', t, public_when);
  execute format('create policy insert_rows on %s for insert to exampleco_app with check (platform.has_role(%L))', t, write_role);
  execute format('create policy update_rows on %s for update to exampleco_app using (platform.has_role(%L)) with check (platform.has_role(%L))', t, write_role, write_role);
  execute format('create policy delete_rows on %s for delete to exampleco_app using (platform.has_role(%L))', t, delete_role);
  perform platform.attach_audit(t);
end $$;

grant usage on schema platform, public to exampleco_app;
revoke all on function platform.protect(regclass, text, text, text) from public;

-- The people who run each tenant. Managers add staff; only owners change owners (lib/people.js).
create table if not exists public.memberships (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references platform.tenants(id) on delete cascade,
  user_id    uuid not null,
  email      text not null check (email = lower(email)),
  name       text not null default '',
  role       text not null check (role in ('staff', 'manager', 'owner')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);
create index if not exists memberships_user on public.memberships (user_id);
select platform.protect('public.memberships', 'manager', 'manager');
