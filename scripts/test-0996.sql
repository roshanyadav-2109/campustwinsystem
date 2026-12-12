-- Self-test for 0996 (certification courses the institution runs) on Meridian (11, a college), Westbridge North (14, another campus) and Greenfield (8, a school).
-- Rolled back.
--  * who may start a course (HoD yes, plain teacher no, a school nothing shown); drafts are not seen by students;
--  * students apply; coordinator approval; seats and the waiting list; a withdrawal promotes the next; eligibility by year;
--  * the fee becomes a bill; a student cannot decide for themselves; attendance ticks and marks only by the manager;
--  * "Finish": pass needs attendance and marks, fail otherwise; certificate number + QR check; credits join the outside credits;
--    a changed result withdraws and later restores the certificate and credit; a manager's withdrawal is final;
--  * the NAAC list; another campus reads nothing; tables and helpers closed to signed-in people.
begin;
do $t$ declare
  hu uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); ku uuid := gen_random_uuid();
  su uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_year bigint; v_dept bigint; v_prog bigint; v_class bigint; v_class2 bigint; v_sec bigint; v_sec2 bigint;
  v_h bigint; v_c bigint; v_t bigint; v_x bigint; v_k bigint;
  s bigint[] := '{}'; v bigint; i int; ok boolean; j jsonb; v_course bigint; v_course2 bigint; e1 bigint; e2 bigint; e3 bigint; e4 bigint;
  ss1 bigint; ss2 bigint; v_cert bigint; v_tok text; st text; n int;
begin
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  if v_year is null then raise exception 'SETUP no current year at 11'; end if;
  select id into v_prog from public.programme where school_id = 11 order by id limit 1;
  if v_prog is null then insert into public.programme (school_id, code, name) values (11, 'QCC', 'QA Cert Programme') returning id into v_prog; end if;
  insert into public.department (school_id, code, name) values (11, 'QCCD', 'QA Cert Dept') returning id into v_dept;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (11, 'QA Cert Year 2', 97, 'senior', v_prog, 2) returning id into v_class;
  insert into public.section (school_id, class_id, name) values (11, v_class, 'Q') returning id into v_sec;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (11, 'QA Cert Year 3', 98, 'senior', v_prog, 3) returning id into v_class2;
  insert into public.section (school_id, class_id, name) values (11, v_class2, 'Q') returning id into v_sec2;
  for i in 1..4 loop
    insert into public.student (school_id, admission_no, full_name, status) values (11, 'QCC-' || i, 'QA Cert ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
      values (11, v, v_year, case when i = 4 then v_sec2 else v_sec end, i, 'active');
    s := s || v;
  end loop;
  insert into auth.users (id, email, aud, role) values
    (hu, 'qa-cc-h@example.com', 'authenticated', 'authenticated'), (cu, 'qa-cc-c@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-cc-t@example.com', 'authenticated', 'authenticated'), (xu, 'qa-cc-x@example.com', 'authenticated', 'authenticated'),
    (ku, 'qa-cc-k@example.com', 'authenticated', 'authenticated');
  for i in 1..4 loop insert into auth.users (id, email, aud, role) values (su[i], 'qa-cc-s' || i || '@example.com', 'authenticated', 'authenticated'); end loop;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Cc HoD', 'qa-cc-h@example.com', 'subject_teacher') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Cc Coordinator', 'qa-cc-c@example.com', 'subject_teacher') returning id into v_c;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Cc Teacher', 'qa-cc-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Cc Other Campus', 'qa-cc-x@example.com', 'office') returning id into v_x;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Cc School', 'qa-cc-k@example.com', 'office') returning id into v_k;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (hu, 'staff', 'QA Cc HoD', 11, v_h), (cu, 'staff', 'QA Cc Coordinator', 11, v_c), (tu, 'staff', 'QA Cc Teacher', 11, v_t),
    (xu, 'staff', 'QA Cc Other Campus', 14, v_x), (ku, 'staff', 'QA Cc School', 8, v_k);
  for i in 1..4 loop insert into public.profile (id, role, full_name, school_id, student_id) values (su[i], 'student', 'QA Cert ' || chr(64 + i), 11, s[i]); end loop;
  insert into public.staff_position (school_id, staff_id, title_id, department_id, starts_on)
  select 11, v_h, t.id, v_dept, current_date - 30 from public.position_title t where t.school_id = 11 and t.access_type = 'dept_head' order by t.id limit 1;

  -- ===== A. who may start a course
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_save_course(null, jsonb_build_object('title', 'Not allowed', 'hours', 10, 'department_id', v_dept)); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 A1: a plain teacher started a course'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ku, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.cc_home() ->> 'on')::boolean then raise exception 'FAIL 0996 A2: shown to a school'; end if;
  ok := false; begin perform public.cc_save_course(null, jsonb_build_object('title', 'School course', 'hours', 10)); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 A3: a school started a course'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_save_course(null, jsonb_build_object('title', 'Bad marks', 'hours', 10, 'department_id', v_dept, 'pass_marks', 40)); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 A4: pass marks without full marks accepted'; end if;
  v_course := public.cc_save_course(null, jsonb_build_object('title', 'QA Data Analytics Add-on', 'department_id', v_dept, 'coordinator_id', v_c, 'hours', 30,
    'mode', 'hybrid', 'starts_on', current_date - 5, 'ends_on', current_date + 30, 'seats', 2, 'approval', 'coordinator', 'fee', 500, 'credits', 2,
    'min_attendance', 60, 'pass_marks', 40, 'max_marks', 100, 'cert_text', 'has completed the add-on course'));
  v_course2 := public.cc_save_course(null, jsonb_build_object('title', 'QA Year 3 Only', 'department_id', v_dept, 'coordinator_id', v_c, 'hours', 10, 'year_nos', jsonb_build_array(3), 'approval', 'auto'));
  reset role;
  if (select status from acad.cert_course where id = v_course) <> 'draft' then raise exception 'FAIL 0996 A5: a new course is not a draft'; end if;

  -- ===== B. drafts hidden; opening; applications, approval, seats, waiting list
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(public.cc_home() -> 'available') <> 0 then raise exception 'FAIL 0996 B1: a draft shown to a student'; end if;
  ok := false; begin perform public.cc_apply(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 B2: applied to a draft'; end if;
  ok := false; begin perform public.cc_set_status(v_course, 'open'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 B3: a student opened a course'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cc_set_status(v_course, 'open');
  perform public.cc_set_status(v_course2, 'open');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(public.cc_home() -> 'available') <> 1 then raise exception 'FAIL 0996 B4: year 2 student sees % courses', jsonb_array_length(public.cc_home() -> 'available'); end if;
  if public.cc_apply(v_course) <> 'applied' then raise exception 'FAIL 0996 B5: not left for approval'; end if;
  ok := false; begin perform public.cc_apply(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 B6: applied twice'; end if;
  ok := false; begin perform public.cc_apply(v_course2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 B7: a year 2 student joined a year 3 course'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[2], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cc_apply(v_course);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[3], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cc_apply(v_course);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[4], 'role', 'authenticated')::text, true); set local role authenticated;
  if public.cc_apply(v_course2) <> 'enrolled' then raise exception 'FAIL 0996 B8: auto approval did not seat the year 3 student'; end if;
  reset role;
  select id into e1 from acad.cert_enrolment where course_id = v_course and student_id = s[1];
  select id into e2 from acad.cert_enrolment where course_id = v_course and student_id = s[2];
  select id into e3 from acad.cert_enrolment where course_id = v_course and student_id = s[3];
  select id into e4 from acad.cert_enrolment where course_id = v_course2 and student_id = s[4];
  -- a student cannot decide; a plain teacher cannot decide
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_decide(e1, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 B9: a student approved themselves'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_decide(e1, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 B10: a plain teacher approved'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.cc_decide(e1, true) <> 'enrolled' then raise exception 'FAIL 0996 B11'; end if;
  if public.cc_decide(e2, true) <> 'enrolled' then raise exception 'FAIL 0996 B12'; end if;
  if public.cc_decide(e3, true) <> 'waitlist' then raise exception 'FAIL 0996 B13: full course did not use the waiting list'; end if;
  ok := false; begin perform public.cc_decide(e3, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 B14: decided twice'; end if;
  reset role;
  if (select bill_id from acad.cert_enrolment where id = e1) is null then raise exception 'FAIL 0996 B15: no bill for the fee'; end if;
  -- a withdrawal promotes the next
  perform set_config('request.jwt.claims', json_build_object('sub', su[2], 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cc_withdraw(e2);
  reset role;
  if (select status from acad.cert_enrolment where id = e3) <> 'enrolled' then raise exception 'FAIL 0996 B16: waiting student not promoted'; end if;

  -- ===== C. sessions and the tick sheet
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_save_session(null, v_course, current_date - 3, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 C1: a plain teacher added a session'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ss1 := public.cc_save_session(null, v_course, current_date - 3, 'Intro', 3);
  ss2 := public.cc_save_session(null, v_course, current_date - 2, 'Practice', 3);
  ok := false; begin perform public.cc_mark_attendance(ss1, array[s[2]]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 C2: ticked a student who is not in the course'; end if;
  ok := false; begin perform public.cc_mark_attendance(public.cc_save_session(null, v_course, current_date + 3, 'Later'), array[s[1]]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 C3: ticked a session in the future'; end if;
  perform public.cc_mark_attendance(ss1, array[s[1], s[3]]);
  perform public.cc_mark_attendance(ss2, array[s[1]]);
  reset role;
  if (select pct from app.cc_attendance(v_course, s[3])) <> 50 or (select pct from app.cc_attendance(v_course, s[1])) <> 100 then raise exception 'FAIL 0996 C4: attendance wrong'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_mark_attendance(ss1, array[s[1]]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 C5: a student changed attendance'; end if;
  ok := false; begin perform public.cc_withdraw(e1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 C6: a student withdrew after the course began'; end if;
  j := public.cc_home();
  if (j -> 'mine' -> 0 ->> 'held')::int <> 2 or (j -> 'mine' -> 0 ->> 'pct')::numeric <> 100 then raise exception 'FAIL 0996 C7: student view %', j -> 'mine'; end if;
  reset role;

  -- ===== D. marks, finish, certificate, credits
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_save_marks(v_course, jsonb_build_array(jsonb_build_object('enrolment_id', e1, 'marks', 101))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 D1: marks above the full marks accepted'; end if;
  j := public.cc_finish(v_course);
  if (j ->> 'waiting')::int <> 1 or (j ->> 'failed')::int <> 1 then raise exception 'FAIL 0996 D2: marks missing but not waiting %', j; end if;
  perform public.cc_save_marks(v_course, jsonb_build_array(jsonb_build_object('enrolment_id', e1, 'marks', 75), jsonb_build_object('enrolment_id', e3, 'marks', 80)));
  j := public.cc_finish(v_course);
  if (j ->> 'passed')::int <> 1 or (j ->> 'failed')::int <> 1 then raise exception 'FAIL 0996 D3: finish %', j; end if;
  reset role;
  select id into v_cert from acad.cert_certificate where enrolment_id = e1;
  if v_cert is null or exists (select 1 from acad.cert_certificate where enrolment_id = e3) then raise exception 'FAIL 0996 D4: certificates wrong'; end if;
  if (select number from acad.cert_certificate where id = v_cert) !~ '^VAC/[0-9]{4}/[0-9]{4}$' then raise exception 'FAIL 0996 D5: number format'; end if;
  if not exists (select 1 from acad.external_credit where student_id = s[1] and cert_enrolment_id = e1 and status = 'approved' and credits = 2)
     or exists (select 1 from acad.external_credit where student_id = s[3]) then raise exception 'FAIL 0996 D6: credits wrong'; end if;
  select verify_token into v_tok from acad.cert_certificate where id = v_cert;
  -- the student reads and prints their own certificate; another student does not
  perform set_config('request.jwt.claims', json_build_object('sub', su[1], 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.cc_certificate_data(v_cert);
  if j is null or j ->> 'student' <> 'QA Cert A' or j ->> 'course' <> 'QA Data Analytics Add-on' then raise exception 'FAIL 0996 D7: certificate data %', j; end if;
  if jsonb_array_length(public.cc_home() -> 'certificates') <> 1 then raise exception 'FAIL 0996 D8: certificate not listed'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su[3], 'role', 'authenticated')::text, true); set local role authenticated;
  if public.cc_certificate_data(v_cert) is not null then raise exception 'FAIL 0996 D9: another student read the certificate'; end if;
  reset role;
  -- the public check
  set local role anon;
  select count(*) into n from public.verify_cert_course(v_tok) where valid and student_name = 'QA Cert A';
  if n <> 1 then raise exception 'FAIL 0996 D10: public check'; end if;
  reset role;
  -- a changed result withdraws the certificate and the credit; the right result brings them back
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cc_save_marks(v_course, jsonb_build_array(jsonb_build_object('enrolment_id', e1, 'marks', 10)));
  perform public.cc_finish(v_course);
  reset role;
  if (select revoked_at from acad.cert_certificate where id = v_cert) is null or (select status from acad.external_credit where cert_enrolment_id = e1) <> 'rejected' then
    raise exception 'FAIL 0996 D11: failing result left the certificate'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cc_save_marks(v_course, jsonb_build_array(jsonb_build_object('enrolment_id', e1, 'marks', 75)));
  perform public.cc_finish(v_course);
  reset role;
  if (select revoked_at from acad.cert_certificate where id = v_cert) is not null or (select status from acad.external_credit where cert_enrolment_id = e1) <> 'approved' then
    raise exception 'FAIL 0996 D12: restored result did not restore the certificate'; end if;
  -- a manager's withdrawal is final
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cc_revoke_certificate(v_cert, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 D13: withdrew without a reason'; end if;
  perform public.cc_revoke_certificate(v_cert, 'Copied the test');
  perform public.cc_finish(v_course);
  reset role;
  if (select revoked_at from acad.cert_certificate where id = v_cert) is null then raise exception 'FAIL 0996 D14: a manager''s withdrawal was undone'; end if;
  set local role anon;
  select count(*) into n from public.verify_cert_course(v_tok) where valid;
  if n <> 0 then raise exception 'FAIL 0996 D15: a withdrawn certificate checks as valid'; end if;
  reset role;

  -- ===== E. the NAAC list and the course screen
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.cc_export();
  if not exists (select 1 from jsonb_array_elements(j) x where x ->> 'title' = 'QA Data Analytics Add-on' and (x ->> 'hours')::numeric = 30
                 and (x ->> 'enrolled')::int = 2 and (x ->> 'completed')::int = 1) then raise exception 'FAIL 0996 E1: export %', j; end if;
  j := public.cc_course_get(v_course);
  if jsonb_array_length(j -> 'sessions') <> 2 or jsonb_array_length(j -> 'rows') <> 2 or not (j ->> 'manage')::boolean then raise exception 'FAIL 0996 E2: course screen %', j; end if;
  ok := false; begin perform public.cc_delete_course(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 E3: deleted a course with students'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.cc_course_get(v_course) is not null or public.cc_export() is not null then raise exception 'FAIL 0996 E4: a plain teacher read the course'; end if;
  reset role;

  -- ===== F. another campus reads nothing
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.cc_course_get(v_course) is not null or public.cc_certificate_data(v_cert) is not null then raise exception 'FAIL 0996 F1: another campus read it'; end if;
  ok := false; begin perform public.cc_finish(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 F2: another campus finished the course'; end if;
  ok := false; begin perform count(*) from acad.cert_course; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0996 F3: tables open to the browser'; end if;
  reset role;

  -- ===== G. internal helpers closed; the public functions are not open to anon (except the check)
  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'app' and p.proname like 'cc\_%'
              and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))) then
    raise exception 'FAIL 0996 G1: an internal certification helper is open'; end if;
  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'public' and p.proname like 'cc\_%'
              and (has_function_privilege('anon', p.oid, 'execute') or not p.prosecdef)) then
    raise exception 'FAIL 0996 G2: a certification course function is open to anon or not security definer'; end if;
  raise notice 'test-0996 OK';
end $t$;
rollback;
