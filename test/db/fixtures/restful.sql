-- Restful's platform tables as migration 0001 defines the columns the view reads.
create schema if not exists platform;
create table platform.tenants (
  id uuid primary key default gen_random_uuid(), slug text unique not null, name text not null,
  status text not null default 'draft', plan text not null default 'starter', created_at timestamptz not null default now(),
  features jsonb not null default '{}'
);
create table platform.tenant_domains (
  host text primary key, tenant_id uuid not null references platform.tenants(id) on delete cascade, is_primary boolean not null default false,
  verified_at timestamptz, last_check_at timestamptz, last_check_error text
);
create table platform.presence_scans (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), created_by uuid,
  tenant_id uuid references platform.tenants(id), is_baseline boolean not null default false, place_id text, name text, address text, website text,
  rubric_version integer not null, score integer, checked_points integer not null, pillars jsonb not null default '[]', checks jsonb not null default '[]',
  facts jsonb not null default '{}', google_dropped_at timestamptz
);
create table platform.tenant_secrets (tenant_id uuid primary key, zapier_token text);
insert into platform.tenants (id, slug, name, status, plan) values
  ('00000000-0000-0000-0000-000000000001', 'carsons', 'Carson''s Table', 'live', 'quote'),
  ('00000000-0000-0000-0000-000000000002', 'resteasy', 'Rest Easy', 'draft', 'quote');
insert into platform.tenant_domains values
  ('carsons.restful.menu', '00000000-0000-0000-0000-000000000001', false, now(), now(), null),
  ('carsonstable.com', '00000000-0000-0000-0000-000000000001', true, null, now(), 'no DNS record yet');
insert into platform.tenant_secrets values ('00000000-0000-0000-0000-000000000001', 'secret-token');
