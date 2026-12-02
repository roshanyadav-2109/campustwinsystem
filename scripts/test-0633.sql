-- Self-test for 0633 (student leave rules, decide function, clean undo). Rolled-back dry run on a sample institution.
do $$
declare v_ct uuid; v_sec bigint; v_year bigint; v_school bigint; v_stu bigint; v_subj bigint; v_day date := (now() at time zone 'Asia/Kolkata')::date - 2;
  v_leave bigint; ok boolean; v_st text; v_sprof uuid;
begin
  select pr.id, ta.section_id, ta.academic_year_id, y.school_id into v_ct, v_sec, v_year, v_school
    from public.teacher_allotment ta join public.academic_year y on y.id = ta.academic_year_id and y.is_current
    join public.profile pr on pr.staff_id = ta.staff_id join public.school s on s.id = y.school_id and s.is_sample
   where ta.is_class_teacher and v_day between y.start_date and y.end_date
     and exists (select 1 from public.student_enrollment e join public.profile p2 on p2.student_id = e.student_id
                 where e.section_id = ta.section_id and e.academic_year_id = ta.academic_year_id) limit 1;
  select e.student_id, p2.id into v_stu, v_sprof from public.student_enrollment e join public.profile p2 on p2.student_id = e.student_id
   where e.section_id = v_sec and e.academic_year_id = v_year limit 1;
  select id into v_subj from public.subject where school_id = v_school limit 1;
  if v_stu is null or v_subj is null then raise exception 'FAIL setup'; end if;
  delete from acad.leave_application where student_id = v_stu;
  delete from acad.attendance_record where student_id = v_stu and on_date = v_day;
  insert into acad.attendance_record (student_id, section_id, academic_year_id, on_date, period, subject_id, status, school_id)
  values (v_stu, v_sec, v_year, v_day, 3, v_subj, 'absent', v_school), (v_stu, v_sec, v_year, v_day, null, null, 'absent', v_school);
  -- the family cannot back-date beyond 15 days
  perform set_config('request.jwt.claims', json_build_object('sub', v_sprof, 'role', 'authenticated')::text, true);
  ok := false;
  begin
    insert into acad.leave_application (school_id, student_id, section_id, academic_year_id, from_date, to_date, reason, status, kind)
    values (v_school, v_stu, v_sec, v_year, v_day - 40, v_day - 39, 'Old', 'pending', 'medical');
  exception when others then ok := sqlerrm like '%15 days back%' or sqlerrm like '%frozen%'; end;
  if not ok then raise exception 'FAIL back-dated leave accepted'; end if;
  insert into acad.leave_application (school_id, student_id, section_id, academic_year_id, from_date, to_date, reason, status, kind)
  values (v_school, v_stu, v_sec, v_year, v_day, v_day, 'Fever', 'pending', 'medical') returning id into v_leave;
  ok := false;
  begin
    insert into acad.leave_application (school_id, student_id, section_id, academic_year_id, from_date, to_date, reason, status, kind)
    values (v_school, v_stu, v_sec, v_year, v_day, v_day + 1, 'Again', 'pending', 'leave');
  exception when others then ok := sqlerrm like '%already waiting%'; end;
  if not ok then raise exception 'FAIL overlapping leave accepted'; end if;
  -- the family cannot approve its own leave
  ok := false;
  begin perform public.decide_student_leave(v_leave, 'approved', null); exception when others then ok := sqlerrm like 'Only the class teacher%'; end;
  if not ok then raise exception 'FAIL family approved leave'; end if;
  -- the class teacher approves: lecture and day become leave
  perform set_config('request.jwt.claims', json_build_object('sub', v_ct, 'role', 'authenticated')::text, true);
  perform public.decide_student_leave(v_leave, 'approved', null);
  select status::text into v_st from acad.attendance_record where student_id = v_stu and on_date = v_day and period = 3;
  if v_st <> 'leave' then raise exception 'FAIL lecture not leave after approval: %', v_st; end if;
  ok := false;
  begin perform public.decide_student_leave(v_leave, 'cancelled', null); exception when others then ok := sqlerrm like 'Give the reason%'; end;
  if not ok then raise exception 'FAIL cancel without reason'; end if;
  perform public.decide_student_leave(v_leave, 'cancelled', 'Certificate not genuine');
  select status::text into v_st from acad.attendance_record where student_id = v_stu and on_date = v_day and period = 3;
  if v_st <> 'absent' then raise exception 'FAIL lecture not put back: %', v_st; end if;
  select status::text into v_st from acad.attendance_record where student_id = v_stu and on_date = v_day and period is null;
  if v_st <> 'absent' then raise exception 'FAIL day not put back: %', v_st; end if;
  if not exists (select 1 from acad.attendance_change_log where on_date = v_day and period = 3 and v_stu = any(new_absent) and reason like 'Leave cancelled%') then
    raise exception 'FAIL undo not logged';
  end if;
  -- the direct update path is gone
  execute 'set local role authenticated';
  update acad.leave_application set status = 'approved' where id = v_leave;
  execute 'reset role';
  if (select status::text from acad.leave_application where id = v_leave) <> 'cancelled' then raise exception 'FAIL direct update still allowed'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0633 OK';
end $$;
