-- Self-test for 0614 (HR holidays: staff-only by default; a calendar per campus). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_hr uuid; v_cal bigint; v_cal2 bigint; h1 bigint; h2 bigint; v_day date := current_date + 45; v_s1 bigint; v_s2 bigint; n int;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  if core.account_of_org(v_hr) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  select min(x), max(x) into v_s1, v_s2 from core.account_schools(v_acc) x;
  if v_s1 = v_s2 then raise exception 'SETUP: need two campuses'; end if;
  delete from core.link_setting where account_id = v_acc and link_key in ('campustwin_hr_holidays', 'desk_hr_holidays');
  select id into v_cal from hr.holiday_calendar where org_id = v_hr and is_default limit 1;
  insert into hr.holiday_calendar (org_id, name, is_default) values (v_hr, 'QA 614 Regional', false) returning id into v_cal2;
  delete from hr.holiday where calendar_id = v_cal and day in (v_day, v_day + 1);
  insert into hr.holiday (org_id, calendar_id, day, name) values (v_hr, v_cal, v_day, 'QA614 Default') returning id into h1;
  insert into hr.holiday (org_id, calendar_id, day, name) values (v_hr, v_cal2, v_day + 1, 'QA614 Regional') returning id into h2;

  -- default: staff-only copy on every campus (not a class-closing holiday); campus 2 takes the regional calendar
  insert into core.link_setting (account_id, link_key, enabled, settings)
  values (v_acc, 'campustwin_hr_holidays', true, jsonb_build_object('campus_calendars', jsonb_build_object(v_s2::text, v_cal2)));
  perform core.link_holidays_send(v_acc); perform core.link_dispatch(200);
  if exists (select 1 from public.event e join core.link_holiday l on l.target = 'campustwin' and l.target_id = e.id
              where l.hr_holiday_id in (h1, h2) and e.event_type = 'holiday') then raise exception 'FAIL: staff holiday closes classes'; end if;
  if not exists (select 1 from public.event e join core.link_holiday l on l.target_id = e.id and l.target = 'campustwin'
                  where l.hr_holiday_id = h1 and l.school_id = v_s1 and e.event_type = 'other' and e.title = 'Staff holiday: QA614 Default') then raise exception 'FAIL: campus 1 copy'; end if;
  if exists (select 1 from core.link_holiday where hr_holiday_id = h1 and school_id = v_s2) then raise exception 'FAIL: campus 2 got the default calendar'; end if;
  if not exists (select 1 from core.link_holiday where hr_holiday_id = h2 and school_id = v_s2) then raise exception 'FAIL: campus 2 missed its calendar'; end if;
  if exists (select 1 from core.link_holiday where hr_holiday_id = h2 and school_id = v_s1) then raise exception 'FAIL: campus 1 got the regional calendar'; end if;

  -- for students: the same copies become class-closing holidays at the next sync (no duplicates)
  update core.link_setting set settings = settings || '{"for_students": true}'::jsonb where account_id = v_acc and link_key = 'campustwin_hr_holidays';
  perform core.link_holidays_send(v_acc); perform core.link_dispatch(200);
  select count(*) into n from core.link_holiday where hr_holiday_id = h1;
  if n <> (select count(*) from core.account_schools(v_acc)) - 1 then raise exception 'FAIL: copies of h1 %', n; end if;
  if exists (select 1 from public.event e join core.link_holiday l on l.target_id = e.id and l.target = 'campustwin'
              where l.hr_holiday_id in (h1, h2) and (e.event_type <> 'holiday' or e.title like 'Staff holiday:%')) then raise exception 'FAIL: not converted'; end if;
  -- campus 2 moves back to the default calendar: its regional copy goes
  update core.link_setting set settings = settings - 'campus_calendars' where account_id = v_acc and link_key = 'campustwin_hr_holidays';
  perform core.link_holidays_send(v_acc); perform core.link_dispatch(200);
  if exists (select 1 from core.link_holiday where hr_holiday_id = h2) then raise exception 'FAIL: regional copy kept'; end if;
  if not exists (select 1 from core.link_holiday where hr_holiday_id = h1 and school_id = v_s2) then raise exception 'FAIL: campus 2 default copy'; end if;
  raise notice 'test-0614 OK';
end $$;
