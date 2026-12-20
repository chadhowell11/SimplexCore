-- Fewer authenticator codes, longer sign-ins (D19).
--
-- core.trusted_devices: a browser where the operator entered a code and ticked "Remember this device". Like a session,
-- it is a random token in an HttpOnly cookie (sxc_device) and only its sha256 is stored. For 30 days a sign-in on that
-- browser needs the password only. Changing the password or turning codes back on forgets every other one.
--
-- core.operators.codes_off_at: the operator turned codes off for their own account (password and a current code
-- needed to do it). Null means codes are on. The authenticator stays enrolled, so turning them back on is instant.
--
-- core.sessions.idle_secs: a session's own idle limit. Null keeps the standard 2 hours; a remembered device's session
-- lasts 30 days and is signed out after 7 days unused.

create table if not exists core.trusted_devices (
  token_hash   text primary key,
  operator_id  uuid not null references core.operators(id) on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  last_used_at timestamptz not null default now(),
  ip           text,
  user_agent   text
);
create index if not exists trusted_devices_operator on core.trusted_devices (operator_id);

alter table core.operators add column if not exists codes_off_at timestamptz;
alter table core.sessions add column if not exists idle_secs integer check (idle_secs is null or idle_secs > 0);
