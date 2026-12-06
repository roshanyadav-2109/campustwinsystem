-- Self-test for 0839 (punches through the queue). Uploads handed over together are each taken as device_ingest takes them:
-- a known machine's punch is stored once even when the same upload comes twice (a retried queue message), an unknown machine
-- gets "unknown", a broken upload does not spoil the others; more than 100 are refused; the relay's work step drains the
-- attendance recompute queue of any organisation; only the service role reaches the queue's call. Rolled back.
begin;
do $$
declare v_org uuid; v_emp bigint; v_code text; v_dev bigint; j jsonb; up jsonb; w jsonb;
begin
  if has_function_privilege('authenticated', 'public.punch_ingest_many(jsonb)', 'execute') or has_function_privilege('anon', 'public.punch_ingest_many(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.punch_ingest_many(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'hr.punch_queue_drain(int)', 'execute') then
    raise exception 'FAIL punch calls reachable by the wrong roles'; end if;

  select e.org_id, e.id, e.code into v_org, v_emp, v_code from hr.employee e where e.code is not null order by e.id limit 1;
  if v_emp is null then raise exception 'FAIL no employee with a code on this copy'; end if;
  insert into hr.punch_device (org_id, name, vendor, serial, token_hash, token_hint)
  values (v_org, 'Test gate 0839', 'zkteco', 'SN0839TEST', repeat('b', 64), 'bbbb') returning id into v_dev;

  up := jsonb_build_object('sn', 'SN0839TEST', 'ip', '203.0.113.39',
          'rows', jsonb_build_array(jsonb_build_object('u', v_code, 't', '2026-12-01 09:01:02'), jsonb_build_object('u', 'NOBODY0839', 't', '2026-12-01 09:02:00')));
  j := public.punch_ingest_many(jsonb_build_array(up, jsonb_build_object('sn', 'NOSUCH0839', 'rows', '[]'::jsonb, 'ip', '203.0.113.39'),
         jsonb_build_object('sn', 'SN0839TEST', 'ip', '203.0.113.39', 'rows', '"not an array"'::jsonb), up));
  if jsonb_array_length(j) <> 4 or j->0->>'status' <> 'ok' or (j->0->>'rows')::int <> 2 or (j->0->>'unknown')::int <> 1
     or j->1->>'status' <> 'unknown' or j->2->>'status' <> 'ok' or j->3->>'status' <> 'ok' or (j->3->>'rows')::int <> 0 then
    raise exception 'FAIL answers: %', j; end if;
  if (select count(*) from hr.punch_raw where device_id = v_dev) <> 2 then raise exception 'FAIL raw punches: %', (select count(*) from hr.punch_raw where device_id = v_dev); end if;
  if not exists (select 1 from hr.punch where employee_id = v_emp and punched_at = ('2026-12-01 09:01:02'::timestamp at time zone (select tz from hr.punch_device where id = v_dev)) and source = 'device') then
    raise exception 'FAIL the employee''s punch was not stored'; end if;

  begin
    perform public.punch_ingest_many((select jsonb_agg(up) from generate_series(1, 101)));
    raise exception 'FAIL 101 uploads taken';
  exception when others then
    if sqlerrm not like 'punch_ingest_many: an array of at most 100%' then raise; end if;
  end;

  -- the recompute queue, drained by the relay's work step
  insert into hr.punch_recompute_queue (org_id, employee_id, from_day, to_day) values (v_org, v_emp, date '2026-12-01', date '2026-12-01')
  on conflict (org_id, employee_id) do update set from_day = excluded.from_day, to_day = excluded.to_day;
  w := public.relay_work();
  if (w->>'punch')::int < 1 or exists (select 1 from hr.punch_recompute_queue where org_id = v_org and employee_id = v_emp) then
    raise exception 'FAIL relay work did not drain the recompute queue: %', w; end if;
  raise notice 'test-0839 OK: uploads together, once each, unknown machines, the recompute drained by the relay';
end $$;
rollback;
