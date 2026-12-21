-- SimplexCore read-only access for OwnHealth: COUNTS ONLY (D21). Run once in OwnHealth's Supabase SQL editor (owner
-- step, docs/OWNER-STEPS.md section 5).
--
-- OwnHealth holds health information, so this script is narrower than the other platforms'. It adds a schema
-- `simplexcore` holding ONE view, `simplexcore.activity`, and a login role `simplexcore_reader` that can read that view
-- and nothing else. The view returns a single row of five whole numbers: how many accounts exist, how many were active
-- in the last 1, 7 and 30 days, and how many were created in the last 30 days.
--
-- What it never exposes: no email, name, role, coach, team or any other column of `users`; nothing from the `store`
-- table (protocols, journals, check-ins, nutrition, workouts, orders), nothing from lab orders or lab results, and no
-- tenant or team directory. The role cannot read `users` or `store` itself; only the view's owner can, to count.
-- It changes no table, no row and no code of OwnHealth, and OwnHealth never calls it. Safe to run twice. To remove
-- everything: see the bottom of this file.
--
-- After running it, set the role's password in the same editor (choose a long random one):
--   alter role simplexcore_reader with password '<long random password>';
-- then give SimplexCore the address as SXC_READER_OWNHEALTH on Render:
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

-- Activity: counts only. "Active" is the later of the last sign-in (users.last_login_at) and the last signed-in visit
-- (OwnHealth stamps metadata.lastActiveAt on any request, at most every 5 minutes), so a member who stays signed in
-- for weeks still counts. Only that one timestamp is read from metadata, and only inside a count; a value that isn't
-- an ISO timestamp is ignored rather than failing the read. Every account is counted (members, coaches, staff).
create or replace view simplexcore.activity as
with seen as (
  select u.created_at,
         greatest(u.last_login_at,
                  case when u.metadata->>'lastActiveAt' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})$'
                       then (u.metadata->>'lastActiveAt')::timestamptz end) as active_at
    from public.users u
)
select count(*)::int                                                     as users_total,
       count(*) filter (where active_at > now() - interval '1 day')::int   as active_1d,
       count(*) filter (where active_at > now() - interval '7 days')::int  as active_7d,
       count(*) filter (where active_at > now() - interval '30 days')::int as active_30d,
       count(*) filter (where created_at > now() - interval '30 days')::int as new_30d
  from seen;

-- An earlier copy of another platform's script may have left these here; OwnHealth has no directory to show.
drop view if exists simplexcore.tenants;
drop view if exists simplexcore.domains;

revoke all on all tables in schema simplexcore from public;
grant usage on schema simplexcore to simplexcore_reader;
grant select on simplexcore.activity to simplexcore_reader;

-- To remove SimplexCore's access completely:
--   drop schema simplexcore cascade;
--   drop role simplexcore_reader;
