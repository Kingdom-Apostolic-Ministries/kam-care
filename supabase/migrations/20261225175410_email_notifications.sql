-- Email notifications for care leaders: new assignments, overdue nudges and sign-in reminders.
--
-- Until now task alerts went out only by text. Texting isn't configured, so tasks were stamped
-- notified_at while nobody heard anything. Alerts now go by email (Resend) as well, and every
-- message is written to notification_log so staff can see what was actually delivered.

-- When the assignee was last reminded that a task is overdue. Cleared when a task escalates,
-- so each step brings one more reminder.
alter table tasks add column nudged_at timestamptz;

create table notification_log (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('task_assigned', 'task_nudge', 'login_reminder')),
  person_id uuid references people(id) on delete cascade,
  task_ids uuid[] not null default '{}',
  channel text not null check (channel in ('email', 'text')),
  status text not null check (status in ('sent', 'failed', 'not_configured')),
  sent_at timestamptz not null default now()
);

create index notification_log_person_kind on notification_log (person_id, kind, sent_at desc);

-- Written only by the server (service role). Staff and admins can read it, like sync_runs.
alter table notification_log enable row level security;
create policy notification_log_read on notification_log for select to authenticated
  using (private.is_app_admin() or private.is_care_staff());

insert into app_settings (key, value) values
  ('nudge_after_hours', '24'),          -- remind the assignee this long after the due date
  ('login_reminder_days', '7')          -- remind a leader who hasn't signed in at most this often
on conflict (key) do nothing;
