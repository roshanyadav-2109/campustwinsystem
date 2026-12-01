-- Self-test for 0400 (Placement roles, audit trail, access log, write guard, contract names). Run through:
--   python scripts/dry-run.py supabase/migrations/0400_plc_core_roles_audit.sql scripts/test-0400.sql
-- Rolled back; any failure raises 'FAIL ...'. Real sessions: request.jwt.claims + role authenticated.
do $$
declare
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); un uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); n int; missing text; t text;
begin
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values
    (uo, 'qa-plc0-owner@example.com', 'authenticated', 'authenticated', '{}'), (uh, 'qa-plc0-head@example.com', 'authenticated', 'authenticated', '{}'),
    (uc, 'qa-plc0-coord@example.com', 'authenticated', 'authenticated', '{}'), (uf, 'qa-plc0-fac@example.com', 'authenticated', 'authenticated', '{}'),
    (uv, 'qa-plc0-view@example.com', 'authenticated', 'authenticated', '{}'), (ux, 'qa-plc0-other@example.com', 'authenticated', 'authenticated', '{}'),
    (un, 'qa-plc0-new@example.com', 'authenticated', 'authenticated', '{}');
  insert into core.organisation (id, name, kind) values (o1, 'Sample — plc A', 'college'), (o2, 'Sample — plc A other', 'college');
  insert into core.subscription (org_id, product_code, status, trial_ends_at) values (o1, 'placement', 'trial', now() + interval '10 days'), (o2, 'placement', 'active', null);
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into plc.settings (org_id, display_name) values (o1, 'Sample — plc A'), (o2, 'Sample — plc A other');
  insert into plc.role_grant (org_id, user_id, role, scope) values
    (o1, uh, 'tpo_head', '{}'), (o1, uc, 'coordinator', '{"programmes":["BTECH-CSE"]}'), (o1, uf, 'faculty_coordinator', '{"departments":["Mechanical"]}'), (o1, uv, 'viewer', '{}');

  -- 1. the trail and the write guard on EVERY plc table with org_id (the trail and access log themselves excepted)
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'plc'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
    -- system-written logs and queues are not audited row by row (0412: notification, outbox, api_key_use, webhook_delivery); demo bookkeeping (0401)
    and c.relname not in ('audit_event', 'access_event', 'notification', 'outbox', 'api_key_use', 'webhook_delivery', 'demo_site') and c.relname not like 'audit_event\_%'
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on plc table(s): %', missing; end if;
  if (select count(*) from pg_trigger g where g.tgrelid = 'plc.audit_event'::regclass and g.tgname = 'audit_event_no_change') <> 1 then raise exception 'FAIL 1: trail not protected'; end if;
  if (select count(*) from pg_trigger g where g.tgrelid = 'plc.access_event'::regclass and g.tgname = 'access_event_no_change') <> 1 then raise exception 'FAIL 1: access log not protected'; end if;
  if has_function_privilege('authenticated', 'plc.audit_attach(regclass)', 'execute') or has_function_privilege('authenticated', 'plc.notify(uuid,uuid,text,text)', 'execute')
     or has_function_privilege('authenticated', 'plc._access_system(uuid,text,text,text,text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'plc._log(uuid,text,text,text,text,text,jsonb,jsonb,jsonb,jsonb)', 'execute') then raise exception 'FAIL 1: internal helper callable by users'; end if;
  if has_function_privilege('anon', 'plc.has_role(uuid,text)', 'execute') or has_function_privilege('anon', 'plc.my_context(uuid)', 'execute') then raise exception 'FAIL 1: anon can call role functions'; end if;
  if has_table_privilege('authenticated', 'plc.audit_event', 'insert') or has_table_privilege('authenticated', 'plc.access_event', 'insert')
     or has_table_privilege('authenticated', 'plc.role_grant', 'insert') or has_table_privilege('authenticated', 'plc.settings', 'update') then raise exception 'FAIL 1: users can write directly'; end if;
  if exists (select 1 from pg_event_trigger where evtname = 'plc_autoattach') then
    create table plc._probe_0400 (id bigint generated always as identity primary key, org_id uuid not null references core.organisation(id) on delete cascade, x int);
    if not exists (select 1 from pg_trigger g where g.tgrelid = 'plc._probe_0400'::regclass and g.tgname = 'audit_change')
       or not exists (select 1 from pg_trigger g where g.tgrelid = 'plc._probe_0400'::regclass and g.tgname = 'write_guard') then
      raise exception 'FAIL 1: event trigger did not attach the trail and write guard to a new table';
    end if;
    drop table plc._probe_0400;
  else raise exception 'FAIL 1: no event trigger'; end if;

  -- 2. role matrix
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.role(o1) <> 'tpo_head' or not plc.has_role(o1, 'owner') or not plc.has_role(o1, 'coordinator') or not plc.has_role(o1, 'viewer') then raise exception 'FAIL 2: owner'; end if;
  if plc.role(o2) is not null or plc.has_role(o2, 'viewer') then raise exception 'FAIL 2: owner sees another organisation'; end if;
  if not 'owner' = any (plc.my_roles(o1)) or not 'tpo_head' = any (plc.my_roles(o1)) then raise exception 'FAIL 2: my_roles owner'; end if;
  if (plc.my_context(o1) ->> 'set_up') <> 'true' or plc.my_context(o2) is not null then raise exception 'FAIL 2: my_context'; end if;
  if (select count(*) from plc.my_orgs()) <> 1 then raise exception 'FAIL 2: my_orgs'; end if;
  if (select count(*) from plc.list_roles(o1)) <> 5 then raise exception 'FAIL 2: list_roles %', (select count(*) from plc.list_roles(o1)); end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.role(o1) <> 'tpo_head' or plc.has_role(o1, 'owner') or not plc.has_role(o1, 'faculty_coordinator') then raise exception 'FAIL 2: tpo head'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.role(o1) <> 'coordinator' or plc.has_role(o1, 'tpo_head') or not plc.has_role(o1, 'viewer') or plc.has_role(o1, 'faculty_coordinator') then raise exception 'FAIL 2: coordinator'; end if;
  if (select count(*) from plc.list_roles(o1)) <> 0 then raise exception 'FAIL 2: coordinator lists roles'; end if;
  if (select count(*) from plc.role_grant) <> 1 then raise exception 'FAIL 2: coordinator reads other grants'; end if;
  if (select count(*) from plc.staff_people(o1)) < 4 then raise exception 'FAIL 2: staff picker'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.role(o1) <> 'faculty_coordinator' or plc.has_role(o1, 'coordinator') then raise exception 'FAIL 2: faculty coordinator'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.role(o1) <> 'viewer' or plc.has_role(o1, 'coordinator') or not plc.has_role(o1, 'viewer') then raise exception 'FAIL 2: viewer'; end if;
  if (select count(*) from plc.audit_event) <> 0 then raise exception 'FAIL 2: viewer reads the trail'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', un, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.role(o1) is not null or plc.has_role(o1, 'viewer') or plc.my_context(o1) is not null or (select count(*) from plc.my_orgs()) <> 0
     or (select count(*) from plc.settings) <> 0 then raise exception 'FAIL 2: stranger'; end if;
  if plc.can_view_student(o1, 1) then raise exception 'FAIL 2: stranger views a student'; end if;
  reset role;

  -- 3. second step owed: nothing opens
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1', 'session_id', gen_random_uuid(),
                                                           'amr', json_build_array(json_build_object('method', 'password')))::text, true);
  set local role authenticated;
  if plc.role(o1) is not null or plc.has_role(o1, 'owner') or plc.my_context(o1) is not null then raise exception 'FAIL 3: second step not enforced'; end if;
  reset role;

  -- 4. grant and revoke: only the owner makes a TPO head; scopes are checked; never the last head; the trail records it
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.grant_role(o1, 'qa-plc0-new@example.com', 'tpo_head', '{}'); raise exception 'FAIL 4: head made a head';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.grant_role(o1, 'qa-plc0-new@example.com', 'faculty_coordinator', '{}'); raise exception 'FAIL 4: faculty without scope';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.grant_role(o1, 'qa-plc0-new@example.com', 'coordinator', '{"chapters":[1]}'); raise exception 'FAIL 4: unknown scope key';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.grant_role(o1, 'nobody-plc0@example.com', 'viewer', '{}'); raise exception 'FAIL 4: no login';
  exception when others then if sqlerrm not like '%NO_LOGIN%' then raise; end if; end;
  perform plc.grant_role(o1, 'QA-plc0-new@example.com ', 'coordinator', '{"campuses":["North"],"departments":["x"]}');
  reset role;
  if (select scope from plc.role_grant where org_id = o1 and user_id = un) <> '{"campuses":["North"]}'::jsonb then raise exception 'FAIL 4: coordinator scope kept departments'; end if;
  if not exists (select 1 from core.membership m join core.product_access a on a.membership_id = m.id and a.product_code = 'placement' where m.org_id = o1 and m.user_id = un and m.status = 'active') then raise exception 'FAIL 4: membership'; end if;
  if not exists (select 1 from plc.audit_event where org_id = o1 and entity = 'role_grant' and action = 'added') then raise exception 'FAIL 4: grant not in the trail'; end if;
  -- an unproven password self-sign-up is never linked by email (suite C1)
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (up, 'qa-plc0-squat@example.com', 'authenticated', 'authenticated', '{"pw_signup":true,"email_proven":false}');
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.grant_role(o1, 'qa-plc0-squat@example.com', 'viewer', '{}'); raise exception 'FAIL 4: unproven login linked';
  exception when others then if sqlerrm not like '%NO_LOGIN%' then raise; end if; end;
  perform plc.revoke_role(o1, uh, 'tpo_head');   -- the owner's membership keeps a head
  perform plc.grant_role(o1, 'qa-plc0-head@example.com', 'tpo_head', '{}');
  reset role;
  if (select count(*) from plc.role_grant where org_id = o1 and user_id = uh and role = 'tpo_head') <> 1 then raise exception 'FAIL 4: owner re-grant'; end if;

  -- 5. access log: office logs; a stranger is ignored; repeated views within 10 minutes once
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- since 0446 people log through plc.log_access_app (view/download/export/print); plc.log_access is server-only
  begin perform plc.log_access(o1, 'view', 'student:1', 'Sample'); raise exception 'FAIL 5: a user called the server-only log_access';
  exception when insufficient_privilege then null; end;
  perform plc.log_access_app(o1, 'view', 'student:1', 'Sample');
  perform plc.log_access_app(o1, 'view', 'student:1', 'Sample');
  perform plc.log_access_app(o1, 'export', 'students:all', 'Export');
  begin insert into plc.access_event (org_id, action, entity) values (o1, 'view', 'x'); raise exception 'FAIL 5: direct insert';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.log_access_app(o1, 'view', 'student:1', 'Sample');
  reset role;
  if (select count(*) from plc.access_event where org_id = o1) <> 2 then raise exception 'FAIL 5: access log rows %', (select count(*) from plc.access_event where org_id = o1); end if;
  if (select actor_kind from plc.access_event where org_id = o1 limit 1) <> 'staff' then raise exception 'FAIL 5: actor kind'; end if;
  begin update plc.access_event set label = 'x' where org_id = o1; raise exception 'FAIL 5: access log edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 6. settings: head saves, viewer cannot; trail masks contact details
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.save_settings(o1, '{"display_name":"Sample — plc A college","org_kind":"university","campuses":["North"," North ","South"],"departments":["Mechanical"],"contact_email":"TPO@example.com"}');
  reset role;
  if (select campuses from plc.settings where org_id = o1) <> array['North', 'South'] then raise exception 'FAIL 6: campuses %', (select campuses from plc.settings where org_id = o1); end if;
  if exists (select 1 from plc.audit_event where org_id = o1 and entity = 'settings' and (new_data ->> 'contact_email') <> '•••') then raise exception 'FAIL 6: email in the trail'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.save_settings(o1, '{"display_name":"x"}'); raise exception 'FAIL 6: viewer saved settings';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 7. read-only after the trial: the guard refuses writes, reads still work
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o1 and product_code = 'placement';
  perform set_config('plc.wok', '', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  if plc.writable(o1) then raise exception 'FAIL 7: still writable'; end if;   -- server-only since 0446, so checked before the role switch
  set local role authenticated;
  begin perform plc.save_settings(o1, '{"display_name":"after"}'); raise exception 'FAIL 7: write after trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.role(o1) <> 'tpo_head' then raise exception 'FAIL 7: cannot read after trial'; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0400 OK';
end $$;
