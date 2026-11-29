-- Self-test for 0252 on Greenfield (8): home panels answer for the right people only; marks need the
-- principal to release; the class teacher recommends promotion and only an approved recommendation
-- lets the office promote; the student-menu choice is for admins. Rolled back.
begin;
do $$ declare ctu uuid := gen_random_uuid(); pu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); ou uuid := gen_random_uuid();
  v_ct bigint; v_p bigint; v_o bigint; v_g bigint; v_year bigint; v_next bigint; v_sec bigint; v_sec2 bigint; v_subj bigint; k bigint; k2 bigint;
  v_a bigint; r jsonb; ok boolean; msg text; v_rec bigint;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select e.section_id into v_sec from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year
   group by e.section_id having count(*) >= 2 limit 1;
  select e.section_id into v_sec2 from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year and e.section_id <> v_sec limit 1;
  select min(student_id), max(student_id) into k, k2 from public.student_enrollment where section_id = v_sec and academic_year_id = v_year;
  select id into v_subj from public.subject where school_id = 8 limit 1;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (8, 'QA-next', '2099-04-01', '2100-03-31', false) returning id into v_next;

  insert into auth.users (id, email, aud, role) values (ctu, 'qa-sh-ct@example.com', 'authenticated', 'authenticated'),
    (pu, 'qa-sh-p@example.com', 'authenticated', 'authenticated'), (su, 'qa-sh-s@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-sh-g@example.com', 'authenticated', 'authenticated'), (ou, 'qa-sh-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA CT', 'qa-sh-ct@example.com', 'class_teacher') returning id into v_ct;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Principal', 'qa-sh-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office', 'qa-sh-o@example.com', 'office') returning id into v_o;
  update public.teacher_allotment set is_class_teacher = false where section_id = v_sec and academic_year_id = v_year and is_class_teacher;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (8, v_ct, v_sec, v_subj, v_year, true);
  insert into public.guardian (school_id, full_name, email) values (8, 'QA Parent', 'qa-sh-g@example.com') returning id into v_g;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (v_g, k, 8);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ctu, 'staff', 'QA CT', 8, v_ct), (pu, 'staff', 'QA Principal', 8, v_p), (ou, 'staff', 'QA Office', 8, v_o);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA S', 8, k);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gu, 'guardian', 'QA Parent', 8, v_g);
  insert into public.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, name, assessed_on, max_marks)
    values (8, (select id from public.assessment_type limit 1), v_subj, v_sec, v_year, 'QA Unit Test', current_date, 20) returning id into v_a;

  -- class teacher: panels
  perform set_config('request.jwt.claims', json_build_object('sub', ctu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.teacher_my_day();
  if r is null or not (r ? 'periods' and r ? 'marks' and r ? 'leave') then raise exception 'FAIL my day: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r->'marks') x where (x->>'id')::bigint = v_a) then raise exception 'FAIL marks due misses the new exam: %', r->'marks'; end if;
  r := public.class_summary(v_sec);
  if r is null or (r->>'size')::int < 2 then raise exception 'FAIL class summary: %', r; end if;
  if public.class_summary(v_sec2) is not null then raise exception 'FAIL class summary for another class'; end if;
  -- marks: teacher cannot release, can submit
  ok := false; begin update public.assessment set is_published = true where id = v_a; exception when others then ok := true; msg := sqlerrm; end;
  if not ok then raise exception 'FAIL a teacher released marks'; end if;
  perform public.submit_marks_for_approval(v_a, true);
  if (select approval from public.assessment where id = v_a) <> 'submitted' then raise exception 'FAIL submit'; end if;
  ok := false; begin perform public.decide_marks(v_a, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher approved marks'; end if;
  -- promotion: recommend for own class only
  perform public.recommend_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id', k, 'outcome', 'promoted')));
  ok := false; begin perform public.recommend_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id',
      (select student_id from public.student_enrollment where section_id = v_sec2 and academic_year_id = v_year limit 1), 'outcome', 'promoted'))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL recommended for another class'; end if;
  ok := false; begin perform public.decide_promotion(array[(select id from public.promotion_recommendation where student_id = k and to_year_id = v_next)], true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a class teacher approved a promotion'; end if;
  ok := false; begin perform public.set_student_views(true, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher changed student menu choices'; end if;
  reset role;

  -- office: cannot promote before approval
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin
    perform public.commit_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id', k, 'outcome', 'promoted', 'to_section_id', v_sec)));
  exception when others then ok := true; msg := sqlerrm; end;
  if not ok or msg not like '%waiting for the principal%' then raise exception 'FAIL office promoted before approval (%)', msg; end if;
  reset role;

  -- principal: approvals
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from jsonb_array_elements(public.marks_for_approval()) x where (x->>'id')::bigint = v_a) then raise exception 'FAIL principal does not see submitted marks'; end if;
  perform public.decide_marks(v_a, false, 'Recheck roll 3');
  if (select approval from public.assessment where id = v_a) <> 'returned' then raise exception 'FAIL return'; end if;
  perform public.decide_marks(v_a, true);
  if not (select is_published from public.assessment where id = v_a) then raise exception 'FAIL release'; end if;
  select id into v_rec from public.promotion_recommendation where student_id = k and to_year_id = v_next;
  perform public.decide_promotion(array[v_rec], true);
  perform public.set_student_views(true, false);
  reset role;
  if not coalesce(((select modules from public.school where id = 8)->>'student_fees')::boolean, false) then raise exception 'FAIL student fees flag not saved'; end if;

  -- office: now the matching promotion goes through, a different outcome does not
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin
    perform public.commit_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id', k, 'outcome', 'retained', 'to_section_id', v_sec)));
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office promoted against the approved recommendation'; end if;
  perform public.commit_promotion(v_year, v_next, jsonb_build_array(jsonb_build_object('student_id', k, 'outcome', 'promoted', 'to_section_id', v_sec)));
  reset role;

  -- parent and student panels
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.guardian_home();
  if jsonb_array_length(r) <> 1 or (r->0->>'id')::bigint <> k then raise exception 'FAIL guardian home: %', r; end if;
  if public.class_summary(v_sec) is not null then raise exception 'FAIL a parent read the class summary'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.student_today();
  if r is null or not (r ? 'periods' and r ? 'homework' and r ? 'tests') then raise exception 'FAIL student today: %', r; end if;
  if public.teacher_my_day() is not null then raise exception 'FAIL a student got a teacher day'; end if;
  reset role;
  raise notice 'school home + approvals: OK';
end $$;
rollback;
