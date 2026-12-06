-- Self-test for 0834 (the jobs relay). The ten minute dispatchers are off and the watchdog is on; only the service role may
-- call the relay. An HRMS webhook is taken once, signed exactly as the dispatcher signed it, retried after a 500 (a repeated
-- report is ignored), delivered on its second try; a try with no answer for 10 minutes counts as failed; a missing signing key
-- ends the delivery; 10 failures in a row switch the endpoint off. A notification is taken, sent back to the queue, then sent.
-- The in-database steps and the watchdog run. Rolled back.
begin;
do $$
declare
  v_org uuid; v_sec uuid; v_ep bigint; v_ep2 bigint; v_d bigint; v_d2 bigint; v_d3 bigint; j jsonb; w jsonb; n int; v_ts text;
  v_school bigint; v_nid bigint; v_nd bigint; r record; v_job text;
begin
  foreach v_job in array array['alum-webhook-dispatch', 'ct-webhook-dispatch', 'desk-webhook-dispatch', 'fin-webhook-dispatch',
                               'hr-webhook-dispatch', 'plc-webhook-dispatch', 'link-dispatch', 'notifications-dispatch',
                               'notifications-fanout', 'transport-alert-drain'] loop
    if exists (select 1 from cron.job where jobname = v_job) then raise exception 'FAIL % is still scheduled', v_job; end if;
  end loop;
  if not exists (select 1 from cron.job where jobname = 'relay-watchdog' and command = 'select app.relay_watchdog()') then
    raise exception 'FAIL the watchdog is not scheduled'; end if;
  if has_function_privilege('anon', 'public.relay_claim(int,int)', 'execute')
     or has_function_privilege('authenticated', 'public.relay_claim(int,int)', 'execute')
     or has_function_privilege('authenticated', 'public.relay_webhook_jobs(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.relay_notify_jobs(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.relay_webhook_settle(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.relay_notify_settle(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.relay_work()', 'execute')
     or not has_function_privilege('service_role', 'public.relay_claim(int,int)', 'execute') then
    raise exception 'FAIL relay functions callable by the wrong roles'; end if;
  if app._relay_guard((select s from app.relay_stream s where k = 'hr')) <> 'and hr.writable(d.org_id)'
     or app._relay_guard((select s from app.relay_stream s where k = 'ct')) <> '' then
    raise exception 'FAIL plan guards'; end if;

  -- webhooks (HRMS)
  select o.id into v_org from core.organisation o where hr.writable(o.id) and exists (select 1 from hr.employee e where e.org_id = o.id)
   order by o.id limit 1;
  if v_org is null then raise notice 'test-0834 SKIP: no HRMS organisation'; return; end if;
  v_sec := vault.create_secret('test-0834-signing-key', 'test-0834-' || gen_random_uuid());
  insert into hr.webhook_endpoint (org_id, url, events, secret_id, secret_hint, active)
  values (v_org, 'https://hooks.example.com/eternity', '{employee.created}', v_sec, 'test', true) returning id into v_ep;
  insert into hr.webhook_delivery (org_id, endpoint_id, event_id, event, payload, status, attempts, next_attempt_at)
  values (v_org, v_ep, gen_random_uuid(), 'employee.created', '{"id": 1, "name": "Test person"}', 'pending', 0, now() - interval '1 second')
  returning id into v_d;
  j := public.relay_claim(1000, 0);
  if not (j->'webhooks') @> jsonb_build_array(jsonb_build_array('hr', v_d, 1)) or (select status from hr.webhook_delivery where id = v_d) <> 'sending' then
    raise exception 'FAIL first claim: %', j; end if;
  if (public.relay_claim(1000, 0)->'webhooks') @> jsonb_build_array(jsonb_build_array('hr', v_d, 1)) then raise exception 'FAIL taken twice'; end if;
  w := public.relay_webhook_jobs(jsonb_build_array(jsonb_build_array('hr', v_d, 1)));
  v_ts := w->0->'headers'->>'X-Eternity-Timestamp';
  if jsonb_array_length(w) <> 1 or w->0->>'url' <> 'https://hooks.example.com/eternity'
     or w->0->>'body' <> (select payload::text from hr.webhook_delivery where id = v_d)
     or w->0->'headers'->>'User-Agent' <> 'EternityHR-Webhooks/1'
     or w->0->'headers'->>'X-Eternity-Event' <> 'employee.created'
     or w->0->'headers'->>'X-Eternity-Signature' <> 'v1=' || encode(extensions.hmac(v_ts || '.' || (w->0->>'body'), 'test-0834-signing-key', 'sha256'), 'hex') then
    raise exception 'FAIL webhook job: %', w; end if;
  if jsonb_array_length(public.relay_webhook_jobs(jsonb_build_array(jsonb_build_array('hr', v_d, 2)))) <> 0 then
    raise exception 'FAIL a job for a try that is not current'; end if;
  n := public.relay_webhook_settle(jsonb_build_array(jsonb_build_object('s', 'hr', 'id', v_d, 'attempt', 1, 'status', 500)));
  select * into r from hr.webhook_delivery where id = v_d;
  if n <> 1 or r.status <> 'pending' or r.last_error <> 'HTTP 500' or r.http_status <> 500
     or r.next_attempt_at not between now() + interval '55 seconds' and now() + interval '65 seconds'
     or (select fail_streak from hr.webhook_endpoint where id = v_ep) <> 1 then
    raise exception 'FAIL after a 500: settled %, row %', n, to_jsonb(r); end if;
  if public.relay_webhook_settle(jsonb_build_array(jsonb_build_object('s', 'hr', 'id', v_d, 'attempt', 1, 'status', 200))) <> 0 then
    raise exception 'FAIL a repeated report settled again'; end if;
  update hr.webhook_delivery set next_attempt_at = now() - interval '1 second' where id = v_d;
  j := public.relay_claim(1000, 0);
  if not (j->'webhooks') @> jsonb_build_array(jsonb_build_array('hr', v_d, 2)) then raise exception 'FAIL second claim: %', j; end if;
  n := public.relay_webhook_settle(jsonb_build_array(jsonb_build_object('s', 'hr', 'id', v_d, 'attempt', 2, 'status', 204)));
  select * into r from hr.webhook_delivery where id = v_d;
  if n <> 1 or r.status <> 'delivered' or r.delivered_at is null or r.last_error is not null
     or (select fail_streak from hr.webhook_endpoint where id = v_ep) <> 0 then
    raise exception 'FAIL delivery: %', to_jsonb(r); end if;

  -- no answer within 10 minutes
  insert into hr.webhook_delivery (org_id, endpoint_id, event_id, event, payload, status, attempts, next_attempt_at)
  values (v_org, v_ep, gen_random_uuid(), 'employee.created', '{"id": 2}', 'pending', 0, now() - interval '1 second') returning id into v_d2;
  perform public.relay_claim(1000, 0);
  update hr.webhook_delivery set sent_at = now() - interval '11 minutes' where id = v_d2;
  perform public.relay_claim(0, 0);
  select * into r from hr.webhook_delivery where id = v_d2;
  if r.status <> 'pending' or r.last_error <> 'No answer' or r.attempts <> 1 then raise exception 'FAIL no answer: %', to_jsonb(r); end if;

  -- no signing key: dead at once
  insert into hr.webhook_endpoint (org_id, url, events, secret_id, secret_hint, active)
  values (v_org, 'https://hooks.example.com/other', '{employee.created}', null, 'none', true) returning id into v_ep2;
  insert into hr.webhook_delivery (org_id, endpoint_id, event_id, event, payload, status, attempts, next_attempt_at)
  values (v_org, v_ep2, gen_random_uuid(), 'employee.created', '{"id": 3}', 'pending', 0, now() - interval '1 second') returning id into v_d3;
  perform public.relay_claim(1000, 0);
  if jsonb_array_length(public.relay_webhook_jobs(jsonb_build_array(jsonb_build_array('hr', v_d3, 1)))) <> 0
     or (select status || ' ' || last_error from hr.webhook_delivery where id = v_d3) <> 'dead Signing secret missing' then
    raise exception 'FAIL missing key: %', (select to_jsonb(d) from hr.webhook_delivery d where id = v_d3); end if;

  -- ten failures in a row switch the address off; what waited for it is dead
  update hr.webhook_endpoint set fail_streak = 9 where id = v_ep;
  update hr.webhook_delivery set next_attempt_at = now() - interval '1 second' where id = v_d2;
  perform public.relay_claim(1000, 0);
  perform public.relay_webhook_settle(jsonb_build_array(jsonb_build_object('s', 'hr', 'id', v_d2, 'attempt', 2, 'status', null, 'error', 'Timed out')));
  if (select active from hr.webhook_endpoint where id = v_ep)
     or (select status from hr.webhook_delivery where id = v_d2) <> 'dead'
     or (select last_error from hr.webhook_delivery where id = v_d2) <> 'Timed out (address switched off)' then
    raise exception 'FAIL switch-off: endpoint %, row %', (select to_jsonb(e) from hr.webhook_endpoint e where id = v_ep),
      (select to_jsonb(d) from hr.webhook_delivery d where id = v_d2); end if;

  -- notifications
  select n.id, n.school_id into v_nid, v_school from comms.notification n order by n.id limit 1;
  if v_nid is null then raise notice 'test-0834 SKIP notifications: none on this copy';
  else
    insert into comms.notification_delivery (school_id, notification_id, channel, provider, to_address, body, status, attempts, next_attempt_at, priority)
    values (v_school, v_nid, 'sms', 'http', '+919000000834', 'test-0834', 'queued', 0, now() - interval '1 day', 0) returning id into v_nd;
    j := public.relay_claim(0, 500);
    if not (j->'notify') @> jsonb_build_array(jsonb_build_array(v_nd, 1)) then raise exception 'FAIL notification claim: %', j; end if;
    select * into r from public.relay_notify_jobs(jsonb_build_array(jsonb_build_array(v_nd, 1)));
    if r.id is distinct from v_nd or r.to_address <> '+919000000834' or r.body <> 'test-0834' or r.attempt <> 1 then
      raise exception 'FAIL notification job: %', to_jsonb(r); end if;
    if exists (select 1 from public.relay_notify_jobs(jsonb_build_array(jsonb_build_array(v_nd, 2)))) then
      raise exception 'FAIL a notification job for a try that is not current'; end if;
    n := public.relay_notify_settle(jsonb_build_array(jsonb_build_object('id', v_nd, 'attempt', 1, 'ok', false, 'error', 'Gateway said no')));
    select * into r from comms.notification_delivery where id = v_nd;
    if n <> 1 or r.status <> 'queued' or r.last_error <> 'Gateway said no'
       or r.next_attempt_at not between now() + interval '4 minutes' and now() + interval '6 minutes' then
      raise exception 'FAIL notification retry: %', to_jsonb(r); end if;
    if public.relay_notify_settle(jsonb_build_array(jsonb_build_object('id', v_nd, 'attempt', 1, 'ok', true, 'ref', 'x'))) <> 0 then
      raise exception 'FAIL a repeated notification report settled again'; end if;
    update comms.notification_delivery set next_attempt_at = now() - interval '1 day' where id = v_nd;
    j := public.relay_claim(0, 500);
    n := public.relay_notify_settle(jsonb_build_array(jsonb_build_object('id', v_nd, 'attempt', 2, 'ok', true, 'ref', 'gw-1')));
    select * into r from comms.notification_delivery where id = v_nd;
    if n <> 1 or r.status <> 'sent' or r.provider_ref <> 'gw-1' or r.sent_at is null then raise exception 'FAIL notification sent: %', to_jsonb(r); end if;
  end if;

  -- the in-database steps, the tick record and the watchdog
  j := public.relay_work();
  if j->'errors' <> '[]'::jsonb then raise exception 'FAIL relay_work: %', j; end if;
  if (select last_tick from app.relay_state) < now() - interval '1 minute' or (select last_work from app.relay_state) is null then
    raise exception 'FAIL tick not recorded'; end if;
  if app.relay_watchdog() <> 'relay ticking' then raise exception 'FAIL watchdog ran while the relay ticks'; end if;
  update app.relay_state set last_work = now() - interval '4 minutes';
  v_job := app.relay_watchdog();
  if v_job not like 'relay ticking, its work not finished since %: ran it here' then raise exception 'FAIL watchdog (work): %', v_job; end if;
  update app.relay_state set last_tick = now() - interval '4 minutes';
  v_job := app.relay_watchdog();
  if v_job not like 'relay silent since %: ran the dispatchers' then raise exception 'FAIL watchdog: %', v_job; end if;
  raise notice 'test-0834 OK: relay takes, signs, retries, delivers, switches off and sends notifications; watchdog covers a silent relay and unfinished work';
end $$;
rollback;
