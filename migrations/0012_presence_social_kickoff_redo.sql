-- A kickoff that was withdrawn, or never had a score, no longer holds the place (D41): the next reading becomes the
-- kickoff. One kickoff that isn't withdrawn, per company, still holds. Only the index changes; no row does.
drop index if exists core.presence_social_kickoff;
create unique index if not exists presence_social_one_kickoff on core.presence_social (company_id) where kind = 'kickoff' and status <> 'withdrawn';
