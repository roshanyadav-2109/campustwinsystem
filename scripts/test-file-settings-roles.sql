-- Self-test for 0262 on Greenfield (8, a school). Rolled back.
--  * principal: homework rules yes; storage, hand-in storage, retention, invites no;
--  * office: storage owner settings only while there is no head; homework rules yes;
--  * once a head (Management) exists: office refused, head allowed.
begin;
do $$ declare pu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  v_p bigint; v_o bigint; v_m bigint; pol jsonb; ok boolean; cur text;
begin
  if exists (select 1 from public.staff where school_id = 8 and role = 'management' and left_on is null) then raise exception 'test needs Greenfield without a head'; end if;
  insert into auth.users (id, email, aud, role) values (pu, 'qa-fz-p@example.com', 'authenticated', 'authenticated'),
    (ou, 'qa-fz-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-fz-m@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA FZ Principal', 'qa-fz-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA FZ Office', 'qa-fz-o@example.com', 'office') returning id into v_o;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (pu, 'staff', 'QA FZ Principal', 8, v_p), (ou, 'staff', 'QA FZ Office', 8, v_o);
  select coalesce((select storage from public.file_policy where school_id = 8), 'campustwin') into cur;

  -- principal
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  pol := public.file_policy_get();
  if (public.my_file_roles() ->> 'storage')::boolean or not (public.my_file_roles() ->> 'homework')::boolean then raise exception 'FAIL principal roles %', public.my_file_roles(); end if;
  perform public.file_policy_set(cur, pol -> 'kinds', 7, true, true);   -- homework rules: allowed
  ok := false; begin perform public.file_policy_set(case when cur = 'campustwin' then 'google_drive' else 'campustwin' end, pol -> 'kinds', 7, true, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal changed storage'; end if;
  ok := false; begin perform public.file_student_policy_set('institution', true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal changed hand-in storage'; end if;
  ok := false; begin perform public.file_retention_set('forever', 0, 'forever', 0); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal changed retention'; end if;
  ok := false; begin perform public.file_hold_add(null, null, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal added a hold'; end if;
  reset role;

  -- office, no head yet: storage owner settings allowed
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (public.my_file_roles() ->> 'storage')::boolean then raise exception 'FAIL office should own storage with no head'; end if;
  perform public.file_student_policy_set('own_drive', true);
  perform public.file_retention_set('forever', 0, 'forever', 0);
  perform public.file_policy_set(cur, pol -> 'kinds', 6, true, true);
  reset role;

  -- add a head
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA FZ Head', 'qa-fz-m@example.com', 'management') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (mu, 'staff', 'QA FZ Head', 8, v_m);

  -- office now refused storage owner settings, still sets homework rules
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.my_file_roles() ->> 'storage')::boolean then raise exception 'FAIL office still owns storage with a head'; end if;
  ok := false; begin perform public.file_student_policy_set('institution', true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office changed hand-in storage with a head'; end if;
  ok := false; begin perform public.file_retention_set('forever', 0, 'forever', 0); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office changed retention with a head'; end if;
  perform public.file_policy_set(cur, pol -> 'kinds', 5, true, true);
  reset role;

  -- head: everything
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (public.my_file_roles() ->> 'storage')::boolean or not (public.my_file_roles() ->> 'homework')::boolean then raise exception 'FAIL head roles'; end if;
  perform public.file_student_policy_set('own_drive', true);
  perform public.file_retention_set('forever', 0, 'forever', 0);
  perform public.file_policy_set(cur, pol -> 'kinds', 5, true, true);
  reset role;
  raise notice 'file settings roles: OK';
end $$;
rollback;
