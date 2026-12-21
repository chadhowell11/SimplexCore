-- OwnHealth's tables as its migrations define the columns the view reads (users, 0001 + 0003), plus stand-ins for the
-- data the reader must never reach: the KV store (protocols, journals, lab orders and results live there) and a lab
-- results table.
create table public.users (
  email text primary key, username text not null, display_name text, role text not null default 'member', sex text,
  password_hash text not null default 'x', salt text not null default 'x',
  created_at timestamptz not null default now(), last_login_at timestamptz, metadata jsonb default '{}'::jsonb
);
create table public.store (key text primary key, value jsonb);
create table public.lab_results (id serial primary key, email text, marker text, value numeric);
insert into public.users (email, username, created_at, last_login_at, metadata) values
  ('a@x.co', 'a', now() - interval '90 days',  now() - interval '2 hours', '{}'),
  ('b@x.co', 'b', now() - interval '60 days',  now() - interval '40 days',
     jsonb_build_object('lastActiveAt', to_char((now() - interval '3 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))),
  ('c@x.co', 'c', now() - interval '10 days',  now() - interval '20 days', '{}'),
  ('d@x.co', 'd', now() - interval '5 days',   null, '{"lastActiveAt": "not a time"}'),
  ('e@x.co', 'e', now() - interval '200 days', null, null);
insert into public.store values ('user-journal-a@x.co-2026-12-20', '{"items": []}'), ('lab-orders', '{"orders": []}');
insert into public.lab_results (email, marker, value) values ('a@x.co', 'ldl', 99);
