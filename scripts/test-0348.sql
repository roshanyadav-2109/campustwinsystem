-- Self-test for 0348 (Desk demo). Run through:
--   python scripts/dry-run.py supabase/migrations/0348_desk_demo.sql scripts/test-0348.sql
-- Rolled back. Makes the seven demo logins inside the transaction if scripts/demo-desk.mjs has not run yet.
do $$
declare
  k text; r jsonb; o uuid; n int; u uuid; v_agent uuid; v_tickets int;
begin
  foreach k in array array['owner', 'admin', 'lead', 'agent', 'committee', 'ombudsperson', 'viewer'] loop
    if not exists (select 1 from auth.users where lower(email) = k || '@desk-demo.example.test') then
      insert into auth.users (id, email, aud, role, encrypted_password) values (gen_random_uuid(), k || '@desk-demo.example.test', 'authenticated', 'authenticated', 'x');
    end if;
  end loop;

  r := desk.demo_rebuild();
  o := (r ->> 'org')::uuid;
  if o is null then raise exception 'FAIL 1: no org'; end if;
  if (select count(*) from desk.role_grant where org_id = o) <> 6 then raise exception 'FAIL 1: grants'; end if;
  if (select count(*) from desk.settings where org_id = o) <> 1 then raise exception 'FAIL 1: setup not run'; end if;
  if (select org_id from desk.demo_site) <> o then raise exception 'FAIL 1: demo_site'; end if;
  if not desk.demo_login_ok('agent@desk-demo.example.test') or desk.demo_login_ok('qa-nobody@example.com') then raise exception 'FAIL 1: demo_login_ok'; end if;
  if desk.demo_flag('viewer@desk-demo.example.test') is not true then raise exception 'FAIL 1: demo_flag'; end if;
  if (select raw_app_meta_data ->> 'demo' from auth.users where lower(email) = 'viewer@desk-demo.example.test') <> 'true' then raise exception 'FAIL 1: demo flag not stored'; end if;
  if to_regprocedure('desk.install_starter(uuid)') is not null then
    if jsonb_array_length(r -> 'extensions_failed') <> 0 then raise exception 'FAIL 1: extensions failed %', r -> 'extensions_failed'; end if;
    if (select count(*) from desk.team_unit where org_id = o) < 5 then raise exception 'FAIL 1: teams'; end if;
    if (select count(*) from desk.ticket_type where org_id = o and audience = 'staff') < 1 or (select count(*) from desk.ticket_type where org_id = o and audience = 'student') < 1 then raise exception 'FAIL 1: staff and student types'; end if;
    select count(*) into v_tickets from desk.ticket where org_id = o; if v_tickets < 10 then raise exception 'FAIL 1: tickets %', v_tickets; end if;
    if (select count(distinct status) from desk.ticket where org_id = o) < 3 then raise exception 'FAIL 1: ticket states'; end if;
  end if;

  -- a second rebuild gives a fresh, equal demo (the same organisation id, no leftovers)
  r := desk.demo_rebuild();
  if (r ->> 'org')::uuid <> o then raise exception 'FAIL 2: org id changed'; end if;
  if (select count(*) from desk.role_grant where org_id = o) <> 6 then raise exception 'FAIL 2: grants after second rebuild'; end if;
  if to_regprocedure('desk.install_starter(uuid)') is not null then
    if (select count(*) from desk.ticket where org_id = o) <> v_tickets then raise exception 'FAIL 2: tickets doubled or lost'; end if;
  end if;

  -- the guard: demo logins cannot change roles, billing or the organisation
  select id into v_agent from auth.users where lower(email) = 'owner@desk-demo.example.test';
  perform set_config('request.jwt.claims', json_build_object('sub', v_agent, 'role', 'authenticated', 'email', 'owner@desk-demo.example.test')::text, true);
  set local role authenticated;
  begin perform desk.grant_role(o, 'viewer@desk-demo.example.test', 'agent'); raise exception 'FAIL 3: demo owner changed roles';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like '%demo login%' then raise; end if; end;
  begin update core.subscription set status = 'paused' where org_id = o; raise exception 'FAIL 3: demo owner changed billing';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update core.organisation set name = 'x' where id = o; raise exception 'FAIL 3: demo owner renamed the organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  begin update auth.users set email = 'x@example.com' where lower(email) = 'agent@desk-demo.example.test'; raise exception 'FAIL 3: demo email changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- a real login cannot rebuild
  perform set_config('request.jwt.claims', json_build_object('sub', v_agent, 'role', 'authenticated')::text, true);
  begin perform desk.demo_rebuild(); raise exception 'FAIL 3: rebuild by a login';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', '', true);
  if has_function_privilege('authenticated', 'desk.demo_rebuild()', 'execute') or has_function_privilege('authenticated', 'desk.demo_login_ok(text)', 'execute') then raise exception 'FAIL 3: grants'; end if;

  -- removal leaves nothing behind
  perform desk.demo_remove();
  if exists (select 1 from core.organisation where id = o) or exists (select 1 from desk.ticket where org_id = o) or exists (select 1 from desk.role_grant where org_id = o) then raise exception 'FAIL 4: leftovers'; end if;
  raise notice 'test-0348 OK';
end $$;
