-- Self-test for 0251 (college/university dashboards), on Westbridge North (14). Each position's summary answers for the
-- holder and is closed to an ordinary teacher; a mentor sees their mentees and can write a note, another teacher cannot;
-- the office names a mentor. Rolled back.
begin;
do $$ declare
  uh uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); ue uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  sh bigint; sr bigint; sf bigint; se bigint; sa bigint; st bigint; sm bigint; so bigint; k bigint; j jsonb; ok boolean; v_type text; v_title bigint;
begin
  select s.id into k from public.student s where s.school_id = 14 and s.status = 'active' order by s.id limit 1;
  if k is null then raise exception 'FAIL no sample student'; end if;
  insert into auth.users (id, email, aud, role) select x, 'qa-hed-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, ur, uf, ue, ua, ut, um, uo]) x;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Head', 'principal') returning id into sh;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Registrar', 'subject_teacher') returning id into sr;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Finance', 'subject_teacher') returning id into sf;
  insert into public.staff (school_id, full_name, role) values (14, 'QA CoE', 'subject_teacher') returning id into se;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Dean Students', 'subject_teacher') returning id into sa;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Plain Teacher', 'subject_teacher') returning id into st;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Mentor', 'subject_teacher') returning id into sm;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Office', 'office') returning id into so;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (uh, 'staff', 'QA Head', 14, sh), (ur, 'staff', 'QA Registrar', 14, sr), (uf, 'staff', 'QA Finance', 14, sf), (ue, 'staff', 'QA CoE', 14, se),
    (ua, 'staff', 'QA Dean Students', 14, sa), (ut, 'staff', 'QA Plain Teacher', 14, st), (um, 'staff', 'QA Mentor', 14, sm), (uo, 'staff', 'QA Office', 14, so);
  foreach v_type in array array['registrar', 'finance_head', 'exams_head', 'student_affairs'] loop
    select id into v_title from public.position_title where school_id = 14 and access_type = v_type and scope_level = 'campus' order by id limit 1;
    if v_title is null then insert into public.position_title (school_id, name, access_type, scope_level) values (14, 'QA ' || v_type, v_type, 'campus') returning id into v_title; end if;
    insert into public.staff_position (school_id, staff_id, title_id, starts_on)
      values (14, case v_type when 'registrar' then sr when 'finance_head' then sf when 'exams_head' then se else sa end, v_title, current_date - 1);
  end loop;

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.he_head_summary();
  if j is null or jsonb_typeof(j -> 'departments') <> 'array' or j -> 'fees' is null then raise exception 'FAIL head summary %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.he_registrar_summary() is null then raise exception 'FAIL registrar summary'; end if;
  if public.he_head_summary() is not null then raise exception 'FAIL registrar read the head summary'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.he_finance_summary();
  if j is null or j -> 'ageing' is null then raise exception 'FAIL finance summary %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.he_coe_summary();
  if j is null or jsonb_typeof(j -> 'sessions') <> 'array' then raise exception 'FAIL CoE summary %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.he_affairs_summary() is null then raise exception 'FAIL Dean of Students summary'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.he_registrar_summary() is not null or public.he_finance_summary() is not null or public.he_coe_summary() is not null
     or public.he_affairs_summary() is not null or public.he_head_summary() is not null then raise exception 'FAIL a plain teacher read a position summary'; end if;
  if public.he_department_summary() is not null then raise exception 'FAIL a plain teacher got a department summary'; end if;
  if public.he_faculty_today() is null then raise exception 'FAIL faculty day missing'; end if;
  ok := false; begin perform public.add_mentee_note(k, 'not my mentee'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a non-mentor wrote a note'; end if;
  ok := false; begin perform public.set_student_mentor(k, st); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher named a mentor'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_student_mentor(k, sm);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.he_mentees();
  if not exists (select 1 from jsonb_array_elements(j) x where (x ->> 'id')::bigint = k) then raise exception 'FAIL mentee missing %', j; end if;
  perform public.add_mentee_note(k, 'QA talked about attendance');
  j := public.he_mentees();
  if (select x -> 'last_note' ->> 'note' from jsonb_array_elements(j) x where (x ->> 'id')::bigint = k) <> 'QA talked about attendance' then raise exception 'FAIL note not shown'; end if;
  reset role;
  raise notice 'higher-ed dashboards: ALL PASSED';
end $$;
rollback;
