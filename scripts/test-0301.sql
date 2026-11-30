-- Self-test for 0301 (small HR gaps). Run through scripts/dry-run.py with the migration (everything rolls back):
--   python scripts/dry-run.py supabase/migrations/0301_hr_small_gaps.sql scripts/test-0301.sql
-- Worked by hand:
--   ESI October-March: wage 30,000 is above the 21,000 limit. First month in Eternity November 2026; the file says ESI wage 500 was paid
--     October. December: still covered, 0.75% of 30,000 = 225. With only an April-September figure (or none) the person is not covered: 0.
--   Tamil Nadu half-yearly Professional Tax, collected in March for October-March: 30,000 alone is slab 21,001-30,000 = 180;
--     with 60,000 earned October-November before the switch the half-year is 90,000 = top slab 1,250 (yearly cap 2,500).
--   Settlement in the same month as a run: the run's projection counts the settlement's taxable pay and its tax, exactly.
--   Settlement of 100,000 taxable pay with no tax on it: kept as income in the ledger (taxable 100,000, tax 0) for later months.
--   Sandwich: Saturday (S) and Monday (M) separate requests with the Sunday between. M approved first = 1 day; S approved then = 2 days
--     (Sunday). Balance 20 - 1 - 2 = 17. Cancelling M: S goes back to 1 day (Sunday row gone), balance 20 - 1 - 2 + 1 (M back) + 1 (Sunday back) = 19.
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
create or replace function pg_temp.sal(p_amt numeric, p_esi boolean default false) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', p_amt, 'taxable', true, 'pf_wage', true, 'esi_wage', p_esi, 'source', 'pay', 'role', 'basic'))
$$;
create or replace function pg_temp.line(p_j jsonb, p_code text) returns numeric language sql as $$
  select coalesce((select (x ->> 'amount')::numeric from jsonb_array_elements(p_j -> 'lines') x where x ->> 'code' = p_code), 0)
$$;
grant execute on function pg_temp.denied(text), pg_temp.as_user(uuid), pg_temp.sup(), pg_temp.chk(text, numeric, numeric), pg_temp.items(bigint), pg_temp.sal(numeric, boolean), pg_temp.line(jsonb, text) to public;

do $$
declare
  uhr1 uuid; uhr2 uuid; upay uuid; uown uuid;
  o uuid; today date := hr.today();
  v_cur date := date_trunc('month', hr.today() - interval '1 month')::date;
  v_lwd date := date_trunc('month', hr.today() - interval '1 month')::date + 14; v_fy date;
  f1 bigint; f2 bigint; ob1 bigint; p2 bigint; xe bigint; ye bigint; ze bigint; we bigint; sep bigint; ff bigint; ff2 bigint; sh bigint; sw bigint;
  ra bigint; rb bigint; job bigint; it record;
  j jsonb; j0 jsonb; j1 jsonb; v numeric; v2 numeric; fx numeric; dd date; yr int;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  if upay is null then raise exception 'SETUP: need four logins on this project'; end if;
  v_fy := hr._fy_start(v_lwd);

  insert into core.organisation (name, kind) values ('Sample — HR gaps', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uown, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, uhr1, 'hr_head'), (o, uhr2, 'hr_head'), (o, upay, 'payroll');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample', 'Tamil Nadu') on conflict (org_id) do update set default_state = 'Tamil Nadu';

  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, esi_applicable) values (o, 'O1', 'Oma Opening', '2020-01-01', 'permanent', 'active', true) returning id into ob1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o, 'P2', 'Pavan Import', '2020-01-01', 'permanent', 'active') returning id into p2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, gratuity_applicable) values (o, 'F1', 'Farid Retiring', '2015-04-01', 'permanent', 'active', false) returning id into f1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status, gratuity_applicable) values (o, 'F2', 'Fatima Small', '2015-04-01', 'permanent', 'active', false) returning id into f2;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o, 'X1', 'Sandwich X', '2024-01-01') returning id into xe;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o, 'Y1', 'Sandwich Y', '2024-01-01') returning id into ye;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o, 'Z1', 'Sandwich Z', '2024-01-01') returning id into ze;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o, 'W1', 'Sandwich W', '2024-01-01') returning id into we;

  -- ============================================================ 1a. ESI October-March
  insert into hr.opening_balance (org_id, employee_id, fy_start, as_of, ytd_gross, ytd_esi, esi_oct_mar) values (o, ob1, '2026-04-01', '2026-11-01', 0, 0, 500);
  j := hr.statutory_detail(o, '2026-12-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('1a ESI continues in October-March after the switch', pg_temp.line(j, 'ESI_EE'), 225);
  j := hr.statutory_detail(o, '2027-02-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('1a ESI continues in February', pg_temp.line(j, 'ESI_EE'), 225);
  update hr.opening_balance set esi_oct_mar = null, esi_apr_sep = 400 where employee_id = ob1;
  j := hr.statutory_detail(o, '2026-12-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('1a an April-September figure does not cover October-March', pg_temp.line(j, 'ESI_EE'), 0);
  update hr.opening_balance set esi_oct_mar = 0 where employee_id = ob1;
  j := hr.statutory_detail(o, '2026-12-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('1a zero ESI wage in October-March: not covered', pg_temp.line(j, 'ESI_EE'), 0);
  -- first month in Eternity is October itself: nothing came before in the period
  update hr.opening_balance set esi_oct_mar = 500, as_of = '2026-10-01' where employee_id = ob1;
  j := hr.statutory_detail(o, '2026-12-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('1a nothing earlier in the period when the first month is October', pg_temp.line(j, 'ESI_EE'), 0);
  -- April-September still works (derived from the year-to-date ESI)
  update hr.opening_balance set as_of = '2026-07-01', ytd_esi = 500, esi_apr_sep = null, esi_oct_mar = null where employee_id = ob1;
  j := hr.statutory_detail(o, '2026-08-01', ob1, pg_temp.sal(30000, true));
  perform pg_temp.chk('1a April-September derived from the year-to-date ESI', pg_temp.line(j, 'ESI_EE'), 225);
  delete from hr.opening_balance where employee_id = ob1;

  -- ============================================================ 1b. half-yearly Professional Tax with the opening gross
  j := hr.statutory_detail(o, '2027-03-01', ob1, pg_temp.sal(30000));
  perform pg_temp.chk('1b PT on 30,000 alone', pg_temp.line(j, 'PT'), 180);
  insert into hr.opening_balance (org_id, employee_id, fy_start, as_of, ytd_gross, gross_oct_mar) values (o, ob1, '2026-04-01', '2026-12-01', 0, 60000);
  j := hr.statutory_detail(o, '2027-03-01', ob1, pg_temp.sal(30000));
  perform pg_temp.chk('1b PT with 60,000 earned before the switch', pg_temp.line(j, 'PT'), 1250);
  update hr.opening_balance set as_of = '2026-10-01' where employee_id = ob1;
  j := hr.statutory_detail(o, '2027-03-01', ob1, pg_temp.sal(30000));
  perform pg_temp.chk('1b nothing before the switch when the first month is October', pg_temp.line(j, 'PT'), 180);
  -- the September collection counts April-August from ytd_gross
  update hr.opening_balance set as_of = '2026-07-01', ytd_gross = 90000, gross_oct_mar = null where employee_id = ob1;
  j := hr.statutory_detail(o, '2026-09-01', ob1, pg_temp.sal(30000));
  perform pg_temp.chk('1b September PT counts the April-June salary from the file', pg_temp.line(j, 'PT'), 1250);
  delete from hr.opening_balance where employee_id = ob1;

  -- ============================================================ 1c. the import path carries the new columns
  perform pg_temp.as_user(uhr1);
  job := hr.opening_start(o, 'switch.xlsx', 2);
  j := hr.opening_chunk(job, '2026-12-01', jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'P2', 'ytd_gross', '60000', 'esi_oct_mar', '1500', 'gross_oct_mar', '60000'),
    jsonb_build_object('_row', 3, 'code', 'O1', 'ytd_gross', '1000', 'esi_oct_mar', 'abc')));
  if (j ->> 'imported')::int <> 1 or (j ->> 'failed')::int <> 1 or j::text not like '%ESI wage October to March must be a number%' then raise exception 'FAIL 1c: chunk result %', j; end if;
  perform pg_temp.as_user(uhr2);
  perform hr.opening_decide(job, true);
  perform pg_temp.sup();
  select esi_oct_mar, gross_oct_mar into v, v2 from hr.opening_balance where org_id = o and employee_id = p2;
  perform pg_temp.chk('1c esi_oct_mar stored', v, 1500);
  perform pg_temp.chk('1c gross_oct_mar stored', v2, 60000);
  j := hr.statutory_detail(o, '2027-03-01', p2, pg_temp.sal(30000));
  perform pg_temp.chk('1c imported figure reaches the half-year tax', pg_temp.line(j, 'PT'), 1250);

  -- ============================================================ 2. settlement and run in the same month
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
  j0 := hr._stat_calc(o, v_cur, f1, pg_temp.sal(30000));
  perform pg_temp.as_user(uhr2);
  perform hr.approve_ff(ff);
  perform pg_temp.sup();
  j1 := hr._stat_calc(o, v_cur, f1, pg_temp.sal(30000));
  select (tax ->> 'settlement_taxable')::numeric into fx from hr.full_final where id = ff;
  select ledger_tds into v from hr.full_final where id = ff;
  if v <= 0 then raise exception 'FAIL 2: the settlement carries no tax'; end if;
  perform pg_temp.chk('2a projected income now holds the settlement pay', (j1 -> 'tax' ->> 'projected_income')::numeric - (j0 -> 'tax' ->> 'projected_income')::numeric, fx);
  perform pg_temp.chk('2b already deducted now holds the settlement tax', (j1 -> 'tax' ->> 'already_deducted')::numeric - (j0 -> 'tax' ->> 'already_deducted')::numeric, v);
  -- the run does not deduct the settlement's tax again: its own TDS is annual tax on both less everything already deducted, split over the months left
  perform pg_temp.chk('2c run tax is annual tax less everything already deducted, over the months left', (j1 -> 'tax' ->> 'tds')::numeric, greatest(round(((j1 -> 'tax' ->> 'annual_tax')::numeric - (j1 -> 'tax' ->> 'already_deducted')::numeric) / greatest((j1 -> 'tax' ->> 'months_left')::numeric, 1)), 0));
  -- 2d taxable pay with no tax on it stays in the ledger for later months
  perform pg_temp.as_user(uhr1);
  sep := hr.start_separation(f2, 'retirement', v_lwd - 10, v_lwd, 'Superannuation');
  for it in select (x ->> 'id')::bigint as id from jsonb_array_elements(pg_temp.items(sep)) x loop perform hr.clear_item(it.id, 'cleared'); end loop;
  perform hr.complete_separation(sep);
  ff2 := hr.calculate_ff(sep);
  perform hr.add_ff_line(ff2, 'earning', 'Small payout', 100000, true, 'Test');
  perform hr.ff_no_salary_due(ff2, 'No salary due for the last month in this test');
  perform hr.submit_ff(ff2);
  perform pg_temp.as_user(uhr2);
  perform hr.approve_ff(ff2);
  perform pg_temp.sup();
  select ledger_tds, ledger_taxable into v, v2 from hr.full_final where id = ff2;
  perform pg_temp.chk('2d small settlement carries no tax', v, 0);
  perform pg_temp.chk('2d small settlement pay is remembered', v2, 100000);
  select l.taxable, l.tds into v, v2 from hr.stat_ledger l where l.org_id = o and l.employee_id = f2 and l.month = v_cur;
  perform pg_temp.chk('2d ledger taxable', v, 100000);
  perform pg_temp.chk('2d ledger tax', v2, 0);
  j1 := hr._stat_calc(o, (v_cur + interval '1 month')::date, f2, pg_temp.sal(30000));
  delete from hr.stat_ledger where org_id = o and employee_id = f2 and month = v_cur;
  j0 := hr._stat_calc(o, (v_cur + interval '1 month')::date, f2, pg_temp.sal(30000));
  perform pg_temp.chk('2d a later month projects the remembered pay', (j1 -> 'tax' ->> 'projected_income')::numeric - (j0 -> 'tax' ->> 'projected_income')::numeric, 100000);

  -- ============================================================ 3. sandwich
  insert into hr.shift (org_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, week_offs, is_default)
    values (o, 'General', '09:00', '18:00', 10, 240, 480, '{0}', true) returning id into sh;
  dd := today + 20;
  dd := dd + ((6 - extract(dow from dd)::int + 7) % 7);          -- a Saturday
  yr := extract(year from dd)::int;
  if extract(year from dd + 2) <> yr then dd := dd - 7; yr := extract(year from dd)::int; end if;
  perform pg_temp.as_user(uhr1);
  insert into hr.leave_type (org_id, code, name, annual_quota, sandwich_rule) values (o, 'SW', 'Sandwich leave', 20, true) returning id into sw;
  perform hr.allocate_year(o, yr);
  -- X: Monday approved first, then the Saturday (takes the Sunday); cancelling the Monday gives the Sunday back
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, xe, sw, dd, dd, 'Sat') returning id into ra;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, xe, sw, dd + 2, dd + 2, 'Mon') returning id into rb;
  perform hr.decide_leave(rb, true, null);
  perform hr.decide_leave(ra, true, null);
  perform pg_temp.chk('3a Saturday holds the Sunday', (select days from hr.leave_request where id = ra), 2);
  perform pg_temp.chk('3a balance 20 - 1 - 2', (select sum(days) from hr.leave_ledger where employee_id = xe and leave_type_id = sw and year = yr), 17);
  perform hr.cancel_leave(rb);
  perform pg_temp.chk('3a Saturday back to one day', (select days from hr.leave_request where id = ra), 1);
  perform pg_temp.chk('3a Sunday row gone', (select count(*) from hr.leave_day where request_id = ra), 1);
  perform pg_temp.chk('3a balance 19', (select sum(days) from hr.leave_ledger where employee_id = xe and leave_type_id = sw and year = yr), 19);
  -- cancelling the one that now stands alone gives everything back
  perform hr.cancel_leave(ra);
  perform pg_temp.chk('3a balance 20 at the end', (select sum(days) from hr.leave_ledger where employee_id = xe and leave_type_id = sw and year = yr), 20);
  -- Y: Saturday approved first, Monday second takes the Sunday; cancelling the Saturday gives it back
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, ye, sw, dd, dd, 'Sat') returning id into ra;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, ye, sw, dd + 2, dd + 2, 'Mon') returning id into rb;
  perform hr.decide_leave(ra, true, null);
  perform hr.decide_leave(rb, true, null);
  perform pg_temp.chk('3b Monday holds the Sunday', (select days from hr.leave_request where id = rb), 2);
  perform hr.cancel_leave(ra);
  perform pg_temp.chk('3b Monday back to one day', (select days from hr.leave_request where id = rb), 1);
  perform pg_temp.chk('3b only the Monday row', (select count(*) from hr.leave_day where request_id = rb and day = dd + 2), 1);
  perform pg_temp.chk('3b one day row', (select count(*) from hr.leave_day where request_id = rb), 1);
  perform pg_temp.chk('3b balance 19', (select sum(days) from hr.leave_ledger where employee_id = ye and leave_type_id = sw and year = yr), 19);
  -- Z: both pending, the second counts the Sunday; cancelling the first gives it back
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, ze, sw, dd, dd, 'Sat') returning id into ra;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, ze, sw, dd + 2, dd + 2, 'Mon') returning id into rb;
  perform pg_temp.chk('3c pending Monday counts the Sunday', (select days from hr.leave_request where id = rb), 2);
  perform hr.cancel_leave(ra);
  perform pg_temp.chk('3c pending Monday back to one day', (select days from hr.leave_request where id = rb), 1);
  -- W: rejecting the first does the same
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, we, sw, dd, dd, 'Sat') returning id into ra;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, we, sw, dd + 2, dd + 2, 'Mon') returning id into rb;
  perform pg_temp.chk('3d pending Monday counts the Sunday', (select days from hr.leave_request where id = rb), 2);
  perform hr.decide_leave(ra, false, 'no');
  perform pg_temp.chk('3d rejecting the Saturday frees the Sunday', (select days from hr.leave_request where id = rb), 1);
  perform hr.decide_leave(rb, true, null);
  perform pg_temp.chk('3d balance after approving the Monday alone', (select sum(days) from hr.leave_ledger where employee_id = we and leave_type_id = sw and year = yr), 19);
  perform pg_temp.sup();

  raise notice 'OK 0301: ESI October-March from opening figures, half-yearly PT with opening gross, import columns, settlement and run in the same month, taxable settlement without tax kept, sandwich recalculated on cancel and reject';
end $$;

rollback;
