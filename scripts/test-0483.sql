-- Self-test for 0483 on Westbridge North (14). Rolled back.
--  * approved MOOC (external) credits count in the total and the MOOC category; pending ones do not;
--  * an open elective offered into the programme counts as open, not under its course type.
begin;
do $$ declare ou uuid := gen_random_uuid(); v_o bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_s1 bigint; v_batch bigint;
  c1 bigint; oe bigint; v bigint; r record;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  insert into public.programme (school_id, code, name, years, semesters) values (14, 'QMOOC', 'QA MOOC Programme', 1, 2) returning id into v_prog;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QMC1', 'QA MOOC Core', 'core', 4) returning id into c1;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QMOE', 'QA Offered Open Elective', 'elective', 3) returning id into oe;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1);
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, open_elective) values (14, v_prog, oe, 1, 'OE', true);
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA MOOC Year 1', 93, 'senior', v_prog, 1) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'M') returning id into v_sec;
  insert into public.student (school_id, admission_no, full_name, status) values (14, 'QM-1', 'QA MOOC 1', 'active') returning id into v;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, 1, 'active');
  insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed)
  values (14, v_s1, v, c1, 1, 4, 'A', 8, true), (14, v_s1, v, oe, 1, 3, 'A', 8, true);
  insert into public.external_credit (school_id, student_id, platform, course_name, credits, completed_on, status) values
    (14, v, 'NPTEL', 'QA approved MOOC', 2, current_date - 10, 'approved'), (14, v, 'SWAYAM', 'QA pending MOOC', 3, current_date - 5, 'pending');
  insert into auth.users (id, email, aud, role) values (ou, 'qa-mooc-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA MOOC Office', 'qa-mooc-o@example.com', 'office') returning id into v_o;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA MOOC Office', 14, v_o);
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into public.graduation_rule (programme_id, total_credits, core_mandatory) values (v_prog, 9, true);
  insert into public.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Core', 'kinds', '{core}', 4), (v_prog, 'Elective', 'kinds', '{elective}', 0);
  insert into public.graduation_rule_category (programme_id, name, match, min_credits) values (v_prog, 'Open elective', 'open', 3), (v_prog, 'MOOC', 'mooc', 2);
  insert into public.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, 'QA mooc batch') returning id into v_batch;
  select * into r from public.degree_audit(v_batch);
  if not r.eligible or r.credits_earned <> 9 then raise exception 'FAIL MOOC audit: % credits %', r.reasons, r.credits_earned; end if;
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(r.categories) c where c ->> 'name' = 'MOOC') <> 2 then raise exception 'FAIL MOOC category: %', r.categories; end if;
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(r.categories) c where c ->> 'name' = 'Open elective') <> 3 then raise exception 'FAIL open category: %', r.categories; end if;
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(r.categories) c where c ->> 'name' = 'Elective') <> 0 then raise exception 'FAIL the open elective counted by type: %', r.categories; end if;
  if r.credits_earned <> (select total from public.student_credit_summary(v)) then raise exception 'FAIL differs from the CBCS credit total'; end if;
  reset role;
  raise notice 'test-0483 OK';
end $$;
rollback;
