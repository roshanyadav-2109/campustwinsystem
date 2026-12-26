-- Self-test for 1137 (a lecture's register from the classroom machine). Rolled back.
begin;
do $$
declare u record; k bigint; k2 bigint; j jsonb; d date := (now() at time zone 'Asia/Kolkata')::date - 1; p record; o uuid; tried int := 0; r text;
begin
  for u in select m.user_id, st.school_id, t.section_id, t.subject_id from public.teacher_allotment t join public.person_membership m on m.staff_id = t.staff_id and m.user_id is not null join public.staff st on st.id = t.staff_id
     where t.subject_id is not null and exists (select 1 from acad.timetable_period x where x.school_id = st.school_id and not x.is_break) and (select count(*) from public.student_enrollment e where e.section_id = t.section_id and e.status = 'active' and e.academic_year_id = t.academic_year_id) > 1 limit 300 loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() is distinct from u.school_id or not coalesce(public.is_higher_ed(public.current_school_id()), false) or app.my_staff_id() is null or not coalesce(app.not_device(), false)
       or not exists (select 1 from public.teacher_allotment a where a.staff_id = app.my_staff_id() and a.section_id = u.section_id and a.academic_year_id = app.current_year_id()) then continue; end if;
    select * into p from acad.timetable_period x where x.school_id = u.school_id and not x.is_break order by x.period_no limit 1;
    select min(e.student_id), max(e.student_id) into k, k2 from public.student_enrollment e where e.section_id = u.section_id and e.status = 'active' and e.academic_year_id = app.current_year_id();
    exit when k < k2; k := null;
  end loop;
  if k is null then raise exception 'SKIP: no college teacher to test with'; end if;
  delete from ops.machine_punch where school_id = u.school_id and place_kind = 'classroom';
  if public.lecture_machine_seen(u.section_id, u.subject_id, d, p.period_no) is not null then raise exception 'FAIL: something seen with no punch'; end if;
  insert into ops.machine_punch (raw_id, school_id, device_name, place_kind, user_code, student_id, punched_at, done) values
    (-1, u.school_id, 'ZZ test room', 'classroom', 'a', k, (d + p.start_time) at time zone 'Asia/Kolkata' + interval '2 minutes', true),
    (-2, u.school_id, 'ZZ test room', 'classroom', 'b', k2, (d + p.start_time) at time zone 'Asia/Kolkata' - interval '2 hours', true),
    (-3, u.school_id, 'ZZ gate', 'entry', 'b', k2, (d + p.start_time) at time zone 'Asia/Kolkata' + interval '2 minutes', true);
  j := public.lecture_machine_seen(u.section_id, u.subject_id, d, p.period_no);
  if j -> 'seen' <> jsonb_build_array(k) then raise exception 'FAIL: expected only the one who came: %', j; end if;
  for o in (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> u.school_id limit 2) union all
           (select m.user_id from public.person_membership m join public.student_enrollment e on e.student_id = m.student_id where m.user_id is not null and e.section_id = u.section_id limit 2) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.lecture_machine_seen(u.section_id, u.subject_id, d, p.period_no) is not null then raise exception 'FAIL: an outsider saw it'; end if;
    tried := tried + 1;
  end loop;
  if tried = 0 then raise exception 'FAIL: no outsider tried'; end if;
  raise notice 'test-1137 OK: % outsiders refused', tried;
end $$;
rollback;
