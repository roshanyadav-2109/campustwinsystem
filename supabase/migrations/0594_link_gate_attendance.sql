-- 0594 Product links (LINK-D, part 5): ops_hr_gate_attendance.
-- A staff member scanned in or out at an Operations gate (ops.gate_log, subject 'staff') becomes an Eternity HR attendance
-- punch. Each gate unit shows in HR as an attendance machine (hr.punch_device, vendor 'other', model 'ops-gate:<unit id>',
-- an unguessable token nobody holds), and the punch takes exactly the path a machine push takes (0308): hr.punch_raw
-- (deduped by machine + code + time), hr.punch with source 'device' when the person is known, the recompute queue.
-- Who the person is: the CampusTwin <-> HR staff link (core.link_staff, LINK-B 0570) when it exists, else the CampusTwin
-- employee code as the machine user code (HR's rule: employee_work.device_code, then the employee number). Codes HR does
-- not know wait in HR's "Unknown machine codes" list, exactly like a machine's.
--   Ops       trigger ops.link_gate_staff_emit on ops.gate_log   emits gate.staff_scan (once per gate row)
--   HR        hr.link_gate_scan(event)                            handler

begin;

select core.link_register('ops_hr_gate_attendance', 'ops', 'hr', 'Gate scans as HR attendance',
  'Staff scans at Operations gates become Eternity HR attendance punches. Each gate shows in HR as an attendance machine; staff are matched by the staff link or their employee code.',
  '{}'::jsonb, 70::smallint);

-- ------------------------------------------------------------ Ops: source
create or replace function ops.link_gate_staff_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.subject <> 'staff' or new.staff_id is null then return null; end if;
  if not core.link_on_school(new.school_id, 'ops_hr_gate_attendance') then return null; end if;
  perform core.emit_link_event_school(new.school_id, 'ops', 'gate.staff_scan', jsonb_build_object(
      'log_id', new.id, 'staff_id', new.staff_id, 'at', new.at, 'direction', new.direction, 'unit_id', new.ops_unit_id,
      'unit', (select u.name from ops.ops_unit u where u.id = new.ops_unit_id),
      'code', (select nullif(btrim(s.employee_code), '') from public.staff s where s.id = new.staff_id and s.school_id = new.school_id)),
    'gate.staff_scan:' || new.id);
  return null;
end $$;
drop trigger if exists zz_link_gate_staff on ops.gate_log;
create trigger zz_link_gate_staff after insert on ops.gate_log for each row execute function ops.link_gate_staff_emit();

-- ------------------------------------------------------------ HR: handler
create or replace function hr.link_gate_scan(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
end $$;

revoke all on function ops.link_gate_staff_emit(), hr.link_gate_scan(core.link_event) from public, anon, authenticated, service_role;
select core.link_register_handler('gate.staff_scan', 'ops_hr_gate_attendance', 'hr', 'hr.link_gate_scan');

commit;
notify pgrst, 'reload schema';
