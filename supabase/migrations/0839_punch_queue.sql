-- 0839: attendance machine punches through a queue, and the attendance recompute off the machines' heartbeats.
-- docs/strategy/system-design-for-scale.md §4.6 (punches) and §5 (HRMS at 9 am).
--
-- Before: every machine poll (ZKTeco machines ask every few seconds) and every punch upload was one call to hr.device_ingest,
-- and each call also ran up to 10 attendance recomputes of its organisation. At 9 am with many machines that is a database
-- call per poll and per upload.
-- Now (HRMS Worker, apps/hr/src/lib/punch-ingest.ts):
--   - a poll from a machine seen in the last 5 minutes from the same address is answered by the Worker without the database
--     ("seen" is then written at most every 5 minutes; the machines page counts a machine online for 15);
--   - an upload from such a machine goes onto the queue eternity-punches and the machine gets its "OK" once the queue has it;
--     the jobs Worker hands up to 50 uploads at a time to punch_ingest_many below (each upload through hr.device_ingest as
--     before: same machine, address and rate checks, same duplicate rule on (machine, user, time), so a retried message adds
--     nothing). An unknown or first-seen machine still goes straight to the database, as before.
--   - the attendance recompute queue is drained by the relay's work step (punch_queue_drain), every few seconds, for every
--     organisation, whatever sends or does not send heartbeats; device_ingest keeps its own small run as well.
-- Undo: data/migrations/revert/0839_revert.sql on the server (relay_work as 0834 had it; the two functions dropped). Roll the
-- HRMS Worker back first, so uploads go straight to the database again.

-- Uploads from the queue: [{sn, tok, rows, ip}] (at most 100), each as hr.device_ingest takes them; one answer per upload.
create or replace function public.punch_ingest_many(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '25s' as $$
declare it jsonb; v jsonb; out jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 100 then
    raise exception 'punch_ingest_many: an array of at most 100 uploads';
  end if;
  for it in select x from jsonb_array_elements(p_items) x loop
    begin
      v := hr.device_ingest(nullif(it ->> 'sn', ''), nullif(it ->> 'tok', ''), coalesce(it -> 'rows', '[]'::jsonb), nullif(it ->> 'ip', ''));
    exception when others then
      v := jsonb_build_object('status', 'error', 'error', left(sqlerrm, 200));
    end;
    out := out || jsonb_build_array(v);
  end loop;
  return out;
end $$;
revoke all on function public.punch_ingest_many(jsonb) from public, anon, authenticated;
grant execute on function public.punch_ingest_many(jsonb) to service_role;

-- The attendance recompute queue, every organisation: up to p_limit employees, oldest days first, about 10 seconds at most.
create or replace function hr.punch_queue_drain(p_limit int default 200) returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; n int := 0; t0 timestamptz := clock_timestamp();
begin
  for v_org in select q.org_id from hr.punch_recompute_queue q group by q.org_id order by min(q.from_day) loop
    exit when n >= p_limit or clock_timestamp() - t0 > interval '10 seconds';
    n := n + hr.punch_queue_run(v_org, least(50, p_limit - n));
  end loop;
  return n;
end $$;
revoke all on function hr.punch_queue_drain(int) from public, anon, authenticated;

-- relay_work (0834) with the recompute queue as a fourth step.
create or replace function public.relay_work() returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '40s' as $$
declare v_fan int := 0; v_log int := 0; v_links jsonb; v_punch int := 0; v_err jsonb := '[]';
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
  begin
    if exists (select 1 from hr.punch_recompute_queue) then
      v_punch := hr.punch_queue_drain(200);
    end if;
  exception when others then v_err := v_err || to_jsonb('attendance recompute: ' || left(sqlerrm, 200));
  end;
  return jsonb_build_object('fanout', v_fan, 'log', v_log, 'links', v_links, 'punch', v_punch, 'errors', v_err);
end $$;
revoke all on function public.relay_work() from public, anon, authenticated;
grant execute on function public.relay_work() to service_role;
