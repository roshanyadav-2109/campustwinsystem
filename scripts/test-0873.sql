-- Self-test for 0873 (colleges give the Principal and Dean positions). Rolled-back dry run; raises on failure.
do $$
declare
  ou uuid := gen_random_uuid(); pu uuid := gen_random_uuid();
  s bigint; v_o bigint; v_p bigint; v_t bigint; v_d bigint; v_title_head bigint; v_title_dean bigint; v_pos bigint; ok boolean; r jsonb; v_units int;
begin
  insert into auth.users (id, email, aud, role) values (ou, 'qa-pos-o@example.com', 'authenticated', 'authenticated'), (pu, 'qa-pos-p@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, institution_type, is_sample) values ('QA Position College', 'qa-pos-' || substr(md5(random()::text), 1, 8), 'college', true) returning id into s;
  perform public.seed_position_titles(s);
  insert into public.staff (school_id, full_name, email, role) values (s, 'QA Office', 'qa-pos-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (s, 'QA Principal', 'qa-pos-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, role) values (s, 'QA Teacher', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', s, v_o), (pu, 'staff', 'QA Principal', s, v_p);
  insert into public.department (school_id, code, name) values (s, 'QAD', 'QA Dept') returning id into v_d;
  select id into v_title_head from public.position_title where school_id = s and access_type = 'head' and name = 'Principal';
  select id into v_title_dean from public.position_title where school_id = s and access_type = 'dean' and scope_level = 'faculty';
  if v_title_head is null or v_title_dean is null then raise exception 'FAIL setup: titles missing'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  -- the office sees the Principal title as givable while the principal has none
  r := public.my_setup_roles();
  if not (r ->> 'head_titles')::boolean then raise exception 'FAIL office is not offered the Principal title: %', r; end if;
  -- ...but only for the principal, not for anyone else
  ok := false; begin perform public.assign_position(v_t, v_title_head, null, null, null, current_date, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office gave the Principal title to a teacher'; end if;
  v_pos := public.assign_position(v_p, v_title_head, null, null, null, current_date, null, false);
  if v_pos is null then raise exception 'FAIL office could not give the principal the Principal title'; end if;
  r := public.my_setup_roles();
  if (r ->> 'head_titles')::boolean then raise exception 'FAIL Principal title still offered after it is given: %', r; end if;

  -- Dean in a college with no faculties: the first Dean gets the college's one faculty, its departments join it
  select count(*) into v_units from public.academic_unit where school_id = s;
  if v_units <> 0 then raise exception 'FAIL setup: faculties exist'; end if;
  v_pos := public.assign_position(v_t, v_title_dean, null, null, null, current_date, null, false);
  select count(*) into v_units from public.academic_unit where school_id = s;
  if v_units <> 1 then raise exception 'FAIL Dean: expected one faculty, found %', v_units; end if;
  if (select unit_id from public.staff_position where id = v_pos) is null then raise exception 'FAIL Dean has no faculty'; end if;
  if (select unit_id from public.department where id = v_d) is distinct from (select unit_id from public.staff_position where id = v_pos) then raise exception 'FAIL department not in the faculty'; end if;
  -- once faculties exist the faculty must be chosen again
  ok := false; begin perform public.assign_position(v_p, v_title_dean, null, null, null, current_date, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL second Dean without a faculty accepted'; end if;
end $$;
