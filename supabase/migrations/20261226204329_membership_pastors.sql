-- Two levels of escalation: 1 is the care team, 2 is the campus's membership pastor. Each campus is
-- switched on by itself. While one is off, its late tasks stay at level 1.
create table membership_pastors (
  campus_id text primary key references campuses(id) on delete cascade,
  person_id uuid references people(id) on delete set null,   -- null: the pastoral office covers
  active boolean not null default false,
  updated_at timestamptz not null default now()
);
-- Written only by the server, after it checks the viewer is a pastor.
alter table membership_pastors enable row level security;
create policy membership_pastors_read on membership_pastors for select to authenticated using (private.is_care_staff());

alter table notification_log drop constraint notification_log_kind_check;
alter table notification_log add constraint notification_log_kind_check
  check (kind in ('task_assigned', 'task_nudge', 'daily_digest', 'login_reminder', 'membership_pastor'));

-- Steps 2 to 4 used to count up with nobody told, so open tasks start again at level 1. The next
-- hourly run moves late ones to level 2 where the campus is on. A pastor's own follow-up stays at 2.
-- (4 is still used inside the app to mark the call that opens a safety case; those never moved.)
update tasks set escalation_level = case when title = 'Pastor follow-up' then 2 else 1 end, escalated_at = null
where status in ('scheduled', 'due') and escalated_at is not null and outcome is distinct from 'needs_pastor';

update care_teams set subtitle = 'Safety alerts and pastoral care' where slug = 'pastoral-office' and subtitle = 'Campus pastors';
