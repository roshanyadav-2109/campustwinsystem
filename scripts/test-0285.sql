-- Eternity HR demo self-test (migration 0285). Run through scripts/dry-run.py with the
-- migration (it rolls back). Makes the seven demo logins if they are missing, rebuilds the
-- demo organisation twice, then checks: the people and data are there, each login holds
-- exactly its role, the payroll maker-checker held, the demo guard refuses sign-in, billing,
-- role and delete changes, and nobody but the database owner can rebuild.
begin;

create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
grant execute on function pg_temp.denied(text) to public;

create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = p_email), 'role', 'authenticated', 'email', p_email)::text, true);
end $$;

do $$
declare
  k text; o uuid; j1 jsonb; j2 jsonb; n int; t0 timestamptz; v_run record; v_ok boolean;
begin
  foreach k in array array['owner', 'hrhead', 'hrexec', 'payroll', 'accounts', 'manager', 'teacher'] loop
    if not exists (select 1 from auth.users where lower(email) = k || '@hr-demo.example.test') then
      insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', k || '@hr-demo.example.test', '', now(),
              jsonb_build_object('full_name', 'Demo ' || k), now(), now());
    end if;
  end loop;

  perform set_config('request.jwt.claims', '', true);
  t0 := clock_timestamp();
  j1 := hr.demo_rebuild();
  raise notice 'first rebuild took % ms', round(extract(milliseconds from clock_timestamp() - t0));
  j2 := hr.demo_rebuild();   -- the nightly case: an existing demo organisation is replaced
  raise notice 'second rebuild took % ms', round(extract(milliseconds from clock_timestamp() - t0));
  o := (j2 ->> 'org')::uuid;
  if (j1 ->> 'org') <> (j2 ->> 'org') then raise exception 'FAIL: rebuild changed the organisation id'; end if;
  if (select count(*) from core.organisation where name like 'Demo — Eternity School HR') <> 1 then raise exception 'FAIL: expected one demo organisation'; end if;

  -- people and data
  select count(*) into n from hr.employee where org_id = o;
  if n <> 40 then raise exception 'FAIL: % employees', n; end if;
  if (select count(distinct department_id) from hr.employee where org_id = o) < 8 then raise exception 'FAIL: departments'; end if;
  if (select count(distinct employment_type) from hr.employee where org_id = o) < 6 then raise exception 'FAIL: employment types'; end if;
  if not exists (select 1 from hr.employee where org_id = o and post_type = 'aided') then raise exception 'FAIL: no aided teacher'; end if;
  if (select count(*) from hr.employee where org_id = o and email like '%@demo-school.example.test' or email like '%@hr-demo.example.test') <> 40 then raise exception 'FAIL: email domains'; end if;
  if (select count(*) from hr.employee where org_id = o and user_id is not null) <> 6 then raise exception 'FAIL: linked logins'; end if;
  if (select count(*) from hr.attendance where org_id = o) < 1500 then raise exception 'FAIL: attendance rows'; end if;
  if not exists (select 1 from hr.attendance where org_id = o and day = hr.today()) and extract(isodow from hr.today()) <> 7
     and not exists (select 1 from hr.holiday where org_id = o and day = hr.today()) then raise exception 'FAIL: no attendance today'; end if;
  if (select count(*) from hr.leave_request where org_id = o and status = 'pending') < 4 then raise exception 'FAIL: pending leave'; end if;
  if (select count(*) from hr.leave_request where org_id = o and status = 'approved') < 8 then raise exception 'FAIL: approved leave'; end if;
  if (select count(*) from hr.leave_request where org_id = o and status = 'rejected') < 1 then raise exception 'FAIL: rejected leave'; end if;
  if (select count(*) from hr.holiday where org_id = o) < 12 then raise exception 'FAIL: holidays'; end if;
  if (select count(*) from hr.shift where org_id = o) <> 3 then raise exception 'FAIL: shifts'; end if;
  if (select count(*) from hr.employee_pay where org_id = o) < 40 then raise exception 'FAIL: salary assignments'; end if;

  -- payroll: the month before last is paid, last month is calculated
  select status, total_net, employee_count, prepared_by, calculated_by, submitted_by, approved_by into v_run
    from hr.payroll_run where id = (j2 ->> 'run_paid')::bigint;
  if v_run.status <> 'paid' or v_run.employee_count < 38 or v_run.total_net <= 0 then raise exception 'FAIL: paid run %', v_run; end if;
  if v_run.approved_by in (v_run.prepared_by, v_run.calculated_by, v_run.submitted_by) then raise exception 'FAIL: maker-checker'; end if;
  if (select status from hr.payroll_run where id = (j2 ->> 'run_calculated')::bigint) <> 'calculated' then raise exception 'FAIL: calculated run'; end if;
  if (select count(*) from hr.payslip where run_id = (j2 ->> 'run_calculated')::bigint) < 38 then raise exception 'FAIL: last month payslips'; end if;
  if exists (select 1 from hr.payslip where org_id = o and (net_pay <= 0 or gross_pay <= 0)) then raise exception 'FAIL: a payslip with no pay'; end if;

  -- recruitment, appraisal, promotion, training
  if (select count(*) from hr.opening where org_id = o and status = 'open') < 2 or (select count(*) from hr.application where org_id = o) < 8 then raise exception 'FAIL: recruitment'; end if;
  if (select count(*) from hr.interview where org_id = o) <> 2 then raise exception 'FAIL: interviews'; end if;
  if (select count(*) from hr.review where org_id = o) < 38 or (select count(*) from hr.review where org_id = o and self_rating is not null) < 10 then raise exception 'FAIL: appraisal'; end if;
  if (select count(*) from hr.promotion_case where org_id = o) <> 2 then raise exception 'FAIL: promotion'; end if;
  if (select count(*) from hr.training where org_id = o) < 15 then raise exception 'FAIL: training'; end if;

  -- each login holds exactly its role
  perform pg_temp.as_user('owner@hr-demo.example.test');
  if not hr.has_role(o, 'owner') or hr.has_role(o, 'hr_head') or hr.has_role(o, 'payroll') or hr.my_employee(o) is not null then raise exception 'FAIL: owner roles'; end if;
  if not hr.is_admin(o) then raise exception 'FAIL: owner cannot open HR'; end if;
  perform pg_temp.as_user('hrhead@hr-demo.example.test');
  if not (hr.has_role(o, 'hr_head') and hr.has_role(o, 'hr_exec') and hr.is_admin(o)) or hr.has_role(o, 'owner') then raise exception 'FAIL: hr head roles'; end if;
  perform pg_temp.as_user('hrexec@hr-demo.example.test');
  if not hr.has_role(o, 'hr_exec') or hr.has_role(o, 'hr_head') or hr.can_see_pay(o, hr.my_employee(o) + 1) then raise exception 'FAIL: hr executive roles'; end if;
  perform pg_temp.as_user('payroll@hr-demo.example.test');
  if not hr.has_role(o, 'payroll') or hr.has_role(o, 'hr_head') or not hr._pay_manage(o) then raise exception 'FAIL: payroll roles'; end if;
  perform pg_temp.as_user('accounts@hr-demo.example.test');
  if not hr.has_role(o, 'accounts') or hr._pay_manage(o) or not hr._pay_view(o) then raise exception 'FAIL: accounts roles'; end if;
  perform pg_temp.as_user('manager@hr-demo.example.test');
  if not hr.has_role(o, 'approver') or not hr.has_role(o, 'employee') or hr.is_admin(o) then raise exception 'FAIL: manager roles'; end if;
  perform pg_temp.as_user('teacher@hr-demo.example.test');
  if not hr.has_role(o, 'employee') or hr.has_role(o, 'approver') or hr.is_admin(o) or hr._pay_view(o) then raise exception 'FAIL: teacher roles'; end if;
  if not o in (select hr.my_orgs()) then raise exception 'FAIL: teacher cannot open the demo'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- the Worker's check
  if not hr.demo_login_ok('payroll@hr-demo.example.test') or hr.demo_login_ok('someone@example.test') or hr.demo_login_ok('') then raise exception 'FAIL: demo_login_ok'; end if;

  -- the demo guard: sign-in, billing, roles and the organisation cannot be changed from a demo login
  update auth.users set encrypted_password = 'set-once' where lower(email) like '%@hr-demo.example.test' and coalesce(encrypted_password, '') = '';
  foreach k in array array['owner', 'hrhead', 'payroll'] loop
    perform pg_temp.as_user(k || '@hr-demo.example.test');
    if not pg_temp.denied(format('update core.subscription set status = %L where org_id = %L', 'active', o)) then raise exception 'FAIL: % changed the plan', k; end if;
    if not pg_temp.denied(format('update core.subscription set trial_ends_at = now() where org_id = %L', o)) then raise exception 'FAIL: % changed the trial', k; end if;
    if not pg_temp.denied(format('insert into hr.role_grant (org_id, user_id, role) select %L, id, %L from auth.users where email = %L', o, 'hr_exec', 'teacher@hr-demo.example.test')) then raise exception 'FAIL: % gave a role', k; end if;
    if not pg_temp.denied(format('delete from hr.role_grant where org_id = %L', o)) then raise exception 'FAIL: % removed roles', k; end if;
    if not pg_temp.denied(format('update core.membership set role = %L where org_id = %L', 'owner', o)) then raise exception 'FAIL: % changed membership', k; end if;
    if not pg_temp.denied(format('delete from core.membership where org_id = %L', o)) then raise exception 'FAIL: % removed membership', k; end if;
    if not pg_temp.denied(format('delete from core.organisation where id = %L', o)) then raise exception 'FAIL: % deleted the organisation', k; end if;
    if not pg_temp.denied(format('update core.organisation set name = %L where id = %L', 'Hacked', o)) then raise exception 'FAIL: % renamed the organisation', k; end if;
    if not pg_temp.denied(format('insert into hr.invoice (org_id, number, period_start, period_end, plan_code, quantity, free_employees, unit_paise, amount_paise, due_on) values (%L, %L, now(), now(), %L, 1, 1, 1, 1, now())', o, 'X-1', 'hr_plus')) then raise exception 'FAIL: % made an invoice', k; end if;
    if not pg_temp.denied(format('update auth.users set encrypted_password = %L where email = %L', 'x', k || '@hr-demo.example.test')) then raise exception 'FAIL: % changed a password', k; end if;
    if not pg_temp.denied(format('update auth.users set email = %L where email = %L', 'x' || k || '@hr-demo.example.test', k || '@hr-demo.example.test')) then raise exception 'FAIL: % changed an email', k; end if;
  end loop;
  -- ... while everyday work still goes through (a demo login can approve leave, edit the organisation's own data)
  perform pg_temp.as_user('hrhead@hr-demo.example.test');
  update hr.department set name = 'Administration and Office' where org_id = o and name = 'Administration';
  -- only the database owner can rebuild
  perform pg_temp.as_user('hrhead@hr-demo.example.test');
  if not pg_temp.denied('select hr.demo_rebuild()') then raise exception 'FAIL: a demo login rebuilt the demo'; end if;
  perform set_config('request.jwt.claims', '', true);
  set local role authenticated;
  if not pg_temp.denied('select hr.demo_rebuild()') then raise exception 'FAIL: authenticated can rebuild'; end if;
  reset role;
  set local role service_role;
  if not pg_temp.denied('select hr.demo_rebuild()') then raise exception 'FAIL: service role can rebuild'; end if;
  reset role;

  -- the nightly job exists
  if exists (select 1 from pg_extension where extname = 'pg_cron') and not exists (select 1 from cron.job where jobname = 'hr-demo-rebuild') then raise exception 'FAIL: no nightly job'; end if;

  -- removing the demo leaves nothing behind in any table, and the nightly job then has nothing to do
  perform hr.demo_remove();
  select count(*) into n from core.organisation where id = o;
  if n <> 0 or exists (select 1 from hr.demo_site) then raise exception 'FAIL: the demo organisation survived its removal'; end if;
  for k in select format('select count(*) from %I.%I where org_id = %L', n2.nspname, c.relname, o)
           from pg_class c join pg_namespace n2 on n2.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
           where n2.nspname in ('hr', 'core') and c.relkind in ('r', 'p') and not c.relispartition loop
    execute k into n;
    if n <> 0 then raise exception 'FAIL: % left rows behind (%)', k, n; end if;
  end loop;
  if exists (select 1 from core.product_access pa where not exists (select 1 from core.membership m where m.id = pa.membership_id)) then raise exception 'FAIL: orphan product access'; end if;
  delete from auth.users where lower(email) like '%@hr-demo.example.test';
  if hr.demo_rebuild() is not null then raise exception 'FAIL: rebuild with no demo should do nothing'; end if;

  raise notice 'PASS 0285: demo rebuilt twice (% payslips in the paid run), roles, guard and rebuild access verified', v_run.employee_count;
end $$;

rollback;
