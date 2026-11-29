-- Self-test for 0223 on Meridian (11): a teacher allotted only the theory part gets the lecture hours; a teacher of
-- the practical part for two lab batches gets the practical hours twice; a whole-course teacher keeps L+T+P. Rolled back.
begin;
do $$ declare u uuid := gen_random_uuid(); v_of bigint; v_th bigint; v_pr bigint; v_all bigint; s public.semester; v_sec bigint; v_subj bigint; v_course bigint;
  v_l int; v_t int; v_p int; h numeric;
begin
  select * into s from public.semester where school_id = 11 and is_current;
  -- a section and a subject whose course is in that section's semester of the programme
  select sec.id, sb.id, c.id into v_sec, v_subj, v_course
  from public.section sec join public.class cl on cl.id = sec.class_id
  join public.programme_course pc on pc.programme_id = cl.programme_id and pc.semester_no = 2 * cl.year_no - case when s.kind = 'odd' then 1 else 0 end and pc.elective_group is null
  join public.course c on c.id = pc.course_id join public.subject sb on sb.course_id = c.id and sb.school_id = 11
  where sec.school_id = 11 limit 1;
  if v_sec is null then raise exception 'FAIL no course to test with'; end if;
  update public.course set lecture = 3, tutorial = 1, practical = 2 where id = v_course;
  insert into auth.users (id, email, aud, role) values (u, 'qa-wl-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA WL Office', 'qa-wl-o@example.com', 'office') returning id into v_of;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', 'QA WL Office', 11, v_of);
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Theory', 'qa-wl-t@example.com', 'subject_teacher') returning id into v_th;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Lab', 'qa-wl-p@example.com', 'subject_teacher') returning id into v_pr;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Whole', 'qa-wl-a@example.com', 'subject_teacher') returning id into v_all;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, component) values (11, v_th, v_sec, v_subj, s.academic_year_id, 'theory');
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, component, batch) values
    (11, v_pr, v_sec, v_subj, s.academic_year_id, 'practical', 'B1'), (11, v_pr, v_sec, v_subj, s.academic_year_id, 'practical', 'B2');
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (11, v_all, v_sec, v_subj, s.academic_year_id);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  select planned_hours into h from public.faculty_workload(s.id) where staff_id = v_th;
  if h is distinct from 3 then raise exception 'FAIL theory part: %', h; end if;
  select planned_hours into h from public.faculty_workload(s.id) where staff_id = v_pr;
  if h is distinct from 4 then raise exception 'FAIL practical for two batches: %', h; end if;
  select planned_hours into h from public.faculty_workload(s.id) where staff_id = v_all;
  if h is distinct from 6 then raise exception 'FAIL whole course: %', h; end if;
  reset role;
  raise notice 'workload parts ok';
end $$;
rollback;
