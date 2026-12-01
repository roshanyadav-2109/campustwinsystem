-- Self-test for 0361 (Alumni roles, audit trail, access log, contract names). Run through:
--   python scripts/dry-run.py supabase/migrations/0361_alum_roles_audit.sql scripts/test-0361.sql
-- Rolled back; any failure raises 'FAIL ...'. Real sessions: request.jwt.claims + role authenticated.
do $$
declare
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); un uuid := gen_random_uuid(); ual uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); n int; missing text; mid bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-alum0-owner@example.com', 'authenticated', 'authenticated'), (ua, 'qa-alum0-admin@example.com', 'authenticated', 'authenticated'),
    (uf, 'qa-alum0-fin@example.com', 'authenticated', 'authenticated'), (uc, 'qa-alum0-chap@example.com', 'authenticated', 'authenticated'),
    (ub, 'qa-alum0-batch@example.com', 'authenticated', 'authenticated'), (um, 'qa-alum0-mod@example.com', 'authenticated', 'authenticated'),
    (uv, 'qa-alum0-view@example.com', 'authenticated', 'authenticated'), (ux, 'qa-alum0-other@example.com', 'authenticated', 'authenticated'),
    (ut, 'qa-alum0-oldadmin@example.com', 'authenticated', 'authenticated'), (ue, 'qa-alum0-oldeditor@example.com', 'authenticated', 'authenticated'),
    (un, 'qa-alum0-new@example.com', 'authenticated', 'authenticated'), (ual, 'qa-alum0-alumnus@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alum A'), (o2, 'Sample — alum A other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into alum.team (org_id, user_id, role) values (o1, ut, 'admin'), (o1, ue, 'editor');
  insert into alum.role_grant (org_id, user_id, role, scope) values
    (o1, ua, 'office_admin', '{}'), (o1, uf, 'finance', '{}'), (o1, uc, 'chapter_admin', '{"chapters":[7]}'),
    (o1, ub, 'batch_admin', '{"batches":[2010,2011]}'), (o1, um, 'moderator', '{}'), (o1, uv, 'viewer', '{}');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum A');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'Sample Alumnus', 'qa-alum0-alumnus@example.com', 2010, 'verified', ual);
  select id into mid from alum.member where org_id = o1;

  -- 1. a trail trigger on EVERY alum table; -- by design with no row trail: chat_message/chat_report (private chat; moderation keeps its own log), survey_response (anonymous), election_ballot (secret ballot), api_key_use/webhook_delivery (are logs themselves)
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
    and c.relname not in ('audit_event', 'access_event', 'series', 'billing_event', 'signup_intent', 'chat_message', 'chat_report', 'survey_response', 'api_key_use', 'webhook_delivery', 'election_ballot') and c.relname not like 'audit_event\_%'
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on alum table(s): %', missing; end if;
  if (select count(*) from pg_trigger g where g.tgrelid = 'alum.audit_event'::regclass and g.tgname = 'audit_event_no_change') <> 1 then raise exception 'FAIL 1: trail not protected'; end if;
  if (select count(*) from pg_trigger g where g.tgrelid = 'alum.access_event'::regclass and g.tgname = 'access_event_no_change') <> 1 then raise exception 'FAIL 1: access log not protected'; end if;
  if has_function_privilege('authenticated', 'alum.audit_attach(regclass)', 'execute') or has_function_privilege('authenticated', 'alum.notify(uuid,bigint,text,text)', 'execute')
     or has_function_privilege('authenticated', 'alum._access_system(uuid,text,text,text,text,jsonb)', 'execute') then raise exception 'FAIL 1: internal helper callable by users'; end if;
  if has_table_privilege('authenticated', 'alum.audit_event', 'insert') or has_table_privilege('authenticated', 'alum.access_event', 'insert')
     or has_table_privilege('authenticated', 'alum.audit_event', 'delete') then raise exception 'FAIL 1: users can write the trail'; end if;
  if exists (select 1 from pg_event_trigger where evtname = 'alum_autoattach') then
    create table alum._probe_0361 (id bigint generated always as identity primary key, org_id uuid not null references core.organisation(id) on delete cascade, x int);
    if not exists (select 1 from pg_trigger g where g.tgrelid = 'alum._probe_0361'::regclass and g.tgname = 'audit_change') then
      raise exception 'FAIL 1: event trigger did not attach the trail to a new table';
    end if;
    drop table alum._probe_0361;
  else raise notice 'NOTE: no event trigger here'; end if;

  -- 2. roles: the compat values of role() stay exactly admin / editor / member / null
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'admin' or not alum.has_role(o1, 'owner') or not alum.has_role(o1, 'office_admin') or not alum.has_role(o1, 'finance') or not alum.is_staff(o1) then raise exception 'FAIL 2: owner'; end if;
  if alum.role(o2) is not null then raise exception 'FAIL 2: owner sees another organisation'; end if;
  if not 'owner' = any (alum.my_roles(o1)) then raise exception 'FAIL 2: my_roles'; end if;
  if (alum.my_context(o1) ->> 'set_up') <> 'true' or alum.my_context(o2) is not null then raise exception 'FAIL 2: my_context'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'admin' or alum.has_role(o1, 'owner') or alum.has_role(o1, 'finance') or not alum.has_role(o1, 'moderator') or not alum.scope_ok(o1, 99, 1999) then raise exception 'FAIL 2: office admin'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'admin' or not alum.has_role(o1, 'office_admin') then raise exception 'FAIL 2: old team admin'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'editor' or not alum.is_staff(o1) then raise exception 'FAIL 2: old team editor'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'editor' or not alum.has_role(o1, 'finance') or alum.has_role(o1, 'office_admin') or not alum.is_staff(o1) then raise exception 'FAIL 2: finance'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'editor' or not alum.has_role(o1, 'chapter_admin') or alum.has_role(o1, 'batch_admin') then raise exception 'FAIL 2: chapter admin'; end if;
  if not alum.scope_ok(o1, 7, null) or alum.scope_ok(o1, 8, null) or alum.scope_ok(o1, null, 2010) or alum.scope_ok(o1, null, null) then raise exception 'FAIL 2: chapter scope'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not alum.scope_ok(o1, null, 2010) or not alum.scope_ok(o1, null, 2011) or alum.scope_ok(o1, null, 2012) or alum.scope_ok(o1, 7, null) then raise exception 'FAIL 2: batch scope'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'editor' or alum.is_staff(o1) or not alum.is_office(o1) or not alum.has_role(o1, 'moderator') then raise exception 'FAIL 2: moderator'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'editor' or alum.is_staff(o1) or not alum.is_office(o1) or not alum.has_role(o1, 'viewer') or alum.has_role(o1, 'moderator') then raise exception 'FAIL 2: viewer'; end if;
  begin insert into alum.post (org_id, title, body) values (o1, 'x', 'x'); raise exception 'FAIL 2: viewer wrote a post';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) <> 'member' or alum.is_staff(o1) or alum.is_office(o1) or alum.has_role(o1, 'viewer') or alum.my_member(o1) <> mid then raise exception 'FAIL 2: alumnus'; end if;
  if (alum.my_context(o1) ->> 'member_status') <> 'verified' then raise exception 'FAIL 2: member status in context'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(o1) is not null or alum.has_role(o1, 'viewer') or alum.is_office(o1) or alum.scope_ok(o1, 7, 2010) then raise exception 'FAIL 2: outsider has a role'; end if;
  reset role;

  -- give and take away
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'moderator');
  perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'office_admin');
  perform alum.revoke_role(o1, un, 'office_admin');
  perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'chapter_admin', '{"chapters":[3]}');
  begin perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'chapter_admin', '{}'); raise exception 'FAIL 2: unscoped chapter admin';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.grant_role(o1, 'qa-alum0-nobody@example.com', 'viewer'); raise exception 'FAIL 2: no-login accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm <> 'NO_LOGIN' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'office_admin'); raise exception 'FAIL 2: admin made an admin';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'finance'); raise exception 'FAIL 2: admin gave finance';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'viewer');
  if (select count(*) from alum.list_roles(o1)) < 9 then raise exception 'FAIL 2: list_roles'; end if;
  if (select count(*) from alum.staff_people(o1)) < 6 then raise exception 'FAIL 2: staff_people'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.grant_role(o1, 'qa-alum0-new@example.com', 'viewer'); raise exception 'FAIL 2: viewer granted a role';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from alum.role_grant where org_id = o1) <> 1 then raise exception 'FAIL 2: viewer reads other grants'; end if;
  reset role;

  -- 3. audit trail: changes logged, personal fields masked, readable by owner and office admin only
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update alum.member set city = 'Pune', phone = '9999999999' where id = mid;
  select count(*) into n from alum.audit_event; if n <> 0 then raise exception 'FAIL 3: editor reads the trail'; end if;
  reset role;
  if not exists (select 1 from alum.audit_event where org_id = o1 and entity = 'member' and action = 'changed' and diff ? 'city' and actor_id = ue) then raise exception 'FAIL 3: member change not logged'; end if;
  if exists (select 1 from alum.audit_event where org_id = o1 and (new_data::text like '%9999999999%' or diff::text like '%9999999999%')) then raise exception 'FAIL 3: phone in the trail'; end if;
  begin update alum.audit_event set label = 'x' where org_id = o1; raise exception 'FAIL 3: trail edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.audit_event; if n < 3 then raise exception 'FAIL 3: admin cannot read the trail'; end if;
  perform alum.audit_event(o1, 'export', 'export', 'members', 'members');
  reset role;

  -- 4. access log
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.log_access(o1, 'reveal_contact', 'member:' || mid, 'Sample Alumnus');
  perform alum.log_access(o1, 'reveal_contact', 'member:' || mid, 'Sample Alumnus');   -- same reveal within 10 minutes: once
  perform alum.log_access(o1, 'something_new', 'member:' || mid);                       -- unknown kind is stored as 'other'
  select count(*) into n from alum.access_event; if n <> 0 then raise exception 'FAIL 4: editor reads the access log'; end if;
  reset role;
  if (select count(*) from alum.access_event where org_id = o1) <> 2 then raise exception 'FAIL 4: access log dedupe/insert'; end if;
  if not exists (select 1 from alum.access_event where org_id = o1 and action = 'other') then raise exception 'FAIL 4: unknown kind'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.log_access(o1, 'view', 'member:1', 'x');   -- outsider: silently ignored
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.log_access(o1, 'view', 'member:1', 'x');   -- an alumnus is not office staff: ignored
  reset role;
  if (select count(*) from alum.access_event where org_id = o1) <> 2 then raise exception 'FAIL 4: outsider logged'; end if;
  begin update alum.access_event set label = 'x' where org_id = o1; raise exception 'FAIL 4: access log edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 5. contract names exist and notify is a no-op for users
  if to_regprocedure('alum.notify(uuid,bigint,text,text)') is null or to_regprocedure('alum.scope_ok(uuid,bigint,integer)') is null
     or to_regprocedure('alum.log_access(uuid,text,text,text,text,jsonb)') is null or to_regprocedure('alum.my_member(uuid)') is null
     or to_regprocedure('alum.is_staff(uuid)') is null then raise exception 'FAIL 5: contract name missing'; end if;
  perform alum.notify(o1, mid, 'test', 'x');
  raise notice 'test-0361 OK';
end $$;
