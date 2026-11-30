-- Eternity HR phase 8 self-test (migration 0284): opening-balance import (tax inputs, leave, roles, re-import),
-- the one-off CampusTwin copy (service only, matched by email, complete, repeatable, read-only archive), plans, status.
-- Acts as real logins inside one transaction. Run through scripts/dry-run.py with the migration (it rolls back).
-- Any failure raises 'FAIL ...'. Ends with a notice.
begin;

create or replace function pg_temp.dec(u uuid, jb bigint) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform hr.opening_decide(jb, true);
end $$;
grant execute on function pg_temp.dec(uuid, bigint) to public;
create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
grant execute on function pg_temp.denied(text) to public;

do $$
declare
  ua uuid; ub uuid; uc uuid; ud uuid;
  o1 uuid; o2 uuid; o3 uuid; sub1 text;
  e1 bigint; e2 bigint; e3 bigint; e4 bigint; e5 bigint; x2 bigint;
  cl bigint; el bigint; job bigint; j jsonb; n int; v numeric; w numeric;
  asof date := date_trunc('month', hr.today())::date;
  fy date := case when extract(month from hr.today()) >= 4 then make_date(extract(year from hr.today())::int, 4, 1) else make_date(extract(year from hr.today())::int - 1, 4, 1) end;
  sch bigint; sch2 bigint; st1 bigint; st2 bigint; st3 bigint; st4 bigint; run1 bigint; rep jsonb; n_emp_before int; n_other int;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into ub from auth.users where id <> ua order by created_at limit 1;
  select id into uc from auth.users where id not in (ua, ub) order by created_at limit 1;
  select id into ud from auth.users where id not in (ua, ub, uc) order by created_at limit 1;
  if ud is null then raise exception 'SETUP: need four logins on this project'; end if;

  insert into core.organisation (name, kind) values ('Sample — HR launch one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR launch two', 'business') returning id into o2;
  insert into core.organisation (name, kind) values ('Sample — HR launch campus', 'school') returning id into o3;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active'), (o3, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, uc, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head'), (o1, ub, 'hr_exec'), (o1, uc, 'payroll'), (o1, ud, 'hr_head');
  sub1 := 'sample-launch-' || substr(md5(random()::text), 1, 8);
  insert into hr.settings (org_id, brand_name, sub_address) values (o1, 'Sample Launch One', sub1), (o2, 'Sample Launch Two', null);

  insert into hr.leave_type (org_id, code, name, annual_quota, cycle_start_month, accrual) values (o1, 'CL', 'Casual leave', 12, 1, 'yearly') returning id into cl;
  insert into hr.leave_type (org_id, code, name, annual_quota, cycle_start_month, accrual) values (o1, 'EL', 'Earned leave', 12, 4, 'monthly') returning id into el;
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o1, 'E1', 'Head Person', null, '2020-06-01') returning id into e1;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'E2', 'Second Person', '2020-06-01') returning id into e2;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'E3', 'Third Person', '2020-06-01') returning id into e3;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'E4', 'Paid Already', '2020-06-01') returning id into e4;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'E6', 'Sixth Person', '2020-06-01');
  insert into hr.employee (org_id, code, full_name, date_of_joining, status, date_of_leaving) values (o1, 'E5', 'Gone Person', '2020-06-01', 'left', '2026-01-31') returning id into e5;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o2, 'X1', 'Other Org', '2020-06-01') returning id into x2;

  -- ============================================================ A. opening balances, as the HR Head
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  j := hr.opening_check(o1, asof, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'E1', 'ytd_gross', '480,000', 'ytd_pf', '28800', 'ytd_esi', '0', 'ytd_pt', '1750', 'ytd_tds', '12000',
                       'prev_employer_income', '150000', 'prev_employer_tds', '3000', 'leave', jsonb_build_object('CL', '5', 'EL', '3')),
    jsonb_build_object('_row', 3, 'code', 'NOPE', 'ytd_gross', '1000'),
    jsonb_build_object('_row', 4, 'code', 'E2', 'ytd_gross', 'abc'),
    jsonb_build_object('_row', 5, 'code', 'E3', 'ytd_gross', '1000', 'ytd_tds', '5000'),
    jsonb_build_object('_row', 6, 'code', 'E4', 'leave', jsonb_build_object('ZZ', '2')),
    jsonb_build_object('_row', 7, 'code', 'E5', 'ytd_gross', '1000'),
    jsonb_build_object('_row', 8, 'code', 'E6'),
    jsonb_build_object('_row', 9, 'code', 'X1', 'ytd_gross', '1000')));
  if (j ->> 'ok')::int <> 1 or (j ->> 'rows')::int <> 8 then raise exception 'FAIL: check counts %', j; end if;
  if not (j::text like '%Employee number is missing%' or j::text like '%No employee has this employee number%') then raise exception 'FAIL: unknown code not reported %', j; end if;
  if j::text not like '%TDS is more than the income given%' then raise exception 'FAIL: tds over income %', j; end if;
  if j::text not like '%has left%' then raise exception 'FAIL: left employee %', j; end if;
  if j::text not like '%is not set up%' then raise exception 'FAIL: unknown leave type %', j; end if;
  if j::text not like '%no figures%' then raise exception 'FAIL: empty row %', j; end if;
  if jsonb_array_length(j -> 'errors') <> 7 then raise exception 'FAIL: expected 7 error rows %', j; end if;
  -- a check writes nothing
  reset role;
  if exists (select 1 from hr.opening_balance where org_id = o1) then raise exception 'FAIL: check wrote rows'; end if;
  set local role authenticated;
  if not hr.pay_access(o1, e1) then raise exception 'FAIL: head cannot see pay'; end if;
  if (select count(*) from hr.opening_leave_types(o1)) <> 2 then raise exception 'FAIL: leave types listed'; end if;

  job := hr.opening_start(o1, 'switch.xlsx', 2);
  j := hr.opening_chunk(job, asof, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'E1', 'ytd_gross', '480,000', 'ytd_pf', '28800', 'ytd_esi', '0', 'ytd_pt', '1750', 'ytd_tds', '12000',
                       'prev_employer_income', '150000', 'prev_employer_tds', '3000', 'leave', jsonb_build_object('CL', '5', 'EL', '3')),
    jsonb_build_object('_row', 3, 'code', 'NOPE', 'ytd_gross', '1000')));
  if (j ->> 'imported')::int <> 1 or (j ->> 'failed')::int <> 1 then raise exception 'FAIL: chunk counts %', j; end if;
  if (select status from hr.import_job where id = job) <> 'done' then raise exception 'FAIL: job not done'; end if;
  -- 0294 (H3): nothing reaches the declaration or the leave ledger until a second HR Head approves; the importer cannot approve
  reset role;
  if exists (select 1 from hr.opening_balance where org_id = o1) or exists (select 1 from hr.tax_declaration where org_id = o1 and employee_id = e1 and prev_income > 0) then raise exception 'FAIL: figures applied before approval'; end if;
  set local role authenticated;
  if not pg_temp.denied(format('select hr.opening_decide(%s, true)', job)) then raise exception 'FAIL: the importer approved the file'; end if;
  perform pg_temp.dec(ud, job);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);

  -- income and TDS land in the two columns payroll reads; nothing goes into the statutory ledger
  reset role;   -- 0282 (A9): the declaration table is read through logged functions only, so the test looks as the system
  if not exists (select 1 from hr.tax_declaration d where d.org_id = o1 and d.employee_id = e1 and d.fy_start = fy
                  and d.prev_income = 630000 and d.prev_tds = 15000) then raise exception 'FAIL: tax declaration not fed'; end if;
  set local role authenticated;
  reset role;
  if not exists (select 1 from hr.opening_balance b where b.org_id = o1 and b.employee_id = e1 and b.ytd_gross = 480000 and b.ytd_pt = 1750 and b.prev_employer_income = 150000) then raise exception 'FAIL: opening row'; end if;
  set local role authenticated;
  reset role;
  if exists (select 1 from hr.stat_ledger where org_id = o1) then raise exception 'FAIL: statutory ledger touched'; end if;
  set local role authenticated;

  -- leave: the balance equals the file, once
  select remaining into v from hr.leave_balances(o1, e1) where code = 'CL';
  select remaining into w from hr.leave_balances(o1, e1) where code = 'EL';
  if v <> 5 or w <> 3 then raise exception 'FAIL: balances after import CL % EL %', v, w; end if;
  perform hr.allocate_year(o1, extract(year from hr.today())::int);
  perform hr.run_accrual(o1, hr.today());
  select remaining into v from hr.leave_balances(o1, e1) where code = 'CL';
  select remaining into w from hr.leave_balances(o1, e1) where code = 'EL';
  if v <> 5 or w <> 3 then raise exception 'FAIL: allocation or accrual counted the opening again: CL % EL %', v, w; end if;
  select credited into v from hr.leave_balances(o1, e1) where code = 'CL';
  if v <> 5 then raise exception 'FAIL: credited should be 5, is %', v; end if;

  -- importing again replaces, never adds
  job := hr.opening_start(o1, 'again.csv', 1);
  j := hr.opening_chunk(job, asof, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'E1', 'ytd_gross', '500000', 'ytd_tds', '10000', 'leave', jsonb_build_object('CL', '7'))));
  if (j ->> 'imported')::int <> 1 then raise exception 'FAIL: reimport %', j; end if;
  perform pg_temp.dec(ud, job);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  reset role;   -- 0282 (A9): the declaration table is read through logged functions only, so the test looks as the system
  if not exists (select 1 from hr.tax_declaration d where d.org_id = o1 and d.employee_id = e1 and d.fy_start = fy and d.prev_income = 500000 and d.prev_tds = 10000) then raise exception 'FAIL: reimport did not replace'; end if;
  set local role authenticated;
  reset role;
  if (select count(*) from hr.opening_balance where org_id = o1 and employee_id = e1) <> 1 then raise exception 'FAIL: duplicate opening rows'; end if;
  set local role authenticated;
  select remaining into v from hr.leave_balances(o1, e1) where code = 'CL';
  if v <> 7 then raise exception 'FAIL: leave reimport balance %', v; end if;
  select remaining into w from hr.leave_balances(o1, e1) where code = 'EL';
  if w <> 3 then raise exception 'FAIL: other leave type moved %', w; end if;

  -- the same file again changes nothing (no zero rows, no doubling)
  select count(*) into n from hr.leave_ledger where employee_id = e1;
  job := hr.opening_start(o1, 'same.csv', 1);
  perform hr.opening_chunk(job, asof, jsonb_build_array(jsonb_build_object('_row', 2, 'code', 'E1', 'leave', jsonb_build_object('CL', '7', 'EL', '3'))));
  perform pg_temp.dec(ud, job);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  if (select count(*) from hr.leave_ledger where employee_id = e1) <> n then raise exception 'FAIL: same figures wrote ledger rows'; end if;

  -- the first month must be this tax year or next month
  if not pg_temp.denied(format('select hr.opening_check(%L, %L, ''[]''::jsonb)', o1, fy - 40)) then raise exception 'FAIL: old month accepted'; end if;
  if not pg_temp.denied(format('select hr.opening_check(%L, %L, ''[]''::jsonb)', o1, (asof + 100))) then raise exception 'FAIL: far future accepted'; end if;

  -- ============================================================ B. already paid in Eternity
  reset role;
  if extract(month from asof) <> 4 then
    insert into hr.stat_ledger (org_id, employee_id, month) values (o1, e4, fy);
    set local role authenticated;
    j := hr.opening_check(o1, asof, jsonb_build_array(jsonb_build_object('_row', 2, 'code', 'E4', 'ytd_gross', '1000')));
    if j::text not like '%counted twice%' then raise exception 'FAIL: double counting not stopped %', j; end if;
    reset role;
  end if;

  -- ============================================================ C. roles
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;     -- HR executive: leave yes, pay no
  j := hr.opening_check(o1, asof, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'E2', 'ytd_gross', '1000'),
    jsonb_build_object('_row', 3, 'code', 'E3', 'leave', jsonb_build_object('CL', '2'))));
  if j::text not like '%Only payroll or the HR Head%' or (j ->> 'ok')::int <> 1 then raise exception 'FAIL: hr_exec pay import %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;     -- payroll: pay yes, leave no
  j := hr.opening_check(o1, asof, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'E2', 'ytd_gross', '1000'),
    jsonb_build_object('_row', 3, 'code', 'E3', 'leave', jsonb_build_object('CL', '2'))));
  if j::text not like '%Only HR can import leave balances%' or (j ->> 'ok')::int <> 1 then raise exception 'FAIL: payroll leave import %', j; end if;
  if jsonb_array_length(hr.opening_list(o1) -> 'saved') <> 1 then raise exception 'FAIL: payroll cannot read the opening rows'; end if;
  reset role;
  -- an outsider and another organisation's owner cannot import into this one
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not pg_temp.denied(format('select hr.opening_check(%L, %L, ''[]''::jsonb)', o1, asof)) then raise exception 'FAIL: outsider checked'; end if;
  if not pg_temp.denied(format('select hr.opening_start(%L, ''x'', 1)', o1)) then raise exception 'FAIL: outsider started'; end if;
  if not pg_temp.denied('select count(*) from hr.opening_balance') or jsonb_array_length(hr.opening_list(o1) -> 'saved') <> 0 then raise exception 'FAIL: outsider reads opening rows'; end if;
  reset role;

  -- ============================================================ D. the CampusTwin copy (service role only)
  -- the school, its staff and its closed payroll rows (all rolled back)
  insert into public.school (name, slug, org_id) values ('Sample launch school', 'sample-launch-' || substr(md5(random()::text), 1, 8), o3) returning id into sch;
  insert into public.school (name, slug) values ('Sample launch other school', 'sample-launch-' || substr(md5(random()::text), 1, 8)) returning id into sch2;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o3, 'ALREADY1', 'Already Here', 'already@example.org', '2020-06-01') returning id into e1;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o3, 'TAKEN1', 'Someone Else', '2020-06-01');
  insert into public.staff (full_name, role, email, employee_code, school_id, joined_on) values ('Already Here', 'subject_teacher', 'ALREADY@example.org', 'T-100', sch, '2019-04-01') returning id into st1;
  insert into public.staff (full_name, role, email, employee_code, school_id, joined_on) values ('Brand New', 'subject_teacher', 'new@example.org', 'T-101', sch, '2021-04-01') returning id into st2;
  insert into public.staff (full_name, role, email, employee_code, school_id) values ('Clashing Code', 'subject_teacher', 'clash@example.org', 'TAKEN1', sch) returning id into st3;
  insert into public.staff (full_name, role, email, employee_code, school_id, left_on, joined_on) values ('Has Left', 'subject_teacher', null, 'T-103', sch, '2025-03-31', '2018-04-01') returning id into st4;
  insert into public.staff (full_name, role, email, employee_code, school_id) values ('Other School Person', 'subject_teacher', 'other@example.org', 'T-900', sch2);
  insert into public.staff_salary (staff_id, basic, hra, da, other_allowance, pf_deduction, tax_deduction, other_deduction, bank_name, account_last4, school_id)
    values (st1, 30000, 12000, 3000, 1000, 3600, 0, 0, 'Test Bank', '1234', sch), (st2, 25000, 10000, 2000, 500, 3000, 0, 0, null, null, sch);
  insert into public.payroll_run (month, status, school_id) values ('2025-02-01', 'finalised', sch) returning id into run1;
  insert into public.payslip (run_id, staff_id, month, working_days, basic, hra, da, other_allowance, gross, pf_deduction, net, school_id)
    values (run1, st1, '2025-02-01', 28, 30000, 12000, 3000, 1000, 46000, 3600, 42400, sch),
           (run1, st2, '2025-02-01', 28, 25000, 10000, 2000, 500, 37500, 3000, 34500, sch),
           (run1, st3, '2025-02-01', 28, 20000, 8000, 1000, 0, 29000, 2400, 26600, sch),
           (run1, st4, '2025-02-01', 28, 20000, 8000, 1000, 0, 29000, 2400, 26600, sch);
  select count(*) into n_other from hr.legacy_payslip;

  -- signed-in users cannot run it
  if has_function_privilege('authenticated', 'hr.console_migrate_campustwin(bigint, boolean, text)', 'execute') then raise exception 'FAIL: migration open to signed-in users'; end if;
  if has_function_privilege('authenticated', 'hr.console_migration_candidates()', 'execute') then raise exception 'FAIL: candidates open'; end if;
  if has_function_privilege('anon', 'hr.public_plans()', 'execute') or has_function_privilege('authenticated', 'hr.public_plans()', 'execute') then raise exception 'FAIL: plans open'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not pg_temp.denied(format('select hr.console_migrate_campustwin(%s, true, ''x'')', sch)) then raise exception 'FAIL: signed-in user ran the migration'; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- report only: nothing is written
  select count(*) into n_emp_before from hr.employee where org_id = o3;
  rep := hr.console_migrate_campustwin(sch, false, 'test');
  if (rep -> 'staff' ->> 'total')::int <> 4 or (rep -> 'staff' ->> 'matched_by_email')::int <> 1 or (rep -> 'staff' ->> 'to_add')::int <> 2
     or jsonb_array_length(rep -> 'staff' -> 'left_out') <> 1 then raise exception 'FAIL: report %', rep; end if;
  if (select count(*) from hr.employee where org_id = o3) <> n_emp_before or exists (select 1 from hr.legacy_payslip where org_id = o3) then raise exception 'FAIL: report-only wrote rows'; end if;

  rep := hr.console_migrate_campustwin(sch, true, 'test');
  if (rep -> 'staff' ->> 'added_now')::int <> 2 then raise exception 'FAIL: added %', rep; end if;
  if not (rep -> 'payslips' ->> 'complete')::boolean or (rep -> 'payslips' ->> 'archived')::int <> 4 or (rep -> 'payslips' ->> 'net_archived')::numeric <> 130100 then raise exception 'FAIL: payslips %', rep; end if;
  if (rep -> 'salary_structures' ->> 'archived')::int <> 2 then raise exception 'FAIL: salaries %', rep; end if;
  if (select count(*) from hr.employee where org_id = o3 and lower(email) = 'already@example.org') <> 1 then raise exception 'FAIL: matched person duplicated'; end if;
  if not exists (select 1 from hr.employee where org_id = o3 and code = 'T-101' and full_name = 'Brand New') then raise exception 'FAIL: new person not added'; end if;
  if not exists (select 1 from hr.employee where org_id = o3 and code = 'T-103' and status = 'left' and date_of_leaving = '2025-03-31') then raise exception 'FAIL: leaver not added as left'; end if;
  if exists (select 1 from hr.employee where org_id = o3 and full_name = 'Clashing Code') then raise exception 'FAIL: clashing code added'; end if;
  if (select employee_id from hr.legacy_payslip where org_id = o3 and source_staff_id = st1) <> e1 then raise exception 'FAIL: payslip not tied to the matched employee'; end if;
  if (select employee_id from hr.legacy_payslip where org_id = o3 and source_staff_id = st3) is not null then raise exception 'FAIL: clashing person tied to an employee'; end if;
  if exists (select 1 from hr.employee where full_name = 'Other School Person') or exists (select 1 from hr.legacy_payslip where staff_name = 'Other School Person') then raise exception 'FAIL: another school was touched'; end if;
  if (select count(*) from hr.legacy_migration where org_id = o3) <> 1 then raise exception 'FAIL: migration not logged'; end if;

  -- again: nothing new
  rep := hr.console_migrate_campustwin(sch, true, 'test');
  if (rep -> 'staff' ->> 'added_now')::int <> 0 or (rep -> 'payslips' ->> 'copied_now')::int <> 0 or (rep -> 'salary_structures' ->> 'copied_now')::int <> 0 then raise exception 'FAIL: second run added rows %', rep; end if;
  if (select count(*) from hr.legacy_payslip where org_id = o3) <> 4 then raise exception 'FAIL: duplicated archive'; end if;
  if not exists (select 1 from hr.console_migration_candidates() c where c.school_id = sch and c.payslips = 4 and c.last_moved is not null) then raise exception 'FAIL: candidates list'; end if;

  -- the archive is read-only, and read through the pay rules
  if not pg_temp.denied('update hr.legacy_payslip set net = 1') then raise exception 'FAIL: archive edited'; end if;
  if not pg_temp.denied('delete from hr.legacy_payslip') then raise exception 'FAIL: archive deleted'; end if;
  if has_table_privilege('authenticated', 'hr.legacy_payslip', 'insert') or has_table_privilege('authenticated', 'hr.legacy_payslip', 'update') then raise exception 'FAIL: archive writable'; end if;
  insert into hr.role_grant (org_id, user_id, role) values (o3, uc, 'payroll');
  insert into core.membership (org_id, user_id, role) values (o3, ua, 'owner');
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.legacy_payslips(o3);
  if n <> 4 then raise exception 'FAIL: payroll sees % archived payslips', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;     -- no role in this organisation
  select count(*) into n from hr.legacy_payslips(o3);
  if n <> 0 or has_table_privilege('authenticated', 'hr.legacy_payslip', 'select') then raise exception 'FAIL: outsider sees the archive'; end if;
  reset role;

  -- ============================================================ E. plans and status
  perform set_config('request.jwt.claims', '', true);
  j := hr.public_plans();
  if jsonb_array_length(j) < 3 or (j -> 0 ->> 'price_paise')::int <= 0 then raise exception 'FAIL: plans %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not pg_temp.denied('select hr.console_status()') then raise exception 'FAIL: status open to customers'; end if;
  reset role;
  insert into public.platform_owner (email) select u.email from auth.users u where u.id = ub on conflict do nothing;
  set local role authenticated;
  j := hr.console_status();
  reset role;
  if (j ->> 'database')::boolean is not true or jsonb_typeof(j -> 'jobs') <> 'array' then raise exception 'FAIL: status %', j; end if;
  if (j ->> 'cron_readable')::boolean and not exists (select 1 from jsonb_array_elements(j -> 'jobs') x where x ->> 'name' = 'hr-recruit-purge') then raise exception 'FAIL: nightly job missing %', j; end if;

  raise notice 'test-0284 OK';
end $$;

rollback;
