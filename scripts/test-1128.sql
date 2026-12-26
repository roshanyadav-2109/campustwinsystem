-- Self-test for 1128 (rating a mess meal). Rolled back; raises on failure.
begin;
do $$
declare v_stu bigint := 3736; v_su uuid; v_pu uuid; v_office uuid; v_school bigint; v_mess bigint; v_ok boolean; v_day date; v_j jsonb;
begin
  select ps.id, pg.id, s.school_id into v_su, v_pu, v_school from public.student s join public.profile ps on ps.student_id = s.id and ps.role = 'student'
    join public.guardian_student g on g.student_id = s.id join public.profile pg on pg.guardian_id = g.guardian_id where s.id = v_stu limit 1;
  select p.id into v_office from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  select id into v_mess from ops.ops_unit where school_id = v_school and kind = 'mess' limit 1;
  if v_su is null or v_office is null or v_mess is null then raise exception 'FAIL setup'; end if;
  v_day := app.opsb_today() - 1;
  delete from ops.mess_meal_log where student_id = v_stu and on_date >= v_day;
  delete from ops.mess_plan where student_id = v_stu;
  insert into ops.mess_plan (school_id, mess_id, student_id, from_date, meals) values (v_school, v_mess, v_stu, v_day - 5, 15);

  perform set_config('request.jwt.claims', json_build_object('sub', v_pu, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.mess_feedback_send(v_stu, v_day, 'lunch', 4); exception when others then v_ok := sqlerrm like 'Only the boarder%'; end;
  if not v_ok then raise exception 'FAIL parent rated'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  perform public.mess_feedback_send(v_stu, v_day, 'lunch', 2, 'QA cold rice');
  v_ok := false; begin perform public.mess_feedback_send(v_stu, v_day, 'lunch', 5); exception when others then v_ok := sqlerrm like '%already rated%'; end;
  if not v_ok then raise exception 'FAIL rated twice'; end if;
  v_ok := false; begin perform public.mess_feedback_send(v_stu, v_day - 3, 'lunch', 5); exception when others then v_ok := sqlerrm like '%today or yesterday%'; end;
  if not v_ok then raise exception 'FAIL old meal rated'; end if;
  if jsonb_array_length(public.my_mess_feedback(v_stu)) < 4 then raise exception 'FAIL meals not listed'; end if;
  v_ok := false; begin perform public.ops_mess_feedback(v_mess, v_day); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL student reads the office picture'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  v_j := public.ops_mess_feedback(v_mess, app.opsb_today());
  if not (v_j -> 'notes') @> '[{"note": "QA cold rice"}]' then raise exception 'FAIL office does not see the line'; end if;
  if v_j::text like '%student%' then raise exception 'FAIL names leak'; end if;
  raise notice 'test-1128 OK';
end $$;
rollback;
