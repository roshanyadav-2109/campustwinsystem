-- Self-test for 0635 (substitute marks the lecture; shortage warnings run; homework audit and delete guard).
-- Rolled-back dry run on a sample college.
do $$
declare v_t bigint; v_tp uuid; sl acad.timetable_slot; v_day date; v_sub bigint; v_prof uuid; n int; ok boolean; v_hw bigint; v_stu bigint;
begin
  select t.* into sl from acad.timetable_slot t join public.academic_year y on y.id = t.academic_year_id and y.is_current
    join public.school s on s.id = t.school_id and s.is_sample and public.is_higher_ed(s.id)
    join public.semester sm on sm.school_id = s.id and sm.is_current
   where t.subject_id is not null
     and exists (select 1 from public.student_enrollment e where e.section_id = t.section_id and e.academic_year_id = t.academic_year_id and e.status = 'active')
   limit 1;
  if sl.id is null then raise exception 'FAIL setup: no slot'; end if;
  if sl.staff_id is null then
    update acad.timetable_slot set staff_id = (select st.id from public.staff st where st.school_id = sl.school_id order by st.id limit 1) where id = sl.id returning * into sl;
  end if;
  -- the latest past day (within 3 days back) of that weekday; otherwise move the slot to yesterday's weekday
  v_day := (now() at time zone 'Asia/Kolkata')::date - 1;
  update acad.timetable_slot set day_of_week = extract(isodow from v_day)::int where id = sl.id;
  -- a substitute with no lessons at all
  select st.id, pr.id into v_sub, v_prof from public.staff st join public.profile pr on pr.staff_id = st.id
   where st.school_id = sl.school_id and st.id <> sl.staff_id and st.role::text = 'subject_teacher'
     and not exists (select 1 from acad.timetable_slot x where x.staff_id = st.id)
     and not exists (select 1 from public.teacher_allotment ta where ta.staff_id = st.id and ta.section_id = sl.section_id)
   limit 1;
  if v_sub is null then raise exception 'FAIL setup: no free staff'; end if;
  delete from acad.substitution where slot_id = sl.id and on_date = v_day;
  insert into acad.substitution (school_id, on_date, slot_id, absent_staff_id, substitute_staff_id) values (sl.school_id, v_day, sl.id, sl.staff_id, v_sub);
  perform set_config('request.jwt.claims', json_build_object('sub', v_prof, 'role', 'authenticated')::text, true);
  n := public.mark_lecture(sl.section_id, sl.subject_id, v_day, sl.period_no::smallint, '{}'::bigint[], null, null, null);
  if n < 1 then raise exception 'FAIL substitute marked nobody'; end if;
  -- not for another period
  ok := false;
  begin perform public.mark_lecture(sl.section_id, sl.subject_id, v_day, (sl.period_no + 1)::smallint, '{}'::bigint[], null, null, null);
  exception when others then ok := sqlerrm like 'Only the teacher%'; end;
  if not ok then raise exception 'FAIL substitute marked another period (office? %)', app.is_office(); end if;
  perform set_config('request.jwt.claims', '', true);
  -- the weekly warning runs
  perform public.queue_shortage_warnings();
  if not exists (select 1 from cron.job where jobname = 'acad-shortage-warnings') then raise exception 'FAIL no cron job'; end if;
  -- checked homework cannot be deleted by a signed-in user
  select e.student_id into v_stu from public.student_enrollment e where e.section_id = sl.section_id and e.academic_year_id = sl.academic_year_id limit 1;
  insert into public.teacher_allotment (staff_id, section_id, subject_id, academic_year_id, school_id)
  values (v_sub, sl.section_id, sl.subject_id, sl.academic_year_id, sl.school_id);
  v_t := v_sub; v_tp := v_prof;
  insert into acad.homework (academic_year_id, section_id, subject_id, title, instructions, due_date, school_id, created_by)
  values (sl.academic_year_id, sl.section_id, sl.subject_id, 'QA homework', '', current_date, sl.school_id, v_t) returning id into v_hw;
  insert into acad.homework_submission (homework_id, student_id, submitted_at, checked_at, school_id) values (v_hw, v_stu, now(), now(), sl.school_id);
  if not exists (select 1 from audit.audit_log where entity = 'Homework' and entity_id = v_hw::text) then raise exception 'FAIL homework not audited'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin delete from acad.homework where id = v_hw; exception when others then ok := sqlerrm like '%checked work%'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  if not ok then raise exception 'FAIL checked homework: still there %', exists (select 1 from acad.homework where id = v_hw); end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_homework_delete_guard') then raise exception 'FAIL guard missing'; end if;
  raise notice 'test-0635 OK';
end $$;
