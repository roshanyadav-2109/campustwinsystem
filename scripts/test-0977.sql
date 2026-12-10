-- Self-test for 0977 (the IT coordinator in Eternity Alumni). Rolled back by the harness; raises on failure.
--  A. the coordinator opens Alumni (my_org_list, my_context it = true) with NO alumni role;
--  B. roles: gives and removes viewer / moderator / chapter admin; never office admin or finance; never themselves, the
--     owner or another coordinator;
--  C. settings: API keys, webhook deliveries (no payload), calendar disconnect, the network's name;
--  D. data stays closed: alumni records, donations, raw webhook deliveries, tax details;
--  E. an ordinary member of the organisation who is not the coordinator is still refused.
do $t$
declare
  uc uuid := gen_random_uuid(); uc2 uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid();
  un uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o uuid; acc uuid; j jsonb; ok boolean; camp bigint; sc text[];
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-977-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uc2, 'qa-977-c2-' || uc2 || '@example.com', 'authenticated', 'authenticated'),
    (uo, 'qa-977-o-' || uo || '@example.com', 'authenticated', 'authenticated'), (ua, 'qa-977-a-' || ua || '@example.com', 'authenticated', 'authenticated'),
    (un, 'qa-977-n-' || un || '@example.com', 'authenticated', 'authenticated'), (ux, 'qa-977-x-' || ux || '@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (name, kind) values ('QA 977 Alumni', 'college') returning id into o;
  acc := core.account_of_org(o);
  if acc is null then raise exception '0977 setup: the organisation has no institution account'; end if;
  insert into core.subscription (org_id, product_code, status) values (o, 'alumni', 'active') on conflict do nothing;
  insert into core.membership (org_id, user_id, role, status) values
    (o, uo, 'owner', 'active'), (o, uc, 'member', 'active'), (o, uc2, 'member', 'active'), (o, ux, 'member', 'active');
  insert into alum.settings (org_id, display_name, pan) values (o, 'QA 977 Alumni', 'ABCDE1234F') on conflict (org_id) do nothing;
  insert into alum.role_grant (org_id, user_id, role) values (o, ua, 'office_admin');
  insert into core.it_coordinator (account_id, user_id) values (acc, uc), (acc, uc2);
  insert into alum.member (org_id, full_name, email, batch_year, status) values (o, 'QA 977 Alumnus', 'qa-977-alumnus@example.com', 2010, 'verified');
  insert into alum.campaign (org_id, title) values (o, 'QA 977 campaign') returning id into camp;
  insert into alum.donation (org_id, campaign_id, donor_name, amount, mode, donated_on) values (o, camp, 'QA donor', 5000, 'upi', current_date);
  sc := array[(alum._api_scopes())[1]];

  -- A. the coordinator opens Alumni, with no role
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not alum.it_config(o) then raise exception '0977 A1 not the coordinator here'; end if;
  if alum.role(o) is not null or alum.is_office(o) or alum.is_staff(o) then raise exception '0977 A2 the coordinator got an alumni role'; end if;
  if not exists (select 1 from alum.my_org_list() l where l.id = o) then raise exception '0977 A3 not in the organisation list'; end if;
  j := alum.my_context(o);
  if j is null or (j ->> 'it')::boolean is not true or jsonb_array_length(j -> 'roles') <> 0 then raise exception '0977 A4 context %', j; end if;

  -- B. roles
  perform alum.grant_role(o, 'qa-977-n-' || un || '@example.com', 'viewer', '{}');
  perform alum.grant_role(o, 'qa-977-n-' || un || '@example.com', 'moderator', '{}');
  perform alum.grant_role(o, 'qa-977-n-' || un || '@example.com', 'batch_admin', '{"batches": [2010]}');
  if (select count(*) from alum.list_roles(o) r where r.user_id = un) <> 3 then raise exception '0977 B1 the roles were not given (or not listed)'; end if;
  perform alum.revoke_role(o, un, 'moderator');
  ok := false; begin perform alum.grant_role(o, 'qa-977-n-' || un || '@example.com', 'office_admin', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0977 B2 gave the office admin role'; end if;
  ok := false; begin perform alum.grant_role(o, 'qa-977-n-' || un || '@example.com', 'finance', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0977 B3 gave the finance role'; end if;
  ok := false; begin perform alum.revoke_role(o, ua, 'office_admin'); exception when others then ok := true; end;
  if not ok then raise exception '0977 B4 removed an office admin'; end if;
  ok := false; begin perform alum.grant_role(o, 'qa-977-c-' || uc || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0977 B5 gave themselves a role'; end if;
  ok := false; begin perform alum.grant_role(o, 'qa-977-o-' || uo || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0977 B6 changed the owner'; end if;
  ok := false; begin perform alum.grant_role(o, 'qa-977-c2-' || uc2 || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0977 B7 changed another coordinator'; end if;
  if alum.role(o) is not null then raise exception '0977 B8 the coordinator ended up with a role'; end if;

  -- C. settings
  perform alum.api_key_create(o, 'QA 977 key', sc, null, null, 300);
  if not exists (select 1 from alum.api_key where org_id = o) then raise exception '0977 C1 API key'; end if;
  perform * from alum.webhook_deliveries(o);
  perform alum.meeting_disconnect(o, 'google');
  perform provider, account from alum.meeting_conn where org_id = o;
  j := alum.it_brand_save(o, 'QA 977 Network', '#112233');
  if j ->> 'ok' is null then raise exception '0977 C2 name and colour %', j; end if;

  -- D. data stays closed
  if exists (select 1 from alum.member where org_id = o) then raise exception '0977 D1 the coordinator reads alumni records'; end if;
  if exists (select 1 from alum.donation where org_id = o) then raise exception '0977 D2 the coordinator reads donations'; end if;
  if exists (select 1 from alum.webhook_delivery where org_id = o) then raise exception '0977 D3 raw webhook deliveries'; end if;
  if exists (select 1 from alum.settings where org_id = o) then raise exception '0977 D4 the coordinator reads the tax details'; end if;
  update alum.settings set pan = 'ZZZZZ9999Z' where org_id = o;

  -- E. an ordinary member is still refused
  reset role;
  if (select pan from alum.settings where org_id = o) <> 'ABCDE1234F' then raise exception '0977 D5 the coordinator changed the tax details'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if alum.it_config(o) then raise exception '0977 E1 an ordinary member counts as coordinator'; end if;
  if alum.my_context(o) is not null then raise exception '0977 E2 an ordinary member opens Alumni'; end if;
  ok := false; begin perform alum.grant_role(o, 'qa-977-n-' || un || '@example.com', 'viewer', '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0977 E3 an ordinary member gave a role'; end if;
  ok := false; begin perform alum.api_key_create(o, 'QA 977 x', sc, null, null, 300); exception when others then ok := true; end;
  if not ok then raise exception '0977 E4 an ordinary member made an API key'; end if;
  j := alum.it_brand_save(o, 'x', '#000000');
  if j ->> 'error' is null then raise exception '0977 E5 an ordinary member renamed the network'; end if;
  reset role;

  if has_function_privilege('authenticated', 'alum._api_head(uuid,text)', 'execute') then raise exception '0977 F1 _api_head is open'; end if;
  raise notice '0977 ok';
end $t$;
