-- Self-test for 0974 (the IT coordinator in Eternity HR). Rolled back; raises on failure.
--  A. entry: the coordinator sees the HR organisation (it = true) with no role and is not an HR admin;
--  B. roles: gives, limits and removes an HR Executive; never an HR Head, never themselves, never the owner login or the head;
--  C. settings: API key (not with payroll access) and webhook; attendance machine add, rename, switch off, new secret, addresses,
--     remove; an unknown code linked to an employee chosen from number + name only;
--  D. no data: employees, employee work records, the punch log, payslips: nothing;
--  E. sign-in help list; a plain member is refused everything; helpers closed.
do $t$
declare
  uc uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  sc bigint; oc uuid; acc uuid; ho uuid; st_h bigint; e1 bigint; j jsonb; n int; ok boolean; v_dev bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-974-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uh, 'qa-974-h-' || uh || '@example.com', 'authenticated', 'authenticated'),
    (uo, 'qa-974-o-' || uo || '@example.com', 'authenticated', 'authenticated'), (un, 'qa-974-n-' || un || '@example.com', 'authenticated', 'authenticated'),
    (uz, 'qa-974-z-' || uz || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 974 College', 'qa-974-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id, org_id into sc, oc;
  acc := core.account_of_org(oc);
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 974 Head', 'qa-974-h-' || uh || '@example.com', 'principal') returning id into st_h;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uh, 'staff', 'QA 974 Head', sc, st_h);
  insert into core.organisation (name, kind) values ('QA 974 HR', 'college') returning id into ho;
  perform core.account_move_org(ho, acc, 'qa@example.com');
  insert into core.subscription (org_id, product_code, status) values (ho, 'hr', 'active') on conflict do nothing;
  insert into hr.settings (org_id, brand_name) values (ho, 'QA 974 HR') on conflict (org_id) do nothing;
  insert into core.membership (org_id, user_id, role) values (ho, uo, 'owner'), (ho, uc, 'member'), (ho, uz, 'member'), (ho, uh, 'member');
  insert into core.it_coordinator (account_id, user_id) values (acc, uc);
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender) values (ho, 'QA974E1', 'QA 974 Employee', '2022-01-01', 'female') returning id into e1;
  insert into hr.employee_work (org_id, employee_id, device_code) values (ho, e1, '974001') on conflict (org_id, employee_id) do update set device_code = excluded.device_code;

  -- A. entry
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not exists (select 1 from hr.my_org_list() l where l.id = ho) then raise exception '0974 A1 the coordinator does not see the organisation'; end if;
  j := hr.my_context(ho);
  if j is null or not (j ->> 'it')::boolean then raise exception '0974 A2 no it flag: %', j; end if;
  if jsonb_array_length(j -> 'roles') <> 0 or (j ->> 'is_admin')::boolean then raise exception '0974 A3 the coordinator got a role: %', j; end if;
  if hr.is_admin(ho) or hr.has_role(ho, 'hr_exec') or hr.has_role(ho, 'payroll') then raise exception '0974 A4 coordinator counts as a data role'; end if;

  -- B. roles
  perform hr.grant_role(ho, 'qa-974-n-' || un || '@example.com', 'hr_exec');
  if not exists (select 1 from hr.list_roles(ho) x where x.user_id = un and x.role = 'hr_exec') then raise exception '0974 B1 role not given'; end if;
  if hr.role_campus_info(ho) is null then raise exception '0974 B2 no campus info for the coordinator'; end if;
  perform hr.set_role_campuses(ho, un, 'hr_exec', '{}');
  ok := false; begin perform hr.grant_role(ho, 'qa-974-n-' || un || '@example.com', 'hr_head'); exception when others then ok := true; end;
  if not ok then raise exception '0974 B3 the coordinator made an HR Head'; end if;
  ok := false; begin perform hr.grant_role(ho, 'qa-974-c-' || uc || '@example.com', 'hr_exec'); exception when others then ok := true; end;
  if not ok then raise exception '0974 B4 the coordinator gave themselves a role'; end if;
  ok := false; begin perform hr.grant_role(ho, 'qa-974-o-' || uo || '@example.com', 'payroll'); exception when others then ok := true; end;
  if not ok then raise exception '0974 B5 the coordinator changed the owner login'; end if;
  ok := false; begin perform hr.grant_role(ho, 'qa-974-h-' || uh || '@example.com', 'accounts'); exception when others then ok := true; end;
  if not ok then raise exception '0974 B6 the coordinator changed the head'; end if;
  perform hr.revoke_role(ho, un, 'hr_exec');
  if exists (select 1 from hr.list_roles(ho) x where x.user_id = un) then raise exception '0974 B7 role not removed'; end if;

  -- C. settings
  j := hr.api_key_create(ho, 'QA 974 key', array[(select s from unnest(hr._api_scopes()) s where s <> 'payroll:read' limit 1)], null, null);
  if j ->> 'key' is null then raise exception '0974 C1 no key %', j; end if;
  perform hr.api_key_revoke(ho, (j ->> 'id')::bigint);
  ok := false; begin perform hr.api_key_create(ho, 'QA 974 pay', array['payroll:read'], null, null); exception when others then ok := true; end;
  if not ok then raise exception '0974 C2 the coordinator made a key with payroll access'; end if;
  j := hr.webhook_endpoint_add(ho, 'https://example.com/qa-974', array(select e from unnest(hr._webhook_events()) e limit 1), 'QA');
  if j ->> 'secret' is null then raise exception '0974 C3 no webhook %', j; end if;
  perform hr.webhook_endpoint_remove(ho, (j ->> 'id')::bigint);
  if hr.it_developer(ho) ->> 'ok' is null then raise exception '0974 C4 developer lists refused'; end if;
  j := hr.punch_device_add(ho, 'QA 974 Gate', 'zkteco', 'QA974SN' || substr(md5(random()::text), 1, 6), 'iClock', 'Gate', 'Asia/Kolkata');
  v_dev := (j ->> 'id')::bigint;
  perform hr.punch_device_rename(ho, v_dev, 'QA 974 Main gate', 'North');
  perform hr.punch_device_set_active(ho, v_dev, false);
  if hr.punch_device_rotate(ho, v_dev) is null then raise exception '0974 C5 no new secret'; end if;
  perform hr.punch_device_ips(ho, v_dev, array['203.0.113.5'], true);
  perform hr.punch_device_use(ho, v_dev, sc, false);
  j := hr.it_machines(ho);
  if j ->> 'ok' is null or jsonb_array_length(j -> 'rows') <> 1 or (j -> 'rows' -> 0 ->> 'name') <> 'QA 974 Main gate' then raise exception '0974 C6 machines %', j; end if;
  if (j -> 'rows' -> 0) ? 'token_hash' then raise exception '0974 C7 the machine secret is listed'; end if;
  perform hr.punch_unknown_codes(ho);
  j := hr.it_employee_codes(ho);
  if j ->> 'ok' is null or (select array_agg(k order by k) from jsonb_object_keys(j -> 'rows' -> 0) k) <> array['code', 'id', 'name'] then
    raise exception '0974 C8 the employee picker shows more than number and name: %', j;
  end if;
  perform hr.punch_map_code(ho, '974999', e1);
  perform hr.punch_device_remove(ho, v_dev);

  -- D. no data
  select count(*) into n from hr.employee where org_id = ho;
  if n <> 0 then raise exception '0974 D1 the coordinator reads employees'; end if;
  select count(*) into n from hr.employee_work where org_id = ho;
  if n <> 0 then raise exception '0974 D2 the coordinator reads employee work records'; end if;
  ok := false; begin perform hr.punch_log(ho, current_date, null); exception when others then ok := true; end;
  if not ok then raise exception '0974 D3 the coordinator reads the punch log'; end if;
  n := 0; begin select count(*) into n from hr.payslip where org_id = ho; exception when insufficient_privilege then n := 0; end;
  if n <> 0 then raise exception '0974 D4 payslips'; end if;

  -- E. sign-in help list
  j := hr.it_logins(ho);
  if j ->> 'ok' is null then raise exception '0974 E1 logins refused %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'user_id' = uh::text and (x ->> 'protected')::boolean) then
    raise exception '0974 E2 the head is not marked protected';
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uz, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if hr.my_context(ho) is not null then raise exception '0974 E3 a member opens HR'; end if;
  begin perform hr.grant_role(ho, 'qa-974-n-' || un || '@example.com', 'hr_exec'); exception when others then null; end;
  reset role;
  if exists (select 1 from hr.role_grant g where g.org_id = ho and g.user_id = un) then raise exception '0974 E4 a member gave a role'; end if;
  set local role authenticated;
  if hr.it_machines(ho) ->> 'error' is null or hr.it_logins(ho) ->> 'error' is null or hr.it_employee_codes(ho) ->> 'error' is null then
    raise exception '0974 E5 a member sees IT lists';
  end if;
  ok := false; begin perform hr.punch_device_add(ho, 'X', 'other', null, null, null, 'Asia/Kolkata'); exception when others then ok := true; end;
  if not ok then raise exception '0974 E6 a member added a machine'; end if;
  reset role;
  if has_function_privilege('authenticated', 'hr._webhook_head(uuid)', 'execute') then raise exception '0974 E7 _webhook_head is open'; end if;
  raise notice 'test-0974: ALL PASS';
end $t$;
