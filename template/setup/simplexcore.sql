-- SimplexCore read-only access for Exampleco. Run once in Exampleco's Supabase SQL editor (docs/OWNER-STEPS.md, step 9).
--
-- It adds a schema `simplexcore` holding three views, and a login role `simplexcore_reader` that can read those views and
-- nothing else. The views show tenant names, short names, status and plan, each domain's state, and COUNTS of sign-ins.
-- No emails, no people. Safe to run twice. To remove everything: see the bottom of this file.
--
-- After running it, set the role's password in the same editor (choose a long random one):
--   alter role simplexcore_reader with password '<long random password>';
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

create or replace view simplexcore.tenants as
select t.id::text as tenant_id, t.slug, t.name, t.status, t.plan, t.created_at from platform.tenants t;

create or replace view simplexcore.domains as
select d.host, d.tenant_id::text as tenant_id, d.is_primary, d.status as state, d.verified_at, d.last_check_at, d.last_check_error from platform.tenant_domains d;

-- Counts only. last_sign_in_at moves on a fresh sign-in, not when a session renews, so people who stay signed in are undercounted.
create or replace view simplexcore.activity as
select count(*)::int                                                           as users_total,
       count(*) filter (where last_sign_in_at > now() - interval '1 day')::int   as active_1d,
       count(*) filter (where last_sign_in_at > now() - interval '7 days')::int  as active_7d,
       count(*) filter (where last_sign_in_at > now() - interval '30 days')::int as active_30d,
       count(*) filter (where created_at > now() - interval '30 days')::int      as new_30d
  from auth.users where deleted_at is null;

revoke all on all tables in schema simplexcore from public;
grant usage on schema simplexcore to simplexcore_reader;
grant select on simplexcore.tenants, simplexcore.domains, simplexcore.activity to simplexcore_reader;

-- To remove SimplexCore's access completely:
--   drop schema simplexcore cascade;
--   drop role simplexcore_reader;
