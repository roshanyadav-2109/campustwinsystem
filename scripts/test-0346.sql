-- Self-test for 0346 (Desk roles, audit trail, access log, stubs). Run through:
--   python scripts/dry-run.py supabase/migrations/0346_desk_roles_audit.sql scripts/test-0346.sql
-- Rolled back; any failure raises 'FAIL ...'. Real sessions: request.jwt.claims + role authenticated.
do $$
declare
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); n int; missing text; tid bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-desk0-owner@example.com', 'authenticated', 'authenticated'), (ua, 'qa-desk0-admin@example.com', 'authenticated', 'authenticated'),
    (ul, 'qa-desk0-lead@example.com', 'authenticated', 'authenticated'), (ug, 'qa-desk0-agent@example.com', 'authenticated', 'authenticated'),
    (uc, 'qa-desk0-comm@example.com', 'authenticated', 'authenticated'), (uv, 'qa-desk0-view@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-desk0-other@example.com', 'authenticated', 'authenticated'), (ut, 'qa-desk0-oldteam@example.com', 'authenticated', 'authenticated'),
    (un, 'qa-desk0-new@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk A'), (o2, 'Sample — desk A other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into desk.team (org_id, user_id, role) values (o1, ut, 'agent');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ul, 'team_lead'), (o1, ug, 'agent'), (o1, uc, 'committee_member'), (o1, uv, 'viewer');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample — desk A');
  insert into desk.category (org_id, name) values (o1, 'General');

  -- 1. a trail trigger on EVERY desk table
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'desk'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
    and c.relname not in ('audit_event', 'access_event', 'series', 'billing_event', 'signup_intent') and c.relname not like 'audit_event\_%'
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on desk table(s): %', missing; end if;
  if (select count(*) from pg_trigger g where g.tgrelid = 'desk.audit_event'::regclass and g.tgname = 'audit_event_no_change') <> 1 then raise exception 'FAIL 1: trail not protected'; end if;
  if (select count(*) from pg_trigger g where g.tgrelid = 'desk.access_event'::regclass and g.tgname = 'access_event_no_change') <> 1 then raise exception 'FAIL 1: access log not protected'; end if;
  if has_function_privilege('authenticated', 'desk.audit_attach(regclass)', 'execute') or has_function_privilege('authenticated', 'desk.notify(uuid,uuid,bigint,text)', 'execute')
     or has_function_privilege('authenticated', 'desk._access_system(uuid,text,text,text,text,jsonb)', 'execute') then raise exception 'FAIL 1: internal helper callable by users'; end if;
  if has_table_privilege('authenticated', 'desk.audit_event', 'insert') or has_table_privilege('authenticated', 'desk.access_event', 'insert')
     or has_table_privilege('authenticated', 'desk.audit_event', 'delete') then raise exception 'FAIL 1: users can write the trail'; end if;
  if exists (select 1 from pg_event_trigger where evtname = 'desk_autoattach') then
    create table desk._probe_0346 (id bigint generated always as identity primary key, org_id uuid not null references core.organisation(id) on delete cascade, x int);
    if not exists (select 1 from pg_trigger g where g.tgrelid = 'desk._probe_0346'::regclass and g.tgname = 'audit_change') then
      raise exception 'FAIL 1: event trigger did not attach the trail to a new table';
    end if;
    drop table desk._probe_0346;
  else raise notice 'NOTE: no event trigger here'; end if;

  -- 2. roles
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.role(o1) <> 'admin' or not desk.has_role(o1, 'owner') or not desk.has_role(o1, 'desk_admin') or not desk.has_role(o1, 'agent') then raise exception 'FAIL 2: owner'; end if;
  if desk.role(o2) is not null then raise exception 'FAIL 2: owner sees another organisation'; end if;
  if not 'owner' = any (desk.my_roles(o1)) then raise exception 'FAIL 2: my_roles'; end if;
  if (desk.my_context(o1) ->> 'set_up') <> 'true' or desk.my_context(o2) is not null then raise exception 'FAIL 2: my_context'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.role(o1) <> 'admin' or desk.has_role(o1, 'owner') or not desk.has_role(o1, 'team_lead') then raise exception 'FAIL 2: desk admin'; end if;
  insert into desk.ticket (org_id, subject, description, requester_name) values (o1, 's', 'd', 'Req');
  select id into tid from desk.ticket where org_id = o1 limit 1;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ul, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.role(o1) <> 'agent' or not desk.has_role(o1, 'agent') or desk.has_role(o1, 'desk_admin') or not desk.can_work(o1) then raise exception 'FAIL 2: team lead'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.role(o1) <> 'agent' or not desk.can_work(o1) then raise exception 'FAIL 2: old team agent'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.role(o1) <> 'agent' or not desk.has_role(o1, 'committee_member') or desk.has_role(o1, 'agent') or desk.can_work(o1) then raise exception 'FAIL 2: committee member'; end if;
  if not exists (select 1 from desk.my_orgs() x where x = o1) then raise exception 'FAIL 2: committee member cannot open'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.role(o1) <> 'agent' or desk.can_work(o1) or not desk.has_role(o1, 'viewer') then raise exception 'FAIL 2: viewer'; end if;
  select count(*) into n from desk.ticket; if n <> 1 then raise exception 'FAIL 2: viewer reads % tickets', n; end if;
  begin insert into desk.ticket (org_id, subject, description, requester_name) values (o1, 'x', 'x', 'x'); raise exception 'FAIL 2: viewer created a ticket';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body) values (o1, tid, 'agent', uv, 'v', 'x'); raise exception 'FAIL 2: viewer replied';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if desk.role(o1) is not null or desk.has_role(o1, 'viewer') then raise exception 'FAIL 2: outsider has a role'; end if;
  select count(*) into n from desk.ticket; if n <> 0 then raise exception 'FAIL 2: outsider reads tickets'; end if;
  reset role;

  -- give and take away
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform desk.grant_role(o1, 'qa-desk0-new@example.com', 'agent');
  perform desk.grant_role(o1, 'qa-desk0-new@example.com', 'desk_admin');
  perform desk.revoke_role(o1, un, 'desk_admin');
  begin perform desk.grant_role(o1, 'qa-desk0-nobody@example.com', 'viewer'); raise exception 'FAIL 2: no-login accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm <> 'NO_LOGIN' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform desk.grant_role(o1, 'qa-desk0-new@example.com', 'desk_admin'); raise exception 'FAIL 2: admin made an admin';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform desk.grant_role(o1, 'qa-desk0-new@example.com', 'viewer');
  if (select count(*) from desk.list_roles(o1)) < 7 then raise exception 'FAIL 2: list_roles'; end if;
  if (select count(*) from desk.agents(o1)) < 4 then raise exception 'FAIL 2: agents'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform desk.grant_role(o1, 'qa-desk0-new@example.com', 'viewer'); raise exception 'FAIL 2: agent granted a role';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from desk.role_grant where org_id = o1) <> 1 then raise exception 'FAIL 2: agent reads other grants'; end if;
  reset role;

  -- 3. audit trail: changes are logged, case text and personal fields masked, readable by owner and admin only
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update desk.ticket set priority = 'high' where id = tid;
  insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body) values (o1, tid, 'agent', ug, 'Agent', 'secret case words');
  select count(*) into n from desk.audit_event; if n <> 0 then raise exception 'FAIL 3: agent reads the trail'; end if;
  reset role;
  if not exists (select 1 from desk.audit_event where org_id = o1 and entity = 'ticket' and action = 'changed' and diff ? 'priority') then raise exception 'FAIL 3: ticket change not logged'; end if;
  if exists (select 1 from desk.audit_event where org_id = o1 and (new_data::text like '%secret case words%' or old_data::text like '%secret case words%')) then raise exception 'FAIL 3: case text in the trail'; end if;
  if not exists (select 1 from desk.audit_event where org_id = o1 and entity = 'message' and actor_id = ug) then raise exception 'FAIL 3: message not logged with actor'; end if;
  begin update desk.audit_event set label = 'x' where org_id = o1; raise exception 'FAIL 3: trail edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from desk.audit_event; if n < 3 then raise exception 'FAIL 3: admin cannot read the trail'; end if;
  perform desk.audit_event(o1, 'export', 'export', 'tickets', 'tickets');
  reset role;

  -- 4. access log
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform desk.access_event(o1, 'view', 'ticket', tid::text, 'T1');
  perform desk.access_event(o1, 'view', 'ticket', tid::text, 'T1');   -- same view within 10 minutes: once
  select count(*) into n from desk.access_event; if n <> 0 then raise exception 'FAIL 4: agent reads the access log'; end if;
  reset role;
  if (select count(*) from desk.access_event where org_id = o1) <> 1 then raise exception 'FAIL 4: access log dedupe/insert'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform desk.access_event(o1, 'view', 'ticket', '99', 'x');   -- outsider: silently ignored
  reset role;
  if (select count(*) from desk.access_event where org_id = o1) <> 1 then raise exception 'FAIL 4: outsider logged'; end if;
  begin update desk.access_event set label = 'x' where org_id = o1; raise exception 'FAIL 4: access log edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 5. stubs
  if desk.can_see_ticket(o1, true, null, null, tid) then raise exception 'FAIL 5: stub shows confidential'; end if;
  raise notice 'test-0346 OK';
end $$;
