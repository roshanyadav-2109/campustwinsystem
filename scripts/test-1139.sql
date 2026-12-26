-- Self-test for 1139 (own asset fields). Rolled back; raises on failure.
begin;
do $$
declare v_school bigint; v_su uuid; v_office uuid; v_zone bigint; v_ok boolean; v_n int; v_id bigint; v_id2 bigint; v_asset bigint; v_j jsonb;
  t_u uuid[]; t_s bigint[];
  v_outschool uuid; f_req bigint; f_date bigint; f_yn bigint; v_cat text := 'QA1139 Cameras';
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
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_zone, t_s[1], 'staff');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[1], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_ok := false; begin perform public.ops_asset_field_add(v_cat, 'Lens', 'text', false); exception when others then v_ok := sqlerrm like 'Only the office%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL zone staff adds a field'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[3], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_ok := false; begin perform public.ops_asset_field_add(v_cat, 'Lens', 'text', false); exception when others then v_ok := sqlerrm like 'Only the office%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL outsider adds a field'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_ok := false; begin perform public.ops_asset_field_add(v_cat, 'Lens', 'text', false); exception when others then v_ok := sqlerrm like 'Only the office%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL student adds a field'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  f_req := public.ops_asset_field_add(v_cat, 'Megapixels', 'number', true);
  f_date := public.ops_asset_field_add(v_cat, 'Calibrated on', 'date', false);
  f_yn := public.ops_asset_field_add(v_cat, 'Has tripod', 'yesno', false);
  for i in 4..12 loop perform public.ops_asset_field_add(v_cat, 'F' || i, 'text', false); end loop;
  v_ok := false; begin perform public.ops_asset_field_add(lower(v_cat), 'Thirteenth', 'text', false); exception when others then v_ok := sqlerrm like '%at most 12%'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL thirteen fields'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[1], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- saved without the fields, as other parts of the system do: still allowed
  insert into ops.asset (school_id, unit_id, code, name, category) values (v_school, v_zone, 'QA1139', 'QA camera', v_cat) returning id into v_asset;
  update ops.asset set notes = 'x' where id = v_asset;
  v_ok := false; begin update ops.asset set extra = '{}' where id = v_asset; exception when others then v_ok := sqlerrm like 'Megapixels is needed'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL needed field left empty'; end if;
  v_ok := false; begin update ops.asset set extra = jsonb_build_object(f_req::text, 'abc') where id = v_asset; exception when others then v_ok := sqlerrm like '%must be a number'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL bad number'; end if;
  v_ok := false; begin update ops.asset set extra = jsonb_build_object(f_req::text, '12', f_date::text, '2026-02-31') where id = v_asset; exception when others then v_ok := sqlerrm like '%must be a date'; if not v_ok then raise; end if; end;
  if not v_ok then raise exception 'FAIL bad date'; end if;
  update ops.asset set extra = jsonb_build_object(f_req::text, '12', f_yn::text, 'yes', 'junk', 'z') where id = v_asset;
  select extra into v_j from ops.asset where id = v_asset;
  if v_j <> jsonb_build_object(f_req::text, '12', f_yn::text, 'yes') then raise exception 'FAIL stored values'; end if;
  select count(*) into v_n from ops.asset_field where school_id = v_school and category = v_cat;
  if v_n <> 12 then raise exception 'FAIL staff cannot read the fields'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[3], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from ops.asset_field;
  if v_n <> 0 then raise exception 'FAIL outsider reads fields'; end if;
  update ops.asset set extra = '{}' where id = v_asset; get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL outsider writes values'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from ops.asset_field;
  if v_n <> 0 then raise exception 'FAIL student reads fields'; end if;
  update ops.asset set extra = '{}' where id = v_asset; get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL student writes values'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.ops_asset_field_remove(f_yn);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t_u[1], 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update ops.asset set extra = jsonb_build_object(f_req::text, '24') where id = v_asset;
  select extra into v_j from ops.asset where id = v_asset;
  if v_j ->> f_yn::text is distinct from 'yes' then raise exception 'FAIL x'; end if;
  execute 'reset role';
  raise notice 'test-1139 OK';
end $$;
rollback;
