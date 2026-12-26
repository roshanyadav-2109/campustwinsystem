-- Self-test for 1101 (how an alumnus can help). Run after the migration, inside a transaction that is rolled back.
do $$
declare
  ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); um uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  a uuid; b uuid; m bigint; m2 bigint; r jsonb; n int;
  em text := 'qa-1101-' || left(um::text, 8) || '@example.com'; en text := 'qa-1101-' || left(un::text, 8) || '@example.com';
begin
  insert into auth.users (id, email, aud, role) select u, case u when um then em when un then en else 'qa-1101-' || left(u::text, 8) || '@example.com' end,
    'authenticated', 'authenticated' from unnest(array[ua, ue, um, un, uo]) u;
  insert into core.organisation (name, kind) values ('Sample 1101', 'college') returning id into a;
  insert into core.organisation (name, kind) values ('Sample 1101 other', 'college') returning id into b;
  insert into core.subscription (org_id, product_code, status) values (a, 'alumni', 'active'), (b, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role) values (a, ua, 'owner'), (b, uo, 'owner') on conflict (org_id, user_id) do update set role = excluded.role;
  insert into alum.team (org_id, user_id, role) values (a, ue, 'editor');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (a, 'Helper', em, 2015, 'verified', um) returning id into m;
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (a, 'Another', en, 2016, 'verified', un) returning id into m2;

  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.help_save(a, array['talk', 'intern', 'talk'], 'Weekends');
  r := alum.help_mine(a);
  if jsonb_array_length(r->'kinds') <> 2 or r->>'note' <> 'Weekends' then raise exception 'FAIL 1: mine %', r; end if;
  begin perform alum.help_save(a, array['money'], null); raise exception 'FAIL 2: unknown kind';
  exception when check_violation then null; end;
  begin perform alum.help_list(a); raise exception 'FAIL 3: alumnus read the office list';
  exception when insufficient_privilege then null; end;
  begin select count(*) into n from alum.help_offer; raise exception 'FAIL 4: direct table read';
  exception when insufficient_privilege then null; end;
  begin perform alum.help_save(b, array['talk'], null); raise exception 'FAIL 5: wrote at another institution';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', un, 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(alum.help_mine(a)->'kinds') <> 0 then raise exception 'FAIL 6: sees another''s'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.help_list(a); raise exception 'FAIL 7: editor read the office list';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.help_list(a); raise exception 'FAIL 8: other institution read';
  exception when insufficient_privilege then null; end;
  if jsonb_array_length(alum.help_list(b)->'rows') <> 0 then raise exception 'FAIL 8b: leaked'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  r := alum.help_list(a, 'intern');
  if jsonb_array_length(r->'rows') <> 1 or r->'rows'->0->>'name' <> 'Helper' or (r->'counts'->>'talk')::int <> 1 or r->'rows'->0 ? 'email' then raise exception 'FAIL 9: office %', r; end if;
  if jsonb_array_length(alum.help_list(a, 'fund')->'rows') <> 0 then raise exception 'FAIL 10: filter'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.help_save(a, '{}', 'ignored');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(alum.help_list(a)->'rows') <> 0 then raise exception 'FAIL 11: withdrawn still listed'; end if;
  reset role;

  if has_function_privilege('anon', 'alum.help_list(uuid,text)', 'execute') or has_function_privilege('anon', 'alum.help_save(uuid,text[],text)', 'execute') then raise exception 'FAIL 12: anon'; end if;
  raise notice 'test-1101 OK';
end $$;
