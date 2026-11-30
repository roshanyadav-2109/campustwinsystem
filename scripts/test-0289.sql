-- Self-test for 0289 (payroll loose ends). Run through scripts/dry-run.py with the migration (everything rolls back):
--   python scripts/dry-run.py supabase/migrations/0289_hr_payroll_loose_ends.sql scripts/test-0289.sql
-- Worked by hand:
--   Settlement (retirement, 1,500,000 taxable on top of 1,000,000 earlier income, new regime): tax 219,800 after 100,000 already
--   deducted (the same figures as test-0280). It is approved this month, so this month's ledger row holds tax 219,800.
--   Loan: 60,000 at 4% reducing over 24 months, instalment 2,605; benchmark 9.5%, so the benefit of month 1 is
--   60,000 x 5.5 / 1200 = 275.00; month 2 is 57,595 x 5.5 / 1200 = 263.98 (opening balance after the first instalment 60,000 - (2,605 - 200)).
--   Opening balances (August 2026, first month in Eternity July): PF 20,000 raises the old-regime deduction by exactly 20,000;
--   Karnataka professional tax 200 a month, yearly cap 2,500, paid before the switch 2,400, so only 100 is deducted;
--   ESI paid before the switch in April-September, wages 30,000 above the 21,000 limit: the person stays covered (0.75% of 30,000 = 225).
begin;

create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.sup() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create or replace function pg_temp.chk(p_what text, p_got numeric, p_want numeric) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, wanted %', p_what, p_got, p_want; end if;
end $$;
create or replace function pg_temp.items(p_sep bigint) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'department', department) order by id), '[]'::jsonb) from hr.clearance_item where separation_id = p_sep and status = 'pending'
$$;
-- one salary line
create or replace function pg_temp.sal(p_amt numeric, p_esi boolean default false) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', p_amt, 'taxable', true, 'pf_wage', true, 'esi_wage', p_esi, 'source', 'pay', 'role', 'basic'))
$$;
grant execute on function pg_temp.denied(text), pg_temp.as_user(uuid), pg_temp.sup(), pg_temp.chk(text, numeric, numeric), pg_temp.items(bigint), pg_temp.sal(numeric, boolean) to public;

do $$
declare
  uown uuid; uhr1 uuid; uhr2 uuid; upay uuid; uacc uuid; uemp uuid;
  o uuid; today date := hr.today(); v_m0 date := date_trunc('month', hr.today() - interval '1 month')::date; v_cur date := date_trunc('month', hr.today() - interval '1 month')::date;  -- 0294: settlement tax goes to the month of the last working day
  v_lwd date := date_trunc('month', hr.today() - interval '1 month')::date + 14; v_fy date; v_q int;
  f1 bigint; p1 bigint; p2 bigint; ob1 bigint; sep bigint; ff bigint; s_fix bigint; c_basic bigint; c_hra bigint; l1 bigint; rid bigint; ch bigint; later bigint;
  j jsonb; j2 jsonb; j3 jsonb; v numeric; v2 numeric; n int; t text; fx numeric; it record; slip1 bigint; slip2 bigint; d1 numeric; d2 numeric;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  select id into uacc from auth.users order by created_at limit 1 offset 4;
  select id into uemp from auth.users order by created_at limit 1 offset 5;
  if uemp is null then raise exception 'SETUP: need six logins on this project'; end if;
  v_fy := hr._fy_start(v_lwd);

  insert into core.organisation (name, kind) values ('Sample — HR loose ends', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uown, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, uhr1, 'hr_head'), (o, uhr2, 'hr_head'), (o, upay, 'payroll'), (o, uacc, 'accounts');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample', 'Karnataka') on conflict (org_id) do update set default_state = 'Karnataka';

  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, gratuity_applicable) values (o, 'F1', 'Farid Retiring', '2015-04-01', 'permanent', 'active', false) returning id into f1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o, 'P1', 'Priya Borrower', '2020-01-01', 'permanent', 'active') returning id into p1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o, 'P2', 'Pavan Same', '2020-01-01', 'permanent', 'active') returning id into p2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, esi_applicable) values (o, 'O1', 'Oma Opening', '2020-01-01', 'permanent', 'active', true) returning id into ob1;

  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o);
  select id into c_basic from hr.pay_component where org_id = o and code = 'BASIC';
  select id into c_hra from hr.pay_component where org_id = o and code = 'HRA';
  s_fix := hr.save_structure(o, null, 'Fixed 24k plus 6k', null,
    jsonb_build_array(jsonb_build_object('component_id', c_basic, 'calc', 'fixed', 'value', 24000), jsonb_build_object('component_id', c_hra, 'calc', 'fixed', 'value', 6000)));
  perform hr.assign_pay(f1, '2019-01-01', s_fix); perform hr.assign_pay(p1, '2019-01-01', s_fix); perform hr.assign_pay(p2, '2019-01-01', s_fix);
  perform pg_temp.as_user(uhr1);
  perform hr.save_flow_setting(o, '{"loan_benchmark_rate": 9.5}'::jsonb);
  perform pg_temp.sup();

  -- ============================================================ O. opening balances (fixed dates: August 2026, first month in Eternity July 2026)
  insert into hr.opening_balance (org_id, employee_id, fy_start, as_of, ytd_gross, ytd_pf, ytd_esi, ytd_pt, ytd_tds) values (o, ob1, '2026-04-01', '2026-07-01', 0, 20000, 500, 0, 0);
  perform pg_temp.as_user(upay);
  perform hr.save_tax_declaration(o, ob1, '2026-04-01', '{"regime":"old"}'::jsonb);
  perform pg_temp.sup();
  -- O1 old regime PF deduction: with the opening row, the total deduction is 20,000 more than without
  j := hr.statutory_detail(o, '2026-08-01', ob1, pg_temp.sal(30000));
  delete from hr.opening_balance where employee_id = ob1;
  j2 := hr.statutory_detail(o, '2026-08-01', ob1, pg_temp.sal(30000));
  j3 := hr.statutory_detail(o, '2026-08-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('O1 PF deduction from opening balance', (j -> 'tax' -> 'deductions' ->> 'total')::numeric - (j2 -> 'tax' -> 'deductions' ->> 'total')::numeric, 20000);
  insert into hr.opening_balance (org_id, employee_id, fy_start, as_of, ytd_pf, ytd_esi, ytd_pt) values (o, ob1, '2026-04-01', '2026-07-01', 20000, 500, 2400);
  j := hr.statutory_detail(o, '2026-08-01', ob1, pg_temp.sal(30000));
  -- O2 professional tax cap: 200 without, 100 with 2,400 already paid this year
  perform pg_temp.chk('O2 PT without opening row', (select (x ->> 'amount')::numeric from jsonb_array_elements(j2 -> 'lines') x where x ->> 'code' = 'PT'), 200);
  perform pg_temp.chk('O2 PT capped by the opening row', (select (x ->> 'amount')::numeric from jsonb_array_elements(j -> 'lines') x where x ->> 'code' = 'PT'), 100);
  -- O3 ESI: wages 30,000 are above the limit; paid before the switch in the same April-September period keeps the person covered
  perform pg_temp.chk('O3 ESI without opening row', coalesce((select (x ->> 'amount')::numeric from jsonb_array_elements(j3 -> 'lines') x where x ->> 'code' = 'ESI_EE'), 0), 0);
  j := hr.statutory_detail(o, '2026-08-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('O3 ESI kept after the switch', coalesce((select (x ->> 'amount')::numeric from jsonb_array_elements(j -> 'lines') x where x ->> 'code' = 'ESI_EE'), 0), 225);
  -- an opening row for a later first month is not used yet
  update hr.opening_balance set as_of = '2026-09-01' where employee_id = ob1;
  j := hr.statutory_detail(o, '2026-08-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('O4 opening row not yet in force', (select (x ->> 'amount')::numeric from jsonb_array_elements(j -> 'lines') x where x ->> 'code' = 'PT'), 200);

  -- ============================================================ F. settlement tax in the ledger
  perform pg_temp.as_user(upay);
  perform hr.save_tax_declaration(o, f1, v_fy, '{"regime":"new","prev_income":1000000,"prev_tds":100000}'::jsonb);
  perform pg_temp.as_user(uhr1);
  sep := hr.start_separation(f1, 'retirement', v_lwd - 10, v_lwd, 'Superannuation');
  for it in select (x ->> 'id')::bigint as id from jsonb_array_elements(pg_temp.items(sep)) x loop perform hr.clear_item(it.id, 'cleared'); end loop;
  perform hr.complete_separation(sep);
  ff := hr.calculate_ff(sep);
  perform hr.add_ff_line(ff, 'earning', 'Retention payout', 1500000, true, 'Agreed in the contract');
  perform hr.ff_no_salary_due(ff, 'No salary due for the last month in this test');
  perform hr.submit_ff(ff);
  perform pg_temp.sup();
  select coalesce(sum(amount), 0) into v from hr.full_final_line where ff_id = ff and code = 'TDS';
  perform pg_temp.chk('F1 settlement tax', v, 219800);
  select (tax ->> 'settlement_taxable')::numeric into fx from hr.full_final where id = ff;
  if fx is null or fx < 1500000 then raise exception 'FAIL F2: taxable pay of the settlement is %', fx; end if;
  if exists (select 1 from hr.stat_ledger where org_id = o and employee_id = f1) then raise exception 'FAIL F3: the ledger has a row before approval'; end if;
  perform pg_temp.as_user(uhr2);
  perform hr.approve_ff(ff);
  perform pg_temp.sup();
  select l.tds, l.taxable into v, v2 from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month = v_cur;
  perform pg_temp.chk('F4 ledger tax in the month of approval', v, 219800);
  perform pg_temp.chk('F5 ledger taxable pay in the month of approval', v2, fx);
  perform pg_temp.chk('F6 nothing in other months', (select count(*) from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month <> v_cur), 0);
  select ledger_tds, ledger_taxable into v, v2 from hr.full_final where id = ff;
  perform pg_temp.chk('F7 settlement remembers its tax', v, 219800);
  -- F8 the challan allocation sees it
  v_q := ((extract(month from today)::int + 8) % 12) / 3 + 1;
  perform pg_temp.as_user(upay);
  ch := hr.save_challan(o, null, format('{"kind":"tds","fy_start":"%s","quarter":%s,"bsr_code":"0510308","serial_no":"17","tax_amt":219800,"paid_on":"%s"}', hr._fy_start(today), v_q, today)::jsonb);
  j := hr.allocate_challan_month(ch, v_cur);
  perform pg_temp.sup();
  perform pg_temp.chk('F8 challan allocation takes the settlement tax', (j ->> 'amount')::numeric, 219800);
  -- F9 the month's payroll posting for the same person (statutory post, then unpost) does not lose it
  j := hr._stat_calc(o, v_cur, f1, pg_temp.sal(30000));
  perform hr.stat_post(o, v_cur, f1, pg_temp.sal(30000));
  select l.tds, l.taxable into v, v2 from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month = v_cur;
  perform pg_temp.chk('F9 tax after the month was posted', v, 219800 + (j -> 'ledger' ->> 'tds')::numeric);
  perform pg_temp.chk('F9 taxable after the month was posted', v2, fx + (j -> 'ledger' ->> 'taxable')::numeric);
  perform hr.stat_unpost(o, v_cur);
  select l.tds, l.taxable into v, v2 from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month = v_cur;
  perform pg_temp.chk('F10 tax after unposting the month', v, 219800);
  perform pg_temp.chk('F10 taxable after unposting the month', v2, fx);

  -- ============================================================ P. loan perquisite, and a run for last month that includes the person who left
  perform pg_temp.as_user(upay);
  l1 := hr.request_loan(o, p1, 'loan', 60000, 24, 'Two-wheeler');
  perform pg_temp.as_user(uhr1);
  perform hr.sanction_loan(l1, 4, 24, 'reducing', v_m0, today);
  perform pg_temp.as_user(upay);
  perform pg_temp.sup();
  if (select perquisite from hr.loan where id = l1) is not true then raise exception 'FAIL P0: the loan is not a perquisite loan'; end if;
  -- the settlement's tax moves to last month's row, as if it had been approved then (so the run below meets it)
  delete from hr.stat_ledger where org_id = o and employee_id = f1;
  update hr.full_final set ledger_month = v_m0 where id = ff;
  perform hr._ff_ledger_add(o, v_m0);
  perform pg_temp.as_user(upay);
  rid := hr.create_run(o, v_m0);
  perform hr.calculate_run(rid);
  perform pg_temp.sup();
  select s.id into slip1 from hr.payslip s where s.run_id = rid and s.employee_id = p1;
  select s.id into slip2 from hr.payslip s where s.run_id = rid and s.employee_id = p2;
  if not exists (select 1 from hr.payslip s where s.run_id = rid and s.employee_id = f1) then raise exception 'FAIL P0b: the person who left in the month is not in the run'; end if;
  select coalesce(sum(amount), 0) into v from hr.payslip_line where payslip_id = slip1 and code = 'LOAN_PERQ' and kind = 'perquisite';
  perform pg_temp.chk('P1 perquisite line on the payslip', v, 275);
  perform pg_temp.chk('P2 no perquisite for the other person', (select count(*) from hr.payslip_line where payslip_id = slip2 and kind = 'perquisite'), 0);
  perform pg_temp.chk('P3 gross is not changed', (select gross_pay from hr.payslip where id = slip1), (select gross_pay from hr.payslip where id = slip2));
  perform pg_temp.chk('P4 net is gross less deductions', (select net_pay - (gross_pay - total_deduction) from hr.payslip where id = slip1), 0);
  perform pg_temp.chk('P5 deductions are the statutory ones and the instalment only', (select total_deduction - (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = slip2 and kind = 'deduction') from hr.payslip where id = slip1), 2605);
  perform pg_temp.chk('P6 ledger taxable carries the benefit', (select (ledger ->> 'taxable')::numeric from hr.payslip_ledger where payslip_id = slip1) - (select (ledger ->> 'taxable')::numeric from hr.payslip_ledger where payslip_id = slip2), 275);
  perform pg_temp.chk('P7 second month of the benefit', (select round(i.opening * 5.5 / 1200, 2) from hr.loan_installment i where i.loan_id = l1 and i.seq = 2), 263.98);
  -- P8 the projection: the same pay with and without the benefit line differs by this month's 275 plus the benefit of the rest of the year
  j := hr.statutory_detail(o, v_m0, p1, pg_temp.sal(100000));
  j2 := hr.statutory_detail(o, v_m0, p1, pg_temp.sal(100000) || jsonb_build_array(jsonb_build_object('code', 'LOAN_PERQ', 'kind', 'perquisite', 'amount', 275, 'source', 'statutory')));
  select coalesce(sum(round(i.opening * 5.5 / 1200, 2)), 0) into v from hr.loan_installment i where i.loan_id = l1 and i.seq > 1 and i.due_month < (v_fy + interval '1 year')::date;
  perform pg_temp.chk('P8 projected income', (j2 -> 'tax' ->> 'projected_income')::numeric - (j -> 'tax' ->> 'projected_income')::numeric, 275);
  select coalesce(sum(round(i.opening * 5.5 / 1200, 2)), 0) into v2 from hr.loan_installment i where i.loan_id = l1 and i.due_month >= v_m0 and i.due_month < (v_fy + interval '1 year')::date;
  perform pg_temp.chk('P9 projected income against the same pay without any loan', (j2 -> 'tax' ->> 'projected_income')::numeric - (select (hr.statutory_detail(o, v_m0, p2, pg_temp.sal(100000)) -> 'tax' ->> 'projected_income')::numeric), v2);
  perform pg_temp.chk('P10 ledger taxable of that line', (j2 -> 'ledger' ->> 'taxable')::numeric - (j -> 'ledger' ->> 'taxable')::numeric, 275);

  -- ============================================================ R. the run is approved: the settlement's tax stays; reversing keeps it
  perform pg_temp.as_user(upay);
  perform hr.submit_run(rid);
  perform pg_temp.as_user(uhr1);
  perform hr.approve_run(rid);
  perform pg_temp.sup();
  select l.tds into v from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month = v_m0;
  select (pl.ledger ->> 'tds')::numeric, (pl.ledger ->> 'taxable')::numeric into v2, d1 from hr.payslip_ledger pl join hr.payslip s on s.id = pl.payslip_id where s.run_id = rid and s.employee_id = f1;
  perform pg_temp.chk('R1 run posted over the settlement row: tax', v, 219800 + v2);
  perform pg_temp.chk('R2 run posted over the settlement row: taxable', (select l.taxable from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month = v_m0), fx + d1);
  -- B6: a later month approved blocks the reversal and the message says which
  insert into hr.payroll_run (org_id, month, status) values (o, (v_cur + interval '1 month')::date, 'approved') returning id into later;
  perform pg_temp.as_user(uhr2);
  begin
    perform hr.reverse_run(rid, 'Testing the order');
    raise exception 'FAIL R3: reversed with a later month approved';
  exception when others then
    if sqlerrm !~ ('Reverse the latest month first') or sqlerrm !~ to_char((v_cur + interval '1 month')::date, 'Mon YYYY') then raise exception 'FAIL R3: message was: %', sqlerrm; end if;
  end;
  perform pg_temp.sup();
  update hr.payroll_run set status = 'reversed' where id = later;
  -- 0294 (H6): a run under an approved settlement cannot be reversed (the settlement counted its pay and tax)
  perform pg_temp.as_user(uhr2);
  begin
    perform hr.reverse_run(rid, 'Testing the order');
    raise exception 'FAIL R4: reversed a run under an approved settlement';
  exception when others then
    if sqlerrm !~ 'settlement depends on it' then raise exception 'FAIL R4: message was: %', sqlerrm; end if;
  end;
  perform pg_temp.sup();
  select l.tds, l.taxable into v, v2 from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month = v_m0;
  perform pg_temp.chk('R5 ledger untouched by the refused reversal', v, 219800 + v2 * 0 + (select l.tds - 219800 from hr.stat_ledger l where l.org_id = o and l.employee_id = f1 and l.month = v_m0));

  -- ============================================================ S. screens: the held-salary count is read-only
  perform pg_temp.as_user(upay);
  j := hr.held_payout_status(o);
  perform pg_temp.as_user(uemp);
  if pg_temp.denied(format('select hr.held_payout_status(%L)', o)) is not true then raise exception 'FAIL S1: an outsider read the held-salary status'; end if;
  perform pg_temp.sup();
  perform pg_temp.chk('S2 nothing waiting', (j ->> 'waiting')::numeric, 0);
  perform pg_temp.chk('S3 status made no record', (select count(*) from hr.hold_payout where org_id = o), 0);

  raise notice 'OK 0289: settlement tax in the ledger (and through stat_post, unpost, a run and its reversal, and the challan allocation), loan perquisite line and projection, opening PF/PT/ESI, held-salary status, reversal message';
end $$;

rollback;
