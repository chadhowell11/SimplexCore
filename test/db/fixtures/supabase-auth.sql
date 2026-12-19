-- The part of Supabase's auth.users the activity view reads (column names as in Supabase).
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz,
  deleted_at timestamptz
);
insert into auth.users (email, created_at, last_sign_in_at, deleted_at) values
  ('a@x.co', now() - interval '90 days', now() - interval '2 hours', null),
  ('b@x.co', now() - interval '60 days', now() - interval '3 days', null),
  ('c@x.co', now() - interval '10 days', now() - interval '20 days', null),
  ('d@x.co', now() - interval '5 days',  null, null),
  ('gone@x.co', now() - interval '5 days', now(), now());
