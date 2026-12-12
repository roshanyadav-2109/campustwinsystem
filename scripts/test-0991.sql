-- Self-test for 0991 (IT coordinator saves gateway keys in CampusTwin too; the gateway change log for the Finance head). Rolled back; raises on failure.
--  A. CampusTwin: the coordinator adds a gateway and saves keys (one log row for keys + public ids), tests, cannot switch payment on;
--     the office gets a notice for a LIVE change and none for a test-mode one;
--  B. Finance: the coordinator adds a live gateway, saves keys, makes a webhook secret, tests, removes a test one: each is logged;
--  C. the Finance head / owner reads the log (both products, campus named) and gets the alert, which clears when seen and returns on a new live change;
--     the owner's own gateway actions are not logged;
--  D. nobody else reads it (coordinator, accountant, plain member, a teacher); the log is append-only; no key value is anywhere in it;
--  E. internal helpers are closed.
do $t$
declare
  uc uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  sc bigint; oc uuid; acc uuid; fo uuid; st_c bigint; st_f bigint; g bigint; g2 bigint; fg bigint; fg2 bigint; j jsonb; n int; n0 int; ok boolean; r text; v_last bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-990-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uo, 'qa-990-o-' || uo || '@example.com', 'authenticated', 'authenticated'),
    (ua, 'qa-990-a-' || ua || '@example.com', 'authenticated', 'authenticated'), (uz, 'qa-990-z-' || uz || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 990 College', 'qa-990-' || substr(md5(random()::text), 1, 8), true, 'school')
  returning id, org_id into sc, oc;
  acc := core.account_of_org(oc);
  insert into public.staff (school_id, full_name, role, erp_coordinator) values (sc, 'QA 990 Coordinator', 'support', true) returning id into st_c;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 990 Office', 'office') returning id into st_f;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uc, 'staff', 'QA 990 Coordinator', sc, st_c);
  insert into core.organisation (name, kind) values ('QA 990 Finance', 'college') returning id into fo;
  perform core.account_move_org(fo, acc, 'qa@example.com');
  insert into core.subscription (org_id, product_code, status) values (fo, 'finance', 'active') on conflict do nothing;
  insert into fin.settings (org_id, legal_name) values (fo, 'QA 990 Finance') on conflict (org_id) do nothing;
  insert into core.membership (org_id, user_id, role) values (fo, uo, 'owner'), (fo, uz, 'member'), (fo, uc, 'member');
  insert into fin.role_grant (org_id, user_id, role) values (fo, ua, 'accountant');
  insert into core.it_coordinator (account_id, user_id) values (acc, uc);
  -- the school's fees go to this Finance organisation (not its automatic Basic one)
  update core.link_fin_route set org_id = fo where account_id = acc and source_ref = 'school:' || sc;

  -- A. CampusTwin
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  g := public.add_payment_gateway('razorpay', 'live', 'Main', null);
  perform public.set_payment_gateway_keys(g, '{"key_secret":"qa990secretvalue","webhook_secret":"qa990hookvalue"}', '{"key_id":"rzp_live_qa990abcdef"}'::jsonb);
  perform public.note_gateway_test(g, true);
  g2 := public.add_payment_gateway('razorpay', 'test', 'Try', null);
  perform public.set_payment_gateway_config(g2, '{"key_id":"rzp_test_qa990abcdef"}'::jsonb);
  ok := false; begin perform public.set_active_gateway(g, array['razorpay']); exception when others then ok := true; end;
  if not ok then raise exception '0991 A1 the coordinator switched online payment on'; end if;
  ok := false; begin perform public.save_payment_profile('{"legal_name":"x"}'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception '0991 A2 the coordinator changed the payment profile'; end if;
  if (public.it_gateways() -> 'rows' -> 0 -> 'config') is null then raise exception '0991 A3 it_gateways has no config'; end if;
  reset role;
  if not (select secret_id is not null from fees.payment_gateway where id = g) then raise exception '0991 A4 keys not saved'; end if;
  select count(*) into n from fin.gateway_change where school_id = sc and gateway_ref = g::text;
  if n <> 3 then raise exception '0991 A5 expected 3 rows for the live gateway (added, keys, test), got %', n; end if;
  if exists (select 1 from fin.gateway_change where gateway_ref = g::text and action = 'settings_saved') then raise exception '0991 A6 keys and public ids logged twice'; end if;
  if not exists (select 1 from fin.gateway_change where gateway_ref = g2::text and action = 'settings_saved' and not alert) then raise exception '0991 A7 test-mode settings row'; end if;
  if (select count(*) from fin.gateway_change where school_id = sc and alert) <> 2 then raise exception '0991 A8 alerts: live added and live keys only'; end if;
  if not exists (select 1 from fin.gateway_change where gateway_ref = g::text and org_id = fo and source = 'campustwin' and actor_name = 'QA 990 Coordinator') then
    raise exception '0991 A9 row not tied to the Finance organisation or the coordinator';
  end if;
  select count(*) into n from comms.notification where staff_id = st_f and event_key = 'gateway_change';
  if n <> 2 then raise exception '0991 A10 the office should get 2 notices (live added, live keys), got %', n; end if;

  -- B. Finance
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  fg := fin.fee_gw_add(fo, 'razorpay', 'live', 'Fees live');
  r := fin.fee_gw_save_keys(fo, fg, '{"key_id":"rzp_live_qa990fin123"}'::jsonb, '{"key_secret":"qa990finsecret"}'::jsonb, null, 'QA 990 Finance');
  if r is not null then raise exception '0991 B1 keys went for approval: %', r; end if;
  if fin.fee_gw_webhook_secret(fo, fg, false) is null then raise exception '0991 B2 no webhook secret'; end if;
  perform fin.fee_gw_test_result(fo, fg, false);
  fg2 := fin.fee_gw_add(fo, 'razorpay', 'test', 'Fees test');
  perform fin.fee_gw_remove(fo, fg2);
  reset role;
  select count(*) into n from fin.gateway_change where source = 'finance' and org_id = fo;
  if n <> 6 then raise exception '0991 B3 expected 6 Finance rows (add, keys, webhook, test, add, remove), got %: %', n, (select string_agg(action || ' ' || coalesce(mode, '?'), ', ' order by id) from fin.gateway_change where source = 'finance' and org_id = fo); end if;
  if (select count(*) from fin.gateway_change where source = 'finance' and org_id = fo and alert) <> 3 then raise exception '0991 B4 live add, keys and webhook alert; the test result, the test add and its removal do not'; end if;

  -- C. the Finance head / owner
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := fin.gateway_changes(fo);
  if j ->> 'ok' is null or jsonb_array_length(j -> 'rows') <> 11 then raise exception '0991 C1 the owner sees % rows: %', jsonb_array_length(j -> 'rows'), j ->> 'error'; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'source' = 'campustwin' and x ->> 'campus' = 'QA 990 College') then raise exception '0991 C2 CampusTwin rows or campus name missing'; end if;
  if (select count(*) from fin.gateway_change where org_id = fo) <> 11 then raise exception '0991 C3 direct read by the owner'; end if;
  j := fin.gateway_alerts(fo);
  if (j ->> 'count')::int <> 5 or jsonb_array_length(j -> 'items') <> 3 then raise exception '0991 C4 alerts %', j; end if;
  perform fin.gateway_alerts_seen(fo);
  if (fin.gateway_alerts(fo) ->> 'count')::int <> 0 then raise exception '0991 C5 alerts not cleared'; end if;
  -- the owner's own gateway action is not logged
  select count(*) into n0 from fin.gateway_change where org_id = fo;
  perform fin.fee_gw_test_result(fo, fg, true);
  if (select count(*) from fin.gateway_change where org_id = fo) <> n0 then raise exception '0991 C6 the owner''s own action was logged'; end if;
  reset role;
  -- a new live change brings the alert back
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  r := fin.fee_gw_save_keys(fo, fg, '{"key_id":"rzp_live_qa990fin456"}'::jsonb, '{"key_secret":"qa990finsecret2"}'::jsonb, null, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (fin.gateway_alerts(fo) ->> 'count')::int <> 1 then raise exception '0991 C7 new live change gave no alert: %', fin.gateway_alerts(fo); end if;
  reset role;

  -- D. nobody else
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if fin.gateway_changes(fo) ->> 'error' is null then raise exception '0991 D1 the coordinator reads the log'; end if;
  if (select count(*) from fin.gateway_change) <> 0 then raise exception '0991 D2 the coordinator reads the log rows'; end if;
  if (fin.gateway_alerts(fo) ->> 'count')::int <> 0 then raise exception '0991 D3 the coordinator gets the alert'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if fin.gateway_changes(fo) ->> 'error' is null then raise exception '0991 D4 an accountant reads the log'; end if;
  if (select count(*) from fin.gateway_change) <> 0 then raise exception '0991 D5 an accountant reads the log rows'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uz, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if fin.gateway_changes(fo) ->> 'error' is null then raise exception '0991 D6 a member reads the log'; end if;
  if (select count(*) from fin.gateway_change) <> 0 then raise exception '0991 D7 a member reads the log rows'; end if;
  ok := false; begin insert into fin.gateway_change (org_id, source, action, summary) values (fo, 'finance', 'added', 'x'); exception when others then ok := true; end;
  if not ok then raise exception '0991 D8 a member wrote a log row'; end if;
  ok := false; begin perform public.add_payment_gateway('razorpay', 'test', null, null); exception when others then ok := true; end;
  if not ok then raise exception '0991 D9 a plain login added a CampusTwin gateway'; end if;
  reset role;
  ok := false; begin update fin.gateway_change set summary = 'changed' where org_id = fo; exception when others then ok := true; end;
  if not ok then raise exception '0991 D10 the log can be edited'; end if;
  ok := false; begin delete from fin.gateway_change where org_id = fo; exception when others then ok := true; end;
  if not ok then raise exception '0991 D11 the log can be deleted'; end if;
  if exists (select 1 from fin.gateway_change c where to_jsonb(c)::text ~* 'qa990secret|qa990hook|qa990finsecret|qa990fin123|qa990fin456|qa990abcdef') then raise exception '0991 D12 a key value is in the log'; end if;
  if exists (select 1 from comms.notification where staff_id = st_f and (body ~* 'qa990' or title ~* 'qa990')) then raise exception '0991 D13 a key value is in a notice'; end if;

  -- E. helpers closed
  if has_function_privilege('authenticated', 'fin._gw_log(uuid,bigint,text,text,text,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'fin._gw_log_it(uuid,bigint,text,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'fin._gw_log_ct(bigint,text)', 'execute')
     or has_function_privilege('anon', 'public.add_payment_gateway(text,text,text,text)', 'execute')
     or has_function_privilege('anon', 'fin.gateway_changes(uuid,integer)', 'execute') then raise exception '0991 E1 a helper is open'; end if;
  raise notice 'test-0991: ALL PASS';
end $t$;
