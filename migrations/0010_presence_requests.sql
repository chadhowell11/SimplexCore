-- Scans a platform asks for (D38): a restaurant that asked for a demo, or a tenant that just signed up. The platform sends
-- a business (its name, town and website), never a person, with a reference of its own so asking twice is one request.
-- The monitor scans each in turn (lib/presence-requests.js) and the scan is a draft like any other.
create table if not exists core.presence_requests (
  id           bigserial primary key,
  product_key  text not null references core.products(key) on delete cascade,
  ref          text not null check (length(ref) between 1 and 100),
  kind         text not null check (kind in ('demo_request', 'sign_up')),
  name         text not null check (length(name) between 1 and 200),
  city         text check (length(city) <= 120),
  website      text check (length(website) <= 500),
  tenant_id    text check (length(tenant_id) between 1 and 200),
  state        text not null default 'waiting' check (state in ('waiting', 'done', 'failed')),
  attempts     int not null default 0,
  next_try_at  timestamptz not null default now(),
  last_error   text,
  scan_id      bigint references core.presence_scans(id) on delete set null,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz,
  unique (product_key, ref),
  check ((kind = 'sign_up') = (tenant_id is not null)),
  check ((state = 'waiting') = (finished_at is null))
);
create index if not exists presence_requests_waiting on core.presence_requests (next_try_at) where state = 'waiting';
create index if not exists presence_requests_recent on core.presence_requests (product_key, created_at desc);

alter table core.presence_scans drop constraint if exists presence_scans_source_check;
alter table core.presence_scans add constraint presence_scans_source_check check (source in ('console', 'monthly', 'import', 'request'));
