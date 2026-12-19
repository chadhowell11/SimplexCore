-- SimplexCore read-only access for TatamiWay. Run once in TatamiWay's Supabase SQL editor (owner step, docs/OWNER-STEPS.md).
--
-- What it does: adds a schema `simplexcore` holding three views, and a login role `simplexcore_reader` that can
-- read those views and nothing else. It changes no table, no row and no code of TatamiWay, and TatamiWay never calls it.
-- The views show tenant names, slugs, status and plan, each domain's state, and COUNTS of sign-ins. No emails,
-- no people, no tenant content. Safe to run twice. To remove everything: see the bottom of this file.
--
-- After running it, set the role's password in the same editor (choose a long random one):
--   alter role simplexcore_reader with password '<long random password>';
-- then give SimplexCore the address as SXC_READER_TATAMIWAY on Render:
--   postgres://simplexcore_reader.<project-ref>:<password>@<pooler-host>:5432/postgres
-- (Supabase: Project Settings > Database > Connection string > Session pooler; swap in the role and password.)

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'simplexcore_reader') then
    create role simplexcore_reader login nosuperuser nocreatedb nocreaterole noinherit;
  end if;
end $$;
alter role simplexcore_reader set default_transaction_read_only = on;
alter role simplexcore_reader set statement_timeout = '15s';
alter role simplexcore_reader connection limit 4;

create schema if not exists simplexcore;
revoke all on schema simplexcore from public;

-- A tenant here is a dojo or an association (platform.tenants.kind).
create or replace view simplexcore.tenants as
select t.id::text as tenant_id, t.slug, t.name, t.status, t.plan, t.created_at
  from platform.tenants t;

-- verified_at set = active (degraded when Render reports an error on it); otherwise pending, with Render's word on it.
create or replace view simplexcore.domains as
select d.host, d.tenant_id::text as tenant_id, d.is_primary,
       case when d.verified_at is not null and d.provider_state = 'error' then 'degraded'
            when d.verified_at is not null then 'active'
            when d.provider_state = 'dns_ok' then 'pending_tls'
            else 'pending_dns' end as state,
       d.verified_at, d.last_check_at, coalesce(d.provider_error, d.last_check_error) as last_check_error
  from platform.tenant_domains d;

-- Activity: counts only. "Signed in" is auth.users.last_sign_in_at, which moves on a fresh sign-in, not on a token
-- refresh, so it undercounts people who stay signed in for weeks.
create or replace view simplexcore.activity as
select count(*)::int                                                          as users_total,
       count(*) filter (where last_sign_in_at > now() - interval '1 day')::int  as active_1d,
       count(*) filter (where last_sign_in_at > now() - interval '7 days')::int as active_7d,
       count(*) filter (where last_sign_in_at > now() - interval '30 days')::int as active_30d,
       count(*) filter (where created_at > now() - interval '30 days')::int     as new_30d
  from auth.users
 where deleted_at is null;

revoke all on all tables in schema simplexcore from public;
grant usage on schema simplexcore to simplexcore_reader;
grant select on simplexcore.tenants, simplexcore.domains, simplexcore.activity to simplexcore_reader;

-- To remove SimplexCore's access completely:
--   drop schema simplexcore cascade;
--   drop role simplexcore_reader;
