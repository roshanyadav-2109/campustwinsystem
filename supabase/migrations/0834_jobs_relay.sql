-- 0834: the jobs Worker (eternity-jobs, apps/jobs) takes over the ten every-minute dispatchers.
--
-- Before: pg_cron ran ten jobs every minute; webhooks and notification sending left the database through pg_net, from the
-- database server itself. Now a Durable Object in eternity-jobs ticks every 5 seconds and calls two functions here:
--   relay_claim()  marks due webhook deliveries and notification deliveries as taken (in the database, before anything is
--                  sent) and returns only their ids and try numbers; the Worker puts those on Cloudflare Queues. A consumer
--                  reads its jobs (relay_webhook_jobs signs at that moment, relay_notify_jobs decrypts the provider key),
--                  sends them from Cloudflare's network and reports each answer (relay_webhook_settle, relay_notify_settle).
--                  Retry, back-off, dead and switch-off rules are the dispatchers' own. A report for a try that is no longer
--                  the current one is ignored, so a queue message delivered twice cannot settle twice.
--   relay_work()   the in-database steps the jobs ran: notification fan-out, log deliveries, cross-product links.
-- Queue messages carry ids only: no address, text or key leaves the database except to the consumer that sends it.
-- Deliveries of an organisation whose plan has ended stay untouched in the five products whose write guards then make its
-- webhook rows read-only (HRMS, Finance, Desk, Alumni, Placement); the old dispatcher stopped for every organisation at the
-- first such row.
-- Watchdog: if the Worker has not ticked for 3 minutes, a pg_cron job runs the old dispatchers, every minute, until it does.
-- Undo: data/migrations/revert/0834_revert.sql on the server (the ten jobs back exactly as they were, the watchdog removed).

create table if not exists app.relay_state (
  id int primary key default 1 check (id = 1),
  last_tick timestamptz,
  last_work timestamptz
);
-- started "now": the Worker (polling for these functions every minute) has 3 minutes before the watchdog steps in, so the
-- old dispatchers and the relay never both run at the switch-over
insert into app.relay_state (id, last_tick, last_work) values (1, now(), now()) on conflict (id) do nothing;
revoke all on app.relay_state from public, anon, authenticated;

-- The six webhook outboxes. guard: the product's "plan still running" check; its rows are left alone while it says no.
create table if not exists app.relay_stream (
  k text primary key,
  sch text not null,
  dl text not null,
  ep text not null,
  scope text not null,
  ua text not null,
  guard text
);
insert into app.relay_stream (k, sch, dl, ep, scope, ua, guard) values
  ('alum', 'alum', 'webhook_delivery', 'webhook_endpoint', 'org_id', 'EternityAlumni-Webhooks/1', 'alum.writable'),
  ('ct', 'public', 'ct_webhook_delivery', 'ct_webhook_endpoint', 'school_id', 'CampusTwin-Webhooks/1', null),
  ('desk', 'desk', 'webhook_delivery', 'webhook_endpoint', 'org_id', 'EternityDesk-Webhooks/1', 'desk.writable'),
  ('fin', 'fin', 'webhook_delivery', 'webhook_endpoint', 'org_id', 'EternityFinance-Webhooks/1', 'fin.writable'),
  ('hr', 'hr', 'webhook_delivery', 'webhook_endpoint', 'org_id', 'EternityHR-Webhooks/1', 'hr.writable'),
  ('plc', 'plc', 'webhook_delivery', 'webhook_endpoint', 'org_id', 'EternityPlacement-Webhooks/1', 'plc.writable')
on conflict (k) do update set sch = excluded.sch, dl = excluded.dl, ep = excluded.ep, scope = excluded.scope, ua = excluded.ua,
  guard = excluded.guard;
revoke all on app.relay_stream from public, anon, authenticated;

create or replace function app._relay_guard(s app.relay_stream) returns text
language sql immutable set search_path = '' as $$
  select case when s.guard is null then '' else format('and %s(d.%I)', s.guard, s.scope) end
$$;
revoke all on function app._relay_guard(app.relay_stream) from public, anon, authenticated;

-- Settle tries of one stream: [{id, attempt, status (HTTP code or null), error, final}]. As the dispatchers: a 2xx delivers;
-- anything else retries after 1 min, 5 min, 15 min, 1 h, 3 h, 6 h, then 12 h; dead after 8 tries (or at once when final);
-- an endpoint with 10 failures in a row is switched off and what waited for it is marked dead.
create or replace function app._relay_wh_settle(p_stream text, p_results jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare s app.relay_stream; v_n int := 0; v_q text := current_setting('desk.quiet', true);
begin
  select * into s from app.relay_stream where k = p_stream;
  if not found then raise exception 'Unknown webhook stream %', p_stream; end if;
  if jsonb_typeof(p_results) is distinct from 'array' or jsonb_array_length(p_results) = 0 then return 0; end if;
  perform set_config('desk.quiet', 'on', true);
  execute format($f$
    with r as (
      select (x->>'id')::bigint id, (x->>'attempt')::int attempt, nullif(x->>'status', '')::int code, x->>'error' err,
             coalesce((x->>'final')::boolean, false) final
        from jsonb_array_elements($1) x),
    s as (
      select d.id, d.endpoint_id, d.attempts, r.code, r.err, r.final, coalesce(r.code between 200 and 299, false) ok
        from %1$I.%2$I d join r on r.id = d.id and r.attempt = d.attempts
       where d.status = 'sending' %4$s
       for update of d skip locked),
    u as (
      update %1$I.%2$I d set
        status = case when s.ok then 'delivered' when s.final or s.attempts >= 8 then 'dead' else 'pending' end,
        delivered_at = case when s.ok then now() end,
        http_status = s.code,
        last_error = case when s.ok then null when s.code is not null then 'HTTP ' || s.code
                          else left(coalesce(nullif(s.err, ''), 'No answer'), 200) end,
        next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600
                                   when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
        from s where d.id = s.id returning d.endpoint_id, s.ok),
    e as (
      update %1$I.%3$I w set fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
        from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x
       where w.id = x.endpoint_id returning w.id)
    select count(*)::int from u $f$, s.sch, s.dl, s.ep, app._relay_guard(s)) using p_results into v_n;
  execute format($f$
    with off as (
      update %1$I.%3$I w set active = false, disabled_at = now(),
             disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
       where w.active and w.fail_streak >= 10 returning w.id)
    update %1$I.%2$I d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
     where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off) %4$s $f$,
    s.sch, s.dl, s.ep, app._relay_guard(s));
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
  return v_n;
end $$;
revoke all on function app._relay_wh_settle(text, jsonb) from public, anon, authenticated;

-- The tick: due work, taken. Returns {webhooks: [[stream, id, try]], notify: [[id, try]], alerts: waiting transport alerts,
-- errors: [...]} (a stream that fails is named and skipped; the others go on).
create or replace function public.relay_claim(p_webhooks int default 200, p_notify int default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s app.relay_stream; v_wh jsonb := '[]'; v_part jsonb; v_stuck jsonb; v_nt jsonb := '[]'; v_err jsonb := '[]';
        v_alerts int := 0; v_q text := current_setting('desk.quiet', true);
begin
  update app.relay_state set last_tick = now() where id = 1;
  for s in select * from app.relay_stream order by k loop
    begin
      perform set_config('desk.quiet', 'on', true);
      -- a try with no answer reported within 10 minutes counts as failed, as it did with pg_net; one the watchdog sent
      -- through pg_net settles from pg_net's answer
      execute format($f$
        select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'attempt', d.attempts, 'status', r.status_code,
                 'error', case when r.timed_out then 'Timed out' else r.error_msg end)), '[]')
          from %1$I.%2$I d left join net._http_response r on r.id = d.request_id
         where d.status = 'sending' and (r.id is not null or d.sent_at < now() - interval '10 minutes') %3$s $f$,
        s.sch, s.dl, app._relay_guard(s)) into v_stuck;
      if jsonb_array_length(v_stuck) > 0 then perform app._relay_wh_settle(s.k, v_stuck); end if;
      execute format($f$
        with c as (
          select d.id from %1$I.%2$I d join %1$I.%3$I w on w.id = d.endpoint_id and w.active
           where d.status = 'pending' and d.next_attempt_at <= now() %4$s
           order by d.next_attempt_at limit $1 for update of d skip locked),
        u as (
          update %1$I.%2$I d set status = 'sending', attempts = d.attempts + 1, sent_at = now(), request_id = null
            from c where d.id = c.id returning d.id, d.attempts)
        select coalesce(jsonb_agg(jsonb_build_array(%5$L, u.id, u.attempts)), '[]') from u $f$,
        s.sch, s.dl, s.ep, app._relay_guard(s), s.k) using greatest(0, least(coalesce(p_webhooks, 200), 1000)) into v_part;
      v_wh := v_wh || v_part;
    exception when others then
      v_err := v_err || to_jsonb(s.k || ': ' || left(sqlerrm, 200));
    end;
  end loop;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);

  begin
    -- a message taken but not reported within 10 minutes goes back to the queue (failed after 3 tries), as before
    update comms.notification_delivery set status = case when attempts >= 3 then 'failed' else 'queued' end,
      last_error = coalesce(last_error, 'Sending did not finish; retried')
    where status = 'sending' and taken_at < now() - interval '10 minutes';
    -- at most 10 per school per tick, so one school's flood does not hold up the others (as take_deliveries)
    with ranked as (
      select d.id, row_number() over (partition by d.school_id order by d.priority, d.next_attempt_at) rn, d.priority, d.next_attempt_at
        from comms.notification_delivery d
       where d.status = 'queued' and d.provider not in ('log', 'off') and d.next_attempt_at <= now()),
    pick as (select r.id from ranked r where r.rn <= 10 order by r.priority, r.next_attempt_at limit greatest(0, least(coalesce(p_notify, 100), 500))),
    due as (select d.id from comms.notification_delivery d join pick on pick.id = d.id for update of d skip locked),
    taken as (
      update comms.notification_delivery d set status = 'sending', attempts = d.attempts + 1, taken_at = now()
        from due where d.id = due.id returning d.id, d.attempts)
    select coalesce(jsonb_agg(jsonb_build_array(t.id, t.attempts)), '[]') into v_nt from taken t;
  exception when others then
    v_err := v_err || to_jsonb('notify: ' || left(sqlerrm, 200));
  end;

  select count(*) into v_alerts from ops.transport_alert where sent_at is null;
  return jsonb_build_object('webhooks', v_wh, 'notify', v_nt, 'alerts', v_alerts, 'errors', v_err);
end $$;
revoke all on function public.relay_claim(int, int) from public, anon, authenticated;
grant execute on function public.relay_claim(int, int) to service_role;

-- Webhook jobs for items [[stream, id, try]] still taken at that try: address, exact body and signed headers (signed now:
-- receivers check the timestamp). A missing signing key, or (Placement) an address its rules refuse, ends the delivery here.
create or replace function public.relay_webhook_jobs(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s app.relay_stream; v_out jsonb := '[]'; v_part jsonb; v_ok jsonb; v_bad jsonb; v_ts bigint := extract(epoch from now())::bigint;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then return '[]'; end if;
  for s in select * from app.relay_stream where k in (select x->>0 from jsonb_array_elements(p_items) x) order by k loop
    execute format($f$
      select coalesce(jsonb_agg(jsonb_build_object(
          's', %4$L, 'id', d.id, 'attempt', d.attempts, 'url', w.url, 'body', d.payload::text,
          'refuse', case when ds.decrypted_secret is null then 'Signing secret missing'
                         when %4$L = 'plc' and not plc._webhook_url_ok(w.url) then 'Address not allowed' end,
          'headers', case when ds.decrypted_secret is not null then jsonb_build_object(
             'Content-Type', 'application/json', 'User-Agent', %5$L, 'X-Eternity-Event', d.event,
             'X-Eternity-Delivery', d.event_id::text, 'X-Eternity-Timestamp', $2::text,
             'X-Eternity-Signature', 'v1=' || encode(extensions.hmac($2::text || '.' || d.payload::text, ds.decrypted_secret, 'sha256'), 'hex')) end)), '[]')
        from %1$I.%2$I d
        join (select (x->>1)::bigint id, (x->>2)::int a from jsonb_array_elements($1) x where x->>0 = %4$L) i
          on i.id = d.id and i.a = d.attempts
        join %1$I.%3$I w on w.id = d.endpoint_id
        left join vault.decrypted_secrets ds on ds.id = w.secret_id
       where d.status = 'sending' %6$s $f$, s.sch, s.dl, s.ep, s.k, s.ua, app._relay_guard(s)) using p_items, v_ts into v_part;
    select coalesce(jsonb_agg(j - 'refuse') filter (where j->>'refuse' is null), '[]'),
           coalesce(jsonb_agg(jsonb_build_object('id', j->'id', 'attempt', j->'attempt', 'error', j->>'refuse', 'final', true))
                    filter (where j->>'refuse' is not null), '[]')
      into v_ok, v_bad from jsonb_array_elements(v_part) j;
    if jsonb_array_length(v_bad) > 0 then perform app._relay_wh_settle(s.k, v_bad); end if;
    v_out := v_out || v_ok;
  end loop;
  return v_out;
end $$;
revoke all on function public.relay_webhook_jobs(jsonb) from public, anon, authenticated;
grant execute on function public.relay_webhook_jobs(jsonb) to service_role;

-- Answers: [{s, id, attempt, status, error, final}]. Returns how many tries were settled (stale reports count 0).
create or replace function public.relay_webhook_settle(p_results jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare v_k text; v_n int := 0;
begin
  if jsonb_typeof(p_results) is distinct from 'array' then return 0; end if;
  for v_k in select distinct x->>'s' from jsonb_array_elements(p_results) x loop
    v_n := v_n + app._relay_wh_settle(v_k, (select jsonb_agg(x) from jsonb_array_elements(p_results) x where x->>'s' = v_k));
  end loop;
  return v_n;
end $$;
revoke all on function public.relay_webhook_settle(jsonb) from public, anon, authenticated;
grant execute on function public.relay_webhook_settle(jsonb) to service_role;

-- Notification jobs for items [[id, try]] still taken at that try, with the school's provider settings and key.
create or replace function public.relay_notify_jobs(p_items jsonb)
returns table(id bigint, attempt int, school_id bigint, channel text, provider text, to_address text, subject text, body text,
              external_id text, config jsonb, secret text)
language sql security definer set search_path = '' as $$
  select t.id, t.attempts, t.school_id, t.channel, t.provider, t.to_address, t.subject, t.body, t.external_id, ns.config,
         (select ds.decrypted_secret from vault.decrypted_secrets ds
           where ds.id = ns.secret_id and ds.name like 'ntf:' || t.school_id || ':' || t.channel || ':%')
    from comms.notification_delivery t
    join (select (x->>0)::bigint id, (x->>1)::int a from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]' end) x) i
      on i.id = t.id and i.a = t.attempts
    left join comms.notification_setting ns on ns.school_id = t.school_id and ns.channel = t.channel
   where t.status = 'sending'
$$;
revoke all on function public.relay_notify_jobs(jsonb) from public, anon, authenticated;
grant execute on function public.relay_notify_jobs(jsonb) to service_role;

-- Answers: [{id, attempt, ok, ref, error}], as delivery_result: sent, or back to the queue after attempts x 5 minutes,
-- failed after 3 tries.
create or replace function public.relay_notify_settle(p_results jsonb) returns int
language sql security definer set search_path = '' as $$
  with r as (
    select (x->>'id')::bigint id, (x->>'attempt')::int a, coalesce((x->>'ok')::boolean, false) ok, x->>'ref' ref, x->>'error' err
      from jsonb_array_elements(case when jsonb_typeof(p_results) = 'array' then p_results else '[]' end) x),
  u as (
    update comms.notification_delivery d set
      status = case when r.ok then 'sent' when d.attempts >= 3 then 'failed' else 'queued' end,
      sent_at = case when r.ok then now() end,
      provider_ref = left(r.ref, 80), last_error = left(r.err, 200),
      next_attempt_at = case when r.ok then d.next_attempt_at else now() + (d.attempts * interval '5 minutes') end
      from r where d.id = r.id and d.attempts = r.a and d.status = 'sending' returning 1)
  select count(*)::int from u
$$;
revoke all on function public.relay_notify_settle(jsonb) from public, anon, authenticated;
grant execute on function public.relay_notify_settle(jsonb) to service_role;

-- The in-database steps. Up to ~25 s of work (fan-out 20 s, links 5 s): the data API's 8 s limit is raised for this call
-- only (PostgREST applies a function's own statement_timeout).
create or replace function public.relay_work() returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '40s' as $$
declare v_fan int := 0; v_log int := 0; v_links jsonb; v_err jsonb := '[]';
begin
  update app.relay_state set last_work = now() where id = 1;
  begin
    if exists (select 1 from comms.notification_outbox where processed_at is null and not_before <= now()) then
      v_fan := public.fan_out_notifications(500);
    end if;
  exception when others then v_err := v_err || to_jsonb('fan-out: ' || left(sqlerrm, 200));
  end;
  begin
    v_log := public.complete_log_deliveries();
  exception when others then v_err := v_err || to_jsonb('log deliveries: ' || left(sqlerrm, 200));
  end;
  begin
    if exists (select 1 from core.link_event where status = 'pending' and next_try <= now()) then
      v_links := core.link_dispatch(200);
    end if;
  exception when others then v_err := v_err || to_jsonb('links: ' || left(sqlerrm, 200));
  end;
  return jsonb_build_object('fanout', v_fan, 'log', v_log, 'links', v_links, 'errors', v_err);
end $$;
revoke all on function public.relay_work() from public, anon, authenticated;
grant execute on function public.relay_work() to service_role;

-- The Worker silent for 3 minutes: the old dispatchers run (each on its own, one failing does not stop the rest). The Worker
-- ticking but relay_work not finishing for 3 minutes (cut short, or failing every time; its own update of last_work is undone
-- with it): the three jobs it does run from here instead, with no time limit.
create or replace function app.relay_watchdog() returns text
language plpgsql security definer set search_path = '' as $$
declare v_last timestamptz; v_work timestamptz; v_job text; v_err text := '';
begin
  select last_tick, last_work into v_last, v_work from app.relay_state where id = 1;
  if v_last > now() - interval '3 minutes' then
    if v_work > now() - interval '3 minutes' then return 'relay ticking'; end if;
    foreach v_job in array array['select public.fan_out_notifications(500)', 'select public.complete_log_deliveries()',
                                 'select core.link_dispatch(200)'] loop
      begin
        execute v_job;
      exception when others then v_err := v_err || ' | ' || v_job || ': ' || left(sqlerrm, 120);
      end;
    end loop;
    return 'relay ticking, its work not finished since ' || coalesce(v_work::text, 'never') || ': ran it here' || v_err;
  end if;
  foreach v_job in array array[
    'select public.ct_webhook_dispatch(null)', 'select hr.webhook_dispatch(null)', 'select fin.webhook_dispatch(null)',
    'select desk.webhook_dispatch(null)', 'select alum.webhook_dispatch()', 'select plc.webhook_dispatch()',
    'select core.link_dispatch(200)', 'select public.dispatch_notifications()', 'select public.fan_out_notifications(500)',
    'select public.complete_log_deliveries()', 'select public.drain_transport_alerts()'] loop
    begin
      execute v_job;
    exception when others then v_err := v_err || ' | ' || v_job || ': ' || left(sqlerrm, 120);
    end;
  end loop;
  return 'relay silent since ' || coalesce(v_last::text, 'never') || ': ran the dispatchers' || v_err;
end $$;
revoke all on function app.relay_watchdog() from public, anon, authenticated;

do $$
declare j text;
begin
  foreach j in array array['alum-webhook-dispatch', 'ct-webhook-dispatch', 'desk-webhook-dispatch', 'fin-webhook-dispatch',
                           'hr-webhook-dispatch', 'plc-webhook-dispatch', 'link-dispatch', 'notifications-dispatch',
                           'notifications-fanout', 'transport-alert-drain'] loop
    if exists (select 1 from cron.job where jobname = j) then perform cron.unschedule(j); end if;
  end loop;
end $$;
select cron.schedule('relay-watchdog', '* * * * *', 'select app.relay_watchdog()');
