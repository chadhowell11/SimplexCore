-- Telemetry (D25, D27; docs/TELEMETRY-DESIGN.md): daily counts the platforms send. Counts only: no visit, address,
-- visitor or person is ever a row here. Only a 'directory' platform may send them (routes/collect.js), never OwnHealth.

create table if not exists core.telemetry_daily (
  product_key text not null references core.products(key) on delete cascade,
  tenant_id   text not null check (length(tenant_id) between 1 and 200),
  surface     text not null check (surface in ('site', 'admin')),
  day         date not null,                      -- the tenant's local day
  event       text not null check (event in ('visit', 'page_view', 'item_view', 'action', 'item_ordered')),
  page        text not null default '',
  action      text not null default '',
  item        text not null default '',
  source      text not null default '',
  device      text not null default '',
  role        text not null default '',
  n           bigint not null check (n > 0),
  units       bigint not null default 0 check (units >= 0),
  primary key (product_key, tenant_id, surface, day, event, page, action, item, source, device, role),
  check (surface = 'admin' or role = '')
);
create index if not exists telemetry_daily_day on core.telemetry_daily (day);

-- A batch is applied once; its id is remembered for 48 hours, so a retry counts nothing twice.
create table if not exists core.telemetry_batches (
  product_key text not null references core.products(key) on delete cascade,
  batch_id    uuid not null,
  received_at timestamptz not null default now(),
  primary key (product_key, batch_id)
);

-- One row per tenant per finished day, with the platform's own database totals. Closed with no counts is a true zero;
-- not closed is "couldn't tell".
create table if not exists core.telemetry_days (
  product_key text not null references core.products(key) on delete cascade,
  tenant_id   text not null check (length(tenant_id) between 1 and 200),
  day         date not null,
  totals      jsonb not null default '{}'::jsonb,
  closed_at   timestamptz not null default now(),
  primary key (product_key, tenant_id, day)
);
create index if not exists telemetry_days_day on core.telemetry_days (day);

-- What an item is called, for the console, and the last day it couldn't be ordered online (so a dish that was switched
-- off is never called "rarely ordered").
create table if not exists core.telemetry_items (
  product_key    text not null references core.products(key) on delete cascade,
  tenant_id      text not null check (length(tenant_id) between 1 and 200),
  item           text not null check (length(item) between 1 and 64),
  name           text not null check (length(name) between 1 and 200),
  unorderable_on date,
  updated_at     timestamptz not null default now(),
  primary key (product_key, tenant_id, item)
);
