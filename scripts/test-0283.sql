-- Eternity HR phase 7 self-test (migration 0283): reports (numbers worked by hand, roles, owner
-- totals and small-group folding, download logging, formula-safe CSV), the Home dashboard,
-- notifications (who gets what, isolation, preferences, dedupe, the nightly scan twice, a broken
-- notification table never failing the request), and the delivery switch and outbox.
-- Acts as real logins inside one transaction. Run through scripts/dry-run.py with the migration
-- (it rolls back). It calls hr.notify_scan(), which touches every organisation, so it must only be
-- run rolled back. Any failure raises 'FAIL ...'. Ends with a notice.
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

-- the first row of a report whose first cell is p_name
create or replace function pg_temp.row_of(j jsonb, p_name text) returns jsonb language sql as $$
  select r from jsonb_array_elements(j -> 'rows') r where r ->> 0 = p_name limit 1
$$;
grant execute on function pg_temp.row_of(jsonb, text) to public;

do $$
declare
  ua uuid; uo uuid; ub uuid; uc uuid; ud uuid; ue uuid; uf uuid;
  o1 uuid; o2 uuid; t date := hr.today();
  dp bigint; dm bigint; dad bigint; loc bigint;
  e1 bigint; e2 bigint; e3 bigint; e4 bigint; e5 bigint; e6 bigint; e7 bigint; e8 bigint; e9 bigint;
  lt bigint; yr int; run bigint; run2 bigint; run3 bigint; lr1 bigint; lr2 bigint; lr3 bigint; lr4 bigint;
  j jsonb; j2 jsonb; n int; n0 int; txt text; k int; ms numeric; w1 timestamptz;
  nid bigint; mon date; rq bigint; opn bigint; apc bigint; app bigint; iv bigint; ob bigint;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into uo from auth.users where id not in (ua) order by created_at limit 1;
  select id into ub from auth.users where id not in (ua, uo) order by created_at limit 1;
  select id into uc from auth.users where id not in (ua, uo, ub) order by created_at limit 1;
  select id into ud from auth.users where id not in (ua, uo, ub, uc) order by created_at limit 1;
  select id into ue from auth.users where id not in (ua, uo, ub, uc, ud) order by created_at limit 1;
  select id into uf from auth.users where id not in (ua, uo, ub, uc, ud, ue) order by created_at limit 1;
  if uf is null then raise exception 'SETUP: need seven logins on this project'; end if;

  insert into core.organisation (name, kind) values ('Sample — HR reports one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR reports two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uo, 'owner'), (o2, uf, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head'), (o1, ub, 'hr_exec'), (o1, uc, 'payroll'), (o1, ue, 'accounts');

  insert into hr.department (org_id, name) values (o1, 'Physics') returning id into dp;
  insert into hr.department (org_id, name) values (o1, 'Maths') returning id into dm;
  insert into hr.department (org_id, name) values (o1, 'Admin') returning id into dad;
  insert into hr.location (org_id, name) values (o1, 'Main') returning id into loc;

  -- ten people: today's headcount is 8 (Physics 4, Maths 2, Admin 2) and one has left
  insert into hr.employee (org_id, code, full_name, user_id, department_id, location_id, staff_category, employment_type, date_of_joining, date_of_birth)
    values (o1, 'E1', 'Head Person', ua, dp, loc, 'admin', 'permanent', '2015-06-01', '1980-03-03') returning id into e1;
  insert into hr.employee (org_id, code, full_name, user_id, email, department_id, location_id, staff_category, employment_type, date_of_joining, date_of_birth)
    values (o1, 'E2', 'Exec Person', ub, 'exec@example.org', dp, loc, 'teaching', 'permanent', '2019-06-01', '1985-07-20') returning id into e2;
  insert into hr.employee (org_id, code, full_name, user_id, department_id, location_id, staff_category, employment_type, date_of_joining)
    values (o1, 'E3', 'Payroll Person', uc, dad, loc, 'admin', 'permanent', '2020-01-10') returning id into e3;
  insert into hr.employee (org_id, code, full_name, user_id, department_id, location_id, manager_id, staff_category, employment_type, date_of_joining, date_of_birth)
    values (o1, 'E4', 'Plain Person', ud, dm, loc, e2, 'teaching', 'permanent', '2021-03-01', '1992-07-05') returning id into e4;
  insert into hr.employee (org_id, code, full_name, user_id, department_id, location_id, staff_category, employment_type, date_of_joining)
    values (o1, 'E5', 'Accounts Person', ue, dad, loc, 'admin', 'permanent', '2022-04-01') returning id into e5;
  insert into hr.employee (org_id, code, full_name, department_id, location_id, staff_category, employment_type, date_of_joining, probation_end)
    values (o1, 'E6', 'Overdue Probation', dm, loc, 'teaching', 'probation', '2023-01-01', t - 5) returning id into e6;
  insert into hr.employee (org_id, code, full_name, department_id, location_id, staff_category, employment_type, date_of_joining, probation_end)
    values (o1, 'E7', 'New Joiner', dp, loc, 'teaching', 'probation', t - 10, t + 10) returning id into e7;
  insert into hr.employee (org_id, code, full_name, department_id, location_id, staff_category, employment_type, date_of_joining, date_of_leaving, status)
    values (o1, 'E8', 'Gone Person', dp, loc, 'teaching', 'permanent', '2018-01-01', t - 5, 'left') returning id into e8;
  insert into hr.employee (org_id, code, full_name, department_id, location_id, staff_category, employment_type, date_of_joining)
    values (o1, 'E9', '=HYPERLINK("http://x")', dp, loc, 'teaching', 'permanent', '2017-01-01') returning id into e9;
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o2, 'X1', 'Other Org Person', uf, '2020-01-01');

  -- ============================================================ A. who may open which report
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.report_list(o1)) <> 12 then raise exception 'FAIL A1: HR Head should see all 12 reports, sees %', (select count(*) from hr.report_list(o1)); end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from hr.report_list(o1) where key in ('payroll_cost', 'statutory')) then raise exception 'FAIL A2: HR Executive sees a pay report'; end if;
  if (select count(*) from hr.report_list(o1)) <> 10 then raise exception 'FAIL A2: HR Executive should see 10 reports'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''payroll_cost'', ''{}'', false)', o1)) is not true then raise exception 'FAIL A2: HR Executive opened payroll cost'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''statutory'', ''{}'', false)', o1)) is not true then raise exception 'FAIL A2: HR Executive opened the statutory summary'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select string_agg(key, ',' order by key) from hr.report_list(o1)) <> 'payroll_cost,statutory' then raise exception 'FAIL A3: payroll should see the two pay reports only'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''headcount'', ''{}'', false)', o1)) is not true then raise exception 'FAIL A3: payroll opened headcount'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select string_agg(key, ',' order by key) from hr.report_list(o1)) <> 'attrition,headcount,payroll_cost' then raise exception 'FAIL A4: the owner should see headcount, attrition and payroll cost'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''birthdays'', ''{}'', false)', o1)) is not true then raise exception 'FAIL A4: the owner opened birthdays'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''statutory'', ''{}'', false)', o1)) is not true then raise exception 'FAIL A4: the owner opened the statutory summary'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select string_agg(key, ',' order by key) from hr.report_list(o1)) <> 'payroll_cost,statutory' then raise exception 'FAIL A5: accounts should see the two pay reports'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.report_list(o1)) <> 0 then raise exception 'FAIL A6: an ordinary employee sees reports'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''headcount'', ''{}'', false)', o1)) is not true then raise exception 'FAIL A6: an ordinary employee opened headcount'; end if;
  if hr.home_dashboard(o1) is not null then raise exception 'FAIL A6: an ordinary employee got the HR dashboard'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.report(%L, ''headcount'', ''{}'', false)', o1)) is not true then raise exception 'FAIL A7: another organisation''s owner opened our report'; end if;
  if (select count(*) from hr.report_list(o1)) <> 0 then raise exception 'FAIL A7: another organisation sees our report list'; end if;
  reset role;

  -- ============================================================ B. people reports, numbers by hand
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'headcount', '{"group_by":"department"}', false);
  if (pg_temp.row_of(j, 'Physics') ->> 1)::int <> 4 or (pg_temp.row_of(j, 'Maths') ->> 1)::int <> 2 or (pg_temp.row_of(j, 'Admin') ->> 1)::int <> 2
     or (pg_temp.row_of(j, 'Total') ->> 1)::int <> 8 then raise exception 'FAIL B1: headcount today %', j -> 'rows'; end if;
  if (pg_temp.row_of(j, 'Physics') ->> 2)::numeric <> 50.0 then raise exception 'FAIL B1: share is not 50 percent'; end if;
  -- on 31 Dec 2019: E1, E2, E8 (not yet gone) and E9 were all employed, nobody else
  j := hr.report(o1, 'headcount', '{"group_by":"department","as_on":"2019-12-31"}', false);
  if (pg_temp.row_of(j, 'Total') ->> 1)::int <> 4 then raise exception 'FAIL B2: headcount in 2019 %', j -> 'rows'; end if;
  j := hr.report(o1, 'headcount', format('{"department":"%s","group_by":"category"}', dm)::jsonb, false);
  if (pg_temp.row_of(j, 'Total') ->> 1)::int <> 2 then raise exception 'FAIL B3: filter by department'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''headcount'', ''{"group_by":"x; drop table hr.employee"}'', false)', o1)) is not true then raise exception 'FAIL B4: odd group accepted'; end if;
  if pg_temp.denied(format('select hr.report(%L, ''headcount'', ''{"department":"1 or 1=1"}'', false)', o1)) is not true then raise exception 'FAIL B4: odd filter accepted'; end if;

  j := hr.report(o1, 'joiners_leavers', format('{"from":"%s","to":"%s"}', t - 30, t)::jsonb, false);
  if jsonb_array_length(j -> 'rows') <> 2 or pg_temp.row_of(j, (t - 10)::text) ->> 1 <> 'Joined' or pg_temp.row_of(j, (t - 5)::text) ->> 1 <> 'Left' then
    raise exception 'FAIL B5: joiners and leavers %', j -> 'rows'; end if;

  j := hr.report(o1, 'attrition', '{"months":12}', false);
  if jsonb_array_length(j -> 'rows') <> 13 then raise exception 'FAIL B6: attrition should have 12 months and a total'; end if;
  txt := (pg_temp.row_of(j, 'Whole period'))::text;
  -- opening 8 (E1-E6, E8, E9), one joiner (E7), one leaver (E8), closing 8; average headcount 8; 1 / 8 = 12.5 %
  if (pg_temp.row_of(j, 'Whole period') ->> 1)::int <> 8 or (pg_temp.row_of(j, 'Whole period') ->> 2)::int <> 1 or (pg_temp.row_of(j, 'Whole period') ->> 3)::int <> 1
     or (pg_temp.row_of(j, 'Whole period') ->> 4)::int <> 8 then raise exception 'FAIL B6: attrition total row %', txt; end if;

  j := hr.report(o1, 'probation_due', '{"days":60}', false);
  if jsonb_array_length(j -> 'rows') <> 2 or (j -> 'rows' -> 0 ->> 5)::int <> -5 or (j -> 'rows' -> 1 ->> 5)::int <> 10 then raise exception 'FAIL B7: probation %', j -> 'rows'; end if;

  j := hr.report(o1, 'birthdays', '{"bmonth":7,"kind":"birthday"}', false);
  if jsonb_array_length(j -> 'rows') <> 2 or j -> 'rows' -> 0 ->> 3 <> 'Plain Person' or j -> 'rows' -> 1 ->> 3 <> 'Exec Person' then raise exception 'FAIL B8: birthdays %', j -> 'rows'; end if;
  if (j -> 'rows')::text ~ '1985|1992' then raise exception 'FAIL B8: a birth year is shown'; end if;
  j := hr.report(o1, 'birthdays', '{"bmonth":6,"kind":"anniversary"}', false);
  if jsonb_array_length(j -> 'rows') <> 2 or (j -> 'rows' -> 0 ->> 5)::int <> extract(year from t)::int - 2019 or (j -> 'rows' -> 1 ->> 5)::int <> extract(year from t)::int - 2015 then raise exception 'FAIL B9: anniversaries %', j -> 'rows'; end if;

  reset role;
  insert into hr.document (org_id, employee_id, kind, title, storage_key, expires_on)
    values (o1, e4, 'id_proof', 'Passport', 'hr/' || o1 || '/' || e4 || '/a.pdf', t + 20),
           (o1, e2, 'medical', 'Fitness', 'hr/' || o1 || '/' || e2 || '/b.pdf', t - 3);
  insert into hr.qualification (org_id, employee_id, level, title, institution, year_passed, verified) values (o1, e2, 'phd', 'PhD Physics', 'Univ', 2014, true);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'expiring_docs', '{"days":60}', false);
  if jsonb_array_length(j -> 'rows') <> 2 or (j -> 'rows' -> 0 ->> 6)::int <> -3 then raise exception 'FAIL B10: expiring documents %', j -> 'rows'; end if;
  j := hr.report(o1, 'expiring_docs', '{"days":60,"include_expired":"0"}', false);
  if jsonb_array_length(j -> 'rows') <> 1 then raise exception 'FAIL B10: expired ones should be left out'; end if;
  j := hr.report(o1, 'faculty_qualifications', '{}', false);
  if jsonb_array_length(j -> 'rows') <> 5 then raise exception 'FAIL B11: teaching staff are E2, E4, E6, E7, E9 (E8 has left), got %', jsonb_array_length(j -> 'rows'); end if;
  if (pg_temp.row_of(j, 'E2') ->> 4) !~ 'PhD Physics' then raise exception 'FAIL B11: qualification missing'; end if;
  reset role;

  -- leave: 12 days credited, then a two-day request approved by the manager's flow
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid) values (o1, 'CL', 'Casual leave', 12, true) returning id into lt;
  mon := (t + 14) + ((8 - extract(isodow from (t + 14))::int) % 7);
  yr := hr.leave_year((select cycle_start_month from hr.leave_type where id = lt), mon);
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind) values (o1, e4, lt, yr, 12, 'allocation');

  -- ============================================================ C. notifications from requests
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e4, lt, mon, mon + 1, 'Family') returning id into lr1;
  reset role;
  if (select count(*) from hr.notification where org_id = o1 and user_id = ub and kind = 'approval_pending') <> 1 then raise exception 'FAIL C1: the approver was not told'; end if;
  if exists (select 1 from hr.notification where org_id = o1 and user_id in (ua, ud) and kind = 'approval_pending') then raise exception 'FAIL C1: someone else was told (or the requester)'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.notification) <> 0 then raise exception 'FAIL C2: ud reads someone else''s notifications'; end if;
  reset role;
  nid := (select id from hr.notification where user_id = ub and kind = 'approval_pending' limit 1);
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.mark_notification_read(nid) is not null then raise exception 'FAIL C2: ud marked ub''s notification and got its link'; end if;
  reset role;
  if (select read_at from hr.notification where id = nid) is not null then raise exception 'FAIL C2: another person marked it read'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.my_bell(o1);
  if (j ->> 'unread')::int <> 1 or jsonb_array_length(j -> 'items') <> 1 then raise exception 'FAIL C3: the approver''s bell %', j; end if;
  perform hr.decide_leave(lr1, true, 'Enjoy');
  reset role;
  if (select count(*) from hr.notification where org_id = o1 and user_id = ud and kind = 'leave_decided') <> 1 then raise exception 'FAIL C4: the employee was not told of the decision'; end if;

  -- leave usage report after the decision
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'leave_usage', format('{"year":%s}', yr)::jsonb, false);
  k := (select days from hr.leave_request where id = lr1)::int;
  if jsonb_array_length(j -> 'rows') <> 1 or (j -> 'rows' -> 0 ->> 4)::numeric <> 12 or (j -> 'rows' -> 0 ->> 5)::numeric <> k or (j -> 'rows' -> 0 ->> 6)::numeric <> 12 - k then
    raise exception 'FAIL B12: leave usage % (days %)', j -> 'rows', k; end if;
  -- attendance reports run, and their month count is right
  w1 := clock_timestamp();
  j := hr.report(o1, 'attendance', '{}', false);
  if jsonb_typeof(j -> 'rows') <> 'array' then raise exception 'FAIL B13: attendance report'; end if;
  j2 := hr.report(o1, 'attendance_trend', '{"months":6}', false);
  if jsonb_array_length(j2 -> 'rows') <> 6 then raise exception 'FAIL B13: the trend should have 6 months'; end if;
  raise notice 'attendance report and 6-month trend: % ms', round(extract(milliseconds from clock_timestamp() - w1));
  reset role;

  -- ============================================================ D. payroll cost and the statutory summary
  insert into hr.payroll_run (org_id, month, status) values (o1, date_trunc('month', t - interval '1 month')::date, 'draft') returning id into run;
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, basis_days, paid_days, gross_pay, total_deduction, net_pay, employer_cost_amount)
  select o1, run, x.e, date_trunc('month', t - interval '1 month')::date,
         jsonb_build_object('department', x.d, 'location', 'Main', 'category', x.c, 'employment_type', 'permanent'), 30, 30, 30, 30, x.g, 5000, x.g - 5000, 2000
  from (values (e1, 'Physics', 'admin', 50000), (e2, 'Physics', 'teaching', 60000), (e7, 'Physics', 'teaching', 40000), (e9, 'Physics', 'teaching', 45000),
               (e3, 'Admin', 'admin', 30000), (e5, 'Admin', 'admin', 35000)) x(e, d, c, g);
  perform set_config('hr.payroll_calc', 'off', true);
  update hr.payroll_run set employee_count = 6, total_gross = 260000, total_deduction = 30000, total_net = 230000, employer_cost_amount = 12000 where id = run;
  insert into hr.stat_ledger (org_id, employee_id, month, gross, pf_ee, epf_er, eps_er)
    values (o1, e1, date_trunc('month', t - interval '1 month')::date, 50000, 1800, 650, 1250), (o1, e2, date_trunc('month', t - interval '1 month')::date, 60000, 1800, 650, 1250);

  -- before approval nothing shows; the payslip announcement waits for approval
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{}', false);
  if jsonb_array_length(j -> 'rows') <> 0 then raise exception 'FAIL D1: an unapproved run is in the cost report'; end if;
  reset role;
  if exists (select 1 from hr.notification where kind = 'payslip_published' and org_id = o1) then raise exception 'FAIL D1: payslip notice before approval'; end if;
  update hr.payroll_run set status = 'approved' where id = run;
  if (select count(*) from hr.notification where org_id = o1 and kind = 'payslip_published') <> 4 then
    raise exception 'FAIL D2: payslip notices - expected 4 (people with logins), got %', (select count(*) from hr.notification where org_id = o1 and kind = 'payslip_published'); end if;
  if exists (select 1 from hr.notification where org_id = o1 and kind = 'payslip_published' and (title ~ '[0-9]{4,}[0-9]' or body is not null)) then raise exception 'FAIL D2: amounts in a payslip notice'; end if;
  update hr.payroll_run set status = 'paid' where id = run;
  if (select count(*) from hr.notification where org_id = o1 and kind = 'payslip_published') <> 4 then raise exception 'FAIL D2: paid raised the notice again'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"none"}', false);
  if (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> (select total_gross from hr.payroll_run where id = run)
     or (pg_temp.row_of(j, 'Total') ->> 5)::numeric <> (select total_net from hr.payroll_run where id = run)
     or (pg_temp.row_of(j, 'Total') ->> 6)::numeric <> (select employer_cost_amount from hr.payroll_run where id = run) then
    raise exception 'FAIL D3: the report total does not match the payroll run %', pg_temp.row_of(j, 'Total'); end if;
  -- and against the run's own totals function (the register's source)
  j2 := hr.report(o1, 'payroll_cost', format('{"from_month":"%s","to_month":"%s","group_by":"none"}', to_char(date_trunc('month', t - interval '1 month'), 'YYYY-MM'), to_char(date_trunc('month', t - interval '1 month'), 'YYYY-MM'))::jsonb, false);
  if (pg_temp.row_of(j2, 'Total') ->> 3)::numeric is distinct from (select gross from hr.run_totals(run) where dimension = 'total')
     or (pg_temp.row_of(j2, 'Total') ->> 5)::numeric is distinct from (select net from hr.run_totals(run) where dimension = 'total') then
    raise exception 'FAIL D3: the report disagrees with hr.run_totals'; end if;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"department"}', false);
  if (pg_temp.row_of(j, 'Total') ->> 2)::int <> 6 then raise exception 'FAIL D3: people in total'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'rows') r where r ->> 1 = 'Admin') <> 1 then raise exception 'FAIL D4: payroll should see the Admin group'; end if;
  j := hr.report(o1, 'statutory', '{}', false);
  if (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> 3600 or (pg_temp.row_of(j, 'Total') ->> 5)::numeric <> 1300 then raise exception 'FAIL D5: statutory total %', pg_temp.row_of(j, 'Total'); end if;
  reset role;

  -- the owner: totals only, groups under three people folded so they cannot be found by subtraction
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"department"}', false);
  if exists (select 1 from jsonb_array_elements(j -> 'rows') r where r ->> 1 = 'Admin') then raise exception 'FAIL D6: the owner sees the two-person Admin group'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'rows') r where r ->> 1 = 'Physics and smaller groups') <> 1
     or (select (r ->> 2)::int from jsonb_array_elements(j -> 'rows') r where r ->> 1 = 'Physics and smaller groups') <> 6 then raise exception 'FAIL D6: the small group was not folded %', j -> 'rows'; end if;
  if (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> 260000 then raise exception 'FAIL D6: owner total'; end if;
  -- a filter that would narrow the cost to a few people is ignored for the owner
  j2 := hr.report(o1, 'payroll_cost', format('{"group_by":"department","department":"%s"}', dad)::jsonb, false);
  if j2 -> 'rows' is distinct from j -> 'rows' then raise exception 'FAIL D6: the owner narrowed the cost with a filter'; end if;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"none"}', false);
  if (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> 260000 or jsonb_array_length(j -> 'rows') <> 2 then raise exception 'FAIL D7: owner monthly totals %', j -> 'rows'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"department"}', false);
  if exists (select 1 from jsonb_array_elements(j -> 'rows') r where r ->> 1 = 'Admin') then raise exception 'FAIL D8: accounts sees the two-person group'; end if;
  reset role;

  -- two more approved months: one with only two people, one with three Physics people and one in Admin
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payroll_run (org_id, month, status) values (o1, date_trunc('month', t - interval '2 months')::date, 'draft') returning id into run2;
  insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, basis_days, paid_days, gross_pay, total_deduction, net_pay, employer_cost_amount)
  select o1, run2, x.e, date_trunc('month', t - interval '2 months')::date, jsonb_build_object('department', 'Physics', 'location', 'Main', 'category', 'teaching', 'employment_type', 'permanent'), 30, 30, 30, 30, x.g, 5000, x.g - 5000, 2000
  from (values (e1, 50000), (e2, 60000)) x(e, g);
  insert into hr.payroll_run (org_id, month, status) values (o1, date_trunc('month', t - interval '3 months')::date, 'draft') returning id into run3;
  insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, basis_days, paid_days, gross_pay, total_deduction, net_pay, employer_cost_amount)
  select o1, run3, x.e, date_trunc('month', t - interval '3 months')::date, jsonb_build_object('department', x.d, 'location', 'Main', 'category', 'teaching', 'employment_type', 'permanent'), 30, 30, 30, 30, x.g, 5000, x.g - 5000, 2000
  from (values (e1, 'Physics', 50000), (e2, 'Physics', 60000), (e7, 'Physics', 40000), (e3, 'Admin', 30000)) x(e, d, g);
  perform set_config('hr.payroll_calc', 'off', true);
  update hr.payroll_run set status = 'approved' where id in (run2, run3);

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"none"}', false);
  if (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> 260000 + 110000 + 180000 then raise exception 'FAIL D9: payroll total over three months %', pg_temp.row_of(j, 'Total'); end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"none"}', false);
  -- the two-person month is left out and so is its amount in the total: 260000 + 180000
  if (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> 440000 or jsonb_array_length(j -> 'rows') <> 3 then raise exception 'FAIL D9: owner total with a two-person month %', j -> 'rows'; end if;
  -- a range that includes the two-person month gives nothing to subtract
  j2 := hr.report(o1, 'payroll_cost', format('{"group_by":"none","from_month":"%s","to_month":"%s"}', to_char(date_trunc('month', t - interval '3 months'), 'YYYY-MM'), to_char(date_trunc('month', t - interval '2 months'), 'YYYY-MM'))::jsonb, false);
  if (pg_temp.row_of(j2, 'Total') ->> 3)::numeric <> 180000 then raise exception 'FAIL D9: a range with the two-person month leaks it %', j2 -> 'rows'; end if;
  -- by department: the one Admin person in the third month is folded inside that month
  j := hr.report(o1, 'payroll_cost', format('{"group_by":"department","from_month":"%s","to_month":"%s"}', to_char(date_trunc('month', t - interval '3 months'), 'YYYY-MM'), to_char(date_trunc('month', t - interval '3 months'), 'YYYY-MM'))::jsonb, false);
  if exists (select 1 from jsonb_array_elements(j -> 'rows') r where r ->> 1 = 'Admin')
     or (select (r ->> 2)::int from jsonb_array_elements(j -> 'rows') r where r ->> 1 = 'Physics and smaller groups') <> 4
     or (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> 180000 then raise exception 'FAIL D9: a one-person group is visible or the fold is wrong %', j -> 'rows'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{"group_by":"none"}', false);
  if (pg_temp.row_of(j, 'Total') ->> 3)::numeric <> 440000 then raise exception 'FAIL D9: accounts total'; end if;
  reset role;

  -- ============================================================ E. downloads are logged and formula-safe
  select count(*) into n0 from hr.access_event where org_id = o1 and kind = 'export';
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'headcount', '{"group_by":"department"}', true);
  reset role;
  if (select count(*) from hr.access_event where org_id = o1 and kind = 'export' and entity = 'report:headcount') <> 1 then raise exception 'FAIL E1: the download is not in the access log'; end if;
  if j ? 'rows' then raise exception 'FAIL E1: the download carries the rows twice'; end if;
  if (j ->> 'csv') not like '"Group","Headcount","Share of total %"' || E'\r\n' || '%' then raise exception 'FAIL E1: csv header %', left(j ->> 'csv', 80); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'faculty_qualifications', '{}', true);
  reset role;
  if (j ->> 'csv') !~ '"''=HYPERLINK' then raise exception 'FAIL E2: a name that starts with = is not made safe: %', left(j ->> 'csv', 300); end if;
  if (select count(*) from hr.access_event where org_id = o1 and kind = 'export') <> n0 + 2 then raise exception 'FAIL E2: each download should log once'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.report(o1, 'payroll_cost', '{}', true);
  reset role;
  if (select count(*) from hr.access_event where org_id = o1 and kind = 'export' and entity = 'report:payroll_cost') <> 1 then raise exception 'FAIL E3: the pay download is not logged'; end if;
  -- the log is readable by people who can see it, and shows no filters beyond what was asked
  if (select detail ->> 'rows' from hr.access_event where org_id = o1 and entity = 'report:payroll_cost' and kind = 'export' limit 1) is null then raise exception 'FAIL E3: row count not logged'; end if;

  -- ============================================================ F. dashboard
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.home_dashboard(o1);
  if (j ->> 'headcount')::int <> 8 or (j ->> 'joined_30')::int <> 1 or (j ->> 'left_30')::int <> 1 or (j ->> 'pending_approvals')::int <> 0
     or (j ->> 'probation_30')::int <> 2 or (j ->> 'docs_30')::int <> 1 or (j ->> 'docs_expired')::int <> 1 then raise exception 'FAIL F1: dashboard %', j; end if;
  if j -> 'latest_run' ->> 'status' <> 'paid' then raise exception 'FAIL F1: latest run state'; end if;
  if j::text ~* 'gross|net|salary|amount' then raise exception 'FAIL F1: pay figures on the dashboard'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.home_dashboard(o1);
  if j ? 'latest_run' then raise exception 'FAIL F2: HR Executive sees the payroll state'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.home_dashboard(o1);
  if j ? 'pending_approvals' or j ? 'docs_30' or (j ->> 'headcount')::int <> 8 then raise exception 'FAIL F3: the owner dashboard %', j; end if;
  reset role;

  -- ============================================================ G. interview notice
  insert into hr.opening (org_id, title) values (o1, 'Lecturer') returning id into opn;
  insert into hr.applicant (org_id, full_name, email, consent_at, consent_text) values (o1, 'Candidate Name', 'cand@example.org', now(), 'ok') returning id into apc;
  insert into hr.application (org_id, opening_id, applicant_id) values (o1, opn, apc) returning id into app;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  iv := hr.schedule_interview(app, 'interview', 'Round 1', now() + interval '2 days', 45, 'in_person', 'Room 4', array[e3]);
  reset role;
  if (select count(*) from hr.notification where org_id = o1 and user_id = uc and kind = 'interview_scheduled') <> 1 then raise exception 'FAIL G1: the panel member was not told'; end if;
  if exists (select 1 from hr.notification where kind = 'interview_scheduled' and (title || coalesce(body, '')) ilike '%Candidate%') then raise exception 'FAIL G1: the candidate''s name is in the notice'; end if;

  -- ============================================================ H. the nightly scan, twice
  select count(*) into n0 from hr.notification where org_id = o1;
  perform hr.notify_scan();
  select count(*) into n from hr.notification where org_id = o1;
  -- E4's passport (E4 + two HR logins) and E7's probation (two HR logins): 5 new
  if n - n0 <> 5 then raise exception 'FAIL H1: the scan should add 5 notices, added %', n - n0; end if;
  if (select count(*) from hr.notification where org_id = o1 and kind = 'document_expiring' and user_id = ud) <> 1 then raise exception 'FAIL H1: the employee was not told about their own document'; end if;
  if exists (select 1 from hr.notification where org_id = o1 and kind = 'document_expiring' and title ilike '%Fitness%') then raise exception 'FAIL H1: an already expired document was announced'; end if;
  perform hr.notify_scan();
  if (select count(*) from hr.notification where org_id = o1) <> n then raise exception 'FAIL H2: running the scan twice added notices'; end if;

  -- ============================================================ I. preferences, delivery switch, outbox
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.save_notification_prefs(o1, '[{"kind":"approval_pending","in_app":false,"email":true,"whatsapp":false}]'::jsonb);
  if (select count(*) from hr.my_notification_prefs(o1)) <> 6 then raise exception 'FAIL I1: preference list'; end if;
  n0 := (hr.my_bell(o1) ->> 'unread')::int;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e4, lt, mon + 7, mon + 7, 'Again') returning id into lr2;
  reset role;
  if (select count(*) from hr.notification where org_id = o1 and user_id = ub and kind = 'approval_pending') <> 2 then raise exception 'FAIL I2: second request not raised'; end if;
  if (select in_app from hr.notification where org_id = o1 and user_id = ub and kind = 'approval_pending' order by id desc limit 1) is not false then raise exception 'FAIL I2: preference not applied'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (hr.my_bell(o1) ->> 'unread')::int <> n0 then raise exception 'FAIL I2: a switched-off notice shows in the bell'; end if;
  reset role;
  if exists (select 1 from hr.outbox where org_id = o1) then raise exception 'FAIL I3: messages queued while delivery is off'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.notify_save(%L, ''log'', true, false)', o1)) is not true then raise exception 'FAIL I4: HR Executive changed the delivery switch'; end if;
  if pg_temp.denied(format('select * from hr.outbox_claim(%L, 10)', o1)) is not true then raise exception 'FAIL I4: HR Executive sent messages'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select * from hr.outbox_claim(%L, 10)', o1)) is not true then raise exception 'FAIL I5: sending worked while delivery is off'; end if;
  perform hr.notify_save(o1, 'log', true, false);
  if hr.notify_get(o1) ->> 'provider' <> 'log' then raise exception 'FAIL I5: provider not saved'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e4, lt, mon + 14, mon + 14, 'Third') returning id into lr3;
  if pg_temp.denied(format('select hr.notify_get(%L)', o1)) is not true then raise exception 'FAIL I6: an employee opened delivery settings'; end if;
  if pg_temp.denied('select count(*) from hr.outbox') is not true then raise exception 'FAIL I6: an employee can read the outbox table'; end if;
  reset role;
  -- ub wants email (address on file), not in-app; ua has no email on file, so only ub gets a queued message
  if (select count(*) from hr.outbox where org_id = o1 and status = 'queued' and channel = 'email' and user_id = ub) <> 1 then
    raise exception 'FAIL I7: expected one queued email, got %', (select count(*) from hr.outbox where org_id = o1); end if;
  if exists (select 1 from hr.outbox where org_id = o1 and channel = 'whatsapp') then raise exception 'FAIL I7: a WhatsApp message was queued with it switched off'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*), min(id) into n, nid from hr.outbox_claim(o1, 10);
  if n <> 1 then raise exception 'FAIL I8: claim returned % messages', n; end if;
  if hr.outbox_done_many(o1, format('[{"id":%s,"ok":true,"provider":"log","ref":"x"}]', nid)::jsonb) <> 1 then raise exception 'FAIL I8: batch result not recorded'; end if;
  j := hr.outbox_summary(o1);
  if (j -> 'counts' ->> 'sent')::int <> 1 then raise exception 'FAIL I8: summary %', j; end if;
  if (j -> 'recent' -> 0 ->> 'address') like '%exec@example.org%' then raise exception 'FAIL I8: the address is not masked'; end if;
  reset role;

  -- ============================================================ J. a broken notification table never fails the request
  alter table hr.notification rename to notification_hidden;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e4, lt, mon + 21, mon + 21, 'Fourth') returning id into lr4;
  alter table hr.notification_hidden rename to notification;
  if lr4 is null then raise exception 'FAIL J1: the request was lost'; end if;

  -- ============================================================ L. a few hundred people
  reset role;
  insert into hr.employee (org_id, code, full_name, department_id, location_id, staff_category, employment_type, date_of_joining)
  select o1, 'B' || g, 'Bulk Person ' || g, dp, loc, 'teaching', 'permanent', '2022-01-01' from generate_series(1, 300) g;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  w1 := clock_timestamp();
  j := hr.report(o1, 'attendance_trend', '{"months":6}', false);
  ms := extract(milliseconds from clock_timestamp() - w1);
  if jsonb_array_length(j -> 'rows') <> 6 then raise exception 'FAIL L1: trend rows'; end if;
  if ms > 6000 then raise exception 'FAIL L1: the 6-month trend took % ms for 310 people', round(ms); end if;
  raise notice 'TIMING trend %', round(ms);
  w1 := clock_timestamp();
  j := hr.report(o1, 'attendance', '{}', false);
  ms := extract(milliseconds from clock_timestamp() - w1);
  if ms > 4000 then raise exception 'FAIL L1: the monthly attendance report took % ms for 310 people', round(ms); end if;
  reset role;

  -- ============================================================ K. who to contact
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.who_to_contact(o1) where role = 'HR Head') <> 1 or (select count(*) from hr.who_to_contact(o1) where role = 'Payroll') <> 1 then raise exception 'FAIL K1: who to contact'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.who_to_contact(o1)) <> 0 then raise exception 'FAIL K2: another organisation reads our contacts'; end if;
  reset role;

  raise notice 'HR phase 7 self-test passed';
end $$;

rollback;
