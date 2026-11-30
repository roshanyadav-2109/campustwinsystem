-- Self-test for migration 0321: pay frequency, month totals for PF/ESI/PT/TDS across pay periods, pay in another currency, ESI ceiling for disability.
-- Every expected figure is worked by hand (rupee rounding rules fixed: PF/EPS round half up, ESI rounds up, month-to-date method).
-- Run via scripts/dry-run.py with the migration (it rolls back).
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

create or replace function pg_temp.l(c text, a numeric, pf boolean, esi boolean, tax boolean) returns jsonb language sql as $$
  select jsonb_build_object('code', c, 'kind', 'earning', 'amount', a, 'pf_wage', pf, 'esi_wage', esi, 'taxable', tax)
$$;
create or replace function pg_temp.rate(g numeric, e numeric, p numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('code', 'GROSS_RATE', 'kind', 'rate', 'amount', g), jsonb_build_object('code', 'ESI_RATE', 'kind', 'rate', 'amount', e),
                           jsonb_build_object('code', 'PF_RATE', 'kind', 'rate', 'amount', p))
$$;
create or replace function pg_temp.chk(lbl text, got numeric, want numeric) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: got %, wanted %', lbl, got, want; end if;
end $$;

-- one pay period for one person: calculates with the period context, then posts the figures as an approved run (as approval does)
create or replace function pg_temp.wk(o uuid, e bigint, st date, en date, lines jsonb, last boolean, pl integer, step integer default 7) returns jsonb language plpgsql as $$
declare rid bigint; c jsonb; l jsonb; freq text := case step when 7 then 'weekly' when 14 then 'fortnightly' else 'semi_monthly' end;
begin
  select id into rid from hr.payroll_run where org_id = o and period_start = st and period_end = en and frequency = freq;
  if rid is null then
    insert into hr.payroll_run (org_id, month, status, frequency, period_start, period_end, prepared_by) values (o, date_trunc('month', en)::date, 'draft', freq, st, en, null) returning id into rid;
  end if;
  c := hr._stat_calc(o, date_trunc('month', en)::date, e, lines, jsonb_build_object('run_id', rid, 'period_start', st, 'period_end', en, 'last', last, 'periods_left', pl, 'step', step));
  l := c -> 'ledger';
  insert into hr.stat_ledger_run (run_id, period_end, org_id, employee_id, month, state, gross, code_wage, basic_amt, hra_amt, pf_wage, eps_wage, edli_wage, esi_wage, taxable,
      pf_ee, vpf, eps_er, epf_er, edli_er, pf_admin, esi_ee, esi_er, esi_covered, pt, lwf_ee, lwf_er, tds, paid_days, ncp_days, wage_rate, nps_er)
  values (rid, en, o, e, date_trunc('month', en)::date, l ->> 'state', (l ->> 'gross')::numeric, (l ->> 'code_wage')::numeric, (l ->> 'basic_amt')::numeric, (l ->> 'hra_amt')::numeric,
      (l ->> 'pf_wage')::numeric, (l ->> 'eps_wage')::numeric, (l ->> 'edli_wage')::numeric, (l ->> 'esi_wage')::numeric, (l ->> 'taxable')::numeric,
      (l ->> 'pf_ee')::numeric, (l ->> 'vpf')::numeric, (l ->> 'eps_er')::numeric, (l ->> 'epf_er')::numeric, (l ->> 'edli_er')::numeric, (l ->> 'pf_admin')::numeric,
      (l ->> 'esi_ee')::numeric, (l ->> 'esi_er')::numeric, (l ->> 'esi_covered')::boolean, (l ->> 'pt')::numeric, (l ->> 'lwf_ee')::numeric, (l ->> 'lwf_er')::numeric,
      (l ->> 'tds')::numeric, 7, 0, (l ->> 'wage_rate')::numeric, 0);
  update hr.payroll_run set status = 'approved', approved_at = now() where id = rid;
  return l;
end $$;
create or replace function pg_temp.f(l jsonb, k text) returns numeric language sql as $$ select coalesce((l ->> k)::numeric, 0) $$;

do $$
declare
  ua uuid; ub uuid; upay uuid; uhr uuid; uhr2 uuid;
  o uuid; ka bigint; l jsonb; e record;
  eA bigint; eB bigint; eC bigint; eD bigint; eE bigint; eF bigint; eG bigint; eH bigint; eI bigint; eJ bigint; eK bigint; eK2 bigint;
  d date; i integer; want numeric[]; r jsonb; c jsonb; t1 numeric; ann numeric;
  s_std bigint; eL bigint; e4 bigint; e5 bigint; w4 bigint; w5 bigint; pid bigint;
  e1 bigint; e2 bigint; e3 bigint; w1 bigint; w2 bigint; w3 bigint; p record; n integer; tot numeric; bj jsonb;
begin
  select id into ua from auth.users order by created_at limit 1 offset 0;
  select id into uhr from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  insert into core.organisation (name, kind) values ('Sample — HR frequency', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample HR frequency', 'Delhi');
  insert into hr.role_grant (org_id, user_id, role) values (o, uhr, 'hr_head'), (o, upay, 'payroll'), (o, uhr2, 'hr_head');
  insert into hr.location (org_id, name, state) values (o, 'Bengaluru', 'Karnataka') returning id into ka;

  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values
    (o, 'A', 'A PF five weeks', '2024-01-01', 'male', true, false, false) returning id into eA;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'B', 'B ESI weekly', '2024-01-01', 'male', false, true, false) returning id into eB;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'C', 'C no disability', '2024-01-01', 'male', false, true, false) returning id into eC;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'D', 'D disability', '2024-01-01', 'male', false, true, false) returning id into eD;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'E', 'E disability above 25000', '2024-01-01', 'male', false, true, false) returning id into eE;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable, location_id) values (o, 'F', 'F PT 28000', '2024-01-01', 'male', false, false, true, ka) returning id into eF;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable, location_id) values (o, 'G', 'G PT 20000', '2024-01-01', 'male', false, false, true, ka) returning id into eG;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable, location_id) values (o, 'H', 'H PT five weeks 25000', '2024-01-01', 'male', false, false, true, ka) returning id into eH;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'I', 'I TDS', '2024-01-01', 'male', false, false, false) returning id into eI;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'J', 'J PF four weeks', '2024-01-01', 'male', true, false, false) returning id into eJ;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'K', 'K PF fortnightly', '2024-01-01', 'male', true, false, false) returning id into eK;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable, location_id) values (o, 'K2', 'K2 PT fortnightly', '2024-01-01', 'male', false, false, true, ka) returning id into eK2;

  -- ============================================================ A1. PF ceiling across five weekly periods of July 2026 (ceiling 15,000)
  -- weeks end 1, 8, 15, 22, 29 July; basic 4,000 a week (month total 20,000)
  want := null;
  l := pg_temp.wk(o, eA, '2026-06-25', '2026-07-01', jsonb_build_array(pg_temp.l('BASIC', 4000, true, false, false)), false, 40);
  perform pg_temp.chk('A1 w1 pf_ee', pg_temp.f(l, 'pf_ee'), 480);   perform pg_temp.chk('A1 w1 eps', pg_temp.f(l, 'eps_er'), 333);
  perform pg_temp.chk('A1 w1 epf', pg_temp.f(l, 'epf_er'), 147);    perform pg_temp.chk('A1 w1 edli', pg_temp.f(l, 'edli_er'), 20);
  perform pg_temp.chk('A1 w1 admin', pg_temp.f(l, 'pf_admin'), 20); perform pg_temp.chk('A1 w1 pf_wage', pg_temp.f(l, 'pf_wage'), 4000);
  l := pg_temp.wk(o, eA, '2026-07-02', '2026-07-08', jsonb_build_array(pg_temp.l('BASIC', 4000, true, false, false)), false, 39);
  perform pg_temp.chk('A1 w2 pf_ee', pg_temp.f(l, 'pf_ee'), 480);   perform pg_temp.chk('A1 w2 eps', pg_temp.f(l, 'eps_er'), 333);
  perform pg_temp.chk('A1 w2 epf', pg_temp.f(l, 'epf_er'), 147);
  l := pg_temp.wk(o, eA, '2026-07-09', '2026-07-15', jsonb_build_array(pg_temp.l('BASIC', 4000, true, false, false)), false, 38);
  perform pg_temp.chk('A1 w3 pf_ee', pg_temp.f(l, 'pf_ee'), 480);   perform pg_temp.chk('A1 w3 eps', pg_temp.f(l, 'eps_er'), 334);
  perform pg_temp.chk('A1 w3 epf', pg_temp.f(l, 'epf_er'), 146);    perform pg_temp.chk('A1 w3 edli', pg_temp.f(l, 'edli_er'), 20);
  l := pg_temp.wk(o, eA, '2026-07-16', '2026-07-22', jsonb_build_array(pg_temp.l('BASIC', 4000, true, false, false)), false, 37);
  perform pg_temp.chk('A1 w4 pf_ee', pg_temp.f(l, 'pf_ee'), 360);   perform pg_temp.chk('A1 w4 eps', pg_temp.f(l, 'eps_er'), 250);
  perform pg_temp.chk('A1 w4 epf', pg_temp.f(l, 'epf_er'), 110);    perform pg_temp.chk('A1 w4 edli', pg_temp.f(l, 'edli_er'), 15);
  perform pg_temp.chk('A1 w4 admin', pg_temp.f(l, 'pf_admin'), 15); perform pg_temp.chk('A1 w4 pf_wage', pg_temp.f(l, 'pf_wage'), 3000);
  l := pg_temp.wk(o, eA, '2026-07-23', '2026-07-29', jsonb_build_array(pg_temp.l('BASIC', 4000, true, false, false)), true, 36);
  perform pg_temp.chk('A1 w5 pf_ee', pg_temp.f(l, 'pf_ee'), 0);     perform pg_temp.chk('A1 w5 eps', pg_temp.f(l, 'eps_er'), 0);
  perform pg_temp.chk('A1 w5 epf', pg_temp.f(l, 'epf_er'), 0);      perform pg_temp.chk('A1 w5 pf_wage', pg_temp.f(l, 'pf_wage'), 0);
  -- the month row of the ledger is the sum: PF 12% of 15,000 = 1,800; EPS 8.33% of 15,000 = 1,249.5 rounded = 1,250
  perform hr._stat_roll(o, '2026-07-01', array[eA]);
  select * into e from hr.stat_ledger where org_id = o and employee_id = eA and month = '2026-07-01';
  perform pg_temp.chk('A1 month pf_ee', e.pf_ee, 1800); perform pg_temp.chk('A1 month eps', e.eps_er, 1250); perform pg_temp.chk('A1 month epf', e.epf_er, 550);
  perform pg_temp.chk('A1 month pf_wage', e.pf_wage, 15000); perform pg_temp.chk('A1 month gross', e.gross, 20000);
  perform pg_temp.chk('A1 month edli', e.edli_er, 75);

  -- ============================================================ A1b. four weekly periods of October 2026 (ceiling 25,000 from 17 Sep 2026): 16,000 is under it
  for i in 0..3 loop
    l := pg_temp.wk(o, eJ, date '2026-10-01' + 7 * i, date '2026-10-07' + 7 * i, jsonb_build_array(pg_temp.l('BASIC', 4000, true, false, false)), i = 3, 40 - i);
    perform pg_temp.chk('A1b w' || i || ' pf_ee', pg_temp.f(l, 'pf_ee'), 480);
  end loop;
  perform hr._stat_roll(o, '2026-10-01', array[eJ]);
  perform pg_temp.chk('A1b month pf_ee', (select pf_ee from hr.stat_ledger where employee_id = eJ and month = '2026-10-01'), 1920);

  -- ============================================================ A2. ESI on weekly periods: rounding up on the month-to-date total
  want := array[35, 35, 34, 35, 35];
  for i in 0..4 loop
    l := pg_temp.wk(o, eB, date '2026-06-25' + 7 * i, date '2026-07-01' + 7 * i,
           jsonb_build_array(pg_temp.l('ESIW', 4615, false, true, false)) || pg_temp.rate(20000, 20000, 0), i = 4, 40 - i);
    perform pg_temp.chk('A2 w' || i || ' esi_ee', pg_temp.f(l, 'esi_ee'), want[i + 1]);
    perform pg_temp.chk('A2 w' || i || ' esi_er', pg_temp.f(l, 'esi_er'), 150);
    perform pg_temp.chk('A2 w' || i || ' esi_wage', pg_temp.f(l, 'esi_wage'), 4615);
  end loop;
  perform hr._stat_roll(o, '2026-07-01', array[eB]);
  select * into e from hr.stat_ledger where employee_id = eB and month = '2026-07-01';
  perform pg_temp.chk('A2 month esi_ee', e.esi_ee, 174); perform pg_temp.chk('A2 month esi_er', e.esi_er, 750); perform pg_temp.chk('A2 month esi_wage', e.esi_wage, 23075);

  -- ============================================================ A3. ESI ceiling for a person with disability (25,000 instead of 21,000)
  insert into hr.employee_stat (org_id, employee_id, esi_disability) values (o, eD, true), (o, eE, true);
  r := hr.statutory_for_run(o, '2026-10-01', eC, jsonb_build_array(pg_temp.l('ESIW', 23000, false, true, false)) || pg_temp.rate(23000, 23000, 0));
  perform pg_temp.chk('A3 no flag: ESI_EE', (select coalesce(sum((x ->> 'amount')::numeric), 0) from jsonb_array_elements(r -> 'lines') x where x ->> 'code' = 'ESI_EE'), 0);
  r := hr.statutory_for_run(o, '2026-10-01', eD, jsonb_build_array(pg_temp.l('ESIW', 23000, false, true, false)) || pg_temp.rate(23000, 23000, 0));
  perform pg_temp.chk('A3 flag: ESI_EE', (select sum((x ->> 'amount')::numeric) from jsonb_array_elements(r -> 'lines') x where x ->> 'code' = 'ESI_EE'), 173);
  perform pg_temp.chk('A3 flag: ESI_ER', (select sum((x ->> 'amount')::numeric) from jsonb_array_elements(r -> 'lines') x where x ->> 'code' = 'ESI_ER'), 748);
  r := hr.statutory_for_run(o, '2026-10-01', eE, jsonb_build_array(pg_temp.l('ESIW', 26000, false, true, false)) || pg_temp.rate(26000, 26000, 0));
  perform pg_temp.chk('A3 flag above 25000: ESI_EE', (select coalesce(sum((x ->> 'amount')::numeric), 0) from jsonb_array_elements(r -> 'lines') x where x ->> 'code' = 'ESI_EE'), 0);
  if hr.rate('esi_wage_limit_disabled', '2026-10-01') <> 25000 then raise exception 'FAIL A3: rate row'; end if;

  -- ============================================================ A4. Professional Tax once a month, in the last period, on the month total (Karnataka: Rs 200 from 25,000)
  for i in 0..3 loop     -- October 2026, four weeks of 7,000 = 28,000
    l := pg_temp.wk(o, eF, date '2026-10-01' + 7 * i, date '2026-10-07' + 7 * i, jsonb_build_array(pg_temp.l('BASIC', 7000, false, false, false)), i = 3, 40 - i);
    perform pg_temp.chk('A4 F w' || i || ' pt', pg_temp.f(l, 'pt'), case when i = 3 then 200 else 0 end);
    l := pg_temp.wk(o, eG, date '2026-10-01' + 7 * i, date '2026-10-07' + 7 * i, jsonb_build_array(pg_temp.l('BASIC', 5000, false, false, false)), i = 3, 40 - i);
    perform pg_temp.chk('A4 G w' || i || ' pt', pg_temp.f(l, 'pt'), 0);
  end loop;
  for i in 0..4 loop     -- July 2026, five weeks of 5,000 = 25,000: the first four weeks alone (20,000) would not attract PT
    l := pg_temp.wk(o, eH, date '2026-06-25' + 7 * i, date '2026-07-01' + 7 * i, jsonb_build_array(pg_temp.l('BASIC', 5000, false, false, false)), i = 4, 40 - i);
    perform pg_temp.chk('A4 H w' || i || ' pt', pg_temp.f(l, 'pt'), case when i = 4 then 200 else 0 end);
  end loop;
  perform hr._stat_roll(o, '2026-10-01', array[eF, eG]);
  perform pg_temp.chk('A4 month F pt', (select pt from hr.stat_ledger where employee_id = eF and month = '2026-10-01'), 200);

  -- ============================================================ A4b. fortnightly: two periods end 14 and 28 October
  l := pg_temp.wk(o, eK, '2026-10-01', '2026-10-14', jsonb_build_array(pg_temp.l('BASIC', 8000, true, false, false)), false, 20, 14);
  perform pg_temp.chk('A4b K p1 pf_ee', pg_temp.f(l, 'pf_ee'), 960);
  l := pg_temp.wk(o, eK, '2026-10-15', '2026-10-28', jsonb_build_array(pg_temp.l('BASIC', 8000, true, false, false)), true, 19, 14);
  perform pg_temp.chk('A4b K p2 pf_ee', pg_temp.f(l, 'pf_ee'), 960);
  l := pg_temp.wk(o, eK2, '2026-10-01', '2026-10-14', jsonb_build_array(pg_temp.l('BASIC', 14000, false, false, false)), false, 20, 14);
  perform pg_temp.chk('A4b K2 p1 pt', pg_temp.f(l, 'pt'), 0);
  l := pg_temp.wk(o, eK2, '2026-10-15', '2026-10-28', jsonb_build_array(pg_temp.l('BASIC', 14000, false, false, false)), true, 19, 14);
  perform pg_temp.chk('A4b K2 p2 pt', pg_temp.f(l, 'pt'), 200);

  -- ============================================================ A4c. semi-monthly: 1st-15th and 16th-end of October; basic 13,000 each half (ceiling 25,000 from 17 Sep 2026)
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable, location_id) values (o, 'L', 'L semi-monthly', '2024-01-01', 'male', true, false, true, ka) returning id into eL;
  l := pg_temp.wk(o, eL, '2026-10-01', '2026-10-15', jsonb_build_array(pg_temp.l('BASIC', 13000, true, false, false)), false, 12, 15);
  perform pg_temp.chk('A4c p1 pf_ee', pg_temp.f(l, 'pf_ee'), 1560);   -- 12% of 13,000
  perform pg_temp.chk('A4c p1 pf_wage', pg_temp.f(l, 'pf_wage'), 13000); perform pg_temp.chk('A4c p1 pt', pg_temp.f(l, 'pt'), 0);
  l := pg_temp.wk(o, eL, '2026-10-16', '2026-10-31', jsonb_build_array(pg_temp.l('BASIC', 13000, true, false, false)), true, 11, 15);
  perform pg_temp.chk('A4c p2 pf_ee', pg_temp.f(l, 'pf_ee'), 1440);   -- 12% of the 25,000 ceiling = 3,000, less 1,560 taken
  perform pg_temp.chk('A4c p2 pf_wage', pg_temp.f(l, 'pf_wage'), 12000); perform pg_temp.chk('A4c p2 pt', pg_temp.f(l, 'pt'), 200);   -- month total 26,000

  -- ============================================================ A5. TDS per period: annual projection divided by the periods left
  -- July 2026, weekly taxable 40,000 (new regime): 40 periods from the first one to 31 March 2027 (273 days after 1 July / 7 = 39, plus this one)
  c := hr._stat_calc(o, '2026-07-01', eI, jsonb_build_array(pg_temp.l('BASIC', 40000, false, false, true)), jsonb_build_object('run_id', 0, 'period_start', '2026-06-25', 'period_end', '2026-07-01', 'last', false, 'periods_left', 40, 'step', 7));
  ann := (c -> 'tax' ->> 'annual_tax')::numeric;
  if ann <= 0 then raise exception 'FAIL A5: no tax projected'; end if;
  perform pg_temp.chk('A5 w1 months_left', (c -> 'tax' ->> 'months_left')::numeric, 40);
  perform pg_temp.chk('A5 w1 projected income', (c -> 'tax' ->> 'projected_income')::numeric, 1600000);
  perform pg_temp.chk('A5 w1 tds', (c -> 'ledger' ->> 'tds')::numeric, round(ann / 40));
  l := pg_temp.wk(o, eI, '2026-06-25', '2026-07-01', jsonb_build_array(pg_temp.l('BASIC', 40000, false, false, true)), false, 40);
  t1 := (l ->> 'tds')::numeric;
  c := hr._stat_calc(o, '2026-07-01', eI, jsonb_build_array(pg_temp.l('BASIC', 40000, false, false, true)), jsonb_build_object('run_id', 0, 'period_start', '2026-07-02', 'period_end', '2026-07-08', 'last', false, 'periods_left', 39, 'step', 7));
  perform pg_temp.chk('A5 w2 same annual tax', (c -> 'tax' ->> 'annual_tax')::numeric, ann);
  perform pg_temp.chk('A5 w2 already deducted', (c -> 'tax' ->> 'already_deducted')::numeric, t1);
  perform pg_temp.chk('A5 w2 tds', (c -> 'ledger' ->> 'tds')::numeric, round((ann - t1) / 39));
  perform pg_temp.chk('A5 w2 projected income', (c -> 'tax' ->> 'projected_income')::numeric, 1600000);

  -- ============================================================ B. whole runs: weekly INR person and a USD person (pay in another currency)
  update hr.payroll_run set status = 'reversed', reversed_at = now(), reverse_reason = 'engine test periods' where org_id = o;   -- the period rows above were only for the engine checks
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.seed_pay_defaults(o);
  select id into s_std from hr.pay_structure where org_id = o and name = 'Standard (private)';
  reset role;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'W1', 'Weekly INR', '2024-01-01', 'male', true, false, false) returning id into e1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'W2', 'Weekly USD', '2024-01-01', 'male', false, false, false) returning id into e2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'W3', 'Monthly person', '2024-01-01', 'male', false, false, false) returning id into e3;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'W4', 'Weekly revised mid-week', '2024-01-01', 'male', false, false, false) returning id into e4;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, pf_applicable, esi_applicable, pt_applicable) values (o, 'W5', 'Weekly revised later', '2024-01-01', 'male', false, false, false) returning id into e5;
  insert into hr.attendance (org_id, employee_id, day, status)
  select o, x.id, g::date, 'present' from hr.employee x, generate_series('2026-07-25'::date, '2026-10-31'::date, interval '1 day') g
   where x.org_id = o and x.code in ('W1', 'W2', 'W3', 'W4', 'W5') and extract(dow from g) <> 0;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.assign_pay(e1, '2025-01-01', s_std, 60000);
  perform hr.assign_pay(e2, '2025-01-01', s_std, 6000);     -- 6,000 US dollars a month
  perform hr.assign_pay(e3, '2025-01-01', s_std, 60000);
  perform hr.assign_pay(e5, '2025-01-01', s_std, 60000);
  perform hr.set_pay_option(e5, 'INR', 'weekly');
  perform hr.set_pay_option(e1, 'INR', 'weekly');
  perform hr.set_pay_option(e2, 'USD', 'weekly', null, true);
  if (hr.pay_option_get(e2) ->> 'esi_disability')::boolean is not true then raise exception 'FAIL B0: flag not saved'; end if;
  if hr.pay_option_get(e2) ->> 'effective_frequency' <> 'weekly' then raise exception 'FAIL B0: frequency'; end if;
  -- period rules
  if pg_temp.denied(format($f$select hr.create_period_run(%L, 'weekly', '2026-07-30', '2026-08-04')$f$, o)) is not true then raise exception 'FAIL B1: a 6-day week was accepted'; end if;
  if pg_temp.denied(format($f$select hr.create_period_run(%L, 'monthly', '2026-07-30', '2026-08-05')$f$, o)) is not true then raise exception 'FAIL B1: monthly accepted as a period'; end if;
  w1 := hr.create_period_run(o, 'weekly', '2026-07-30', '2026-08-05');
  w2 := hr.create_period_run(o, 'weekly', '2026-08-06', '2026-08-12');
  if pg_temp.denied(format($f$select hr.create_period_run(%L, 'weekly', '2026-08-03', '2026-08-09')$f$, o)) is not true then raise exception 'FAIL B1: overlapping week accepted'; end if;
  -- the USD person has no rate yet
  if pg_temp.denied(format('select hr.calculate_run(%s)', w1)) is not true then raise exception 'FAIL B2: calculated without an exchange rate'; end if;
  perform hr.set_run_fx(w1, 'USD', 83.5, 'Rate of the day');
  perform hr.calculate_run(w1);
  -- the second week cannot be calculated before the first is approved
  perform hr.set_run_fx(w2, 'USD', 84, null);
  if pg_temp.denied(format('select hr.calculate_run(%s)', w2)) is not true then raise exception 'FAIL B3: week 2 calculated before week 1 was approved'; end if;
  reset role;

  -- weekly INR person: 60,000 a month x 12 / 52 = 13,846.15 a week. basic 30,000, HRA 12,000, conveyance 1,600, special 16,400.
  select * into p from hr.payslip where run_id = w1 and employee_id = e1;
  perform pg_temp.chk('B4 INR gross', p.gross_pay, 13846);       -- 6,923 + 2,769 + 369 + 3,785
  perform pg_temp.chk('B4 INR basic', (select amount from hr.payslip_line where payslip_id = p.id and code = 'BASIC'), 6923);
  perform pg_temp.chk('B4 INR special', (select amount from hr.payslip_line where payslip_id = p.id and code = 'SPECIAL'), 3785);
  perform pg_temp.chk('B4 INR PF', (select amount from hr.payslip_line where payslip_id = p.id and code = 'PF_EE'), 831);   -- 12% of 6,923
  if p.currency <> 'INR' or p.period_start <> '2026-07-30' or p.period_end <> '2026-08-05' then raise exception 'FAIL B4: period or currency on the payslip'; end if;
  if (select month from hr.payroll_run where id = w1) <> '2026-08-01' then raise exception 'FAIL B4: run month is not the month of the period end'; end if;
  -- USD person: 6,000 a month: basic 3,000, HRA 1,200, conveyance 1,600, special 200; x 12 / 52 each; rate 83.5
  select * into p from hr.payslip where run_id = w1 and employee_id = e2;
  perform pg_temp.chk('B5 USD basic usd', (select amount_fx from hr.payslip_line where payslip_id = p.id and code = 'BASIC'), 692.31);
  perform pg_temp.chk('B5 USD basic inr', (select amount from hr.payslip_line where payslip_id = p.id and code = 'BASIC'), 57808);
  perform pg_temp.chk('B5 USD hra inr', (select amount from hr.payslip_line where payslip_id = p.id and code = 'HRA'), 23123);
  perform pg_temp.chk('B5 USD conv inr', (select amount from hr.payslip_line where payslip_id = p.id and code = 'CONV'), 30831);
  perform pg_temp.chk('B5 USD special inr', (select amount from hr.payslip_line where payslip_id = p.id and code = 'SPECIAL'), 3854);
  perform pg_temp.chk('B5 USD gross inr', p.gross_pay, 115616);
  perform pg_temp.chk('B5 USD gross usd', p.gross_fx, 1384.61);
  perform pg_temp.chk('B5 USD rate', p.fx_rate, 83.5);
  if p.currency <> 'USD' then raise exception 'FAIL B5: currency'; end if;
  perform pg_temp.chk('B5 USD net inr', p.net_pay, p.gross_pay - (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = p.id and kind = 'deduction'));
  perform pg_temp.chk('B5 USD net usd', p.net_fx, p.gross_fx - (select coalesce(sum(amount_fx), 0) from hr.payslip_line where payslip_id = p.id and kind = 'deduction'));
  -- the monthly person is not in a weekly run
  if exists (select 1 from hr.payslip where run_id = w1 and employee_id = e3) then raise exception 'FAIL B6: a monthly person is in the weekly run'; end if;
  perform pg_temp.chk('B6 run count', (select employee_count from hr.payroll_run where id = w1), 3);

  -- submit, approve (another person), bank file leaves the USD person out
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.submit_run(w1);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.approve_run(w1);
  bj := hr.bank_check(w1, 'generic');
  if not exists (select 1 from jsonb_array_elements(bj -> 'skipped') x where x ->> 'name' = 'Weekly USD' and x ->> 'reason' = 'Paid outside the system (USD)') then
    raise exception 'FAIL B7: USD person not listed as paid outside the system: %', bj -> 'skipped'; end if;
  reset role;
  perform pg_temp.chk('B7 week 1 PF in month ledger', (select pf_ee from hr.stat_ledger where employee_id = e1 and month = '2026-08-01'), 831);

  -- week 2 and week 3
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.calculate_run(w2);
  perform hr.submit_run(w2);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.approve_run(w2);
  reset role;
  select * into e from hr.stat_ledger where employee_id = e1 and month = '2026-08-01';
  perform pg_temp.chk('B8 two weeks PF', e.pf_ee, 1662);          -- 12% of 13,846 = 1,661.52
  perform pg_temp.chk('B8 two weeks PF wage', e.pf_wage, 13846);
  perform pg_temp.chk('B8 two weeks gross', e.gross, 27692);
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  w3 := hr.create_period_run(o, 'weekly', '2026-08-13', '2026-08-19');
  perform hr.set_run_fx(w3, 'USD', 84, null);
  perform hr.calculate_run(w3);
  perform hr.submit_run(w3);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.approve_run(w3);
  reset role;
  -- week 3: cumulative 20,769 is above the 15,000 ceiling: 12% of 15,000 = 1,800 less 1,662 already taken = 138
  perform pg_temp.chk('B9 week 3 PF', (select amount from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = w3 and s.employee_id = e1 and l.code = 'PF_EE'), 138);
  select * into e from hr.stat_ledger where employee_id = e1 and month = '2026-08-01';
  perform pg_temp.chk('B9 month PF', e.pf_ee, 1800);
  perform pg_temp.chk('B9 month PF wage', e.pf_wage, 15000);
  -- the USD person: ledger is in rupees, one row for the month, with the rate of each week
  perform pg_temp.chk('B9 USD week 2 rate', (select fx_rate from hr.payslip where run_id = w2 and employee_id = e2), 84);
  perform pg_temp.chk('B9 USD ledger gross', (select gross from hr.stat_ledger where employee_id = e2 and month = '2026-08-01'),
    (select sum(gross_pay) from hr.payslip where employee_id = e2 and run_id in (w1, w2, w3)));
  -- the journal is in rupees and says so
  if (hr._acct_build(w1, 'run') ->> 'narration') !~ 'rupee equivalent of USD' then raise exception 'FAIL B10: journal note: %', hr._acct_build(w1, 'run') ->> 'narration'; end if;
  if (hr._acct_build(w1, 'run') ->> 'balanced')::boolean is not true then raise exception 'FAIL B10: journal not balanced'; end if;
  -- week 2 cannot be reversed while week 3 stands; reversing week 3 takes its figures out of the month
  perform set_config('request.jwt.claims', json_build_object('sub', uhr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.reverse_run(%s, 'test')$f$, w2)) is not true then raise exception 'FAIL B11: reversed week 2 before week 3'; end if;
  perform hr.reverse_run(w3, 'test reversal');
  reset role;
  perform pg_temp.chk('B11 month PF after reversal', (select pf_ee from hr.stat_ledger where employee_id = e1 and month = '2026-08-01'), 1662);
  perform pg_temp.chk('B11 month rows', (select count(*) from hr.stat_ledger_run where run_id = w3), 0);

  -- ============================================================ C. weekly and semi-monthly runs honour revisions, arrears and manual loss of pay
  -- C1 arrears: W5's pay was raised to 66,000 from 1 Aug after weeks 1 and 2 were approved
  update hr.payroll_setting set arrears_months = 3 where org_id = o;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.assign_pay(e5, '2026-08-01', s_std, 66000, null, null, null, null, '[]'::jsonb, 'Revision');
  -- C2 mid-week revision: W4 earns 60,000 until 8 Oct and 90,000 from 9 Oct (1 day old, 6 days new in the week 8-14 Oct)
  perform hr.assign_pay(e4, '2025-01-01', s_std, 60000);
  perform hr.assign_pay(e4, '2026-10-09', s_std, 90000, null, null, null, null, '[]'::jsonb, 'Revision');
  perform hr.set_pay_option(e4, 'INR', 'weekly');
  w4 := hr.create_period_run(o, 'weekly', '2026-10-08', '2026-10-14');
  perform hr.set_run_fx(w4, 'USD', 85, null);
  perform hr.calculate_run(w4);
  reset role;
  -- C2: monthly figures weighted over the 7 days: basic 42,857, HRA 17,143, conveyance 1,600, special 24,114; x 12 / 52
  select id into pid from hr.payslip where run_id = w4 and employee_id = e4;
  perform pg_temp.chk('C2 basic', (select amount from hr.payslip_line where payslip_id = pid and code = 'BASIC'), 9890);
  perform pg_temp.chk('C2 hra', (select amount from hr.payslip_line where payslip_id = pid and code = 'HRA'), 3956);
  perform pg_temp.chk('C2 special', (select amount from hr.payslip_line where payslip_id = pid and code = 'SPECIAL'), 5565);
  perform pg_temp.chk('C2 gross', (select gross_pay from hr.payslip where id = pid), 19780);
  -- C1: arrears of week 2 (all new: basic 692, HRA 277, special 415) and week 1 (2 old days, 5 new: basic 495, HRA 198, special 296)
  select id into pid from hr.payslip where run_id = w4 and employee_id = e5;
  perform pg_temp.chk('C1 arrears basic', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = pid and code = 'BASIC' and arrears_month is not null), 1187);
  perform pg_temp.chk('C1 arrears hra', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = pid and code = 'HRA' and arrears_month is not null), 475);
  perform pg_temp.chk('C1 arrears special', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = pid and code = 'SPECIAL' and arrears_month is not null), 711);
  perform pg_temp.chk('C1 arrears conv', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = pid and code = 'CONV' and arrears_month is not null), 0);
  perform pg_temp.chk('C1 arrears periods', (select count(distinct arrears_month) from hr.payslip_line where payslip_id = pid and arrears_month is not null), 2);
  perform pg_temp.chk('C1 arrears week 2 key', (select count(*) from hr.payslip_line where payslip_id = pid and arrears_month = '2026-08-06'), 3);
  -- C3 semi-monthly with a manual loss-of-pay override: 3.1 days for October is 1.5 days in 15 of 31 days
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.set_lop(e3, '2026-10-01', 3.1, 'Unpaid leave outside the system');
  perform hr.set_pay_option(e3, 'INR', 'semi_monthly');
  w5 := hr.create_period_run(o, 'semi_monthly', '2026-10-01', '2026-10-15');
  perform hr.calculate_run(w5);
  reset role;
  select * into p from hr.payslip where run_id = w5 and employee_id = e3;
  perform pg_temp.chk('C3 lop', p.lop_days, 1.5);
  perform pg_temp.chk('C3 paid days', p.paid_days, 13.5);
  perform pg_temp.chk('C3 basic', (select amount from hr.payslip_line where payslip_id = p.id and code = 'BASIC'), 13500);   -- 30,000 x half x 13.5 / 15
  perform pg_temp.chk('C3 hra', (select amount from hr.payslip_line where payslip_id = p.id and code = 'HRA'), 5400);
  perform pg_temp.chk('C3 conv', (select amount from hr.payslip_line where payslip_id = p.id and code = 'CONV'), 720);
  perform pg_temp.chk('C3 special', (select amount from hr.payslip_line where payslip_id = p.id and code = 'SPECIAL'), 7380);
  perform pg_temp.chk('C3 gross', p.gross_pay, 27000);
  perform pg_temp.chk('C3 only this person', (select employee_count from hr.payroll_run where id = w5), 1);
  -- the screens' helper functions
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform pg_temp.chk('C4 outside list', (select count(*) from hr.run_outside(w4)), 1);
  perform pg_temp.chk('C4 options list', (select count(*) from hr.pay_options_list(o) where currency = 'USD' and esi_disability), 1);
  reset role;

  raise notice 'test-0321 OK';
end $$;
rollback;
