-- Self-test for 0980 (project management) on Meridian (11, a college), Westbridge North (14, another campus) and Greenfield (8, a school).
-- Rolled back.
--  * the HoD starts a project for a project course; a teacher who is not HoD can't; a school can't;
--  * students form groups (join requests, the leader accepts, size limit), pick a faculty topic or propose one (returned, re-sent);
--  * guide choices -> allotment by preference and capacity -> only the HoD confirms; a member can't leave after that;
--  * a review with rubric criteria: the panel member marks, a guide of another group can't, out-of-range refused, criteria locked;
--  * "Send to marks" makes one internal test for the section with the review's component and the totals; a change re-sends into the same test;
--  * students see only their own marks and only after release; files: late flag, similarity only by staff, other groups can't open;
--  * weekly log: guide comments, then the week is locked; similarity over the limit counted; viva joint sheet; NAAC export;
--  * another campus reads nothing; internal helpers are closed to signed-in people.
begin;
do $t$ declare
  hu uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); g1u uuid := gen_random_uuid(); g2u uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  xu uuid := gen_random_uuid(); ku uuid := gen_random_uuid();
  su uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_year bigint; v_sem bigint; v_dept bigint; v_course bigint; v_subject bigint; v_class bigint; v_sec bigint;
  v_h bigint; v_c bigint; v_g1 bigint; v_g2 bigint; v_t bigint; v_x bigint; v_k bigint;
  s bigint[] := '{}'; v bigint; i int; n int; ok boolean; j jsonb; v_off bigint; v_topic bigint; ga bigint; gb bigint; r1 bigint; rv bigint;
  v_ass bigint; v_key text; v_file bigint; v_log bigint;
begin
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select id into v_sem from public.semester where academic_year_id = v_year and is_current;
  if v_sem is null then raise exception 'SETUP no current semester at 11'; end if;
  insert into public.department (school_id, code, name) values (11, 'QPRJ', 'QA Projects Dept') returning id into v_dept;
  insert into acad.course (school_id, department_id, code, name, kind, credits) values (11, v_dept, 'QPRJ401', 'QA Major Project', 'project', 8) returning id into v_course;
  insert into public.subject (school_id, name, code, course_id) values (11, 'QA Major Project', 'QPRJ401', v_course) returning id into v_subject;
  insert into public.class (school_id, name, level, stage) values (11, 'QA Project Year 4', 96, 'senior') returning id into v_class;
  insert into public.section (school_id, class_id, name) values (11, v_class, 'Q') returning id into v_sec;
  for i in 1..6 loop
    insert into public.student (school_id, admission_no, full_name, status) values (11, 'QPJ-' || i, 'QA Proj ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (11, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;

  insert into auth.users (id, email, aud, role) values
    (hu, 'qa-prj-h@example.com', 'authenticated', 'authenticated'), (cu, 'qa-prj-c@example.com', 'authenticated', 'authenticated'),
    (g1u, 'qa-prj-g1@example.com', 'authenticated', 'authenticated'), (g2u, 'qa-prj-g2@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-prj-t@example.com', 'authenticated', 'authenticated'), (xu, 'qa-prj-x@example.com', 'authenticated', 'authenticated'),
    (ku, 'qa-prj-k@example.com', 'authenticated', 'authenticated');
  for i in 1..6 loop insert into auth.users (id, email, aud, role) values (su[i], 'qa-prj-s' || i || '@example.com', 'authenticated', 'authenticated'); end loop;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prj HoD', 'qa-prj-h@example.com', 'subject_teacher') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prj Coordinator', 'qa-prj-c@example.com', 'subject_teacher') returning id into v_c;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prj Guide One', 'qa-prj-g1@example.com', 'subject_teacher') returning id into v_g1;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prj Guide Two', 'qa-prj-g2@example.com', 'subject_teacher') returning id into v_g2;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prj Panel', 'qa-prj-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Prj Other Campus', 'qa-prj-x@example.com', 'office') returning id into v_x;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Prj School', 'qa-prj-k@example.com', 'office') returning id into v_k;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (hu, 'staff', 'QA Prj HoD', 11, v_h), (cu, 'staff', 'QA Prj Coordinator', 11, v_c), (g1u, 'staff', 'QA Prj Guide One', 11, v_g1),
    (g2u, 'staff', 'QA Prj Guide Two', 11, v_g2), (tu, 'staff', 'QA Prj Panel', 11, v_t), (xu, 'staff', 'QA Prj Other Campus', 14, v_x),
    (ku, 'staff', 'QA Prj School', 8, v_k);
  for i in 1..6 loop insert into public.profile (id, role, full_name, school_id, student_id) values (su[i], 'student', 'QA Proj ' || chr(64 + i), 11, s[i]); end loop;
  insert into public.staff_position (school_id, staff_id, title_id, department_id, starts_on)
  select 11, v_h, t.id, v_dept, current_date - 30 from public.position_title t where t.school_id = 11 and t.access_type = 'dept_head' order by t.id limit 1;

  -- ===== A. who may start a project
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_save_offering(null, jsonb_build_object('course_id', v_course, 'semester_id', v_sem, 'title', 'X')); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 A1: a teacher who is not HoD started a project'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ku, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.project_home() ->> 'on')::boolean then raise exception 'FAIL 0980 A2: projects shown to a school'; end if;
  ok := false; begin perform public.project_save_offering(null, jsonb_build_object('course_id', v_course, 'semester_id', v_sem, 'title', 'X')); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 A3: a school started a project'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_off := public.project_save_offering(null, jsonb_build_object('course_id', v_course, 'semester_id', v_sem, 'title', 'QA Major Project 2026',
    'coordinator_id', v_c, 'section_ids', jsonb_build_array(v_sec), 'min_size', 2, 'max_size', 3, 'formation', 'students', 'topics', 'both',
    'pref_count', 2, 'guide_capacity', 1, 'similarity_limit', 10));
  ok := false; begin perform public.project_save_offering(null, jsonb_build_object('course_id', v_course, 'semester_id', v_sem, 'title', 'Again')); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 A4: a second project for the same course and semester'; end if;
  reset role;
  if (select department_id from acad.project_offering where id = v_off) <> v_dept then raise exception 'FAIL 0980 A5: department not taken from the course'; end if;

  -- ===== B. guides and topics (the coordinator runs it)
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.project_set_guides(v_off, jsonb_build_array(jsonb_build_object('staff_id', v_g1), jsonb_build_object('staff_id', v_g2))) <> 2 then raise exception 'FAIL 0980 B1'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', g1u, 'role', 'authenticated')::text, true); set local role authenticated;
  v_topic := public.project_save_topic(null, v_off, 'Crop disease detection from leaf photos', 'Phone camera, small model', 'Machine learning');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_save_topic(null, v_off, 'Not a guide topic', null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 B2: a non-guide offered a topic'; end if;
  reset role;

  -- ===== C. groups: A = s1 + s2 + s5, B = s3 + s4; s6 left out
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  ga := public.project_create_group(v_off);
  ok := false; begin perform public.project_create_group(v_off); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 C1: a student made a second group'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[3], 'role', 'authenticated')::text, true); set local role authenticated;
  gb := public.project_create_group(v_off, 'Team Rocket');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[2], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_join(ga);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[4], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_join(gb);
  ok := false; begin perform public.project_join_decide(gb, s[4], true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 C2: a student let themself in'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[5], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_join(ga);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[6], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_join(ga);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_join_decide(ga, s[2], true);
  perform public.project_join_decide(ga, s[5], true);
  ok := false; begin perform public.project_join_decide(ga, s[6], true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 C3: a fourth member let into a group of at most 3'; end if;
  perform public.project_join_decide(ga, s[6], false);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[3], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_join_decide(gb, s[4], true);
  reset role;
  if (select count(*) from acad.project_member where group_id = ga and state = 'member') <> 3 or (select count(*) from acad.project_member where group_id = gb and state = 'member') <> 2
     or exists (select 1 from acad.project_member where student_id = s[6]) then raise exception 'FAIL 0980 C4: members'; end if;

  -- ===== D. topics: A picks the faculty topic, B proposes its own; returned, re-sent, approved
  perform set_config('request.jwt.claims', json_build_object('sub', su[2], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_send_topic(ga, v_topic, null, null, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[4], 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_send_topic(gb, v_topic, null, null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 D1: two groups took the same topic'; end if;
  perform public.project_send_topic(gb, null, 'Hostel mess waste tracker', 'Weigh and log', 'IoT', true, 'Acme Foods');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_decide_topic(ga, true);
  ok := false; begin perform public.project_decide_topic(gb, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 D2: returned without saying what to change'; end if;
  perform public.project_decide_topic(gb, false, 'Narrow it to one hostel');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[3], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_send_topic(gb, null, 'Mess waste tracker for Hostel A', 'Weigh and log', 'IoT', true, 'Acme Foods');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_decide_topic(gb, true);
  reset role;
  if (select title from acad.project_group where id = ga) <> 'Crop disease detection from leaf photos' or (select topic_state from acad.project_group where id = gb) <> 'approved'
    then raise exception 'FAIL 0980 D3: topics'; end if;

  -- ===== E. guide choices, allotment by preference and capacity, only the HoD confirms
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_set_prefs(ga, array[v_g1, v_g2]);
  ok := false; begin perform public.project_set_prefs(ga, array[v_g1, v_t]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 E1: a non-guide chosen'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[3], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_set_prefs(gb, array[v_g1, v_g2]);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.project_auto_allot(v_off);
  if (j ->> 'allotted')::int <> 2 then raise exception 'FAIL 0980 E2: %', j; end if;
  ok := false; begin perform public.project_confirm_guides(v_off); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 E3: the coordinator (not HoD) confirmed guides'; end if;
  reset role;
  if (select guide_id from acad.project_group where id = ga) <> v_g1 or (select guide_id from acad.project_group where id = gb) <> v_g2
     or (select guide_state from acad.project_group where id = gb) <> 'proposed' then raise exception 'FAIL 0980 E4: capacity not respected'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.project_confirm_guides(v_off) <> 2 then raise exception 'FAIL 0980 E5'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[2], 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_leave(ga); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 E6: left after the guide was confirmed'; end if;
  reset role;

  -- ===== F. review 1: criteria, schedule, panel marks
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  r1 := public.project_save_review(null, v_off, jsonb_build_object('name', 'Review 1', 'kind', 'review', 'held_on', current_date,
    'submit_kind', 'synopsis', 'submit_by', current_date - 1, 'assessment_type_id', (select id from exam.assessment_type where school_id = 11 and code = 'periodic_test'),
    'criteria', jsonb_build_array(jsonb_build_object('label', 'Idea', 'max', 10), jsonb_build_object('label', 'Work done', 'max', 15))));
  if (public.project_offering_get(v_off) -> 'reviews' -> 0 ->> 'max_marks')::numeric <> 25 then raise exception 'FAIL 0980 F1: max'; end if;
  perform public.project_schedule(r1, jsonb_build_array(jsonb_build_object('group_id', ga, 'at', now() - interval '1 hour', 'venue', 'Lab 3', 'panel', jsonb_build_array(v_t)),
    jsonb_build_object('group_id', gb, 'at', now() - interval '1 hour', 'venue', 'Lab 3', 'panel', jsonb_build_array(v_t))));
  j := public.project_offering_get(v_off);
  if (j -> 'counts' ->> 'reviews_pending')::int <> 2 or (j -> 'counts' ->> 'without_group')::int <> 1 or (j -> 'counts' ->> 'groups')::int <> 2 then raise exception 'FAIL 0980 F2: %', j -> 'counts'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', g2u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_save_marks(r1, ga, jsonb_build_array(jsonb_build_object('student_id', s[1], 'scores', jsonb_build_array(5, 5)))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 F3: a guide of another group marked'; end if;
  if public.project_group_get(ga) is not null then raise exception 'FAIL 0980 F4: a guide of another group read the group'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_save_marks(r1, ga, jsonb_build_array(jsonb_build_object('student_id', s[1], 'scores', jsonb_build_array(11, 5)))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 F5: 11 out of 10 accepted'; end if;
  n := public.project_save_marks(r1, ga, jsonb_build_array(jsonb_build_object('student_id', s[1], 'scores', jsonb_build_array(8, 12)),
        jsonb_build_object('student_id', s[2], 'scores', jsonb_build_array(7, 10)), jsonb_build_object('student_id', s[5], 'absent', true)));
  if n <> 3 then raise exception 'FAIL 0980 F6: % saved', n; end if;
  reset role;
  if (select total from acad.project_mark where review_id = r1 and student_id = s[1]) <> 20 then raise exception 'FAIL 0980 F7: total'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_save_review(r1, null, jsonb_build_object('name', 'Review 1', 'criteria', jsonb_build_array(jsonb_build_object('label', 'Idea', 'max', 20)))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 F8: criteria changed after marks'; end if;

  -- ===== G. send to marks: one internal test for the section, totals in exam.mark; a change goes into the same test
  j := public.project_send_marks(r1);
  reset role;
  select assessment_id into v_ass from acad.project_cia where review_id = r1 and section_id = v_sec;
  if v_ass is null or (select max_marks from exam.assessment where id = v_ass) <> 25 or (select subject_id from exam.assessment where id = v_ass) <> v_subject
     or (select assessment_type_id from exam.assessment where id = v_ass) <> (select id from exam.assessment_type where school_id = 11 and code = 'periodic_test')
     or (select term from exam.assessment where id = v_ass) is distinct from (case (select kind from public.semester where id = v_sem) when 'odd' then 1 when 'even' then 2 end)
    then raise exception 'FAIL 0980 G1: assessment %', j; end if;
  if (select marks_obtained from exam.mark where assessment_id = v_ass and student_id = s[1]) <> 20 or not (select is_absent from exam.mark where assessment_id = v_ass and student_id = s[5])
    then raise exception 'FAIL 0980 G2: marks'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_save_marks(r1, ga, jsonb_build_array(jsonb_build_object('student_id', s[1], 'scores', jsonb_build_array(9, 12))));
  if not ((public.project_offering_get(v_off) -> 'reviews' -> 0 ->> 'unsent')::boolean) then raise exception 'FAIL 0980 G3: change not shown as unsent'; end if;
  perform public.project_send_marks(r1);
  reset role;
  if (select count(*) from acad.project_cia where review_id = r1) <> 1 or (select marks_obtained from exam.mark where assessment_id = v_ass and student_id = s[1]) <> 21
    then raise exception 'FAIL 0980 G4: re-send'; end if;

  -- ===== H. students: own marks only, after release
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.project_group_get(ga);
  if jsonb_array_length(j -> 'reviews' -> 0 -> 'marks') <> 0 then raise exception 'FAIL 0980 H1: marks seen before release'; end if;
  ok := false; begin perform public.project_send_marks(r1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 H2: a student sent marks'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_release(r1, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.project_group_get(ga);
  if jsonb_array_length(j -> 'reviews' -> 0 -> 'marks') <> 1 or (j -> 'reviews' -> 0 -> 'marks' -> 0 ->> 'total')::numeric <> 21 then raise exception 'FAIL 0980 H3: %', j -> 'reviews' -> 0 -> 'marks'; end if;
  if public.project_group_get(gb) is not null then raise exception 'FAIL 0980 H4: a student read another group'; end if;
  if jsonb_array_length(public.project_export()) <> 0 then raise exception 'FAIL 0980 H5: a student exported'; end if;

  -- ===== I. files
  v_key := public.project_upload_ok(ga, 'synopsis');
  if v_key is null or v_key not like '%/projects/' || v_off || '/' || ga || '/' then raise exception 'FAIL 0980 I1: %', v_key; end if;
  if public.project_upload_ok(ga, 'similarity') is not null then raise exception 'FAIL 0980 I2: a student may upload the similarity report'; end if;
  ok := false; begin perform public.project_add_file(ga, 'synopsis', r1, 'schools/elsewhere/x.pdf', 'x.pdf', 10); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 I3: a foreign key accepted'; end if;
  v_file := public.project_add_file(ga, 'synopsis', r1, v_key || 'abc.pdf', 'Synopsis.pdf', 1000);
  reset role;
  if not (select late from acad.project_file where id = v_file) then raise exception 'FAIL 0980 I4: late synopsis not flagged'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[4], 'role', 'authenticated')::text, true); set local role authenticated;
  if public.project_file_key(v_file) is not null then raise exception 'FAIL 0980 I5: another group opened the file'; end if;
  ok := false; begin perform public.project_delete_file(v_file); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 I6: another group removed the file'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', g1u, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.project_file_key(v_file) ->> 'name' <> 'Synopsis.pdf' then raise exception 'FAIL 0980 I7: the guide can''t open it'; end if;

  -- ===== J. weekly log and similarity
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  v_log := public.project_save_log(ga, current_date, 'Collected 200 leaf photos', 'Train the first model');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', g2u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_comment_log(v_log, 'Nice'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 J1: a guide of another group commented'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', g1u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.project_comment_log(v_log, 'Label them by disease first');
  perform public.project_set_similarity(ga, 14.5);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.project_save_log(ga, current_date, 'Changed', null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 J2: a commented week was changed'; end if;
  ok := false; begin perform public.project_set_similarity(ga, 1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 J3: a student set the similarity'; end if;
  reset role;

  -- ===== K. viva joint sheet, dashboard, export
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  rv := public.project_save_review(null, v_off, jsonb_build_object('name', 'Final viva', 'kind', 'viva', 'held_on', current_date,
    'criteria', jsonb_build_array(jsonb_build_object('label', 'Internal examiner', 'max', 50), jsonb_build_object('label', 'External examiner', 'max', 50))));
  perform public.project_schedule(rv, jsonb_build_array(jsonb_build_object('group_id', ga, 'at', now(), 'panel', jsonb_build_array(v_g1), 'examiner', 'Dr Rao', 'examiner_org', 'IIT Jodhpur')));
  perform public.project_save_marks(rv, ga, jsonb_build_array(jsonb_build_object('student_id', s[1], 'scores', jsonb_build_array(40, 42))));
  j := public.project_marks_sheet(rv);
  if jsonb_array_length(j -> 'rows') <> 5 or not exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'examiner' = 'Dr Rao' and (x ->> 'total')::numeric = 82) then
    raise exception 'FAIL 0980 K1: viva sheet %', j; end if;
  j := public.project_offering_get(v_off);
  if (j -> 'counts' ->> 'over_similarity')::int <> 1 or (j -> 'counts' ->> 'late_files')::int <> 1 or (j -> 'counts' ->> 'reviews_pending')::int <> 1 then raise exception 'FAIL 0980 K2: %', j -> 'counts'; end if;
  if (select x ->> 'status' from jsonb_array_elements(j -> 'groups') x where (x ->> 'id')::bigint = ga) <> 'Viva done' then raise exception 'FAIL 0980 K3: status'; end if;
  j := public.project_export();
  if jsonb_array_length(j) <> 2 or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'guide' = 'QA Prj Guide One' and x ->> 'domain' = 'Machine learning'
       and (x ->> 'student_count')::int = 3 and x ->> 'examiner' = 'Dr Rao, IIT Jodhpur') then raise exception 'FAIL 0980 K4: export %', j; end if;
  reset role;

  -- ===== L. another campus reads nothing
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.project_offering_get(v_off) is not null or public.project_group_get(ga) is not null or public.project_marks_sheet(r1) is not null then raise exception 'FAIL 0980 L1: another campus read it'; end if;
  ok := false; begin perform public.project_save_marks(r1, ga, '[]'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 L2: another campus wrote marks'; end if;
  ok := false; begin perform count(*) from acad.project_group; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0980 L3: tables open to the browser'; end if;
  reset role;

  -- ===== M. internal helpers closed
  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'app' and p.proname like 'prj\_%'
              and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))) then
    raise exception 'FAIL 0980 M1: an internal project helper is open'; end if;
  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'public' and p.proname like 'project\_%'
              and (has_function_privilege('anon', p.oid, 'execute') or not p.prosecdef)) then
    raise exception 'FAIL 0980 M2: a project function is open to anon or not security definer'; end if;
  raise notice 'test-0980 OK';
end $t$;
rollback;
