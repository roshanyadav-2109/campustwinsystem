-- Self-test for 0210 on Greenfield (8): the office sends an anonymous cleanliness survey to all students and staff; a
-- student and a teacher answer (required checked, scale and grid validated); the office sees the counts but no names;
-- a class teacher sends a form to their own section's parents only (refused for another section and for staff); a
-- parent of that section answers, a student of another section cannot open it; a plain teacher cannot make forms.
-- Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); s2u uuid := gen_random_uuid(); gu uuid := gen_random_uuid();
  v_of bigint; v_ct bigint; v_t bigint; v_year bigint; v_sec bigint; v_sec2 bigint; v_stu bigint; v_stu2 bigint; v_g bigint; v_f bigint; v_f2 bigint; j jsonb; q1 bigint; q2 bigint; q3 bigint; n int;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select e.section_id, e.student_id into v_sec, v_stu from public.student_enrollment e join public.guardian_student gs on gs.student_id = e.student_id
   where e.school_id = 8 and e.academic_year_id = v_year and e.status = 'active' limit 1;
  select guardian_id into v_g from public.guardian_student where student_id = v_stu limit 1;
  select e.section_id, e.student_id into v_sec2, v_stu2 from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year and e.status = 'active' and e.section_id <> v_sec limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-fm-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[ou, cu, tu, su, s2u, gu]) x;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office', 'qa-fm-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Class Teacher', 'qa-fm-c@example.com', 'class_teacher') returning id into v_ct;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Teacher', 'qa-fm-t@example.com', 'subject_teacher') returning id into v_t;
  update public.teacher_allotment set staff_id = v_ct where section_id = v_sec and academic_year_id = v_year and is_class_teacher;
  if not found then insert into public.teacher_allotment (school_id, staff_id, section_id, academic_year_id, is_class_teacher) values (8, v_ct, v_sec, v_year, true); end if;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 8, v_of), (cu, 'staff', 'QA Class Teacher', 8, v_ct), (tu, 'staff', 'QA Teacher', 8, v_t);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 8, v_stu), (s2u, 'student', 'QA Student 2', 8, v_stu2);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gu, 'guardian', 'QA Parent', 8, v_g);

  -- the office: an anonymous cleanliness survey to every student and all staff
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  v_f := public.save_form(null, jsonb_build_object('title', 'QA Cleanliness', 'to_students', true, 'to_staff', true, 'anonymous', true, 'questions', jsonb_build_array(
    jsonb_build_object('kind', 'scale', 'prompt', 'QA How clean are the washrooms?', 'config', jsonb_build_object('min', 1, 'max', 5, 'low', 'dirty', 'high', 'spotless'), 'required', true),
    jsonb_build_object('kind', 'grid', 'prompt', 'QA Rate each place', 'options', jsonb_build_array('Poor', 'Fair', 'Good'), 'config', jsonb_build_object('rows', jsonb_build_array('Classrooms', 'Canteen'))),
    jsonb_build_object('kind', 'paragraph', 'prompt', 'QA Anything to fix?'))));
  perform public.publish_form(v_f, true);
  reset role;
  select id into q1 from public.form_question where form_id = v_f and seq = 1;
  select id into q2 from public.form_question where form_id = v_f and seq = 2;
  select id into q3 from public.form_question where form_id = v_f and seq = 3;

  -- a student answers (the required scale first refused when missing; a bad grid refused)
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.my_forms() where id = v_f and not answered) then raise exception 'FAIL the student does not see the survey'; end if;
  begin perform public.submit_form(v_f, jsonb_build_object(q3::text, 'QA mops')); raise exception 'FAIL required skipped'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.submit_form(v_f, jsonb_build_object(q1::text, 4, q2::text, jsonb_build_array(7, 0))); raise exception 'FAIL bad grid'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.submit_form(v_f, jsonb_build_object(q1::text, 2, q2::text, jsonb_build_array(0, 2), q3::text, 'QA mop the floors'));
  perform public.submit_form(v_f, jsonb_build_object(q1::text, 3, q2::text, jsonb_build_array(0, 2), q3::text, 'QA mop the floors daily'));   -- changed until it closes
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.submit_form(v_f, jsonb_build_object(q1::text, 5));
  begin perform public.save_form(null, jsonb_build_object('title', 'QA nope', 'to_students', true, 'section_ids', jsonb_build_array(v_sec), 'questions', jsonb_build_array(jsonb_build_object('kind', 'text', 'prompt', 'x'))));
    raise exception 'FAIL a plain teacher made a form'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- the office: 2 responses, counts right, no names
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.form_results(v_f);
  reset role;
  -- anonymous with 2 responses: hidden until 5
  if (j ->> 'responses')::int <> 2 or not coalesce((j ->> 'hidden')::boolean, false) or jsonb_array_length(j -> 'questions') <> 0 then raise exception 'FAIL anonymous results shown early: %', j; end if;
  -- three more answers: now counted (scale 3,5,1,1,1; the second grid row: Good, Good, Fair ...)
  for n in 1..3 loop
    insert into public.form_response (school_id, form_id, user_id, role, answers) values (8, v_f, gen_random_uuid(), 'student', jsonb_build_object(q1::text, 1, q2::text, jsonb_build_array(1, 1)));
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.form_results(v_f);
  if (select count(*) from public.form_rows(v_f)) <> 0 then raise exception 'FAIL anonymous rows'; end if;
  reset role;
  if (select q -> 'counts' from jsonb_array_elements(j -> 'questions') q where (q ->> 'id')::bigint = q1) <> '[3, 0, 1, 0, 1]'::jsonb then raise exception 'FAIL scale counts: %', j; end if;
  if (select q -> 'counts' -> 1 from jsonb_array_elements(j -> 'questions') q where (q ->> 'id')::bigint = q2) <> '[0, 3, 1]'::jsonb then raise exception 'FAIL grid counts'; end if;
  if j -> 'by_role' <> '{}'::jsonb then raise exception 'FAIL anonymous by role'; end if;
  -- published: anonymity cannot be switched off
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_form(v_f, jsonb_build_object('title', 'QA Cleanliness', 'to_students', true, 'to_staff', true, 'anonymous', false, 'questions', jsonb_build_array(jsonb_build_object('kind', 'text', 'prompt', 'x'))));
  reset role;
  if not (select anonymous from public.form where id = v_f) then raise exception 'FAIL anonymity switched off'; end if;

  -- the class teacher: a form to their own section's parents only
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.save_form(null, jsonb_build_object('title', 'QA PTM', 'to_guardians', true, 'section_ids', jsonb_build_array(v_sec2), 'questions', jsonb_build_array(jsonb_build_object('kind', 'date', 'prompt', 'QA date'))));
    raise exception 'FAIL another section'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.save_form(null, jsonb_build_object('title', 'QA PTM', 'to_staff', true, 'section_ids', jsonb_build_array(v_sec), 'questions', jsonb_build_array(jsonb_build_object('kind', 'date', 'prompt', 'QA date'))));
    raise exception 'FAIL a class teacher sent to staff'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  v_f2 := public.save_form(null, jsonb_build_object('title', 'QA PTM slot', 'to_guardians', true, 'section_ids', jsonb_build_array(v_sec), 'questions', jsonb_build_array(
    jsonb_build_object('kind', 'single', 'prompt', 'QA Which slot?', 'options', jsonb_build_array('10 am', '11 am'), 'required', true))));
  perform public.publish_form(v_f2, true);
  reset role;
  select id into q1 from public.form_question where form_id = v_f2;
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.submit_form(v_f2, jsonb_build_object(q1::text, 1));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.open_form(v_f2); raise exception 'FAIL another section opened it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select string_agg(name, ',') from public.form_rows(v_f2)) is distinct from 'QA Parent' then raise exception 'FAIL named results'; end if;
  -- an old copy of the form (a question id that no longer exists) is refused
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.submit_form(v_f2, jsonb_build_object('999999999', 1)); raise exception 'FAIL an old copy was accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  raise notice 'forms ok';
end $$;
rollback;
