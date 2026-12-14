-- Self-test for 0219 on Meridian (11), current odd semester. Last year a Year 2 CSE student failed CSE101 (semester 1).
-- Re-registering is refused while the institution has it off, for a passed course, and for a course in a
-- supplementary exam; once on, the student takes CSE101 again with a Year 1 section (on its roster and marks sheet),
-- and a supplementary exam can no longer take it. Another student withdraws from CSE201 (core: only through the office).
-- Publishing the section: the withdrawal is graded W (no credit, not a backlog) and does not hold anyone back; the
-- course taken again is published as attempt 2 (kind repeat), clears the backlog, stays out of this semester's line,
-- and counts in the CGPA; a revision replaces it without a new attempt. Rolled back.
begin;
do $$ declare u uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); su uuid := gen_random_uuid(); s2u uuid := gen_random_uuid();
  v_coe bigint; v_of bigint; v_sem bigint := 9; v_old_year bigint; v_old bigint; v_type bigint; v_sec2 bigint; v_sec1 bigint;
  k bigint; k2 bigint; c101 bigint; c103 bigint; c105 bigint; c201 bigint; v_sub101 bigint; v_donor bigint; v_supp bigint; v_supp2 bigint; ok boolean; j jsonb; n int;
  v_cr exam.course_result; v_line exam.semester_result; v_exp numeric;
begin
  select course_id into c101 from acad.programme_course where id = 121;
  select course_id into c103 from acad.programme_course where id = 123;
  select course_id into c105 from acad.programme_course where id = 125;
  select course_id into c201 from acad.programme_course where id = 126;
  select id into v_sub101 from public.subject where course_id = c101 and school_id = 11 limit 1;
  select id into v_type from exam.assessment_type where school_id = 11 and code = 'annual';
  -- two Year 2 CSE students of one section, registered this semester
  select e.section_id into v_sec2 from public.student_enrollment e join public.section sec on sec.id = e.section_id
   where sec.class_id = 54 and e.academic_year_id = 10 and e.status = 'active'
     and exists (select 1 from acad.course_registration r where r.student_id = e.student_id and r.semester_id = v_sem and r.programme_course_id = 126 and r.status <> 'dropped')
   group by e.section_id order by count(*) desc limit 1;
  select e.student_id into k from public.student_enrollment e where e.section_id = v_sec2 and e.academic_year_id = 10 and e.status = 'active'
     and exists (select 1 from acad.course_registration r where r.student_id = e.student_id and r.semester_id = v_sem and r.programme_course_id = 126 and r.status <> 'dropped') order by e.student_id limit 1;
  select e.student_id into k2 from public.student_enrollment e where e.section_id = v_sec2 and e.academic_year_id = 10 and e.status = 'active' and e.student_id <> k
     and exists (select 1 from acad.course_registration r where r.student_id = e.student_id and r.semester_id = v_sem and r.programme_course_id = 126 and r.status <> 'dropped') order by e.student_id limit 1;
  if k is null or k2 is null then raise exception 'FAIL no students to test with'; end if;
  update acad.semester_registration set status = 'registered' where semester_id = v_sem and student_id in (k, k2);

  -- last year's odd semester: k failed CSE101, passed CSE103, failed CSE105
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (11, 'QA 2025-26', '2025-04-01', '2026-03-31', false) returning id into v_old_year;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on) values (11, v_old_year, 'odd', '2025-07-01', '2025-11-30') returning id into v_old;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed)
  values (11, v_old, k, c101, 1, 4, 10, 40, 10, 60, 20, 'F', 0, false), (11, v_old, k, c103, 1, 4, 30, 40, 40, 60, 70, 'B', 7, true), (11, v_old, k, c105, 1, 4, 10, 40, 10, 60, 20, 'F', 0, false);
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs) values (11, v_old, k, 1, 12, 4, 2.33, 2.33, 2);

  insert into auth.users (id, email, aud, role) select x, 'qa-wr-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[u, ou, su, s2u]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA CoE', 'qa-wr-coe@example.com', 'subject_teacher') returning id into v_coe;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-wr-o@example.com', 'office') returning id into v_of;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', 'QA CoE', 11, v_coe), (ou, 'staff', 'QA Office', 11, v_of);
  -- 1004: in a college the exam cell is its own office: this office login also holds an exam position
  insert into public.staff_position (school_id, staff_id, title_id)
    select 11, v_of, coalesce((select id from public.position_title where school_id = 11 and access_type = 'exams_staff' order by id limit 1),
                               (select id from public.position_title where school_id = 11 and access_type in ('exams_head', 'exams_deputy') order by id limit 1));
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Repeater', 11, k), (s2u, 'student', 'QA Withdrawer', 11, k2);
  insert into public.staff_position (school_id, staff_id, title_id) select 11, v_coe, id from public.position_title where school_id = 11 and access_type = 'exams_head' and scope_level in ('campus', 'university') limit 1;
  -- CSE105 is in a supplementary exam
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, for_semester_id) values (11, 10, 'QA Supp old', 1, v_type, 'supplementary', v_old) returning id into v_supp;
  insert into exam.supp_registration (school_id, session_id, student_id, course_id, semester_id, attempt) values (11, v_supp, k, c105, v_old, 2);

  -- off: refused
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_repeat_course(v_sem, k, 121); exception when others then ok := sqlerrm like 'This institution does not take%'; end;
  if not ok then raise exception 'FAIL re-registered while switched off'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_course_change_rules(true, false, null, null);
  update public.semester set add_drop_until = null where id = v_sem;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_repeat_course(v_sem, k, 123); exception when others then ok := sqlerrm like '%already passed%'; end;
  if not ok then raise exception 'FAIL re-registered a passed course'; end if;
  ok := false; begin perform public.register_repeat_course(v_sem, k, 125); exception when others then ok := sqlerrm like '%supplementary exam%'; end;
  if not ok then raise exception 'FAIL re-registered a course in a supplementary exam'; end if;
  ok := false; begin perform public.register_repeat_course(v_sem, k, 122); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL re-registered a course with no result (or of the other half)'; end if;
  j := public.course_changes(k, v_sem);
  if not exists (select 1 from jsonb_array_elements(j -> 'options') x where (x ->> 'pc')::bigint = 121 and (x ->> 'this_half')::boolean) then raise exception 'FAIL options: %', j -> 'options'; end if;
  if public.register_repeat_course(v_sem, k, 121) <> 'registered' then raise exception 'FAIL could not re-register'; end if;
  reset role;
  select attend_section_id into v_sec1 from acad.course_registration where semester_id = v_sem and student_id = k and programme_course_id = 121 and is_repeat;
  if v_sec1 is null or not exists (select 1 from public.section where id = v_sec1 and class_id = 53) then raise exception 'FAIL no Year 1 section to attend'; end if;

  -- a supplementary exam cannot take CSE101 now
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, for_semester_id) values (11, 10, 'QA Supp old 2', 1, v_type, 'supplementary', v_old) returning id into v_supp2;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_backlogs(v_supp2, k, c101); exception when others then ok := sqlerrm like '%attended again%'; end;
  if not ok then raise exception 'FAIL supplementary took a course being re-attended'; end if;
  if exists (select 1 from exam.supp_registration where session_id = v_supp2) then raise exception 'FAIL'; end if;
  perform public.register_backlogs(v_supp2);
  if exists (select 1 from exam.supp_registration where session_id = v_supp2 and student_id = k and course_id = c101) then raise exception 'FAIL bulk supplementary took a course being re-attended'; end if;
  -- on the Year 1 roster and marks sheet
  if not exists (select 1 from public.section_repeaters(v_sec1, v_sub101) where student_id = k) then raise exception 'FAIL not on the marks sheet'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.course_roster(v_sub101) where student_id = k) then raise exception 'FAIL not on the lecture roster'; end if;
  -- the marks k earns: those of a Year 1 student who passes CSE101
  select student_id into v_donor from public.compute_course_results(v_sem, v_sec1) where course_id = c101 and status = 'pass' limit 1;
  reset role;
  if v_donor is null then raise exception 'FAIL nobody passes CSE101 in Year 1 to copy marks from'; end if;
  insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, is_absent, is_exempt)
  select 11, m.assessment_id, k, m.marks_obtained, m.is_absent, m.is_exempt from exam.mark m join exam.assessment a on a.id = m.assessment_id
   where m.student_id = v_donor and a.subject_id = v_sub101 and a.section_id = v_sec1 and a.academic_year_id = 10;

  -- withdrawing CSE201 (core)
  update public.semester set add_drop_until = current_date - 1, withdraw_until = current_date + 5 where id = v_sem;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.withdraw_course(v_sem, k2, 126, 'QA health'); exception when others then ok := sqlerrm like 'Core courses%'; end;
  if not ok then raise exception 'FAIL a student withdrew a core course'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.withdraw_course(v_sem, k2, 126, 'QA health reasons') <> 'withdrawn' then raise exception 'FAIL office could not withdraw'; end if;
  if not exists (select 1 from public.course_changes_list(v_sem) where student_id = k2 and kind = 'withdrawn') then raise exception 'FAIL changes list'; end if;
  reset role;

  -- publish the Year 2 section
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.compute_course_results(v_sem, v_sec2) where student_id = k2 and course_id = c201 and (status <> 'withdrawn' or grade <> 'W')) then raise exception 'FAIL compute W'; end if;
  if not exists (select 1 from public.compute_course_results(v_sem, v_sec2) where student_id = k and course_id = c101 and is_repeat and status = 'pass') then raise exception 'FAIL compute repeat'; end if;
  n := public.publish_semester_results(v_sem, v_sec2);
  if n < 2 then raise exception 'FAIL published %', n; end if;
  reset role;
  select * into v_cr from exam.course_result where semester_id = v_sem and student_id = k2 and course_id = c201;
  if v_cr.grade <> 'W' or v_cr.counts or v_cr.passed then raise exception 'FAIL W row: % %', v_cr.grade, v_cr.counts; end if;
  select * into v_cr from exam.course_result where semester_id = v_sem and student_id = k and course_id = c101;
  if v_cr.id is null or v_cr.attempt <> 2 or v_cr.kind <> 'repeat' or not v_cr.passed then raise exception 'FAIL repeat row: % % %', v_cr.attempt, v_cr.kind, v_cr.passed; end if;
  select * into v_line from exam.semester_result where semester_id = v_sem and student_id = k;
  if v_line.id is null or v_line.credits_registered <> (select sum(credits) from exam.course_result where semester_id = v_sem and student_id = k and attempt = 1) then raise exception 'FAIL semester line counted the repeat'; end if;
  if exists (select 1 from exam.semester_result where semester_id = v_sem and student_id = k2 and (backlogs > 0 or credits_registered > 0)) then raise exception 'FAIL W counted in the line'; end if;
  -- CGPA: latest attempts up to now (CSE101 repeat, CSE103, CSE105 fail, this semester's own)
  select round(sum(l.credits * l.point) / nullif(sum(l.credits), 0), 2) into v_exp from (
    select distinct on (cr.course_id) cr.credits, cr.point from exam.course_result cr join public.semester cs on cs.id = cr.semester_id
    where cr.student_id = k and cr.counts order by cr.course_id, cs.starts_on desc, cr.attempt desc) l;
  if v_line.cgpa is distinct from v_exp then raise exception 'FAIL CGPA % expected %', v_line.cgpa, v_exp; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.student_backlogs(k) where course_id = c101) then raise exception 'FAIL backlog not cleared'; end if;
  if not exists (select 1 from public.student_backlogs(k) where course_id = c105) then raise exception 'FAIL other backlog lost'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.semester_backlogs(v_old) where student_id = k and course_id = c101) then raise exception 'FAIL old semester still lists the cleared backlog'; end if;
  if exists (select 1 from public.semester_backlogs(v_sem) where student_id = k2) then raise exception 'FAIL W listed as a backlog'; end if;
  -- a revision replaces the repeat result without a new attempt
  perform public.publish_semester_results(v_sem, v_sec2, 'QA recheck');
  reset role;
  if (select count(*) from exam.course_result where student_id = k and course_id = c101 and kind = 'repeat') <> 1
     or (select attempt from exam.course_result where student_id = k and course_id = c101 and kind = 'repeat') <> 2 then raise exception 'FAIL revision duplicated the repeat'; end if;
  raise notice 'withdraw and redo ok';
end $$;
rollback;
