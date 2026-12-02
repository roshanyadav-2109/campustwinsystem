-- Self-test for 0630 (semester line follows a later pass). Rolled-back dry run on the Westbridge sample results; raises on failure.
do $$
declare v_school bigint; v_stu bigint; v_sem bigint; v_course bigint; sr exam.semester_result; v_cgpa0 numeric;
begin
  -- a first-attempt fail with no later attempt
  select f.school_id, f.student_id, f.semester_id, f.course_id into v_school, v_stu, v_sem, v_course
    from exam.course_result f join public.school s on s.id = f.school_id and s.is_sample
   where f.attempt = 1 and not f.passed and f.grade <> 'W'
     and not exists (select 1 from exam.course_result x where x.student_id = f.student_id and x.course_id = f.course_id and x.attempt > 1) limit 1;
  if v_stu is null then raise exception 'FAIL setup: no failed sample result'; end if;
  -- publishing writes the line (as publish_semester_results does): the trigger agrees with first-attempt figures
  insert into exam.semester_result (school_id, semester_id, student_id, credits_registered, credits_earned, sgpa, backlogs)
  values (v_school, v_sem, v_stu, 99, 99, 5, 99)
  on conflict (semester_id, student_id) do update set credits_earned = 99, backlogs = 99;
  select * into sr from exam.semester_result where semester_id = v_sem and student_id = v_stu;
  if sr.backlogs < 1 then raise exception 'FAIL first-attempt fail not counted as backlog: %', sr.backlogs; end if;
  if sr.credits_earned = 99 then raise exception 'FAIL credits not worked out'; end if;
  perform public.refresh_cgpa(array[v_stu]);
  select cgpa into v_cgpa0 from exam.semester_result where semester_id = v_sem and student_id = v_stu;
  -- a supplementary pass (as publish_supplementary inserts it)
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, kind, counts)
  select school_id, semester_id, student_id, course_id, 2, credits, cia, cia_max, ese, ese_max, 55, 'B', 6, true, 'supplementary', true
    from exam.course_result where student_id = v_stu and course_id = v_course and attempt = 1;
  select * into sr from exam.semester_result where semester_id = v_sem and student_id = v_stu;
  if sr.backlogs <> (select count(*) from exam.course_result f where f.student_id = v_stu and f.semester_id = v_sem and f.attempt = 1 and f.grade <> 'W'
                      and not exists (select 1 from exam.course_result x where x.student_id = v_stu and x.course_id = f.course_id and x.passed)) then
    raise exception 'FAIL backlogs not refreshed: %', sr.backlogs;
  end if;
  if sr.credits_earned < (select credits from exam.course_result where student_id = v_stu and course_id = v_course and attempt = 1) then
    raise exception 'FAIL credits earned not refreshed: %', sr.credits_earned;
  end if;
  if sr.cgpa is not distinct from v_cgpa0 then raise exception 'FAIL CGPA not refreshed (%)', sr.cgpa; end if;
  -- a correction to fail again puts the backlog back
  update exam.course_result set passed = false, grade = 'F', point = 0 where student_id = v_stu and course_id = v_course and attempt = 2;
  select * into sr from exam.semester_result where semester_id = v_sem and student_id = v_stu;
  if sr.backlogs < 1 then raise exception 'FAIL corrected fail not counted again'; end if;
  raise notice 'test-0630 OK';
end $$;
