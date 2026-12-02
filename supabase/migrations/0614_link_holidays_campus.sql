-- 0614 Conditions check (links, 09-links.md §8): HR holidays are staff holidays unless the institution says they are for
-- students too, and each campus can take its own HR calendar.
-- Before: the chosen (or default) HR calendar was copied to EVERY campus as a CampusTwin 'holiday' event, which closes classes
-- and attendance for students, although HR holidays are staff holidays (teachers may work in the vacation, regional holidays
-- differ between campuses in different states).
-- Now (public.link_hr_holiday, rebased on LIVE 0575):
--   * settings.for_students (default false): false = copied as an 'other' event titled "Staff holiday: <name>" (classes run);
--     true = a 'holiday' event as before. Existing copies are converted at the next sync (nightly or "Sync now").
--   * settings.campus_calendars {"<campus id>": <HR calendar id>}: that campus takes that calendar; campuses not listed take
--     the account-wide choice (settings.calendar_id, else the default calendar), as before.

begin;

update core.link_def set default_settings = default_settings || '{"for_students": false}'::jsonb
 where key = 'campustwin_hr_holidays' and not (default_settings ? 'for_students');

create or replace function core.link_holiday_wanted_school(p_account uuid, p_snap jsonb, p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  with st as (select core.link_settings(p_account, 'campustwin_hr_holidays') s)
  select p_snap is not null
     and (p_snap ->> 'org')::uuid in (select core.account_orgs(p_account, 'hr'))
     and case when coalesce(st.s -> 'campus_calendars' ->> p_school::text, '') ~ '^[0-9]+$'
              then (p_snap ->> 'calendar_id')::bigint = (st.s -> 'campus_calendars' ->> p_school::text)::bigint
              when coalesce(st.s ->> 'calendar_id', '') ~ '^[0-9]+$'
              then (p_snap ->> 'calendar_id')::bigint = (st.s ->> 'calendar_id')::bigint
              else coalesce((p_snap ->> 'is_default')::boolean, false) end
  from st
$$;
revoke all on function core.link_holiday_wanted_school(uuid, jsonb, bigint) from public, anon, authenticated, service_role;

create or replace function public.link_hr_holiday(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := (p_event.payload ->> 'holiday_id')::bigint; v_snap jsonb := hr.link_holiday_snapshot(v_id);
  v_school bigint; l core.link_holiday; v_ev bigint; v_day date; v_name text; v_title text; n int := 0;
  v_students boolean := coalesce((core.link_settings(p_event.account_id, 'campustwin_hr_holidays') ->> 'for_students')::boolean, false);
  v_type public.event_type; v_desc text; v_any boolean := false;
begin
  v_day := (v_snap ->> 'day')::date; v_name := left(coalesce(v_snap ->> 'name', 'Holiday'), 200);
  v_type := case when v_students then 'holiday' else 'other' end;
  v_title := case when v_students then v_name else left('Staff holiday: ' || v_name, 200) end;
  v_desc := case when v_students then 'From Eternity HR' else 'From Eternity HR: a staff holiday. Classes run unless the calendar says otherwise.' end;
  perform set_config('link.applying', 'on', true);
  -- copies that should no longer exist (holiday removed, calendar changed for that campus, campus left the account)
  for l in select * from core.link_holiday x where x.target = 'campustwin' and x.hr_holiday_id = v_id
             and (x.school_id not in (select core.account_schools(p_event.account_id))
                  or not core.link_holiday_wanted_school(p_event.account_id, v_snap, x.school_id)) loop
    delete from public.event where id = l.target_id and school_id = l.school_id;
    delete from core.link_holiday where id = l.id;
    n := n + 1;
  end loop;
  for v_school in select core.account_schools(p_event.account_id) loop
    if not core.link_holiday_wanted_school(p_event.account_id, v_snap, v_school) then continue; end if;
    v_any := true;
    select * into l from core.link_holiday x where x.target = 'campustwin' and x.hr_holiday_id = v_id and x.school_id = v_school;
    if found then
      update public.event set title = v_title, start_date = v_day, end_date = v_day, event_type = v_type, description = v_desc
       where id = l.target_id and school_id = v_school
         and (title, start_date, end_date, event_type, description) is distinct from (v_title, v_day, v_day, v_type, v_desc);
      if exists (select 1 from public.event where id = l.target_id) then continue; end if;
      delete from core.link_holiday where id = l.id;
    end if;
    insert into public.event (school_id, title, description, event_type, start_date, end_date, academic_year_id)
    values (v_school, v_title, v_desc, v_type, v_day, v_day,
            (select y.id from public.academic_year y where y.school_id = v_school and v_day between y.start_date and y.end_date order by y.start_date desc limit 1))
    returning id into v_ev;
    insert into core.link_holiday (account_id, hr_org, hr_holiday_id, target, school_id, target_id)
    values (p_event.account_id, (v_snap ->> 'org')::uuid, v_id, 'campustwin', v_school, v_ev);
    n := n + 1;
  end loop;
  perform set_config('link.applying', 'off', true);
  return jsonb_build_object('holiday', v_id, 'wanted', v_any, 'changed', n, 'for_students', v_students);
end $$;
revoke all on function public.link_hr_holiday(core.link_event) from public, anon, authenticated, service_role;

commit;
