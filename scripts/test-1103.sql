-- Self-test for 1103 (keep details current). Run after the migration, inside a transaction that is rolled back.
do $$
declare
  ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); um uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  a uuid; b uuid; m bigint; r jsonb; n int;
  em text := 'qa-1103-' || left(um::text, 8) || '@example.com'; en text := 'qa-1103-' || left(un::text, 8) || '@example.com';
begin
  insert into auth.users (id, email, aud, role) select u, case u when um then em when un then en else 'qa-1103-' || left(u::text, 8) || '@example.com' end,
    'authenticated', 'authenticated' from unnest(array[ua, ue, um, un, uo]) u;
  insert into core.organisation (name, kind) values ('Sample 1103', 'college') returning id into a;
  insert into core.organisation (name, kind) values ('Sample 1103 other', 'college') returning id into b;
  insert into core.subscription (org_id, product_code, status) values (a, 'alumni', 'active'), (b, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role) values (a, ua, 'owner'), (b, uo, 'owner') on conflict (org_id, user_id) do update set role = excluded.role;
  insert into alum.team (org_id, user_id, role) values (a, ue, 'editor');
  insert into alum.member (org_id, full_name, email, status, user_id) values (a, 'Old', em, 'verified', um) returning id into m;
  insert into alum.member (org_id, full_name, email, status, user_id, last_confirmed_at) values (a, 'Fresh', en, 'verified', un, now());
  insert into alum.member (org_id, full_name, status) values (a, 'No login', 'verified');

  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.details_stale(a); raise exception 'FAIL 1: alumnus read'; exception when insufficient_privilege then null; end;
  begin perform alum.details_ask(a); raise exception 'FAIL 1b: alumnus asked'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.details_ask(a); raise exception 'FAIL 2: editor asked'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.details_stale(a); raise exception 'FAIL 3: other institution'; exception when insufficient_privilege then null; end;
  if (alum.details_stale(b)->>'stale')::int <> 0 then raise exception 'FAIL 3b: leaked'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  r := alum.details_stale(a);
  if (r->>'verified')::int <> 3 or (r->>'stale')::int <> 2 or (r->>'can_ask')::int <> 1 or (r->>'no_login')::int <> 1 or r->'rows'->0 ? 'email' then raise exception 'FAIL 4: %', r; end if;
  n := alum.details_ask(a);
  if n <> 1 then raise exception 'FAIL 5: asked %', n; end if;
  if alum.details_ask(a) <> 0 or (alum.details_stale(a)->>'can_ask')::int <> 0 then raise exception 'FAIL 6: asked twice'; end if;
  reset role;
  if not exists (select 1 from alum.notification where member_id = m and kind = 'confirm_details') then raise exception 'FAIL 7: no notice'; end if;

  -- the alumnus confirms and drops off the list
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.confirm_profile(a);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  if (alum.details_stale(a)->>'stale')::int <> 1 then raise exception 'FAIL 8: still stale'; end if;
  reset role;
  if has_function_privilege('anon', 'alum.details_ask(uuid,integer)', 'execute') or has_function_privilege('authenticated', 'alum._stale(uuid,integer)', 'execute') then raise exception 'FAIL 9: rights'; end if;
  raise notice 'test-1103 OK';
end $$;
