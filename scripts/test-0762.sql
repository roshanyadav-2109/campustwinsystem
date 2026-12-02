-- Self-test for 0762 on Meridian (11). Rolled back.
--  * a student/parent never sees a work phone in Who to contact or the chart unless the person ticked "show to students";
--  * staff viewing staff still see it; the institution office phone is untouched.
begin;
do $$ declare
  ut uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  t bigint; g bigint; v_year bigint; sa bigint; ka bigint; v_subj bigint;
begin
  select ay.id into v_year from public.academic_year ay where ay.school_id = 11 and ay.is_current limit 1;
  select e.section_id into sa from public.student_enrollment e where e.school_id = 11 and e.academic_year_id = v_year
     and not exists (select 1 from public.profile pp where pp.student_id = e.student_id) group by e.section_id order by count(*) desc limit 1;
  select min(e.student_id) into ka from public.student_enrollment e where e.section_id = sa and e.academic_year_id = v_year
     and not exists (select 1 from public.profile pp where pp.student_id = e.student_id);
  select id into v_subj from public.subject where school_id = 11 limit 1;
  insert into auth.users (id, email, aud, role) values (ut, 'qa-ph-t@example.com', 'authenticated', 'authenticated'), (us, 'qa-ph-s@example.com', 'authenticated', 'authenticated'), (ug, 'qa-ph-g@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Phone Teacher', 'qa-ph-t@example.com', 'class_teacher') returning id into t;
  update public.teacher_allotment set is_class_teacher = false where academic_year_id = v_year and section_id = sa and is_class_teacher;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (11, t, sa, v_subj, v_year, true);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ut, 'staff', 'QA Phone Teacher', 11, t);
  insert into public.profile (id, role, full_name, school_id, student_id) values (us, 'student', 'QA Phone Student', 11, ka);
  insert into public.guardian (school_id, full_name, email) values (11, 'QA Phone Parent', 'qa-ph-g@example.com') returning id into g;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (g, ka, 11);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (ug, 'guardian', 'QA Phone Parent', 11, g);

  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_my_card('t@meridian.in', '0141-2700009', 'Room 1', 'Mon', false, true, null, null, null);
  reset role;

  -- student: the teacher is in the chain, with email and room but no phone; no phone anywhere in the chart
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.contacts_for_me() where staff_id = t and work_email = 't@meridian.in') then raise exception 'FAIL teacher missing from the student chain'; end if;
  if exists (select 1 from public.contacts_for_me() where work_phone is not null) then raise exception 'FAIL a hidden work phone shows in Who to contact'; end if;
  if exists (select 1 from public.contact_chart() where work_phone is not null) then raise exception 'FAIL a hidden work phone shows in the chart'; end if;
  reset role;
  -- parent: same
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.contacts_for_me() where work_phone is not null) or exists (select 1 from public.contact_chart() where work_phone is not null) then raise exception 'FAIL a hidden work phone shows to a parent'; end if;
  reset role;
  -- staff still see it
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select work_phone from public.contacts_for_me() where staff_id = t limit 1) is distinct from '0141-2700009' then raise exception 'FAIL staff no longer see a colleague''s phone'; end if;
  if not exists (select 1 from public.contact_chart() where work_phone is not null) then raise exception 'FAIL staff chart lost phones'; end if;
  -- the person ticks "show to students"
  perform public.save_my_card('t@meridian.in', '0141-2700009', 'Room 1', 'Mon', true, true, null, null, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select work_phone from public.contacts_for_me() where staff_id = t limit 1) is distinct from '0141-2700009' then raise exception 'FAIL a shown phone is hidden from the student'; end if;
  if exists (select 1 from public.contacts_for_me() where staff_id <> t and work_phone is not null) then raise exception 'FAIL another person''s hidden phone shows'; end if;
  -- the institution office phone is untouched (function still callable)
  perform 1 from public.institution_contact();
  reset role;
  raise notice 'PASS 0762';
end $$;
rollback;
