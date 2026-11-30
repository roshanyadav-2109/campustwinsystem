-- Self-test for 0309 (payroll to accounting). python scripts/dry-run.py supabase/migrations/0309_hr_accounting_link.sql scripts/test-0309.sql
begin;
create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin execute p_sql; return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true; end $$;
grant execute on function pg_temp.denied(text) to public;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
grant execute on function pg_temp.as_user(uuid) to public;

do $$
declare uown uuid; uacc uuid; uother uuid; uprep uuid; o uuid; o2 uuid; run bigint; run2 bigint; j jsonb; e1 bigint; e2 bigint; s1 bigint; s2 bigint; c jsonb; x jsonb;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uacc from auth.users order by created_at limit 1 offset 1;
  select id into uother from auth.users order by created_at limit 1 offset 2;
  select id into uprep from auth.users order by created_at limit 1 offset 3;
  if uprep is null then raise exception 'SETUP: need four logins'; end if;
  insert into core.organisation (name, kind) values ('Sample — HR accounting', 'business') returning id into o;
  insert into core.organisation (name, kind) values ('Sample — HR accounting other', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uown, 'owner'), (o2, uother, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, uacc, 'accounts');
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values
    (o, 'A1', 'Asha One', '2024-01-01', 'permanent', 'active'), (o, 'A2', 'Bala Two', '2024-01-01', 'permanent', 'active');
  select id into e1 from hr.employee where org_id = o and code = 'A1'; select id into e2 from hr.employee where org_id = o and code = 'A2';
  insert into hr.payroll_run (org_id, month, status, prepared_by, calculated_by, approved_by, approved_at, employee_count, total_net)
    values (o, '2026-10-01', 'approved', uprep, uprep, uacc, now(), 2, 56500) returning id into run;
  insert into hr.payroll_run (org_id, month, status, prepared_by, employee_count) values (o, '2026-11-01', 'draft', uprep, 0) returning id into run2;
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, basis_days, paid_days, gross_pay, total_deduction, net_pay) values
    (o, run, e1, '2026-10-01', '{"code":"A1","name":"Asha One","department":"Sales","location":"Pune"}', 31, 31, 31, 31, 40000, 2500, 37500),
    (o, run, e2, '2026-10-01', '{"code":"A2","name":"Bala Two","department":"Ops","location":"Pune"}', 31, 31, 31, 31, 20000, 1000, 19000);
  select id into s1 from hr.payslip where run_id = run and employee_id = e1; select id into s2 from hr.payslip where run_id = run and employee_id = e2;
  insert into hr.payslip_line (org_id, payslip_id, code, label, kind, amount) values
    (o, s1, 'BASIC', 'Basic', 'earning', 30000), (o, s1, 'HRA', 'HRA', 'earning', 10000), (o, s1, 'PF_EE', 'PF', 'deduction', 1800),
    (o, s1, 'PT', 'PT', 'deduction', 200), (o, s1, 'TDS', 'TDS', 'deduction', 500), (o, s1, 'PF_ER', 'PF employer', 'employer', 1800),
    (o, s2, 'BASIC', 'Basic', 'earning', 20000), (o, s2, 'LOAN_EMI', 'Loan', 'deduction', 1000);
  perform set_config('hr.payroll_calc', 'off', true);

  -- who can see the journal: accounts yes, owner (totals only) no, another organisation no, a draft run no
  perform pg_temp.as_user(uown);
  if pg_temp.denied(format('select hr.acct_journal(%s, ''salary'')', run)) is not true then raise exception 'FAIL owner saw the journal'; end if;
  perform pg_temp.as_user(uother);
  if pg_temp.denied(format('select hr.acct_journal(%s, ''salary'')', run)) is not true then raise exception 'FAIL other org saw the journal'; end if;
  if pg_temp.denied(format('select hr.acct_get(%L)', o)) is not true then raise exception 'FAIL other org saw settings'; end if;
  perform pg_temp.as_user(uacc);
  if pg_temp.denied(format('select hr.acct_journal(%s, ''salary'')', run2)) is not true then raise exception 'FAIL draft run journal'; end if;
  if pg_temp.denied(format('select hr.acct_journal(%s, ''payment'')', run)) is not true then raise exception 'FAIL payment entry before paid'; end if;

  -- balanced, defaults when nothing is mapped
  j := hr.acct_journal(run, 'salary');
  if (j ->> 'debit')::numeric <> 61800 or (j ->> 'credit')::numeric <> 61800 or (j ->> 'balanced')::boolean is not true then raise exception 'FAIL not balanced %', j; end if;
  if (j ->> 'reconciles')::boolean is not true then raise exception 'FAIL does not reconcile with payroll %', j; end if;
  if j ->> 'date' <> '2026-10-31' then raise exception 'FAIL voucher date %', j ->> 'date'; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'lines') l where l ->> 'ledger' = 'PF Payable' and (l ->> 'amount')::numeric = 3600 and l ->> 'side' = 'Cr') then raise exception 'FAIL PF payable should join employee and employer %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'lines') l where l ->> 'ledger' = 'Salary Payable' and (l ->> 'amount')::numeric = 56500) then raise exception 'FAIL net payable %', j; end if;

  -- mapping by department, cost centre by department
  perform hr.acct_save(o, 'tally', 'Journal', 'Sample Co', 'department', true, true, jsonb_build_array(
    jsonb_build_object('key', 'expense:dept:Sales', 'ledger', 'Sales Salaries'), jsonb_build_object('key', 'expense:default', 'ledger', 'Salaries - Others'),
    jsonb_build_object('key', 'payable:PF_EE', 'ledger', 'EPF Payable'), jsonb_build_object('key', 'net_payable', 'ledger', 'Net Salary Payable'),
    jsonb_build_object('key', 'bank', 'ledger', 'HDFC Current')));
  j := hr.acct_journal(run, 'salary');
  if (j ->> 'balanced')::boolean is not true then raise exception 'FAIL not balanced after mapping %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'lines') l where l ->> 'ledger' = 'Sales Salaries' and l ->> 'cc' = 'Sales' and (l ->> 'amount')::numeric = 40000) then raise exception 'FAIL Sales expense %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'lines') l where l ->> 'ledger' = 'Salaries - Others' and l ->> 'cc' = 'Ops' and (l ->> 'amount')::numeric = 20000) then raise exception 'FAIL Ops expense %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'lines') l where l ->> 'ledger' = 'Net Salary Payable') then raise exception 'FAIL net mapped %', j; end if;
  if pg_temp.denied(format('select hr.acct_save(%L, ''tally'', ''Journal'', null, ''none'', true, false, %L::jsonb)', o, '[{"key":"payable:x y","ledger":"A"}]')) is not true then raise exception 'FAIL bad key accepted'; end if;
  if pg_temp.denied(format('select hr.acct_save(%L, ''quickbooks'', ''Journal'', null, ''none'', true, false, ''[]'')', o)) is not true then raise exception 'FAIL unknown target accepted'; end if;
  perform pg_temp.as_user(uown);
  if pg_temp.denied(format('select hr.acct_save(%L, ''csv'', ''Journal'', null, ''none'', true, false, ''[]'')', o)) is not true then raise exception 'FAIL owner changed settings'; end if;

  -- payment journal after the run is paid
  reset role;
  update hr.payroll_run set status = 'paid', paid_by = uacc, paid_at = now() where id = run;
  perform pg_temp.as_user(uacc);
  j := hr.acct_journal(run, 'payment');
  if (j ->> 'debit')::numeric <> 56500 or (j ->> 'credit')::numeric <> 56500 or not exists (select 1 from jsonb_array_elements(j -> 'lines') l where l ->> 'ledger' = 'HDFC Current' and l ->> 'side' = 'Cr') then raise exception 'FAIL payment journal %', j; end if;

  -- files are logged
  perform hr.acct_note_export(run, 'salary', 'tally'); perform hr.acct_note_export(run, 'salary', 'tally');
  reset role;
  if (select attempts from hr.acct_post where run_id = run and kind = 'salary' and target = 'tally') <> 2 then raise exception 'FAIL export count'; end if;

  -- Zoho: needs a connection; one post per run; the tokens are never shown
  perform pg_temp.as_user(uacc);
  if pg_temp.denied(format('select hr.acct_zoho_claim(%s, ''salary'')', run)) is not true then raise exception 'FAIL claim without a connection'; end if;
  reset role;
  perform hr.acct_svc_zoho_store(o, 'REFRESHTOKEN-ABCD', 'ACCESSTOKEN-1', now() + interval '1 hour', 'in', '60000001', 'Sample Books');
  perform pg_temp.as_user(uacc);
  c := hr.acct_zoho_claim(run, 'salary');
  if c ->> 'state' <> 'claimed' then raise exception 'FAIL claim %', c; end if;
  if hr.acct_get(o)::text like '%REFRESHTOKEN%' or hr.acct_get(o) -> 'zoho' ->> 'hint' <> 'ABCD' then raise exception 'FAIL token shown'; end if;
  if (hr.acct_zoho_claim(run, 'salary') ->> 'state') <> 'busy' then raise exception 'FAIL second claim should be busy'; end if;
  if pg_temp.denied(format('select hr.acct_svc_zoho_creds(%L)', o)) is not true then raise exception 'FAIL creds callable by a user'; end if;
  if pg_temp.denied(format('select hr.acct_svc_finish(%s, true, ''1'', null)', (c ->> 'post_id')::bigint)) is not true then raise exception 'FAIL finish callable by a user'; end if;
  reset role;
  if hr.acct_svc_zoho_creds(o) -> 'secrets' ->> 'refresh' <> 'REFRESHTOKEN-ABCD' then raise exception 'FAIL service creds'; end if;
  perform hr.acct_svc_finish((c ->> 'post_id')::bigint, true, '460000000038001', null);
  perform pg_temp.as_user(uacc);
  x := hr.acct_zoho_claim(run, 'salary');
  if x ->> 'state' <> 'posted' or x ->> 'external_id' <> '460000000038001' then raise exception 'FAIL idempotent re-post %', x; end if;
  if pg_temp.denied(format('select hr.acct_zoho_disconnect(%L)', o)) is not true then raise exception 'FAIL accounts disconnected'; end if;
  perform pg_temp.as_user(uown);
  perform hr.acct_zoho_disconnect(o);
  reset role;
  if exists (select 1 from vault.secrets where name like 'hr-acct:' || o::text || ':%') then raise exception 'FAIL secrets remain'; end if;

  delete from vault.secrets where name like 'hr-acct:' || o::text || ':%';
  delete from core.organisation where id in (o, o2);
end $$;
rollback;
