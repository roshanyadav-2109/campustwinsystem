-- Self-test for 0490 + 0491 + 0492 on Meridian (11, a college), Lakeview (12, another college) and Greenfield (8, a school). Rolled back.
--  * attainment math: with no parts or rubrics the new direct level equals 0270's co_levels; question parts win over
--    the test-level tag per student (fallback to the tag without part marks; absent = 0 on every part); rubric levels
--    feed attainment (level k of n = weight x k / n); direct + indirect weights; PO direct from CO direct; targets and met;
--  * surveys: students answer once and anonymously; imports; public links (alumni) and single-use invites; rate limit;
--  * roles: IQAC writes everything; the course's teacher writes only their course; another teacher is refused;
--    a student sees no marks or answers; isolation between colleges; schools get nothing; anon/authenticated cannot
--    call the public-link functions (CampusTwin's server does, as service_role).
begin;
do $$ declare iu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); lu uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); su uuid := gen_random_uuid();
  v_i bigint; v_t bigint; v_x bigint; v_l bigint; v_g bigint; v_year bigint; v_course bigint := 125; v_prog bigint := 25; v_subj bigint := 53; v_sec bigint := 127;
  v_type bigint; v_a bigint; v_co1 bigint; v_co2 bigint; v_po bigint; v_q1 bigint; v_q2 bigint; v_rub bigint; v_r1 bigint; v_ce bigint; v_al bigint; v_em bigint; v_al0 int;
  v_stu bigint[]; v_link text; v_inv text; v_items jsonb; ok boolean; n int; r jsonb; rec record; v_act bigint; msg text;
begin
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select id into v_type from exam.assessment_type where school_id = 11 order by id limit 1;
  if v_year is null or v_type is null then raise exception 'SETUP Meridian has no current year or exam type'; end if;
  if not exists (select 1 from acad.programme_course where programme_id = v_prog and course_id = v_course) then raise exception 'SETUP course 125 not in programme 25'; end if;
  update public.school set obe_target_percent = 60, obe_direct_weight = 80, obe_target_level = 2 where id = 11;

  insert into auth.users (id, email, aud, role) values (iu, 'qa-obe-i@example.com', 'authenticated', 'authenticated'), (tu, 'qa-obe-t@example.com', 'authenticated', 'authenticated'),
    (xu, 'qa-obe-x@example.com', 'authenticated', 'authenticated'), (lu, 'qa-obe-l@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-obe-g@example.com', 'authenticated', 'authenticated'), (su, 'qa-obe-s@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA OBE IQAC', 'qa-obe-i@example.com', 'support') returning id into v_i;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA OBE Teacher', 'qa-obe-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA OBE Other', 'qa-obe-x@example.com', 'subject_teacher') returning id into v_x;
  insert into public.staff (school_id, full_name, email, role) values (12, 'QA OBE Lakeview IQAC', 'qa-obe-l@example.com', 'support') returning id into v_l;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA OBE School Head', 'qa-obe-g@example.com', 'principal') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (iu, 'staff', 'QA OBE IQAC', 11, v_i), (tu, 'staff', 'QA OBE Teacher', 11, v_t),
    (xu, 'staff', 'QA OBE Other', 11, v_x), (lu, 'staff', 'QA OBE Lakeview IQAC', 12, v_l), (gu, 'staff', 'QA OBE School Head', 8, v_g);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select t.school_id, x.sid, t.id, current_date - 1 from (values (11::bigint, v_i), (12::bigint, v_l)) x(sch, sid)
    join public.position_title t on t.school_id = x.sch and t.name = 'IQAC Coordinator';
  get diagnostics n = row_count; if n <> 2 then raise exception 'SETUP IQAC titles missing (%)', n; end if;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (11, v_t, v_sec, v_subj, v_year);

  -- ===== the IQAC: outcomes, a test, a course-exit survey ============================================
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into acad.course_outcome (course_id, code, statement) values (v_course, 'QZ1', 'Explain the basic ideas') returning id into v_co1;
  insert into acad.course_outcome (course_id, code, statement) values (v_course, 'QZ2', 'Apply the ideas to problems') returning id into v_co2;
  insert into acad.programme_outcome (programme_id, code, statement) values (v_prog, 'QZPO', 'Engineering knowledge') returning id into v_po;
  insert into acad.co_po_map (co_id, po_id, level) values (v_co1, v_po, 1), (v_co2, v_po, 3);
  v_ce := public.obe_save_survey(null, jsonb_build_object('kind', 'course_exit', 'course_id', v_course, 'title', 'QA course exit'));
  reset role;

  -- four students of the section who are asked in the course-exit survey
  v_stu := array(select e.student_id from public.student_enrollment e where e.section_id = v_sec and e.academic_year_id = v_year and e.status = 'active'
                   and e.student_id in (select app.obe_survey_students(v_ce)) order by e.student_id limit 4);
  if cardinality(v_stu) < 4 then raise exception 'SETUP fewer than 4 surveyed students in section %', v_sec; end if;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA OBE Student', 11, v_stu[1]);
  insert into exam.assessment (assessment_type_id, subject_id, section_id, academic_year_id, name, assessed_on, max_marks, school_id)
    values (v_type, v_subj, v_sec, v_year, 'QA OBE test', current_date, 10, 11) returning id into v_a;
  insert into exam.mark (assessment_id, student_id, marks_obtained, is_absent, school_id)
    values (v_a, v_stu[1], 8, false, 11), (v_a, v_stu[2], 6, false, 11), (v_a, v_stu[3], 4, false, 11), (v_a, v_stu[4], null, true, 11);
  insert into exam.assessment_co (assessment_id, co_id, school_id) values (v_a, v_co1, 11);

  -- ===== test-level tag: equals 0270 ================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  -- 8/10 and 6/10 reach 60%, 4/10 and absent do not: 2 of 4 = 50% -> level 1
  select * into rec from app.obe_co_direct(array[v_course], v_year) where co_id = v_co1;
  if rec.students <> 4 or rec.reached <> 2 or rec.level <> 1 or rec.measures <> 1 then raise exception 'FAIL test-level CO1: %', row_to_json(rec); end if;
  if exists (select 1 from app.obe_co_direct(array[v_course, 121, 123], v_year) d full join app.co_levels(array[v_course, 121, 123], v_year) o on o.co_id = d.co_id
             where (d.students, d.reached, d.pct, d.level, d.measures) is distinct from (o.students, o.reached, o.pct, o.level, o.tests)) then
    raise exception 'FAIL new direct attainment differs from 0270 without parts';
  end if;

  -- ===== question parts (the teacher of the course) ==================================================
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.obe_save_parts(v_a, jsonb_build_array(jsonb_build_object('label', 'Q1', 'max_marks', 4, 'co_id', v_co1))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL parts adding up to less than the test were accepted'; end if;
  n := public.obe_save_parts(v_a, jsonb_build_array(jsonb_build_object('label', 'Q1', 'max_marks', 5, 'co_id', v_co1), jsonb_build_object('label', 'Q2', 'max_marks', 5, 'co_id', v_co2)));
  if n <> 2 then raise exception 'FAIL parts saved %', n; end if;
  select id into v_q1 from acad.obe_part where assessment_id = v_a and label = 'Q1';
  select id into v_q2 from acad.obe_part where assessment_id = v_a and label = 'Q2';
  ok := false; begin perform public.obe_save_part_marks(jsonb_build_array(jsonb_build_object('part_id', v_q1, 'student_id', v_stu[1], 'marks', 6))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL marks above the part maximum'; end if;
  -- s1: 5 + 3; s2: 1 + 5; s3: none (falls back to the tag); s4: absent
  n := public.obe_save_part_marks(jsonb_build_array(
    jsonb_build_object('part_id', v_q1, 'student_id', v_stu[1], 'marks', 5), jsonb_build_object('part_id', v_q2, 'student_id', v_stu[1], 'marks', 3),
    jsonb_build_object('part_id', v_q1, 'student_id', v_stu[2], 'marks', 1), jsonb_build_object('part_id', v_q2, 'student_id', v_stu[2], 'marks', 5)));
  if n <> 4 then raise exception 'FAIL part marks saved %', n; end if;
  r := public.obe_assessment_sheet(v_a);
  if jsonb_array_length(r -> 'parts') <> 2 or (r ->> 'can_edit')::boolean is not true then raise exception 'FAIL sheet: %', left(r::text, 300); end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  -- CO1: s1 5/5 yes; s2 1/5 no; s3 tag 4/10 no; s4 0/5 no -> 1 of 4 = 25% -> level 0
  select * into rec from app.obe_co_direct(array[v_course], v_year) where co_id = v_co1;
  if rec.students <> 4 or rec.reached <> 1 or rec.level <> 0 then raise exception 'FAIL question-level CO1: %', row_to_json(rec); end if;
  -- CO2: s1 3/5 yes; s2 5/5 yes; s3 not measured (no part marks, no CO2 tag); s4 0/5 no -> 2 of 3 = 66.7% -> level 2
  select * into rec from app.obe_co_direct(array[v_course], v_year) where co_id = v_co2;
  if rec.students <> 3 or rec.reached <> 2 or rec.level <> 2 or rec.measures <> 1 then raise exception 'FAIL question-level CO2: %', row_to_json(rec); end if;

  -- ===== rubric (the teacher) ====================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_rub := public.obe_save_rubric(null, jsonb_build_object('section_id', v_sec, 'subject_id', v_subj, 'title', 'QA lab rubric', 'kind', 'lab',
             'levels', jsonb_build_array('Beginning', 'Developing', 'Proficient', 'Exemplary'),
             'criteria', jsonb_build_array(jsonb_build_object('label', 'Procedure', 'max_marks', 10, 'co_id', v_co2))));
  select id into v_r1 from acad.obe_part where rubric_id = v_rub;
  if not exists (select 1 from public.obe_course_pairs(v_course) where section_id = v_sec and subject_id = v_subj and mine) then raise exception 'FAIL teacher''s section not in course pairs'; end if;
  ok := false; begin perform public.obe_save_part_marks(jsonb_build_array(jsonb_build_object('part_id', v_r1, 'student_id', v_stu[1], 'level', 5))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL rubric level off the scale accepted'; end if;
  ok := false; begin perform public.obe_save_part_marks(jsonb_build_array(jsonb_build_object('part_id', v_r1, 'student_id', v_stu[1], 'level', 4),
                                                                          jsonb_build_object('part_id', v_q1, 'student_id', v_stu[1], 'marks', 5))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL marks of a test and a rubric saved together'; end if;
  -- s1 Exemplary (10), s2 Exemplary (10), s4 Developing (5)
  n := public.obe_save_part_marks(jsonb_build_array(jsonb_build_object('part_id', v_r1, 'student_id', v_stu[1], 'level', 4),
         jsonb_build_object('part_id', v_r1, 'student_id', v_stu[2], 'level', 4), jsonb_build_object('part_id', v_r1, 'student_id', v_stu[4], 'level', 2)));
  if (select marks from acad.obe_part_mark where part_id = v_r1 and student_id = v_stu[4]) <> 5 then raise exception 'FAIL rubric level 2 of 4 is not half the weight'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  -- CO2: s1 3+10/15 yes; s2 5+10/15 yes; s4 0+5/15 no -> 2 of 3 -> level 2, measured by the test and the rubric
  select * into rec from app.obe_co_direct(array[v_course], v_year) where co_id = v_co2;
  if rec.students <> 3 or rec.reached <> 2 or rec.level <> 2 or rec.measures <> 2 then raise exception 'FAIL rubric CO2: %', row_to_json(rec); end if;
  -- rubric weight change rescales: weight 20 -> s4 gets 10
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true);
  perform public.obe_save_rubric(v_rub, jsonb_build_object('title', 'QA lab rubric', 'levels', jsonb_build_array('B', 'D', 'P', 'E'),
            'criteria', jsonb_build_array(jsonb_build_object('id', v_r1, 'label', 'Procedure', 'max_marks', 20, 'co_id', v_co2))));
  if (select marks from acad.obe_part_mark where part_id = v_r1 and student_id = v_stu[4]) <> 10 then raise exception 'FAIL rubric reweight did not rescale'; end if;
  perform public.obe_save_rubric(v_rub, jsonb_build_object('title', 'QA lab rubric', 'levels', jsonb_build_array('B', 'D', 'P', 'E'),
            'criteria', jsonb_build_array(jsonb_build_object('id', v_r1, 'label', 'Procedure', 'max_marks', 10, 'co_id', v_co2))));
  -- the course-exit survey: the teacher may open it; students are told
  perform public.obe_survey_status(v_ce, 'open');
  -- the teacher cannot run an alumni survey nor see programme attainment
  ok := false; begin perform public.obe_save_survey(null, jsonb_build_object('kind', 'alumni', 'programme_id', v_prog, 'title', 'x')); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher made an alumni survey'; end if;
  ok := false; begin perform * from public.obe_programme_attainment(v_prog); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher saw programme attainment'; end if;
  ok := false; begin perform count(*) from acad.obe_survey_response; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher read survey answers directly'; end if;
  -- a CO action plan for their course
  v_act := public.obe_save_action(null, jsonb_build_object('co_id', v_co1, 'attained', 0, 'target', 2, 'action', 'Extra tutorials on basics', 'owner_staff_id', v_t, 'due_on', current_date + 30));
  ok := false; begin perform public.obe_save_action(null, jsonb_build_object('po_id', v_po, 'action', 'PO action by a teacher')); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher planned a PO action'; end if;
  reset role;

  -- ===== another teacher: refused ===========================================================
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.obe_save_part_marks(jsonb_build_array(jsonb_build_object('part_id', v_q1, 'student_id', v_stu[3], 'marks', 2))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher entered part marks'; end if;
  ok := false; begin perform public.obe_save_parts(v_a, '[]'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher changed the questions'; end if;
  ok := false; begin perform * from public.obe_course_attainment(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher saw attainment'; end if;
  ok := false; begin perform public.obe_rubric_sheet(v_rub); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher saw the rubric sheet'; end if;
  if exists (select 1 from acad.obe_part_mark where part_id in (v_q1, v_r1)) then raise exception 'FAIL another teacher reads part marks'; end if;
  ok := false; begin perform public.obe_survey_status(v_ce, 'closed'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher closed the survey'; end if;
  ok := false; begin perform public.obe_save_action(v_act, jsonb_build_object('status', 'done', 'outcome', 'not mine')); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher closed an action'; end if;
  reset role;

  -- ===== the student: answers once; sees no marks or answers =====================================
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.obe_my_surveys() where id = v_ce and not done) then raise exception 'FAIL student does not see the course-exit survey'; end if;
  select jsonb_object_agg(i ->> 'id', case when (i ->> 'prompt') like 'QZ2:%' then 5 else null end) into v_items
    from jsonb_array_elements(public.obe_student_survey(v_ce) -> 'items') i;
  ok := false; begin perform public.obe_submit_student_survey(v_ce, jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_ce and co_id = v_co2)::text, 6)); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL rating off the scale accepted'; end if;
  perform public.obe_submit_student_survey(v_ce, v_items);
  ok := false; begin perform public.obe_submit_student_survey(v_ce, v_items); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student answered twice'; end if;
  if not exists (select 1 from public.obe_my_surveys() where id = v_ce and done) then raise exception 'FAIL survey not marked done'; end if;
  if exists (select 1 from acad.obe_part_mark) or exists (select 1 from acad.obe_rubric) or exists (select 1 from acad.obe_survey) then raise exception 'FAIL student reads OBE tables'; end if;
  ok := false; begin perform count(*) from acad.obe_survey_done; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student reads who answered'; end if;
  reset role;

  -- ===== IQAC: import, alumni link and invites, weights, attainment ===================================
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true); set local role authenticated;
  n := public.obe_import_responses(v_ce, jsonb_build_array(
         jsonb_build_object('ratings', jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_ce and co_id = v_co2)::text, 4)),
         jsonb_build_object('ratings', jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_ce and co_id = v_co2)::text, 3))));
  if n <> 2 then raise exception 'FAIL import %', n; end if;
  ok := false; begin perform public.obe_import_responses(v_ce, jsonb_build_array(jsonb_build_object('ratings', jsonb_build_object('999999999', 4)))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL import with an unknown question'; end if;
  select * into rec from public.obe_survey_results(v_ce) where co_id = v_co2;
  if rec.answers <> 3 or rec.average <> 4 or rec.level <> 2.4 or rec.spread <> array[0, 0, 1, 1, 1] then raise exception 'FAIL survey results: %', row_to_json(rec); end if;
  -- Meridian's demo data already holds alumni answers: count only the ones this test adds
  v_al0 := coalesce((public.obe_summary() -> 'surveys' -> 'alumni' ->> 'answers')::int, 0);
  v_al := public.obe_save_survey(null, jsonb_build_object('kind', 'alumni', 'programme_id', v_prog, 'title', 'QA alumni survey'));
  v_link := public.obe_survey_status(v_al, 'open');
  if v_link is null or v_link !~ '^[a-f0-9]{56}$' then raise exception 'FAIL no public link: %', v_link; end if;
  select token into v_inv from public.obe_make_invites(v_al, '["Alumnus A"]'::jsonb);
  ok := false; begin perform public.obe_public_submit(v_link, '{}'::jsonb, null, null, 'hash-iu-1'); exception when others then ok := (sqlstate = '42501'); end;
  if not ok then raise exception 'FAIL a signed-in user called the public submit'; end if;
  perform public.obe_set_settings(80, 2);
  reset role;
  -- CampusTwin's server (service_role) for the public link
  set local role service_role;
  r := public.obe_public_survey(v_link);
  if (r ->> 'ok')::boolean is not true or (r ->> 'kind') <> 'alumni' then raise exception 'FAIL public open: %', left(r::text, 200); end if;
  perform public.obe_public_submit(v_link, jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_al and po_id = v_po)::text, 3), 'A. Alum', 'Acme', 'hash-aaaa-1');
  perform public.obe_public_submit(v_inv, jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_al and po_id = v_po)::text, 5), null, null, 'hash-bbbb-1');
  ok := false; begin perform public.obe_public_submit(v_inv, jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_al and po_id = v_po)::text, 5), null, null, 'hash-bbbb-2');
    exception when others then ok := sqlerrm like '%already been used%'; end;
  if not ok then raise exception 'FAIL invite used twice'; end if;
  if (public.obe_public_survey(v_inv) ->> 'reason') <> 'used' then raise exception 'FAIL used invite still opens'; end if;
  if (public.obe_public_survey(repeat('a', 56)) ->> 'ok')::boolean then raise exception 'FAIL unknown token opened'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true); set local role authenticated;
  -- CO2: direct 2, indirect (5+4+3)/3 / 5 x 3 = 2.4 -> final 0.8x2 + 0.2x2.4 = 2.08 >= 2, met; CO1: direct 0, no answers -> final 0, not met
  select * into rec from public.obe_course_attainment(v_course) where co_id = v_co2;
  if rec.direct <> 2 or rec.indirect <> 2.4 or rec.answers <> 3 or rec.final <> 2.08 or rec.target <> 2 or rec.met is not true then raise exception 'FAIL CO2 final: %', row_to_json(rec); end if;
  select * into rec from public.obe_course_attainment(v_course) where co_id = v_co1;
  if rec.direct <> 0 or rec.indirect is not null or rec.final <> 0 or rec.met is not false or rec.open_actions <> 1 then raise exception 'FAIL CO1 final: %', row_to_json(rec); end if;
  -- PO: direct from CO direct (1x0 + 3x2)/4 = 1.5; indirect (3+5)/2 / 5 x 3 = 2.4 -> final 1.2 + 0.48 = 1.68 < 2
  select * into rec from public.obe_programme_attainment(v_prog) where po_id = v_po;
  if rec.direct <> 1.5 or rec.indirect <> 2.4 or rec.final <> 1.68 or rec.met is not false or rec.mapped_cos <> 2 then raise exception 'FAIL PO final: %', row_to_json(rec); end if;
  -- weights: 100% direct ignores surveys
  perform public.obe_set_settings(100, 2);
  select * into rec from public.obe_programme_attainment(v_prog) where po_id = v_po;
  if rec.final <> 1.5 then raise exception 'FAIL 100%% direct: %', row_to_json(rec); end if;
  perform public.obe_set_settings(80, 2);
  -- own target
  perform public.obe_set_target('po', v_po, 1.5);
  if (select met from public.obe_programme_attainment(v_prog) where po_id = v_po) is not true then raise exception 'FAIL PO own target'; end if;
  -- SAR tables
  if not exists (select 1 from public.obe_programme_matrix(v_prog) where po_id = v_po and course_id = v_course and strength = 2) then raise exception 'FAIL course-PO matrix'; end if;
  if (select count(*) from public.obe_programme_cos(v_prog) where co_id in (v_co1, v_co2)) <> 2 then raise exception 'FAIL programme CO table'; end if;
  r := public.obe_summary();
  if r is null or (r ->> 'tests_with_questions')::int < 1 or (r ->> 'rubrics')::int < 1 or (r -> 'surveys' -> 'alumni' ->> 'answers')::int <> v_al0 + 2 then raise exception 'FAIL summary: %', left(r::text, 300); end if;
  if (select count(*) from public.obe_surveys() where id in (v_ce, v_al)) <> 2 then raise exception 'FAIL survey list'; end if;
  if (select answered from public.obe_surveys() where id = v_ce) <> 1 then raise exception 'FAIL answered count'; end if;
  -- the IQAC plans and closes a PO action
  v_act := public.obe_save_action(null, jsonb_build_object('po_id', v_po, 'attained', 1.68, 'target', 2, 'action', 'Industry talks for PO', 'owner_staff_id', v_x));
  reset role;
  -- the person given the action closes it with the outcome
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.obe_save_action(v_act, jsonb_build_object('status', 'done', 'outcome', 'Three talks held'));
  if not exists (select 1 from acad.obe_action where id = v_act and status = 'done' and closed_at is not null) then raise exception 'FAIL owner could not close the action'; end if;
  reset role;

  -- ===== rate limit on the public link ========================================================
  set local role service_role;
  v_em := null;
  for n in 1..5 loop
    begin perform public.obe_public_submit(v_link, jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_al and po_id = v_po)::text, 4), null, null, 'hash-rate-1');
    exception when others then if n < 5 then raise exception 'FAIL rate limit too early at %: %', n, sqlerrm; end if; end;
  end loop;
  ok := false; begin perform public.obe_public_submit(v_link, jsonb_build_object((select id from acad.obe_survey_item where survey_id = v_al and po_id = v_po)::text, 4), null, null, 'hash-rate-1');
    exception when others then ok := sqlerrm like 'Too many%'; end;
  if not ok then raise exception 'FAIL no rate limit per address'; end if;
  reset role;

  -- ===== isolation: Lakeview's IQAC ===============================================================
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from acad.obe_part) or exists (select 1 from acad.obe_survey where id in (v_ce, v_al)) or exists (select 1 from acad.obe_action where id = v_act) then
    raise exception 'FAIL Lakeview sees Meridian OBE rows';
  end if;
  ok := false; begin perform * from public.obe_course_attainment(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Lakeview saw Meridian attainment'; end if;
  ok := false; begin perform public.obe_save_part_marks(jsonb_build_array(jsonb_build_object('part_id', v_q1, 'student_id', v_stu[3], 'marks', 2))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Lakeview wrote Meridian part marks'; end if;
  ok := false; begin perform public.obe_import_responses(v_ce, '[{"ratings":{"1":3}}]'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Lakeview imported into a Meridian survey'; end if;
  if (select count(*) from public.obe_surveys()) <> 0 then raise exception 'FAIL Lakeview lists Meridian surveys'; end if;
  reset role;

  -- ===== a school: nothing =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.obe_summary() is not null then raise exception 'FAIL a school saw the OBE summary'; end if;
  ok := false; begin perform public.obe_set_settings(80, 2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school changed OBE settings'; end if;
  ok := false; begin perform public.obe_save_survey(null, jsonb_build_object('kind', 'employer', 'programme_id', v_prog, 'title', 'x')); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school made a survey'; end if;
  reset role;

  -- ===== removing a question removes its marks; anon has nothing ======================================
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.obe_save_parts(v_a, jsonb_build_array(jsonb_build_object('id', v_q1, 'label', 'Q1', 'max_marks', 10, 'co_id', v_co1)));
  if exists (select 1 from acad.obe_part_mark where part_id = v_q2) then raise exception 'FAIL marks of a removed question kept'; end if;
  reset role;
  set local role anon;
  ok := false; begin perform public.obe_public_survey(v_link); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL anon opened the survey directly'; end if;
  reset role;
  raise notice 'test-0490 OK';
end $$;
rollback;
