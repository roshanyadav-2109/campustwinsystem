-- Self-test for 0294 (Fable round 2 fixes). Run through scripts/dry-run.py with the three migrations (everything rolls back):
--   python scripts/dry-run.py supabase/migrations/0294a_hr_round2_security.sql supabase/migrations/0294b_hr_round2_payroll.sql supabase/migrations/0294c_hr_round2_imports_reports.sql scripts/test-0294.sql
-- Worked by hand:
--   Leave encashment on retirement: 400 days at basic 24,000 / 30 = 320,000. Exempt = least(320,000; 10 months' basic 240,000; 30 days x 11.x years x 800;
--   25,00,000) = 240,000, so 80,000 is taxable.
--   Concessional loans: two loans of 15,000 at 0% against a benchmark of 9.5%: each loan alone is under Rs 20,000 (no benefit), together 30,000 (benefit);
--   a month's benefit is 15,000 x 9.5 / 1200 = 118.75 a loan, 237.50 for both. It starts in the month the money is paid (October), a month before the first instalment.
begin;

create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
create or replace function pg_temp.denied_msg(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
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
grant execute on function pg_temp.denied(text), pg_temp.denied_msg(text, text), pg_temp.as_user(uuid), pg_temp.sup(), pg_temp.chk(text, numeric, numeric), pg_temp.items(bigint) to public;

do $$
declare
  uown uuid; uhr1 uuid; uhr2 uuid; upay uuid; uacc uuid; uemp uuid;
  o uuid; today date := hr.today(); v_m0 date := date_trunc('month', hr.today() - interval '1 month')::date; v_cur date := date_trunc('month', hr.today())::date;
  v_lwd date := date_trunc('month', hr.today() - interval '1 month')::date + 14; v_fy date;
  f1 bigint; p1 bigint; p2 bigint; h1 bigint; n1 bigint; s_fix bigint; c_basic bigint; c_hra bigint; rid bigint; cl bigint; ct bigint; sep bigint; ff bigint; it record;
  lt bigint; l1 bigint; l2 bigint; ap bigint; app bigint; opn bigint; ofr bigint; cyc bigint; job bigint; j jsonb; n numeric; t text; v numeric; asof date := date_trunc('month', hr.today())::date;
  v_ex numeric; v_tx numeric; ch bigint; v_el bigint; f2 bigint; sep2 bigint; ff2 bigint; v_lm date; v_lg numeric; v_te numeric; v_ltds numeric; pl_s uuid; o5 uuid; v_q int; s1 bigint; v_email text;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  select id into uacc from auth.users order by created_at limit 1 offset 4;
  select id into uemp from auth.users order by created_at limit 1 offset 5;
  if uemp is null then raise exception 'SETUP: need six logins on this project'; end if;
  v_fy := hr._fy_start(v_lwd);

  -- ============================================================ A. no SECURITY DEFINER function is open to the public
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'hr' and p.prosecdef
              and (has_function_privilege('public', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))) then
    raise exception 'FAIL A1: a SECURITY DEFINER function in hr can be run by PUBLIC or anon: %',
      (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'hr' and p.prosecdef
        and (has_function_privilege('public', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')));
  end if;
  -- internal helpers (names with a leading underscore) and trigger functions may be run by signed-in people only when listed here (row-security policies and helpers need them)
  -- _campus_limited, _campus_keys, _emp_campus_ok, _emp_id_campus_ok (0891): called by the restrictive campus_limit row rules on hr.employee,
  -- hr.attendance and hr.leave_request, which run as the signed-in person. The first two answer about the caller's own grants only; the
  -- other two count a campus key only for a campus on the caller's own grant (0902), so made-up keys reveal nothing (test-0902).
  -- _policy_for_me (1097): used by the row rule of hr.staff_policy; it only says whether a staff group includes the caller.
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'hr' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
              and (p.proname like '\_%' or p.prorettype = 'trigger'::regtype)
              and p.proname <> all (array['_flow_admin', '_goal_rating_visible', '_is_manager_of', '_is_me', '_is_self', '_panel_app', '_pay_manage', '_pay_view', '_chat_can_read', '_campus_limited', '_campus_keys', '_emp_campus_ok', '_emp_id_campus_ok', '_policy_for_me'])) then
    raise exception 'FAIL A2: an internal or trigger SECURITY DEFINER function is open to signed-in people: %',
      (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'hr' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
         and (p.proname like '\_%' or p.prorettype = 'trigger'::regtype)
         and p.proname <> all (array['_flow_admin', '_goal_rating_visible', '_is_manager_of', '_is_me', '_is_self', '_panel_app', '_pay_manage', '_pay_view', '_chat_can_read', '_campus_limited', '_campus_keys', '_emp_campus_ok', '_emp_id_campus_ok', '_policy_for_me']));
  end if;

  insert into core.organisation (name, kind) values ('Sample — HR round 2 fixes', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uown, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, uhr1, 'hr_head'), (o, uhr2, 'hr_head'), (o, upay, 'payroll'), (o, uacc, 'accounts');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample', 'Karnataka') on conflict (org_id) do update set default_state = 'Karnataka';

  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, gratuity_applicable) values (o, 'F1', 'Farid Retiring', '2015-04-01', 'permanent', 'active', false) returning id into f1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, user_id) values (o, 'P1', 'Priya Claims', '2020-01-01', 'permanent', 'active', uemp) returning id into p1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o, 'P2', 'Pavan Two', '2020-01-01', 'permanent', 'active') returning id into p2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, user_id) values (o, 'H1', 'Head One', '2020-01-01', 'permanent', 'active', uhr1) returning id into h1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o, 'N1', 'New Joiner', '2020-01-01', 'permanent', 'active') returning id into n1;

  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o);
  select id into c_basic from hr.pay_component where org_id = o and code = 'BASIC';
  select id into c_hra from hr.pay_component where org_id = o and code = 'HRA';
  s_fix := hr.save_structure(o, null, 'Fixed 24k plus 6k', null, jsonb_build_array(jsonb_build_object('component_id', c_basic, 'calc', 'fixed', 'value', 24000), jsonb_build_object('component_id', c_hra, 'calc', 'fixed', 'value', 6000)));
  perform hr.assign_pay(f1, '2019-01-01', s_fix); perform hr.assign_pay(p1, '2019-01-01', s_fix); perform hr.assign_pay(p2, '2019-01-01', s_fix);
  perform pg_temp.as_user(uhr1);
  perform hr.save_flow_setting(o, '{"loan_benchmark_rate": 9.5}'::jsonb);
  perform hr.seed_claim_defaults(o);
  perform pg_temp.sup();
  update hr.claim_type set needs_receipt = false where org_id = o;
  select id into ct from hr.claim_type where org_id = o and code = 'TRAVEL';
  insert into hr.leave_type (org_id, code, name, annual_quota, cycle_start_month, accrual, encashable) values (o, 'CL', 'Casual leave', 12, 1, 'yearly', false) returning id into lt;

  -- ============================================================ H3 opening balances: staged, a second HR Head applies, own row refused, leave capped
  perform pg_temp.as_user(uhr1);
  job := hr.opening_start(o, 'switch.xlsx', 3);
  j := hr.opening_chunk(job, asof, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'P2', 'ytd_gross', '100000', 'ytd_tds', '5000'),
    jsonb_build_object('_row', 3, 'code', 'H1', 'ytd_gross', '900000', 'ytd_tds', '1'),
    jsonb_build_object('_row', 4, 'code', 'N1', 'leave', jsonb_build_object('CL', '366'))));
  if (j ->> 'imported')::int <> 1 or (j ->> 'failed')::int <> 2 then raise exception 'FAIL H3a: chunk counts %', j; end if;
  if j::text not like '%cannot import your own%' then raise exception 'FAIL H3b: own row accepted %', j; end if;
  if j::text not like '%more than the limit%' then raise exception 'FAIL H3c: 366 leave days accepted %', j; end if;
  perform pg_temp.sup();
  if exists (select 1 from hr.opening_balance where org_id = o) or exists (select 1 from hr.tax_declaration where org_id = o and employee_id = p2 and prev_income > 0) then
    raise exception 'FAIL H3d: figures applied before anybody approved them'; end if;
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied_msg(format('select hr.opening_decide(%s, true)', job), 'different HR Head') is not true then raise exception 'FAIL H3e: the importer approved their own file'; end if;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.opening_decide(%s, true)', job)) is not true then raise exception 'FAIL H3f: payroll approved an import'; end if;
  perform pg_temp.as_user(uhr2);
  perform hr.opening_decide(job, true);
  perform pg_temp.sup();
  if not exists (select 1 from hr.opening_balance where org_id = o and employee_id = p2 and ytd_gross = 100000)
     or not exists (select 1 from hr.tax_declaration where org_id = o and employee_id = p2 and prev_income = 100000 and prev_tds = 5000) then raise exception 'FAIL H3g: approved figures not applied'; end if;
  if (select count(*) from hr.access_event where org_id = o and entity = 'opening_row') < 2 then raise exception 'FAIL H3h: rows not logged one by one'; end if;
  perform pg_temp.as_user(uacc);
  if pg_temp.denied('select count(*) from hr.opening_balance') is not true then raise exception 'FAIL H3i: opening balances readable directly'; end if;
  perform pg_temp.sup();


  -- ============================================================ C1 a claim cannot be taken back once a run has used it
  perform pg_temp.as_user(uemp);
  cl := hr.save_claim(o, null, 'Probe trip', jsonb_build_array(jsonb_build_object('type_id', ct, 'spent_on', (today - 5)::text, 'description', 'Cab', 'amount', 5000)));
  perform hr.submit_claim(cl);
  perform pg_temp.as_user(uhr1);
  perform hr.decide_claim(cl, true, 'ok');
  perform pg_temp.as_user(upay);
  perform hr.queue_claims(o, array[cl], v_m0);
  -- the leaver (F1) must be gone before the October run, and the settlement is prepared before the run is approved
  perform pg_temp.sup();
  insert into hr.leave_type (org_id, code, name, annual_quota, cycle_start_month, accrual, encashable) values (o, 'EL', 'Earned leave', 30, 1, 'yearly', true) returning id into v_el;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note) values (o, f1, v_el, hr.leave_year(1, v_lwd), 400, 'allocation', 'test balance');
  perform pg_temp.as_user(uhr1);
  perform hr.save_tax_declaration(o, f1, v_fy, '{"regime":"new","prev_income":1000000,"prev_tds":100000}'::jsonb);
  sep := hr.start_separation(f1, 'retirement', v_lwd - 10, v_lwd, 'Superannuation');
  for it in select (x ->> 'id')::bigint as id from jsonb_array_elements(pg_temp.items(sep)) x loop perform hr.clear_item(it.id, 'cleared'); end loop;
  perform hr.complete_separation(sep);
  perform pg_temp.as_user(upay);
  rid := hr.create_run(o, v_m0, null, 'probe');
  perform hr.calculate_run(rid, null, null);
  if pg_temp.denied_msg(format('select hr.unqueue_claim(%s)', cl), 'already picked this up|payroll run') is not true then raise exception 'FAIL C1a: a claim taken by a calculated run was unqueued'; end if;
  -- a payment removed behind the run's back is caught when the run is submitted
  perform pg_temp.sup();
  perform set_config('hr.flow_ok', 'on', true);
  delete from hr.one_time_pay where org_id = o and note = 'Claim #' || cl;
  perform set_config('hr.flow_ok', 'off', true);
  perform pg_temp.as_user(upay);
  if pg_temp.denied_msg(format('select hr.submit_run(%s)', rid), 'removed or changed') is not true then raise exception 'FAIL C1b: run submitted with a payment that is gone'; end if;
  perform hr.calculate_run(rid, null, null);
  perform pg_temp.sup();
  if exists (select 1 from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = rid and l.code = 'REIMB') then raise exception 'FAIL C1c: the removed payment is still on a payslip'; end if;
  perform pg_temp.as_user(upay);
  perform hr.submit_run(rid);

  -- ============================================================ H5 settlement needs the last month's approved payroll
  ff := hr.calculate_ff(sep);
  perform hr.add_ff_line(ff, 'earning', 'Retention payout', 1500000, true, 'Agreed in the contract');
  if pg_temp.denied_msg(format('select hr.submit_ff(%s)', ff), 'payroll run') is not true then raise exception 'FAIL H5a: submitted before the last month''s payroll'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.approve_run(rid);
  perform pg_temp.as_user(upay);
  if pg_temp.denied_msg(format('select hr.submit_ff(%s)', ff), 'calculate this settlement again|payroll run') is not true then raise exception 'FAIL H5b: submitted with a settlement calculated before the payroll was approved'; end if;
  perform hr.calculate_ff(sep);
  perform pg_temp.sup();
  if not hr._ff_salary_ok(ff) then raise exception 'DIAG slips=% run=% calc=% appr=% lwd=%', (select count(*) from hr.payslip where run_id = rid and employee_id = f1), (select status from hr.payroll_run where id = rid), (select calculated_at from hr.full_final where id = ff), (select approved_at from hr.payroll_run where id = rid), (select last_working_day from hr.separation where id = sep); end if;
  -- H7 leave encashment: 400 days x 800 = 320,000; exempt 240,000 (10 months' basic), taxable 80,000
  perform pg_temp.sup();
  select coalesce(sum(amount) filter (where not taxable), 0), coalesce(sum(amount) filter (where taxable), 0) into v_ex, v_tx from hr.full_final_line where ff_id = ff and code = 'ENCASH';
  perform pg_temp.chk('H7 exempt part of leave encashment', v_ex, 240000);
  perform pg_temp.chk('H7 taxable part of leave encashment', v_tx, 80000);
  perform pg_temp.as_user(upay);
  perform hr.submit_ff(ff);
  perform pg_temp.as_user(uhr2);
  -- H6 the run is under an approved settlement only after the settlement is approved
  perform hr.approve_ff(ff);
  perform pg_temp.chk('H7 leave balance taken in full', (select -sum(days) from hr.leave_ledger where employee_id = f1 and leave_type_id = v_el and kind = 'adjustment'), 400);
  if pg_temp.denied_msg(format('select hr.reverse_run(%s, ''Testing'')', rid), 'settlement depends on it') is not true then raise exception 'FAIL H6: a run under an approved settlement was reversed'; end if;
  -- H8 and M3: the tax is in the month of the last working day with the amount paid
  perform pg_temp.sup();
  select ledger_month, ledger_gross, total_earning, ledger_tds into v_lm, v_lg, v_te, v_ltds from hr.full_final where id = ff;
  if v_lm is distinct from v_m0 then raise exception 'FAIL M3: settlement tax posted to % (last working day is in %)', v_lm, v_m0; end if;
  if v_ltds <= 0 or v_lg is distinct from v_te then raise exception 'FAIL H8a: ledger gross % does not carry the settlement amount % (tax %)', v_lg, v_te, v_ltds; end if;
  if (select gross from hr.stat_ledger where org_id = o and employee_id = f1 and month = v_m0) < v_te then raise exception 'FAIL H8b: ledger row has no settlement amount'; end if;

  -- a settlement with no salary to pay: the HR person says so in writing
  perform pg_temp.sup();
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o, 'F2', 'Fatima Leaving', '2021-04-01', 'permanent', 'active') returning id into f2;
  perform pg_temp.as_user(uhr1);
  sep2 := hr.start_separation(f2, 'resignation', v_lwd - 40, v_lwd, 'Leaving');
  for it in select (x ->> 'id')::bigint as id from jsonb_array_elements(pg_temp.items(sep2)) x loop perform hr.clear_item(it.id, 'cleared'); end loop;
  perform hr.complete_separation(sep2);
  perform pg_temp.as_user(upay);
  ff2 := hr.calculate_ff(sep2);
  perform hr.add_ff_line(ff2, 'earning', 'Gift', 1000, false, 'Farewell gift agreed in writing');
  if pg_temp.denied(format('select hr.submit_ff(%s)', ff2)) is not true then raise exception 'FAIL H5c: submitted with no payroll and no statement'; end if;
  if pg_temp.denied(format('select hr.ff_no_salary_due(%s, ''x'')', ff2)) is not true then raise exception 'FAIL H5d: reason too short'; end if;
  perform hr.ff_no_salary_due(ff2, 'Salary of the last month was paid in advance');
  perform hr.submit_ff(ff2);

  -- ============================================================ H2 offer links: HR Head or the person who issued the offer
  perform pg_temp.sup();
  insert into hr.role_grant (org_id, user_id, role) values (o, uacc, 'hr_exec');
  insert into hr.opening (org_id, title, status, is_public) values (o, 'Post', 'open', false) returning id into opn;
  insert into hr.applicant (org_id, full_name, email, consent_at, consent_text) values (o, 'Asha Rao', 'asha@example.org', now(), 'agreed') returning id into ap;
  insert into hr.application (org_id, opening_id, applicant_id, stage) values (o, opn, ap, 'selected') returning id into app;
  insert into hr.offer (org_id, application_id, number, joining_on, subject, body, issued_on, valid_till, status, issued_by)
  values (o, app, 'OFR/T/0001', today + 30, 'Offer', 'Dear Asha, welcome.', today, today + 10, 'issued', uhr2) returning id into ofr;
  perform pg_temp.as_user(uacc);
  if pg_temp.denied_msg(format('select hr.create_offer_link(%s, 7)', ofr), 'HR Head or the person who issued') is not true then raise exception 'FAIL H2a: another HR executive made a link'; end if;
  if pg_temp.denied(format('select hr.revoke_offer_links(%s)', ofr)) is not true then raise exception 'FAIL H2b: another HR executive revoked links'; end if;
  if pg_temp.denied(format('select hr.decide_offer(%s, ''withdrawn'')', ofr)) is not true then raise exception 'FAIL H2c: another HR executive decided the offer'; end if;
  perform pg_temp.as_user(uhr1);
  if length(hr.create_offer_link(ofr, 7)) < 20 then raise exception 'FAIL H2d: the HR Head could not make a link'; end if;
  perform pg_temp.sup();
  update hr.offer set issued_by = uacc where id = ofr;
  perform pg_temp.as_user(uacc);
  if length(hr.create_offer_link(ofr, 7)) < 20 then raise exception 'FAIL H2e: the person who issued the offer could not make a link'; end if;
  perform pg_temp.sup();

  -- ============================================================ H9 own-data export: the final rating only when the review is final, never the calibration note
  insert into hr.review_cycle (org_id, name, period_start, period_end) values (o, 'Cycle', '2026-04-01', '2027-03-31') returning id into cyc;
  insert into hr.review (org_id, cycle_id, employee_id, status, final_rating, final_comment, mgr_comment) values (o, cyc, p1, 'open', 4, 'Final words', 'CALIBRATION SECRET');
  perform pg_temp.as_user(uemp);
  j := hr.employee_data_export(p1, 'json');
  if j::text like '%"final_rating": 4%' or j::text like '%Final words%' or j::text like '%CALIBRATION SECRET%' then raise exception 'FAIL H9a: unfinished rating shown %', left(j::text, 300); end if;
  perform pg_temp.sup();
  update hr.review set status = 'final' where cycle_id = cyc;
  perform pg_temp.as_user(uemp);
  j := hr.employee_data_export(p1, 'json');
  if j::text not like '%"final_rating": 4%' or j::text like '%CALIBRATION SECRET%' then raise exception 'FAIL H9b: final rating missing or calibration note shown'; end if;
  perform pg_temp.sup();

  -- ============================================================ M1/M2 loans: a second person sanctions and forecloses; Rs 20,000 per person; benefit from the day paid out
  perform pg_temp.as_user(upay);
  l1 := hr.request_loan(o, p2, 'loan', 15000, 10, 'a');
  if pg_temp.denied_msg(format('select hr.sanction_loan(%s, 0, 10, ''reducing'', %L, %L, null)', l1, v_cur, v_m0 + 5), 'different person') is not true then raise exception 'FAIL M1a: requester sanctioned'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.sanction_loan(l1, 0, 10, 'reducing', v_cur, v_m0 + 5, null);
  perform pg_temp.sup();
  if (select perquisite from hr.loan where id = l1) is not false then raise exception 'FAIL M2a: one loan of 15,000 is under the limit'; end if;
  perform pg_temp.chk('M2b no benefit under the limit', coalesce((select amount from hr._loan_perq_month(o, v_m0, array[p2])), 0), 0);
  perform pg_temp.as_user(upay);
  l2 := hr.request_loan(o, p2, 'loan', 15000, 10, 'b');
  perform pg_temp.as_user(uhr1);
  perform hr.sanction_loan(l2, 0, 10, 'reducing', v_cur, v_m0 + 5, null);
  perform pg_temp.sup();
  if (select perquisite from hr.loan where id = l2) is not true then raise exception 'FAIL M2c: 30,000 together is over the limit'; end if;
  perform pg_temp.chk('M2d benefit in the month the money was paid (before the first instalment)', (select amount from hr._loan_perq_month(o, v_m0, array[p2])), 237.50);
  perform pg_temp.chk('M2e benefit in the first instalment month', (select amount from hr._loan_perq_month(o, v_cur, array[p2])), 237.50);
  perform pg_temp.as_user(upay);
  if pg_temp.denied_msg(format('select hr.foreclose_loan(%s, %L, ''REF1'', null)', l1, today), 'different person') is not true then raise exception 'FAIL M1b: requester forecloses'; end if;
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied_msg(format('select hr.foreclose_loan(%s, %L, ''REF1'', null)', l1, today), 'different person') is not true then raise exception 'FAIL M1c: sanctioner forecloses'; end if;
  perform pg_temp.as_user(uhr2);
  if pg_temp.denied_msg(format('select hr.foreclose_loan(%s, %L, null, null)', l1, today), 'payment reference') is not true then raise exception 'FAIL M1d: foreclosed without a reference'; end if;
  perform hr.foreclose_loan(l1, today, 'RCPT-1', null);
  perform pg_temp.sup();

  -- ============================================================ M5 plan gating for payroll and statutory
  select id into pl_s from core.plan where code = 'hr_starter';
  insert into core.organisation (name, kind) values ('Sample — HR round 2 starter plan', 'business') returning id into o5;
  insert into core.subscription (org_id, product_code, status, plan_id) values (o5, 'hr', 'active', pl_s);
  insert into hr.role_grant (org_id, user_id, role) values (o5, upay, 'payroll');
  insert into hr.settings (org_id, brand_name) values (o5, 'Starter');
  perform pg_temp.as_user(upay);
  if pg_temp.denied_msg(format('select hr.create_run(%L, %L, null, ''x'')', o5, v_m0), 'Payroll is part of') is not true then raise exception 'FAIL M5a: payroll run on the HR-only plan'; end if;
  perform pg_temp.sup();

  -- ============================================================ M6 owner and accounts see one grouping of payroll cost for a month
  perform pg_temp.as_user(uown);
  perform hr.report(o, 'payroll_cost', jsonb_build_object('from_month', v_m0, 'to_month', v_m0, 'group_by', 'department'), false);
  perform hr.report(o, 'payroll_cost', jsonb_build_object('from_month', v_m0, 'to_month', v_m0, 'group_by', 'none'), false);
  if pg_temp.denied_msg(format('select hr.report(%L, ''payroll_cost'', %L::jsonb, false)', o, jsonb_build_object('from_month', v_m0, 'to_month', v_m0, 'group_by', 'location')::text), 'different grouping') is not true then
    raise exception 'FAIL M6: a second grouping of the same month was shown to the owner'; end if;
  perform pg_temp.sup();

  -- ============================================================ lows: challans after the return is filed, deductor details, age, role grants logged
  select coalesce(trunc(sum(tds)), 1) into n from hr.stat_ledger where org_id = o and month = v_m0;
  v_q := ((extract(month from v_m0)::int + 8) % 12) / 3 + 1;
  perform pg_temp.as_user(upay);
  ch := hr.save_challan(o, null, format('{"kind":"tds","fy_start":"%s","quarter":%s,"bsr_code":"0510308","serial_no":"17","tax_amt":%s,"paid_on":"%s"}', v_fy, v_q, greatest(n, 1), today)::jsonb);
  perform hr.allocate_challan_month(ch, v_m0);
  perform hr.save_tds_filing(o, v_fy, v_q, '123456789012345', today);
  if pg_temp.denied_msg(format('select hr.allocate_challan_month(%s, %L)', ch, v_m0), 'filed') is not true then raise exception 'FAIL L-ch1: challan re-allocated after the return was filed'; end if;
  if pg_temp.denied_msg(format('select hr.void_challan(%s, ''wrong'')', ch), 'only the HR Head') is not true then raise exception 'FAIL L-ch2: payroll cancelled a challan of a filed quarter'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.void_challan(ch, 'Entered against the wrong quarter');
  perform pg_temp.as_user(upay);
  if pg_temp.denied_msg(format('select hr.save_tds_deductor(%L, %L::jsonb)', o, jsonb_build_object('email', E'a@example.org\r\nBcc: b@example.org')::text), 'line breaks') is not true then raise exception 'FAIL L-ded: line break accepted in the deductor email'; end if;
  perform pg_temp.sup();
  insert into hr.employee (org_id, code, full_name, date_of_joining, date_of_birth) values (o, 'S1', 'Senior One', '2000-01-01', '1966-04-01') returning id into s1;
  if hr._age_band(s1, '2025-04-01') <> 'senior' then raise exception 'FAIL L-age: born 1 April 1966 is 60 on 31 March 2026, so senior for 2025-26'; end if;
  select email into v_email from auth.users where id = uown;
  alter table hr.role_grant disable trigger office_email_gate;   -- 0988: this test uses an existing login of any domain; the gate has its own test (test-0988)
  perform pg_temp.as_user(uown);
  perform hr.grant_role(o, v_email, 'payroll');
  perform pg_temp.sup();
  alter table hr.role_grant enable trigger office_email_gate;
  if not exists (select 1 from hr.access_event where org_id = o and entity = 'role_grant' and action = 'granted_self') then raise exception 'FAIL A8: the owner giving themselves a role is not logged'; end if;
  -- the internal application is tied to the employee record, not to an email address
  update hr.employee set email = 'priya@example.org' where id = p1;
  perform pg_temp.as_user(uemp);
  app := hr.apply_internal(opn, 'Interested');
  perform pg_temp.sup();
  if (select a.employee_id from hr.application x join hr.applicant a on a.id = x.applicant_id where x.id = app) is distinct from p1 then raise exception 'FAIL L-int: the internal applicant is not tied to the employee'; end if;
  -- the quarter screen and the tax certificate leave an access-log entry
  perform pg_temp.as_user(upay);
  perform hr.tds_quarter(o, v_fy, v_q);
  perform hr.form130_part_a(o, f1, v_fy);
  perform pg_temp.sup();
  if not exists (select 1 from hr.access_event where org_id = o and entity = 'TDS quarter') or not exists (select 1 from hr.access_event where org_id = o and entity = 'Form 16 part A') then raise exception 'FAIL L-log: statutory screens not logged'; end if;
  -- a suspended person no longer has an employee record in the app
  insert into core.membership (org_id, user_id, role, status) values (o, uemp, 'member', 'suspended') on conflict (org_id, user_id) do update set status = 'suspended';
  perform pg_temp.as_user(uemp);
  if hr.my_employee(o) is not null then raise exception 'FAIL E: a suspended person still sees their employee record'; end if;
  if o in (select hr.my_orgs()) then raise exception 'FAIL E: a suspended person still has the organisation listed'; end if;
  perform pg_temp.sup();

  raise notice 'OK 0294 (part 1): guard, claims, offers, export, settlement, loans, plan gating, owner reports, challans, imports';
end $$;

-- ============================================================ H4 a 2,000 person run calculated in ranges (each call well under 6 seconds)
create temp table _perf (k text, ms numeric);
grant all on _perf to public;
do $$
declare
  uown uuid; uhr1 uuid; uhr2 uuid; upay uuid;
  o uuid; v_m0 date := date_trunc('month', hr.today() - interval '1 month')::date; s_hi bigint; c_basic bigint; c_hra bigint; rid bigint; t timestamptz; j jsonb; r jsonb;
  N_EMP int := 2000; k int := 0; worst numeric := 0; ms numeric; people int := 0; rg jsonb;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  insert into core.organisation (name, kind) values ('Sample — HR round 2 two thousand', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uown, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, uhr1, 'hr_head'), (o, uhr2, 'hr_head'), (o, upay, 'payroll');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Perf', 'Karnataka') on conflict (org_id) do update set default_state = 'Karnataka';
  perform set_config('hr.quiet', 'on', true);
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status)
  select o, 'P' || g, 'Perf Person ' || g, '2020-01-01', 'permanent', 'active' from generate_series(1, N_EMP) g;
  insert into hr.attendance (org_id, employee_id, day, status)
  select o, e.id, gd.dd::date, 'present' from hr.employee e, generate_series(v_m0::timestamp, (v_m0 + interval '1 month - 1 day')::timestamp, interval '1 day') as gd(dd)
  where e.org_id = o and extract(dow from gd.dd) <> 0;
  perform set_config('hr.quiet', 'off', true);
  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o);
  select id into c_basic from hr.pay_component where org_id = o and code = 'BASIC';
  select id into c_hra from hr.pay_component where org_id = o and code = 'HRA';
  s_hi := hr.save_structure(o, null, 'Fixed 400k plus 50k', null, jsonb_build_array(jsonb_build_object('component_id', c_basic, 'calc', 'fixed', 'value', 400000), jsonb_build_object('component_id', c_hra, 'calc', 'fixed', 'value', 50000)));
  perform pg_temp.sup();
  perform set_config('hr.pay_edit', 'on', true);
  insert into hr.employee_pay (org_id, employee_id, effective_from, structure_id) select o, e.id, '2020-01-01', s_hi from hr.employee e where e.org_id = o;
  perform set_config('hr.pay_edit', 'off', true);
  perform pg_temp.as_user(upay);
  rid := hr.create_run(o, v_m0, null, 'perf');
  rg := hr.run_ranges(rid, 250);
  if jsonb_array_length(rg) <> 8 or (rg -> 0 ->> 0) is not null or (rg -> 7 ->> 1) is not null then raise exception 'FAIL H4a: ranges % ', rg; end if;
  for k in 0 .. jsonb_array_length(rg) - 1 loop
    t := clock_timestamp();
    j := hr.calculate_run(rid, nullif(rg -> k ->> 0, '')::bigint, nullif(rg -> k ->> 1, '')::bigint);
    ms := round(extract(epoch from clock_timestamp() - t) * 1000);
    insert into _perf values ('calculate_run range ' || (k + 1) || ' (' || coalesce(j ->> 'employees', '?') || ' people) ' || (j -> 'stages')::text, ms);
    worst := greatest(worst, ms);
    people := people + coalesce((j ->> 'employees')::int, 0);
  end loop;
  perform pg_temp.sup();
  if worst >= 6000 then raise exception 'FAIL H4b: the slowest range took % ms (limit 6000): %', worst, (select string_agg(p.k || ' ' || p.ms, '; ') from _perf p); end if;
  if (select count(*) from hr.payslip where run_id = rid) <> N_EMP then raise exception 'FAIL H4c: % payslips for % people', (select count(*) from hr.payslip where run_id = rid), N_EMP; end if;
  if (select employee_count from hr.payroll_run where id = rid) <> N_EMP then raise exception 'FAIL H4d: run shows % people', (select employee_count from hr.payroll_run where id = rid); end if;
  perform pg_temp.as_user(upay);
  t := clock_timestamp(); perform hr.submit_run(rid);
  insert into _perf values ('submit_run', round(extract(epoch from clock_timestamp() - t) * 1000));
  perform pg_temp.as_user(uhr1);
  t := clock_timestamp(); perform hr.approve_run(rid);
  insert into _perf values ('approve_run', round(extract(epoch from clock_timestamp() - t) * 1000));
  perform pg_temp.sup();
  t := clock_timestamp(); r := hr._rpt_attendance_trend(o, '{}'::jsonb, 300);
  ms := round(extract(epoch from clock_timestamp() - t) * 1000);
  insert into _perf values ('attendance trend report, 6 months', ms);
  if ms >= 7000 then raise exception 'FAIL L-trend: attendance trend took % ms at 2,000 people (8 second limit)', ms; end if;
  raise notice 'OK 0294 (part 2): 2000 people in 8 ranges, slowest % ms; %', worst, (select string_agg(p.k || ' ' || p.ms || ' ms', '; ') from _perf p);
end $$;

rollback;
