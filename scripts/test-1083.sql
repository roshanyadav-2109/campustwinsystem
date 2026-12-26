-- Self-test for 1083 (relative grading). Rolled back.
begin;
do $$
declare u record; x record; v_sem bigint; v_sec bigint; v_course bigint; v_sch bigint; n int; mins numeric[]; before jsonb; after_ jsonb; m jsonb; o uuid; tried int := 0; top record; v_pass numeric; ok boolean := false; v_title bigint;
begin
  for u in select distinct m1.user_id, st.school_id from public.person_membership m1 join public.staff st on st.id = m1.staff_id where m1.user_id is not null and public.is_higher_ed(st.school_id) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() is distinct from u.school_id or not exists (select 1 from exam.course_result z where z.school_id = u.school_id) then continue; end if;
    if not coalesce(app.is_exams_lead(), false) then -- the post of exam head, for this test only
      insert into public.position_title (school_id, name, access_type, scope_level, sort, active) values (u.school_id, 'Self-test ' || u.user_id, 'exams_head', 'campus', 999, true) returning id into v_title;
      insert into public.staff_position (school_id, title_id, staff_id, starts_on, acting) values (u.school_id, v_title, app.my_staff_id(), current_date - 1, false);
    end if;
    if not coalesce(app.is_exams_lead(), false) or not coalesce(app.can_publish_results(), false) or not coalesce(app.not_device(), false) then continue; end if;
    -- a section and course of this year with registrations; every student gets marks, spread out
    for x in select s.id as semester_id, e.section_id, pc.course_id, sb.id as subject_id, p.eval_scheme_id as sch, s.academic_year_id as yr, (case s.kind when 'odd' then 1 else 2 end)::smallint as term
        from acad.course_registration r join public.semester s on s.id = r.semester_id and s.kind in ('odd', 'even') and s.school_id = u.school_id
        join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id
        join acad.programme_course pc on pc.id = r.programme_course_id join public.programme p on p.id = pc.programme_id
        join public.subject sb on sb.course_id = pc.course_id and sb.school_id = u.school_id
       where r.status not in ('dropped', 'withdrawn') and not r.is_repeat and exists (select 1 from exam.eval_component ec where ec.scheme_id = p.eval_scheme_id)
         and not exists (select 1 from exam.course_result z where z.semester_id = s.id and z.course_id = pc.course_id)
         and not exists (select 1 from exam.cia_signoff c where c.section_id = e.section_id and c.semester_id = s.id)
         and 1 = (select count(distinct e2.section_id) from acad.course_registration r2 join acad.programme_course p2 on p2.id = r2.programme_course_id and p2.course_id = pc.course_id
                    join public.student_enrollment e2 on e2.student_id = r2.student_id and e2.academic_year_id = s.academic_year_id where r2.semester_id = s.id)
       group by 1, 2, 3, 4, 5, 6, 7 having count(*) >= 5 limit 1 loop
      insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks)
        select u.school_id, c.assessment_type_id, x.subject_id, x.section_id, x.yr, x.term, 'Self-test 1083', current_date, 100 from (select distinct assessment_type_id from exam.eval_component where scheme_id = x.sch) c;
      insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, is_absent, is_exempt)
        select u.school_id, a.id, q.sid, a.max_marks * least(0.45 + 0.05 * q.i, 0.98), false, false from exam.assessment a
          cross join (select r.student_id sid, row_number() over (order by r.student_id) i from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id and pc.course_id = x.course_id
                       join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = x.yr and e.section_id = x.section_id where r.semester_id = x.semester_id and r.status not in ('dropped', 'withdrawn')) q
         where a.subject_id in (select id from public.subject where course_id = x.course_id) and a.section_id = x.section_id and a.academic_year_id = x.yr and a.term = x.term
        on conflict (assessment_id, student_id) do nothing;
      if (select count(*) from public.compute_course_results(x.semester_id, x.section_id) c where c.course_id = x.course_id and c.status = 'pass') >= 4 then
        v_sem := x.semester_id; v_sec := x.section_id; v_course := x.course_id; ok := true; end if;
    end loop;
    exit when ok;
  end loop;
  if not ok then raise exception 'SKIP: no complete results to test with'; end if;
  select p.eval_scheme_id into v_sch from public.section sec join public.class c on c.id = sec.class_id join public.programme p on p.id = c.programme_id where sec.id = v_sec;
  select es.pass_percent into v_pass from exam.eval_scheme es where es.id = v_sch;
  select jsonb_object_agg(c.student_id, c.grade || c.point || c.status) into before from public.compute_course_results(v_sem, v_sec) c where c.course_id = v_course;
  begin perform public.relative_fix(v_sem, v_course, v_sch, array[1]::numeric[]); raise exception 'FAIL: fixed for a scheme with fixed grades';
  exception when others then if sqlerrm not like 'This course has fixed grades%' then raise; end if; end;
  update exam.eval_scheme set relative_since = (select ends_on from public.semester where id = v_sem) where id = v_sch;
  if not exists (select 1 from public.compute_course_results(v_sem, v_sec) c where c.course_id = v_course and c.status = 'no_cut' and c.grade is null) then raise exception 'FAIL: a grade without cut-offs'; end if;
  if not exists (select 1 from public.relative_courses(v_sem) r where r.course_id = v_course and r.fixed_at is null) then raise exception 'FAIL: the course is not listed'; end if;
  m := public.relative_marks(v_sem, v_course, v_sch);
  if jsonb_array_length(m -> 'percents') < 4 then raise exception 'FAIL: no marks: %', m; end if;
  n := jsonb_array_length(m -> 'grades');
  select array_agg(case when i = n then v_pass else round(v_pass + (100 - v_pass) * (n - i) / (n * 4.0), 2) end order by i) into mins from generate_series(1, n) i;
  begin perform public.relative_fix(v_sem, v_course, v_sch, array(select unnest(mins) order by 1), 'x'); raise exception 'FAIL: wrong order taken';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.relative_fix(v_sem, v_course, v_sch, mins, 'Self-test');
  if exists (select 1 from public.compute_course_results(v_sem, v_sec) c where c.course_id = v_course and c.status = 'no_cut') then raise exception 'FAIL: still no grade'; end if;
  select c.* into top from public.compute_course_results(v_sem, v_sec) c where c.course_id = v_course and c.status = 'pass' order by c.percent desc limit 1;
  if top.grade is distinct from (select g.grade from exam.relative_cut rc cross join lateral jsonb_to_recordset(rc.cuts) g(grade text, min numeric) where rc.semester_id = v_sem and rc.course_id = v_course and rc.scheme_id = v_sch and g.min <= top.percent order by g.min desc limit 1) then raise exception 'FAIL: wrong grade %', top; end if;
  -- the stored result follows, through the trigger, even when written with the fixed grade; a fail stays a fail
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, counts)
    values (u.school_id, v_sem, top.student_id, v_course, 1, 4, top.cia, top.cia_max, top.ese, top.ese_max, top.percent, 'P', 4, true, true);
  if (select grade from exam.course_result where semester_id = v_sem and course_id = v_course and student_id = top.student_id) is distinct from top.grade then raise exception 'FAIL: the stored grade does not follow the cut-offs'; end if;
  update exam.course_result set percent = 10, grade = 'F', point = 0, passed = false where semester_id = v_sem and course_id = v_course and student_id = top.student_id;
  if (select grade from exam.course_result where semester_id = v_sem and course_id = v_course and student_id = top.student_id) <> 'F' then raise exception 'FAIL: a fail got a grade'; end if;
  begin perform public.relative_fix(v_sem, v_course, v_sch, mins); raise exception 'FAIL: changed after publishing without a reason';
  exception when others then if sqlerrm not like 'Results of this course are published%' then raise; end if; end;
  delete from exam.course_result where semester_id = v_sem and course_id = v_course and student_id = top.student_id;
  -- back to fixed grades: another course and the pass and fail lists are as before
  delete from exam.relative_cut where semester_id = v_sem; update exam.eval_scheme set relative_since = null where id = v_sch;
  select jsonb_object_agg(c.student_id, c.grade || c.point || c.status) into after_ from public.compute_course_results(v_sem, v_sec) c where c.course_id = v_course;
  if before is distinct from after_ then raise exception 'FAIL: fixed grading changed'; end if;
  update exam.eval_scheme set relative_since = (select ends_on from public.semester where id = v_sem) where id = v_sch;
  perform public.relative_set(v_sch, false);
  if exists (select 1 from exam.eval_scheme where id = v_sch and relative_since is not null) then raise exception 'FAIL: not switched off'; end if;
  perform public.relative_set(v_sch, true);
  if not exists (select 1 from exam.eval_scheme where id = v_sch and relative_since is not null) then raise exception 'FAIL: not switched on'; end if;
  for o in (select m1.user_id from public.person_membership m1 where m1.user_id is not null and m1.student_id is not null limit 1)
    union all (select m1.user_id from public.person_membership m1 join public.staff s on s.id = m1.staff_id where m1.user_id is not null and s.school_id <> u.school_id limit 2)
    union all (select m1.user_id from public.person_membership m1 join public.staff s on s.id = m1.staff_id join public.teacher_allotment ta on ta.staff_id = s.id where m1.user_id is not null and s.school_id = u.school_id limit 1) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() = u.school_id and coalesce(app.is_exams(), false) then continue; end if;
    begin perform public.relative_fix(v_sem, v_course, v_sch, mins, 'x'); raise exception 'FAIL: an outsider fixed cut-offs';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.relative_marks(v_sem, v_course, v_sch); raise exception 'FAIL: an outsider read marks';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.relative_set(v_sch, false); raise exception 'FAIL: an outsider changed the grading';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    tried := tried + 1;
  end loop;
  if tried < 2 then raise exception 'FAIL: only % outsiders tried', tried; end if;
  raise notice 'test-1083 OK: course %, % students, % outsiders refused', v_course, jsonb_array_length(m -> 'percents'), tried;
end $$;
rollback;
