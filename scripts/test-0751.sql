-- Self-test for 0751 (Placement drive set-up on one page).  python scripts/dry-run.py supabase/migrations/0751_plc_drive_setup.sql scripts/test-0751.sql
do $$
declare
  uh uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); c1 bigint; r jsonb; n int;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plc751-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uv, uo]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc 0751'), (o2, 'Sample — plc 0751 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, uo, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uv, 'viewer', '{}');
  insert into plc.company (org_id, name) values (o1, 'C1') returning id into c1;

  -- the head: drive, job, rules and two rounds in one go
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.drive_setup(o1, c1, '{"title":"W1","kind":"on_campus","public_mode":"off"}', '{"title":"SDE","kind":"job","work_mode":"onsite","ctc_max":"900000"}',
                       '{"min_cgpa":7}', '[{"name":"Aptitude","kind":"aptitude","mode":"in_person"},{"name":"HR","kind":"hr","mode":"in_person"}]');
  reset role;
  if (r->>'rounds')::int <> 2 or r->>'job' is null then raise exception 'FAIL 1: %', r; end if;
  if not exists (select 1 from plc.job where id = (r->>'job')::bigint and drive_id = (r->>'drive')::bigint and status = 'draft') then raise exception 'FAIL 1b: job not in drive'; end if;
  if (select (rules->>'min_cgpa')::numeric from plc.eligibility where job_id = (r->>'job')::bigint) <> 7 then raise exception 'FAIL 1c: rules'; end if;
  if (select array_agg(name order by seq) from plc.round where drive_id = (r->>'drive')::bigint) <> array['Aptitude', 'HR'] then raise exception 'FAIL 1d: rounds'; end if;

  -- a bad round (no name) rolls the whole set-up back
  select count(*) into n from plc.drive where org_id = o1;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  begin
    perform plc.drive_setup(o1, c1, '{"title":"W2"}', '{"title":"X"}', null, '[{"name":""}]');
    raise exception 'FAIL 2: accepted a round with no name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if;
  end;
  reset role;
  if (select count(*) from plc.drive where org_id = o1) <> n or exists (select 1 from plc.job where org_id = o1 and title = 'X') then raise exception 'FAIL 2b: partial set-up kept'; end if;

  -- a viewer and another institution's owner cannot set up a drive
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.drive_setup(o1, c1, '{"title":"V"}', null, null, null); raise exception 'FAIL 3: viewer'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.drive_setup(o2, c1, '{"title":"O"}', null, null, null); raise exception 'FAIL 4: other institution'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if (select count(*) from plc.drive where org_id in (o1, o2)) <> n then raise exception 'FAIL 4b: drives written'; end if;
  if has_function_privilege('anon', 'plc.drive_setup(uuid, bigint, jsonb, jsonb, jsonb, jsonb)', 'execute') then raise exception 'FAIL 5: anon'; end if;
  raise notice 'test-0751 OK';
end $$;
