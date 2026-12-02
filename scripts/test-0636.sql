-- Self-test for 0636 (academics reacts to a student leaving; no family messages about a deceased student).
-- Rolled-back dry run on a sample college through the contract's public.student_leave.
do $$
declare v_off uuid; v_school bigint; v_stu bigint; v_sec bigint; v_year bigint; v_leave bigint; n int;
begin
  select pr.id, st.school_id into v_off, v_school from public.profile pr join public.staff st on st.id = pr.staff_id
    join public.school s on s.id = st.school_id and s.is_sample and public.is_higher_ed(s.id)
   where st.role::text = 'office' limit 1;
  select e.student_id, e.section_id, e.academic_year_id into v_stu, v_sec, v_year from public.student_enrollment e
    join public.student st on st.id = e.student_id and st.status = 'active' and st.school_id = v_school
    join public.academic_year y on y.id = e.academic_year_id and y.is_current limit 1;
  if v_stu is null then raise exception 'FAIL setup'; end if;
  delete from acad.leave_application where student_id = v_stu;
  insert into acad.leave_application (school_id, student_id, section_id, academic_year_id, from_date, to_date, reason, status, kind)
  values (v_school, v_stu, v_sec, v_year, current_date, current_date, 'Trip', 'pending', 'leave') returning id into v_leave;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  perform public.student_leave(v_stu, 'deceased', current_date, 'QA', true);
  perform set_config('request.jwt.claims', '', true);
  if (select status::text from acad.leave_application where id = v_leave) <> 'cancelled' then raise exception 'FAIL pending leave not cancelled'; end if;
  n := public.notify_family(v_school, 'announcement', 'qa-deceased', v_stu, '{}'::jsonb, 'QA', 'QA', '/dashboard');
  if n <> 0 then raise exception 'FAIL message sent about a deceased student'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'academics_on_student_exit') then raise exception 'FAIL trigger'; end if;
  raise notice 'test-0636 OK';
end $$;
