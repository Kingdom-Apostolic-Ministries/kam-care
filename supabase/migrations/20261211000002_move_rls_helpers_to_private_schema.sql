-- Already applied to the live project (dqtpusftypwdoajuntqi) on 2026-12-11 as
-- "move_rls_helpers_to_private_schema". Recorded here so the repo matches the database.
--
-- Goal: move RLS-only helper functions out of the API-exposed `public` schema, so they can no
-- longer be called through /rest/v1/rpc/*. Policies reference functions by OID, so they follow
-- the moved functions automatically.
--
-- Stays in public because the app calls them with supabase.rpc(...):
--   my_team_ids (src/lib/auth.ts), mark_message_read, log_task_outcome, leader_find_people.
-- login_for_email is untouched (service role only).
--
-- Function bodies are stored as text, so every function that referenced a moved helper by name
-- is re-created below with private.* references.
--
-- Requires: `private` must NOT be listed under Settings > API > Exposed schemas.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Leaf helpers: plain move.
alter function public.is_pastor()           set schema private;
alter function public.is_care_staff()       set schema private;
alter function public.is_care_role()        set schema private;
alter function public.is_app_admin()        set schema private;
alter function public.current_app_role()    set schema private;
alter function public.current_person_id()   set schema private;

-- Helpers that call other helpers: move, then rewrite the body.
alter function public.can_see_case(boolean, public.sensitive_visibility) set schema private;
create or replace function private.can_see_case(p_sensitive boolean, p_vis public.sensitive_visibility)
 returns boolean language sql stable security definer set search_path to 'public'
as $$
  select private.is_pastor()
    or (private.is_care_staff() and (not p_sensitive or p_vis = 'pastors_and_staff'))
$$;

alter function public.can_see_case_id(uuid) set schema private;
create or replace function private.can_see_case_id(p_case uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $$
  select p_case is null and private.is_care_staff()
    or exists (select 1 from care_cases c where c.id = p_case and private.can_see_case(c.sensitive, c.sensitive_visibility))
$$;

alter function public.leader_can_see_person(uuid) set schema private;
create or replace function private.leader_can_see_person(p uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $$
  select exists (
    select 1 from tasks t
    where t.person_id = p
      and t.status in ('scheduled', 'due')
      and t.assignee_team_id in (select public.my_team_ids())
  )
$$;

-- App-facing RPCs stay in public; only their internal references change.
create or replace function public.leader_find_people(q text)
 returns table(id uuid, display_name text, campus text)
 language sql stable security definer set search_path to 'public'
as $$
  select p.id, p.display_name, c.name
  from people p
  left join campuses c on c.id = p.campus_id
  where private.is_care_role()
    and length(trim(q)) >= 2
    and not p.archived and not p.deceased
    and (p.display_name ilike '%' || trim(q) || '%' or (p.first_name || ' ' || p.last_name) ilike '%' || trim(q) || '%')
  order by p.last_name, p.first_name
  limit 8
$$;

create or replace function public.mark_message_read(p_communication uuid)
 returns void language sql security definer set search_path to 'public'
as $$
  update communication_recipients set read_at = coalesce(read_at, now())
  where communication_id = p_communication and person_id = private.current_person_id()
$$;

create or replace function public.log_task_outcome(p_task uuid, p_outcome task_outcome, p_channel channel default 'call'::channel)
 returns void language plpgsql security definer set search_path to 'public'
as $$
declare
  t tasks;
begin
  select * into t from tasks where id = p_task;
  if t.id is null then raise exception 'task not found'; end if;
  if not (t.assignee_team_id in (select public.my_team_ids()) or private.can_see_case_id(t.case_id)) then
    raise exception 'not allowed';
  end if;

  insert into touches (person_id, case_id, task_id, channel, outcome, summary, by_user, by_team_id)
  values (t.person_id, t.case_id, t.id, p_channel, p_outcome,
          t.title || ' · ' || replace(p_outcome::text, '_', ' '), auth.uid(), t.assignee_team_id);

  if p_outcome = 'reached' then
    update tasks set status = 'done', outcome = p_outcome, completed_at = now() where id = p_task;
  elsif p_outcome = 'needs_pastor' then
    update tasks set outcome = p_outcome, escalation_level = greatest(escalation_level, 2), escalated_at = now()
    where id = p_task;
  else
    update tasks set outcome = p_outcome where id = p_task;
  end if;
end $$;
