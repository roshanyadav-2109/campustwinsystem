-- 0712 Eternity HR ease of use: "Latest payslip" on an employee's Home.
-- hr.my_latest_payslip(org): the id and month of the person's newest payslip in an approved or
-- paid run (the same rule as hr.my_payslips). No amounts, so Home shows no salary figures and
-- writes no view log; opening the payslip page logs the view as before. Returns no row for
-- someone without an employee record here.

begin;

create or replace function hr.my_latest_payslip(p_org uuid)
returns table (payslip_id bigint, month date)
language sql stable security definer set search_path = '' as $$
  select s.id, s.month
  from hr.payslip s
  join hr.payroll_run r on r.id = s.run_id
  where auth.uid() is not null
    and s.org_id = p_org
    and s.employee_id = hr.my_employee(p_org)
    and r.status in ('approved', 'paid')
  order by s.month desc, s.id desc
  limit 1
$$;
revoke all on function hr.my_latest_payslip(uuid) from public, anon;
grant execute on function hr.my_latest_payslip(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
