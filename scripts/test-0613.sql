-- Self-test for 0613 (manual or flagged gate entries become pending HR attendance corrections, not punches). Rolled back; raises on failure.
-- the product's days are India days (Asia/Kolkata); between 18:30 and 24:00 UTC current_date would be the day before
set local timezone = 'Asia/Kolkata';
do $$
declare
  a_m uuid; o_hr uuid; v_sa bigint; v_gate bigint; v_emp bigint; v_at timestamptz := ((now() at time zone 'Asia/Kolkata')::date - 1 + time '09:00') at time zone 'Asia/Kolkata'; r hr.regularisation;  -- v_at: yesterday 09:00 IST, so in and out fall on one India day whatever the hour
begin
  a_m := core.account_of_school(11);
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'qa-613-a@example.com', 'authenticated', 'authenticated');
  o_hr := core.signup_organisation('QA 613 HR', 'college', null, 'qa-613-a@example.com');
  perform core.account_move_org(o_hr, a_m, 'qa@example.com');
  insert into public.staff (school_id, full_name, email, role, employee_code) values (11, 'QA 613 Staff', 'qa-613-k@example.com', 'subject_teacher', 'Q613') returning id into v_sa;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o_hr, 'Q613', 'QA 613 Staff', date '2026-01-01') returning id into v_emp;
  insert into ops.ops_unit (school_id, kind, name) values (11, 'gate', 'QA 613 gate') returning id into v_gate;
  insert into core.link_setting (account_id, link_key, enabled) values (a_m, 'ops_hr_gate_attendance', true)
    on conflict (account_id, link_key) do update set enabled = true;
  -- typed in by the guard (in), a flagged scan (out), and a normal scan the next minute
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source) values (11, v_gate, v_at, 'in', 'staff', v_sa, 'QA 613', 'manual');
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source, result) values (11, v_gate, v_at + interval '2 hours', 'out', 'staff', v_sa, 'QA 613', 'scan', 'flagged');
  perform core.link_dispatch(200);
  if exists (select 1 from hr.punch where org_id = o_hr and employee_id = v_emp) then raise exception 'FAIL: unchecked entry became a punch'; end if;
  if exists (select 1 from hr.punch_raw where org_id = o_hr and employee_id = v_emp) then raise exception 'FAIL: unchecked entry in machine log'; end if;
  select * into r from hr.regularisation where org_id = o_hr and employee_id = v_emp and status = 'pending';
  if r.id is null then raise exception 'FAIL: no pending correction'; end if;
  if (select count(*) from hr.regularisation where org_id = o_hr and employee_id = v_emp) <> 1 then raise exception 'FAIL: not one request per day'; end if;
  if r.in_time is distinct from (v_at at time zone 'Asia/Kolkata')::time(0) or r.out_time is distinct from ((v_at + interval '2 hours') at time zone 'Asia/Kolkata')::time(0) then
    raise exception 'FAIL: times % %', r.in_time, r.out_time;
  end if;
  if r.reason not like 'Gate: entry typed in by the guard%' then raise exception 'FAIL: reason %', r.reason; end if;
  -- a normal scan still punches
  insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source) values (11, v_gate, v_at + interval '3 hours', 'out', 'staff', v_sa, 'QA 613', 'scan');
  perform core.link_dispatch(200);
  if (select count(*) from hr.punch where org_id = o_hr and employee_id = v_emp) <> 1 then raise exception 'FAIL: normal scan did not punch'; end if;
  raise notice 'test-0613 OK';
end $$;
