-- SimplexCore read-only access for Restful. Run once in Restful's Supabase SQL editor (owner step, docs/OWNER-STEPS.md).
--
-- What it does: adds a schema `simplexcore` holding four views, and a login role `simplexcore_reader` that can
-- read those views and nothing else. It changes no table, no row and no code of Restful, and Restful never calls it.
-- The views show tenant names, slugs, status and plan, each domain's state, COUNTS of sign-ins, and each restaurant's
-- "before Restful" Presence Score (what its public website and Google listing showed). No emails, no people. Safe to run twice. To remove everything: see the bottom of this file.
--
-- After running it, set the role's password in the same editor (choose a long random one):
--   alter role simplexcore_reader with password '<long random password>';
-- then give SimplexCore the address as SXC_READER_RESTFUL on Render:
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

create or replace view simplexcore.tenants as
select t.id::text as tenant_id, t.slug, t.name, t.status, t.plan, t.created_at
  from platform.tenants t;

-- Restful's states: verified_at set = active (one bad re-check never un-verifies it); otherwise awaiting DNS or TLS.
create or replace view simplexcore.domains as
select d.host, d.tenant_id::text as tenant_id, d.is_primary,
       case when d.verified_at is not null then 'active' else 'pending_dns' end as state,
       d.verified_at, d.last_check_at, d.last_check_error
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

-- Each restaurant's Presence Score baseline (its D330), so SimplexCore can keep a copy (SimplexCore D37). A business's
-- public website and Google listing only. The showroom's is invented by its nightly reset and is left out.
create or replace view simplexcore.presence_baselines as
select s.id::text as scan_id, s.tenant_id::text as tenant_id, t.name as tenant_name, s.created_at, s.place_id, s.name, s.website,
       s.rubric_version, s.score, s.checked_points, s.checks, s.facts, s.google_dropped_at
  from platform.presence_scans s join platform.tenants t on t.id = s.tenant_id
 where s.is_baseline and t.status <> 'archived' and t.slug <> 'resteasy';

revoke all on all tables in schema simplexcore from public;
grant usage on schema simplexcore to simplexcore_reader;
grant select on simplexcore.tenants, simplexcore.domains, simplexcore.activity, simplexcore.presence_baselines to simplexcore_reader;

-- To remove SimplexCore's access completely:
--   drop schema simplexcore cascade;
--   drop role simplexcore_reader;
