-- Self-test for 0387 (HR attendance machine address guard). python scripts/dry-run.py supabase/migrations/0387_hr_device_ip_guard_doc.sql scripts/test-0387.sql
do $$
declare o uuid := gen_random_uuid(); d bigint; j jsonb; x record;
begin
  insert into core.organisation (id, name) values (o, 'Sample — hr 87');
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into hr.punch_device (org_id, name, vendor, serial, token_hash, token_hint) values (o, 'Gate', 'zkteco', 'SN87TEST01', repeat('a', 64), 'abcd') returning id into d;

  j := hr.device_ingest('SN87TEST01', null, '[]'::jsonb, '203.0.113.5');
  if j ->> 'status' <> 'ok' then raise exception 'FAIL 1 %', j; end if;
  select * into x from hr.punch_device where id = d;
  if x.ip_flag is not null then raise exception 'FAIL 2 first address flagged'; end if;
  j := hr.device_ingest('SN87TEST01', null, '[]'::jsonb, '203.0.113.5');
  if (select ip_flag from hr.punch_device where id = d) is not null then raise exception 'FAIL 3 same address flagged'; end if;
  j := hr.device_ingest('SN87TEST01', null, '[]'::jsonb, '198.51.100.9');
  if j ->> 'status' <> 'ok' or (select ip_flag from hr.punch_device where id = d) is null then raise exception 'FAIL 4 new address not flagged: %', j; end if;

  -- an allow-list refuses other addresses, answered as unknown
  update hr.punch_device set allowed_ips = array['203.0.113.5'] where id = d;
  if hr.device_ingest('SN87TEST01', null, '[]'::jsonb, '198.51.100.77') ->> 'status' <> 'unknown' then raise exception 'FAIL 5 other address accepted'; end if;
  if hr.device_ingest('SN87TEST01', null, '[]'::jsonb, '203.0.113.5') ->> 'status' <> 'ok' then raise exception 'FAIL 6 allowed address refused'; end if;
  raise notice 'test-0387 OK';
end $$;
