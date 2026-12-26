-- Members of these two teams see pastors-only tasks, so only pastors may change the teams or who
-- is on them. The app checks this too (src/lib/care/team-members.ts); keep the two lists the same.

drop policy care_teams_write on care_teams;
create policy care_teams_write on care_teams for all to authenticated
  using (private.is_pastor() or (private.is_care_staff() and slug not in ('pastoral-office', 'counseling-services')))
  with check (private.is_pastor() or (private.is_care_staff() and slug not in ('pastoral-office', 'counseling-services')));

drop policy care_team_members_write on care_team_members;
create policy care_team_members_write on care_team_members for all to authenticated
  using (private.is_pastor() or (private.is_care_staff() and not exists (
    select 1 from care_teams t where t.id = team_id and t.slug in ('pastoral-office', 'counseling-services'))))
  with check (private.is_pastor() or (private.is_care_staff() and not exists (
    select 1 from care_teams t where t.id = team_id and t.slug in ('pastoral-office', 'counseling-services'))));
