-- The last day a social reading covers (D40). A kickoff read after the marketing began must stop the day before it
-- began, or the marketing's own posts are scored as "before". Null means the day it was read, as every earlier one was.
alter table core.presence_social add column if not exists through_day date;
