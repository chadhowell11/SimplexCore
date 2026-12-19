create schema if not exists platform;
create table platform.tenants (
  id uuid primary key, slug text not null unique, name text not null, created_at timestamptz not null default now(),
  status text not null default 'live', plan text not null default 'standard'
);
create table platform.tenant_domains (
  host text primary key, tenant_id uuid not null references platform.tenants(id) on delete cascade, is_primary boolean not null default false,
  verified_at timestamptz, last_check_at timestamptz, last_check_error text, created_at timestamptz not null default now(),
  provider_state text check (provider_state is null or provider_state in ('pending_dns', 'dns_ok', 'error')), provider_error text, provider_checked_at timestamptz
);
insert into platform.tenants (id, slug, name) values ('00000000-0000-0000-0000-0000000000a1', 'vfa', 'Valley Fighting Arts');
insert into platform.tenant_domains (host, tenant_id, is_primary, verified_at, provider_state, provider_error) values
  ('vfa.tatamiway.com', '00000000-0000-0000-0000-0000000000a1', false, now(), null, null),
  ('valleyfightingarts.com', '00000000-0000-0000-0000-0000000000a1', true, null, 'dns_ok', null),
  ('old.example.com', '00000000-0000-0000-0000-0000000000a1', false, now(), 'error', 'Render reports a certificate error');
