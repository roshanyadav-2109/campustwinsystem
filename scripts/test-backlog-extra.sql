-- Self-test for the 0220 cases the first backlog test left out, and 0230, on Meridian (11), current odd semester.
-- A Year 2 CSE student failed three semester-1 courses last year.
--   * Seats: a repeater in a course with its own backlog class takes no elective seat (app.takes_seat, seats_used);
--     with juniors, the same registration does take one.
--   * Two backlog classes: once one is marked at 18:00 for the student, the other cannot be marked in the same hour.
--   * Hall ticket papers: a repeater with juniors sees the junior class's paper in a published exam (my_repeat_papers);
--     a classmate does not, and staff of another institution see nothing.
-- Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); su uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); cu uuid := gen_random_uuid();
  v_of bigint; v_t bigint; v_x bigint; v_sem bigint := 9; v_old_year bigint; v_old bigint; v_type bigint; v_sec2 bigint; v_prog bigint; v_no smallint;
  k bigint; k2 bigint; pc1 bigint := 121; pc2 bigint; pc3 bigint; c1 bigint; c2 bigint; c3 bigint; b1 bigint; b2 bigint; v_sess bigint; v_paper bigint; v_cls bigint; v_sub3 bigint;
  v_row acad.course_registration; ok boolean; t text; n0 int; n1 int;
begin
  -- keep the semester around today (it may have ended since the demo data was made); rolled back
  update public.semester set ends_on = greatest(ends_on, (now() at time zone 'Asia/Kolkata')::date + 1) where id = v_sem;
  update public.semester set starts_on = greatest(starts_on, (now() at time zone 'Asia/Kolkata')::date + 2), ends_on = greatest(ends_on, (now() at time zone 'Asia/Kolkata')::date + 120)
   where school_id = 11 and id <> v_sem and academic_year_id = (select academic_year_id from public.semester where id = v_sem) and starts_on > (select starts_on from public.semester where id = v_sem);
  select course_id, programme_id, semester_no into c1, v_prog, v_no from acad.programme_course where id = pc1;
  select id, course_id into pc2, c2 from acad.programme_course where programme_id = v_prog and semester_no = v_no and id <> pc1 and elective_group is null
    and exists (select 1 from public.subject sb where sb.course_id = programme_course.course_id and sb.school_id = 11) order by id limit 1;
  select id, course_id into pc3, c3 from acad.programme_course where programme_id = v_prog and semester_no = v_no and id not in (pc1, pc2) and elective_group is null
    and exists (select 1 from public.subject sb where sb.course_id = programme_course.course_id and sb.school_id = 11) order by id limit 1;
  if pc2 is null or pc3 is null then raise exception 'FAIL not enough semester-1 courses to test with'; end if;
  select id into v_type from exam.assessment_type where school_id = 11 and code = 'annual';
  select e.section_id into v_sec2 from public.student_enrollment e join public.section sec on sec.id = e.section_id
   where sec.class_id = 54 and e.academic_year_id = 10 and e.status = 'active'
     and exists (select 1 from acad.course_registration r where r.student_id = e.student_id and r.semester_id = v_sem and r.programme_course_id = 126 and r.status <> 'dropped')
   group by e.section_id order by count(*) desc limit 1;
  select e.student_id into k from public.student_enrollment e where e.section_id = v_sec2 and e.academic_year_id = 10 and e.status = 'active'
     and exists (select 1 from acad.course_registration r where r.student_id = e.student_id and r.semester_id = v_sem and r.programme_course_id = 126 and r.status <> 'dropped')
     and not exists (select 1 from public.profile p where p.student_id = e.student_id) order by e.student_id limit 1;
  select e.student_id into k2 from public.student_enrollment e where e.section_id = v_sec2 and e.academic_year_id = 10 and e.status = 'active' and e.student_id <> k
     and not exists (select 1 from public.profile p where p.student_id = e.student_id) order by e.student_id limit 1;
  if k is null or k2 is null then raise exception 'FAIL no students to test with'; end if;
  update acad.semester_registration set status = 'registered' where semester_id = v_sem and student_id = k;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (11, 'QA 2025-26', '2025-04-01', '2026-03-31', false) returning id into v_old_year;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on) values (11, v_old_year, 'odd', '2025-07-01', '2025-11-30') returning id into v_old;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed)
  select 11, v_old, k, c, 1, 4, 10, 40, 10, 60, 20, 'F', 0, false from unnest(array[c1, c2, c3]) c;

  insert into auth.users (id, email, aud, role) select x, 'qa-bx-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[ou, su, tu, xu, cu]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-bx-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Backlog Teacher', 'qa-bx-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Other Office', 'qa-bx-x@example.com', 'office') returning id into v_x;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 11, v_of), (tu, 'staff', 'QA Teacher', 11, v_t), (xu, 'staff', 'QA Other', 8, v_x);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Repeater', 11, k), (cu, 'student', 'QA Classmate', 11, k2);

  -- the office: re-registering on; c1 and c2 have their own backlog classes, c3 is taught with juniors
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_course_change_rules(true, false, null, null);
  update public.semester set add_drop_until = null where id = v_sem;
  perform public.set_course_backlog_mode(c1, 'separate');
  perform public.set_course_backlog_mode(c2, 'separate');
  perform public.set_course_backlog_mode(c3, 'with_juniors');
  b1 := public.save_backlog_batch(null, v_sem, c1, 'QA Evening batch 1', array[v_t]);
  b2 := public.save_backlog_batch(null, v_sem, c2, 'QA Evening batch 2', array[v_t]);
  reset role;

  -- seats: a separate-class repeater takes none
  n0 := app.seats_used(v_sem, pc1, null);
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  t := public.register_repeat_course(v_sem, k, pc1);
  if t <> 'registered:separate' then raise exception 'FAIL register c1: %', t; end if;
  t := public.register_repeat_course(v_sem, k, pc2);
  if t <> 'registered:separate' then raise exception 'FAIL register c2: %', t; end if;
  t := public.register_repeat_course(v_sem, k, pc3);
  if t not like 'registered%' or t like 'registered:separate%' then raise exception 'FAIL register c3 with juniors: %', t; end if;
  reset role;
  select * into v_row from acad.course_registration where semester_id = v_sem and student_id = k and programme_course_id = pc1;
  if app.takes_seat(v_row) then raise exception 'FAIL a separate-class repeater takes a seat'; end if;
  n1 := app.seats_used(v_sem, pc1, null);
  if n1 <> n0 then raise exception 'FAIL seats used went from % to %', n0, n1; end if;
  update acad.course set backlog_mode = 'with_juniors' where id = c1;
  if not app.takes_seat(v_row) then raise exception 'FAIL a repeater with juniors takes no seat'; end if;
  update acad.course set backlog_mode = 'separate' where id = c1;

  -- two backlog classes in the same hour
  if not exists (select 1 from exam.backlog_batch_member where batch_id = b1 and student_id = k)
     or not exists (select 1 from exam.backlog_batch_member where batch_id = b2 and student_id = k) then raise exception 'FAIL not put in both backlog classes'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.mark_backlog_lecture(b1, current_date, '18:00', '{}') <> 1 then raise exception 'FAIL marking the first class'; end if;
  ok := false; begin perform public.mark_backlog_lecture(b2, current_date, '18:30', '{}'); exception when others then ok := sqlerrm like '%already have another backlog class%'; end;
  if not ok then raise exception 'FAIL a second backlog class was marked in the same hour'; end if;
  if public.mark_backlog_lecture(b2, current_date, '19:00', '{}') <> 1 then raise exception 'FAIL the next hour was refused'; end if;
  reset role;

  -- hall ticket papers: the junior class's paper of c3, in a published exam of this year
  select sec.class_id into v_cls from acad.course_registration r join public.section sec on sec.id = r.attend_section_id
   where r.semester_id = v_sem and r.student_id = k and r.programme_course_id = pc3;
  if v_cls is null then raise exception 'FAIL no junior section for the course taken with juniors'; end if;
  select id into v_sub3 from public.subject where course_id = c3 and school_id = 11 order by id limit 1;
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, published_at)
  values (11, 10, 'QA End semester repeat papers', 1, v_type, 'regular', now()) returning id into v_sess;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks)
  values (11, v_sess, v_cls, v_sub3, current_date + 20, '10:00', '13:00', 100) returning id into v_paper;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.my_repeat_papers(k) where id = v_paper) then raise exception 'FAIL the repeat paper is not listed for the student'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.my_repeat_papers(k)) then raise exception 'FAIL a classmate read the repeat papers'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.my_repeat_papers(k)) then raise exception 'FAIL another institution read the repeat papers'; end if;
  reset role;
  -- not yet published: not listed
  update exam.exam_session set published_at = null where id = v_sess;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.my_repeat_papers(k) where id = v_paper) then raise exception 'FAIL an unpublished paper is listed'; end if;
  reset role;
  raise notice 'backlog extra ok';
end $$;
rollback;
