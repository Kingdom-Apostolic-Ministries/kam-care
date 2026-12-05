-- A person's other own email addresses from OneChurch (not the primary, not shared family
-- emails), lowercased. Sign-ins match on these as well as the primary email.
-- Filled whenever the full OneChurch record is read (webhooks, single-person syncs, sign-in
-- lookups); the nightly people list only carries the primary email, so it leaves this alone.
alter table people add column alt_emails text[] not null default '{}';
create index people_alt_emails_idx on people using gin (alt_emails);
