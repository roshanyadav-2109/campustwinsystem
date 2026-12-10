-- Self-test for 0973 (the IT coordinator in Eternity Finance). Rolled back; raises on failure.
--  A. entry: the coordinator sees the Finance organisation (it = true) with no role;
--  B. roles: gives and removes an Accountant, limits it to campuses; never a Finance Head or an Approver, never themselves,
--     never the owner login or the CampusTwin head;
--  C. settings: API key and webhook; payment gateway keys (the settlement account stays as it was), webhook secret, test result,
--     remove; switching online payment on stays with the owner / Finance Head;
--  D. no data: accounts, the audit trail, the old bank-link gateway, key rows read directly: nothing;
--  E. sign-in help list; a plain member of the organisation is refused everything; helpers closed.
do $t$
declare
  uc uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  sc bigint; oc uuid; acc uuid; fo uuid; st_h bigint; v_bank bigint; v_gw bigint; j jsonb; n int; ok boolean; r text;
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-973-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uh, 'qa-973-h-' || uh || '@example.com', 'authenticated', 'authenticated'),
    (uo, 'qa-973-o-' || uo || '@example.com', 'authenticated', 'authenticated'), (un, 'qa-973-n-' || un || '@example.com', 'authenticated', 'authenticated'),
    (uz, 'qa-973-z-' || uz || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 973 College', 'qa-973-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id, org_id into sc, oc;
  acc := core.account_of_org(oc);
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 973 Head', 'qa-973-h-' || uh || '@example.com', 'principal') returning id into st_h;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uh, 'staff', 'QA 973 Head', sc, st_h);
  insert into core.organisation (name, kind) values ('QA 973 Finance', 'college') returning id into fo;
  perform core.account_move_org(fo, acc, 'qa@example.com');
  insert into core.subscription (org_id, product_code, status) values (fo, 'finance', 'active') on conflict do nothing;
  insert into fin.settings (org_id, legal_name) values (fo, 'QA 973 Finance') on conflict (org_id) do nothing;
  insert into core.membership (org_id, user_id, role) values (fo, uo, 'owner'), (fo, uc, 'member'), (fo, uz, 'member'), (fo, uh, 'member');
  insert into core.it_coordinator (account_id, user_id) values (acc, uc);
  insert into fin.account (org_id, code, name, root_type, account_type) values (fo, '1100', 'QA 973 Bank', 'asset', 'bank') returning id into v_bank;

  -- A. entry
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not exists (select 1 from fin.my_org_list() l where l.id = fo) then raise exception '0973 A1 the coordinator does not see the organisation'; end if;
  j := fin.my_context(fo);
  if j is null or not (j ->> 'it')::boolean then raise exception '0973 A2 no it flag: %', j; end if;
  if j ->> 'role' is not null or jsonb_array_length(j -> 'roles') <> 0 then raise exception '0973 A3 the coordinator got a role: %', j; end if;
  if fin.has_role(fo, 'viewer') or fin.has_role(fo, 'auditor') then raise exception '0973 A4 coordinator counts as a data role'; end if;

  -- B. roles
  perform fin.grant_role(fo, 'qa-973-n-' || un || '@example.com', 'accountant');
  if not exists (select 1 from fin.list_roles(fo) x where x.user_id = un and x.role = 'accountant') then raise exception '0973 B1 role not given'; end if;
  if fin.role_campus_info(fo) is null then raise exception '0973 B2 no campus info for the coordinator'; end if;
  perform fin.set_role_campuses(fo, un, 'accountant', '{}');
  ok := false; begin perform fin.grant_role(fo, 'qa-973-n-' || un || '@example.com', 'finance_head'); exception when others then ok := true; end;
  if not ok then raise exception '0973 B3 the coordinator made a Finance Head'; end if;
  ok := false; begin perform fin.grant_role(fo, 'qa-973-n-' || un || '@example.com', 'approver'); exception when others then ok := true; end;
  if not ok then raise exception '0973 B4 the coordinator made an Approver'; end if;
  ok := false; begin perform fin.grant_role(fo, 'qa-973-c-' || uc || '@example.com', 'accountant'); exception when others then ok := true; end;
  if not ok then raise exception '0973 B5 the coordinator gave themselves a role'; end if;
  ok := false; begin perform fin.grant_role(fo, 'qa-973-o-' || uo || '@example.com', 'viewer'); exception when others then ok := true; end;
  if not ok then raise exception '0973 B6 the coordinator changed the owner login'; end if;
  ok := false; begin perform fin.grant_role(fo, 'qa-973-h-' || uh || '@example.com', 'viewer'); exception when others then ok := true; end;
  if not ok then raise exception '0973 B7 the coordinator changed the head'; end if;
  perform fin.revoke_role(fo, un, 'accountant');
  if exists (select 1 from fin.list_roles(fo) x where x.user_id = un) then raise exception '0973 B8 role not removed'; end if;

  -- C. settings
  j := fin.api_key_create(fo, 'QA 973 key', array['accounts:read'], null, null, 300);
  if j ->> 'key' is null then raise exception '0973 C1 no key %', j; end if;
  perform fin.api_key_revoke(fo, (j ->> 'id')::bigint);
  j := fin.webhook_endpoint_add(fo, 'https://example.com/qa-973', array(select e from unnest(fin._webhook_events()) e limit 1), 'QA');
  if j ->> 'secret' is null then raise exception '0973 C2 no webhook %', j; end if;
  perform fin.webhook_endpoint_remove(fo, (j ->> 'id')::bigint);
  j := fin.it_developer(fo);
  if j ->> 'ok' is null or jsonb_array_length(j -> 'keys') <> 1 then raise exception '0973 C3 developer lists %', j; end if;
  v_gw := fin.fee_gw_add(fo, 'razorpay', 'test', 'QA');
  r := fin.fee_gw_save_keys(fo, v_gw, '{"key_id":"rzp_test_qa973abcdef"}'::jsonb, '{"key_secret":"qa973secret"}'::jsonb, v_bank, null);
  if r is not null then raise exception '0973 C4 keys went for approval: %', r; end if;
  if fin.fee_gw_webhook_secret(fo, v_gw, false) is null then raise exception '0973 C5 no webhook secret'; end if;
  perform fin.fee_gw_test_result(fo, v_gw, true);
  if jsonb_array_length(fin.fee_gw_list(fo)) <> 1 then raise exception '0973 C6 gateway list'; end if;
  ok := false; begin perform fin.fee_gw_activate(fo, v_gw); exception when others then ok := true; end;
  if not ok then raise exception '0973 C7 the coordinator switched online payment on'; end if;
  ok := false; begin perform fin.gateway_profile_save(fo, '{"legal_name":"x"}'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception '0973 C8 the coordinator changed the gateway application'; end if;
  reset role;
  if (select g.receipt_account from fin.gateway_setting g where g.id = v_gw) is not null then raise exception '0973 C9 the coordinator set the settlement account'; end if;
  if (select g.tested_ok from fin.gateway_setting g where g.id = v_gw) is distinct from true then raise exception '0973 C10 test result not kept'; end if;
  set local role authenticated;
  perform fin.fee_gw_remove(fo, v_gw);

  -- D. no data
  select count(*) into n from fin.account where org_id = fo;
  if n <> 0 then raise exception '0973 D1 the coordinator reads the chart of accounts'; end if;
  select count(*) into n from fin.audit_event where org_id = fo;
  if n <> 0 then raise exception '0973 D2 the coordinator reads the audit trail'; end if;
  select count(*) into n from fin.api_key where org_id = fo;
  if n <> 0 then raise exception '0973 D3 the coordinator reads key rows directly'; end if;
  ok := false; begin perform fin.gateway_get(fo); exception when others then ok := true; end;
  if not ok then raise exception '0973 D4 the coordinator reads the bank-link gateway'; end if;

  -- E. sign-in help list
  j := fin.it_logins(fo);
  if j ->> 'ok' is null then raise exception '0973 E1 logins refused %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'user_id' = uo::text and (x ->> 'protected')::boolean) then
    raise exception '0973 E2 the owner login is not marked protected';
  end if;
  reset role;

  -- a plain member is refused
  perform set_config('request.jwt.claims', json_build_object('sub', uz, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if fin.my_context(fo) is not null then raise exception '0973 E3 a member opens Finance'; end if;
  ok := false; begin perform fin.grant_role(fo, 'qa-973-n-' || un || '@example.com', 'viewer'); exception when others then ok := true; end;
  if not ok then raise exception '0973 E4 a member gave a role'; end if;
  if fin.it_developer(fo) ->> 'error' is null then raise exception '0973 E5 a member sees the developer lists'; end if;
  if fin.it_logins(fo) ->> 'error' is null then raise exception '0973 E6 a member sees the logins'; end if;
  ok := false; begin perform fin.fee_gw_add(fo, 'razorpay', 'test', 'QA'); exception when others then ok := true; end;
  if not ok then raise exception '0973 E7 a member added a gateway'; end if;
  reset role;
  if has_function_privilege('authenticated', 'fin._api_head(uuid,text)', 'execute') then raise exception '0973 E8 _api_head is open'; end if;
  raise notice 'test-0973: ALL PASS';
end $t$;
