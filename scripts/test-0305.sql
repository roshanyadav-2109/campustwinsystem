-- Self-test for migration 0305: one hand-worked Professional Tax case per state (engine: hr.statutory_for_run).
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
  ua uuid; o1 uuid; r jsonb;
  e_kl bigint; e_mp bigint; e_od bigint; e_as bigint; e_br bigint; e_jh bigint; e_pb bigint; e_py bigint; e_ml bigint; e_tr bigint; e_sk bigint; e_mz bigint; e_nl bigint; e_mn bigint; e_wb bigint; e_cg bigint; e_ar bigint; e_jk bigint; e_dl bigint;
  l bigint;
begin
  select id into ua from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - HR states PT', 'business') returning id into o1;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'payroll');
  insert into hr.settings (org_id, brand_name, default_state) values (o1, 'Sample states', 'Karnataka');
  insert into hr.location (org_id, name, state) values (o1, 'Kerala', 'Kerala') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'KL', 'Kerala person', '2022-01-01', 'male', l) returning id into e_kl;
  insert into hr.location (org_id, name, state) values (o1, 'Madhya Pradesh', 'Madhya Pradesh') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'MP', 'Madhya Pradesh person', '2022-01-01', 'male', l) returning id into e_mp;
  insert into hr.location (org_id, name, state) values (o1, 'Odisha', 'Odisha') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'OD', 'Odisha person', '2022-01-01', 'male', l) returning id into e_od;
  insert into hr.location (org_id, name, state) values (o1, 'Assam', 'Assam') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'AS', 'Assam person', '2022-01-01', 'male', l) returning id into e_as;
  insert into hr.location (org_id, name, state) values (o1, 'Bihar', 'Bihar') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'BR', 'Bihar person', '2022-01-01', 'male', l) returning id into e_br;
  insert into hr.location (org_id, name, state) values (o1, 'Jharkhand', 'Jharkhand') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'JH', 'Jharkhand person', '2022-01-01', 'male', l) returning id into e_jh;
  insert into hr.location (org_id, name, state) values (o1, 'Punjab', 'Punjab') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'PB', 'Punjab person', '2022-01-01', 'male', l) returning id into e_pb;
  insert into hr.location (org_id, name, state) values (o1, 'Puducherry', 'Puducherry') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'PY', 'Puducherry person', '2022-01-01', 'male', l) returning id into e_py;
  insert into hr.location (org_id, name, state) values (o1, 'Meghalaya', 'Meghalaya') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'ML', 'Meghalaya person', '2022-01-01', 'male', l) returning id into e_ml;
  insert into hr.location (org_id, name, state) values (o1, 'Tripura', 'Tripura') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'TR', 'Tripura person', '2022-01-01', 'male', l) returning id into e_tr;
  insert into hr.location (org_id, name, state) values (o1, 'Sikkim', 'Sikkim') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'SK', 'Sikkim person', '2022-01-01', 'male', l) returning id into e_sk;
  insert into hr.location (org_id, name, state) values (o1, 'Mizoram', 'Mizoram') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'MZ', 'Mizoram person', '2022-01-01', 'male', l) returning id into e_mz;
  insert into hr.location (org_id, name, state) values (o1, 'Nagaland', 'Nagaland') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'NL', 'Nagaland person', '2022-01-01', 'male', l) returning id into e_nl;
  insert into hr.location (org_id, name, state) values (o1, 'Manipur', 'Manipur') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'MN', 'Manipur person', '2022-01-01', 'male', l) returning id into e_mn;
  insert into hr.location (org_id, name, state) values (o1, 'West Bengal', 'West Bengal') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'WB', 'West Bengal person', '2022-01-01', 'male', l) returning id into e_wb;
  insert into hr.location (org_id, name, state) values (o1, 'Chhattisgarh', 'Chhattisgarh') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'CG', 'Chhattisgarh person', '2022-01-01', 'male', l) returning id into e_cg;
  insert into hr.location (org_id, name, state) values (o1, 'Arunachal Pradesh', 'Arunachal Pradesh') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'AR', 'Arunachal Pradesh person', '2022-01-01', 'male', l) returning id into e_ar;
  insert into hr.location (org_id, name, state) values (o1, 'Jammu and Kashmir', 'Jammu and Kashmir') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'JK', 'Jammu and Kashmir person', '2022-01-01', 'male', l) returning id into e_jk;
  insert into hr.location (org_id, name, state) values (o1, 'Delhi', 'Delhi') returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o1, 'DL', 'Delhi person', '2022-01-01', 'male', l) returning id into e_dl;
  insert into hr.stat_ledger (org_id, employee_id, month, gross) select o1, e_kl, mm, 10000 from unnest(array['2026-04-01','2026-05-01','2026-06-01','2026-07-01','2026-08-01']::date[]) mm;
  r := hr.statutory_for_run(o1, '2026-09-01', e_kl, pg_temp.ln(10000, 0, 0)); perform pg_temp.chk('kerala sep half-year 60,000', pg_temp.amt(r, 'PT'), 750);
  r := hr.statutory_for_run(o1, '2026-10-01', e_kl, pg_temp.ln(10000, 0, 0)); perform pg_temp.chk('kerala oct none', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_mp, pg_temp.ln(20000, 0, 0)); perform pg_temp.chk('mp 20000', pg_temp.amt(r, 'PT'), 125);
  r := hr.statutory_for_run(o1, '2026-11-01', e_mp, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('mp 30000', pg_temp.amt(r, 'PT'), 166);
  r := hr.statutory_for_run(o1, '2027-03-01', e_mp, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('mp mar 30000', pg_temp.amt(r, 'PT'), 174);
  r := hr.statutory_for_run(o1, '2027-03-01', e_mp, pg_temp.ln(40000, 0, 0)); perform pg_temp.chk('mp mar 40000', pg_temp.amt(r, 'PT'), 212);
  r := hr.statutory_for_run(o1, '2026-11-01', e_mp, pg_temp.ln(18750, 0, 0)); perform pg_temp.chk('mp 18750', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2025-11-01', e_od, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('odisha before repeal', pg_temp.amt(r, 'PT'), 200);
  r := hr.statutory_for_run(o1, '2026-03-01', e_od, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('odisha march 2026', pg_temp.amt(r, 'PT'), 300);
  r := hr.statutory_for_run(o1, '2026-11-01', e_od, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('odisha repealed from april 2026', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_as, pg_temp.ln(15000, 0, 0)); perform pg_temp.chk('assam 15000', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_as, pg_temp.ln(15001, 0, 0)); perform pg_temp.chk('assam 15001', pg_temp.amt(r, 'PT'), 180);
  r := hr.statutory_for_run(o1, '2026-11-01', e_as, pg_temp.ln(25000, 0, 0)); perform pg_temp.chk('assam 25000', pg_temp.amt(r, 'PT'), 208);
  r := hr.statutory_for_run(o1, '2026-11-01', e_br, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('bihar 30000', pg_temp.amt(r, 'PT'), 83);
  r := hr.statutory_for_run(o1, '2026-11-01', e_br, pg_temp.ln(50000, 0, 0)); perform pg_temp.chk('bihar 50000', pg_temp.amt(r, 'PT'), 167);
  r := hr.statutory_for_run(o1, '2026-11-01', e_br, pg_temp.ln(90000, 0, 0)); perform pg_temp.chk('bihar 90000', pg_temp.amt(r, 'PT'), 208);
  r := hr.statutory_for_run(o1, '2027-03-01', e_br, pg_temp.ln(90000, 0, 0)); perform pg_temp.chk('bihar mar', pg_temp.amt(r, 'PT'), 212);
  r := hr.statutory_for_run(o1, '2026-11-01', e_jh, pg_temp.ln(25000, 0, 0)); perform pg_temp.chk('jh 25000', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_jh, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('jh 30000', pg_temp.amt(r, 'PT'), 100);
  r := hr.statutory_for_run(o1, '2026-11-01', e_jh, pg_temp.ln(90000, 0, 0)); perform pg_temp.chk('jh 90000', pg_temp.amt(r, 'PT'), 208);
  r := hr.statutory_for_run(o1, '2027-03-01', e_jh, pg_temp.ln(90000, 0, 0)); perform pg_temp.chk('jh mar', pg_temp.amt(r, 'PT'), 212);
  r := hr.statutory_for_run(o1, '2026-11-01', e_pb, pg_temp.ln(20833, 0, 0)); perform pg_temp.chk('pb 20833', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_pb, pg_temp.ln(20834, 0, 0)); perform pg_temp.chk('pb 20834', pg_temp.amt(r, 'PT'), 200);
  insert into hr.stat_ledger (org_id, employee_id, month, gross) select o1, e_py, mm, 40000 from unnest(array['2026-04-01','2026-05-01','2026-06-01','2026-07-01','2026-08-01']::date[]) mm;
  r := hr.statutory_for_run(o1, '2026-09-01', e_py, pg_temp.ln(40000, 0, 0)); perform pg_temp.chk('puducherry sep half-year 240,000', pg_temp.amt(r, 'PT'), 500);
  r := hr.statutory_for_run(o1, '2026-11-01', e_ml, pg_temp.ln(30000, 0, 0)); perform pg_temp.chk('meghalaya 30000', pg_temp.amt(r, 'PT'), 150);
  r := hr.statutory_for_run(o1, '2026-11-01', e_ml, pg_temp.ln(50000, 0, 0)); perform pg_temp.chk('meghalaya 50000', pg_temp.amt(r, 'PT'), 208);
  r := hr.statutory_for_run(o1, '2026-11-01', e_tr, pg_temp.ln(10000, 0, 0)); perform pg_temp.chk('tripura 10000', pg_temp.amt(r, 'PT'), 150);
  r := hr.statutory_for_run(o1, '2026-11-01', e_tr, pg_temp.ln(16000, 0, 0)); perform pg_temp.chk('tripura 16000', pg_temp.amt(r, 'PT'), 208);
  r := hr.statutory_for_run(o1, '2026-11-01', e_sk, pg_temp.ln(35000, 0, 0)); perform pg_temp.chk('sikkim 35000', pg_temp.amt(r, 'PT'), 150);
  r := hr.statutory_for_run(o1, '2026-11-01', e_mz, pg_temp.ln(11000, 0, 0)); perform pg_temp.chk('mizoram 11000', pg_temp.amt(r, 'PT'), 150);
  r := hr.statutory_for_run(o1, '2026-11-01', e_nl, pg_temp.ln(10000, 0, 0)); perform pg_temp.chk('nagaland 10000', pg_temp.amt(r, 'PT'), 180);
  r := hr.statutory_for_run(o1, '2026-11-01', e_mn, pg_temp.ln(7000, 0, 0)); perform pg_temp.chk('manipur 7000', pg_temp.amt(r, 'PT'), 167);
  r := hr.statutory_for_run(o1, '2027-03-01', e_mn, pg_temp.ln(7000, 0, 0)); perform pg_temp.chk('manipur mar 7000', pg_temp.amt(r, 'PT'), 163);
  r := hr.statutory_for_run(o1, '2026-11-01', e_mn, pg_temp.ln(4250, 0, 0)); perform pg_temp.chk('manipur 4250', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-09-01', e_wb, pg_temp.ln(45000, 0, 0)); perform pg_temp.chk('wb september old slab', pg_temp.amt(r, 'PT'), 200);
  r := hr.statutory_for_run(o1, '2026-10-01', e_wb, pg_temp.ln(45000, 0, 0)); perform pg_temp.chk('wb october new slab', pg_temp.amt(r, 'PT'), 140);
  r := hr.statutory_for_run(o1, '2026-10-01', e_wb, pg_temp.ln(20000, 0, 0)); perform pg_temp.chk('wb 20000', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-10-01', e_wb, pg_temp.ln(150000, 0, 0)); perform pg_temp.chk('wb 150000', pg_temp.amt(r, 'PT'), 208);
  r := hr.statutory_for_run(o1, '2026-11-01', e_cg, pg_temp.ln(50000, 0, 0)); perform pg_temp.chk('chhattisgarh no pt', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_ar, pg_temp.ln(50000, 0, 0)); perform pg_temp.chk('arunachal no pt', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_jk, pg_temp.ln(50000, 0, 0)); perform pg_temp.chk('jk no pt', pg_temp.amt(r, 'PT'), null);
  r := hr.statutory_for_run(o1, '2026-11-01', e_dl, pg_temp.ln(50000, 0, 0)); perform pg_temp.chk('delhi no pt', pg_temp.amt(r, 'PT'), null);
  raise notice 'test-0305 passed';
end $$;

rollback;
