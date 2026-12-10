-- Self-test for 0976 (the IT coordinator in Eternity Desk). Rolled back by the harness; raises on failure.
--  A. the coordinator opens the desk (my_org_list, my_context it = true) with NO desk role;
--  B. roles: gives and removes an ordinary role (agent, viewer) and campus-limits it; never desk admin, committee member or
--     ombudsperson; never themselves, the owner or another coordinator;
--  C. settings: request types, teams, forms, categories, hours, holidays (rows), email sending (mail_provider_get), the
--     starter set and default service levels, API keys and webhook deliveries;
--  D. data stays closed: tickets, the block list (people's emails), the raw webhook deliveries, the help-page settings;
--  E. an ordinary member of the organisation who is not the coordinator is still refused; a desk admin still gives committee roles.
do $t$
declare
  uc uuid := gen_random_uuid(); uc2 uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid();
  un uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o uuid; acc uuid; j jsonb; n int; ok boolean;
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-976-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uc2, 'qa-976-c2-' || uc2 || '@example.com', 'authenticated', 'authenticated'),
    (uo, 'qa-976-o-' || uo || '@example.com', 'authenticated', 'authenticated'), (ua, 'qa-976-a-' || ua || '@example.com', 'authenticated', 'authenticated'),
    (un, 'qa-976-n-' || un || '@example.com', 'authenticated', 'authenticated'), (um, 'qa-976-m-' || um || '@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-976-x-' || ux || '@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (name, kind) values ('QA 976 Desk', 'college') returning id into o;
  acc := core.account_of_org(o);
  if acc is null then raise exception '0976 setup: the organisation has no institution account'; end if;
  insert into core.subscription (org_id, product_code, status) values (o, 'desk', 'active') on conflict do nothing;
  insert into core.membership (org_id, user_id, role, status) values
    (o, uo, 'owner', 'active'), (o, uc, 'member', 'active'), (o, uc2, 'member', 'active'), (o, um, 'member', 'active'), (o, ux, 'member', 'active');
  insert into desk.settings (org_id, display_name) values (o, 'QA 976 Desk') on conflict (org_id) do nothing;
  insert into desk.role_grant (org_id, user_id, role) values (o, ua, 'desk_admin'), (o, um, 'committee_member');
  insert into core.it_coordinator (account_id, user_id) values (acc, uc), (acc, uc2);
  insert into desk.ticket (org_id, subject, description, requester_name) values (o, 'QA 976 private', 'secret', 'Requester');
  insert into desk.mail_block (org_id, kind, match_type, value) values (o, 'block', 'email', 'someone@example.com');

  -- A. the coordinator opens the desk, with no role
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not desk.it_config(o) then raise exception '0976 A1 not the coordinator here'; end if;
  if desk.role(o) is not null or desk.has_role(o, 'viewer') then raise exception '0976 A2 the coordinator got a desk role'; end if;
  if not exists (select 1 from desk.my_org_list() l where l.id = o) then raise exception '0976 A3 not in the organisation list'; end if;
  j := desk.my_context(o);
  if j is null or (j ->> 'it')::boolean is not true or jsonb_array_length(j -> 'roles') <> 0 then raise exception '0976 A4 context %', j; end if;

  -- B. roles
  perform desk.grant_role(o, 'qa-976-n-' || un || '@example.com', 'agent');
  perform desk.grant_role(o, 'qa-976-n-' || un || '@example.com', 'viewer');
  if (select count(*) from desk.list_roles(o) r where r.user_id = un) <> 2 then raise exception '0976 B1 the roles were not given (or not listed)'; end if;
  perform desk.set_role_campuses(o, un, 'viewer', '{}');
  perform desk.revoke_role(o, un, 'agent');
  ok := false; begin perform desk.grant_role(o, 'qa-976-n-' || un || '@example.com', 'desk_admin'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B2 gave the desk admin role'; end if;
  ok := false; begin perform desk.grant_role(o, 'qa-976-n-' || un || '@example.com', 'committee_member'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B3 gave a committee role'; end if;
  ok := false; begin perform desk.grant_role(o, 'qa-976-n-' || un || '@example.com', 'ombudsperson'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B4 gave the ombudsperson role'; end if;
  ok := false; begin perform desk.revoke_role(o, ua, 'desk_admin'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B5 removed a desk admin'; end if;
  ok := false; begin perform desk.revoke_role(o, um, 'committee_member'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B6 removed a committee member'; end if;
  ok := false; begin perform desk.grant_role(o, 'qa-976-c-' || uc || '@example.com', 'agent'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B7 gave themselves a role'; end if;
  ok := false; begin perform desk.grant_role(o, 'qa-976-o-' || uo || '@example.com', 'viewer'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B8 changed the owner'; end if;
  ok := false; begin perform desk.grant_role(o, 'qa-976-c2-' || uc2 || '@example.com', 'agent'); exception when others then ok := true; end;
  if not ok then raise exception '0976 B9 changed another coordinator'; end if;
  if desk.role(o) is not null then raise exception '0976 B10 the coordinator ended up with a role'; end if;

  -- C. settings
  insert into desk.ticket_type (org_id, name) values (o, 'QA 976 type');
  insert into desk.team_unit (org_id, name) values (o, 'QA 976 team');
  insert into desk.form (org_id, name) values (o, 'QA 976 form');
  insert into desk.category (org_id, name) values (o, 'QA 976 category');
  insert into desk.business_hours (org_id, name) values (o, 'QA 976 hours');
  insert into desk.holiday (org_id, day, name) values (o, date '2027-01-26', 'Republic Day');
  update desk.ticket_type set name = 'QA 976 type 2' where org_id = o;
  get diagnostics n = row_count; if n <> 1 then raise exception '0976 C1 could not change a request type'; end if;
  j := desk.mail_provider_get(o); if j is null then raise exception '0976 C2 email sending settings'; end if;
  perform desk.sla_install_defaults(o);
  if not exists (select 1 from desk.sla_policy where org_id = o) then raise exception '0976 C3 default service levels'; end if;
  perform desk.install_starter(o);
  perform desk.api_key_create(o, 'QA 976 key', array['articles:read'], null, null, 300);
  if not exists (select 1 from desk.api_key where org_id = o) then raise exception '0976 C4 API key'; end if;
  perform * from desk.webhook_deliveries(o);
  perform * from desk.agents(o);

  -- D. data stays closed
  if exists (select 1 from desk.ticket where org_id = o) then raise exception '0976 D1 the coordinator reads tickets'; end if;
  if exists (select 1 from desk.mail_block where org_id = o) then raise exception '0976 D2 the coordinator reads the block list'; end if;
  if exists (select 1 from desk.webhook_delivery where org_id = o) then raise exception '0976 D3 raw webhook deliveries'; end if;
  update desk.settings set display_name = 'hacked' where org_id = o;
  get diagnostics n = row_count; if n <> 0 then raise exception '0976 D4 changed the help page settings'; end if;
  if exists (select 1 from desk.message where org_id = o) then raise exception '0976 D5 messages'; end if;

  -- E. an ordinary member is still refused
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if desk.it_config(o) then raise exception '0976 E1 an ordinary member counts as coordinator'; end if;
  if desk.my_context(o) is not null then raise exception '0976 E2 an ordinary member opens the desk'; end if;
  ok := false; begin perform desk.grant_role(o, 'qa-976-n-' || un || '@example.com', 'agent'); exception when others then ok := true; end;
  if not ok then raise exception '0976 E3 an ordinary member gave a role'; end if;
  ok := false; begin insert into desk.ticket_type (org_id, name) values (o, 'QA 976 x'); exception when others then ok := true; end;
  if not ok then raise exception '0976 E4 an ordinary member added a request type'; end if;
  ok := false; begin perform desk.mail_provider_get(o); exception when others then ok := true; end;
  if not ok then raise exception '0976 E5 an ordinary member saw email sending'; end if;
  ok := false; begin perform desk.api_key_create(o, 'QA 976 x', array['articles:read'], null, null, 300); exception when others then ok := true; end;
  if not ok then raise exception '0976 E6 an ordinary member made an API key'; end if;

  -- the desk admin still gives committee roles
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  perform desk.grant_role(o, 'qa-976-n-' || un || '@example.com', 'committee_member');
  reset role;

  -- internal helper stays closed
  if has_function_privilege('authenticated', 'desk._api_head(uuid,text)', 'execute') then raise exception '0976 F1 _api_head is open'; end if;
  raise notice '0976 ok';
end $t$;
