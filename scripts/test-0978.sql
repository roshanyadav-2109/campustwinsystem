-- Self-test for 0978 (the IT coordinator in Eternity Placement). Rolled back by the harness; raises on failure.
--  A. the coordinator opens Placement (my_org_list, my_context it = true) with NO placement role;
--  B. roles: gives and removes coordinator / viewer; never TPO head; never themselves, the owner or another coordinator;
--  C. settings: API keys, webhook deliveries (no payload), email sender, institution settings;
--  D. data stays closed: students, offers, raw webhook deliveries;
--  E. an ordinary member of the organisation who is not the coordinator is still refused.
do $t$
declare
  uc uuid := gen_random_uuid(); uc2 uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid();
  un uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o uuid; acc uuid; j jsonb; ok boolean; st bigint; co bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-978-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uc2, 'qa-978-c2-' || uc2 || '@example.com', 'authenticated', 'authenticated'),
    (uo, 'qa-978-o-' || uo || '@example.com', 'authenticated', 'authenticated'), (ua, 'qa-978-a-' || ua || '@example.com', 'authenticated', 'authenticated'),
    (un, 'qa-978-n-' || un || '@example.com', 'authenticated', 'authenticated'), (ux, 'qa-978-x-' || ux || '@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (name, kind) values ('QA 978 Placement', 'college') returning id into o;
  acc := core.account_of_org(o);
  if acc is null then raise exception '0978 setup: the organisation has no institution account'; end if;
  insert into core.subscription (org_id, product_code, status) values (o, 'placement', 'active') on conflict do nothing;
  insert into core.membership (org_id, user_id, role, status) values
    (o, uo, 'owner', 'active'), (o, uc, 'member', 'active'), (o, uc2, 'member', 'active'), (o, ux, 'member', 'active');
  insert into plc.settings (org_id, display_name) values (o, 'QA 978 Placement') on conflict (org_id) do nothing;
  insert into plc.role_grant (org_id, user_id, role) values (o, ua, 'tpo_head');
  insert into core.it_coordinator (account_id, user_id) values (acc, uc), (acc, uc2);
  insert into plc.student (org_id, roll_number, full_name) values (o, 'QA978-1', 'QA 978 Student') returning id into st;
  insert into plc.company (org_id, name) values (o, 'QA 978 Co') returning id into co;
  insert into plc.offer (org_id, student_id, company_id, title) values (o, st, co, 'Engineer');

  -- A. the coordinator opens Placement, with no role
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not plc.it_config(o) then raise exception '0978 A1 not the coordinator here'; end if;
  if plc.role(o) is not null or plc.has_role(o, 'viewer') then raise exception '0978 A2 the coordinator got a placement role'; end if;
  if not exists (select 1 from plc.my_org_list() l where l.id = o) then raise exception '0978 A3 not in the organisation list'; end if;
  j := plc.my_context(o);
  if j is null or (j ->> 'it')::boolean is not true or jsonb_array_length(j -> 'roles') <> 0 then raise exception '0978 A4 context %', j; end if;

  -- B. roles
  perform plc.grant_role(o, 'qa-978-n-' || un || '@example.com', 'viewer', '{}');
  perform plc.grant_role(o, 'qa-978-n-' || un || '@example.com', 'coordinator', '{}');
  if (select count(*) from plc.list_roles(o) r where r.user_id = un) <> 2 then raise exception '0978 B1 the roles were not given (or not listed)'; end if;
  perform plc.revoke_role(o, un, 'coordinator');
  ok := false; begin perform plc.grant_role(o, 'qa-978-n-' || un || '@example.com', 'tpo_head', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0978 B2 made a TPO head'; end if;
  ok := false; begin perform plc.revoke_role(o, ua, 'tpo_head'); exception when others then ok := true; end;
  if not ok then raise exception '0978 B3 removed a TPO head'; end if;
  ok := false; begin perform plc.grant_role(o, 'qa-978-c-' || uc || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0978 B4 gave themselves a role'; end if;
  ok := false; begin perform plc.grant_role(o, 'qa-978-o-' || uo || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0978 B5 changed the owner'; end if;
  ok := false; begin perform plc.grant_role(o, 'qa-978-c2-' || uc2 || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0978 B6 changed another coordinator'; end if;
  if plc.role(o) is not null then raise exception '0978 B7 the coordinator ended up with a role'; end if;

  -- C. settings
  perform plc.api_key_create(o, 'QA 978 key', array['companies:read'], null, null, 300);
  if not exists (select 1 from plc.api_key where org_id = o) then raise exception '0978 C1 API key'; end if;
  perform * from plc.webhook_deliveries(o);
  perform plc.mail_setting_save(o, 'QA Placement Cell', 'tpo@example.com');
  perform plc.save_settings(o, '{"display_name": "QA 978 Placement", "campuses": ["Main"], "departments": ["CSE"]}'::jsonb);
  if not exists (select 1 from plc.settings where org_id = o and 'CSE' = any (departments)) then raise exception '0978 C2 settings'; end if;

  -- D. data stays closed
  if exists (select 1 from plc.student where org_id = o) then raise exception '0978 D1 the coordinator reads students'; end if;
  if exists (select 1 from plc.offer where org_id = o) then raise exception '0978 D2 the coordinator reads offers'; end if;
  if exists (select 1 from plc.webhook_delivery where org_id = o) then raise exception '0978 D3 raw webhook deliveries'; end if;

  -- E. an ordinary member is still refused
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if plc.it_config(o) then raise exception '0978 E1 an ordinary member counts as coordinator'; end if;
  if plc.my_context(o) is not null then raise exception '0978 E2 an ordinary member opens Placement'; end if;
  ok := false; begin perform plc.grant_role(o, 'qa-978-n-' || un || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0978 E3 an ordinary member gave a role'; end if;
  ok := false; begin perform plc.api_key_create(o, 'QA 978 x', array['companies:read'], null, null, 300); exception when others then ok := true; end;
  if not ok then raise exception '0978 E4 an ordinary member made an API key'; end if;
  ok := false; begin perform plc.mail_setting_save(o, 'x', null); exception when others then ok := true; end;
  if not ok then raise exception '0978 E5 an ordinary member changed email'; end if;
  reset role;

  if has_function_privilege('authenticated', 'plc._api_head(uuid,text)', 'execute') then raise exception '0978 F1 _api_head is open'; end if;
  raise notice '0978 ok';
end $t$;
