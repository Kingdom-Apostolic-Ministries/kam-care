-- Already applied to the live project (dqtpusftypwdoajuntqi) on 2026-12-11 as
-- "lock_down_security_definer_functions". Recorded here so the repo matches the database.
--
-- Anonymous/public callers never need these functions: every RLS policy is TO authenticated.
revoke execute on function public.can_see_case(boolean, public.sensitive_visibility) from public, anon;
revoke execute on function public.can_see_case_id(uuid) from public, anon;
revoke execute on function public.current_app_role() from public, anon;
revoke execute on function public.current_person_id() from public, anon;
revoke execute on function public.is_app_admin() from public, anon;
revoke execute on function public.is_care_role() from public, anon;
revoke execute on function public.is_care_staff() from public, anon;
revoke execute on function public.is_pastor() from public, anon;
revoke execute on function public.leader_can_see_person(uuid) from public, anon;
revoke execute on function public.log_task_outcome(uuid, public.task_outcome, public.channel) from public, anon;
revoke execute on function public.mark_message_read(uuid) from public, anon;
revoke execute on function public.my_team_ids() from public, anon;
revoke execute on function public.leader_find_people(text) from public, anon;

-- Trigger-only functions: nobody should call them over the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_touch() from public, anon, authenticated;

-- Keep signed-in access explicit for helpers used by RLS policies and app RPCs.
grant execute on function public.can_see_case(boolean, public.sensitive_visibility) to authenticated;
grant execute on function public.can_see_case_id(uuid) to authenticated;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.current_person_id() to authenticated;
grant execute on function public.is_app_admin() to authenticated;
grant execute on function public.is_care_role() to authenticated;
grant execute on function public.is_care_staff() to authenticated;
grant execute on function public.is_pastor() to authenticated;
grant execute on function public.leader_can_see_person(uuid) to authenticated;
grant execute on function public.log_task_outcome(uuid, public.task_outcome, public.channel) to authenticated;
grant execute on function public.mark_message_read(uuid) to authenticated;
grant execute on function public.my_team_ids() to authenticated;
grant execute on function public.leader_find_people(text) to authenticated;
