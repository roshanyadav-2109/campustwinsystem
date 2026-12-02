-- Self-test for 0712 (latest payslip on Home). Rolled back; HR demo organisation only.
do $$
declare v_org uuid := '4cb5b2e4-deea-4063-80a2-fc9fe8baa6d6'; v_teacher uuid; v_emp bigint; v_id bigint; v_month date; v_expect date;
begin
  select user_id, id into v_teacher, v_emp from hr.employee where org_id = v_org and code = 'E010';
  select max(s.month) into v_expect from hr.payslip s join hr.payroll_run r on r.id = s.run_id where s.employee_id = v_emp and r.status in ('approved', 'paid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  select payslip_id, month into v_id, v_month from hr.my_latest_payslip(v_org);
  if v_month is distinct from v_expect then raise exception 'FAIL latest month % expected %', v_month, v_expect; end if;
  if v_id is not null and not exists (select 1 from hr.payslip where id = v_id and employee_id = v_emp) then raise exception 'FAIL someone else''s payslip'; end if;
  if exists (select 1 from hr.my_latest_payslip(gen_random_uuid())) then raise exception 'FAIL another organisation returned a row'; end if;
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from hr.my_latest_payslip(v_org)) then raise exception 'FAIL signed-out call returned a row'; end if;
  if has_function_privilege('anon', 'hr.my_latest_payslip(uuid)', 'execute') then raise exception 'FAIL anon can run it'; end if;
end $$;
