-- Self-test for 0940 (lateral entry and credit transfer) on Westbridge North (14, a university campus), Meridian (11) and Greenfield (8, a school). Rolled back.
--  * a lateral entrant (joined in semester 3) who passed every later course and the bridge course comes out COMPLETE;
--  * without the bridge course they are not; the bridge course's credits and grade never count;
--  * a fixed exemption replaces the automatic one; a regular student with the same results is still short;
--  * a transfer student's mapped courses count as passed (categories too); unmapped credits add to the total only;
--  * only graduation admins write; a student reads only their own; another campus and a school can't.
begin;
do $t$ declare ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); su uuid := gen_random_uuid();
  v_o bigint; v_m bigint; v_g bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_s1 bigint; v_batch bigint;
  c1 bigint; c2 bigint; c3 bigint; c4 bigint; e1 bigint; e2 bigint; b1 bigint;
  s bigint[] := '{}'; v bigint; i int; rec record; n int; ok boolean; j jsonb;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  if v_s1 is null then raise exception 'SETUP no semester at 14'; end if;
  insert into public.programme (school_id, code, name, years, semesters, eval_scheme_id) values (14, 'QLAT', 'QA Lateral Programme', 2, 4, (select eval_scheme_id from public.programme where id = 1)) returning id into v_prog;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QLC1', 'QA L Core 1', 'core', 4) returning id into c1;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QLC2', 'QA L Core 2', 'core', 4) returning id into c2;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QLC3', 'QA L Core 3', 'core', 4) returning id into c3;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QLC4', 'QA L Core 4', 'core', 4) returning id into c4;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QLE1', 'QA L Elective 1', 'elective', 3) returning id into e1;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QLE2', 'QA L Elective 2', 'elective', 2) returning id into e2;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QLB1', 'QA Bridge Maths', 'core', 2) returning id into b1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1), (14, v_prog, c2, 2), (14, v_prog, c3, 3), (14, v_prog, c4, 4);
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (14, v_prog, e1, 2, 'E'), (14, v_prog, e2, 2, 'E');
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Lat Year 2', 96, 'senior', v_prog, 2) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'Q') returning id into v_sec;
  -- L1 lateral with bridge passed, L2 lateral without bridge, R regular with the same results, T transfer
  for i in 1..4 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'QL-' || i, 'QA Lat ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  select 14, v_s1, s[x.k], x.c, 1, x.cr, x.g, x.p, x.pass, true, 'regular', now() from (values
    (1, c3, 4, 'A', 8, true), (1, c4, 4, 'A', 8, true), (1, b1, 2, 'O', 10, true),
    (2, c3, 4, 'A', 8, true), (2, c4, 4, 'A', 8, true),
    (3, c3, 4, 'A', 8, true), (3, c4, 4, 'A', 8, true),
    (4, c3, 4, 'A', 8, true), (4, c4, 4, 'A', 8, true)) x(k, c, cr, g, p, pass);

  insert into auth.users (id, email, aud, role) values (ou, 'qa-lat-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-lat-m@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-lat-g@example.com', 'authenticated', 'authenticated'), (su, 'qa-lat-s@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Lat Office', 'qa-lat-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Lat Meridian', 'qa-lat-m@example.com', 'office') returning id into v_m;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Lat School', 'qa-lat-g@example.com', 'office') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Lat Office', 14, v_o), (mu, 'staff', 'QA Lat Meridian', 11, v_m), (gu, 'staff', 'QA Lat School', 8, v_g);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Lat A', 14, s[1]);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into acad.graduation_rule (programme_id, degree_title, total_credits, min_cgpa, no_backlogs, core_mandatory) values (v_prog, 'QA Lateral Degree', 19, 5, true, true);
  insert into acad.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Core', 'kinds', '{core}', 16), (v_prog, 'Elective', 'kinds', '{elective}', 3);
  insert into acad.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, 'QA lateral batch') returning id into v_batch;

  -- before anyone is marked: everyone short (the old wrong result for lateral entrants)
  if exists (select 1 from public.degree_audit(v_batch) where eligible) then raise exception 'FAIL 0940 A0: eligible before marking'; end if;

  -- mark L1, L2 lateral from semester 3; T transfer; a bad row and an unknown admission no are reported, not saved
  j := public.set_student_entries(jsonb_build_array(
    jsonb_build_object('admission_no', 'QL-1', 'kind', 'lateral', 'entry_semester', '3', 'came_from', 'Diploma, QA Polytechnic'),
    jsonb_build_object('admission_no', 'QL-2', 'kind', 'lateral', 'entry_semester', 3),
    jsonb_build_object('admission_no', 'QL-4', 'kind', 'transfer', 'entry_semester', 3),
    jsonb_build_object('admission_no', 'QL-3', 'kind', 'lateral', 'entry_semester', 1),
    jsonb_build_object('admission_no', 'NOPE', 'kind', 'lateral', 'entry_semester', 3)));
  if (j ->> 'saved')::int <> 3 or jsonb_array_length(j -> 'errors') <> 2 then raise exception 'FAIL 0940 A1: %', j; end if;
  perform public.set_bridge_course(v_prog, b1, true);
  ok := false; begin perform public.set_bridge_course(v_prog, c1, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0940 A2: a programme course became a bridge course'; end if;
  if public.lateral_auto_credits(v_prog, 3) <> 11 then raise exception 'FAIL 0940 A3: automatic exemption %', public.lateral_auto_credits(v_prog, 3); end if;

  -- L1: semesters 1-2 exempt (C1 4 + C2 4 + elective group 3 = 11) + 8 earned = 19, bridge passed: COMPLETE; CGPA only from C3, C4
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if not rec.eligible or rec.credits_earned <> 19 or rec.cgpa <> 8 or rec.backlogs <> 0 then raise exception 'FAIL 0940 B1: % % % %', rec.reasons, rec.credits_earned, rec.cgpa, rec.backlogs; end if;
  if not exists (select 1 from jsonb_array_elements(rec.categories) c where c ->> 'match' = 'entry' and (c ->> 'earned')::numeric = 11) then raise exception 'FAIL 0940 B2: no exemption line %', rec.categories; end if;
  if exists (select 1 from jsonb_array_elements(rec.categories) c where c ->> 'match' = 'kinds' and (c ->> 'earned')::numeric < (c ->> 'required')::numeric) then raise exception 'FAIL 0940 B3: category short %', rec.categories; end if;
  -- L2: same, but the bridge course is missing
  select * into rec from public.degree_audit(v_batch) where student_id = s[2];
  if rec.eligible or rec.reasons <> array['1 compulsory course not passed'] or rec.missing_courses -> 0 ->> 'code' <> 'QLB1' or rec.credits_earned <> 19 then
    raise exception 'FAIL 0940 B4: % % %', rec.reasons, rec.missing_courses, rec.credits_earned; end if;
  -- R: regular student, same results, still short
  select * into rec from public.degree_audit(v_batch) where student_id = s[3];
  if rec.eligible or rec.credits_earned <> 8 or jsonb_array_length(rec.missing_courses) <> 2 then raise exception 'FAIL 0940 B5: % %', rec.reasons, rec.credits_earned; end if;

  -- a fixed exemption of 12 for semester-3 entrants replaces the automatic 11
  perform public.save_lateral_rule(v_prog, 3, 12);
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if not rec.eligible or rec.credits_earned <> 20 then raise exception 'FAIL 0940 C1: % %', rec.reasons, rec.credits_earned; end if;
  perform public.save_lateral_rule(v_prog, 3, null);
  if (select credits_earned from public.degree_audit(v_batch) where student_id = s[1]) <> 19 then raise exception 'FAIL 0940 C2: back to automatic'; end if;

  -- T: transfer, nothing brought yet: short; then C1, C2 as equivalents and an unmatched 3-credit course: total 19, elective category short
  select * into rec from public.degree_audit(v_batch) where student_id = s[4];
  if rec.eligible or rec.credits_earned <> 8 then raise exception 'FAIL 0940 D1: % %', rec.reasons, rec.credits_earned; end if;
  perform public.add_credit_transfer('QL-4', 'Engineering Maths I', 4, c1, 'A', 'QA Other University');
  perform public.add_credit_transfer('QL-4', 'Programming', 4, c2, 'B', 'QA Other University');
  v := public.add_credit_transfer('QL-4', 'Ethics', 3, null, 'A', 'QA Other University');
  select * into rec from public.degree_audit(v_batch) where student_id = s[4];
  if rec.eligible or rec.credits_earned <> 19 or rec.reasons <> array['Elective credits 0 of 3.0'] then raise exception 'FAIL 0940 D2: % %', rec.reasons, rec.credits_earned; end if;
  perform public.remove_credit_transfer(v);
  perform public.add_credit_transfer('QL-4', 'Data Science', 3, e1, 'A', 'QA Other University');
  select * into rec from public.degree_audit(v_batch) where student_id = s[4];
  if not rec.eligible or rec.credits_earned <> 19 then raise exception 'FAIL 0940 D3: % %', rec.reasons, rec.credits_earned; end if;
  -- back to regular
  perform public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'QL-2', 'kind', 'regular')));
  if exists (select 1 from acad.student_entry where student_id = s[2]) then raise exception 'FAIL 0940 D4: not back to regular'; end if;
  ok := false; begin insert into acad.student_entry (student_id, school_id, kind, entry_semester) values (s[3], 14, 'lateral', 3); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0940 D5: a direct write went through'; end if;
  reset role;

  -- the student: own entry and audit only; no writes
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from acad.student_entry; if n <> 1 then raise exception 'FAIL 0940 E1: student sees % entries', n; end if;
  if not (select eligible from public.student_degree_audit(s[1])) then raise exception 'FAIL 0940 E2: own audit not complete'; end if;
  ok := false; begin perform public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'QL-3', 'kind', 'lateral', 'entry_semester', 3))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0940 E3: a student marked lateral entry'; end if;
  reset role;

  -- another campus sees nothing, can't change this programme
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from acad.student_entry; if n <> 0 then raise exception 'FAIL 0940 F1: another campus sees entries'; end if;
  ok := false; begin perform public.save_lateral_rule(v_prog, 3, 1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0940 F2: another campus changed a rule'; end if;
  reset role;
  if (select exempt_credits from acad.lateral_rule where programme_id = v_prog and entry_semester = 3) is not null then raise exception 'FAIL 0940 F3: rule changed by another campus'; end if;
  -- a school can't
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'X', 'kind', 'lateral', 'entry_semester', 3))); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0940 F4: a school marked lateral entry'; end if;
  reset role;
  -- internal helpers closed
  if has_function_privilege('authenticated', 'app.entry_credit_rows(bigint[])', 'execute') or has_function_privilege('anon', 'app.entry_bridge_rows(bigint[])', 'execute')
     or has_function_privilege('authenticated', 'app.entry_guard()', 'execute') or has_function_privilege('anon', 'public.set_student_entries(jsonb)', 'execute') then
    raise exception 'FAIL 0940 G1: internal function open'; end if;
  raise notice 'test-0940 OK';
end $t$;
rollback;
