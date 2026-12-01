-- 0586 Money links into Finance, part 7 (LINK-C): the payroll posting map also lists the statutory lines HR works out itself
-- (PF, ESI, PT, LWF, TDS and the employer's PF and ESI), taken from recent payslips: they are not pay components, so the
-- map screen did not offer them. Only hr.link_map_keys changes (same signature).
-- Idempotent. Needs 0582.
begin;

-- What can be mapped for these HR organisations: their pay components and departments, plus the fixed keys.
create or replace function hr.link_map_keys(p_orgs uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(k order by k ->> 'group', k ->> 'label'), '[]'::jsonb) from (
    select distinct on (c.kind, c.code) jsonb_build_object(
             'key', case c.kind when 'earning' then 'expense:comp:' when 'employer' then 'employer_expense:' else 'payable:' end || c.code,
             'label', c.name || ' (' || c.code || ')',
             'group', case c.kind when 'earning' then 'Salary expense' when 'employer' then 'Employer contribution expense' else 'Deductions payable' end,
             'default', case when c.kind = 'earning' then '5100' when c.kind = 'employer' then '5110'
                             when c.code in ('PF_EE', 'ESI_EE', 'PT', 'LWF_EE', 'PF_ER', 'EPS_ER', 'EDLI_ER', 'PF_ADMIN', 'ESI_ER', 'LWF_ER') then '2140' when c.code = 'TDS' then '2120'
                             when c.code in ('LOAN_EMI', 'ADVANCE') then '1150' end) k
      from (select pc.kind, pc.code, pc.name from hr.pay_component pc where pc.org_id = any(p_orgs) and pc.kind in ('earning', 'deduction', 'employer')
            union all
            -- statutory and other lines HR works out itself (PF, ESI, PT, LWF, TDS ...) are not pay components: take them from recent payslips
            select distinct l.kind, l.code, coalesce(nullif(btrim(l.label), ''), l.code) from hr.payslip_line l join hr.payslip sl on sl.id = l.payslip_id
             where sl.org_id = any(p_orgs) and sl.month >= (current_date - 400) and l.kind in ('earning', 'deduction', 'employer')) c
    union all
    select distinct on (c.code) jsonb_build_object('key', 'payable:' || c.code, 'label', c.name || ' (' || c.code || ') payable',
             'group', 'Employer contributions payable', 'default', '2140')
      from (select pc.code, pc.name from hr.pay_component pc where pc.org_id = any(p_orgs) and pc.kind = 'employer'
            union all
            select distinct l.code, coalesce(nullif(btrim(l.label), ''), l.code) from hr.payslip_line l join hr.payslip sl on sl.id = l.payslip_id
             where sl.org_id = any(p_orgs) and sl.month >= (current_date - 400) and l.kind = 'employer') c
    union all
    select distinct jsonb_build_object('key', 'cc:' || d.dept, 'label', d.dept, 'group', 'Departments (cost centre only)', 'default', null, 'cc_only', true)
      from (select coalesce(nullif(btrim(sl.snapshot ->> 'department'), ''), 'No department') dept
              from hr.payslip sl where sl.org_id = any(p_orgs) and sl.month >= (current_date - 400)) d
    union all
    select jsonb_build_object('key', x.key, 'label', x.label, 'group', x.grp, 'default', x.code)
      from (values ('net_payable', 'Net salary payable', 'Payable and bank', '2130'),
                   ('bank', 'Salary paid from (bank)', 'Payable and bank', '1121'),
                   ('expense:default', 'Any other earning', 'Salary expense', '5100'),
                   ('employer_expense:default', 'Any other employer contribution', 'Employer contribution expense', '5110'),
                   ('payable:default', 'Any other deduction (no default)', 'Deductions payable', null),
                   ('challan:pf', 'PF challan settles', 'Statutory challans', '2140'),
                   ('challan:esi', 'ESI challan settles', 'Statutory challans', '2140'),
                   ('challan:pt', 'Professional tax challan settles', 'Statutory challans', '2140'),
                   ('challan:lwf', 'LWF challan settles', 'Statutory challans', '2140'),
                   ('challan:tds', 'Salary TDS challan settles', 'Statutory challans', '2120'),
                   ('challan:interest', 'Interest, late fee and penalty on challans', 'Statutory challans', '5920'),
                   ('challan:bank', 'Challans paid from (bank)', 'Statutory challans', '1121')) x(key, label, grp, code)) z
$$;

revoke all on function hr.link_map_keys(uuid[]) from public, anon, authenticated, service_role;

commit;
notify pgrst, 'reload schema';
