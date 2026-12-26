-- Lets a scheduled job find what the care engine or a OneChurch delivery missed, and try it again.

-- When the care engine finished with a row. Null means it still has to run.
alter table checkins add column handled_at timestamptz;
alter table care_requests add column handled_at timestamptz;
alter table life_moments add column handled_at timestamptz;

-- Everything already here counts as handled, so turning this on doesn't reopen old matters.
update checkins set handled_at = now();
update care_requests set handled_at = now();
update life_moments set handled_at = now();

create index checkins_unhandled_idx on checkins (created_at) where handled_at is null;
create index care_requests_unhandled_idx on care_requests (created_at) where handled_at is null;
create index life_moments_unhandled_idx on life_moments (created_at) where handled_at is null;

-- How many times a failed OneChurch delivery has been retried.
alter table oc_webhook_events add column attempts int not null default 0;
