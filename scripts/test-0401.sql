-- Self-test for 0401 (Placement demo). Run through:
--   python scripts/dry-run.py supabase/migrations/0401_plc_demo_hooks.sql scripts/test-0401.sql
-- Makes the nine demo logins inside the rolled-back transaction (unless they exist), rebuilds, and checks every role.
do $$
declare k text; j jsonb; o uuid; u uuid;
begin
  foreach k in array array['owner', 'head', 'coordinator', 'faculty', 'viewer', 'student', 'placed', 'recruiter', 'pending'] loop
    if not exists (select 1 from auth.users where lower(email) = k || '@plc-demo.example.test') then
      insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data) values (gen_random_uuid(), k || '@plc-demo.example.test', 'authenticated', 'authenticated', now(), '{}');
    end if;
  end loop;
  j := plc.demo_rebuild();
  o := (j ->> 'org')::uuid;
  if (j ->> 'extensions_failed') <> '[]' then raise exception 'FAIL 1: extensions failed %', j -> 'extensions_failed'; end if;
  if (j ->> 'students')::int < 59 then raise exception 'FAIL 1: students %', j; end if;
  if (select count(*) from plc.company where org_id = o) <> 5 then raise exception 'FAIL 1: companies'; end if;
  if (select count(*) from plc.claim_code where org_id = o and used_at is null) < 58 then raise exception 'FAIL 1: claim codes'; end if;
  if plc.demo_pending_token() is null then raise exception 'FAIL 1: pending token'; end if;

  -- every demo login opens the right thing
  foreach k in array array['owner', 'head', 'coordinator', 'faculty', 'viewer', 'student', 'placed', 'recruiter', 'pending'] loop
    if not plc.demo_login_ok(k || '@plc-demo.example.test') then raise exception 'FAIL 2: demo login % refused', k; end if;
  end loop;
  if plc.demo_login_ok('someone@example.test') then raise exception 'FAIL 2: outsider accepted'; end if;
  select id into u from auth.users where lower(email) = 'head@plc-demo.example.test';
  perform plc._demo_as(u); set local role authenticated;
  if plc.role(o) <> 'tpo_head' then raise exception 'FAIL 2: head'; end if;
  begin perform plc.grant_role(o, 'viewer@plc-demo.example.test', 'coordinator', '{}'); raise exception 'FAIL 2: demo changed roles';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  select id into u from auth.users where lower(email) = 'faculty@plc-demo.example.test';
  perform plc._demo_as(u); set local role authenticated;
  if plc.role(o) <> 'faculty_coordinator' then raise exception 'FAIL 2: faculty'; end if;
  reset role;
  select id into u from auth.users where lower(email) = 'student@plc-demo.example.test';
  perform plc._demo_as(u); set local role authenticated;
  if plc.my_student(o) is null or plc.role(o) is not null or (select count(*) from plc.my_orgs()) <> 1 then raise exception 'FAIL 2: student'; end if;
  reset role;
  if not exists (select 1 from plc.student where org_id = o and email = 'placed@plc-demo.example.test' and status = 'placed' and user_id is not null) then raise exception 'FAIL 2: placed student'; end if;
  if to_regclass('plc.recruiter_user') is not null then
    select id into u from auth.users where lower(email) = 'recruiter@plc-demo.example.test';
    perform plc._demo_as(u); set local role authenticated;
    if plc.my_recruiter(o) is null or plc.role(o) is not null then raise exception 'FAIL 2: recruiter'; end if;
    reset role;
    if core.login_for_email('recruiter@plc-demo.example.test') is null then raise exception 'FAIL 2: recruiter has no membership'; end if;
  end if;
  if core.login_for_email('student@plc-demo.example.test') is null then raise exception 'FAIL 2: student has no membership'; end if;
  perform plc._demo_as(null);

  -- a second rebuild wipes and rebuilds the same organisation
  j := plc.demo_rebuild();
  if (j ->> 'org')::uuid <> o or (select count(*) from plc.company where org_id = o) <> 5 then raise exception 'FAIL 3: rebuild %', j; end if;
  -- demo logins keep their email
  begin update auth.users set email = 'x@example.test' where lower(email) = 'viewer@plc-demo.example.test'; raise exception 'FAIL 3: demo email changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  raise notice 'test-0401 OK';
end $$;
