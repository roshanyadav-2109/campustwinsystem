-- Self-test for 0480 (degree audit) on Westbridge North (14, a university campus), Meridian (11) and Greenfield (8, a school). Rolled back.
--  * eligible / not yet with the right reasons: credits, CGPA, backlogs, compulsory courses, categories, conditions;
--  * a failed course passed later is not a backlog; an improvement attempt replaces the grade once; a withdrawn (W) course is a backlog;
--  * open electives = passed courses outside the programme; elective credits by course type inside the programme;
--  * numbers equal student_standing (CGPA, credits) and student_backlogs (count);
--  * a student sees only their own audit; another campus sees nothing; schools get no graduation rules.
begin;
do $$ declare ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); sau uuid := gen_random_uuid();
  v_o bigint; v_m bigint; v_g bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_s1 bigint; v_s2 bigint; v_batch bigint; v_ext bigint;
  c1 bigint; c2 bigint; c3 bigint; c4 bigint; e1 bigint; e2 bigint; x1 bigint;
  s bigint[] := '{}'; v bigint; i int; r record; n int; ok boolean; st record; blc int;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  select id into v_s2 from public.semester where academic_year_id = v_year and kind = 'even';
  if v_s1 is null or v_s2 is null then raise exception 'SETUP no semesters at 14'; end if;
  insert into public.programme (school_id, code, name, years, semesters, eval_scheme_id) values (14, 'QGRAD', 'QA Graduation Programme', 1, 2, (select eval_scheme_id from public.programme where id = 1)) returning id into v_prog;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QGC1', 'QA Core 1', 'core', 4) returning id into c1;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QGC2', 'QA Core 2', 'core', 4) returning id into c2;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QGC3', 'QA Core 3', 'core', 4) returning id into c3;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QGC4', 'QA Core 4', 'core', 4) returning id into c4;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QGE1', 'QA Elective 1', 'elective', 3) returning id into e1;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QGE2', 'QA Elective 2', 'elective', 3) returning id into e2;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QGX1', 'QA Open Elective', 'elective', 2) returning id into x1;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1), (14, v_prog, c2, 1), (14, v_prog, c3, 2), (14, v_prog, c4, 2);
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (14, v_prog, e1, 2, 'E'), (14, v_prog, e2, 2, 'E');
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Grad Year 1', 97, 'senior', v_prog, 1) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'Q') returning id into v_sec;
  -- eight students A..H
  for i in 1..8 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'QG-' || i, 'QA Grad ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  -- results: (student, course, semester, attempt, credits, point, passed, counts, grade)
  insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  select 14, x.sem, s[x.k], x.c, x.att, x.cr, x.g, x.p, x.pass, x.cnt, x.kind, now() - (10 - x.att) * interval '1 day' from (values
    -- A: everything, elective A grade, open elective
    (1, c1, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (1, c2, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (1, c3, v_s2, 1, 4, 'A', 8, true, true, 'regular'),
    (1, c4, v_s2, 1, 4, 'A', 8, true, true, 'regular'), (1, e1, v_s2, 1, 3, 'A', 8, true, true, 'regular'), (1, x1, v_s2, 1, 2, 'A', 8, true, true, 'regular'),
    -- B: failed core 1, passed it at the supplementary
    (2, c1, v_s1, 1, 4, 'F', 0, false, true, 'regular'), (2, c1, v_s2, 2, 4, 'B', 6, true, true, 'supplementary'), (2, c2, v_s1, 1, 4, 'A', 8, true, true, 'regular'),
    (2, c3, v_s2, 1, 4, 'A', 8, true, true, 'regular'), (2, c4, v_s2, 1, 4, 'A', 8, true, true, 'regular'), (2, e2, v_s2, 1, 3, 'A', 8, true, true, 'regular'), (2, x1, v_s2, 1, 2, 'A', 8, true, true, 'regular'),
    -- C: core 2 failed, never passed
    (3, c1, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (3, c2, v_s1, 1, 4, 'F', 0, false, true, 'regular'), (3, c3, v_s2, 1, 4, 'A', 8, true, true, 'regular'),
    (3, c4, v_s2, 1, 4, 'A', 8, true, true, 'regular'), (3, e1, v_s2, 1, 3, 'A', 8, true, true, 'regular'), (3, x1, v_s2, 1, 2, 'A', 8, true, true, 'regular'),
    -- D: improvement on core 3 (the better attempt counts, the old one no longer does)
    (4, c1, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (4, c2, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (4, c3, v_s1, 1, 4, 'C', 5, true, false, 'regular'),
    (4, c3, v_s2, 2, 4, 'O', 10, true, true, 'improvement'), (4, c4, v_s2, 1, 4, 'A', 8, true, true, 'regular'), (4, e1, v_s2, 1, 3, 'A', 8, true, true, 'regular'), (4, x1, v_s2, 1, 2, 'A', 8, true, true, 'regular'),
    -- E: everything passed, low grades (CGPA 5)
    (5, c1, v_s1, 1, 4, 'P', 5, true, true, 'regular'), (5, c2, v_s1, 1, 4, 'P', 5, true, true, 'regular'), (5, c3, v_s2, 1, 4, 'P', 5, true, true, 'regular'),
    (5, c4, v_s2, 1, 4, 'P', 5, true, true, 'regular'), (5, e1, v_s2, 1, 3, 'P', 5, true, true, 'regular'), (5, x1, v_s2, 1, 2, 'P', 5, true, true, 'regular'),
    -- F: no elective
    (6, c1, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (6, c2, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (6, c3, v_s2, 1, 4, 'A', 8, true, true, 'regular'),
    (6, c4, v_s2, 1, 4, 'A', 8, true, true, 'regular'), (6, x1, v_s2, 1, 2, 'A', 8, true, true, 'regular'),
    -- G: withdrew from core 4 (W, not counted)
    (7, c1, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (7, c2, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (7, c3, v_s2, 1, 4, 'A', 8, true, true, 'regular'),
    (7, c4, v_s2, 1, 4, 'W', 0, false, false, 'regular'), (7, e1, v_s2, 1, 3, 'A', 8, true, true, 'regular'), (7, x1, v_s2, 1, 2, 'A', 8, true, true, 'regular'),
    -- H: no open elective, but both electives (6 credits)
    (8, c1, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (8, c2, v_s1, 1, 4, 'A', 8, true, true, 'regular'), (8, c3, v_s2, 1, 4, 'A', 8, true, true, 'regular'),
    (8, c4, v_s2, 1, 4, 'A', 8, true, true, 'regular'), (8, e1, v_s2, 1, 3, 'A', 8, true, true, 'regular'), (8, e2, v_s2, 1, 3, 'A', 8, true, true, 'regular')
  ) x(k, c, sem, att, cr, g, p, pass, cnt, kind);

  insert into auth.users (id, email, aud, role) values (ou, 'qa-grad-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-grad-m@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-grad-g@example.com', 'authenticated', 'authenticated'), (sau, 'qa-grad-sa@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Grad Office', 'qa-grad-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Meridian Office', 'qa-grad-m@example.com', 'office') returning id into v_m;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA School Office', 'qa-grad-g@example.com', 'office') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Grad Office', 14, v_o), (mu, 'staff', 'QA Meridian Office', 11, v_m), (gu, 'staff', 'QA School Office', 8, v_g);
  insert into public.profile (id, role, full_name, school_id, student_id) values (sau, 'student', 'QA Grad A', 14, s[1]);

  -- the office sets the rules and the batch
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.grad_admin() then raise exception 'FAIL office is not a graduation admin'; end if;
  insert into public.graduation_rule (programme_id, degree_title, total_credits, min_cgpa, no_backlogs, core_mandatory) values (v_prog, 'Bachelor of QA', 21, 6, true, true);
  insert into public.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Core', 'kinds', '{core}', 16), (v_prog, 'Elective', 'kinds', '{elective}', 3);
  insert into public.graduation_rule_category (programme_id, name, match, min_credits) values (v_prog, 'Open elective', 'open', 2);
  insert into public.graduation_rule_extra (programme_id, label) values (v_prog, 'Internship') returning id into v_ext;
  insert into public.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, 'QA batch') returning id into v_batch;
  ok := false; begin insert into public.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Bad', 'kinds', '{mooc}', 1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a category accepted an unknown course type'; end if;

  select count(*) into n from public.degree_audit(v_batch);
  if n <> 8 then raise exception 'FAIL batch has % students, expected 8', n; end if;
  -- before the internship is recorded nobody is eligible
  if exists (select 1 from public.degree_audit(v_batch) where eligible) then raise exception 'FAIL eligible before the internship was recorded'; end if;
  select * into r from public.degree_audit(v_batch) where student_id = s[1];
  if r.reasons <> array['1 condition not met'] or r.credits_earned <> 21 or r.cgpa <> 8 or r.backlogs <> 0 then raise exception 'FAIL A before internship: % % % %', r.reasons, r.credits_earned, r.cgpa, r.backlogs; end if;
  perform public.set_grad_extra(v_ext, s, true, 'Summer internship done');

  -- A eligible
  select * into r from public.degree_audit(v_batch) where student_id = s[1];
  if not r.eligible or r.degree_title <> 'Bachelor of QA' then raise exception 'FAIL A not eligible: %', r.reasons; end if;
  -- B: failed then passed at the supplementary: no backlog, eligible, CGPA uses the pass (6) not the fail
  select * into r from public.degree_audit(v_batch) where student_id = s[2];
  if not r.eligible or r.backlogs <> 0 or r.credits_earned <> 21 then raise exception 'FAIL B: % backlogs % credits %', r.reasons, r.backlogs, r.credits_earned; end if;
  if r.cgpa <> round((4*6 + 4*8 + 4*8 + 4*8 + 3*8 + 2*8) / 21.0, 2) then raise exception 'FAIL B cgpa %', r.cgpa; end if;
  -- C: backlog, compulsory course missing, credits short, core category short
  select * into r from public.degree_audit(v_batch) where student_id = s[3];
  if r.eligible or r.backlogs <> 1 or r.credits_earned <> 17 or jsonb_array_length(r.missing_courses) <> 1 or r.missing_courses -> 0 ->> 'code' <> 'QGC2'
     or not ('1 active backlog' = any(r.reasons)) or not ('Core credits 12.0 of 16.0' = any(r.reasons)) then raise exception 'FAIL C: % %', r.reasons, r.missing_courses; end if;
  -- D: improvement counted once with the better grade
  select * into r from public.degree_audit(v_batch) where student_id = s[4];
  if not r.eligible or r.credits_earned <> 21 or r.cgpa <> round((4*8 + 4*8 + 4*10 + 4*8 + 3*8 + 2*8) / 21.0, 2) then raise exception 'FAIL D: % % %', r.reasons, r.credits_earned, r.cgpa; end if;
  -- E: CGPA below the minimum only
  select * into r from public.degree_audit(v_batch) where student_id = s[5];
  if r.eligible or r.reasons <> array['CGPA 5.00, needs 6.00'] then raise exception 'FAIL E: %', r.reasons; end if;
  -- F: elective category short and credits short
  select * into r from public.degree_audit(v_batch) where student_id = s[6];
  if r.eligible or not ('Elective credits 0 of 3.0' = any(r.reasons)) or r.credits_earned <> 18 then raise exception 'FAIL F: % %', r.reasons, r.credits_earned; end if;
  -- G: withdrawn compulsory course = backlog + missing
  select * into r from public.degree_audit(v_batch) where student_id = s[7];
  if r.eligible or r.backlogs <> 1 or jsonb_array_length(r.missing_courses) <> 1 then raise exception 'FAIL G: % %', r.reasons, r.backlogs; end if;
  -- H: open elective short although total credits are enough (22)
  select * into r from public.degree_audit(v_batch) where student_id = s[8];
  if r.eligible or r.credits_earned <> 22 or r.reasons <> array['Open elective credits 0 of 2.0'] then raise exception 'FAIL H: % %', r.reasons, r.credits_earned; end if;
  select count(*) into n from public.degree_audit(v_batch) where eligible;
  if n <> 3 then raise exception 'FAIL % eligible, expected 3 (A, B, D)', n; end if;

  -- the same numbers as the existing standing and backlog screens
  for i in 1..8 loop
    select * into r from public.degree_audit(v_batch) where student_id = s[i];
    select * into st from public.student_standing(s[i]);
    select count(*) into blc from public.student_backlogs(s[i]);
    if r.cgpa is distinct from st.cgpa or r.credits_earned <> st.credits_earned or r.backlogs <> blc then
      raise exception 'FAIL student % differs from standing: audit % % %, standing % % backlogs %', i, r.cgpa, r.credits_earned, r.backlogs, st.cgpa, st.credits_earned, blc;
    end if;
  end loop;
  -- a condition switched off again makes A not eligible
  perform public.set_grad_extra(v_ext, array[s[1]], false, null);
  if (select eligible from public.degree_audit(v_batch) where student_id = s[1]) then raise exception 'FAIL A eligible after the condition was unset'; end if;
  perform public.set_grad_extra(v_ext, array[s[1]], true, null);
  -- a student of another institution can't be ticked
  ok := false; begin perform public.set_grad_extra(v_ext, array[(select id from public.student where school_id = 11 limit 1)], true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ticked a condition for another campus''s student'; end if;
  reset role;

  -- the student: own audit only, no batch list, no writes
  perform set_config('request.jwt.claims', json_build_object('sub', sau, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.student_degree_audit(s[1]); if n <> 1 then raise exception 'FAIL student does not see own audit'; end if;
  select count(*) into n from public.student_degree_audit(s[2]); if n <> 0 then raise exception 'FAIL student sees another student''s audit'; end if;
  if public.my_graduation_batch(s[1]) is distinct from v_batch then raise exception 'FAIL student batch lookup'; end if;
  ok := false; begin perform * from public.degree_audit(v_batch); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student read the batch audit'; end if;
  select count(*) into n from public.graduation_extra_status where student_id <> s[1]; if n <> 0 then raise exception 'FAIL student sees others'' conditions'; end if;
  ok := false; begin insert into public.graduation_rule_extra (programme_id, label) values (v_prog, 'Student wrote'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student wrote a rule'; end if;
  ok := false; begin perform public.set_grad_extra(v_ext, array[s[1]], true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student ticked a condition'; end if;
  reset role;

  -- another campus: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform * from public.degree_audit(v_batch); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another campus read the batch'; end if;
  select count(*) into n from public.graduation_rule where programme_id = v_prog; if n <> 0 then raise exception 'FAIL another campus reads the rules'; end if;
  select count(*) into n from public.student_degree_audit(s[1]); if n <> 0 then raise exception 'FAIL another campus reads a student audit'; end if;
  ok := false; begin insert into public.graduation_rule (school_id, programme_id, total_credits) values (14, v_prog, 1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another campus wrote a rule here'; end if;
  reset role;

  -- a school: no graduation
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.grad_admin() or app.grad_reader() then raise exception 'FAIL a school office runs graduation'; end if;
  reset role;
  raise notice 'test-0480 OK';
end $$;
rollback;
