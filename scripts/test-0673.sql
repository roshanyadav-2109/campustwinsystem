-- Self-test for 0673 (HR holiday on an exam day carries an exam-clash warning on the CampusTwin calendar). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_hr uuid; v_cal bigint; h1 bigint; v_day date := current_date + 47; v_s1 bigint; v_s2 bigint; v_y bigint;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  if core.account_of_org(v_hr) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  select min(x), max(x) into v_s1, v_s2 from core.account_schools(v_acc) x;
  delete from core.link_setting where account_id = v_acc and link_key = 'campustwin_hr_holidays';
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_holidays', true);
  select id into v_cal from hr.holiday_calendar where org_id = v_hr and is_default limit 1;
  delete from hr.holiday where calendar_id = v_cal and day = v_day;
  select id into v_y from public.academic_year where school_id = v_s1 and is_current;
  insert into public.event (school_id, title, event_type, start_date, end_date, academic_year_id) values (v_s1, 'QA Mid-term exams', 'exam', v_day - 1, v_day + 2, v_y);
  insert into hr.holiday (org_id, calendar_id, day, name) values (v_hr, v_cal, v_day, 'QA673 Holiday') returning id into h1;
  perform core.link_dispatch(200);
  if not exists (select 1 from public.event e join core.link_holiday l on l.target = 'campustwin' and l.target_id = e.id
                  where l.hr_holiday_id = h1 and l.school_id = v_s1 and e.description like '%EXAM CLASH%') then raise exception 'FAIL: no clash warning on the exam campus'; end if;
  if exists (select 1 from public.event e join core.link_holiday l on l.target = 'campustwin' and l.target_id = e.id
              where l.hr_holiday_id = h1 and l.school_id = v_s2 and e.description like '%EXAM CLASH%') then raise exception 'FAIL: warning on a campus with no exam'; end if;
  raise notice 'test-0673 OK';
end $$;
