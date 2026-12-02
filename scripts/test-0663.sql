-- Self-test for 0663 (suspension pay, leave across years, shortening leave, approvers who left, nightly accrual,
-- future-dated transfers). Rolled-back dry run on the HR demo organisation as its HR Head; raises on failure.
do $$
declare v_org uuid := '4cb5b2e4-deea-4063-80a2-fc9fe8baa6d6'; v_head uuid; v_head_emp bigint; v_nov bigint; e hr.employee; e2 hr.employee;
        v_t date := hr.today(); a1 numeric; a2 numeric; v_sp bigint; v_lt hr.leave_type; v_lr bigint; n int; v_loc bigint; ok boolean;
begin
  select g.user_id into v_head from hr.role_grant g where g.org_id = v_org and g.role = 'hr_head' limit 1;
  select id into v_head_emp from hr.employee where org_id = v_org and user_id = v_head;
  select id into v_nov from hr.payroll_run where org_id = v_org and month = date '2026-11-01' and status in ('draft', 'calculated') and frequency = 'monthly';
  select ee.* into e from hr.employee ee join hr.payslip ps on ps.employee_id = ee.id and ps.run_id = v_nov
   where ee.status = 'active' and ee.id is distinct from v_head_emp order by ee.id limit 1;
  if v_nov is null or e.id is null then raise exception 'FAIL setup'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);

  -- 1. suspension from 1 Nov: a deduction in the November run; reinstated on 16 Nov: smaller; full back pay: none
  perform hr.add_service_event(e.id, 'suspended', date '2026-11-01', 'QA suspension', null, null, null, null, 'QA/S/1');
  begin perform hr.add_service_event(e.id, 'suspended', date '2026-11-05'); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL second open suspension'; end if;
  perform hr.calculate_run(v_nov, null, null);
  select coalesce(sum(l.amount), 0) into a1 from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = v_nov and s.employee_id = e.id and l.code = 'SUSP_ADJ';
  if a1 <= 0 then raise exception 'FAIL no suspension deduction'; end if;
  perform hr.add_service_event(e.id, 'reinstated', date '2026-11-16', 'QA back');
  perform hr.calculate_run(v_nov, null, null);
  select coalesce(sum(l.amount), 0) into a2 from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = v_nov and s.employee_id = e.id and l.code = 'SUSP_ADJ';
  if not (a2 > 0 and a2 < a1) then raise exception 'FAIL reinstatement did not reduce the deduction (% -> %)', a1, a2; end if;
  select id into v_sp from hr.suspension where employee_id = e.id;
  perform hr.set_suspension_back_pay(v_sp, true, 'QA/R/1');
  perform hr.calculate_run(v_nov, null, null);
  if exists (select 1 from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = v_nov and s.employee_id = e.id and l.code = 'SUSP_ADJ') then
    raise exception 'FAIL deduction kept with full back pay'; end if;
  select count(*) into n from hr.suspension_line where suspension_id = v_sp;
  if n <> 0 then raise exception 'FAIL suspension lines not rebuilt (%)', n; end if;

  -- 2. leave across two leave years: each year charged its own days; shortening gives days back
  select * into v_lt from hr.leave_type where org_id = v_org and active and is_paid and cycle_start_month = 1 and hr.leave_eligible(id, e.id) order by code limit 1;
  if v_lt.id is null then raise exception 'FAIL setup: no calendar-year leave type'; end if;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, created_by, note)
  values (v_org, e.id, v_lt.id, 2026, 10, 'adjustment', v_head, 'QA'), (v_org, e.id, v_lt.id, 2027, 10, 'adjustment', v_head, 'QA');
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
  values (v_org, e.id, v_lt.id, date '2026-12-28', date '2027-01-05', 'QA year end') returning id into v_lr;
  perform hr.decide_leave(v_lr, true, 'QA');
  if (select count(distinct year) from hr.leave_ledger where request_id = v_lr and kind = 'leave') <> 2 then raise exception 'FAIL leave not split by year'; end if;
  if (select -sum(days) from hr.leave_ledger where request_id = v_lr) <> (select days from hr.leave_request where id = v_lr) then raise exception 'FAIL split total wrong'; end if;
  perform hr.shorten_leave(v_lr, date '2026-12-31', 'QA came back early');
  if exists (select 1 from hr.leave_ledger where request_id = v_lr and year = 2027 group by year having sum(days) <> 0) then raise exception 'FAIL 2027 days not given back'; end if;
  if (select -sum(days) from hr.leave_ledger where request_id = v_lr) <> (select days from hr.leave_request where id = v_lr) then raise exception 'FAIL ledger does not match the shortened leave'; end if;
  perform hr.shorten_leave(v_lr, date '2026-12-01', 'QA cancel all');
  if (select status from hr.leave_request where id = v_lr) <> 'cancelled' or (select sum(days) from hr.leave_ledger where request_id = v_lr) <> 0 then
    raise exception 'FAIL shortening before the start did not cancel'; end if;

  -- 3. an approver who has left is skipped
  select * into e2 from hr.employee where org_id = v_org and status = 'active' and manager_id is not null and id <> e.id
     and manager_id is distinct from v_head_emp and manager_id <> e.id order by id limit 1;
  if e2.id is not null then
    perform set_config('request.jwt.claims', '', true);
    update hr.employee_work set leave_approver_id = null where employee_id = e2.id;
    update hr.employee set status = 'left', date_of_leaving = v_t - 1 where id = e2.manager_id;
    if hr.approver_of(e2.id) = e2.manager_id then raise exception 'FAIL left manager still approves'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  end if;

  -- 4. future transfer waits for its day; then moves place
  select l.id into v_loc from hr.location l where l.org_id = v_org and l.id is distinct from e.location_id order by l.id limit 1;
  if v_loc is not null then
    perform hr.add_service_event(e.id, 'transferred', v_t + 10, 'QA move', null, null, null, null, null, null, null, v_loc);
    if (select location_id from hr.employee where id = e.id) = v_loc then raise exception 'FAIL future transfer applied at once'; end if;
    perform set_config('request.jwt.claims', '', true);
    update hr.scheduled_change set effective_on = v_t where employee_id = e.id and applied_at is null;
    perform hr.apply_scheduled_changes();
    if (select location_id from hr.employee where id = e.id) is distinct from v_loc then raise exception 'FAIL scheduled transfer not applied'; end if;
  end if;

  -- 5. nightly accrual runs without a signed-in person
  perform set_config('request.jwt.claims', '', true);
  perform hr.accrual_nightly();
  if (select count(*) from cron.job where jobname in ('hr-accrual-nightly', 'hr-scheduled-changes')) <> 2 then raise exception 'FAIL cron jobs'; end if;
  if has_function_privilege('authenticated', 'hr._suspension_pay(bigint)', 'execute') or has_function_privilege('authenticated', 'hr.accrual_nightly()', 'execute') then
    raise exception 'FAIL internal helper callable'; end if;
  raise notice 'test-0663 OK';
end $$;
