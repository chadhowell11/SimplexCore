create schema if not exists platform;
create type plan_tier as enum ('free', 'keeper', 'breeder', 'storefront');
create table public.tenants (
  id uuid default gen_random_uuid() primary key, name text not null default 'My Collection', status text not null default 'active',
  slug text unique, plan plan_tier not null default 'free', created_at timestamptz not null default now()
);
create table platform.tenant_domains (
  host text primary key, tenant_id uuid not null references public.tenants on delete cascade, is_primary boolean not null default false,
  redirect_only boolean not null default false,
  status text not null default 'pending_dns' check (status in ('pending_dns','pending_tls','active','degraded','failed')),
  verify_token text not null default 'x', verified_at timestamptz, last_check_at timestamptz, last_check_step text, last_check_error text,
  consecutive_failures int not null default 0, created_at timestamptz not null default now()
);
insert into public.tenants (id, name, slug, plan) values ('00000000-0000-0000-0000-0000000000b1', 'Ronin Reptiles', 'ronin', 'breeder');
insert into platform.tenant_domains (host, tenant_id, status) values ('ronin.morphsight.net', '00000000-0000-0000-0000-0000000000b1', 'active'),
  ('roninreptiles.com', '00000000-0000-0000-0000-0000000000b1', 'pending_tls');
