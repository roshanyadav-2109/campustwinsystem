-- Self-test for 1011: who is asked to name a computer. Rolled back.
begin;
do $$
declare s uuid := gen_random_uuid(); g uuid := gen_random_uuid(); t uuid := gen_random_uuid(); h uuid := gen_random_uuid(); o uuid := gen_random_uuid();
  v_stu bigint; v_t bigint; v_h bigint; v_o bigint; v_title bigint; v_g bigint; r jsonb;
begin
  insert into auth.users (id, email, aud, role) values (s, 'qa1011-s@example.com', 'authenticated', 'authenticated'), (g, 'qa1011-g@example.com', 'authenticated', 'authenticated'),
    (t, 'qa1011-t@example.com', 'authenticated', 'authenticated'), (h, 'qa1011-h@example.com', 'authenticated', 'authenticated'), (o, 'qa1011-o@example.com', 'authenticated', 'authenticated');
  insert into public.student (school_id, full_name, admission_no) values (11, 'QA 1011 Student', 'QA1011') returning id into v_stu;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 1011 Teacher', 'qa1011-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 1011 HoD', 'qa1011-h@example.com', 'subject_teacher') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 1011 Office', 'qa1011-o@example.com', 'office') returning id into v_o;
  insert into public.profile (id, role, full_name, school_id, student_id) values (s, 'student', 'QA 1011 Student', 11, v_stu);
  insert into public.guardian (school_id, full_name, relation) values (11, 'QA 1011 Parent', 'father') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (g, 'guardian', 'QA 1011 Parent', 11, v_g);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (t, 'staff', 'QA 1011 Teacher', 11, v_t), (h, 'staff', 'QA 1011 HoD', 11, v_h), (o, 'staff', 'QA 1011 Office', 11, v_o);
  select id into v_title from public.position_title where school_id = 11 and access_type = 'dept_head' order by id limit 1;
  if v_title is not null then insert into public.staff_position (school_id, staff_id, title_id) values (11, v_h, v_title); end if;
  if core.device_needs_name(s) then raise exception 'FAIL 1011: student asked to name'; end if;
  if core.device_needs_name(g) then raise exception 'FAIL 1011: parent asked to name'; end if;
  if core.device_needs_name(t) then raise exception 'FAIL 1011: teacher asked to name'; end if;
  if v_title is not null and core.device_needs_name(h) then raise exception 'FAIL 1011: HoD asked to name'; end if;
  if not core.device_needs_name(o) then raise exception 'FAIL 1011: office login not asked to name'; end if;
  if not core.device_needs_name(gen_random_uuid()) then raise exception 'FAIL 1011: unknown login not asked to name'; end if;
  r := core.device_register(t, repeat('a', 64), null, '1.2.3.4', 'ua', 'Chrome', 'Mac', null, null);
  if (r ->> 'needs_name')::boolean then raise exception 'FAIL 1011: register says teacher needs a name'; end if;
  r := core.device_register(o, repeat('b', 64), null, '1.2.3.4', 'ua', 'Chrome', 'Mac', null, null);
  if not (r ->> 'needs_name')::boolean then raise exception 'FAIL 1011: register says office needs no name'; end if;
  raise notice 'test-1011 OK';
end $$;
rollback;
