-- Self-test for 0975 (the IT coordinator in Eternity Operations). Rolled back; raises on failure.
--  A. the CampusTwin IT coordinator (school tick) opens Operations as the coordinator alone: it / it_only, no area;
--  B. roles: gives and ends unit staff access; never a unit head, an area head role, the principal, or themselves;
--  C. settings: student machine settings, add / change / new secret / switch off a student machine, the machine list;
--  D. no data: student punches (list and day report), the activity log, purchase limits, hostels;
--  E. sign-in help list; a staff member who is not the coordinator is refused; the office keeps the punch report.
do $t$
declare
  uc uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  sc bigint; st_c bigint; st_h bigint; st_n bigint; st_z bigint; st_f bigint; v_unit bigint; v_us bigint; j jsonb; n int; ok boolean; v_dev bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-975-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uh, 'qa-975-h-' || uh || '@example.com', 'authenticated', 'authenticated'),
    (un, 'qa-975-n-' || un || '@example.com', 'authenticated', 'authenticated'), (uz, 'qa-975-z-' || uz || '@example.com', 'authenticated', 'authenticated'),
    (uf, 'qa-975-f-' || uf || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 975 School', 'qa-975-' || substr(md5(random()::text), 1, 8), true) returning id into sc;
  insert into public.staff (school_id, full_name, email, role, erp_coordinator) values (sc, 'QA 975 Coord', 'qa-975-c-' || uc || '@example.com', 'subject_teacher', true) returning id into st_c;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 975 Head', 'qa-975-h-' || uh || '@example.com', 'principal') returning id into st_h;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 975 Member', 'qa-975-n-' || un || '@example.com', 'subject_teacher') returning id into st_n;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 975 Other', 'qa-975-z-' || uz || '@example.com', 'subject_teacher') returning id into st_z;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 975 Office', 'qa-975-f-' || uf || '@example.com', 'office') returning id into st_f;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (uc, 'staff', 'QA 975 Coord', sc, st_c), (uh, 'staff', 'QA 975 Head', sc, st_h), (un, 'staff', 'QA 975 Member', sc, st_n),
    (uz, 'staff', 'QA 975 Other', sc, st_z), (uf, 'staff', 'QA 975 Office', sc, st_f);
  insert into ops.ops_unit (school_id, kind, name) values (sc, 'gate', 'QA 975 Gate') returning id into v_unit;
  insert into ops.ops_audit (school_id, action, area, label) values (sc, 'qa', 'gate', 'QA 975 activity');

  -- A. entry
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.ops_nav();
  if j is null or not coalesce((j ->> 'it')::boolean, false) or not coalesce((j ->> 'it_only')::boolean, false) or not (j ->> 'admin')::boolean then
    raise exception '0975 A1 the coordinator is not it / it_only: %', j;
  end if;
  if j ->> 'org_id' is null then raise exception '0975 A2 no organisation for the IT pages'; end if;
  if jsonb_array_length(j -> 'read_areas') <> 0 or jsonb_array_length(j -> 'write_areas') <> 0 then raise exception '0975 A3 the coordinator reads areas: %', j; end if;

  -- B. roles
  v_us := public.ops_unit_staff_set(v_unit, st_n, 'staff', null, null);
  ok := false; begin perform public.ops_unit_staff_set(v_unit, st_n, 'head', null, null); exception when others then ok := true; end;
  if not ok then raise exception '0975 B1 the coordinator made a unit head'; end if;
  ok := false; begin perform public.ops_unit_staff_set(v_unit, st_h, 'viewer', null, null); exception when others then ok := true; end;
  if not ok then raise exception '0975 B2 the coordinator changed the principal'; end if;
  ok := false; begin perform public.ops_unit_staff_set(v_unit, st_c, 'viewer', null, null); exception when others then ok := true; end;
  if not ok then raise exception '0975 B3 the coordinator gave themselves access'; end if;
  ok := false; begin perform public.ops_grant_set(st_n, 'hostel_head', null, null); exception when others then ok := true; end;
  if not ok then raise exception '0975 B4 the coordinator gave an area head role'; end if;

  -- E (part). sign-in help list, while the member has a unit role
  j := public.ops_it_logins();
  if j ->> 'ok' is null or not exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'user_id' = un::text) then
    raise exception '0975 E1 logins %', j;
  end if;
  perform public.ops_unit_staff_end(v_us, true);

  -- C. settings
  perform public.ops_machine_settings_save(true, true, 'admission', 5, false, null, false, 3);
  if not (public.ops_machine_settings() ->> 'students_on')::boolean then raise exception '0975 C1 settings not saved'; end if;
  j := public.ops_machine_add('QA 975 Gate machine', 'other', null, null, 'entry', v_unit, 'auto', 'Asia/Kolkata');
  v_dev := (j ->> 'id')::bigint;
  perform public.ops_machine_save(v_dev, 'QA 975 Main gate', 'entry', v_unit, true, 'auto', 'Asia/Kolkata');
  if public.ops_machine_rotate(v_dev) is null then raise exception '0975 C2 no new secret'; end if;
  perform public.ops_machine_set_active(v_dev, false);
  if jsonb_array_length(public.ops_machine_list()) <> 1 then raise exception '0975 C3 machine list'; end if;
  perform public.ops_machine_unmatched();

  -- D. no data
  ok := false; begin perform public.ops_machine_day_report(current_date); exception when others then ok := true; end;
  if not ok then raise exception '0975 D1 the coordinator reads the student punch report'; end if;
  ok := false; begin perform public.ops_machine_punches(current_date, null); exception when others then ok := true; end;
  if not ok then raise exception '0975 D2 the coordinator reads student punches'; end if;
  select count(*) into n from ops.ops_audit where school_id = sc;
  if n <> 0 then raise exception '0975 D3 the coordinator reads the activity log'; end if;
  ok := false; begin perform public.ops_purchase_rule_set(1000, 2000); exception when others then ok := true; end;
  if not ok then raise exception '0975 D4 the coordinator set purchase limits'; end if;
  begin
    j := public.ops_hostel_list();
    if j is not null and jsonb_typeof(j) = 'array' and jsonb_array_length(j) > 0 then raise exception '0975 D5 the coordinator lists hostels'; end if;
  exception when raise_exception then
    if sqlerrm like '0975%' then raise; end if;
  end;
  reset role;

  -- E. a staff member who is not the coordinator; the office still reads punches
  perform set_config('request.jwt.claims', json_build_object('sub', uz, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  ok := false; begin perform public.ops_unit_staff_set(v_unit, st_n, 'staff', null, null); exception when others then ok := true; end;
  if not ok then raise exception '0975 E2 a plain staff member gave access'; end if;
  if public.ops_it_logins() ->> 'error' is null then raise exception '0975 E3 a plain staff member sees the logins'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if coalesce((public.ops_nav() ->> 'it_only')::boolean, false) then raise exception '0975 E4 the office counted as coordinator only'; end if;
  perform public.ops_machine_punches(current_date, null);
  select count(*) into n from ops.ops_audit where school_id = sc;
  if n <> 1 then raise exception '0975 E5 the office lost the activity log'; end if;
  reset role;
  if has_function_privilege('authenticated', 'app._ops_it_protected_staff(bigint,bigint)', 'execute') then raise exception '0975 E6 helper open'; end if;
  raise notice 'test-0975: ALL PASS';
end $t$;
