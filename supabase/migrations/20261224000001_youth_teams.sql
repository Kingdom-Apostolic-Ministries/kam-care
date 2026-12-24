-- Marks the care leaders and teams who serve youth and young adults. It opens the youth page
-- (/leader/youth), which names minors, so it is an explicit choice and off by default.
-- Only staff and pastors can change it (care_teams_write policy).
alter table care_teams add column serves_youth boolean not null default false;
