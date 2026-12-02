-- Self-test for 0661 (loss of pay corrected after payroll). Rolled-back dry run on the HR demo organisation; raises on failure.
-- October is paid. A later loss-of-pay change for October (override 2 days more) becomes a "Loss of pay recovery" line
-- in the November run when it is calculated again; calculating again does not double it; a refund works the other way;
-- setting 0 months switches it off; the helper is not callable from the API.
do $$
declare v_org uuid := '4cb5b2e4-deea-4063-80a2-fc9fe8baa6d6'; v_oct bigint; v_nov bigint; v_emp bigint; v_slip hr.payslip; v_user uuid;
        n int; v_amt numeric; v_line numeric;
begin
  select id into v_oct from hr.payroll_run where org_id = v_org and month = date '2026-10-01' and status in ('approved', 'paid') and frequency = 'monthly';
  select id into v_nov from hr.payroll_run where org_id = v_org and month = date '2026-11-01' and status in ('draft', 'calculated') and frequency = 'monthly';
  if v_oct is null or v_nov is null then raise exception 'FAIL setup: demo runs missing'; end if;
  select ps.* into v_slip from hr.payslip ps where ps.run_id = v_oct and ps.paid_days >= 10 and ps.currency = 'INR'
     and exists (select 1 from hr.payslip x where x.run_id = v_nov and x.employee_id = ps.employee_id) order by ps.employee_id limit 1;
  if v_slip.id is null then raise exception 'FAIL setup: no October slip'; end if;
  v_emp := v_slip.employee_id;
  select g.user_id into v_user from hr.role_grant g where g.org_id = v_org and g.role = 'hr_head'
     and not exists (select 1 from hr.employee e where e.user_id = g.user_id and e.id = v_emp) limit 1;
  if v_user is null then select m.user_id into v_user from core.membership m where m.org_id = v_org and m.role = 'owner' limit 1; end if;

  -- 1. October LOP becomes 2 days more than paid
  delete from hr.lop_override where employee_id = v_emp and month = date '2026-10-01';
  insert into hr.lop_override (org_id, employee_id, month, lop_days, reason)
  values (v_org, v_emp, date '2026-10-01', v_slip.lop_days + 2, 'QA: two more absent days found after payroll');
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform hr.calculate_run(v_nov, null, null);
  select count(*), sum(c.amount) into n, v_amt from hr.lop_correction c where c.employee_id = v_emp and c.for_month = date '2026-10-01';
  if n <> 1 or v_amt >= 0 then raise exception 'FAIL recovery not made (% rows, %)', n, v_amt; end if;
  select l.amount into v_line from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id
   where s.run_id = v_nov and s.employee_id = v_emp and l.code = 'LOP_RECOVERY' and l.kind = 'deduction';
  if v_line is null or v_line <> abs(v_amt) then raise exception 'FAIL recovery line missing on the November payslip (%, %)', v_line, v_amt; end if;

  -- 2. calculate again: still one correction
  perform hr.calculate_run(v_nov, null, null);
  select count(*) into n from hr.lop_correction c where c.employee_id = v_emp and c.for_month = date '2026-10-01';
  if n <> 1 then raise exception 'FAIL correction doubled (%)', n; end if;

  -- 3. other way: October LOP 1 day less than paid gives a refund (when there was LOP), or nothing
  update hr.lop_override set lop_days = greatest(v_slip.lop_days - 1, 0) where employee_id = v_emp and month = date '2026-10-01';
  perform hr.calculate_run(v_nov, null, null);
  select coalesce(sum(c.amount), 0) into v_amt from hr.lop_correction c where c.employee_id = v_emp and c.for_month = date '2026-10-01';
  if v_slip.lop_days >= 1 and v_slip.paid_days < v_slip.basis_days and v_amt <= 0 then raise exception 'FAIL refund not made (%)', v_amt; end if;
  if v_slip.lop_days = 0 and v_amt <> 0 then raise exception 'FAIL correction without a change (%)', v_amt; end if;

  -- 4. switched off: none
  perform set_config('request.jwt.claims', '', true);
  update hr.payroll_setting set lop_correction_months = 0 where org_id = v_org;
  update hr.lop_override set lop_days = v_slip.lop_days + 3 where employee_id = v_emp and month = date '2026-10-01';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform hr.calculate_run(v_nov, null, null);
  select count(*) into n from hr.lop_correction c where c.employee_id = v_emp;
  if n <> 0 then raise exception 'FAIL corrections made while switched off'; end if;
  perform set_config('request.jwt.claims', '', true);

  if has_function_privilege('authenticated', 'hr._lop_corrections(bigint)', 'execute') then raise exception 'FAIL helper callable'; end if;
  raise notice 'test-0661 OK';
end $$;
