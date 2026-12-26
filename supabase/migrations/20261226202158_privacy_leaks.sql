-- 1. Check-ins: the note is between the member and the pastors. Pages that show staff a score read
--    it on the server, without the note.
drop policy checkins_read on checkins;
create policy checkins_read on checkins for select to authenticated
  using (person_id = private.current_person_id() or private.is_pastor());

-- 2. Every task on a private case is private, whoever adds it, so alerts never carry the member's
--    name or the task.
create function private.handle_task_privacy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not new.sensitive and exists (select 1 from care_cases where id = new.case_id and sensitive) then
    new.sensitive := true;
  end if;
  return new;
end $$;
create trigger on_task_privacy before insert or update of case_id, sensitive on tasks
  for each row execute function private.handle_task_privacy();

-- 3. All staff can read a person's last touch, so it never says what a private matter was about.
create function private.touch_summary(t touches) returns text
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from care_cases where id = t.case_id and sensitive)
                or exists (select 1 from tasks where id = t.task_id and sensitive)
              then 'Contacted by the care team' else t.summary end
$$;

create or replace function public.handle_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.case_id is not null then
    update care_cases set first_touch_at = coalesce(first_touch_at, new.occurred_at) where id = new.case_id;
  end if;
  insert into person_care (person_id, last_touch_at, last_touch_summary)
  values (new.person_id, new.occurred_at, private.touch_summary(new))
  on conflict (person_id) do update
    set last_touch_at = greatest(person_care.last_touch_at, excluded.last_touch_at),
        last_touch_summary = case when excluded.last_touch_at >= coalesce(person_care.last_touch_at, '-infinity')
                                  then excluded.last_touch_summary else person_care.last_touch_summary end,
        updated_at = now();
  return new;
end $$;

-- Works out a person's last touch again, after a touch is removed or a case is made private.
create function public.refresh_last_touch(p_person uuid) returns void
language sql security definer set search_path = public as $$
  update person_care pc
  set last_touch_at = l.occurred_at, last_touch_summary = l.summary, updated_at = now()
  from (select 1) one left join lateral (
    select t.occurred_at, private.touch_summary(t) as summary from touches t
    where t.person_id = p_person order by t.occurred_at desc limit 1
  ) l on true
  where pc.person_id = p_person
$$;

create function private.handle_case_privacy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sensitive then
    update tasks set sensitive = true where case_id = new.id and not sensitive;
  end if;
  if exists (select 1 from touches where case_id = new.id) then
    perform public.refresh_last_touch(new.person_id);
  end if;
  return null;
end $$;
create trigger on_case_privacy after update of sensitive on care_cases
  for each row when (old.sensitive is distinct from new.sensitive) execute function private.handle_case_privacy();

revoke execute on function private.handle_task_privacy(), private.touch_summary(touches), private.handle_case_privacy(), public.refresh_last_touch(uuid)
  from public, anon, authenticated;
grant execute on function public.refresh_last_touch(uuid) to service_role;

-- What is already saved.
update tasks t set sensitive = true from care_cases c where c.id = t.case_id and c.sensitive and not t.sensitive;
select public.refresh_last_touch(p.person_id) from (
  select distinct t.person_id from touches t
  left join care_cases c on c.id = t.case_id left join tasks k on k.id = t.task_id
  where c.sensitive or k.sensitive
) p;
update signals s set pastors_only = true from care_cases c
  where not s.pastors_only and c.sensitive and c.sensitive_visibility = 'pastors' and c.dedupe_key = s.dedupe_key and s.dedupe_key like 'checkin:%';
