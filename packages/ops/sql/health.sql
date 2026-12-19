-- @simplexit/ops: the one row the /healthz write probe upserts (TatamiWay 0061, Restful's platform.heartbeat).
-- Copy into the platform's next numbered migration. Idempotent. Service role only.
create schema if not exists platform;
create table if not exists platform.health_checks (id int primary key check (id = 1), checked_at timestamptz not null);
alter table platform.health_checks enable row level security;
