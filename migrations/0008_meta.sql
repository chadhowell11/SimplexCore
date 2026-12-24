-- The SimplexIT Meta app (D31, docs/META-DESIGN.md): which tenant is connected to which Facebook Page, and what became
-- of each post. Tokens are sealed (AES-256-GCM under SXC_META_SEAL_KEY). The words and pictures of a post are never
-- kept: only its outcome and a fingerprint, so that the same post is never sent twice.
-- app_id: which Meta app it was made with. Platforms can share one app or have their own, and Meta's id for a person
-- (fb_user_id) is different in every app, so the two always go together.

-- One attempt to connect. The state that rides through Meta's screen and the code the platform confirms with are
-- stored hashed; each works once. The token waits here, sealed, until the platform confirms who came back.
create table if not exists core.meta_connects (
  id             bigserial primary key,
  product_key    text not null references core.products(key) on delete cascade,
  tenant_id      text not null check (length(tenant_id) between 1 and 200),
  state_hash     text not null unique,
  return_url     text not null check (return_url ~ '^https://'),
  expires_at     timestamptz not null,
  used_at        timestamptz,
  confirm_hash   text unique,
  app_id         text not null,
  fb_user_id     text,
  user_token_enc text,
  created_at     timestamptz not null default now()
);
create index if not exists meta_connects_fb on core.meta_connects (app_id, fb_user_id);

create table if not exists core.meta_connections (
  product_key    text not null references core.products(key) on delete cascade,
  tenant_id      text not null check (length(tenant_id) between 1 and 200),
  app_id         text not null,
  fb_user_id     text not null,
  user_token_enc text not null,
  state          text not null check (state in ('choose_page', 'connected', 'reconnect')),
  page_id        text,
  page_name      text,
  page_token_enc text,
  ig_id          text,
  ig_username    text,
  problem        text,
  connected_at   timestamptz not null default now(),
  checked_at     timestamptz not null default now(),
  primary key (product_key, tenant_id),
  check (state <> 'connected' or (page_id is not null and page_token_enc is not null))
);
create index if not exists meta_connections_fb on core.meta_connections (app_id, fb_user_id);

-- One row per post, keyed by the platform's own id for it (ref). left_at = the tenant disconnected; pruned after that.
create table if not exists core.meta_posts (
  product_key   text not null references core.products(key) on delete cascade,
  tenant_id     text not null check (length(tenant_id) between 1 and 200),
  ref           text not null check (length(ref) between 1 and 100),
  fingerprint   text not null,
  place         text not null check (place in ('facebook', 'instagram')),
  kind          text not null check (kind in ('post', 'video', 'story', 'reel')),
  state         text not null check (state in ('sending', 'processing', 'posted', 'draft', 'scheduled', 'refused', 'not_sent', 'reconnect', 'unknown', 'deleted')),
  detail        text,
  page_id       text not null,
  app_id        text not null,
  fb_user_id    text not null,
  container_id  text,
  meta_post_id  text,
  permalink     text,
  scheduled_for timestamptz,
  next_check_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  left_at       timestamptz,
  primary key (product_key, tenant_id, ref)
);
create index if not exists meta_posts_due on core.meta_posts (next_check_at) where next_check_at is not null;
create index if not exists meta_posts_recent on core.meta_posts (updated_at desc);
create index if not exists meta_posts_fb on core.meta_posts (app_id, fb_user_id);

-- A person asked Meta to have their data deleted: the code they can look up, and how much was removed. Never who.
create table if not exists core.meta_deletions (
  code         text primary key,
  connections  int not null,
  posts        int not null,
  done_at      timestamptz not null default now()
);
