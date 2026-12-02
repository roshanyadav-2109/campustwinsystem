-- Self-test for 0622 (withdraw graduation, leavers report, long absentees). Rolled-back dry run on Demo School snm (id 1).
do $$
declare v_office uuid; v_head uuid; v_year bigint; v_next bigint; s1 bigint; s2 bigint; v_sec bigint; v_ok boolean; j jsonb; n int;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select p.id into v_office from public.profile p join public.staff st on st.id = p.staff_id where st.school_id = 1 and st.role = 'office' and st.left_on is null limit 1;
  select p.id into v_head from public.profile p join public.staff st on st.id = p.staff_id where st.school_id = 1 and st.role = 'principal' and st.left_on is null limit 1;
  select id into v_year from public.academic_year where school_id = 1 and is_current;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (1, 'QA-0622', v_today - 10, v_today + 300, false) returning id into v_next;
  select e.student_id, e.section_id into s1, v_sec from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id join public.student s on s.id = e.student_id
   where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active' and c.school_id = 1 and c.level = (select max(level) from public.class where school_id = 1) order by e.student_id limit 1;
  select e.student_id into s2 from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id join public.student s on s.id = e.student_id
   where e.academic_year_id = v_year and e.status = 'active' and s.status = 'active' and c.school_id = 1 and c.level = (select max(level) from public.class where school_id = 1) and e.student_id <> s1 order by e.student_id limit 1;
  insert into acad.promotion_recommendation (school_id, student_id, from_year_id, to_year_id, section_id, outcome, status) values (1, s1, v_year, v_next, v_sec, 'graduated', 'approved'), (1, s2, v_year, v_next, v_sec, 'graduated', 'approved');
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  perform public.commit_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id', s1, 'outcome', 'graduated'), jsonb_build_object('student_id', s2, 'outcome', 'graduated')));
  if (select count(*) from public.student where id in (s1, s2) and status = 'alumni') <> 2 then raise exception 'FAIL setup pass out'; end if;
  -- office cannot withdraw
  v_ok := false; begin perform public.withdraw_graduation(s1, 'undo', 'wrong student'); exception when others then v_ok := sqlerrm like 'Only the head%'; end;
  if not v_ok then raise exception 'FAIL office withdrew a graduation'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.withdraw_graduation(s2, 'revoke', 'fake marksheet'); exception when others then v_ok := sqlerrm like '%order number%'; end;
  if not v_ok then raise exception 'FAIL revoke without an order'; end if;
  -- undo: back on the rolls (school), promotion row gone, logged as from alumni
  j := public.withdraw_graduation(s1, 'undo', 'wrong student on the list');
  if j ->> 'status' <> 'active' or (select left_reason from public.student where id = s1) is not null then raise exception 'FAIL undo %', j; end if;
  if exists (select 1 from acad.promotion where student_id = s1 and to_year_id = v_next and outcome = 'graduated') then raise exception 'FAIL promotion row kept'; end if;
  if not exists (select 1 from public.student_exit where student_id = s1 and from_status = 'alumni' and to_status = 'active' and note like 'Graduation undone:%') then raise exception 'FAIL undo not logged'; end if;
  -- revoke: discontinued with the order
  j := public.withdraw_graduation(s2, 'revoke', 'fake marksheet', 'ORD-12');
  if (select status || '/' || exit_remark from public.student where id = s2) not like 'discontinued/Degree revoked (ORD-12)%' then raise exception 'FAIL revoke'; end if;
  -- leavers report and long absentees run for the office
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  select count(*) into n from public.leavers_report(v_today - 400, v_today + 400);
  if n < 1 then raise exception 'FAIL leavers report empty'; end if;
  perform count(*) from public.long_absentees(5);
  perform set_config('request.jwt.claims', '', true);
  -- nobody signed in sees nothing
  select count(*) into n from public.leavers_report(v_today - 400, v_today + 400);
  if n <> 0 then raise exception 'FAIL leavers report open to anyone'; end if;
  raise notice 'test-0622 OK';
end $$;
