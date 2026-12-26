-- Self-test for 1130 (asset insurance and category people). Rolled back; raises on failure.
begin;
do $$
declare v_su uuid; v_office uuid; v_tu uuid; v_teacher bigint; v_school bigint; v_zone bigint; v_asset bigint; v_n int; v_ok boolean; v_j jsonb;
begin
  select s.school_id, ps.id into v_school, v_su from public.student s join public.profile ps on ps.student_id = s.id and ps.role = 'student' where s.id = 3736 limit 1;
  select p.id into v_office from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  -- a teacher with no Operations work at all
  select p.id, sf.id into v_tu, v_teacher from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'subject_teacher' and sf.left_on is null
     and not exists (select 1 from ops.ops_unit_staff u where u.staff_id = sf.id) and not exists (select 1 from ops.ops_role_grant g where g.staff_id = sf.id) order by p.id limit 1;
  select id into v_zone from ops.ops_unit where school_id = v_school and kind = 'facility_zone' and active limit 1;
  if v_tu is null or v_office is null or v_zone is null then raise exception 'FAIL setup'; end if;
  insert into ops.asset (school_id, unit_id, code, name, category, insurer, policy_no, insured_to)
  values (v_school, v_zone, 'QA1130', 'QA camera', 'QA Cameras', 'QA Insurer', 'P-1', (now() at time zone 'Asia/Kolkata')::date + 10) returning id into v_asset;

  perform public.ops_due_alerts();
  if (select insurance_told_for from ops.asset where id = v_asset) is null then raise exception 'FAIL insurance not reminded'; end if;
  if position('warranty_told_for' in pg_get_functiondef('public.ops_due_alerts'::regproc)) = 0 then raise exception 'FAIL warranty reminder lost'; end if;

  -- before being named: sees nothing (as before)
  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from ops.asset where id = v_asset;
  if v_n <> 0 then raise exception 'FAIL outsider sees the asset'; end if;
  v_ok := false; begin perform public.ops_asset_category_set('QA Cameras', v_teacher, true); exception when others then v_ok := sqlerrm like 'Only the office%'; end;
  if not v_ok then raise exception 'FAIL named himself'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  perform public.ops_asset_category_set('qa cameras', v_teacher, true);
  v_j := public.ops_asset_category_people();
  if not (v_j -> 'people') @> json_build_array(json_build_object('staff_id', v_teacher))::jsonb then raise exception 'FAIL not listed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from ops.asset where id = v_asset;
  if v_n <> 1 then raise exception 'FAIL category person does not see it'; end if;
  update ops.asset set notes = 'QA seen' where id = v_asset;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'FAIL category person cannot change it'; end if;
  insert into ops.asset_event (school_id, asset_id, kind, note) values (v_school, v_asset, 'note', 'QA');
  v_ok := false; begin update ops.asset set status = 'written_off' where id = v_asset; exception when others then v_ok := sqlerrm like 'Only the head%'; end;
  if not v_ok then raise exception 'FAIL category person wrote it off'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from ops.asset where id = v_asset;
  if v_n <> 0 then raise exception 'FAIL student sees the asset'; end if;
  execute 'reset role';
  raise notice 'test-1130 OK';
end $$;
rollback;
