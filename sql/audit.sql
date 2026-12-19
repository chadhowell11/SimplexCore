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
