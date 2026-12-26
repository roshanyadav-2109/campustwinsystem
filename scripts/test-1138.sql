-- Self-test for 1138 (booking messages). Rolled back; raises on failure.
begin;
do $$
declare v_school bigint; v_su uuid; v_office uuid; v_zone bigint; v_ok boolean; v_n int; v_id bigint; v_id2 bigint; v_asset bigint; v_j jsonb;
  t_u uuid[]; t_s bigint[];
  v_outschool uuid; v_fac bigint; v_start timestamptz := date_trunc('hour', now()) + interval '200 days';
begin
  select s.school_id, ps.id into v_school, v_su from public.student s join public.profile ps on ps.student_id = s.id and ps.role = 'student' where s.id = 3736 limit 1;
  select p.id into v_office from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  -- four teachers with no Operations work at all
  select array_agg(q.pid), array_agg(q.sid) into t_u, t_s from (select distinct on (sf.id) p.id pid, sf.id sid from public.profile p join public.staff sf on sf.id = p.staff_id
     where sf.school_id = v_school and sf.role = 'subject_teacher' and sf.left_on is null
       and not exists (select 1 from ops.ops_unit_staff u where u.staff_id = sf.id) and not exists (select 1 from ops.ops_role_grant g where g.staff_id = sf.id)
       and not exists (select 1 from ops.asset_category_staff c where c.staff_id = sf.id)
     order by sf.id, p.id limit 4) q;
  select id into v_zone from ops.ops_unit where school_id = v_school and kind = 'facility_zone' and active order by id limit 1;
  if cardinality(t_u) < 4 or v_office is null or v_zone is null or v_su is null then raise exception 'FAIL setup'; end if;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_zone, t_s[2], 'staff'), (v_school, v_zone, t_s[4], 'viewer');
  insert into ops.facility (school_id, zone_unit_id, name, kind, needs_approval) values (v_school, v_zone, 'QA1138 hall', 'hall', true) returning id into v_fac;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[1], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.book_facility(v_fac, v_start, v_start + interval '1 hour', 'QA meeting', 1);
  select id into v_id from ops.facility_booking where facility_id = v_fac order by starts_at limit 1;
  select id into v_id2 from ops.facility_booking where facility_id = v_fac order by starts_at desc limit 1;
  perform public.ops_booking_message_add(v_id, 'Is a projector there?');
  select count(*) into v_n from public.ops_booking_messages(array[v_id2]);
  if v_n <> 1 then raise exception 'FAIL requester does not see it on the series'; end if;
  v_ok := false; begin perform 1 from ops.booking_message; exception when others then v_ok := sqlerrm like '%permission denied%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL table read directly'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[2], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.ops_booking_messages(array[v_id]) where not mine;
  if v_n <> 1 then raise exception 'FAIL desk does not see it'; end if;
  perform public.ops_booking_message_add(v_id, 'Yes, there is one.');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[3], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.ops_booking_messages(array[v_id, v_id2]);
  if v_n <> 0 then raise exception 'FAIL outsider reads'; end if;
  v_ok := false; begin perform public.ops_booking_message_add(v_id, 'hello'); exception when others then v_ok := sqlerrm like 'Only the person%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL outsider writes'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[4], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.ops_booking_messages(array[v_id, v_id2]);
  if v_n <> 0 then raise exception 'FAIL viewer reads'; end if;
  v_ok := false; begin perform public.ops_booking_message_add(v_id, 'hello'); exception when others then v_ok := sqlerrm like 'Only the person%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL viewer writes'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.ops_booking_messages(array[v_id, v_id2]);
  if v_n <> 0 then raise exception 'FAIL student reads'; end if;
  v_ok := false; begin perform public.ops_booking_message_add(v_id, 'hello'); exception when others then v_ok := sqlerrm like 'Only the person%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL student writes'; end if;
  execute 'reset role';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[2], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.decide_booking(v_id, false, 'Not free', true);
  v_ok := false; begin perform public.ops_booking_message_add(v_id, 'late'); exception when others then v_ok := sqlerrm like 'This booking is over%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL wrote after it was over'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[1], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.ops_booking_messages(array[v_id]);
  if v_n <> 2 then raise exception 'FAIL messages lost after it is over'; end if;
  execute 'reset role';
  raise notice 'test-1138 OK';
end $$;
rollback;
