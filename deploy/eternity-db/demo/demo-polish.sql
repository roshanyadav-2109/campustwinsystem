-- Investor polish (eternity-plans/investor-demo.md), DEMO DATABASE ONLY: run by demo.sh last (seed, or `demo.sh logins`).
-- Idempotent. Never a migration, never on live.
--   1. the QA group reads like a real customer: " (QA)" comes off institution, campus, organisation and product names;
--   2. every HR organisation of the QA group has its salary set-up (components and structures, hr.seed_pay_defaults), every
--      active employee a salary, and last month's payroll calculated, approved and marked paid, so HRMS shows payslips.
\set ON_ERROR_STOP on
begin;

-- 1. Names (audit and access logs keep what they said at the time)
update public.school set name = replace(name, ' (QA)', '') where name like '% (QA)%';
update public.university set name = replace(name, ' (QA)', '') where name like '% (QA)%';
update core.organisation set name = replace(name, ' (QA)', '') where name like '% (QA)%';
update core.institution_account set name = replace(name, ' (QA)', '') where name like '% (QA)%';
update fin.settings set legal_name = replace(legal_name, ' (QA)', '') where legal_name like '% (QA)%';
update fin.settings set brand_name = replace(brand_name, ' (QA)', '') where brand_name like '% (QA)%';
update hr.settings set brand_name = replace(brand_name, ' (QA)', '') where brand_name like '% (QA)%';
update alum.settings set display_name = replace(display_name, ' (QA)', '') where display_name like '% (QA)%';
update plc.settings set display_name = replace(display_name, ' (QA)', '') where display_name like '% (QA)%';
update desk.settings set display_name = replace(display_name, ' (QA)', '') where display_name like '% (QA)%';
update sandbox.demo_login set label = replace(label, ' (QA)', '') where label like '% (QA)%';
-- HRMS opens on its first-run set-up for an HR head until it is marked done: the QA group's organisations are set up
update hr.settings st set onboarding_done = true from core.organisation o join core.institution_account a on a.id = o.account_id
where st.org_id = o.id and a.name like 'Vidyanidhi Education Group%' and st.onboarding_done is distinct from true;
-- demo-logins.sql finds the account's main admin by the account's old name: keep that button when it is run again
insert into sandbox.demo_login (sort, role, label, email, host, path)
select 20, 'Institution main admin', 'Vidyanidhi Education Group: the account''s main admin', u.email, 'finance', '/'
from core.institution_account a join auth.users u on u.id = a.main_admin_user_id
where a.name = 'Vidyanidhi Education Group' and not exists (select 1 from sandbox.demo_login where sort = 20)
on conflict (sort) do nothing;

-- 2. Payroll. Done as the organisation's HR head (prepares, calculates, submits) and the group's HR head (approves: a
--    different person must), through HRMS's own functions, so the payslips are exactly what the product makes.
do $pay$
declare
  r record; e record; v_maker uuid; v_checker uuid; v_struct bigint; v_run bigint; v_status text;
  v_month date := (date_trunc('month', now()) - interval '1 month')::date;
  v_done int := 0;
begin
  if to_regprocedure('hr.seed_pay_defaults(uuid)') is null then return; end if;
  select a.main_admin_user_id into v_checker from core.institution_account a where a.name like 'Vidyanidhi Education Group%' order by a.created_at limit 1;
  if v_checker is null then return; end if;
  for r in select o.id org_id from core.organisation o join core.subscription s on s.org_id = o.id and s.product_code = 'hr'
           join core.institution_account a on a.id = o.account_id
           where a.name like 'Vidyanidhi Education Group%' and exists (select 1 from hr.employee x where x.org_id = o.id) loop
    -- already has a payroll that employees can see
    continue when exists (select 1 from hr.payroll_run x where x.org_id = r.org_id and x.status in ('approved', 'paid'));
    begin
      select g.user_id into v_maker from hr.role_grant g where g.org_id = r.org_id and g.role = 'hr_head' and g.user_id <> v_checker
        order by g.granted_at limit 1;
      if v_maker is null then raise notice 'payroll: org % has no HR head of its own, skipped', r.org_id; continue; end if;
      -- the group HR head approves every institution's payroll (demo: one person signs off the group)
      insert into hr.role_grant (org_id, user_id, role) values (r.org_id, v_checker, 'hr_head') on conflict do nothing;

      perform set_config('request.jwt.claims', json_build_object('sub', v_maker, 'role', 'authenticated')::text, true);
      perform hr.seed_pay_defaults(r.org_id);
      select id into v_struct from hr.pay_structure where org_id = r.org_id and name = 'Standard (private)' and active;
      -- a salary for everyone working here (gross by grade of post: a teacher, a senior, the head)
      for e in select x.id, x.user_id from hr.employee x where x.org_id = r.org_id and x.status = 'active' and x.date_of_leaving is null
               and not exists (select 1 from hr.employee_pay p where p.employee_id = x.id) loop
        if e.user_id = v_maker then
          perform set_config('request.jwt.claims', json_build_object('sub', v_checker, 'role', 'authenticated')::text, true);
        end if;
        perform hr.assign_pay(e.id, date_trunc('year', v_month)::date, v_struct, (32000 + (e.id % 9) * 6500)::numeric, null);
        perform set_config('request.jwt.claims', json_build_object('sub', v_maker, 'role', 'authenticated')::text, true);
      end loop;

      select id, status into v_run, v_status from hr.payroll_run where org_id = r.org_id and month = v_month and status not in ('reversed') order by id desc limit 1;
      if v_run is null then
        select hr.create_run(r.org_id, v_month, null, 'Monthly payroll') into v_run;
        v_status := 'draft';
      end if;
      if v_status in ('draft', 'calculated') then perform hr.calculate_run(v_run); perform hr.submit_run(v_run); end if;
      perform set_config('request.jwt.claims', json_build_object('sub', v_checker, 'role', 'authenticated')::text, true);
      perform hr.approve_run(v_run);
      perform hr.mark_paid(v_run, 'NEFT ' || to_char(v_month, 'MON-YYYY'));
      v_done := v_done + 1;
    exception when others then
      raise notice 'payroll: org % not done: %', r.org_id, sqlerrm;
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'payroll: % organisation(s) paid for %', v_done, to_char(v_month, 'Mon YYYY');
end $pay$;

commit;
