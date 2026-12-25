-- Each tenant's logo (D42), read once a day from the home page of its own website, as any visitor's browser would, and
-- kept here as one small square PNG. 'none' = the site was read and names no logo; 'failed' = it couldn't be read, and
-- the last good picture stays. Nothing else from the page is kept.
create table if not exists core.tenant_logos (
  product_key text not null,
  tenant_id   text not null,
  state       text not null check (state in ('ok', 'none', 'failed')),
  host        text not null,
  png         bytea check (octet_length(png) <= 400000),
  sha         text,
  why         text,
  checked_at  timestamptz not null default now(),
  changed_at  timestamptz,
  primary key (product_key, tenant_id),
  foreign key (product_key, tenant_id) references core.tenants (product_key, tenant_id) on delete cascade,
  check ((png is null) = (sha is null)),
  check (state <> 'ok' or png is not null),
  check (state <> 'none' or png is null)
);
