-- Self-test for 0631 (day attendance through public.save_day_attendance). Rolled-back dry run on a sample institution.
do $$
declare v_user uuid; v_sec bigint; v_year bigint; v_school bigint; v_stu bigint[]; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_e jsonb; n int; ok boolean;
begin
  select pr.id, ta.section_id, ta.academic_year_id, y.school_id into v_user, v_sec, v_year, v_school
    from public.teacher_allotment ta join public.academic_year y on y.id = ta.academic_year_id and y.is_current
    join public.profile pr on pr.staff_id = ta.staff_id join public.school s on s.id = y.school_id and s.is_sample
   where ta.is_class_teacher and v_today between y.start_date and y.end_date and pr.role::text in ('teacher', 'staff')
     and exists (select 1 from public.student_enrollment e where e.section_id = ta.section_id and e.academic_year_id = ta.academic_year_id) limit 1;
  if v_user is null then raise exception 'FAIL setup: no class teacher'; end if;
  select array_agg(student_id order by student_id) into v_stu from (select student_id from public.student_enrollment where section_id = v_sec and academic_year_id = v_year limit 3) x;
  delete from acad.attendance_record where section_id = v_sec and on_date = v_today and period is null;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  v_e := jsonb_build_array(jsonb_build_object('studentId', v_stu[1], 'status', 'present'), jsonb_build_object('studentId', v_stu[2], 'status', 'absent'));
  n := public.save_day_attendance(v_sec, v_year, v_today, v_e, null);
  if n <> 2 then raise exception 'FAIL first save wrote %', n; end if;
  -- same marks again: no reason needed
  perform public.save_day_attendance(v_sec, v_year, v_today, v_e, null);
  -- a change without a reason is refused
  v_e := jsonb_build_array(jsonb_build_object('studentId', v_stu[1], 'status', 'absent'), jsonb_build_object('studentId', v_stu[2], 'status', 'absent'));
  ok := false;
  begin perform public.save_day_attendance(v_sec, v_year, v_today, v_e, null); exception when others then ok := sqlerrm like '%Give a reason%'; end;
  if not ok then raise exception 'FAIL change without reason accepted'; end if;
  perform public.save_day_attendance(v_sec, v_year, v_today, v_e, 'Marked the wrong row');
  if not exists (select 1 from acad.attendance_change_log where section_id = v_sec and on_date = v_today and period is null and reason = 'Marked the wrong row') then
    raise exception 'FAIL change not logged';
  end if;
  -- future day refused
  ok := false;
  begin perform public.save_day_attendance(v_sec, v_year, v_today + 1, v_e, null); exception when others then ok := sqlerrm like '%future%'; end;
  if not ok then raise exception 'FAIL future day accepted'; end if;
  -- past the edit window refused for the teacher
  ok := false;
  begin perform public.save_day_attendance(v_sec, v_year, v_today - 30, v_e, null); exception when others then ok := sqlerrm like '%locks%' or sqlerrm like '%outside the academic year%'; end;
  if not ok then raise exception 'FAIL old day accepted for a teacher'; end if;
  -- a direct write is refused
  execute 'set local role authenticated';
  ok := false;
  begin
    insert into acad.attendance_record (student_id, section_id, academic_year_id, on_date, status, school_id) values (v_stu[3], v_sec, v_year, v_today, 'present', v_school);
  exception when others then ok := sqlerrm like '%Attendance page%'; end;
  execute 'reset role';
  if not ok then raise exception 'FAIL direct day write allowed'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0631 OK';
end $$;
