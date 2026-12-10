-- Self-test for 0981 (project screens read more) on Meridian (11, a college). Rolled back.
--  * the HoD sees each review's schedule, a group's co-guide and the external guide's organisation, and the students not yet in a group;
--  * a student sees none of these.
begin;
do $t$ declare
  hu uuid := gen_random_uuid(); s1u uuid := gen_random_uuid(); s2u uuid := gen_random_uuid();
  v_year bigint; v_sem bigint; v_dept bigint; v_course bigint; v_class bigint; v_sec bigint; v_h bigint; v_g bigint;
  s bigint[] := '{}'; v bigint; i int; j jsonb; v_off bigint; ga bigint; r1 bigint;
begin
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select id into v_sem from public.semester where academic_year_id = v_year and is_current;
  insert into public.department (school_id, code, name) values (11, 'QPRK', 'QA Projects Dept B') returning id into v_dept;
  insert into acad.course (school_id, department_id, code, name, kind, credits) values (11, v_dept, 'QPRK401', 'QA Mini Project', 'project', 4) returning id into v_course;
  insert into public.class (school_id, name, level, stage) values (11, 'QA Project Year 3', 95, 'senior') returning id into v_class;
  insert into public.section (school_id, class_id, name) values (11, v_class, 'K') returning id into v_sec;
  for i in 1..2 loop
    insert into public.student (school_id, admission_no, full_name, status) values (11, 'QPK-' || i, 'QA Mini ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (11, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  insert into auth.users (id, email, aud, role) values (hu, 'qa-prk-h@example.com', 'authenticated', 'authenticated'),
    (s1u, 'qa-prk-s1@example.com', 'authenticated', 'authenticated'), (s2u, 'qa-prk-s2@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prk HoD', 'qa-prk-h@example.com', 'subject_teacher') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prk Guide', 'qa-prk-g@example.com', 'subject_teacher') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (hu, 'staff', 'QA Prk HoD', 11, v_h);
  insert into public.profile (id, role, full_name, school_id, student_id) values (s1u, 'student', 'QA Mini A', 11, s[1]), (s2u, 'student', 'QA Mini B', 11, s[2]);
  insert into public.staff_position (school_id, staff_id, title_id, department_id, starts_on)
  select 11, v_h, t.id, v_dept, current_date - 30 from public.position_title t where t.school_id = 11 and t.access_type = 'dept_head' order by t.id limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_off := public.project_save_offering(null, jsonb_build_object('course_id', v_course, 'semester_id', v_sem, 'title', 'QA Mini Project', 'section_ids', jsonb_build_array(v_sec), 'min_size', 1, 'max_size', 2));
  perform public.project_set_guides(v_off, jsonb_build_array(jsonb_build_object('staff_id', v_g)));
  ga := public.project_create_group(v_off, 'Solo', array[s[1]]);
  perform public.project_set_guide(ga, v_g, v_h, 'Ms Iyer', 'Acme Labs');
  r1 := public.project_save_review(null, v_off, jsonb_build_object('name', 'Review 1', 'criteria', jsonb_build_array(jsonb_build_object('label', 'Work', 'max', 20))));
  perform public.project_schedule(r1, jsonb_build_array(jsonb_build_object('group_id', ga, 'at', '2026-12-20T10:00:00+05:30', 'venue', 'Room 4', 'panel', jsonb_build_array(v_g, v_h))));
  j := public.project_offering_get(v_off);
  if jsonb_array_length(j -> 'reviews' -> 0 -> 'slots') <> 1 or j -> 'reviews' -> 0 -> 'slots' -> 0 ->> 'venue' <> 'Room 4'
     or jsonb_array_length(j -> 'reviews' -> 0 -> 'slots' -> 0 -> 'panel') <> 2 then raise exception 'FAIL 0981 A1: slots %', j -> 'reviews'; end if;
  if (j -> 'groups' -> 0 ->> 'co_guide_id')::bigint <> v_h or j -> 'groups' -> 0 ->> 'external_org' <> 'Acme Labs' then raise exception 'FAIL 0981 A2: %', j -> 'groups'; end if;
  j := public.project_group_get(ga);
  if jsonb_array_length(j -> 'free') <> 1 or (j -> 'free' -> 0 ->> 'id')::bigint <> s[2] then raise exception 'FAIL 0981 A3: free %', j -> 'free'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', s1u, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.project_group_get(ga);
  if j is null or j -> 'free' <> 'null'::jsonb then raise exception 'FAIL 0981 B1: a student sees the free list'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.project_offering_get(v_off);
  if j is null or j -> 'reviews' -> 0 -> 'slots' <> 'null'::jsonb or j -> 'groups' -> 0 -> 'co_guide_id' <> 'null'::jsonb then raise exception 'FAIL 0981 B2: a student sees manager detail'; end if;
  reset role;
  raise notice 'test-0981 OK';
end $t$;
rollback;
