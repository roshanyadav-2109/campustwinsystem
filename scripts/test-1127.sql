-- Self-test for 1127 (asking for the bus). Rolled back; raises on failure.
begin;
do $$
declare v_stu bigint := 3736; v_su uuid; v_pu uuid; v_office uuid; v_other uuid; v_school bigint; v_route bigint; v_a bigint; v_b bigint; v_req bigint; v_ok boolean; v_year bigint; v_unit bigint;
begin
  select ps.id, pg.id, s.school_id into v_su, v_pu, v_school from public.student s join public.profile ps on ps.student_id = s.id and ps.role = 'student'
    join public.guardian_student g on g.student_id = s.id join public.profile pg on pg.guardian_id = g.guardian_id where s.id = v_stu limit 1;
  select p.id into v_office from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  select ps.id into v_other from public.profile ps join public.student s on s.id = ps.student_id where ps.role = 'student' and s.school_id = v_school and s.id <> v_stu limit 1;
  if v_su is null or v_office is null or v_other is null then raise exception 'FAIL setup'; end if;
  select academic_year_id into v_year from public.student_enrollment where student_id = v_stu and status = 'active' order by academic_year_id desc limit 1;
  delete from ops.student_transport where student_id = v_stu;
  select ops_unit_id into v_unit from ops.route where school_id = v_school limit 1;
  insert into ops.route (school_id, code, name, annual_fee, ops_unit_id) values (v_school, 'QA1127', 'QA route', 100, v_unit) returning id into v_route;
  insert into ops.route_stop (school_id, route_id, seq, name, lat, lng) values (v_school, v_route, 1, 'QA A', 23, 72) returning id into v_a;
  insert into ops.route_stop (school_id, route_id, seq, name, lat, lng) values (v_school, v_route, 2, 'QA B', 23.01, 72) returning id into v_b;

  -- a parent in a college cannot ask; another student cannot ask for this one
  perform set_config('request.jwt.claims', json_build_object('sub', v_pu, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.transport_request_send(v_stu, v_route, v_a, v_a); exception when others then v_ok := sqlerrm like 'You cannot%'; end;
  if not v_ok then raise exception 'FAIL college parent asked'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.transport_request_send(v_stu, v_route, v_a, v_a); exception when others then v_ok := sqlerrm like 'You cannot%'; end;
  if not v_ok then raise exception 'FAIL outsider asked'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  if not (public.my_transport_request(v_stu) ->> 'allowed')::boolean then raise exception 'FAIL student not allowed'; end if;
  v_req := public.transport_request_send(v_stu, v_route, v_a, v_b);
  v_ok := false; begin perform public.transport_request_send(v_stu, v_route, v_a, v_b); exception when others then v_ok := sqlerrm like '%already waiting%'; end;
  if not v_ok then raise exception 'FAIL two requests'; end if;
  v_ok := false; begin perform public.ops_transport_request_step(v_req, 'accept'); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL student accepted own request'; end if;
  if exists (select 1 from public.ops_transport_requests()) then raise exception 'FAIL student reads the office list'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.ops_transport_requests() where id = v_req and can_decide) then raise exception 'FAIL office does not see it'; end if;
  perform public.ops_transport_request_step(v_req, 'accept');
  if (select count(*) from ops.student_transport where student_id = v_stu and is_active and route_id = v_route) <> 1 then raise exception 'FAIL rider not made once'; end if;
  v_ok := false; begin perform public.ops_transport_request_step(v_req, 'accept'); exception when others then v_ok := sqlerrm like '%already answered%'; end;
  if not v_ok then raise exception 'FAIL accepted twice'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.transport_request_send(v_stu, v_route, v_a, v_b); exception when others then v_ok := sqlerrm like 'Already on the bus%'; end;
  if not v_ok then raise exception 'FAIL rider asked again'; end if;
  raise notice 'test-1127 OK';
end $$;
rollback;
