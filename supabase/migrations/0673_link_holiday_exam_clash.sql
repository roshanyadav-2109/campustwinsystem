-- 0673 Links (campustwin_hr_holidays): an HR holiday that falls on an exam day says so on the CampusTwin calendar.
-- When the holiday is copied (or re-synced nightly) to a campus that has an exam paper (exam.exam_paper.exam_date) or an
-- 'exam' calendar event that day, the copy's description carries "EXAM CLASH: ... The head and the exam cell should decide".
-- An exam scheduled later on an existing holiday is caught by the nightly holiday sync. Rebased on LIVE (0614).

begin;

CREATE OR REPLACE FUNCTION public.link_hr_holiday(p_event core.link_event)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id bigint := (p_event.payload ->> 'holiday_id')::bigint; v_snap jsonb := hr.link_holiday_snapshot(v_id);
  v_school bigint; l core.link_holiday; v_ev bigint; v_day date; v_name text; v_title text; n int := 0;
  v_students boolean := coalesce((core.link_settings(p_event.account_id, 'campustwin_hr_holidays') ->> 'for_students')::boolean, false);
  v_type public.event_type; v_desc text; v_d text; v_any boolean := false;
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
    -- 0673: say so when an exam is scheduled that day at this campus
    v_d := v_desc || case when exists (select 1 from exam.exam_paper ep where ep.school_id = v_school and ep.exam_date = v_day)
                               or exists (select 1 from public.event e where e.school_id = v_school and e.event_type = 'exam' and v_day between e.start_date and coalesce(e.end_date, e.start_date))
                          then ' EXAM CLASH: an exam is scheduled at this campus on this day. The head and the exam cell should decide (move the exam or keep the campus open).'
                          else '' end;
    select * into l from core.link_holiday x where x.target = 'campustwin' and x.hr_holiday_id = v_id and x.school_id = v_school;
    if found then
      update public.event set title = v_title, start_date = v_day, end_date = v_day, event_type = v_type, description = v_d
       where id = l.target_id and school_id = v_school
         and (title, start_date, end_date, event_type, description) is distinct from (v_title, v_day, v_day, v_type, v_d);
      if exists (select 1 from public.event where id = l.target_id) then continue; end if;
      delete from core.link_holiday where id = l.id;
    end if;
    insert into public.event (school_id, title, description, event_type, start_date, end_date, academic_year_id)
    values (v_school, v_title, v_d, v_type, v_day, v_day,
            (select y.id from public.academic_year y where y.school_id = v_school and v_day between y.start_date and y.end_date order by y.start_date desc limit 1))
    returning id into v_ev;
    insert into core.link_holiday (account_id, hr_org, hr_holiday_id, target, school_id, target_id)
    values (p_event.account_id, (v_snap ->> 'org')::uuid, v_id, 'campustwin', v_school, v_ev);
    n := n + 1;
  end loop;
  perform set_config('link.applying', 'off', true);
  return jsonb_build_object('holiday', v_id, 'wanted', v_any, 'changed', n, 'for_students', v_students);
end $function$;

revoke all on function public.link_hr_holiday(core.link_event) from public, anon, authenticated, service_role;

commit;
