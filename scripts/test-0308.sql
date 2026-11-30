-- Self-test for migration 0308 (punch devices). Run via scripts/dry-run.py (rolls back).
begin;
do $$
declare ua uuid; ub uuid; o uuid; o2 uuid; e1 bigint; e2 bigint; r jsonb; dv jsonb; dv2 jsonb; d1 bigint; tok text; n int; v_in timestamptz; pa timestamptz;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into ub from auth.users order by created_at desc limit 1;
  insert into core.organisation (name, kind) values ('Sample - Punch devices A', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample PD', 'Karnataka');
  insert into core.organisation (name, kind) values ('Sample - Punch devices B', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o2, 'hr', 'active');
  insert into hr.settings (org_id, brand_name, default_state) values (o2, 'Sample PD2', 'Karnataka');
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender) values (o, 'PD1', 'Punch One', '2022-01-01', 'male') returning id into e1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender) values (o, 'PD2', 'Punch Two', '2022-01-01', 'male') returning id into e2;
  insert into hr.employee_work (org_id, employee_id, device_code) values (o, e2, '777');

  -- add needs an HR admin
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  begin
    perform hr.punch_device_add(o, 'Gate', 'zkteco', 'TESTSN0308A', 'iClock', 'Gate', 'Asia/Kolkata');
    if ub <> ua then raise exception 'FAIL non-admin added a device'; end if;
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  dv := hr.punch_device_add(o, 'Gate', 'zkteco', 'TESTSN0308A', 'iClock', 'Gate', 'Asia/Kolkata');
  d1 := (dv ->> 'id')::bigint; tok := dv ->> 'token';
  if tok !~ '^[0-9a-f]{64}$' then raise exception 'FAIL token shape'; end if;
  if exists (select 1 from hr.punch_device where token_hash = tok) then raise exception 'FAIL token stored in clear'; end if;
  if not exists (select 1 from hr.access_event where org_id = o and entity = 'punch_device' and action = 'added') then raise exception 'FAIL add not logged'; end if;
  begin perform hr.punch_device_add(o, 'Dup', 'zkteco', 'testsn0308a', null, null, 'Asia/Kolkata'); raise exception 'FAIL duplicate serial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.punch_device_add(o, 'Bad', 'zkteco', 'TESTSN0308Z', null, null, 'Nowhere/City'); raise exception 'FAIL bad tz';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  dv2 := hr.punch_device_add(o, 'HQ face', 'hikvision', null, null, null, 'Asia/Kolkata');

  -- unknown serial / bad token rejected
  if hr.device_ingest('NOSUCHSN123', null, '[]', '1.2.3.4') ->> 'status' <> 'unknown' then raise exception 'FAIL unknown serial'; end if;
  if hr.device_ingest(null, repeat('a', 64), '[]', '1.2.3.4') ->> 'status' <> 'unknown' then raise exception 'FAIL unknown token'; end if;

  -- push by serial: employee by code (PD1), by device code (777), unknown (999); naive time is read in the machine zone (IST)
  r := hr.device_ingest('testsn0308a', null, jsonb_build_array(
        jsonb_build_object('u', 'PD1', 't', to_char((now() at time zone 'Asia/Kolkata') - interval '2 hours', 'YYYY-MM-DD HH24:MI:SS')),
        jsonb_build_object('u', '777', 't', to_char((now() at time zone 'Asia/Kolkata') - interval '2 hours', 'YYYY-MM-DD HH24:MI:SS')),
        jsonb_build_object('u', '999', 't', to_char((now() at time zone 'Asia/Kolkata') - interval '90 minutes', 'YYYY-MM-DD HH24:MI:SS')),
        jsonb_build_object('u', 'PD1', 't', 'garbage')), '1.2.3.4');
  if r ->> 'status' <> 'ok' or (r ->> 'rows')::int <> 3 or (r ->> 'unknown')::int <> 1 then raise exception 'FAIL push result %', r; end if;
  select min(punched_at) into pa from hr.punch where org_id = o and employee_id = e1 and source = 'device';
  if pa is null or abs(extract(epoch from (pa - (now() - interval '2 hours')))) > 5 then raise exception 'FAIL time zone read: %', pa; end if;
  if (select count(*) from hr.punch where org_id = o and source = 'device') <> 2 then raise exception 'FAIL punch rows'; end if;
  if not exists (select 1 from hr.attendance a where a.org_id = o and a.employee_id = e2 and a.check_in is not null) then raise exception 'FAIL attendance not worked out'; end if;

  -- duplicate push adds nothing
  r := hr.device_ingest('TESTSN0308A', null, jsonb_build_array(jsonb_build_object('u', 'PD1', 't', to_char((now() at time zone 'Asia/Kolkata') - interval '2 hours', 'YYYY-MM-DD HH24:MI:SS'))), null);
  if (r ->> 'rows')::int <> 0 then raise exception 'FAIL duplicate stored %', r; end if;

  -- ISO with offset, via token
  r := hr.device_ingest(null, (dv2 ->> 'token'), jsonb_build_array(jsonb_build_object('u', 'PD2', 't', to_char(now() - interval '3 hours', 'YYYY-MM-DD"T"HH24:MI:SS') || '+00:00')), null);
  if (r ->> 'rows')::int <> 1 then raise exception 'FAIL iso push %', r; end if;

  -- unknown codes list, then map and process
  select count(*) into n from hr.punch_unknown_codes(o);
  if n <> 1 then raise exception 'FAIL unknown list %', n; end if;
  n := hr.punch_map_code(o, '999', e1);
  if n <> 1 or exists (select 1 from hr.punch_raw where org_id = o and employee_id is null) then raise exception 'FAIL map'; end if;
  if (select count(*) from hr.punch where org_id = o and employee_id = e1 and source = 'device') <> 2 then raise exception 'FAIL mapped punches'; end if;
  begin perform hr.punch_map_code(o, '777', e1); raise exception 'FAIL code of another'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- another org cannot see or touch this org's machines, and org comes from the device row
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  if ub <> ua then
    begin perform hr.punch_device_remove(o, d1); raise exception 'FAIL foreign remove'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  begin perform hr.punch_device_remove(o2, d1); raise exception 'FAIL wrong-org remove'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from hr.punch where org_id = o2) then raise exception 'FAIL leak'; end if;

  -- rotate: old secret stops working
  tok := hr.punch_device_rotate(o, (dv2 ->> 'id')::bigint);
  if hr.device_ingest(null, (dv2 ->> 'token'), '[]', null) ->> 'status' <> 'unknown' then raise exception 'FAIL old secret still works'; end if;
  if hr.device_ingest(null, tok, '[]', null) ->> 'status' <> 'ok' then raise exception 'FAIL new secret'; end if;

  -- switched off = rejected; rate limit
  perform hr.punch_device_set_active(o, d1, false);
  if hr.device_ingest('TESTSN0308A', null, '[]', null) ->> 'status' <> 'unknown' then raise exception 'FAIL inactive accepted'; end if;
  perform hr.punch_device_set_active(o, d1, true);
  update hr.punch_device set win_start = now(), win_count = 240 where id = d1;
  if hr.device_ingest('TESTSN0308A', null, '[]', null) ->> 'status' <> 'rate' then raise exception 'FAIL rate limit'; end if;

  -- remove, logged
  perform hr.punch_device_remove(o, d1);
  if not exists (select 1 from hr.access_event where org_id = o and entity = 'punch_device' and action = 'removed') then raise exception 'FAIL remove not logged'; end if;
  if hr.device_ingest('TESTSN0308A', null, '[]', null) ->> 'status' <> 'unknown' then raise exception 'FAIL removed accepted'; end if;
end $$;
