-- Self-test for 0224 on Greenfield (8): a parent asks "was present" for a whole-day absence of their child; another
-- parent cannot; a subject teacher cannot decide it; the class teacher accepts and the day is present. An outing
-- across two days is refused, a same-day outing is accepted; the warden sees a late return; the Hostel menu is for the
-- warden and the resident's parent, not for another teacher. Rolled back.
begin;
do $$ declare pu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); wu uuid := gen_random_uuid();
  v_kid bigint; v_g bigint; v_g2 bigint; v_sec bigint; v_year bigint; v_ct bigint; v_t bigint; v_w bigint; v_corr bigint; v_h bigint; v_room bigint; v_pass bigint;
  v_today date := (now() at time zone 'Asia/Kolkata')::date; v_day date; ok boolean;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  -- a child whose parent has no login yet
  select e.student_id, e.section_id, gs.guardian_id into v_kid, v_sec, v_g from public.student_enrollment e
    join public.guardian_student gs on gs.student_id = e.student_id
   where e.academic_year_id = v_year and e.status = 'active' and e.school_id = 8
     and not exists (select 1 from public.profile p where p.guardian_id = gs.guardian_id)
     and not exists (select 1 from public.hostel_allocation a where a.student_id = e.student_id and a.to_date is null) limit 1;
  select gs.guardian_id into v_g2 from public.guardian_student gs join public.student st on st.id = gs.student_id
   where st.school_id = 8 and gs.guardian_id <> v_g and not exists (select 1 from public.guardian_student x where x.guardian_id = gs.guardian_id and x.student_id = v_kid)
     and not exists (select 1 from public.profile p where p.guardian_id = gs.guardian_id) limit 1;
  if v_kid is null or v_g2 is null then raise exception 'FAIL no family to test with'; end if;
  -- a whole-day absence yesterday (or the latest weekday)
  v_day := v_today - 1;
  delete from public.attendance_record where student_id = v_kid and on_date = v_day and period is null;
  insert into public.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status)
  values (8, v_kid, v_sec, v_year, v_day, null, null, 'absent');

  insert into auth.users (id, email, aud, role) select x, 'qa-pr-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[pu, xu, cu, tu, wu]) x;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Class Teacher', 'qa-pr-ct@example.com', 'class_teacher') returning id into v_ct;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Subject Teacher', 'qa-pr-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Warden', 'qa-pr-w@example.com', 'subject_teacher') returning id into v_w;
  update public.teacher_allotment set staff_id = v_ct where section_id = v_sec and academic_year_id = v_year and is_class_teacher;
  if not found then insert into public.teacher_allotment (school_id, staff_id, section_id, academic_year_id, is_class_teacher) values (8, v_ct, v_sec, v_year, true); end if;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (cu, 'staff', 'QA Class Teacher', 8, v_ct), (tu, 'staff', 'QA Subject Teacher', 8, v_t), (wu, 'staff', 'QA Warden', 8, v_w);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (pu, 'guardian', 'QA Parent', 8, v_g), (xu, 'guardian', 'QA Other Parent', 8, v_g2);

  -- the parent asks; another parent cannot
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_corr := public.request_attendance_correction(v_kid, v_day, null, null, 'QA she was in school, the roll was taken early');
  reset role;
  if not (select by_parent from public.attendance_correction where id = v_corr) then raise exception 'FAIL not marked as asked by the parent'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.request_attendance_correction(v_kid, v_day, null, null, 'QA not mine'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another parent asked'; end if;
  reset role;
  -- a subject teacher cannot decide a whole day; the class teacher accepts
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.decide_attendance_correction(v_corr, true, null); exception when others then ok := sqlerrm like 'Only the class teacher%'; end;
  if not ok then raise exception 'FAIL a subject teacher decided the day'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.decide_attendance_correction(v_corr, true, null);
  reset role;
  if (select status from public.attendance_record where student_id = v_kid and on_date = v_day and period is null) <> 'present' then raise exception 'FAIL the day is not present'; end if;

  -- hostel: the child gets a bed in a hostel run by the warden
  insert into public.hostel (school_id, name, kind, warden_staff_id) values (8, 'QA Pass Hostel', 'mixed', v_w) returning id into v_h;
  insert into public.hostel_room (school_id, hostel_id, name, beds) values (8, v_h, 'QA-1', 1) returning id into v_room;
  insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (8, v_room, 1, v_kid, v_today - 5);
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not public.in_hostel() then raise exception 'FAIL the resident''s parent has no Hostel menu'; end if;
  ok := false; begin perform public.ask_hostel_pass(v_kid, 'outing', 'QA overnight outing', ((v_today + 1) + time '18:00') at time zone 'Asia/Kolkata', ((v_today + 2) + time '10:00') at time zone 'Asia/Kolkata');
    exception when others then ok := sqlerrm like 'An outing comes back the same day%'; end;
  if not ok then raise exception 'FAIL an outing across two days was accepted'; end if;
  v_pass := public.ask_hostel_pass(v_kid, 'outing', 'QA market', ((v_today + 1) + time '10:00') at time zone 'Asia/Kolkata', ((v_today + 1) + time '18:00') at time zone 'Asia/Kolkata');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.in_hostel() then raise exception 'FAIL a teacher who is not a warden has the Hostel menu'; end if;
  reset role;
  -- out and overdue: the warden sees it
  update public.hostel_pass set status = 'out', left_at = now() - interval '5 hours', out_at = now() - interval '5 hours', back_by = now() - interval '1 hour' where id = v_pass;
  perform set_config('request.jwt.claims', json_build_object('sub', wu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not public.in_hostel() then raise exception 'FAIL the warden has no Hostel menu'; end if;
  if not exists (select 1 from public.hostel_late_returns(v_h) where id = v_pass and what in ('not_back', 'not_back_overnight') and late_minutes >= 59) then raise exception 'FAIL late return not listed'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.hostel_late_returns(v_h)) then raise exception 'FAIL a teacher saw late returns'; end if;
  reset role;
  raise notice 'present request and hostel ok';
end $$;
rollback;
