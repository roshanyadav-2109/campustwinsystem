-- Self-test for 0672 (half-day leave needs substitutes, marked "(half day)"). Rolled back; raises on failure.
do $$
declare v_off uuid; v_acc uuid; v_hr uuid; v_emp bigint; v_staff bigint; v_other bigint; v_erp uuid; v_lt bigint; v_y bigint; v_req bigint; v_day date; v_slot bigint; v_sec bigint; v_name text; p1 smallint; p2 smallint; v_sec2 bigint;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  if core.account_of_org(v_hr) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_staff', true) on conflict (account_id, link_key) do update set enabled = true;
  -- the next weekday
  v_day := current_date + 1; while extract(isodow from v_day) > 5 loop v_day := v_day + 1; end loop;
  insert into hr.employee (org_id, code, full_name) values (v_hr, 'QA-L672', 'QA Half Person') returning id into v_emp;
  insert into public.staff (school_id, full_name, employee_code, role) values (14, 'QA Half', 'QA-0672x', 'subject_teacher') returning id into v_staff;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Half Unlinked', 'subject_teacher') returning id into v_other;
  perform core.link_staff_pair(v_acc, v_staff, v_hr, v_emp, 'office', 'qa');
  select id into v_y from public.academic_year where school_id = 14 and is_current;
  select id into v_sec from public.section where school_id = 14 order by id limit 1;
  select id into v_sec2 from public.section where school_id = 14 and id > v_sec order by id limit 1;
  select min(period_no) into p1 from acad.timetable_period where school_id = 14; p2 := p1;
  delete from acad.substitution where slot_id in (select id from acad.timetable_slot where section_id in (v_sec, v_sec2) and day_of_week = extract(isodow from v_day) and period_no in (p1, p2));
  delete from acad.timetable_slot where section_id in (v_sec, v_sec2) and academic_year_id = v_y and day_of_week = extract(isodow from v_day) and period_no in (p1, p2);
  insert into acad.timetable_slot (school_id, academic_year_id, section_id, day_of_week, period_no, staff_id)
  values (14, v_y, v_sec, extract(isodow from v_day)::smallint, p1, v_staff) returning id into v_slot;
  insert into acad.timetable_slot (school_id, academic_year_id, section_id, day_of_week, period_no, staff_id)
  values (14, v_y, v_sec2, extract(isodow from v_day)::smallint, p2, v_other);

  -- HR half-day leave (approved): away, half day
  select id into v_lt from hr.leave_type where org_id = v_hr order by id limit 1;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason, status, half_day)
  values (v_hr, v_emp, v_lt, v_day, v_day, 'QA', 'approved', true) returning id into v_req;
  update hr.leave_request set status = 'approved' where id = v_req;
  delete from hr.leave_day where request_id = v_req;
  insert into hr.leave_day (request_id, org_id, employee_id, day, fraction) values (v_req, v_hr, v_emp, v_day, 0.5);
  select id into v_erp from auth.users where lower(email) = 'erp@westbridge.kv.demo';
  select id into v_off from auth.users where lower(email) = 'office@westbridge.kv.demo';
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if not public.staff_away(v_staff, v_day) then raise exception 'FAIL: half-day HR leave not seen: frac % hr % days % school %', public.staff_away_fraction(v_staff, v_day), hr.link_away_fraction(v_hr, v_emp, v_day), (select jsonb_agg(to_jsonb(d)) from hr.leave_day d where d.request_id = v_req), public.current_school_id(); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  select absent_name into v_name from public.substitution_needs(v_day) where slot_id = v_slot;
  if v_name is null then v_name := 'office sees ' || (select count(*) from public.substitution_needs(v_day)) || ' rows; current school ' || public.current_school_id(); end if;
  if v_name is distinct from 'QA Half Person (half day)' then raise exception 'FAIL: substitution need %', v_name; end if;
  -- pending leave: not away
  perform set_config('request.jwt.claims', '', true);
  update hr.leave_request set status = 'pending' where id = v_req;
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if public.staff_away(v_staff, v_day) then raise exception 'FAIL: pending leave counted'; end if;
  -- unlinked staff: CampusTwin half-day leave (0.5 day) counts too
  perform set_config('request.jwt.claims', '', true);
  insert into public.staff_leave (school_id, staff_id, academic_year_id, leave_type_id, from_date, to_date, days, reason, status)
  values (14, v_other, v_y, (select id from public.staff_leave_type where school_id = 14 order by id limit 1), v_day, v_day, 0.5, 'QA', 'approved');
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  if (select absent_name from public.substitution_needs(v_day) where absent_staff_id = v_other limit 1) is distinct from 'QA Half Unlinked (half day)' then
    raise exception 'FAIL: CampusTwin half day';
  end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0672 OK';
end $$;
