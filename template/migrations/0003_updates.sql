-- 0003 The example feature: short updates a tenant writes and publishes on its public site. It shows every part of a
-- feature working end to end (table, rules, API, admin page, public page, guide article, tests). Copy it for your
-- first real feature; docs/FIRST-FEATURE.md says which files.
create table if not exists public.updates (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references platform.tenants(id) on delete cascade,
  title      text not null check (length(title) between 1 and 120),
  body       text not null default '' check (length(body) <= 4000),
  published  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists updates_tenant on public.updates (tenant_id, created_at desc);
select platform.protect('public.updates', 'staff', 'manager', 'published');
