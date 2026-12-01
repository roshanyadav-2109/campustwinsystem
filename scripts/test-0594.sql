-- Self-test for 0594 (Operations gate scans become HR attendance punches). Rolled-back dry run; raises on failure.
do $$
declare
  a_m uuid; a_l uuid; o_hr uuid; o_hr2 uuid; v_sa bigint; v_sb bigint; v_sl bigint; v_gate bigint; v_gate2 bigint; v_emp bigint; v_dev bigint;
  v_at timestamptz := date_trunc('second', now() - interval '2 hours'); n int; g1 bigint;
begin
  a_m := core.account_of_school(11); a_l := core.account_of_school(12);
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'qa-gate-a@example.com', 'authenticated', 'authenticated'), (gen_random_uuid(), 'qa-gate-b@example.com', 'authenticated', 'authenticated');
  o_hr := core.signup_organisation('QA Gate HR', 'college', null, 'qa-gate-a@example.com');
  perform core.account_move_org(o_hr, a_m, 'qa@example.com');
  o_hr2 := core.signup_organisation('QA Gate HR Other', 'college', null, 'qa-gate-b@example.com');
  perform core.account_move_org(o_hr2, a_l, 'qa@example.com');
  insert into public.staff (school_id, full_name, email, role, employee_code) values (11, 'QA Gate Known', 'qa-gate-k@example.com', 'subject_teacher', 'QG1') returning id into v_sa;
  insert into public.staff (school_id, full_name, email, role, employee_code) values (11, 'QA Gate Unknown', 'qa-gate-u@example.com', 'subject_teacher', 'QGX') returning id into v_sb;
  insert into public.staff (school_id, full_name, email, role, employee_code) values (12, 'QA Gate Lakeview', 'qa-gate-l@example.com', 'subject_teacher', 'QG1') returning id into v_sl;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o_hr, 'QG1', 'QA Gate Known', date '2026-01-01') returning id into v_emp;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o_hr2, 'QG1', 'QA Gate Lakeview', date '2026-01-01');
  insert into ops.ops_unit (school_id, kind, name) values (11, 'gate', 'QA Main gate') returning id into v_gate;
  insert into ops.ops_unit (school_id, kind, name) values (12, 'gate', 'QA Lakeview gate') returning id into v_gate2;

  -- off: a staff scan stays in Operations
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source) values (11, v_gate, v_at - interval '1 hour', 'in', 'staff', v_sa, 'QA Gate Known', 'scan');
  if exists (select 1 from core.link_event where account_id = a_m and kind = 'gate.staff_scan') then raise exception 'FAIL off: event stored'; end if;

  -- on
  insert into core.link_setting (account_id, link_key, enabled) values (a_m, 'ops_hr_gate_attendance', true), (a_l, 'ops_hr_gate_attendance', true);
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source) values (11, v_gate, v_at, 'in', 'staff', v_sa, 'QA Gate Known', 'scan') returning id into g1;
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source) values (11, v_gate, v_at, 'in', 'staff', v_sb, 'QA Gate Unknown', 'scan');
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, label, source) values (11, v_gate, v_at, 'in', 'visitor', 'QA Visitor', 'manual');
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source) values (12, v_gate2, v_at, 'in', 'staff', v_sl, 'QA Gate Lakeview', 'scan');
  if (select count(*) from core.link_event where account_id = a_m and kind = 'gate.staff_scan') <> 2 then raise exception 'FAIL: expected two staff events (visitors never go)'; end if;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  -- re-delivering the same event does nothing more
  perform hr.link_gate_scan(e) from core.link_event e where e.account_id = a_m and e.idempotency_key = 'gate.staff_scan:' || g1;

  select id into v_dev from hr.punch_device where org_id = o_hr and model = 'ops-gate:' || v_gate;
  if v_dev is null or (select count(*) from hr.punch_device where org_id = o_hr) <> 1 then raise exception 'FAIL: gate machine not made once'; end if;
  if (select count(*) from hr.punch where org_id = o_hr and employee_id = v_emp and punched_at = v_at and source = 'device') <> 1 then raise exception 'FAIL: punch not made once'; end if;
  if (select count(*) from hr.punch where org_id = o_hr and employee_id = v_emp) <> 1 then raise exception 'FAIL: the scan before the link was switched on went through'; end if;
  if not exists (select 1 from hr.punch_raw where org_id = o_hr and device_id = v_dev and user_code = 'QGX' and employee_id is null) then raise exception 'FAIL: unknown code not waiting in HR'; end if;
  -- isolation: Lakeview's scan reached only Lakeview's HR
  if exists (select 1 from hr.punch_raw r join hr.punch_device d on d.id = r.device_id where d.org_id = o_hr and d.model = 'ops-gate:' || v_gate2) then raise exception 'FAIL iso: other campus in this HR'; end if;
  if not exists (select 1 from hr.punch p join hr.employee e on e.id = p.employee_id where p.org_id = o_hr2 and e.code = 'QG1') then raise exception 'FAIL: Lakeview punch'; end if;
  -- a forged event naming a campus outside the account is refused
  if (hr.link_gate_scan(row(-1, a_m, null, 12, 'ops', 'gate.staff_scan', jsonb_build_object('at', v_at, 'unit_id', v_gate2, 'code', 'QG1', 'staff_id', v_sl),
        'qa-forge', 'pending', 0, now(), null, now(), null)::core.link_event) ->> 'skipped') is null then raise exception 'FAIL iso: forged campus accepted'; end if;
  -- roles: nobody signed in can run the handler or the trigger function
  if has_function_privilege('authenticated', 'hr.link_gate_scan(core.link_event)', 'execute') or has_function_privilege('service_role', 'hr.link_gate_scan(core.link_event)', 'execute') then
    raise exception 'FAIL grants';
  end if;
  -- off again
  update core.link_setting set enabled = false where account_id = a_m and link_key = 'ops_hr_gate_attendance';
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source) values (11, v_gate, v_at + interval '1 minute', 'out', 'staff', v_sa, 'QA Gate Known', 'scan');
  if (select count(*) from core.link_event where account_id = a_m and kind = 'gate.staff_scan') <> 2 then raise exception 'FAIL off again'; end if;
  raise notice 'test-0594 OK';
end $$;
