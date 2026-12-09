-- 0902: the campus-limit helpers of 0891/0892 locked down, and the foreign keys test-0826 found without an index (10 Dec 2026).
--
-- 1. hr._limit_emp_ids(org) was open to every signed-in person: for anyone without a campus limit in that organisation it
--    returned the id of every employee there (any organisation). Only SECURITY DEFINER functions call it (pay_people,
--    payroll_people, payroll_register, attendance_summary, team_leave, run_totals, run_campus_totals), so signed-in people
--    lose EXECUTE.
-- 2. hr._emp_campus_ok / hr._emp_id_campus_ok / fin._payer_campus_ok are called by the restrictive row rules (campus_limit on
--    hr.employee, hr.attendance, hr.leave_request, fin.fee_demand, fin.fee_receipt). Row rules run as the signed-in person,
--    so they keep EXECUTE; but they took the campus keys as an argument and read hr.location, core.link_staff and fin.payer
--    as the owner, so anyone could call them with made-up keys and learn which campus an employee or payer belongs to. A key
--    now only counts for a campus on the caller's own role grant in that organisation. That never changes what a row rule
--    lets through: the keys a rule passes (hr._campus_keys / fin._campus_keys) are only ever those campuses.
--    hr._campus_limited / hr._campus_keys (and the fin / desk ones) answer about the caller's own grants only; they stay.
-- 3. Indexes for the foreign keys test-0826 lists (all small tables; plain create index).
begin;

revoke all on function hr._limit_emp_ids(uuid) from public, anon, authenticated;
grant execute on function hr._limit_emp_ids(uuid) to service_role;

create or replace function hr._emp_campus_ok(p_org uuid, p_emp bigint, p_loc bigint, p_user uuid, p_mgr bigint, p_keys text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_user = auth.uid(), false)
      or (p_mgr is not null and p_mgr = hr.my_employee(p_org))
      or exists (select 1 from hr.location l where l.id = p_loc and l.org_id = p_org and l.campus_id is not null
                   and (p_org::text || ':' || l.campus_id) = any (p_keys)
                   and exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and l.campus_id = any (g.campuses)))
      or exists (select 1 from core.link_staff s where s.hr_org = p_org and s.employee_id = p_emp
                   and (p_org::text || ':' || s.school_id) = any (p_keys)
                   and exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and s.school_id = any (g.campuses)))
$$;

create or replace function fin._payer_campus_ok(p_org uuid, p_payer bigint, p_keys text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fin.payer p where p.id = p_payer and p.org_id = p_org and p.campus_school_id is not null
                   and (p_org::text || ':' || p.campus_school_id) = any (p_keys)
                   and exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and p.campus_school_id = any (g.campuses)))
$$;

revoke all on function hr._emp_campus_ok(uuid, bigint, bigint, uuid, bigint, text[]), hr._emp_id_campus_ok(uuid, bigint, text[]),
  fin._payer_campus_ok(uuid, bigint, text[]) from public, anon;
grant execute on function hr._emp_campus_ok(uuid, bigint, bigint, uuid, bigint, text[]), hr._emp_id_campus_ok(uuid, bigint, text[]),
  fin._payer_campus_ok(uuid, bigint, text[]) to authenticated, service_role;

create index if not exists link_event_source_product on core.link_event (source_product);
create index if not exists sweep_run_org on desk.sweep_run (org_id);
create index if not exists slippage_flag_academic_year on exam.slippage_flag (academic_year_id);
create index if not exists slippage_flag_section on exam.slippage_flag (section_id);
create index if not exists slippage_flag_subject on exam.slippage_flag (subject_id);

commit;
