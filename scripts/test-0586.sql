-- Self-test for 0586 (payroll map keys include the statutory lines from payslips). Rolled-back dry run; raises on failure.
do $$
declare h uuid := gen_random_uuid(); e bigint; r bigint; s bigint; m date := (date_trunc('month', current_date) - interval '1 month')::date; j jsonb;
begin
  insert into core.organisation (id, name) values (h, 'QA 0586 HR');
  insert into core.subscription (org_id, product_code, status) values (h, 'hr', 'active');
  insert into hr.employee (org_id, code, full_name) values (h, 'Q1', 'QA One') returning id into e;
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, m, m, (m + interval '1 month - 1 day')::date, 'calculated') returning id into r;
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, period_start, period_end, snapshot)
  values (h, r, e, m, 30, 30, 30, 30, m, (m + interval '1 month - 1 day')::date, '{"department": "QA Dept"}') returning id into s;
  insert into hr.payslip_line (org_id, payslip_id, code, label, kind, amount) values
    (h, s, 'BASIC', 'Basic', 'earning', 100), (h, s, 'PF_EE', 'PF', 'deduction', 12), (h, s, 'ESI_ER', 'Employer ESI', 'employer', 3);
  perform set_config('hr.payroll_calc', '', true);
  j := hr.link_map_keys(array[h]);
  if not exists (select 1 from jsonb_array_elements(j) k where k ->> 'key' = 'payable:PF_EE' and k ->> 'default' = '2140') then raise exception 'FAIL: PF_EE missing %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j) k where k ->> 'key' = 'employer_expense:ESI_ER' and k ->> 'default' = '5110') then raise exception 'FAIL: ESI_ER expense missing'; end if;
  if not exists (select 1 from jsonb_array_elements(j) k where k ->> 'key' = 'payable:ESI_ER' and k ->> 'default' = '2140') then raise exception 'FAIL: ESI_ER payable missing'; end if;
  if not exists (select 1 from jsonb_array_elements(j) k where k ->> 'key' = 'cc:QA Dept') then raise exception 'FAIL: department missing'; end if;
  if (select count(*) from jsonb_array_elements(j) k where k ->> 'key' = 'payable:PF_EE') <> 1 then raise exception 'FAIL: duplicate key'; end if;
  raise notice 'test-0586 OK';
end $$;
