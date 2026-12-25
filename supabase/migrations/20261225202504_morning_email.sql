-- The morning email (one per leader per day) replaces the separate overdue nudge.
-- Logged as kind 'daily_digest'; 'task_nudge' stays allowed for rows already written.
alter table notification_log drop constraint notification_log_kind_check;
alter table notification_log add constraint notification_log_kind_check
  check (kind in ('task_assigned', 'task_nudge', 'daily_digest', 'login_reminder'));

-- No longer used: the morning email lists every overdue task.
delete from app_settings where key = 'nudge_after_hours';
