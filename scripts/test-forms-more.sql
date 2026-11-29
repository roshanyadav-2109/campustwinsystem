-- Self-test for 0225 on Greenfield (8): a parent with two children in the group answers once for each child (refused
-- without naming the child; the office sees both with the child's name); a form belongs to the current year and is
-- listed under it, not under another year; a form to a position reaches its holder and not other staff; a class
-- teacher cannot send to positions. Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); hu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); cu uuid := gen_random_uuid();
  v_of bigint; v_h bigint; v_x bigint; v_ct bigint; v_year bigint; v_old bigint; v_g bigint; k1 bigint; k2 bigint; s1 bigint; s2 bigint; v_f bigint; v_f2 bigint; v_t bigint; q1 bigint; j jsonb; n int; ok boolean;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select id into v_old from public.academic_year where school_id = 8 and not is_current limit 1;
  -- two students of different sections; one parent for both
  select e.student_id, e.section_id into k1, s1 from public.student_enrollment e join public.guardian_student gs on gs.student_id = e.student_id
   where e.school_id = 8 and e.academic_year_id = v_year and e.status = 'active' limit 1;
  select guardian_id into v_g from public.guardian_student where student_id = k1 limit 1;
  select e.student_id, e.section_id into k2, s2 from public.student_enrollment e
   where e.school_id = 8 and e.academic_year_id = v_year and e.status = 'active' and e.section_id <> s1 and e.student_id not in (select student_id from public.guardian_student where guardian_id = v_g) limit 1;
  insert into public.guardian_student (school_id, guardian_id, student_id) values (8, v_g, k2);

  insert into auth.users (id, email, aud, role) select x, 'qa-fm2-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[ou, gu, hu, xu, cu]) x;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office', 'qa-fm2-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Warden', 'qa-fm2-h@example.com', 'subject_teacher') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Other', 'qa-fm2-x@example.com', 'subject_teacher') returning id into v_x;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Class Teacher', 'qa-fm2-c@example.com', 'class_teacher') returning id into v_ct;
  update public.teacher_allotment set staff_id = v_ct where section_id = s1 and academic_year_id = v_year and is_class_teacher;
  if not found then insert into public.teacher_allotment (school_id, staff_id, section_id, academic_year_id, is_class_teacher) values (8, v_ct, s1, v_year, true); end if;
  insert into public.position_title (school_id, name, access_type, scope_level) values (8, 'QA Hostel Warden', 'service', 'campus') returning id into v_t;
  insert into public.staff_position (school_id, staff_id, title_id) values (8, v_h, v_t);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 8, v_of), (hu, 'staff', 'QA Warden', 8, v_h), (xu, 'staff', 'QA Other', 8, v_x), (cu, 'staff', 'QA Class Teacher', 8, v_ct);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gu, 'guardian', 'QA Parent', 8, v_g);

  -- the office: a form to the parents of both sections, and one to the hostel warden position
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  v_f := public.save_form(null, jsonb_build_object('title', 'QA Transport', 'to_guardians', true, 'section_ids', jsonb_build_array(s1, s2),
    'questions', jsonb_build_array(jsonb_build_object('kind', 'single', 'prompt', 'QA Bus?', 'options', jsonb_build_array('Yes', 'No'), 'required', true))));
  perform public.publish_form(v_f, true);
  v_f2 := public.save_form(null, jsonb_build_object('title', 'QA Hostel stock', 'to_staff', true, 'staff_titles', jsonb_build_array(v_t),
    'questions', jsonb_build_array(jsonb_build_object('kind', 'text', 'prompt', 'QA What is short?'))));
  perform public.publish_form(v_f2, true);
  if not exists (select 1 from public.forms_i_run() where id = v_f) then raise exception 'FAIL not listed under the current year'; end if;
  if v_old is not null and exists (select 1 from public.forms_i_run(v_old) where id = v_f) then raise exception 'FAIL listed under another year'; end if;
  reset role;
  select id into q1 from public.form_question where form_id = v_f;
  if (select academic_year_id from public.form where id = v_f) is distinct from v_year then raise exception 'FAIL not in the current year'; end if;


  -- the parent: two children to answer for
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  select children into j from public.my_forms() where id = v_f;
  if jsonb_array_length(coalesce(j, '[]'::jsonb)) <> 2 then raise exception 'FAIL children: %', j; end if;
  ok := false; begin perform public.submit_form(v_f, jsonb_build_object(q1::text, 0)); exception when others then ok := sqlerrm like 'Choose which child%'; end;
  if not ok then raise exception 'FAIL answered without naming the child'; end if;
  perform public.submit_form(v_f, jsonb_build_object(q1::text, 0), k1);
  if (select answered from public.my_forms() where id = v_f) then raise exception 'FAIL answered before both children'; end if;
  j := public.open_form(v_f);
  if (j ->> 'child')::bigint <> k2 or j ->> 'mine' is not null then raise exception 'FAIL open did not move to the second child: %', j ->> 'child'; end if;
  perform public.submit_form(v_f, jsonb_build_object(q1::text, 1), k2);
  if not (select answered from public.my_forms() where id = v_f) then raise exception 'FAIL not answered after both'; end if;
  if (public.open_form(v_f, k1) -> 'mine' ->> q1::text)::int <> 0 then raise exception 'FAIL the first child''s answer'; end if;
  reset role;
  if (select count(*) from public.form_response where form_id = v_f) <> 2 then raise exception 'FAIL two responses expected'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(distinct child) into n from public.form_rows(v_f) where child is not null;
  if n <> 2 then raise exception 'FAIL results do not show both children'; end if;
  reset role;

  -- the position: the warden sees it, another teacher does not
  select id into q1 from public.form_question where form_id = v_f2;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.my_forms() where id = v_f2) then raise exception 'FAIL the warden does not see the form'; end if;
  perform public.submit_form(v_f2, jsonb_build_object(q1::text, 'QA soap'));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.my_forms() where id = v_f2) then raise exception 'FAIL another teacher sees the position form'; end if;
  reset role;
  -- a class teacher cannot send to positions
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.save_form(null, jsonb_build_object('title', 'QA x', 'to_students', true, 'section_ids', jsonb_build_array(s1), 'staff_titles', jsonb_build_array(v_t),
    'questions', jsonb_build_array(jsonb_build_object('kind', 'text', 'prompt', 'x')))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a class teacher sent to a position'; end if;
  reset role;
  raise notice 'forms more ok';
end $$;
rollback;
