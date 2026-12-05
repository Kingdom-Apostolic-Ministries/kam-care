-- The admin flag only counts for staff and pastors.
--
-- Before this, is_app_admin() checked profiles.is_admin alone. A role mapping that gave
-- admin to a care-leader group put the flag on people who can't open the admin portal,
-- but the database policies still honoured it, so they could edit role_mappings and
-- app_settings through the API (and, via the next sync, raise their own group's role).

create or replace function public.is_app_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin and role in ('staff', 'pastor') from profiles where user_id = auth.uid()), false)
$$;

-- A mapping can only grant admin together with a staff or pastor role.
update role_mappings set grants_admin = false where grants_admin and role not in ('staff', 'pastor');
alter table role_mappings add constraint role_mappings_admin_needs_staff
  check (not grants_admin or role in ('staff', 'pastor'));
