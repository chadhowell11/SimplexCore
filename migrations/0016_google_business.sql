-- Google Business Profile (D55, docs/GOOGLE-DESIGN.md): which tenant is connected to which profile, and what became of
-- each post. One Google Cloud project serves every platform. The permission is sealed (AES-256-GCM under
-- SXC_GBP_SEAL_KEY). Reviews and the words and pictures of posts are never stored. What Google tells us about a profile
-- or a post (its name, address, where it shows) is kept at most 30 days: Google's rule.

-- One attempt to connect. The state that rides through Google's screen and the code the platform confirms with are
-- stored hashed; each works once. The permission waits here, sealed, until the platform confirms who came back.
create table if not exists core.google_connects (
  id           bigserial primary key,
  product_key  text not null references core.products(key) on delete cascade,
  tenant_id    text not null check (length(tenant_id) between 1 and 200),
  state_hash   text not null unique,
  return_url   text not null check (return_url like 'https://%'),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  confirm_hash text unique,
  client_id    text not null,
  google_id    text,
  refresh_enc  text,
  created_at   timestamptz not null default now()
);

-- google_id is Google's own number for the account that connected, never its name or address. seen_at = when Google last
-- told us the title and address.
create table if not exists core.google_connections (
  product_key  text not null references core.products(key) on delete cascade,
  tenant_id    text not null check (length(tenant_id) between 1 and 200),
  client_id    text not null,
  google_id    text not null,
  refresh_enc  text not null,
  state        text not null check (state in ('choose_location', 'connected', 'reconnect')),
  account_id   text,
  location_id  text,
  title        text,
  address      text,
  verified     boolean,
  seen_at      timestamptz,
  problem      text,
  connected_at timestamptz not null default now(),
  checked_at   timestamptz not null default now(),
  primary key (product_key, tenant_id),
  check (state <> 'connected' or (account_id is not null and location_id is not null))
);
create index if not exists google_connections_who on core.google_connections (google_id);

-- One row per post or photo, keyed by the platform's own id for it (ref). left_at = the tenant disconnected.
create table if not exists core.google_posts (
  product_key    text not null references core.products(key) on delete cascade,
  tenant_id      text not null check (length(tenant_id) between 1 and 200),
  ref            text not null check (length(ref) between 1 and 100),
  fingerprint    text not null,
  kind           text not null check (kind in ('update', 'event', 'offer', 'photo')),
  state          text not null check (state in ('sending', 'processing', 'posted', 'rejected', 'refused', 'not_sent', 'reconnect', 'unknown', 'deleted')),
  detail         text,
  location_id    text not null,
  google_post_id text,
  permalink      text,
  next_check_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  left_at        timestamptz,
  primary key (product_key, tenant_id, ref)
);
create index if not exists google_posts_due on core.google_posts (next_check_at) where next_check_at is not null;
create index if not exists google_posts_recent on core.google_posts (updated_at desc);
