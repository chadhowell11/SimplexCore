-- The social deep-dive and monthly rescans (D14, D15).
--
-- core.presence_social: one reading of a company's last 90 days of Facebook posts, from a Meta Business Suite export
-- (the file is never kept, only a slim list of posts without their words), scored under the company's industry profile
-- (lib/logic/presence/social.js). Like a scan it is a draft until an operator approves it, and only an approved one is
-- served to a platform (routes/feed.js). The company's first is its kickoff; later ones are rechecks, compared with it.
--
-- core.companies.auto_approve_monthly: an operator's standing choice, per company, to approve its monthly rescan without
-- reading it first. Off by default; a rescan with no score is never approved this way.

create table if not exists core.presence_social (
  id                bigserial primary key,
  company_id        bigint not null references core.companies(id) on delete restrict,
  kind              text not null check (kind in ('kickoff', 'recheck')),
  status            text not null default 'draft' check (status in ('draft', 'approved', 'withdrawn')),
  rubric_version    int not null,
  profile_key       text not null,
  profile_version   int not null,
  window_days       int not null,
  followers         int check (followers >= 0),
  score             int check (score between 0 and 100),
  checked_points    int not null,
  parts             jsonb not null,
  checks            jsonb not null,
  mix               jsonb not null,
  best              jsonb not null,
  posts             jsonb not null,
  columns           jsonb not null,
  ai                jsonb not null,
  created_by        uuid references core.operators(id),
  created_at        timestamptz not null default now(),
  approved_by       uuid references core.operators(id),
  approved_at       timestamptz,
  withdrawn_by      uuid references core.operators(id),
  withdrawn_at      timestamptz,
  withdraw_reason   text,
  check ((status = 'approved') = (approved_at is not null) or status = 'withdrawn')
);
create index if not exists presence_social_company on core.presence_social (company_id, created_at desc);
create unique index if not exists presence_social_kickoff on core.presence_social (company_id) where kind = 'kickoff';

alter table core.companies add column if not exists auto_approve_monthly boolean not null default false;
