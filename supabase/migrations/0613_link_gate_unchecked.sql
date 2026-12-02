-- 0613 Conditions check (links, 09-links.md §8): a gate entry typed in by the guard, or a flagged gate scan, is not taken as
-- attendance proof in HR.
-- Before: every ops.gate_log row for a staff member became an HR device punch, including rows the guard typed in by hand
-- (source 'manual') and scans the gate flagged (result 'flagged'), so a proxy entry could mark someone present.
-- Now: ops.link_gate_staff_emit also sends source and result. hr.link_gate_scan (rebased on LIVE) turns a manual or flagged
-- entry into a pending HR attendance correction (hr.regularisation, "Gate: entry typed in by the guard ... Approve only if the
-- person was really here."), one pending request per person and day whose in/out times widen with each entry; no punch.
-- Normal scans flow as before.

begin;

create or replace function ops.link_gate_staff_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.subject <> 'staff' or new.staff_id is null then return null; end if;
  if not core.link_on_school(new.school_id, 'ops_hr_gate_attendance') then return null; end if;
  perform core.emit_link_event_school(new.school_id, 'ops', 'gate.staff_scan', jsonb_build_object(
      'log_id', new.id, 'staff_id', new.staff_id, 'at', new.at, 'direction', new.direction, 'unit_id', new.ops_unit_id,
      'unit', (select u.name from ops.ops_unit u where u.id = new.ops_unit_id),
      'code', (select nullif(btrim(s.employee_code), '') from public.staff s where s.id = new.staff_id and s.school_id = new.school_id),
      'source', new.source, 'result', new.result),
    'gate.staff_scan:' || new.id);
  return null;
end $$;

CREATE OR REPLACE FUNCTION hr.link_gate_scan(p_event core.link_event)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p jsonb := p_event.payload; v_org uuid; v_emp bigint; v_code text; v_at timestamptz; v_unit bigint; d hr.punch_device; v_new int := 0; v_punch int := 0;
begin
  v_at := date_trunc('second', (p ->> 'at')::timestamptz);
  v_unit := nullif(p ->> 'unit_id', '')::bigint;
  if v_at is null or v_unit is null then return jsonb_build_object('skipped', 'no time or gate'); end if;
  if p_event.school_id is null or p_event.school_id not in (select x from core.account_schools(p_event.account_id) x) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  -- 1. the staff link (LINK-B), when it is there
  if to_regclass('core.link_staff') is not null then
    execute 'select l.hr_org, l.employee_id from core.link_staff l where l.account_id = $1 and l.staff_id = $2'
      into v_org, v_emp using p_event.account_id, nullif(p ->> 'staff_id', '')::bigint;
    if v_org is not null and v_org not in (select x from core.account_orgs(p_event.account_id, 'hr') x) then v_org := null; v_emp := null; end if;
  end if;
  -- 2. else the first HR organisation of the account, matched by employee code (HR's machine rule)
  if v_org is null then
    select o.id into v_org from core.organisation o
     where o.id in (select x from core.account_orgs(p_event.account_id, 'hr') x) order by o.created_at, o.id limit 1;
    if v_org is null then return jsonb_build_object('skipped', 'no HR organisation'); end if;
  end if;
  if v_emp is not null then
    select e.code into v_code from hr.employee e where e.org_id = v_org and e.id = v_emp;
    if v_code is null then v_emp := null; end if;
  end if;
  if v_emp is null then
    v_code := left(btrim(p ->> 'code'), 40);
    if v_code is null or v_code = '' then return jsonb_build_object('skipped', 'staff member has no employee code'); end if;
    select coalesce(w.employee_id, e.id) into v_emp
      from (select 1) one
      left join hr.employee_work w on w.org_id = v_org and lower(w.device_code) = lower(v_code)
      left join hr.employee e on e.org_id = v_org and lower(e.code) = lower(v_code);
  end if;
  -- 0613: an entry typed in by the guard, or a scan the gate flagged, is not proof of presence: it becomes a pending
  -- attendance correction for HR to approve (one pending request per person and day; the times widen to cover every entry)
  if coalesce(p ->> 'source', 'scan') = 'manual' or coalesce(p ->> 'result', 'ok') = 'flagged' then
    if v_emp is null then return jsonb_build_object('skipped', 'unchecked gate entry for an unknown employee code'); end if;
    begin
    insert into hr.regularisation (org_id, employee_id, day, in_time, out_time, new_status, reason)
    values (v_org, v_emp, (v_at at time zone 'Asia/Kolkata')::date,
            case when p ->> 'direction' = 'in' then (v_at at time zone 'Asia/Kolkata')::time(0) end,
            case when p ->> 'direction' = 'out' then (v_at at time zone 'Asia/Kolkata')::time(0) end, 'present',
            left('Gate: ' || case when coalesce(p ->> 'source', 'scan') = 'manual' then 'entry typed in by the guard' else 'scan flagged' end
                 || ' at ' || coalesce(nullif(btrim(p ->> 'unit'), ''), 'the gate') || ' (' || coalesce(p ->> 'direction', '?') || ' '
                 || to_char(v_at at time zone 'Asia/Kolkata', 'HH24:MI') || '). Approve only if the person was really here.', 300))
    on conflict (employee_id, day) where status = 'pending' do update
      set in_time = case when excluded.in_time is null then hr.regularisation.in_time else least(coalesce(hr.regularisation.in_time, excluded.in_time), excluded.in_time) end,
          out_time = case when excluded.out_time is null then hr.regularisation.out_time else greatest(coalesce(hr.regularisation.out_time, excluded.out_time), excluded.out_time) end
;
    exception when check_violation then
      return jsonb_build_object('skipped', 'gate times do not fit the pending correction for that day');
    end;
    return jsonb_build_object('needs_approval', true, 'employee', v_emp);
  end if;
  -- the gate's attendance machine in HR (one per gate unit)
  perform pg_advisory_xact_lock(hashtext('ops-gate:' || v_org || ':' || v_unit));
  select * into d from hr.punch_device where org_id = v_org and model = 'ops-gate:' || v_unit;
  if d.id is null then
    insert into hr.punch_device (org_id, name, vendor, model, location, token_hash, token_hint, created_by)
    values (v_org, left('Gate: ' || coalesce(nullif(btrim(p ->> 'unit'), ''), 'Operations gate'), 80), 'other', 'ops-gate:' || v_unit,
            'Eternity Operations gate scan', encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text || random()::text, 'utf8')), 'hex'), 'gate', null)
    returning * into d;
  end if;
  insert into hr.punch_raw (org_id, device_id, user_code, punched_at, employee_id)
  values (v_org, d.id, v_code, v_at, v_emp) on conflict (device_id, user_code, punched_at) do nothing;
  get diagnostics v_new = row_count;
  if v_emp is not null then
    insert into hr.punch (org_id, employee_id, punched_at, source) values (v_org, v_emp, v_at, 'device') on conflict do nothing;
    get diagnostics v_punch = row_count;
    if v_punch > 0 then
      insert into hr.punch_recompute_queue (org_id, employee_id, from_day, to_day)
      values (v_org, v_emp, (v_at at time zone 'Asia/Kolkata')::date, (v_at at time zone 'Asia/Kolkata')::date)
      on conflict (org_id, employee_id) do update set from_day = least(hr.punch_recompute_queue.from_day, excluded.from_day),
                                                      to_day = greatest(hr.punch_recompute_queue.to_day, excluded.to_day);
      perform hr.punch_queue_run(v_org, 3);
    end if;
  end if;
  update hr.punch_device set last_seen_at = now(), last_push_at = now(), last_rows = v_new, total_rows = total_rows + v_new where id = d.id;
  return jsonb_build_object('device', d.id, 'raw', v_new, 'punch', v_punch, 'known', v_emp is not null);
end $function$;

revoke all on function ops.link_gate_staff_emit(), hr.link_gate_scan(core.link_event) from public, anon, authenticated, service_role;

commit;
