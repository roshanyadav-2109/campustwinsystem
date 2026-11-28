-- Self-test for 0205 on Meridian (11, a college): theory 3 of 3 and practical 1 of 2 = 80% together (not short at 75%);
-- counted separately the practical (50%) is short; a subject minimum of 85% makes the course short; the teacher may set
-- the rule until the examinations department (office) sets it; the "needs" figure; condonation clears every part. Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  v_of bigint; v_t bigint; v_sec bigint; v_sub bigint; v_year bigint; v_sem public.semester; v_stu bigint; v_day date; v_txt text; v_needs numeric;
begin
  select * into v_sem from public.semester where school_id = 11 and is_current;
  v_year := v_sem.academic_year_id;
  v_day := v_sem.starts_on;
  select e.section_id, e.student_id into v_sec, v_stu from public.student_enrollment e join public.section s on s.id = e.section_id
   where s.school_id = 11 and e.academic_year_id = v_year and e.status = 'active' limit 1;
  insert into public.subject (school_id, name, code, components) values (11, 'QA Optics', 'QAOPT', '{theory,practical}') returning id into v_sub;
  insert into auth.users (id, email, aud, role) values (ou, 'qa-ar-o@example.com', 'authenticated', 'authenticated'), (tu, 'qa-ar-t@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-ar-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Teacher', 'qa-ar-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 11, v_of), (tu, 'staff', 'QA Teacher', 11, v_t);
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (11, v_t, v_sec, v_sub, v_year);
  -- theory 3 of 3, practical 1 of 2
  insert into public.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status, component) values
    (11, v_stu, v_sec, v_year, v_day, 41, v_sub, 'present', 'theory'), (11, v_stu, v_sec, v_year, v_day, 42, v_sub, 'present', 'theory'),
    (11, v_stu, v_sec, v_year, v_day, 43, v_sub, 'present', 'theory'), (11, v_stu, v_sec, v_year, v_day, 44, v_sub, 'present', 'practical'),
    (11, v_stu, v_sec, v_year, v_day, 45, v_sub, 'absent', 'practical');

  if exists (select 1 from app.short_items(v_sem.id, array[v_stu]) where subject_id = v_sub) then raise exception 'FAIL short while 80%% together'; end if;

  -- the teacher counts the parts separately: the practical is short
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_subject_attendance(v_sub, 'separately', null, '{}'::jsonb);
  reset role;
  select string_agg(label, ', ') into v_txt from app.short_items(v_sem.id, array[v_stu]) where subject_id = v_sub;
  if v_txt is distinct from 'QA Optics practical (50%)' then raise exception 'FAIL separately: %', v_txt; end if;
  if (select short from public.course_attendance_parts(v_sec, null) x where x.student_id = v_stu and x.subject_id = v_sub and x.component = 'practical') is not true then
    raise exception 'FAIL the practical part not flagged';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  select why into v_txt from public.course_attendance(v_sec, null) x where x.student_id = v_stu and x.subject_id = v_sub and x.short;
  reset role;
  if v_txt is distinct from 'QA Optics practical (50%)' then raise exception 'FAIL course row why: %', v_txt; end if;
  if (select short from public.course_attendance_parts(v_sec, null) x where x.student_id = v_stu and x.subject_id = v_sub and x.component = 'theory') then raise exception 'FAIL theory flagged'; end if;

  -- the examinations department (office) sets 85% together: the course is short; the teacher can no longer change it
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_subject_attendance(v_sub, 'together', 85, '{}'::jsonb);
  select needs into v_needs from public.course_attendance(v_sec, null) x where x.student_id = v_stu and x.subject_id = v_sub;
  reset role;
  if v_needs <> 85 then raise exception 'FAIL needs %', v_needs; end if;
  select string_agg(label, ', ') into v_txt from app.short_items(v_sem.id, array[v_stu]) where subject_id = v_sub;
  if v_txt is distinct from 'QA Optics (80%, needs 85%)' then raise exception 'FAIL subject minimum: %', v_txt; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.set_subject_attendance(v_sub, 'together', 60, '{}'::jsonb); raise exception 'FAIL the teacher overrode the examinations department'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.set_subject_attendance(v_sub, 'together', 60, '{"lab": 50}'::jsonb); raise exception 'FAIL'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- a per-part minimum: practical needs 40% only, theory the subject's 85; separately
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.set_subject_attendance(v_sub, 'separately', 70, '{"lab": 50}'::jsonb); raise exception 'FAIL unknown part accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.set_subject_attendance(v_sub, 'separately', 70, '{"practical": 40}'::jsonb);
  reset role;
  if exists (select 1 from app.short_items(v_sem.id, array[v_stu]) where subject_id = v_sub) then raise exception 'FAIL short with practical at 40%%'; end if;

  -- the examinations department locks the default: the teacher still cannot change it
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_subject_attendance(v_sub, 'together', null, '{}'::jsonb);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.set_subject_attendance(v_sub, 'together', 40, '{}'::jsonb); raise exception 'FAIL the teacher changed a locked default'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- unlocked: the teacher may set it again
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_subject_attendance(v_sub, 'together', null, '{}'::jsonb, false);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_subject_attendance(v_sub, 'separately', null, '{}'::jsonb);
  reset role;

  -- condonation of the course clears its parts too
  insert into public.attendance_condonation (school_id, semester_id, student_id, subject_id, reason) values (11, v_sem.id, v_stu, v_sub, 'QA');
  if exists (select 1 from app.short_items(v_sem.id, array[v_stu]) where subject_id = v_sub) then raise exception 'FAIL condoned course still short'; end if;
  if public.attendance_shortage(v_stu, v_sem.id) like '%QA Optics%' then raise exception 'FAIL shortage text after condonation'; end if;
  raise notice 'attendance rules ok';
end $$;
rollback;
