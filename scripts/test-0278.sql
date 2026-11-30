-- Eternity HR phase 4 self-test (migration 0278): statutory work with hand-worked cases.
-- Run through scripts/dry-run.py with the migration (it rolls back), or after the migration is applied.
-- Any failure raises 'FAIL ...'. Ends with a notice.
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

-- pay lines: basic (counts as PF and ESI wage), house rent allowance and special allowance (ESI wage, not PF wage)
create or replace function pg_temp.ln(b numeric, h numeric, s numeric) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', b, 'pf_wage', true,  'esi_wage', true, 'taxable', true),
    jsonb_build_object('code', 'HRA',   'kind', 'earning', 'amount', h, 'pf_wage', false, 'esi_wage', true, 'taxable', true),
    jsonb_build_object('code', 'SPL',   'kind', 'earning', 'amount', s, 'pf_wage', false, 'esi_wage', true, 'taxable', true))
$$;
create or replace function pg_temp.amt(r jsonb, c text) returns numeric language sql as $$
  select (x ->> 'amount')::numeric from jsonb_array_elements(r -> 'lines') x where x ->> 'code' = c limit 1
$$;
create or replace function pg_temp.chk(lbl text, got numeric, want numeric) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: got %, wanted %', lbl, got, want; end if;
end $$;
create or replace function pg_temp.has_note(r jsonb, pat text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements_text(r -> 'notes') n where n ~* pat)
$$;
grant execute on function pg_temp.ln(numeric, numeric, numeric), pg_temp.amt(jsonb, text), pg_temp.chk(text, numeric, numeric),
  pg_temp.has_note(jsonb, text) to public;

do $$
declare
  ua uuid; ub uuid; o1 uuid; o2 uuid;
  l_mh bigint; l_ka bigint; l_wb bigint; l_tn bigint; l_kl bigint; l_dl bigint;
  a bigint; a2 bigint; b bigint; fem bigint; ka bigint; wb bigint; tn bigint; kl bigint; dl bigint; old_a bigint; noeps bigint; vp bigint; nopf bigint;
  esi bigint; fy bigint; og bigint; jn bigint; ft bigint; gr1 bigint; gr2 bigint; gr3 bigint; gr4 bigint; gr5 bigint; wr bigint; dflt bigint;
  b1 bigint; b2 bigint; b3 bigint; b4 bigint;
  r jsonb; j jsonb; n numeric; t text; d date; m date; i int; t0 timestamptz; item bigint; decl bigint; sumpt numeric; sumtds numeric;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into ub from auth.users where id <> ua order by created_at limit 1;
  if ub is null then raise exception 'SETUP: need two logins on this project'; end if;

  insert into core.organisation (name, kind) values ('Sample — HR statutory one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR statutory two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, ub, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'payroll');
  insert into hr.settings (org_id, brand_name, default_state) values (o1, 'Sample statutory', 'Karnataka');

  insert into hr.location (org_id, name, state) values (o1, 'Mumbai', 'Maharashtra') returning id into l_mh;
  insert into hr.location (org_id, name, state) values (o1, 'Bengaluru', 'Karnataka') returning id into l_ka;
  insert into hr.location (org_id, name, state) values (o1, 'Kolkata', 'West Bengal') returning id into l_wb;
  insert into hr.location (org_id, name, state) values (o1, 'Chennai', 'Tamil Nadu') returning id into l_tn;
  insert into hr.location (org_id, name, state) values (o1, 'Kochi', 'Kerala') returning id into l_kl;
  insert into hr.location (org_id, name, state) values (o1, 'Delhi', 'Delhi') returning id into l_dl;

  -- people (gender, joining date, work place)
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id, date_of_birth) values (o1, 'A1', 'Asha Patel', '2022-01-01', 'male', l_mh, '1990-05-05') returning id into a;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id, date_of_birth) values (o1, 'A2', 'Big Earner', '2022-01-01', 'male', l_mh, '1990-05-05') returning id into a2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id, date_of_birth, user_id) values (o1, 'B1', 'Bina Shah', '2022-01-01', 'female', l_mh, '1990-05-05', ub) returning id into fem;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'K1', 'Kiran Rao', '2022-01-01', 'male', l_ka) returning id into ka;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'W1', 'Wasim Bose', '2022-01-01', 'male', l_wb) returning id into wb;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'T1', 'Tara Iyer', '2022-01-01', 'female', l_tn) returning id into tn;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'L1', 'Latha Nair', '2022-01-01', 'female', l_kl) returning id into kl;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'D1', 'Dev Singh', '2022-01-01', 'male', l_dl) returning id into dl;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id, date_of_birth) values (o1, 'N1', 'Old Timer', '2000-01-01', 'male', l_mh, '1960-01-01') returning id into old_a;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'V1', 'Vpf Person', '2022-01-01', 'male', l_dl) returning id into vp;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id, pf_applicable) values (o1, 'P0', 'No Pf', '2022-01-01', 'male', l_dl, false) returning id into nopf;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id, esi_applicable) values (o1, 'E1', 'Esi Person', '2022-01-01', 'male', l_dl, true) returning id into esi;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'F1', 'Full Year', '2022-01-01', 'male', l_mh) returning id into fy;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'G1', 'Old Regime', '2022-01-01', 'male', l_mh) returning id into og;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'J1', 'Mid Year Joiner', '2026-10-01', 'male', l_dl) returning id into jn;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender) values (o1, 'X1', 'No Place', '2022-01-01', 'male') returning id into dflt;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'R1', 'Rule Fifty', '2022-01-01', 'male', l_dl) returning id into wr;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'GR1', 'Grat One', '2020-01-01', l_dl) returning id into gr1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'GR2', 'Grat Two', '2023-01-01', l_dl) returning id into gr2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'GR3', 'Grat Fixed', '2025-06-01', l_dl) returning id into gr3;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'GR4', 'Grat Cap', '2010-01-01', l_dl) returning id into gr4;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'B11', 'Bonus One', '2025-01-01', l_dl) returning id into b1;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'B12', 'Bonus Two', '2025-01-01', l_dl) returning id into b2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'B13', 'Bonus Three', '2025-01-01', l_dl) returning id into b3;
  insert into hr.employee (org_id, code, full_name, date_of_joining, location_id) values (o1, 'B14', 'Bonus Four', '2026-04-01', l_dl) returning id into b4;
  update hr.employee set pt_applicable = false where id in (gr1, gr2, gr3, gr4, b1, b2, b3, b4);

  -- ============================================================ PF
  -- below the ceiling (November 2026: ceiling Rs 25,000): wages Rs 20,000
  r := hr.statutory_for_run(o1, '2026-11-01', a, pg_temp.ln(20000, 8000, 0));
  perform pg_temp.chk('pf ee', pg_temp.amt(r, 'PF_EE'), 2400);
  perform pg_temp.chk('eps', pg_temp.amt(r, 'EPS_ER'), 1666);
  perform pg_temp.chk('epf er', pg_temp.amt(r, 'PF_ER'), 734);
  perform pg_temp.chk('edli', pg_temp.amt(r, 'EDLI_ER'), 100);
  perform pg_temp.chk('admin', pg_temp.amt(r, 'PF_ADMIN'), 100);
  -- above the ceiling: wages Rs 40,000 -> capped at 25,000
  r := hr.statutory_for_run(o1, '2026-11-01', a2, pg_temp.ln(40000, 20000, 0));
  perform pg_temp.chk('pf ee cap', pg_temp.amt(r, 'PF_EE'), 3000);
  perform pg_temp.chk('eps cap', pg_temp.amt(r, 'EPS_ER'), 2083);
  perform pg_temp.chk('epf er cap', pg_temp.amt(r, 'PF_ER'), 917);
  perform pg_temp.chk('edli cap', pg_temp.amt(r, 'EDLI_ER'), 125);
  -- on full wages (opt-in): employee and employer 12% of 40,000, EPS still on the ceiling
  perform hr.save_employee_stat(o1, a2, '{"pf_wage_mode":"actual"}');
  r := hr.statutory_for_run(o1, '2026-11-01', a2, pg_temp.ln(40000, 20000, 0));
  perform pg_temp.chk('pf ee actual', pg_temp.amt(r, 'PF_EE'), 4800);
  perform pg_temp.chk('eps actual', pg_temp.amt(r, 'EPS_ER'), 2083);
  perform pg_temp.chk('epf er actual', pg_temp.amt(r, 'PF_ER'), 2717);
  perform pg_temp.chk('edli actual', pg_temp.amt(r, 'EDLI_ER'), 125);
  -- the old ceiling (August 2026: Rs 15,000)
  r := hr.statutory_for_run(o1, '2026-08-01', a, pg_temp.ln(20000, 8000, 0));
  perform pg_temp.chk('old ceiling ee', pg_temp.amt(r, 'PF_EE'), 1800);
  perform pg_temp.chk('old ceiling eps', pg_temp.amt(r, 'EPS_ER'), 1250);
  perform pg_temp.chk('old ceiling epf', pg_temp.amt(r, 'PF_ER'), 550);
  -- September 2026: 16 days on 15,000, 14 days on the new ceiling (EPFO example figures)
  r := hr.statutory_for_run(o1, '2026-09-01', a, pg_temp.ln(20000, 8000, 0));
  perform pg_temp.chk('sep ee 20k', pg_temp.amt(r, 'PF_EE'), 2080);
  perform pg_temp.chk('sep eps 20k', pg_temp.amt(r, 'EPS_ER'), 1444);
  perform pg_temp.chk('sep epf 20k', pg_temp.amt(r, 'PF_ER'), 636);
  perform pg_temp.chk('sep edli 20k', pg_temp.amt(r, 'EDLI_ER'), 86.67);
  r := hr.statutory_for_run(o1, '2026-09-01', fem, pg_temp.ln(40000, 20000, 0));
  perform pg_temp.chk('sep ee 40k', pg_temp.amt(r, 'PF_EE'), 2360);
  perform pg_temp.chk('sep eps 40k', pg_temp.amt(r, 'EPS_ER'), 1638);
  perform pg_temp.chk('sep epf 40k', pg_temp.amt(r, 'PF_ER'), 722);
  perform pg_temp.chk('sep edli 40k', pg_temp.amt(r, 'EDLI_ER'), 98.33);
  -- past 58: no EPS, the whole employer 12% to EPF
  r := hr.statutory_for_run(o1, '2026-11-01', old_a, pg_temp.ln(20000, 8000, 0));
  perform pg_temp.chk('no eps', pg_temp.amt(r, 'EPS_ER'), null);
  perform pg_temp.chk('no eps epf', pg_temp.amt(r, 'PF_ER'), 2400);
  -- voluntary PF 10%
  perform hr.save_employee_stat(o1, vp, '{"vpf_pct":10}');
  r := hr.statutory_for_run(o1, '2026-11-01', vp, pg_temp.ln(20000, 8000, 0));
  perform pg_temp.chk('vpf', pg_temp.amt(r, 'VPF'), 2000);
  perform pg_temp.chk('vpf pf', pg_temp.amt(r, 'PF_EE'), 2400);
  -- opted out of PF
  r := hr.statutory_for_run(o1, '2026-11-01', nopf, pg_temp.ln(20000, 8000, 0));
  perform pg_temp.chk('no pf', pg_temp.amt(r, 'PF_EE'), null);

  -- labour codes 50% rule: Rs 10,000 basic of Rs 50,000 pay -> wages Rs 25,000
  r := hr.statutory_for_run(o1, '2026-11-01', wr, pg_temp.ln(10000, 0, 40000));
  perform pg_temp.chk('50% rule ee', pg_temp.amt(r, 'PF_EE'), 3000);
  if not pg_temp.has_note(r, '50%') then raise exception 'FAIL 50%% rule note missing'; end if;
  insert into hr.payroll_setting (org_id, wage_floor_percent) values (o1, 0) on conflict (org_id) do update set wage_floor_percent = 0;   -- 0282: one wage-rule setting (payroll settings)
  r := hr.statutory_for_run(o1, '2026-11-01', wr, pg_temp.ln(10000, 0, 40000));
  perform pg_temp.chk('50% rule off', pg_temp.amt(r, 'PF_EE'), 1200);
  update hr.payroll_setting set wage_floor_percent = 50 where org_id = o1;

  -- ============================================================ ESI
  perform hr.save_stat_setting(o1, '{"tan":"ABCD12345E"}');
  r := hr.statutory_for_run(o1, '2026-04-01', esi, pg_temp.ln(20000, 0, 0));
  perform pg_temp.chk('esi ee', pg_temp.amt(r, 'ESI_EE'), 150);
  perform pg_temp.chk('esi er', pg_temp.amt(r, 'ESI_ER'), 650);
  r := hr.statutory_for_run(o1, '2026-04-01', esi, pg_temp.ln(21000, 0, 0));
  perform pg_temp.chk('esi limit ee', pg_temp.amt(r, 'ESI_EE'), 158);          -- 157.5 rounded up
  perform pg_temp.chk('esi limit er', pg_temp.amt(r, 'ESI_ER'), 683);          -- 682.5 rounded up
  r := hr.statutory_for_run(o1, '2026-04-01', esi, pg_temp.ln(21001, 0, 0));
  perform pg_temp.chk('esi above', pg_temp.amt(r, 'ESI_EE'), null);
  -- contribution period: covered in April at 20,000; May at 22,000 still covered to the end of September
  perform hr.stat_post(o1, '2026-04-01', esi, pg_temp.ln(20000, 0, 0), 30, 0);
  r := hr.statutory_for_run(o1, '2026-05-01', esi, pg_temp.ln(22000, 0, 0));
  perform pg_temp.chk('esi carry ee', pg_temp.amt(r, 'ESI_EE'), 165);
  perform pg_temp.chk('esi carry er', pg_temp.amt(r, 'ESI_ER'), 715);
  if not pg_temp.has_note(r, 'continues') then raise exception 'FAIL esi carry note'; end if;
  r := hr.statutory_for_run(o1, '2026-09-01', esi, pg_temp.ln(22000, 0, 0));
  perform pg_temp.chk('esi carry sep', pg_temp.amt(r, 'ESI_EE'), 165);
  -- October starts a new period: at 22,000 the person is out, and stays out to March even if pay drops
  r := hr.statutory_for_run(o1, '2026-10-01', esi, pg_temp.ln(22000, 0, 0));
  perform pg_temp.chk('esi new period out', pg_temp.amt(r, 'ESI_EE'), null);
  perform hr.stat_post(o1, '2026-10-01', esi, pg_temp.ln(22000, 0, 0), 31, 0);
  r := hr.statutory_for_run(o1, '2027-01-01', esi, pg_temp.ln(15000, 0, 0));
  perform pg_temp.chk('esi stays out', pg_temp.amt(r, 'ESI_EE'), null);
  -- a person who joins mid period is judged on the first month: wage 20,000 in, then covered
  r := hr.statutory_for_run(o1, '2027-03-01', esi, pg_temp.ln(15000, 0, 0));
  perform pg_temp.chk('esi march out', pg_temp.amt(r, 'ESI_EE'), null);

  -- ============================================================ Professional Tax
  -- Maharashtra, men: 7,500 nil; 7,501 Rs 175; 10,001+ Rs 200; February Rs 300
  r := hr.statutory_for_run(o1, '2026-11-01', a, pg_temp.ln(7500, 0, 0));    perform pg_temp.chk('mh 7500', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', a, pg_temp.ln(7501, 0, 0));    perform pg_temp.chk('mh 7501', pg_temp.amt(r, 'PT'), 175);
  r := hr.statutory_for_run(o1, '2026-11-01', a, pg_temp.ln(10000, 0, 0));   perform pg_temp.chk('mh 10000', pg_temp.amt(r, 'PT'), 175);
  r := hr.statutory_for_run(o1, '2026-11-01', a, pg_temp.ln(10001, 0, 0));   perform pg_temp.chk('mh 10001', pg_temp.amt(r, 'PT'), 200);
  r := hr.statutory_for_run(o1, '2027-02-01', a, pg_temp.ln(30000, 0, 0));   perform pg_temp.chk('mh feb', pg_temp.amt(r, 'PT'), 300);
  r := hr.statutory_for_run(o1, '2027-02-01', a, pg_temp.ln(9000, 0, 0));    perform pg_temp.chk('mh feb low slab', pg_temp.amt(r, 'PT'), 175);
  -- Maharashtra, women: nil up to 25,000
  r := hr.statutory_for_run(o1, '2026-11-01', fem, pg_temp.ln(25000, 0, 0)); perform pg_temp.chk('mh women 25000', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', fem, pg_temp.ln(25001, 0, 0)); perform pg_temp.chk('mh women 25001', pg_temp.amt(r, 'PT'), 200);
  r := hr.statutory_for_run(o1, '2027-02-01', fem, pg_temp.ln(26000, 0, 0)); perform pg_temp.chk('mh women feb', pg_temp.amt(r, 'PT'), 300);
  -- Karnataka (Act 33 of 2025): nil to 24,999; 200 from 25,000; February 300; 2,500 a year
  r := hr.statutory_for_run(o1, '2026-11-01', ka, pg_temp.ln(24999, 0, 0));  perform pg_temp.chk('ka 24999', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', ka, pg_temp.ln(25000, 0, 0));  perform pg_temp.chk('ka 25000', pg_temp.amt(r, 'PT'), 200);
  r := hr.statutory_for_run(o1, '2027-02-01', ka, pg_temp.ln(40000, 0, 0));  perform pg_temp.chk('ka feb', pg_temp.amt(r, 'PT'), 300);
  -- a person with no place of work takes the organisation's default state (Karnataka)
  r := hr.statutory_for_run(o1, '2026-11-01', dflt, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('default state', pg_temp.amt(r, 'PT'), 200);
  -- West Bengal
  r := hr.statutory_for_run(o1, '2026-09-01', wb, pg_temp.ln(10000, 0, 0));  perform pg_temp.chk('wb 10000', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-09-01', wb, pg_temp.ln(12000, 0, 0));  perform pg_temp.chk('wb 12000', pg_temp.amt(r, 'PT'), 110);
  r := hr.statutory_for_run(o1, '2026-09-01', wb, pg_temp.ln(20000, 0, 0));  perform pg_temp.chk('wb 20000', pg_temp.amt(r, 'PT'), 130);
  r := hr.statutory_for_run(o1, '2026-09-01', wb, pg_temp.ln(30000, 0, 0));  perform pg_temp.chk('wb 30000', pg_temp.amt(r, 'PT'), 150);
  r := hr.statutory_for_run(o1, '2026-09-01', wb, pg_temp.ln(45000, 0, 0));  perform pg_temp.chk('wb 45000', pg_temp.amt(r, 'PT'), 200);
  -- Tamil Nadu: half-yearly, deducted in September and March only
  -- C4 (0282): the half-year's ACTUAL earnings decide the slab, not this month times six (Greater Chennai slabs from 1 Oct 2024)
  r := hr.statutory_for_run(o1, '2026-09-01', tn, pg_temp.ln(30000, 0, 0));  perform pg_temp.chk('tn sep 30000 alone = 30,000 a half-year', pg_temp.amt(r, 'PT'), 180);
  r := hr.statutory_for_run(o1, '2026-10-01', tn, pg_temp.ln(30000, 0, 0));  perform pg_temp.chk('tn oct', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-09-01', tn, pg_temp.ln(5000, 0, 0));   perform pg_temp.chk('tn 5000 (5,000 a half-year)', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-09-01', tn, pg_temp.ln(3000, 0, 0));   perform pg_temp.chk('tn 3000 (3,000 a half-year)', pg_temp.amt(r, 'PT'), null);
  -- joined in August: August 30,000 + September 30,000 = 60,000 -> Rs 930 (average times six would wrongly give 1,250)
  insert into hr.stat_ledger (org_id, employee_id, month, gross) values (o1, tn, '2026-08-01', 30000);
  r := hr.statutory_for_run(o1, '2026-09-01', tn, pg_temp.ln(30000, 0, 0));  perform pg_temp.chk('tn joined august', pg_temp.amt(r, 'PT'), 930);
  insert into hr.stat_ledger (org_id, employee_id, month, gross) select o1, tn, mm, 30000 from unnest(array['2026-04-01','2026-05-01','2026-06-01','2026-07-01']::date[]) mm;
  r := hr.statutory_for_run(o1, '2026-09-01', tn, pg_temp.ln(30000, 0, 0));  perform pg_temp.chk('tn sep 30000 full half-year', pg_temp.amt(r, 'PT'), 1250);
  insert into hr.stat_ledger (org_id, employee_id, month, gross) select o1, tn, mm, 30000 from unnest(array['2026-10-01','2026-11-01','2026-12-01','2027-01-01','2027-02-01']::date[]) mm;
  r := hr.statutory_for_run(o1, '2027-03-01', tn, pg_temp.ln(30000, 0, 0));  perform pg_temp.chk('tn mar 30000 full half-year', pg_temp.amt(r, 'PT'), 1250);
  delete from hr.stat_ledger where employee_id = tn;
  -- a state with no slab loaded says so and deducts nothing; a state with no tax says nothing
  r := hr.statutory_for_run(o1, '2026-11-01', kl, pg_temp.ln(30000, 0, 0));
  perform pg_temp.chk('kerala november (half-yearly, Sep and Mar only)', pg_temp.amt(r, 'PT'), null);
  if pg_temp.has_note(r, 'No Professional Tax slab is loaded') then raise exception 'FAIL kerala is loaded (0305), half-yearly: nothing in November'; end if;
  r := hr.statutory_for_run(o1, '2026-11-01', dl, pg_temp.ln(30000, 0, 0));
  perform pg_temp.chk('delhi', pg_temp.amt(r, 'PT'), null);
  if pg_temp.has_note(r, 'Professional Tax') then raise exception 'FAIL delhi should have no note'; end if;
  -- switched off for the person
  update hr.employee set pt_applicable = false where id = dl;
  update hr.employee set pt_applicable = true where id = dl;

  -- ============================================================ Labour Welfare Fund
  r := hr.statutory_for_run(o1, '2026-06-01', a, pg_temp.ln(30000, 0, 0));
  perform pg_temp.chk('lwf mh jun ee', pg_temp.amt(r, 'LWF_EE'), 25);
  perform pg_temp.chk('lwf mh jun er', pg_temp.amt(r, 'LWF_ER'), 75);
  r := hr.statutory_for_run(o1, '2026-05-01', a, pg_temp.ln(30000, 0, 0));
  perform pg_temp.chk('lwf mh may', pg_temp.amt(r, 'LWF_EE'), null);
  r := hr.statutory_for_run(o1, '2026-12-01', wb, pg_temp.ln(30000, 0, 0));
  perform pg_temp.chk('lwf wb dec ee', pg_temp.amt(r, 'LWF_EE'), 3);
  perform pg_temp.chk('lwf wb dec er', pg_temp.amt(r, 'LWF_ER'), 30);
  perform hr.save_employee_stat(o1, wb, '{"lwf_applicable":false}');
  r := hr.statutory_for_run(o1, '2026-12-01', wb, pg_temp.ln(30000, 0, 0));
  perform pg_temp.chk('lwf wb off', pg_temp.amt(r, 'LWF_EE'), null);

  -- ============================================================ income tax: yearly tax function
  perform pg_temp.chk('new 12,00,000 rebate', hr.income_tax('2026-04-01', 'new', 1200000), 0);
  perform pg_temp.chk('new 4,00,000', hr.income_tax('2026-04-01', 'new', 400000), 0);
  perform pg_temp.chk('new 8,00,000 rebate', hr.income_tax('2026-04-01', 'new', 800000), 0);
  perform pg_temp.chk('new 12,10,000 marginal relief', hr.income_tax('2026-04-01', 'new', 1210000), 10400);   -- (61,500 capped at 10,000) + 4% cess
  perform pg_temp.chk('new 14,25,000', hr.income_tax('2026-04-01', 'new', 1425000), 97500);                   -- 93,750 + cess
  perform pg_temp.chk('new 24,00,000', hr.income_tax('2026-04-01', 'new', 2400000), 312000);                  -- 3,00,000 + cess
  perform pg_temp.chk('new 30,00,000', hr.income_tax('2026-04-01', 'new', 3000000), 499200);                  -- 3,00,000 + 30% of 6,00,000 = 4,80,000, + cess
  perform pg_temp.chk('new 60,00,000 surcharge 10%', hr.income_tax('2026-04-01', 'new', 6000000), 1578720);   -- 13,80,000 + 10% + cess
  perform pg_temp.chk('new 50,10,000 surcharge relief', hr.income_tax('2026-04-01', 'new', 5010000), 1133600); -- capped at 10,90,000 + cess
  perform pg_temp.chk('old 4,90,000 rebate', hr.income_tax('2026-04-01', 'old', 490000), 0);
  perform pg_temp.chk('old 5,00,000 rebate', hr.income_tax('2026-04-01', 'old', 500000), 0);
  perform pg_temp.chk('old 5,10,000 no rebate', hr.income_tax('2026-04-01', 'old', 510000), 15080);           -- 14,500 + cess
  perform pg_temp.chk('old 8,45,600', hr.income_tax('2026-04-01', 'old', 845600), 84880);                     -- 81,620 + cess 3,264.8 -> nearest 10
  perform pg_temp.chk('old 12,00,000', hr.income_tax('2026-04-01', 'old', 1200000), 179400);                  -- 12,500 + 1,00,000 + 60,000 = 1,72,500 + cess

  -- ============================================================ income tax: monthly deduction
  -- a full year at Rs 1,20,000 a month, new regime: income 14,40,000 - 75,000 = 13,65,000, tax 84,750 + cess = 88,140, so 7,345 a month
  r := hr.statutory_for_run(o1, '2026-04-01', fy, pg_temp.ln(60000, 30000, 30000));
  perform pg_temp.chk('tds month 1', pg_temp.amt(r, 'TDS'), 7345);
  m := '2026-04-01';
  for i in 1..12 loop
    perform hr.stat_post(o1, m, fy, pg_temp.ln(60000, 30000, 30000), 30, 0);
    m := (m + interval '1 month')::date;
  end loop;
  select sum(tds), sum(pt) into sumtds, sumpt from hr.stat_ledger where employee_id = fy;
  perform pg_temp.chk('tds whole year', sumtds, 88140);
  perform pg_temp.chk('pt whole year (11 x 200 + 300 in February)', sumpt, 2500);
  if (select count(*) from hr.stat_ledger where employee_id = fy) <> 12 then raise exception 'FAIL ledger rows'; end if;
  perform hr.stat_post(o1, '2026-04-01', fy, pg_temp.ln(60000, 30000, 30000), 30, 0);     -- posting again replaces
  if (select count(*) from hr.stat_ledger where employee_id = fy) <> 12 then raise exception 'FAIL re-post duplicated'; end if;
  -- the yearly cap: Rs 2,500 already paid in Karnataka leaves nothing for February
  insert into hr.stat_ledger (org_id, employee_id, month, gross, pt) values (o1, ka, '2027-01-01', 40000, 2500);
  r := hr.statutory_for_run(o1, '2027-02-01', ka, pg_temp.ln(40000, 0, 0));
  perform pg_temp.chk('pt cap reached', pg_temp.amt(r, 'PT'), null);

  -- old regime with a declaration. April 2026: basic 40,000, HRA 20,000, special 40,000.
  -- PF 12% of 15,000 = 1,800 a month = 21,600; 80C declared 1,50,000 (cap 1,50,000 incl. PF); 80D 20,000;
  -- rent 1,80,000 -> exempt min(2,40,000; 1,80,000 - 48,000; 40% of 4,80,000) = 1,32,000; PT 200 x 12 = 2,400; standard 50,000.
  -- income 12,00,000 - 3,54,400 = 8,45,600 -> tax 81,620 + cess = 84,880 -> 7,073 a month
  decl := hr.save_tax_declaration(o1, og, '2026-04-01',
    '{"regime":"old","metro":false,"items":[{"code":"sec_80c","amount":150000},{"code":"sec_80d_self","amount":20000},{"code":"hra_rent","amount":180000}]}');
  r := hr.statutory_detail(o1, '2026-04-01', og, pg_temp.ln(40000, 20000, 40000));
  perform pg_temp.chk('old: hra exempt', (r -> 'tax' -> 'deductions' ->> 'hra_exempt')::numeric, 132000);
  perform pg_temp.chk('old: 80c capped', (r -> 'tax' -> 'deductions' ->> 'd80c')::numeric, 150000);
  perform pg_temp.chk('old: deductions', (r -> 'tax' -> 'deductions' ->> 'total')::numeric, 354400);
  perform pg_temp.chk('old: taxable income', (r -> 'tax' ->> 'taxable_income')::numeric, 845600);
  perform pg_temp.chk('old: yearly tax', (r -> 'tax' ->> 'annual_tax')::numeric, 84880);
  perform pg_temp.chk('old: tds line', pg_temp.amt(r, 'TDS'), 7073);
  -- the same person in the new regime: 12,00,000 - 75,000 = 11,25,000 is under the rebate, so no tax
  perform hr.save_tax_declaration(o1, og, '2026-04-01', '{"regime":"new"}');
  r := hr.statutory_for_run(o1, '2026-04-01', og, pg_temp.ln(40000, 20000, 40000));
  perform pg_temp.chk('new regime rebate: no tds', pg_temp.amt(r, 'TDS'), null);
  perform hr.save_tax_declaration(o1, og, '2026-04-01', '{"regime":"old"}');
  -- proofs: once proofs are checked only verified amounts count
  select i.id into item from hr.tax_decl_item i where i.declaration_id = decl and i.code = 'sec_80c';
  perform hr.set_declaration_stage(o1, '2026-04-01', 'proved');
  r := hr.statutory_detail(o1, '2026-04-01', og, pg_temp.ln(40000, 20000, 40000));
  perform pg_temp.chk('proofs not shown: 80c is only PF', (r -> 'tax' -> 'deductions' ->> 'd80c')::numeric, 21600);
  perform hr.verify_tax_item(item, 100000, 'verified');
  r := hr.statutory_detail(o1, '2026-04-01', og, pg_temp.ln(40000, 20000, 40000));
  perform pg_temp.chk('verified 1,00,000 + PF 21,600', (r -> 'tax' -> 'deductions' ->> 'd80c')::numeric, 121600);
  perform hr.set_declaration_stage(o1, '2026-04-01', 'declared');

  -- mid-year joiner on 1 October 2026 with Rs 6,00,000 earned and Rs 20,000 tax deducted before:
  -- income 6,00,000 + 6 x 3,00,000 = 24,00,000 - 75,000 = 23,25,000, tax 2,81,250 + cess = 2,92,500; less 20,000 = 2,72,500 over 6 months
  perform hr.save_tax_declaration(o1, jn, '2026-04-01', '{"regime":"new","prev_income":600000,"prev_tds":20000}');
  r := hr.statutory_for_run(o1, '2026-10-01', jn, pg_temp.ln(150000, 75000, 75000));
  perform pg_temp.chk('joiner tds', pg_temp.amt(r, 'TDS'), 45417);
  -- without earlier income: 18,00,000 - 75,000 = 17,25,000, tax 1,45,000 + cess = 1,50,800 over 6 months
  perform hr.save_tax_declaration(o1, jn, '2026-04-01', '{"prev_income":0,"prev_tds":0}');
  r := hr.statutory_detail(o1, '2026-10-01', jn, pg_temp.ln(150000, 75000, 75000));
  perform pg_temp.chk('joiner months left', (r -> 'tax' ->> 'months_left')::numeric, 6);
  perform pg_temp.chk('joiner yearly tax', (r -> 'tax' ->> 'annual_tax')::numeric, 150800);
  perform pg_temp.chk('joiner tds fresh', pg_temp.amt(r, 'TDS'), 25133);
  -- a one-off bonus is counted once, not repeated every month: salary 1,00,000 a month, bonus 1,20,000 in October
  r := hr.statutory_detail(o1, '2026-10-01', jn, pg_temp.ln(50000, 25000, 25000) || jsonb_build_array(
        jsonb_build_object('code', 'BONUS', 'kind', 'earning', 'amount', 120000, 'pf_wage', false, 'esi_wage', false, 'taxable', true)));
  perform pg_temp.chk('one-off counted once', (r -> 'tax' ->> 'projected_income')::numeric, 720000);

  -- ============================================================ gratuity
  perform hr.stat_post(o1, '2026-06-01', gr1, pg_temp.ln(30000, 0, 0), 30, 0);
  j := hr.gratuity_amount(o1, gr1, '2026-06-30');                       -- 6 years 6 months: counts as 6
  perform pg_temp.chk('gratuity 6y6m', (j ->> 'amount')::numeric, 103846);
  j := hr.gratuity_amount(o1, gr1, '2026-07-30');                       -- 6 years 6 months 30 days: counts as 7
  perform pg_temp.chk('gratuity 6y7m', (j ->> 'amount')::numeric, 121154);
  j := hr.gratuity_amount(o1, gr2, '2026-12-31', 30000);                -- 4 years: not eligible
  if (j ->> 'eligible')::boolean then raise exception 'FAIL gratuity under 5 years'; end if;
  perform pg_temp.chk('gratuity under 5 years', (j ->> 'amount')::numeric, null);
  j := hr.gratuity_amount(o1, gr2, '2026-12-31', 30000, true);          -- death or disablement: no minimum
  perform pg_temp.chk('gratuity death', (j ->> 'amount')::numeric, 69231);
  perform hr.save_employee_stat(o1, gr3, '{"fixed_term":true}');
  j := hr.gratuity_amount(o1, gr3, '2026-06-30', 30000);               -- fixed term: one year is enough
  perform pg_temp.chk('gratuity fixed term', (j ->> 'amount')::numeric, 17308);
  -- 0282 C7: with the pro-rata switch on (CA decision) the exact months count: 30000 x 15 / 26 x 1.0833 = 18,750
  insert into hr.stat_rate (code, effective_from, value, source) values ('gratuity_fixed_term_prorata', '2026-01-01', 1, 'test') on conflict (code, effective_from) do update set value = 1;
  j := hr.gratuity_amount(o1, gr3, '2026-06-30', 30000);
  perform pg_temp.chk('gratuity fixed term, pro rata switch on', (j ->> 'amount')::numeric, 18750);
  update hr.stat_rate set value = 0 where code = 'gratuity_fixed_term_prorata' and effective_from = '2026-01-01';
  j := hr.gratuity_amount(o1, gr4, '2025-12-31', 250000);              -- 16 years: capped at 20 lakh
  perform pg_temp.chk('gratuity cap', (j ->> 'amount')::numeric, 2000000);
  perform pg_temp.chk('gratuity accrual report has rows', (select count(*) from hr.gratuity_accrual(o1, '2026-12-31') where code = 'GR1')::numeric, 1);
  perform pg_temp.chk('gratuity provision GR1 at 31 Dec 2026', (select provision from hr.gratuity_accrual(o1, '2026-12-31') where code = 'GR1'),
                      round(30000 * 15 / 26.0 * (date '2026-12-31' - date '2020-01-01' + 1) / 365.25));

  -- ============================================================ bonus
  m := '2026-04-01';
  for i in 1..12 loop
    insert into hr.stat_ledger (org_id, employee_id, month, code_wage, paid_days) values (o1, b1, m, 10000, 30), (o1, b2, m, 25000, 30);
    if i <= 6 then insert into hr.stat_ledger (org_id, employee_id, month, code_wage, paid_days) values (o1, b4, m, 7500, 30); end if;
    m := (m + interval '1 month')::date;
  end loop;
  insert into hr.stat_ledger (org_id, employee_id, month, code_wage, paid_days) values (o1, b3, '2026-04-01', 10000, 20);
  perform pg_temp.chk('bonus 8.33% on 7,000', (select bonus from hr.bonus_calc(o1, '2026-04-01') where code = 'B11'), 6997);          -- 84,000 x 8.33%
  perform pg_temp.chk('bonus with minimum wage 9,000', (select bonus from hr.bonus_calc(o1, '2026-04-01', null, 9000) where code = 'B11'), 8996);  -- 1,08,000 x 8.33%
  perform pg_temp.chk('bonus above 21,000: none', (select bonus from hr.bonus_calc(o1, '2026-04-01') where code = 'B12'), 0);
  perform pg_temp.chk('bonus under 30 days: not listed', (select count(*) from hr.bonus_calc(o1, '2026-04-01') where code = 'B13')::numeric, 0);
  perform pg_temp.chk('bonus 10% joiner', (select bonus from hr.bonus_calc(o1, '2026-04-01', 10) where code = 'B14'), 4200);        -- 6 x 7,000 x 10%
  if not pg_temp.denied(format('select * from hr.bonus_calc(%L, %L, 25)', o1, '2026-04-01')) then raise exception 'FAIL bonus above 20%%'; end if;

  -- ============================================================ files and returns
  insert into hr.employee_private (org_id, employee_id, uan, esi_ip) values (o1, a, '100123456789', null) on conflict (org_id, employee_id) do update set uan = excluded.uan;
  insert into hr.employee_private (org_id, employee_id, esi_ip) values (o1, esi, '1234567890') on conflict (org_id, employee_id) do update set esi_ip = excluded.esi_ip;
  insert into hr.employee_secret (org_id, employee_id, pan_enc) values (o1, fy, hr._enc('ABCDE1234F', hr._org_key(o1)))
    on conflict (org_id, employee_id) do update set pan_enc = excluded.pan_enc;
  perform hr.stat_post(o1, '2026-11-01', a, pg_temp.ln(20000, 8000, 0), 30, 2);
  perform hr.stat_post(o1, '2026-11-01', old_a, pg_temp.ln(20000, 8000, 0), 30, 0);
  perform hr.save_stat_setting(o1, '{"tan":"ABCD12345E","legal_name":"Sample Statutory Ltd","signatory_name":"A Signatory","pf_code":"MHBAN0000001000","esi_code":"12345678901234567"}');
  perform hr.save_stat_registration(o1, 'pt', 'Maharashtra', 'PTRC-0001');

  -- everything below runs as real logins
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  j := hr.ecr_file(o1, '2026-11-01');
  t := j ->> 'file';
  if t not like '100123456789#~#ASHA PATEL#~#28000#~#20000#~#20000#~#20000#~#2400#~#1666#~#734#~#2#~#0%' then raise exception 'FAIL ecr line: %', t; end if;
  perform pg_temp.chk('ecr members', (j ->> 'rows')::numeric, 1);
  if not (j -> 'missing_uan') ? 'N1' or not (j -> 'missing_uan') ? 'F1' then raise exception 'FAIL ecr missing uan list: %', j -> 'missing_uan'; end if;
  perform pg_temp.chk('ecr ac01', (j -> 'totals' ->> 'ac01')::numeric, 2400 + 734 + 4800 + 3917);          -- A1; N1 (no EPS: 2,400 + 2,400); F1 (3,000 + 917)
  perform pg_temp.chk('ecr ac10', (j -> 'totals' ->> 'ac10')::numeric, 1666 + 2083);
  perform pg_temp.chk('ecr ac02 minimum 500', (j -> 'totals' ->> 'ac02')::numeric, 500);
  perform pg_temp.chk('ecr ac21', (j -> 'totals' ->> 'ac21')::numeric, 325);

  j := hr.esi_return(o1, '2026-04-01');
  if (j ->> 'file') not like '%1234567890,Esi Person,30,20000,0,%' then raise exception 'FAIL esi file: %', j ->> 'file'; end if;
  perform pg_temp.chk('esi total', (j -> 'totals' ->> 'total')::numeric, 800);

  if (select count(*) from hr.pt_return(o1, '2026-11-01')) <> 3 then raise exception 'FAIL pt return rows'; end if;
  if (select registration from hr.pt_return(o1, '2026-11-01') where code = 'A1') is distinct from 'PTRC-0001' then raise exception 'FAIL pt registration'; end if;

  j := hr.form138_data(o1, '2026-04-01', 1);
  perform pg_temp.chk('form 138 q1 tds', (j -> 'totals' ->> 'tds')::numeric, 3 * 7345);
  if (j ->> 'csv') not like 'Quarter,Employee code,PAN,Name%' or (j ->> 'csv') not like '%Q1,F1,ABCDE1234F,Full Year,04/2026,120000,120000,7345,new%' then
    raise exception 'FAIL form 138 csv: %', j ->> 'csv'; end if;
  if (j -> 'deductor' ->> 'tan') <> 'ABCD12345E' then raise exception 'FAIL form 138 deductor'; end if;
  j := hr.form138_data(o1, '2026-04-01', 4);
  if jsonb_array_length(j -> 'annual') < 1 then raise exception 'FAIL form 138 quarter 4 annual'; end if;

  j := hr.form130_data(o1, fy, '2026-04-01');
  if (j -> 'employee' ->> 'pan') <> 'ABCDE1234F' then raise exception 'FAIL form 130 pan'; end if;
  perform pg_temp.chk('form 130 tax', (j -> 'summary' ->> 'tax_payable')::numeric, 88140);
  perform pg_temp.chk('form 130 tds', (j -> 'summary' ->> 'tds_total')::numeric, 88140);
  perform pg_temp.chk('form 130 balance', (j -> 'summary' ->> 'balance')::numeric, 0);
  perform pg_temp.chk('form 130 q1', (j -> 'tds_by_quarter' ->> 'q1')::numeric, 22035);
  perform pg_temp.chk('form 130 q4', (j -> 'tds_by_quarter' ->> 'q4')::numeric, 22035);

  -- speed: 600 people in one go must be far under the 8 second limit
  reset role;
  t0 := clock_timestamp();
  perform hr.statutory_for_run(o1, '2026-11-01', fy, pg_temp.ln(60000 + g, 30000, 30000)) from generate_series(1, 600) g;
  if clock_timestamp() - t0 > interval '5 seconds' then raise exception 'FAIL speed: 600 calls took %', clock_timestamp() - t0; end if;

  -- ============================================================ who may do what
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- ub is Bina Shah (an employee, no role): own figures yes, others no, no files, no settings
  if jsonb_array_length(hr.statutory_detail(o1, '2026-11-01', fem, pg_temp.ln(30000, 0, 0)) -> 'lines') < 1 then raise exception 'FAIL own figures'; end if;
  if not pg_temp.denied(format('select hr.statutory_detail(%L, %L, %s, %L)', o1, '2026-11-01', a, pg_temp.ln(30000, 0, 0)::text)) then raise exception 'FAIL others figures'; end if;
  if not pg_temp.denied(format('select hr.ecr_file(%L, %L)', o1, '2026-11-01')) then raise exception 'FAIL ecr by employee'; end if;
  if not pg_temp.denied(format('select hr.save_stat_setting(%L, %L)', o1, '{"tan":"ZZZZ99999Z"}')) then raise exception 'FAIL settings by employee'; end if;
  if not pg_temp.denied(format('select hr.save_employee_stat(%L, %s, %L)', o1, fem, '{"vpf_pct":50}')) then raise exception 'FAIL employee stat by employee'; end if;
  if not pg_temp.denied(format('select hr.stat_post(%L, %L, %s, %L)', o1, '2026-11-01', fem, pg_temp.ln(30000, 0, 0)::text)) then raise exception 'FAIL post by employee'; end if;
  if not pg_temp.denied(format('select hr.save_tax_declaration(%L, %s, %L, %L)', o1, a, '2026-04-01', '{"regime":"old"}')) then raise exception 'FAIL others declaration'; end if;
  if not pg_temp.denied(format('select hr.verify_tax_item(%s, 5, %L)', item, 'verified')) then raise exception 'FAIL verify by employee'; end if;
  -- the person may declare for themself
  perform hr.save_tax_declaration(o1, fem, '2026-04-01', '{"regime":"old","items":[{"code":"sec_80c","amount":50000}]}');
  -- 0282 (A9): the tables are not readable directly; the logged functions show a person their own declaration only
  if hr.tax_declaration_get(o1, fem, '2026-04-01') -> 'items' -> 0 ->> 'code' is distinct from 'sec_80c' then raise exception 'FAIL own declaration read'; end if;
  if not pg_temp.denied(format('select hr.tax_declaration_get(%L, %s, %L)', o1, a, '2026-04-01')) then raise exception 'FAIL declaration of another person readable'; end if;
  if not pg_temp.denied('select count(*) from hr.tax_declaration') then raise exception 'FAIL declaration table readable directly'; end if;
  if not pg_temp.denied('select count(*) from hr.stat_ledger') then raise exception 'FAIL ledger table readable directly'; end if;
  if not pg_temp.denied('select count(*) from hr.tax_decl_item') then raise exception 'FAIL items table readable directly'; end if;
  if not pg_temp.denied(format('insert into hr.tax_declaration (org_id, employee_id, fy_start) values (%L, %s, %L)', o1, fem, '2027-04-01')) then raise exception 'FAIL direct write'; end if;
  if not pg_temp.denied(format('update hr.stat_rate set value = 1 where code = %L', 'esi_wage_limit')) then raise exception 'FAIL rate edit by user'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);

  -- reference data present and effective-dated
  if (select count(*) from hr.stat_rate where code = 'pf_wage_ceiling') < 2 then raise exception 'FAIL ceiling rows'; end if;
  perform pg_temp.chk('unpost', hr.stat_unpost(o1, '2026-11-01')::numeric, 5);   -- A1, N1, F1 and the two bonus test rows

  raise notice 'test-0278 OK';
end $$;

rollback;
