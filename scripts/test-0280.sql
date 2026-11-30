-- Eternity HR phase 5 self-test (migration 0280): claims, loans, exits, full and final settlement,
-- statutory options and tax-declaration guards, former-employee access.
-- Every expected rupee is a literal worked by hand (the loan table was also worked out in Python with half-up
-- rounding), not read back from the functions under test. Dates are relative to today where the rules depend
-- on today; the last working day is the 15th of last month and the date of joining is set so that service is
-- exactly 7 years 6 months 15 days (8 years counted for gratuity).
--
-- Settlement A (resignation, E01), worked by hand:
--   earnings   leave encashment 18.5 days x (24,000 basic / 30) = 18.5 x 800 ........ 14,800
--              gratuity 24,000 x 15/26 x 8 years = 110,769.23 .......................  110,769
--              claims 1,200 + 800 + 500 ............................................  2,500
--              pending salary entered by hand ......................................  18,000   total 146,069
--   deductions notice 14 days short x (30,000 / 30) = 14,000, loan balance 8,000 (four instalments of 2,000 to
--              come, the first one recovered by payroll), clearance recovery 5,000 ..  27,000; tax 0 (income
--              33,300 is below the standard deduction)
--   net        119,069
-- Settlement B (retirement, E02): 1,500,000 taxable on top of 1,000,000 earlier income (new regime):
--   2,500,000 - 75,000 = 2,425,000; tax 20,000 + 40,000 + 60,000 + 80,000 + 100,000 + 7,500 = 307,500;
--   cess 4% 12,300 -> 319,800; less 100,000 already deducted -> TDS 219,800; net 1,280,200.
-- Loan: 100,000 at 12% reducing over 12 months: instalment 8,885; rows 1, 2 and 12 checked; the last is 8,884.
-- Run through scripts/dry-run.py with the migration (it rolls back).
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
create or replace function pg_temp.sup() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
grant execute on function pg_temp.denied(text), pg_temp.as_user(uuid), pg_temp.sup() to public;

-- the sum of a settlement's lines with one code
create or replace function pg_temp.ffl(p_ff bigint, p_code text) returns numeric language sql as $$
  select coalesce(sum(amount), 0) from hr.full_final_line where ff_id = p_ff and code = p_code
$$;
grant execute on function pg_temp.ffl(bigint, text) to public;
-- the pending clearance items of a separation (read as the owner, so a signed-in test user can act on them)
create or replace function pg_temp.items(p_sep bigint) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'department', department) order by id), '[]'::jsonb) from hr.clearance_item where separation_id = p_sep and status = 'pending'
$$;
grant execute on function pg_temp.items(bigint) to public;

do $$
declare
  uown uuid; uhr1 uuid; uhr2 uuid; upay uuid; uacc uuid; uemp uuid; uexec uuid; uoth uuid;
  o1 uuid; o2 uuid; o3 uuid; p1 bigint; p2 bigint; e07 bigint; e08 bigint; sep_g bigint; sep_h bigint; today date := hr.today();
  v_m0 date := date_trunc('month', hr.today() - interval '1 month')::date;
  v_lwd date; v_doj date; v_fy date;
  e01 bigint; m01 bigint; e02 bigint; e03 bigint; e04 bigint; e05 bigint; e06 bigint;
  t_trav bigint; t_meal bigint; t_phone bigint; t_tax bigint; t_cap bigint; lt_el bigint; lt_cl bigint;
  c1 bigint; c1b bigint; c2 bigint; c3 bigint; c4 bigint; cm bigint; cx bigint; c_p1 bigint; c_p2 bigint;
  s_fix bigint; c_basic bigint; c_hra bigint;
  l1 bigint; l2 bigint; l3 bigint; l4 bigint; l5 bigint; j jsonb; n int; v numeric; t text; k bigint;
  sep_a bigint; sep_b bigint; sep_c bigint; sep_e bigint; sep_f bigint; ff_a bigint; ff_b bigint; ff_c bigint;
  rid bigint; rid2 bigint; slip bigint; it record; d text; d2 text;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  select id into uacc from auth.users order by created_at limit 1 offset 4;
  select id into uemp from auth.users order by created_at limit 1 offset 5;
  select id into uexec from auth.users order by created_at limit 1 offset 6;
  select id into uoth from auth.users order by created_at limit 1 offset 7;
  if uoth is null then raise exception 'SETUP: need eight logins on this project'; end if;

  v_lwd := v_m0 + 14;
  v_doj := ((v_lwd + 1)::timestamp - interval '7 years 6 months 15 days')::date;
  v_fy := hr._fy_start(v_lwd);

  insert into core.organisation (name, kind) values ('Sample — HR claims one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR claims two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uown, 'owner'), (o2, uoth, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, uhr1, 'hr_head'), (o1, uhr2, 'hr_head'), (o1, upay, 'payroll'),
    (o1, uacc, 'accounts'), (o1, uexec, 'hr_exec');

  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, user_id, notice_days) values
    (o1, 'E01', 'Asha One', v_doj, 'permanent', 'active', uemp, 90) returning id into e01;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, user_id) values
    (o1, 'M01', 'Manoj Manager', '2020-01-01', 'permanent', 'active', uacc) returning id into m01;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, gratuity_applicable) values
    (o1, 'E02', 'Bala Two', '2015-04-01', 'permanent', 'active', false) returning id into e02;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values
    (o1, 'E03', 'Chitra Three', '2023-01-01', 'permanent', 'active') returning id into e03;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values
    (o1, 'E04', 'Dev Four', '2022-01-01', 'permanent', 'active') returning id into e04;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values
    (o1, 'E05', 'Esha Five', '2022-01-01', 'permanent', 'active') returning id into e05;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values
    (o1, 'E06', 'Farid Six', '2022-01-01', 'permanent', 'active') returning id into e06;
  -- a fixed-term person with exactly 2 years 3 months of service, and a person who holds a role and will leave
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values
    (o1, 'E07', 'Gauri Seven', ((v_lwd + 1)::timestamp - interval '2 years 3 months')::date, 'contract', 'active') returning id into e07;
  insert into hr.employee_stat (org_id, employee_id, fixed_term, fixed_term_end) values (o1, e07, true, v_lwd);
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, user_id) values
    (o1, 'E08', 'Hari Eight', '2022-01-01', 'permanent', 'active', uexec) returning id into e08;
  update hr.employee set manager_id = m01 where id = e01;

  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, encashable) values (o1, 'EL', 'Earned leave', 30, true, true) returning id into lt_el;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, encashable) values (o1, 'CL', 'Casual leave', 12, true, false) returning id into lt_cl;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note) values
    (o1, e01, lt_el, extract(year from v_lwd)::int, 18.5, 'adjustment', 'Balance'),
    (o1, e01, lt_cl, extract(year from v_lwd)::int, 10, 'adjustment', 'Balance');

  -- ============================================================ A. setup
  perform pg_temp.as_user(uhr1);
  perform hr.save_flow_setting(o1, '{"claim_review_above": 1000, "loan_benchmark_rate": 9}'::jsonb);
  t_trav := hr.save_claim_type(o1, '{"code":"TRAVEL","name":"Travel"}'::jsonb);
  t_meal := hr.save_claim_type(o1, '{"code":"MEALS","name":"Meals","limit_per_claim":500,"receipt_above":300}'::jsonb);
  t_phone := hr.save_claim_type(o1, '{"code":"PHONE","name":"Phone","limit_per_month":2000,"needs_receipt":false}'::jsonb);
  t_tax := hr.save_claim_type(o1, '{"code":"TAXED","name":"Taxable allowance","needs_receipt":false,"taxable":true}'::jsonb);
  t_cap := hr.save_claim_type(o1, '{"code":"CAP","name":"Capped","limit_per_year":5000,"needs_receipt":false}'::jsonb);
  perform pg_temp.as_user(uemp);
  if pg_temp.denied(format($f$select hr.save_claim_type(%L, '{"code":"X1","name":"Mine"}'::jsonb)$f$, o1)) is not true then raise exception 'FAIL A1: an employee set up a claim type'; end if;
  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o1);
  select id into c_basic from hr.pay_component where org_id = o1 and code = 'BASIC';
  select id into c_hra from hr.pay_component where org_id = o1 and code = 'HRA';
  s_fix := hr.save_structure(o1, null, 'Fixed 24k plus 6k', null,
    jsonb_build_array(jsonb_build_object('component_id', c_basic, 'calc', 'fixed', 'value', 24000), jsonb_build_object('component_id', c_hra, 'calc', 'fixed', 'value', 6000)));
  perform hr.assign_pay(e01, '2019-01-01', s_fix); perform hr.assign_pay(e02, '2019-01-01', s_fix);
  perform hr.assign_pay(e03, '2019-01-01', s_fix); perform hr.assign_pay(e04, '2019-01-01', s_fix);
  perform pg_temp.sup();

  -- ============================================================ B. claims
  perform pg_temp.as_user(uemp);
  -- limits and receipts
  if pg_temp.denied(format($f$select hr.save_claim(%L, null, 'Bad receipt', jsonb_build_array(jsonb_build_object('type_id', %s, 'spent_on', %L, 'description', 'Taxi', 'amount', 100, 'receipt_key', 'hr/%s/%s/x.pdf')))$f$,
       o1, t_trav, today, o1, m01)) is not true then raise exception 'FAIL B1: a receipt of another person was accepted'; end if;
  if pg_temp.denied(format($f$select hr.save_claim(%L, null, 'Future', jsonb_build_array(jsonb_build_object('type_id', %s, 'spent_on', %L, 'description', 'Taxi', 'amount', 100)))$f$,
       o1, t_phone, today + 2)) is not true then raise exception 'FAIL B2: a future expense was accepted'; end if;
  cx := hr.save_claim(o1, null, 'Team lunch', jsonb_build_array(jsonb_build_object('type_id', t_meal, 'spent_on', today, 'description', 'Lunch', 'amount', 600,
          'receipt_key', 'hr/' || o1 || '/' || e01 || '/lunch.pdf', 'receipt_type', 'application/pdf')));
  if pg_temp.denied(format('select hr.submit_claim(%s)', cx)) is not true then raise exception 'FAIL B3: meals above the per-claim limit submitted'; end if;
  cx := hr.save_claim(o1, cx, 'Team lunch', jsonb_build_array(jsonb_build_object('type_id', t_meal, 'spent_on', today, 'description', 'Lunch', 'amount', 400)));
  if pg_temp.denied(format('select hr.submit_claim(%s)', cx)) is not true then raise exception 'FAIL B4: a claim without its receipt submitted'; end if;
  perform hr.cancel_claim(cx);
  -- c1: 1,200, above the review threshold of 1,000
  c1 := hr.save_claim(o1, null, 'Client visit', jsonb_build_array(jsonb_build_object('type_id', t_trav, 'spent_on', today, 'description', 'Taxi and train', 'amount', 1200,
          'receipt_key', 'hr/' || o1 || '/' || e01 || '/r1.pdf', 'receipt_type', 'application/pdf')));
  perform hr.submit_claim(c1);
  c2 := hr.save_claim(o1, null, 'Conference travel', jsonb_build_array(jsonb_build_object('type_id', t_trav, 'spent_on', today, 'description', 'Bus', 'amount', 800,
          'receipt_key', 'hr/' || o1 || '/' || e01 || '/r2.pdf', 'receipt_type', 'application/pdf')));
  perform hr.submit_claim(c2);
  c3 := hr.save_claim(o1, null, 'Taxable allowance', jsonb_build_array(jsonb_build_object('type_id', t_tax, 'spent_on', today, 'description', 'Allowance', 'amount', 500)));
  perform hr.submit_claim(c3);
  c4 := hr.save_claim(o1, null, 'Courier', jsonb_build_array(jsonb_build_object('type_id', t_trav, 'spent_on', today, 'description', 'Courier', 'amount', 700,
          'receipt_key', 'hr/' || o1 || '/' || e01 || '/r4.pdf', 'receipt_type', 'application/pdf')));
  perform hr.submit_claim(c4);
  if pg_temp.denied(format('select hr.decide_claim(%s, true)', c1)) is not true then raise exception 'FAIL B5: a person approved their own claim'; end if;
  if pg_temp.denied(format($f$select hr.save_claim(%L, %s, 'Changed', jsonb_build_array(jsonb_build_object('type_id', %s, 'spent_on', %L, 'description', 'Taxi', 'amount', 5)))$f$, o1, c1, t_phone, today)) is not true then raise exception 'FAIL B5b: a submitted claim was edited'; end if;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.decide_claim(%s, true)', c1)) is not true then raise exception 'FAIL B6: payroll (not the approver) approved a claim'; end if;
  perform pg_temp.as_user(uoth);
  if hr.claim_get(c1) is not null then raise exception 'FAIL B7: another organisation read a claim'; end if;
  if pg_temp.denied(format('select hr.claims_list(%L, ''all'')', o1)) is not true then raise exception 'FAIL B7b: another organisation listed claims'; end if;
  -- first approval by the manager: c1 goes to second review (1,200 > 1,000), the others are approved
  perform pg_temp.as_user(uacc);
  j := hr.claims_list(o1, 'inbox');
  if jsonb_array_length(j) <> 4 then raise exception 'FAIL B8: the manager sees % claims waiting, expected 4', jsonb_array_length(j); end if;
  perform hr.decide_claim(c1, true, 'ok'); perform hr.decide_claim(c2, true); perform hr.decide_claim(c3, true); perform hr.decide_claim(c4, true);
  if pg_temp.denied(format('select hr.decide_claim(%s, true)', c1)) is not true then raise exception 'FAIL B9: the manager gave the second approval'; end if;
  perform pg_temp.sup();
  select status into t from hr.claim where id = c1;
  if t <> 'review' then raise exception 'FAIL B10: c1 is % not review', t; end if;
  select count(*) into n from hr.claim where id in (c2, c3, c4) and status = 'approved';
  if n <> 3 then raise exception 'FAIL B10: % of 3 small claims approved', n; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.decide_claim(c1, true, 'second');
  perform pg_temp.sup();
  select status into t from hr.claim where id = c1;
  if t <> 'approved' then raise exception 'FAIL B11: c1 is % after the second approval', t; end if;

  -- second approval by the same person is refused (manager's own claim: HR first, then a different HR person)
  perform pg_temp.as_user(uacc);
  c1b := hr.save_claim(o1, null, 'Training travel', jsonb_build_array(jsonb_build_object('type_id', t_trav, 'spent_on', today, 'description', 'Train', 'amount', 1500,
          'receipt_key', 'hr/' || o1 || '/' || m01 || '/r.pdf', 'receipt_type', 'application/pdf')));
  perform hr.submit_claim(c1b);
  if pg_temp.denied(format('select hr.decide_claim(%s, true)', c1b)) is not true then raise exception 'FAIL B12: the claimant approved their own claim'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.decide_claim(c1b, true);
  if pg_temp.denied(format('select hr.decide_claim(%s, true)', c1b)) is not true then raise exception 'FAIL B13: the same person gave both approvals'; end if;
  perform pg_temp.as_user(uhr2);
  perform hr.decide_claim(c1b, true);
  perform pg_temp.sup();
  select status into t from hr.claim where id = c1b;
  if t <> 'approved' then raise exception 'FAIL B14: c1b is %', t; end if;
  -- rejection needs a reason
  perform pg_temp.as_user(uacc);
  cm := hr.save_claim(o1, null, 'Meals', jsonb_build_array(jsonb_build_object('type_id', t_phone, 'spent_on', today, 'description', 'Phone bill', 'amount', 1500)));
  perform hr.submit_claim(cm);
  c_p2 := hr.save_claim(o1, null, 'Phone again', jsonb_build_array(jsonb_build_object('type_id', t_phone, 'spent_on', today, 'description', 'Phone bill 2', 'amount', 800)));
  if pg_temp.denied(format('select hr.submit_claim(%s)', c_p2)) is not true then raise exception 'FAIL B15: monthly limit (1,500 + 800 > 2,000) not enforced'; end if;
  perform hr.cancel_claim(c_p2);
  c_p1 := hr.save_claim(o1, null, 'Capped one', jsonb_build_array(jsonb_build_object('type_id', t_cap, 'spent_on', today, 'description', 'Cap 3000', 'amount', 3000)));
  perform hr.submit_claim(c_p1);
  c_p2 := hr.save_claim(o1, null, 'Capped two', jsonb_build_array(jsonb_build_object('type_id', t_cap, 'spent_on', today, 'description', 'Cap 2500', 'amount', 2500)));
  if pg_temp.denied(format('select hr.submit_claim(%s)', c_p2)) is not true then raise exception 'FAIL B16: yearly limit (3,000 + 2,500 > 5,000) not enforced'; end if;
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.decide_claim(%s, false)', cm)) is not true then raise exception 'FAIL B17: a rejection without a reason'; end if;
  perform hr.decide_claim(cm, false, 'Not a business expense');
  perform pg_temp.sup();
  select status into t from hr.claim where id = cm;
  if t <> 'rejected' then raise exception 'FAIL B17: status %', t; end if;

  -- payroll pick-up
  perform pg_temp.as_user(uemp);
  if pg_temp.denied(format('select hr.queue_claims(%L, array[%s]::bigint[], %L)', o1, c2, date_trunc('month', today)::date)) is not true then raise exception 'FAIL B18: an employee queued a claim'; end if;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.queue_claims(%L, array[%s]::bigint[], %L)', o1, c_p1, date_trunc('month', today)::date)) is not true then raise exception 'FAIL B19: a submitted (not approved) claim was queued'; end if;
  perform hr.queue_claims(o1, array[c2, c4]::bigint[], date_trunc('month', today)::date);
  perform pg_temp.sup();
  select count(*), coalesce(sum(o.amount), 0) into n, v from hr.one_time_pay o join hr.pay_component c on c.id = o.component_id where o.org_id = o1 and c.code = 'REIMB' and o.employee_id = e01;
  if n <> 2 or v <> 1500 then raise exception 'FAIL B20: % reimbursement rows of % rupees, expected 2 of 1500', n, v; end if;
  select o.id into k from hr.one_time_pay o where o.note = 'Claim #' || c2;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.remove_one_time(%s)', k)) is not true then raise exception 'FAIL B21: a claim payment was removed from the one-time pay screen'; end if;
  perform hr.unqueue_claim(c2);
  perform hr.queue_claims(o1, array[c2]::bigint[], date_trunc('month', today)::date);
  perform pg_temp.sup();
  -- paid state follows the run
  insert into hr.payroll_run (org_id, month, status, prepared_by, approved_by, approved_at, employee_count) values (o1, v_m0, 'approved', null, uhr1, now(), 1) returning id into rid;
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, gross_pay, total_deduction, net_pay, snapshot)
  values (o1, rid, e01, v_m0, 30, 30, 30, 30, 30000, 5000, 25000, '{"code":"E01","name":"Asha One"}'::jsonb) returning id into slip;
  perform set_config('hr.payroll_calc', 'off', true);
  update hr.one_time_pay set run_id = rid where note = 'Claim #' || c4;
  perform pg_temp.as_user(upay);
  select (x ->> 'pay_state') into t from jsonb_array_elements(hr.claims_list(o1, 'all')) x where (x ->> 'id')::bigint = c4;
  if t is distinct from 'approved' then raise exception 'FAIL B22: pay state of a claim in an approved run is %', t; end if;
  select (x ->> 'pay_state') into t from jsonb_array_elements(hr.claims_list(o1, 'all')) x where (x ->> 'id')::bigint = c2;
  if t is distinct from 'waiting' then raise exception 'FAIL B23: pay state of an untaken claim is %', t; end if;
  perform pg_temp.sup();
  update hr.payroll_run set status = 'paid', paid_by = uhr1, paid_at = now() where id = rid;
  perform pg_temp.as_user(upay);
  select (x ->> 'pay_state') into t from jsonb_array_elements(hr.claims_list(o1, 'all')) x where (x ->> 'id')::bigint = c4;
  if t is distinct from 'paid' then raise exception 'FAIL B24: pay state of a claim in a paid run is %', t; end if;
  perform pg_temp.sup();
  update hr.payroll_run set status = 'approved', paid_by = null, paid_at = null where id = rid;

  -- ============================================================ C. loans and advances
  perform pg_temp.as_user(uemp);
  l1 := hr.request_loan(o1, null, 'advance', 10000, 5, 'Medical');
  if pg_temp.denied(format('select hr.request_loan(%L, %s, ''advance'', 5000, 2, ''For someone else'')', o1, e04)) is not true then raise exception 'FAIL C1: an employee asked for a loan for someone else'; end if;
  if pg_temp.denied(format('select hr.sanction_loan(%s, 0, 5, ''reducing'', %L, null)', l1, v_m0)) is not true then raise exception 'FAIL C2: a person sanctioned their own loan'; end if;
  perform pg_temp.as_user(upay);
  perform hr.sanction_loan(l1, 0, 5, 'reducing', v_m0, today);
  perform pg_temp.sup();
  select count(*), min(emi), max(emi), sum(principal) into n, v, t, k from hr.loan_installment where loan_id = l1;
  if n <> 5 or v <> 2000 or t::numeric <> 2000 or k <> 10000 then raise exception 'FAIL C3: advance schedule % rows, emi % to %, principal %', n, v, t, k; end if;
  -- loan 100,000 at 12% over 12 months on E04
  perform pg_temp.as_user(upay);
  l2 := hr.request_loan(o1, e04, 'loan', 100000, 12, 'Housing');
  perform pg_temp.as_user(uhr1);
  perform hr.sanction_loan(l2, 12, 12, 'reducing', v_m0, today);
  perform pg_temp.as_user(upay);
  perform pg_temp.sup();
  select emi, (select count(*) from hr.loan_installment where loan_id = l2) into v, n from hr.loan where id = l2;
  if v <> 8885 or n <> 12 then raise exception 'FAIL C4: loan emi % rows %', v, n; end if;
  for it in select * from (values (1, 100000, 7885, 1000, 8885), (2, 92115, 7964, 921, 8885), (3, 84151, 8043, 842, 8885), (6, 59779, 8287, 598, 8885),
                                 (11, 17506, 8710, 175, 8885), (12, 8796, 8796, 88, 8884)) x(seq, opening, principal, interest, emi) loop
    select count(*) into n from hr.loan_installment i where i.loan_id = l2 and i.seq = it.seq and i.opening = it.opening and i.principal = it.principal
       and i.interest = it.interest and i.emi = it.emi and i.due_month = (v_m0 + make_interval(months => it.seq - 1))::date;
    if n <> 1 then raise exception 'FAIL C5: instalment % of the 12 percent loan is wrong', it.seq; end if;
  end loop;
  select sum(principal), sum(interest) into v, k from hr.loan_installment where loan_id = l2;
  if v <> 100000 or k <> 6619 then raise exception 'FAIL C6: principal % interest %', v, k; end if;
  -- a deduction row per instalment, component LOAN_EMI
  select count(*), sum(o.amount) into n, v from hr.one_time_pay o join hr.pay_component c on c.id = o.component_id where o.employee_id = e04 and c.code = 'LOAN_EMI';
  if n <> 12 or v <> 106619 then raise exception 'FAIL C7: % deduction rows of % rupees', n, v; end if;
  select count(*) into n from hr.one_time_pay o join hr.pay_component c on c.id = o.component_id where o.employee_id = e01 and c.code = 'ADVANCE' and c.kind = 'deduction';
  if n <> 5 then raise exception 'FAIL C8: % advance rows', n; end if;
  -- the instalment may not be more than half of the monthly pay (30,000)
  perform pg_temp.as_user(upay);
  l3 := hr.request_loan(o1, e04, 'advance', 100000, 2, 'Too much');
  if pg_temp.denied(format('select hr.sanction_loan(%s, 0, 2, ''reducing'', %L, null)', l3, v_m0)) is not true then raise exception 'FAIL C9: an instalment of 50,000 on a pay of 30,000 was sanctioned'; end if;
  perform hr.reject_loan(l3, 'Too large');
  -- perquisite: a loan above 20,000 below the benchmark 9%
  l4 := hr.request_loan(o1, e04, 'loan', 50000, 5, 'Vehicle');
  perform pg_temp.as_user(uhr1);
  j := hr.sanction_loan(l4, 0, 5, 'reducing', v_m0, today);
  perform pg_temp.as_user(upay);
  if (j ->> 'perquisite')::boolean is not true or (j -> 'schedule' -> 0 ->> 'perquisite')::numeric <> 375 then
    raise exception 'FAIL C10: perquisite flag % first month % (expected true and 375)', j ->> 'perquisite', j -> 'schedule' -> 0 ->> 'perquisite'; end if;
  -- reschedule what is left over 10 months starting this month
  j := hr.reschedule_loan(l4, 10, date_trunc('month', today)::date, 'Hardship');
  perform pg_temp.sup();
  select count(*), min(emi), max(emi) into n, v, t from hr.loan_installment where loan_id = l4 and status = 'scheduled';
  if n <> 10 or v <> 5000 or t::numeric <> 5000 then raise exception 'FAIL C11: rescheduled % rows emi % to %', n, v, t; end if;
  select count(*) into n from hr.one_time_pay where note like 'Loan #' || l4 || ' %';
  if n <> 10 then raise exception 'FAIL C12: % deduction rows after the reschedule (old ones must go)', n; end if;
  -- foreclosure: this month's instalment (5,000) is due, nine more are principal only (45,000)
  perform pg_temp.as_user(uhr2);
  j := hr.foreclose_loan(l4, today, 'Cash receipt 12');
  perform pg_temp.sup();
  if (j ->> 'total')::numeric <> 50000 then raise exception 'FAIL C13: foreclosure amount %', j ->> 'total'; end if;
  select status into t from hr.loan where id = l4;
  select count(*) into n from hr.one_time_pay where note like 'Loan #' || l4 || ' %';
  if t <> 'foreclosed' or n <> 0 then raise exception 'FAIL C14: foreclosed loan is % with % rows left', t, n; end if;
  -- instalments stop at zero balance: a 12,000 advance in 6 instalments, all taken by an approved run
  perform pg_temp.as_user(upay);
  l5 := hr.request_loan(o1, e04, 'advance', 12000, 6, null);
  perform pg_temp.as_user(uhr1);
  perform hr.sanction_loan(l5, 0, 6, 'reducing', v_m0, today);
  perform pg_temp.as_user(upay);
  perform pg_temp.sup();
  select min(emi), max(emi) into v, k from hr.loan_installment where loan_id = l5;
  if v <> 2000 or k <> 2000 then raise exception 'FAIL C15: advance instalments % to %', v, k; end if;
  insert into hr.payroll_run (org_id, month, status, prepared_by, approved_by, employee_count) values (o1, (v_m0 - interval '5 months')::date, 'calculated', null, null, 1) returning id into rid2;
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, gross_pay, total_deduction, net_pay, snapshot)
  values (o1, rid2, e04, (v_m0 - interval '5 months')::date, 30, 30, 30, 30, 30000, 2000, 28000, '{"code":"E04"}'::jsonb);
  perform set_config('hr.payroll_calc', 'off', true);
  update hr.one_time_pay set run_id = rid2 where org_id = o1 and employee_id = e04 and note like 'Advance #' || l5 || ' %';
  select status into t from hr.loan where id = l5;
  if t <> 'active' then raise exception 'FAIL C16: loan is % while its run is not approved', t; end if;
  update hr.payroll_run set status = 'approved', approved_by = uhr1, approved_at = now() where id = rid2;
  select status into t from hr.loan where id = l5;
  if t <> 'closed' then raise exception 'FAIL C17: loan is % after every instalment was recovered', t; end if;
  update hr.one_time_pay set run_id = null where run_id = rid2;
  update hr.payroll_run set status = 'reversed', reversed_by = uhr1, reversed_at = now(), reverse_reason = 'test' where id = rid2;
  select status into t from hr.loan where id = l5;
  if t <> 'active' then raise exception 'FAIL C18: loan is % after the run was reversed', t; end if;
  -- the borrower sees their own loan and nobody else's
  perform pg_temp.as_user(uemp);
  j := hr.loan_get(l1);
  if j is null or jsonb_array_length(j -> 'schedule') <> 5 then raise exception 'FAIL C19: borrower cannot see their schedule'; end if;
  if hr.loan_get(l2) is not null then raise exception 'FAIL C20: borrower read another person''s loan'; end if;
  if pg_temp.denied(format('select hr.loans_list(%L, ''all'')', o1)) is not true then raise exception 'FAIL C21: an employee listed every loan'; end if;
  perform pg_temp.as_user(uoth);
  if hr.loan_get(l2) is not null then raise exception 'FAIL C22: another organisation read a loan'; end if;
  perform pg_temp.sup();
  -- the first advance instalment is recovered by the fake approved run of last month
  update hr.one_time_pay set run_id = rid where org_id = o1 and employee_id = e01 and note = 'Advance #' || l1 || ' instalment 1 of 5';

  -- ============================================================ D. exits
  perform pg_temp.as_user(uacc);
  if pg_temp.denied(format('select hr.submit_resignation(%L, null, ''x'')', o2)) is not true then raise exception 'FAIL D0: resignation in another organisation'; end if;
  perform pg_temp.as_user(uemp);
  sep_a := hr.submit_resignation(o1, null, 'Moving abroad');
  if pg_temp.denied(format('select hr.submit_resignation(%L, null, ''again'')', o1)) is not true then raise exception 'FAIL D1: a second resignation'; end if;
  if pg_temp.denied(format('select hr.accept_separation(%s, %L, ''recover'')', sep_a, v_lwd)) is not true then raise exception 'FAIL D2: an employee accepted their own resignation'; end if;
  perform pg_temp.sup();
  -- back-date the notice so that the last working day is in the past: 76 days served of 90
  update hr.separation set resignation_date = v_lwd - 75 where id = sep_a;
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.accept_separation(%s, %L)', sep_a, v_lwd)) is not true then raise exception 'FAIL D3: a short notice was accepted without a decision on recovery'; end if;
  perform pg_temp.as_user(uexec);
  if pg_temp.denied(format('select hr.accept_separation(%s, %L, ''waive'', ''Goodwill'')', sep_a, v_lwd)) is not true then raise exception 'FAIL D4: the HR Executive waived notice recovery'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.accept_separation(sep_a, v_lwd, 'recover', null, 'Accepted');
  perform pg_temp.sup();
  select notice_shortfall, notice_action into v, t from hr.separation where id = sep_a;
  if v <> 14 or t <> 'recover' then raise exception 'FAIL D5: shortfall % action %', v, t; end if;
  select status, date_of_leaving::text into t, d from hr.employee where id = e01;
  if t <> 'on_notice' or d <> v_lwd::text then raise exception 'FAIL D6: employee is % leaving %', t, d; end if;
  select count(*) into n from hr.clearance_item where separation_id = sep_a;
  if n <> 6 then raise exception 'FAIL D7: % clearance items', n; end if;
  -- the person on notice still works and still has access
  perform pg_temp.as_user(uemp);
  if hr.my_employee(o1) is distinct from e01 then raise exception 'FAIL D8: access lost during notice'; end if;
  select count(*) into n from jsonb_array_elements(hr.my_separation(o1) -> 'clearance');
  if n <> 6 then raise exception 'FAIL D9: the person sees % clearance items', n; end if;
  perform pg_temp.sup();
  select id into k from hr.clearance_item where separation_id = sep_a and department = 'Reporting manager';
  perform pg_temp.as_user(uemp);
  if pg_temp.denied(format('select hr.clear_item(%s, ''cleared'')', k)) is not true then raise exception 'FAIL D10: the leaver cleared their own item'; end if;
  if pg_temp.denied(format('select hr.calculate_ff(%s, 24000)', sep_a)) is not true then raise exception 'FAIL D11: a settlement before the person left'; end if;
  perform pg_temp.as_user(uacc);
  perform hr.clear_item(k, 'cleared', 0, 'Handed over');
  perform pg_temp.sup();
  select id into k from hr.clearance_item where separation_id = sep_a and department = 'IT';
  perform pg_temp.as_user(uacc);
  if pg_temp.denied(format('select hr.clear_item(%s, ''cleared'')', k)) is not true then raise exception 'FAIL D12: a manager signed off the IT item'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.clear_item(k, 'cleared', 5000, 'Laptop not returned');
  perform pg_temp.as_user(uhr1);
  for it in select (x ->> 'id')::bigint as id, x ->> 'department' as department from jsonb_array_elements(pg_temp.items(sep_a)) x loop
    if it.department = 'Library' then
      if pg_temp.denied(format('select hr.clear_item(%s, ''not_applicable'')', it.id)) is not true then raise exception 'FAIL D13: not applicable without a reason'; end if;
      perform hr.clear_item(it.id, 'not_applicable', 0, 'Never borrowed');
    else
      perform hr.clear_item(it.id, 'cleared');
    end if;
  end loop;
  perform hr.save_exit_interview(sep_a, '{"reason_category":"relocation","would_rehire":true,"notes":"Good experience","answers":{"Why leave":"Moving"}}'::jsonb);
  perform hr.complete_separation(sep_a);
  perform pg_temp.sup();
  select status into t from hr.employee where id = e01;
  if t <> 'left' then raise exception 'FAIL D15: employee is % after completion', t; end if;
  select count(*) into n from hr.service_event where employee_id = e01 and kind = 'left' and effective_on = v_lwd;
  if n <> 1 then raise exception 'FAIL D16: % service-book entries for leaving', n; end if;
  perform pg_temp.as_user(uemp);
  if hr.my_employee(o1) is not null then raise exception 'FAIL D17: a former employee still has access'; end if;
  if pg_temp.denied(format('select * from hr.my_payslips(%L)', o1)) is not true then raise exception 'FAIL D18: a former employee opened my payslips'; end if;
  j := hr.separation_get(sep_a);
  if j is null or (j -> 'interview' is not null and jsonb_typeof(j -> 'interview') <> 'null') then raise exception 'FAIL D19: the leaver can read their exit interview'; end if;
  perform pg_temp.as_user(uhr1);
  j := hr.separation_get(sep_a);
  if j -> 'interview' ->> 'reason_category' is distinct from 'relocation' then raise exception 'FAIL D20: HR cannot read the interview'; end if;
  j := hr.issue_exit_letters(sep_a);
  if (j ->> 'relieving') is null or (j ->> 'experience') is null then raise exception 'FAIL D21: letters not issued %', j; end if;
  perform pg_temp.sup();
  select count(*) into n from hr.letter where employee_id = e01 and kind in ('relieving', 'experience');
  if n <> 2 then raise exception 'FAIL D22: % letters', n; end if;

  -- recorded by HR: a retirement (E02), a resignation with notice waived (E03), a termination whose day was yesterday (E05), a future last day (E06)
  perform pg_temp.as_user(uhr1);
  sep_b := hr.start_separation(e02, 'retirement', v_lwd - 10, v_lwd, 'Superannuation');
  sep_c := hr.start_separation(e03, 'resignation', v_lwd - 5, v_lwd, 'Better offer', 'waive', 'Mutual agreement');
  sep_e := hr.start_separation(e05, 'termination', today - 3, today - 1, 'Misconduct');
  sep_f := hr.start_separation(e06, 'resignation', today, today + 40, 'Studies', 'recover');
  sep_g := hr.start_separation(e07, 'contract_end', v_lwd - 10, v_lwd, 'Contract ended');
  sep_h := hr.start_separation(e08, 'termination', today - 3, today - 1, 'Role ended');
  perform pg_temp.sup();
  select notice_shortfall, notice_action into v, t from hr.separation where id = sep_c;
  if v <> 24 or t <> 'waive' then raise exception 'FAIL D23: waived shortfall % %', v, t; end if;
  select notice_shortfall into v from hr.separation where id = sep_b;
  if v <> 0 then raise exception 'FAIL D24: a retirement has a notice shortfall of %', v; end if;
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.complete_separation(%s)', sep_f)) is not true then raise exception 'FAIL D25: completed before the last working day'; end if;
  perform pg_temp.as_user(uacc);
  if pg_temp.denied(format('select hr.withdraw_separation(%s)', sep_f)) is not true then raise exception 'FAIL D26: a manager withdrew someone''s separation'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.withdraw_separation(sep_f);
  perform pg_temp.sup();
  select status, date_of_leaving::text into t, d from hr.employee where id = e06;
  if t <> 'active' or d is not null then raise exception 'FAIL D27: withdrawn separation left the employee % %', t, d; end if;

  -- ============================================================ E. settlement A (E01)
  perform pg_temp.as_user(upay);
  ff_a := hr.calculate_ff(sep_a, 24000, null);
  perform pg_temp.sup();
  if pg_temp.ffl(ff_a, 'ENCASH') <> 14800 then raise exception 'FAIL E1: leave encashment %', pg_temp.ffl(ff_a, 'ENCASH'); end if;
  if pg_temp.ffl(ff_a, 'GRATUITY') <> 110769 then raise exception 'FAIL E2: gratuity %', pg_temp.ffl(ff_a, 'GRATUITY'); end if;
  if pg_temp.ffl(ff_a, 'CLAIM') <> 2500 then raise exception 'FAIL E3: claims %', pg_temp.ffl(ff_a, 'CLAIM'); end if;
  if pg_temp.ffl(ff_a, 'NOTICE') <> 14000 then raise exception 'FAIL E4: notice recovery %', pg_temp.ffl(ff_a, 'NOTICE'); end if;
  if pg_temp.ffl(ff_a, 'LOAN') <> 8000 then raise exception 'FAIL E5: loan balance %', pg_temp.ffl(ff_a, 'LOAN'); end if;
  if pg_temp.ffl(ff_a, 'CLEARANCE') <> 5000 then raise exception 'FAIL E6: clearance recovery %', pg_temp.ffl(ff_a, 'CLEARANCE'); end if;
  perform pg_temp.as_user(upay);
  perform hr.add_ff_line(ff_a, 'earning', 'Pending salary', 18000, true, 'Salary for the last days');
  perform pg_temp.sup();
  select total_earning, total_deduction, net into v, k, t from hr.full_final where id = ff_a;
  if v <> 146069 or k <> 27000 or t::numeric <> 119069 then raise exception 'FAIL E7: earnings % deductions % net %', v, k, t; end if;
  if pg_temp.ffl(ff_a, 'TDS') <> 0 then raise exception 'FAIL E8: tax on a small settlement'; end if;
  -- maker and checker
  perform pg_temp.as_user(upay);
  perform hr.ff_no_salary_due(ff_a, 'No salary due for the last month in this test');
  perform hr.submit_ff(ff_a);
  if pg_temp.denied(format('select hr.approve_ff(%s)', ff_a)) is not true then raise exception 'FAIL E9: payroll approved the settlement it prepared'; end if;
  if pg_temp.denied(format('select hr.calculate_ff(%s, 24000)', sep_a)) is not true then raise exception 'FAIL E10: a submitted settlement was recalculated'; end if;
  perform pg_temp.as_user(uacc);
  if hr.ff_get(ff_a) is not null then raise exception 'FAIL E11: accounts read a settlement that is not approved'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.approve_ff(ff_a);
  perform pg_temp.sup();
  select count(*) into n from hr.claim where id in (c1, c2, c3) and status = 'settled' and settled_ff = ff_a;
  if n <> 3 then raise exception 'FAIL E12: % claims settled', n; end if;
  select status into t from hr.claim where id = c4;
  if t <> 'queued' then raise exception 'FAIL E13: the claim already in payroll is %', t; end if;
  select status, foreclosure_amount into t, v from hr.loan where id = l1;
  if t <> 'foreclosed' or v <> 8000 then raise exception 'FAIL E14: advance % %', t, v; end if;
  select count(*) into n from hr.one_time_pay where note like 'Advance #' || l1 || ' %' and run_id is null;
  if n <> 0 then raise exception 'FAIL E15: % advance deductions left behind', n; end if;
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = e01 and leave_type_id = lt_el;
  select coalesce(sum(days), 0) into k from hr.leave_ledger where employee_id = e01 and leave_type_id = lt_cl;
  if v <> 0 or k <> 10 then raise exception 'FAIL E16: encashable leave % and other leave % after settlement', v, k; end if;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.calculate_ff(%s, 24000)', sep_a)) is not true then raise exception 'FAIL E17: an approved settlement was recalculated'; end if;
  perform hr.mark_ff_paid(ff_a, 'NEFT 1');
  perform pg_temp.sup();
  -- the former employee: payslips and the statement, read only
  perform pg_temp.as_user(uemp);
  select count(*) into n from hr.former_orgs();
  if n <> 1 then raise exception 'FAIL E18: former_orgs gave % rows', n; end if;
  select count(*) into n from hr.former_payslips(o1);
  if n <> 1 then raise exception 'FAIL E19: % payslips for the former employee', n; end if;
  j := hr.former_payslip_get(slip);
  if j is null or (j ->> 'net')::numeric <> 25000 then raise exception 'FAIL E20: former payslip %', j; end if;
  j := hr.former_settlement(o1);
  if j is null or (j ->> 'net')::numeric <> 119069 or j ? 'warnings' then raise exception 'FAIL E21: former statement %', j; end if;
  if pg_temp.denied(format('select hr.save_claim(%L, null, ''x'', ''[]''::jsonb)', o1)) is not true then raise exception 'FAIL E22: a former employee made a claim'; end if;
  perform pg_temp.as_user(upay);
  if hr.former_payslip_get(slip) is not null then raise exception 'FAIL E23: someone else read a former employee payslip through the former route'; end if;
  perform pg_temp.as_user(uoth);
  if pg_temp.denied(format('select * from hr.former_payslips(%L)', o1)) is not true then raise exception 'FAIL E24: another organisation read former payslips'; end if;
  if hr.ff_get(ff_a) is not null then raise exception 'FAIL E25: another organisation read a settlement'; end if;
  perform pg_temp.sup();

  -- ============================================================ F. settlement B (tax true-up, second approver)
  perform pg_temp.as_user(upay);
  perform hr.save_tax_declaration(o1, e02, v_fy, '{"regime":"new","prev_income":1000000,"prev_tds":100000}'::jsonb);
  perform pg_temp.as_user(uhr1);
  for it in select (x ->> 'id')::bigint as id from jsonb_array_elements(pg_temp.items(sep_b)) x loop perform hr.clear_item(it.id, 'cleared'); end loop;
  perform hr.complete_separation(sep_b);
  ff_b := hr.calculate_ff(sep_b);
  perform hr.add_ff_line(ff_b, 'earning', 'Retention payout', 1500000, true, 'Agreed in the contract');
  perform pg_temp.sup();
  select tax ->> 'annual_tax', tax ->> 'taxable_income' into d, d2 from hr.full_final where id = ff_b;
  if d::numeric <> 319800 or d2::numeric <> 2425000 then raise exception 'FAIL F1: annual tax % taxable income %', d, d2; end if;
  if pg_temp.ffl(ff_b, 'TDS') <> 219800 then raise exception 'FAIL F2: TDS %', pg_temp.ffl(ff_b, 'TDS'); end if;
  select net into v from hr.full_final where id = ff_b;
  if v <> 1280200 then raise exception 'FAIL F3: net %', v; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.ff_no_salary_due(ff_b, 'No salary due for the last month in this test');
  perform hr.submit_ff(ff_b);
  if pg_temp.denied(format('select hr.approve_ff(%s)', ff_b)) is not true then raise exception 'FAIL F4: the submitter approved'; end if;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.approve_ff(%s)', ff_b)) is not true then raise exception 'FAIL F5: payroll approved (not the HR Head)'; end if;
  perform pg_temp.as_user(uhr2);
  perform hr.approve_ff(ff_b);
  perform pg_temp.sup();
  select status into t from hr.full_final where id = ff_b;
  if t <> 'approved' then raise exception 'FAIL F6: %', t; end if;

  -- ============================================================ G. settlement C (notice waived, nothing due; clearance gates the submit)
  perform pg_temp.as_user(uhr1);
  for it in select (x ->> 'id')::bigint as id from jsonb_array_elements(pg_temp.items(sep_c)) x limit 5 loop perform hr.clear_item(it.id, 'cleared'); end loop;
  perform hr.complete_separation(sep_c);
  perform pg_temp.as_user(upay);
  ff_c := hr.calculate_ff(sep_c);
  perform pg_temp.sup();
  select count(*) into n from hr.full_final_line where ff_id = ff_c;
  if n <> 0 then raise exception 'FAIL G1: a settlement with nothing due has % lines', n; end if;
  if not exists (select 1 from hr.full_final f, jsonb_array_elements(f.warnings) w where f.id = ff_c and w ->> 'text' like 'Notice recovery of 24%waived%') then
    raise exception 'FAIL G2: the waiver is not on the statement'; end if;
  perform pg_temp.as_user(upay);
  perform hr.add_ff_line(ff_c, 'earning', 'Ex gratia', 100, false, 'Agreed');
  if pg_temp.denied(format('select hr.submit_ff(%s)', ff_c)) is not true then raise exception 'FAIL G3: submitted with a clearance item pending'; end if;
  perform pg_temp.sup();

  -- fixed-term, 2 years 3 months: the Act counts 2 years (3 months is not more than six), so 26,000 x 15/26 x 2 = 30,000
  perform pg_temp.as_user(uhr1);
  for it in select (x ->> 'id')::bigint as id from jsonb_array_elements(pg_temp.items(sep_g)) x loop perform hr.clear_item(it.id, 'cleared'); end loop;
  perform hr.complete_separation(sep_g);
  perform pg_temp.as_user(upay);
  k := hr.calculate_ff(sep_g, 26000, null);
  perform pg_temp.sup();
  if pg_temp.ffl(k, 'GRATUITY') <> 30000 then raise exception 'FAIL G4: fixed-term gratuity %', pg_temp.ffl(k, 'GRATUITY'); end if;
  select qty into v from hr.full_final_line where ff_id = k and code = 'GRATUITY';
  if v <> 2 then raise exception 'FAIL G5: years counted %', v; end if;

  -- ============================================================ H. statutory options and the tax declaration guards
  perform pg_temp.as_user(upay);
  perform hr.save_stat_options(o1, e04, '{"pf_wage_mode":"actual","vpf_pct":5,"eps_member":false,"esi_applicable":false}'::jsonb);
  if pg_temp.denied(format($f$select hr.save_stat_options(%L, %s, '{"pf_wage_mode":"sometimes"}'::jsonb)$f$, o1, e04)) is not true then raise exception 'FAIL H1: a bad provident fund mode was accepted'; end if;
  perform pg_temp.sup();
  select s.pf_wage_mode, s.vpf_pct, s.eps_member::text into t, v, d from hr.employee_stat s where s.employee_id = e04;
  if t <> 'actual' or v <> 5 or d <> 'false' then raise exception 'FAIL H2: options % % %', t, v, d; end if;
  perform pg_temp.as_user(uacc);
  if pg_temp.denied(format($f$select hr.save_stat_options(%L, %s, '{"vpf_pct":10}'::jsonb)$f$, o1, e04)) is not true then raise exception 'FAIL H3: an accounts user changed statutory options'; end if;
  -- E04's declaration: a proof file of the right person is accepted, another person's is not
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format($f$select hr.save_tax_declaration(%L, %s, %L, '{"items":[{"code":"sec_80c","amount":100000,"proof_key":"hr/%s/%s/p.pdf"}]}'::jsonb)$f$, o1, e04, v_fy, o1, e02)) is not true then
    raise exception 'FAIL H4: a proof of another person was accepted'; end if;
  perform hr.save_tax_declaration(o1, e04, v_fy, format('{"items":[{"code":"sec_80c","amount":100000,"proof_key":"hr/%s/%s/p.pdf"}]}', o1, e04)::jsonb);
  perform pg_temp.sup();   -- 0282 (A9): the items table is read through logged functions only, so the test looks as the system
  select i.id into k from hr.tax_decl_item i where i.employee_id = e04;
  perform pg_temp.as_user(upay);
  perform hr.verify_tax_item(k, 90000, 'verified', 'Checked');
  perform pg_temp.sup();
  select verified_amount into v from hr.tax_decl_item where id = k;
  if v <> 90000 then raise exception 'FAIL H5: verified amount %', v; end if;
  -- nobody verifies their own proofs
  update hr.employee set user_id = upay where id = e04;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.verify_tax_item(%s, 80000, ''verified'')', k)) is not true then raise exception 'FAIL H6: a person verified their own proof'; end if;
  perform pg_temp.sup();
  update hr.employee set user_id = null where id = e04;

  -- ============================================================ I. direct table access is closed
  perform pg_temp.as_user(uhr1);
  foreach t in array array['claim', 'claim_line', 'loan', 'loan_installment', 'separation', 'exit_interview', 'clearance_item', 'full_final', 'full_final_line', 'flow_setting'] loop
    if pg_temp.denied('select count(*) from hr.' || t) is not true then raise exception 'FAIL I1: % can be read directly', t; end if;
  end loop;
  perform pg_temp.sup();

  -- ============================================================ K. a real payroll run takes the reimbursement and the instalment
  insert into core.organisation (name, kind) values ('Sample — HR claims three', 'business') returning id into o3;
  insert into core.subscription (org_id, product_code, status) values (o3, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o3, uown, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o3, uhr1, 'hr_head'), (o3, upay, 'payroll');
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o3, 'P01', 'Pia One', '2020-01-01', 'permanent', 'active') returning id into p1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o3, 'P02', 'Qadir Two', '2020-01-01', 'permanent', 'active') returning id into p2;
  insert into hr.attendance (org_id, employee_id, day, status)
  select o3, x.id, gd.dd::date, 'present' from hr.employee x, generate_series(v_m0::timestamp, (v_m0 + interval '1 month - 1 day')::timestamp, interval '1 day') as gd(dd)
  where x.org_id = o3 and extract(dow from gd.dd) <> 0;
  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o3);
  select id into c_basic from hr.pay_component where org_id = o3 and code = 'BASIC';
  select id into c_hra from hr.pay_component where org_id = o3 and code = 'HRA';
  s_fix := hr.save_structure(o3, null, 'Fixed 24k plus 6k', null,
    jsonb_build_array(jsonb_build_object('component_id', c_basic, 'calc', 'fixed', 'value', 24000), jsonb_build_object('component_id', c_hra, 'calc', 'fixed', 'value', 6000)));
  perform hr.assign_pay(p1, '2020-01-01', s_fix); perform hr.assign_pay(p2, '2020-01-01', s_fix);
  perform pg_temp.sup();
  -- an approved claim of 40,000 (made directly: the claim flow is tested above) and an advance of 5,000 in five instalments of 1,000
  insert into hr.claim_type (org_id, code, name, needs_receipt) values (o3, 'TRAVEL', 'Travel', false) returning id into k;
  insert into hr.claim (org_id, employee_id, purpose, status, total) values (o3, p1, 'Large reimbursement', 'approved', 40000) returning id into cx;
  insert into hr.claim_line (org_id, claim_id, type_id, spent_on, description, amount) values (o3, cx, k, v_m0, 'Equipment', 40000);
  perform pg_temp.as_user(upay);
  perform hr.queue_claims(o3, array[cx]::bigint[], v_m0);
  l5 := hr.request_loan(o3, p1, 'advance', 5000, 5, null);
  perform pg_temp.as_user(uhr1);
  perform hr.sanction_loan(l5, 0, 5, 'reducing', v_m0, today);
  perform pg_temp.as_user(upay);
  rid := hr.create_run(o3, v_m0);
  perform hr.calculate_run(rid);
  perform pg_temp.sup();
  select s.id, s.gross_pay, s.total_deduction into slip, v, k from hr.payslip s where s.run_id = rid and s.employee_id = p1;
  if v <> 70000 then raise exception 'FAIL K1: gross %', v; end if;
  select coalesce(sum(amount), 0) into v from hr.payslip_line where payslip_id = slip and code = 'REIMB' and kind = 'earning';
  if v <> 40000 then raise exception 'FAIL K2: reimbursement line %', v; end if;
  select coalesce(sum(amount), 0) into v from hr.payslip_line where payslip_id = slip and code = 'ADVANCE' and kind = 'deduction';
  if v <> 1000 then raise exception 'FAIL K3: advance deduction %', v; end if;
  select s.net_pay - (s.gross_pay - s.total_deduction) into v from hr.payslip s where s.id = slip;
  if v <> 0 then raise exception 'FAIL K4: net pay is not gross less deductions'; end if;
  select count(*) into n from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = rid and s.employee_id = p2 and l.code in ('REIMB', 'ADVANCE');
  if n <> 0 then raise exception 'FAIL K5: the other person was charged or paid'; end if;
  -- Note for the report: the reimbursement counts in the labour-code 50 percent test of the statutory function (0278)
  raise notice 'K note: PF employee share % with the reimbursement, % without', (select coalesce(sum(l.amount), 0) from hr.payslip_line l where l.payslip_id = slip and l.code = 'PF_EE'),
    (select coalesce(sum(l.amount), 0) from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = rid and s.employee_id = p2 and l.code = 'PF_EE');
  perform pg_temp.as_user(upay);
  perform hr.submit_run(rid);
  perform pg_temp.as_user(uhr1);
  perform hr.approve_run(rid);
  perform pg_temp.as_user(upay);
  select (x ->> 'pay_state') into t from jsonb_array_elements(hr.claims_list(o3, 'all')) x where (x ->> 'id')::bigint = cx;
  if t is distinct from 'approved' then raise exception 'FAIL K6: pay state after the run was approved is %', t; end if;
  j := hr.loan_get(l5);
  if (j ->> 'recovered_principal')::numeric <> 1000 or (j ->> 'outstanding_principal')::numeric <> 4000 or j -> 'schedule' -> 0 ->> 'state' <> 'recovered' then
    raise exception 'FAIL K7: loan after the run: recovered %, outstanding %', j ->> 'recovered_principal', j ->> 'outstanding_principal'; end if;
  perform hr.mark_paid(rid, 'NEFT 9');
  select (x ->> 'pay_state') into t from jsonb_array_elements(hr.claims_list(o3, 'all')) x where (x ->> 'id')::bigint = cx;
  if t is distinct from 'paid' then raise exception 'FAIL K8: pay state after the run was paid is %', t; end if;
  perform pg_temp.sup();

  -- ============================================================ J. the nightly job completes separations whose last day has passed, and a leaver keeps no role
  select count(*) into n from hr.role_grant where org_id = o1 and user_id = uexec;
  if n <> 1 then raise exception 'FAIL J0: the HR executive has % roles before leaving', n; end if;
  select hr.run_due_separations() into n;
  select status into t from hr.employee where id = e05;
  if n <> 2 or t <> 'left' then raise exception 'FAIL J1: nightly completion did % and the employee is %', n, t; end if;
  select count(*) into n from hr.role_grant where org_id = o1 and user_id = uexec;
  if n <> 0 then raise exception 'FAIL J2: a person who left still holds % role(s)', n; end if;

  raise notice 'OK 0280: claims (limits, receipts, two approvals, payroll pick-up and paid state), loans (12%% schedule to the rupee, cap, perquisite, reschedule, foreclosure, close and reopen), exits, settlements A (119,069), B (TDS 219,800) and C, former-employee access, statutory options, tax guards';
end $$;
