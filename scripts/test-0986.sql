-- Self-test for 0986 (registered tablet + photo tile + PIN sign-in for staff without email). Rolled back; raises on failure.
--  A. enrolment: code works once; a wrong or expired code fails; a re-enrol code kills the old key
--  B. PIN rules: trivial PINs refused; 5 wrong tries lock the person until the office resets; per-person, not per-tablet
--  C. the tile list shows only people of that tablet's place, with first names
--  D. scope: a gate session sees only gate units (not the mess unit it is also assigned to), no admin, no head areas, no rows of other
--     tables (staff, school); idle, ended, revoked or other-tablet sessions open nothing
--  E. PIN not required: tapping the photo is enough; setting changes by office only
--  F. every table outside Operations has the device block; helpers closed; a non-office person cannot manage tablets
begin;
do $t$
declare
  sc bigint; uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); sid uuid := gen_random_uuid(); sid2 uuid := gen_random_uuid();
  so bigint; sg bigint; sx bigint; g1 bigint; m1 bigint; dev uuid; dev2 uuid; j jsonb; code text; kh text := repeat('a', 64); kh2 text := repeat('b', 64);
  n int; ids bigint[]; claims_dev text; claims_dev2 text; miss text;
begin
  insert into auth.users (id, email, aud, role, last_sign_in_at) values (uo, 'qa-986-o-' || uo || '@example.com', 'authenticated', 'authenticated', now());
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values
    (ug, ug || '@device.campustwin.invalid', 'authenticated', 'authenticated', '{"device_identity": true}'),
    (ux, ux || '@device.campustwin.invalid', 'authenticated', 'authenticated', '{"device_identity": true}');
  insert into public.school (name, slug, is_sample) values ('QA 986 School', 'qa-986-' || substr(md5(random()::text), 1, 8), true) returning id into sc;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 986 Office', 'principal') returning id into so;
  insert into public.staff (school_id, full_name, role) values (sc, 'Ramesh Kumar Guard', 'subject_teacher') returning id into sg;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 986 Nobody', 'subject_teacher') returning id into sx;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uo, 'staff', 'QA 986 Office', sc, so);
  insert into ops.ops_unit (school_id, kind, name) values (sc, 'gate', 'QA 986 Main gate') returning id into g1;
  insert into ops.ops_unit (school_id, kind, name) values (sc, 'mess', 'QA 986 Mess') returning id into m1;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (sc, g1, sg, 'staff'), (sc, m1, sg, 'staff');

  -- A. add a tablet, enrol
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.ops_device_save(null, 'Main gate 1', 'gate', g1, 5, null);
  dev := (j ->> 'id')::uuid;
  begin perform public.ops_device_save(null, 'main gate 1', 'gate', g1, 5, null); raise exception '0986 A0 duplicate name accepted';
  exception when others then if sqlerrm not like '%Another tablet%' then raise; end if; end;
  begin perform public.ops_device_save(null, 'Mess tablet', 'mess', g1, 5, null); raise exception '0986 A0b wrong unit kind accepted';
  exception when others then if sqlerrm not like '%does not fit%' then raise; end if; end;
  j := public.ops_device_code(dev); code := j ->> 'code';
  if code !~ '^[0-9]{6}$' then raise exception '0986 A1 code %', j; end if;
  reset role;
  if public.ops_dev_enrol('000000', kh, '1.1.1.1', 'ua') ->> 'error' is null and code <> '000000' then raise exception '0986 A2 wrong code accepted'; end if;
  update public.ops_device set enrol_expires = now() - interval '1 minute' where id = dev;
  if public.ops_dev_enrol(code, kh, '1.1.1.1', 'ua') ->> 'error' is null then raise exception '0986 A3 expired code accepted'; end if;
  update public.ops_device set enrol_expires = now() + interval '5 minutes' where id = dev;
  if public.ops_dev_enrol(code, kh, '1.1.1.1', 'ua') ->> 'ok' is null then raise exception '0986 A4 enrol failed'; end if;
  if public.ops_dev_enrol(code, kh2, '1.1.1.1', 'ua') ->> 'error' is null then raise exception '0986 A5 code used twice'; end if;
  if (select key_hash from public.ops_device where id = dev) <> kh then raise exception '0986 A6 key not stored'; end if;
  if (select enrol_hash from public.ops_device where id = dev) is not null then raise exception '0986 A6b code kept'; end if;

  -- B. PINs
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  begin perform public.ops_device_staff_set(sg, ug, true, '1234'); raise exception '0986 B1 1234 accepted';
  exception when others then if sqlerrm not like '%not easy to guess%' then raise; end if; end;
  begin perform public.ops_device_staff_set(sg, ug, true, '1111'); raise exception '0986 B2 1111 accepted';
  exception when others then if sqlerrm not like '%not easy to guess%' then raise; end if; end;
  begin perform public.ops_device_staff_set(sg, ug, true, '0000'); raise exception '0986 B3 0000 accepted';
  exception when others then if sqlerrm not like '%not easy to guess%' then raise; end if; end;
  begin perform public.ops_device_staff_set(sg, ug, true, '12345'); raise exception '0986 B4 5 digits accepted';
  exception when others then if sqlerrm not like '%not easy to guess%' then raise; end if; end;
  begin perform public.ops_device_staff_set(sx, ux, true, '4821'); raise exception '0986 B5 person with no place switched on';
  exception when others then if sqlerrm not like '%place first%' then raise; end if; end;
  begin perform public.ops_device_staff_set(sg, uo, true, '4821'); raise exception '0986 B6 a real login used as the hidden login';
  exception when others then if sqlerrm not like '%could not be made%' then raise; end if; end;
  perform public.ops_device_staff_set(sg, ug, true, '4821', 6);
  reset role;
  if (select pin_hash from public.ops_device_staff where staff_id = sg) = '4821' or (select pin_hash from public.ops_device_staff where staff_id = sg) not like '$2%' then
    raise exception '0986 B7 PIN not hashed with bcrypt'; end if;
  if (select pin_expires_at from public.ops_device_staff where staff_id = sg) < now() + interval '5 months' then raise exception '0986 B8 expiry'; end if;

  -- C. the tiles
  j := public.ops_dev_screen(kh);
  if j -> 'people' -> 0 ->> 'first' <> 'Ramesh' or jsonb_array_length(j -> 'people') <> 1 or (j -> 'device' ->> 'pin_required') <> 'true' then raise exception '0986 C1 tiles %', j; end if;
  if public.ops_dev_screen(kh2) ->> 'error' is null then raise exception '0986 C2 unknown key shown tiles'; end if;

  -- wrong tries and lock
  for n in 1..4 loop
    j := public.ops_dev_signin(kh, sg, '9999', '1.1.1.1');
    if j ->> 'error' <> 'pin' or (j ->> 'left')::int <> 5 - n then raise exception '0986 B9 try % %', n, j; end if;
  end loop;
  j := public.ops_dev_signin(kh, sg, '9999', '1.1.1.1');
  if j ->> 'error' <> 'locked' then raise exception '0986 B10 not locked %', j; end if;
  j := public.ops_dev_signin(kh, sg, '4821', '1.1.1.1');
  if j ->> 'error' <> 'locked' then raise exception '0986 B11 right PIN opened a locked person %', j; end if;
  if (select count(*) from ops.ops_audit where school_id = sc and action = 'device.pin_fail') <> 5 or not exists (select 1 from ops.ops_audit where school_id = sc and action = 'device.locked') then
    raise exception '0986 B12 audit of wrong PINs and lock'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  perform public.ops_device_staff_set(sg, ug, true, '4821', 6);
  reset role;
  j := public.ops_dev_signin(kh, sg, '4821', '1.1.1.1');
  if j ->> 'ok' is null or (j ->> 'user_id')::uuid <> ug then raise exception '0986 B13 sign-in after reset %', j; end if;
  if public.ops_dev_signin(kh, sx, '4821', '1.1.1.1') ->> 'error' <> 'person' then raise exception '0986 B14 a person of no place signed in'; end if;

  -- D. scope
  j := public.ops_dev_session_open(dev, sg, ug, sid, '1.1.1.1', 'ua');
  if j ->> 'ok' is null then raise exception '0986 D0 %', j; end if;
  claims_dev := json_build_object('sub', ug, 'role', 'authenticated', 'session_id', sid, 'amr', json_build_array(json_build_object('method', 'otp')),
                                  'app_metadata', json_build_object('device_identity', true))::text;
  perform set_config('request.jwt.claims', claims_dev, true); set local role authenticated;
  if app.device_scope() ->> 'kind' <> 'gate' then raise exception '0986 D1 no scope'; end if;
  if public.current_school_id() is distinct from sc or app.my_staff_id() is distinct from sg then raise exception '0986 D2 identity of the tablet'; end if;
  ids := app.my_ops_unit_ids('viewer');
  if not (g1 = any(ids)) or m1 = any(ids) then raise exception '0986 D3 units % (gate %, mess %)', ids, g1, m1; end if;
  ids := app.my_ops_unit_ids('staff');
  if not (g1 = any(ids)) or m1 = any(ids) then raise exception '0986 D3b write units %', ids; end if;
  if app.ops_admin() or cardinality(app.ops_head_areas(true)) > 0 or cardinality(app.ops_head_areas(false)) > 0 then raise exception '0986 D4 admin or head'; end if;
  if not (app.ops_roles() <@ array['unit_staff', 'crew']) or not ('unit_staff' = any(app.ops_roles())) then raise exception '0986 D5 roles %', app.ops_roles(); end if;
  if (select count(*) from public.staff) <> 0 or (select count(*) from public.school) <> 0 or (select count(*) from public.profile) <> 0 then raise exception '0986 D6 other tables readable'; end if;
  j := public.ops_nav();
  if j is null or jsonb_array_length(j -> 'units') <> 1 then raise exception '0986 D7 nav %', j; end if;
  if public.ops_device_list() ->> 'error' is null then raise exception '0986 D8 tablet manages tablets'; end if;
  begin perform public.ops_device_code(dev); raise exception '0986 D9 tablet made a code';
  exception when others then if sqlerrm not like '%Only the office%' then raise; end if; end;
  if public.ops_dev_touch() ->> 'staff_name' <> 'Ramesh Kumar Guard' then raise exception '0986 D10 touch'; end if;
  reset role;
  -- another login is not given the scope of this session
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'session_id', sid, 'app_metadata', json_build_object('device_identity', true))::text, true);
  set local role authenticated;
  if app.device_scope() is not null or app.my_staff_id() is not null or public.current_school_id() is not null then raise exception '0986 D11 another login used the session'; end if;
  reset role;
  -- a device login with a session id that does not exist, or none
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'session_id', gen_random_uuid(), 'app_metadata', json_build_object('device_identity', true))::text, true);
  set local role authenticated;
  if app.my_staff_id() is not null or cardinality(app.my_ops_unit_ids('viewer')) > 0 or public.current_school_id() is not null then raise exception '0986 D12 unknown session opened'; end if;
  reset role;
  -- idle: more than 5 minutes without a page
  update public.ops_device_session set last_seen_at = now() - interval '6 minutes' where session_id = sid;
  perform set_config('app.m_dev', '', true);
  perform set_config('request.jwt.claims', claims_dev, true); set local role authenticated;
  if app.device_scope() is not null or app.my_staff_id() is not null or cardinality(app.my_ops_unit_ids('viewer')) > 0 then raise exception '0986 D13 idle session still open'; end if;
  reset role;
  update public.ops_device_session set last_seen_at = now() where session_id = sid;
  perform set_config('app.m_dev', '', true);
  -- ended
  perform public.ops_dev_session_end(sid, 'end of shift');
  perform set_config('app.m_dev', '', true);
  perform set_config('request.jwt.claims', claims_dev, true); set local role authenticated;
  if app.device_scope() is not null or app.my_staff_id() is not null then raise exception '0986 D14 ended session open'; end if;
  reset role;
  if not exists (select 1 from ops.ops_audit where school_id = sc and action = 'device.signout') or not exists (select 1 from ops.ops_audit where school_id = sc and action = 'device.signin') then
    raise exception '0986 D15 audit of sign-in and out'; end if;
  -- revoked tablet: a live session stops at once
  perform public.ops_dev_session_open(dev, sg, ug, sid2);
  perform set_config('app.m_dev', '', true);
  claims_dev2 := replace(claims_dev, sid::text, sid2::text);
  perform set_config('request.jwt.claims', claims_dev2, true); set local role authenticated;
  if app.device_scope() is null then raise exception '0986 D16 new session not open'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  perform public.ops_device_revoke(dev);
  reset role;
  perform set_config('app.m_dev', '', true);
  perform set_config('request.jwt.claims', claims_dev2, true); set local role authenticated;
  if app.device_scope() is not null or app.my_staff_id() is not null then raise exception '0986 D17 revoked tablet still open'; end if;
  reset role;
  if public.ops_dev_signin(kh, sg, '4821', '1.1.1.1') ->> 'error' <> 'device' or public.ops_dev_screen(kh) ->> 'error' is null then raise exception '0986 D18 revoked tablet signs in'; end if;
  if not exists (select 1 from ops.ops_audit where school_id = sc and action = 'device.revoke') then raise exception '0986 D19 revoke not logged'; end if;

  -- re-enrol: a new code kills the old key
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.ops_device_code(dev); code := j ->> 'code';
  reset role;
  if public.ops_dev_enrol(code, kh2, '1.1.1.1', 'ua') ->> 'ok' is null then raise exception '0986 A7 re-enrol'; end if;
  if public.ops_dev_screen(kh) ->> 'error' is null or public.ops_dev_screen(kh2) ->> 'ok' is null then raise exception '0986 A8 old key still works'; end if;

  -- E. PIN not required
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  perform public.ops_device_setting_set(false);
  reset role;
  j := public.ops_dev_screen(kh2);
  if (j -> 'device' ->> 'pin_required') <> 'false' then raise exception '0986 E1 setting %', j; end if;
  if public.ops_dev_signin(kh2, sg, null, '1.1.1.1') ->> 'ok' is null then raise exception '0986 E2 tap alone failed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'session_id', sid2, 'app_metadata', json_build_object('device_identity', true))::text, true); set local role authenticated;
  begin perform public.ops_device_setting_set(true); raise exception '0986 E3 tablet changed the setting';
  exception when others then if sqlerrm not like '%Only the office%' then raise; end if; end;
  reset role;

  -- F. closed doors
  select string_agg(n2.nspname || '.' || c.relname, ', ') into miss
    from pg_class c join pg_namespace n2 on n2.oid = c.relnamespace
   where c.relkind in ('r', 'p') and c.relrowsecurity and n2.nspname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'ops', 'extensions', 'vault', 'cron', 'realtime', 'net')
     and n2.nspname not like 'pg\_%' and n2.nspname not like '\_%' and n2.nspname not like 'supabase%' and n2.nspname not like 'graphql%'
     and not (n2.nspname = 'public' and c.relname like 'ops\_%')
     and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update') or has_table_privilege('authenticated', c.oid, 'delete'))
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'device_block');
  if miss is not null then raise exception '0986 F1 tables without the tablet block (run select app.device_block_apply()): %', miss; end if;
  if has_function_privilege('authenticated', 'public.ops_dev_signin(text,bigint,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.ops_dev_enrol(text,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.ops_dev_session_open(uuid,bigint,uuid,uuid,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.ops_dev_screen(text)', 'execute')
     or has_function_privilege('anon', 'public.ops_device_list()', 'execute')
     or has_function_privilege('authenticated', 'app._dev_audit(bigint,uuid,bigint,uuid,text,text,text,jsonb,text,text)', 'execute')
     or has_function_privilege('authenticated', 'app._dev_fits(uuid,bigint)', 'execute')
     or has_function_privilege('authenticated', 'app._dev_pin_ok(text)', 'execute')
     or has_function_privilege('authenticated', 'app.device_block_apply()', 'execute')
     or has_function_privilege('authenticated', 'core._it_issues_base(uuid)', 'execute') then
    raise exception '0986 F2 functions open';
  end if;
  if has_table_privilege('authenticated', 'public.ops_device', 'select') or has_table_privilege('authenticated', 'public.ops_device_staff', 'select') or has_table_privilege('anon', 'public.ops_device_session', 'select') then
    raise exception '0986 F3 tables open'; end if;
  -- an ordinary login is untouched by the tablet rules
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if public.current_school_id() is distinct from sc or app.my_staff_id() is distinct from so or not coalesce(app.ops_admin(), false) then raise exception '0986 F4 office broken'; end if;
  if (select count(*) from public.staff) < 3 then raise exception '0986 F5 office cannot read staff'; end if;
  reset role;
  raise notice 'test-0986: ALL PASS';
end $t$;
rollback;
