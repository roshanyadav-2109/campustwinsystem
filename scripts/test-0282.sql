-- Self-test for 0282a/0282b (Fable review fixes). Run through scripts/dry-run.py with both migrations (everything rolls back):
--   python scripts/dry-run.py supabase/migrations/0282a_hr_review_security.sql supabase/migrations/0282b_hr_review_payroll.sql scripts/test-0282.sql
-- Every expected rupee is worked by hand (comments show the working) and none is taken from the functions under test.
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
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_system() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
grant execute on function pg_temp.as_user(uuid), pg_temp.as_system() to public;
create or replace function pg_temp.chk(p_what text, p_got numeric, p_want numeric) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, wanted %', p_what, p_got, p_want; end if;
end $$;
create or replace function pg_temp.amt(r jsonb, p_code text) returns numeric language sql as $$
  select (select (x ->> 'amount')::numeric from jsonb_array_elements(r -> 'lines') x where x ->> 'code' = p_code limit 1)
$$;
-- one salary line for statutory_for_run
create or replace function pg_temp.l(p_code text, p_amt numeric, p_source text default 'pay', p_role text default null, p_taxable boolean default true) returns jsonb language sql as $$
  select jsonb_build_object('code', p_code, 'kind', 'earning', 'amount', p_amt, 'taxable', p_taxable, 'pf_wage', false, 'esi_wage', false, 'source', p_source, 'role', p_role)
$$;

do $$
declare
  uown uuid; uhr1 uuid; uhr2 uuid; upay uuid; uexec uuid; uemp uuid; uoth uuid; uacc uuid;
  o1 uuid; o2 uuid; ids jsonb := '{}'::jsonb; e record; n int; n2 int; j jsonb; r jsonb; v numeric; t text;
  dA bigint; dB bigint; dC bigint; l1 bigint; l2 bigint; s_std bigint; c_xmas bigint; c_basic bigint; c_hra bigint; c_nps bigint;
  rj bigint; rf bigint; rg bigint; rx bigint; hold bigint; ot bigint; sl bigint; k text; dec bigint; sdesig bigint; email_exec text; email_hr1 text; email_oth text;
  g1 bigint; emp_pay bigint; emp_x bigint; emp_y bigint; fy date := '2026-04-01';
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  select id into uexec from auth.users order by created_at limit 1 offset 4;
  select id into uemp from auth.users order by created_at limit 1 offset 5;
  select id into uoth from auth.users order by created_at limit 1 offset 6;
  select id into uacc from auth.users order by created_at limit 1 offset 7;
  if uacc is null then raise exception 'SETUP: need eight logins on this project'; end if;
  select email into email_exec from auth.users where id = uexec;
  select email into email_hr1 from auth.users where id = uhr1;
  select email into email_oth from auth.users where id = uoth;

  insert into core.organisation (name, kind) values ('Sample — Review fixes one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — Review fixes two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uown, 'owner'), (o2, uoth, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, uhr1, 'hr_head'), (o1, uhr2, 'hr_head'), (o1, upay, 'payroll'), (o1, uexec, 'hr_exec'), (o1, uacc, 'accounts');
  insert into hr.settings (org_id, brand_name) values (o1, 'Sample review one'), (o2, 'Sample review two');
  insert into hr.department (org_id, name) values (o1, 'Dept A') returning id into dA;
  insert into hr.department (org_id, name) values (o1, 'Dept B') returning id into dB;
  insert into hr.department (org_id, name) values (o1, 'Dept C') returning id into dC;
  insert into hr.location (org_id, name, state) values (o1, 'Place one', null) returning id into l1;
  insert into hr.location (org_id, name, state) values (o1, 'Place two', null) returning id into l2;

  -- ============================================================ A3: stale hr.team rows grant nothing
  insert into hr.team (org_id, user_id) values (o1, uemp);
  perform pg_temp.as_user(uemp);
  if hr.has_role(o1, 'hr_head') or hr.has_role(o1, 'hr_exec') or hr.is_admin(o1) then raise exception 'FAIL A3: a stale hr.team row grants access'; end if;
  perform pg_temp.as_system();
  delete from hr.team where org_id = o1;
  -- a suspended membership or a suspended organisation loses its roles
  insert into core.membership (org_id, user_id, role) values (o1, uexec, 'member');
  update core.membership set status = 'suspended' where org_id = o1 and user_id = uexec;
  perform pg_temp.as_user(uexec);
  if hr.has_role(o1, 'hr_exec') then raise exception 'FAIL E: a suspended membership keeps its roles'; end if;
  perform pg_temp.as_system();
  update core.membership set status = 'active' where org_id = o1 and user_id = uexec;
  perform pg_temp.as_user(uexec);
  if not hr.has_role(o1, 'hr_exec') then raise exception 'FAIL E: active member lost the role'; end if;
  perform pg_temp.as_system();
  update core.organisation set status = 'suspended' where id = o1;
  perform pg_temp.as_user(uhr1);
  if hr.has_role(o1, 'hr_head') then raise exception 'FAIL E: roles survive a suspended organisation'; end if;
  perform pg_temp.as_system();
  update core.organisation set status = 'active' where id = o1;

  -- ============================================================ people
  insert into hr.employee (org_id, code, full_name, date_of_joining, department_id, location_id, user_id) values
    (o1, 'HR1', 'Head One', '2020-01-01', dA, l1, uhr1),
    (o1, 'PAY', 'Payroll Person', '2020-01-01', dA, l1, upay),
    (o1, 'EXE', 'Exec Own Record', '2020-01-01', dA, l1, uexec),
    (o1, 'COL', 'Colleague', '2020-01-01', dA, l1, null),
    (o1, 'EMP', 'Plain Employee', '2020-01-01', dA, l1, uemp);
  for e in select id, code from hr.employee where org_id = o1 loop ids := ids || jsonb_build_object(e.code, e.id); end loop;

  -- ============================================================ A4: a login cannot be re-pointed by the people it would benefit
  perform pg_temp.as_user(uexec);                         -- an HR executive with her own record (EXE) cannot take over COL
  update hr.employee set email = email_exec where id = (ids ->> 'COL')::bigint;
  update hr.employee set user_id = uexec where id = (ids ->> 'COL')::bigint;
  perform pg_temp.as_system();
  if (select user_id from hr.employee where id = (ids ->> 'COL')::bigint) is not null then raise exception 'FAIL A4: HR linked a colleague record to her own login'; end if;
  -- an HR person with NO record of their own: same attack
  delete from hr.employee where id = (ids ->> 'EXE')::bigint;
  perform pg_temp.as_user(uexec);
  update hr.employee set email = email_exec where id = (ids ->> 'COL')::bigint;
  perform pg_temp.as_system();
  if (select user_id from hr.employee where id = (ids ->> 'COL')::bigint) is not null then raise exception 'FAIL A4: HR with no record linked a colleague to her own login by email'; end if;
  update hr.employee set email = null where id = (ids ->> 'COL')::bigint;
  -- the HR Head cannot blank their own link (the self checks rely on it)
  perform pg_temp.as_user(uhr1);
  update hr.employee set user_id = null where id = (ids ->> 'HR1')::bigint;
  perform pg_temp.as_system();
  if (select user_id from hr.employee where id = (ids ->> 'HR1')::bigint) is distinct from uhr1 then raise exception 'FAIL A4: HR Head blanked their own login link'; end if;
  -- a new record cannot name a login
  perform pg_temp.as_user(uhr1);
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o1, 'NEW', 'New Person', uown, '2026-01-01');
  perform pg_temp.as_system();
  if (select user_id from hr.employee where org_id = o1 and code = 'NEW') is not null then raise exception 'FAIL A4: an insert named a login'; end if;
  delete from hr.employee where org_id = o1 and code = 'NEW';
  -- the dedicated function: HR Head links someone else, never themself, never their own record
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.link_login(%s, %L)', (ids ->> 'COL'), email_hr1)) is not true then raise exception 'FAIL A4: link to own login'; end if;
  if pg_temp.denied(format('select hr.link_login(%s, %L)', (ids ->> 'HR1'), email_oth)) is not true then raise exception 'FAIL A4: own record re-pointed'; end if;
  perform hr.link_login((ids ->> 'COL')::bigint, email_oth);
  perform pg_temp.as_system();
  if (select user_id from hr.employee where id = (ids ->> 'COL')::bigint) is distinct from uoth then raise exception 'FAIL A4: link_login did not link'; end if;
  if not exists (select 1 from hr.access_event where org_id = o1 and entity = 'employee_login' and actor_id = uhr1) then raise exception 'FAIL A4: link not logged'; end if;
  perform pg_temp.as_user(uexec);
  if pg_temp.denied(format('select hr.link_login(%s, null)', (ids ->> 'COL'))) is not true then raise exception 'FAIL A4: HR executive used link_login'; end if;
  perform pg_temp.as_system();
  perform hr._ensure_setting(o1);
  update hr.employee set user_id = null where id = (ids ->> 'COL')::bigint;      -- (as the system)
  insert into hr.employee (org_id, code, full_name, date_of_joining, user_id) values (o1, 'EXE', 'Exec Own Record', '2020-01-01', uexec) returning id into n;
  ids := ids || jsonb_build_object('EXE', n);

  -- ============================================================ A8 and E: owner is not HR Head and sees small groups never
  perform pg_temp.as_user(uown);
  if hr.has_role(o1, 'hr_head') or hr.can_see_pay(o1, (ids ->> 'PAY')::bigint) then raise exception 'FAIL A8: the owner sees pay'; end if;
  perform hr.take_hr_head(o1);
  if not hr.has_role(o1, 'hr_head') then raise exception 'FAIL A8: owner could not take the role'; end if;
  perform pg_temp.as_system();
  if not exists (select 1 from hr.access_event where org_id = o1 and entity = 'role_grant' and actor_id = uown) then raise exception 'FAIL A8: taking the role not logged'; end if;
  delete from hr.role_grant where org_id = o1 and user_id = uown;
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.take_hr_head(%L)', o1)) is not true then raise exception 'FAIL A8: a non-owner took HR Head'; end if;
  perform pg_temp.as_system();

  -- ============================================================ payroll setup (as payroll)
  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o1);
  select id into s_std from hr.pay_structure where org_id = o1 and name = 'Standard (private)';
  select id into c_hra from hr.pay_component where org_id = o1 and code = 'HRA';
  if (select role from hr.pay_component where id = c_hra) is distinct from 'hra' then raise exception 'FAIL C8: seeded HRA has no role'; end if;
  c_xmas := hr.save_component(o1, '{"code":"XMAS","name":"Festival pay","kind":"earning"}'::jsonb);
  c_nps := hr.save_component(o1, '{"code":"NPSER","name":"Employer NPS","kind":"earning","role":"nps_er"}'::jsonb);
  if (select code_wage from hr.pay_component where id = c_nps) then raise exception 'FAIL C3: the NPS role counts as wages'; end if;
  if pg_temp.denied(format($f$select hr.save_component(%L, '{"code":"BAD","name":"Bad","kind":"earning","role":"nonsense"}'::jsonb)$f$, o1)) is not true then raise exception 'FAIL: unknown role accepted'; end if;
  perform pg_temp.as_system();

  -- ============================================================ A7: no self-dealing
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.assign_pay(%s, %L, %s, 50000)', (ids ->> 'PAY'), '2026-01-01'::date, s_std)) is not true then raise exception 'FAIL A7: assign_pay to self'; end if;
  if pg_temp.denied(format('select hr.set_lop(%s, %L, 2, %L)', (ids ->> 'PAY'), '2026-01-01'::date, 'x')) is not true then raise exception 'FAIL A7: set_lop on self'; end if;
  if pg_temp.denied(format('select hr.add_one_time(%s, %L, %s, 1, 1000, null)', (ids ->> 'PAY'), '2026-01-01'::date, c_xmas)) is not true then raise exception 'FAIL A7: one-time pay for self'; end if;
  if pg_temp.denied(format($f$select hr.payroll_save_ids(%s, '{"uan":"100123456789"}'::jsonb)$f$, (ids ->> 'PAY'))) is not true then raise exception 'FAIL A7: payroll_save_ids on self'; end if;
  perform pg_temp.as_system();
  insert into hr.employee_pay (org_id, employee_id, effective_from, structure_id, monthly_gross) values (o1, (ids ->> 'PAY')::bigint, '2025-01-01', s_std, 30000);
  insert into hr.salary_hold (org_id, employee_id, from_month, reason) values (o1, (ids ->> 'PAY')::bigint, '2026-01-01', 'test') returning id into hold;
  insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount) values (o1, (ids ->> 'PAY')::bigint, '2026-01-01', c_xmas, 1, 500) returning id into ot;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.release_salary(%s)', hold)) is not true then raise exception 'FAIL A7: release own hold'; end if;
  if pg_temp.denied(format('select hr.remove_one_time(%s)', ot)) is not true then raise exception 'FAIL A7: remove own one-time pay'; end if;
  if pg_temp.denied(format('select hr.hold_salary(%s, %L, %L)', (ids ->> 'PAY'), '2026-02-01'::date, 'x')) is not true then raise exception 'FAIL A7: hold own salary'; end if;
  perform pg_temp.as_system();
  delete from hr.salary_hold where id = hold; delete from hr.one_time_pay where id = ot; perform set_config('hr.pay_edit', 'on', true); delete from hr.employee_pay where employee_id = (ids ->> 'PAY')::bigint; perform set_config('hr.pay_edit', 'off', true);
  -- tax declarations: own proofs cannot be verified; own previous-income figures cannot be set by oneself
  perform hr.save_tax_declaration(o1, (ids ->> 'PAY')::bigint, fy, '{"regime":"new","items":[{"code":"sec_80d_self","amount":5000}]}');
  select i.id into n from hr.tax_decl_item i where i.employee_id = (ids ->> 'PAY')::bigint;
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format('select hr.verify_tax_item(%s, 5000, %L)', n, 'verified')) is not true then raise exception 'FAIL A7: verified own proof'; end if;
  perform hr.save_tax_declaration(o1, (ids ->> 'PAY')::bigint, fy, '{"prev_income":999999,"prev_tds":50000}');
  perform pg_temp.as_system();
  if (select prev_income from hr.tax_declaration where employee_id = (ids ->> 'PAY')::bigint) <> 0 then raise exception 'FAIL A7: payroll person set own previous income'; end if;
  perform pg_temp.as_user(uhr1);
  perform hr.verify_tax_item(n, 5000, 'verified');                                        -- someone else can
  perform pg_temp.as_system();
  perform pg_temp.as_user(uexec);
  if pg_temp.denied(format($f$select hr.save_employee_stat(%L, %s, '{"vpf_pct":10}'::jsonb)$f$, o1, (ids ->> 'EXE'))) is not true then raise exception 'FAIL A7: HR exec changed stat options'; end if;
  perform pg_temp.as_system();

  -- ============================================================ A9: sensitive tables only through logged functions
  perform pg_temp.as_user(upay);
  if pg_temp.denied('select count(*) from hr.stat_ledger') is not true or pg_temp.denied('select count(*) from hr.tax_declaration') is not true
     or pg_temp.denied('select count(*) from hr.tax_decl_item') is not true then raise exception 'FAIL A9: direct read of a sensitive table'; end if;
  perform pg_temp.as_system();
  perform pg_temp.as_user(uhr1);
  j := hr.tax_declaration_get(o1, (ids ->> 'PAY')::bigint, fy);
  if j ->> 'regime' is distinct from 'new' or j -> 'items' -> 0 ->> 'status' is distinct from 'verified' then raise exception 'FAIL A9: declaration read %', j; end if;
  perform pg_temp.as_system();
  if (select count(*) from hr.access_event where org_id = o1 and actor_id = uhr1 and entity = 'tax_declaration' and kind = 'salary_view') <> 1 then raise exception 'FAIL A9: read not logged'; end if;
  perform pg_temp.as_user(uexec);
  if pg_temp.denied(format('select hr.tax_declaration_get(%L, %s, %L)', o1, (ids ->> 'PAY'), fy)) is not true then raise exception 'FAIL A9: HR exec read a declaration'; end if;
  perform pg_temp.as_system();

  -- ============================================================ A10 and E: noting views, logs across organisations
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.note_private_view(%L, %s, %L)', o1, (ids ->> 'PAY'), 'arbitrary text')) is not true then raise exception 'FAIL A10: free text accepted'; end if;
  perform hr.note_private_view(o1, (ids ->> 'PAY')::bigint, 'statutory');
  perform pg_temp.as_system();
  perform pg_temp.as_user(uoth);                       -- the owner of the other organisation
  if hr.pay_access(o1, (ids ->> 'PAY')::bigint) then raise exception 'FAIL E: pay_access across organisations'; end if;
  perform pg_temp.as_system();
  if exists (select 1 from hr.access_event where org_id = o1 and actor_id = uoth) then raise exception 'FAIL E: another organisation wrote into this log'; end if;
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.note_private_view(%L, %s, %L)', o2, (ids ->> 'PAY'), 'statutory')) is not true then raise exception 'FAIL A10: employee of another organisation'; end if;
  perform pg_temp.as_system();

  -- ============================================================ E: own attendance and leave balance, read-only guard
  perform pg_temp.as_user(uexec);
  if pg_temp.denied(format('insert into hr.attendance (org_id, employee_id, day, status) values (%L, %s, %L, %L)', o1, (ids ->> 'EXE'), '2026-01-05'::date, 'present')) is not true then raise exception 'FAIL E: HR wrote own attendance'; end if;
  insert into hr.attendance (org_id, employee_id, day, status) values (o1, (ids ->> 'COL')::bigint, '2026-01-05', 'present');   -- a colleague's is fine
  perform pg_temp.as_system();
  update core.subscription set status = 'paused' where org_id = o1 and product_code = 'hr';
  update core.subscription set status = 'active' where org_id = o1 and product_code = 'hr';

  -- ============================================================ C10: regime policy
  update hr.stat_setting set regime_lock_month = null where org_id = o1;
  insert into hr.stat_setting (org_id, regime_lock_month) values (o1, 6) on conflict (org_id) do update set regime_lock_month = 6;
  perform hr.save_tax_declaration(o1, (ids ->> 'EMP')::bigint, fy, '{"regime":"new"}');
  perform pg_temp.as_user(uemp);
  if pg_temp.denied(format($f$select hr.save_tax_declaration(%L, %s, %L, '{"regime":"old"}')$f$, o1, (ids ->> 'EMP'), fy)) is not true then raise exception 'FAIL C10: regime changed after the lock month'; end if;
  perform hr.save_tax_declaration(o1, (ids ->> 'EMP')::bigint, fy, '{"regime":"new","metro":true}');   -- the same regime stays editable
  perform pg_temp.as_system();
  update hr.stat_setting set regime_lock_month = null where org_id = o1;
  perform pg_temp.as_user(uemp);
  perform hr.save_tax_declaration(o1, (ids ->> 'EMP')::bigint, fy, '{"regime":"old"}');
  perform pg_temp.as_system();
  delete from hr.tax_declaration where employee_id = (ids ->> 'EMP')::bigint;

  -- ============================================================ B1: one-time pay, encashment and arrears are not repeated in the TDS projection
  -- January 2026 (FY 2025-26, 3 months left, new regime, 75,000 standard deduction, rounding to Rs 10, cess 4%), no earlier months.
  -- Regular 4,00,000 a month + one-off 4,00,000: income = 4,00,000 x 3 + 4,00,000 - 75,000 = 15,25,000
  -- tax = 20,000 (4-8L) + 40,000 (8-12L) + 3,25,000 x 15% = 48,750 -> 1,08,750; + 4% cess = 1,13,100; per month 1,13,100 / 3 = 37,700.
  n := (ids ->> 'COL')::bigint;
  for k in select unnest(array['one_time', 'encashment', 'arrears']) loop
    r := hr.statutory_for_run(o1, '2026-01-01', n, jsonb_build_array(pg_temp.l('BASIC', 400000), pg_temp.l('XMAS', 400000, k)));
    perform pg_temp.chk('B1 TDS with ' || k || ' pay', pg_temp.amt(r, 'TDS'), 37700);
  end loop;
  r := hr.statutory_for_run(o1, '2026-01-01', n, jsonb_build_array(pg_temp.l('BASIC', 400000), pg_temp.l('BONUS', 400000)));   -- old-style callers: code in the list
  perform pg_temp.chk('B1 TDS code match still works', pg_temp.amt(r, 'TDS'), 37700);
  -- treated as regular it would be (4,00,000 + 4,00,000) x 3 - 75,000 = 23,25,000: 20,000+40,000+60,000+80,000+3,25,000x25% (81,250) = 2,81,250 x 1.04 = 2,92,500 / 3 = 97,500
  r := hr.statutory_for_run(o1, '2026-01-01', n, jsonb_build_array(pg_temp.l('BASIC', 400000), pg_temp.l('XMAS', 400000)));
  perform pg_temp.chk('B1 no source and an unknown code is regular pay', pg_temp.amt(r, 'TDS'), 97500);

  -- ============================================================ C1: ESI coverage on the wage RATE
  update hr.employee set esi_applicable = true where id = n;
  r := hr.statutory_for_run(o1, '2026-04-01', n, jsonb_build_array(jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', 15000, 'taxable', true, 'esi_wage', true, 'source', 'pay'),
        jsonb_build_object('code', 'ESI_RATE', 'kind', 'rate', 'amount', 25000), jsonb_build_object('code', 'GROSS_RATE', 'kind', 'rate', 'amount', 25000)));
  perform pg_temp.chk('C1 rate 25,000 earned 15,000: not covered', pg_temp.amt(r, 'ESI_EE'), null);
  r := hr.statutory_for_run(o1, '2026-04-01', n, jsonb_build_array(jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', 15000, 'taxable', true, 'esi_wage', true, 'source', 'pay')));
  perform pg_temp.chk('C1 no rate given: earned 15,000 covered, ee = 15,000 x 0.75% rounded up', pg_temp.amt(r, 'ESI_EE'), 113);       -- 112.5 -> 113
  r := hr.statutory_for_run(o1, '2026-04-01', n, jsonb_build_array(jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', 12000, 'taxable', true, 'esi_wage', true, 'source', 'pay'),
        jsonb_build_object('code', 'ESI_RATE', 'kind', 'rate', 'amount', 20000), jsonb_build_object('code', 'GROSS_RATE', 'kind', 'rate', 'amount', 20000)));
  perform pg_temp.chk('C1 rate 20,000 earned 12,000: covered, ee on earned 12,000 (90)', pg_temp.amt(r, 'ESI_EE'), 90);
  perform pg_temp.chk('C1 er 12,000 x 3.25% = 390', pg_temp.amt(r, 'ESI_ER'), 390);
  update hr.employee set esi_applicable = false where id = n;

  -- ============================================================ C2: old regime senior and super senior
  -- April 2026, regular 60,000 a month: 7,20,000 less standard 50,000 = 6,70,000
  -- normal: 12,500 (2.5-5L) + 1,70,000 x 20% = 34,000 -> 46,500 + cess = 48,360 -> per month 4,030
  -- senior (60+): 10,000 (3-5L) + 34,000 = 44,000 -> 45,760 -> 3,813; super senior (80+): 34,000 -> 35,360 -> 2,947
  insert into hr.employee (org_id, code, full_name, date_of_joining, date_of_birth) values
    (o1, 'TX0', 'Normal age', '2020-01-01', '1990-01-01'), (o1, 'TX1', 'Senior', '2020-01-01', '1960-01-01'), (o1, 'TX2', 'Super senior', '2020-01-01', '1940-01-01');
  update hr.employee set pf_applicable = false, pt_applicable = false where org_id = o1 and code like 'TX%';
  for e in select id, code from hr.employee where org_id = o1 loop ids := ids || jsonb_build_object(e.code, e.id); end loop;
  for e in select id, code from hr.employee where org_id = o1 and code like 'TX%' loop
    perform hr.save_tax_declaration(o1, e.id, fy, '{"regime":"old"}');
    r := hr.statutory_for_run(o1, '2026-04-01', e.id, jsonb_build_array(pg_temp.l('BASIC', 60000)));
    perform pg_temp.chk('C2 TDS ' || e.code, pg_temp.amt(r, 'TDS'), case e.code when 'TX0' then 4030 when 'TX1' then 3813 else 2947 end);
  end loop;
  perform pg_temp.chk('C2 income_tax senior 6,70,000', hr.income_tax(fy, 'old', 670000, 'senior'), 45760);
  perform pg_temp.chk('C2 income_tax old default band', hr.income_tax(fy, 'old', 670000), 48360);

  -- ============================================================ C3: employer NPS from payroll, capped; the declared figure is ignored
  -- April 2026, basic 1,50,000 + employer NPS 30,000 a month (taxable, as part of pay): 21,60,000 a year
  -- NPS 3,60,000 a year, cap 14% of basic 18,00,000 = 2,52,000 -> deduct 2,52,000; income 21,60,000 - 75,000 - 2,52,000 = 18,33,000
  -- tax = 20,000 + 40,000 + 60,000 + 2,33,000 x 20% (46,600) = 1,66,600 + 4% = 1,73,264 -> 1,73,260; per month 14,438
  n := (ids ->> 'TX0')::bigint;
  perform hr.save_tax_declaration(o1, n, fy, '{"regime":"new","items":[{"code":"sec_80ccd2","amount":500000}]}');
  r := hr.statutory_for_run(o1, '2026-04-01', n, jsonb_build_array(pg_temp.l('BASIC', 150000, 'pay', 'basic'), pg_temp.l('NPSER', 30000, 'pay', 'nps_er')));
  perform pg_temp.chk('C3 TDS with payroll employer NPS', pg_temp.amt(r, 'TDS'), 14438);
  -- no payroll NPS component: the declared 5,00,000 is ignored: 21,60,000 - 75,000 = 20,85,000 -> 1,20,000 + 80,000 + 85,000 x 25% (21,250) = 2,21,250 x 1.04 = 2,30,100 -> 19,175
  r := hr.statutory_for_run(o1, '2026-04-01', n, jsonb_build_array(pg_temp.l('BASIC', 180000, 'pay', 'basic')));
  perform pg_temp.chk('C3 declared employer NPS ignored', pg_temp.amt(r, 'TDS'), 19175);

  -- ============================================================ C8: HRA and basic matched by role, not by code
  -- April 2026, old regime: basic (role) 50,000, HRA (role) 20,000; rent declared 2,70,000, not metro
  -- exempt HRA = least(2,40,000 HRA; 2,70,000 - 10% of 6,00,000 basic = 2,10,000; 40% of basic 2,40,000) = 2,10,000
  -- income = 70,000 x 12 = 8,40,000 - 50,000 - 2,10,000 = 5,80,000: 12,500 + 80,000 x 20% (16,000) = 28,500 x 1.04 = 29,640; per month 2,470
  n := (ids ->> 'TX0')::bigint;
  perform hr.save_tax_declaration(o1, n, fy, '{"regime":"old","metro":false,"items":[{"code":"hra_rent","amount":270000}]}');
  r := hr.statutory_for_run(o1, '2026-04-01', n, jsonb_build_array(pg_temp.l('BASICX', 50000, 'pay', 'basic'), pg_temp.l('HOUSE', 20000, 'pay', 'hra')));
  perform pg_temp.chk('C8 HRA exemption by role', pg_temp.amt(r, 'TDS'), 2470);

  -- ============================================================ C5: bonus eligibility on the wage rate
  -- A: earned 8,000 a month, rate 8,000: base min(8,000; 7,000) x 12 = 84,000 x 8.33% = 6,997.2 -> 6,997
  -- B: earned 8,000 (loss of pay) but the wage RATE is 25,000 (above 21,000): not eligible
  insert into hr.stat_ledger (org_id, employee_id, month, gross, code_wage, wage_rate, paid_days)
    select o1, (ids ->> 'COL')::bigint, m, 8000, 8000, 8000, 30 from generate_series('2026-04-01'::date, '2027-03-01'::date, interval '1 month') m;
  insert into hr.stat_ledger (org_id, employee_id, month, gross, code_wage, wage_rate, paid_days)
    select o1, (ids ->> 'EMP')::bigint, m, 8000, 8000, 25000, 30 from generate_series('2026-04-01'::date, '2027-03-01'::date, interval '1 month') m;
  select bonus into v from hr.bonus_calc(o1, fy, 8.33) where employee_id = (ids ->> 'COL')::bigint;
  perform pg_temp.chk('C5 bonus, eligible by rate', v, 6997);
  select bonus into v from hr.bonus_calc(o1, fy, 8.33) where employee_id = (ids ->> 'EMP')::bigint;
  perform pg_temp.chk('C5 bonus, not eligible by rate', v, 0);
  delete from hr.stat_ledger where org_id = o1;

  -- ============================================================ B3, C7: gratuity from the pay revision in force, not the part-month ledger
  -- joined 1 Jan 2018, left 15 Mar 2026: 8 years 2 months -> 8 years counted; basic 40,000 (50% of gross 80,000) -> 40,000 x 15 / 26 x 8 = 1,84,615.38 -> 1,84,615
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'GR1', 'Gratuity', '2018-01-01') returning id into g1;
  insert into hr.employee_pay (org_id, employee_id, effective_from, structure_id, monthly_gross) values (o1, g1, '2018-01-01', s_std, 80000);
  insert into hr.stat_ledger (org_id, employee_id, month, gross, code_wage) values (o1, g1, '2026-03-01', 24000, 12000);   -- a part month: 12,000
  j := hr.gratuity_amount(o1, g1, '2026-03-15');
  perform pg_temp.chk('B3 gratuity wage', (j ->> 'last_wage')::numeric, 40000);
  perform pg_temp.chk('B3 gratuity', (j ->> 'amount')::numeric, 184615);
  delete from hr.stat_ledger where org_id = o1; perform set_config('hr.pay_edit', 'on', true); delete from hr.employee_pay where employee_id = g1; perform set_config('hr.pay_edit', 'off', true);

  -- ============================================================ B10: formula injection in CSV cells
  if hr._csv('=1+1') <> '"''=1+1"' or hr._csv(E'\tx') <> E'"''\tx"' or hr._csv('@SUM(A1)') <> '"''@SUM(A1)"' or hr._csv('-5') <> '"''-5"' or hr._csv('plain') <> 'plain' then
    raise exception 'FAIL B10: csv cell %', hr._csv('=1+1'); end if;

  -- ============================================================ the 50% wage rule looks at regular pay only (reimbursements are not wages)
  -- regular pay 30,000 (PF wage 10,000): wages count as 15,000 -> PF 12% = 1,800; a 40,000 reimbursement must not lift it (it once gave 3,000)
  r := hr.statutory_for_run(o1, '2026-11-01', (ids ->> 'COL')::bigint, jsonb_build_array(
        jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', 10000, 'taxable', true, 'pf_wage', true, 'source', 'pay'),
        jsonb_build_object('code', 'OTHER', 'kind', 'earning', 'amount', 20000, 'taxable', true, 'source', 'pay'),
        jsonb_build_object('code', 'REIMB', 'kind', 'earning', 'amount', 40000, 'taxable', false, 'source', 'one_time')));
  perform pg_temp.chk('wage rule ignores a reimbursement', pg_temp.amt(r, 'PF_EE'), 1800);
  r := hr.statutory_for_run(o1, '2026-11-01', (ids ->> 'COL')::bigint, jsonb_build_array(
        jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', 10000, 'taxable', true, 'pf_wage', true, 'source', 'pay'),
        jsonb_build_object('code', 'OTHER', 'kind', 'earning', 'amount', 20000, 'taxable', true, 'source', 'pay')));
  perform pg_temp.chk('wage rule, same without the reimbursement', pg_temp.amt(r, 'PF_EE'), 1800);

  -- ============================================================ B9: the wage rule needs a second person
  perform pg_temp.as_user(upay);
  if pg_temp.denied(format($f$select hr.save_pay_setting(%L, '{"wage_floor_percent":40}'::jsonb)$f$, o1)) is not true then raise exception 'FAIL B9: wage rule changed directly'; end if;
  perform hr.save_pay_setting(o1, '{"payslip_note":"note","early_calc_day":null}'::jsonb);        -- other settings are still saved
  n := hr.request_wage_rule(o1, 40, 'agreed with the auditor');
  if pg_temp.denied(format('select hr.decide_wage_rule(%s, true)', n)) is not true then raise exception 'FAIL B9: the requester approved'; end if;
  perform pg_temp.as_system();
  perform pg_temp.as_user(uhr1);
  perform hr.decide_wage_rule(n, true);
  perform pg_temp.as_system();
  if (select wage_floor_percent from hr.payroll_setting where org_id = o1) <> 40 then raise exception 'FAIL B9: wage rule not applied'; end if;
  update hr.payroll_setting set wage_floor_percent = 50 where org_id = o1;
  if not exists (select 1 from hr.access_event where org_id = o1 and entity = 'wage_rule' and action = 'approved') then raise exception 'FAIL B9: not audited'; end if;

  raise notice 'test-0282 part 1 (security, statutory) OK';
  perform pg_temp.as_system();
end $$;

-- ================================================================ part 2: whole payroll runs (B2, B5, B6, B7, B8, C9, D, A8 totals)
do $$
declare
  uown uuid; uhr1 uuid; upay uuid; uacc uuid; uhr2 uuid; uexec uuid;
  o1 uuid; s_std bigint; dA bigint; dB bigint; dC bigint; l1 bigint; l2 bigint; ids jsonb := '{}'::jsonb; e record; n int; v numeric; j jsonb;
  rj bigint; rf bigint; rk bigint; rl bigint; rm bigint; r hr.payroll_run; p hr.payslip; key text; hold bigint; ht record;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into uhr2 from auth.users order by created_at limit 1 offset 2;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  select id into uexec from auth.users order by created_at limit 1 offset 4;
  select id into uacc from auth.users order by created_at limit 1 offset 7;
  insert into core.organisation (name, kind) values ('Sample — Review fixes runs', 'business') returning id into o1;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uown, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, uhr1, 'hr_head'), (o1, uhr2, 'hr_head'), (o1, upay, 'payroll'), (o1, uacc, 'accounts');
  insert into hr.settings (org_id, brand_name) values (o1, 'Sample runs');
  insert into hr.department (org_id, name) values (o1, 'Dept A') returning id into dA;
  insert into hr.department (org_id, name) values (o1, 'Dept B') returning id into dB;
  insert into hr.department (org_id, name) values (o1, 'Dept C') returning id into dC;
  insert into hr.location (org_id, name) values (o1, 'Place one') returning id into l1;
  insert into hr.location (org_id, name) values (o1, 'Place two') returning id into l2;
  -- P1 to P4 and the two joiners in Dept A (6), P5 and P6 in Dept B (2), P7 in Dept C (1)
  insert into hr.employee (org_id, code, full_name, date_of_joining, department_id, location_id, gender) values
    (o1, 'P1', 'P One', '2020-01-01', dA, l1, 'male'), (o1, 'P2', 'P Two', '2020-01-01', dA, l1, 'male'), (o1, 'P3', 'P Three', '2020-01-01', dA, l1, 'male'),
    (o1, 'P4', 'P Four', '2020-01-01', dA, l1, 'male'), (o1, 'J31', 'Joined 31 Jan', '2026-01-31', dA, l1, 'male'), (o1, 'J15', 'Joined 15 Jan', '2026-01-15', dA, l1, 'male'),
    (o1, 'P5', 'P Five', '2020-01-01', dB, l1, 'male'), (o1, 'P6', 'P Six', '2020-01-01', dB, l1, 'male'), (o1, 'P7', 'P Seven', '2020-01-01', dC, l1, 'male'),
    (o1, 'F15', 'Joined 15 Feb', '2026-02-15', dA, l1, 'male');
  for e in select id, code from hr.employee where org_id = o1 loop ids := ids || jsonb_build_object(e.code, e.id); end loop;
  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o1);
  select id into s_std from hr.pay_structure where org_id = o1 and name = 'Standard (private)';
  -- gross 30,000: basic 15,000, HRA 6,000, conveyance 1,600, special 7,400
  for e in select x.value::bigint as id, x.key as code from jsonb_each_text(ids) x loop
    perform hr.assign_pay(e.id, case e.code when 'J31' then '2026-01-31' when 'J15' then '2026-01-15' when 'F15' then '2026-02-15' else '2025-01-01' end::date, s_std, 30000);
  end loop;
  perform hr.save_pay_setting(o1, '{"attendance_mode":"leave_only","days_basis":"30"}'::jsonb);
  perform pg_temp.as_system();
  update hr.employee set pf_applicable = false, pt_applicable = false where org_id = o1;

  -- ============================================================ B5 + B8 + B2: January 2026 on the 30-day basis
  perform pg_temp.as_user(upay);
  rj := hr.create_run(o1, '2026-01-01');
  j := hr.calculate_run(rj);
  perform pg_temp.as_system();
  if (j ->> 'employees')::int < 9 then raise exception 'DEBUG calc %: % emps, plan rows %', j, (select count(*) from hr.employee_pay where org_id = o1), (select count(*) from hr.attendance_summary_core(o1, '2026-01-01')); end if;
  -- full month: 30 days, no loss of pay: 30,000; joined 31 Jan: 1 day: 500 + 200 + 53 + 247 = 1,000; joined 15 Jan: 17 days: 8,500 + 3,400 + 907 + 4,193 = 17,000
  select gross_pay into v from hr.payslip where run_id = rj and snapshot ->> 'code' = 'P1';   perform pg_temp.chk('B5 full month on a 30-day basis', v, 30000);
  select gross_pay into v from hr.payslip where run_id = rj and snapshot ->> 'code' = 'J31';  perform pg_temp.chk('B5 joiner on 31 Jan gets 1 day', v, 1000);
  select gross_pay into v from hr.payslip where run_id = rj and snapshot ->> 'code' = 'J15';  perform pg_temp.chk('B5 joiner on 15 Jan gets 17 days', v, 17000);
  select paid_days into v from hr.payslip where run_id = rj and snapshot ->> 'code' = 'J31';  perform pg_temp.chk('B5 paid days', v, 1);
  -- loss of pay set by hand: P2 takes 4 days: 26 days = 13,000 + 5,200 + 1,387 (1,600 x 26/30 = 1,386.67) + 6,413 (7,400 x 26/30 = 6,413.33) = 26,000
  perform pg_temp.as_user(upay);
  perform hr.set_lop((ids ->> 'P2')::bigint, '2026-01-01', 4, 'unpaid leave');
  perform hr.calculate_run(rj);
  perform pg_temp.as_system();
  select gross_pay into v from hr.payslip where run_id = rj and snapshot ->> 'code' = 'P2';  perform pg_temp.chk('B5 loss of pay', v, 26000);
  -- B2: the statutory figures are stored with the payslip
  select count(*) into n from hr.payslip_ledger where run_id = rj;
  if n <> (select count(*) from hr.payslip where run_id = rj) then raise exception 'FAIL B2: % stored ledgers', n; end if;
  -- A8: totals for the owner never show a group of fewer than 3 people: Dept A (6) shown; B (2) and C (1) are combined (3)
  perform pg_temp.as_user(upay);
  perform hr.submit_run(rj);
  perform pg_temp.as_user(uhr1);
  perform hr.approve_run(rj);
  perform pg_temp.as_system();
  -- B2: what was posted is exactly what the payslip carries; C9: no pay for days before joining is "no-pay days" (only the loss of pay is)
  select tds into v from hr.stat_ledger where employee_id = (ids ->> 'P1')::bigint and month = '2026-01-01';
  perform pg_temp.chk('B2 ledger equals the payslip (TDS)', v, coalesce((select sum(l.amount) from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id
                                                                    where s.run_id = rj and s.snapshot ->> 'code' = 'P1' and l.code = 'TDS'), 0));
  select ncp_days into v from hr.stat_ledger where employee_id = (ids ->> 'J15')::bigint and month = '2026-01-01';
  perform pg_temp.chk('C9 joiner: days before joining are not NCP', v, 0);
  select ncp_days into v from hr.stat_ledger where employee_id = (ids ->> 'P2')::bigint and month = '2026-01-01';
  perform pg_temp.chk('C9 loss of pay days are NCP', v, 4);
  perform pg_temp.as_user(uown);
  select count(*) into n from hr.run_totals(rj) where dimension = 'department' and name = 'Dept A';
  perform pg_temp.chk('A8 owner sees the big group', n, 1);
  select count(*) into n from hr.run_totals(rj) where name in ('Dept B', 'Dept C');
  perform pg_temp.chk('A8 owner never sees a small group by name', n, 0);
  select employees into v from hr.run_totals(rj) where dimension = 'department' and name = 'Smaller groups combined';
  perform pg_temp.chk('A8 small groups combined (2 + 1)', v, 3);
  select employees into v from hr.run_totals(rj) where dimension = 'total';
  perform pg_temp.chk('A8 total people', v, 9);
  perform pg_temp.as_user(upay);
  select count(*) into n from hr.run_totals(rj) where name = 'Dept C';
  perform pg_temp.chk('A8 payroll sees every group', n, 1);
  perform pg_temp.as_system();

  -- ============================================================ B8: a change of place in the month cannot pay a person twice
  perform pg_temp.as_user(upay);
  rk := hr.create_run(o1, '2026-02-01', array[l1]);
  perform hr.calculate_run(rk);
  perform pg_temp.as_system();
  if not exists (select 1 from hr.payslip where run_id = rk and snapshot ->> 'code' = 'P3') then raise exception 'FAIL B8: P3 not in the first run'; end if;
  update hr.employee set location_id = l2 where id = (ids ->> 'P3')::bigint;
  perform pg_temp.as_user(upay);
  rl := hr.create_run(o1, '2026-02-01', array[l2]);
  perform hr.calculate_run(rl);
  perform pg_temp.as_system();
  if exists (select 1 from hr.payslip where run_id = rl and snapshot ->> 'code' = 'P3') then raise exception 'FAIL B8: P3 paid in two runs of the same month'; end if;
  if not pg_temp.denied(format('insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, lop_days, unpaid_days, basis_days, paid_days) values (%L, %s, %s, %L, %L, 28, 28, 0, 0, 30, 30)',
        o1, rl, (ids ->> 'P3'), '2026-02-01'::date, '{}')) then raise exception 'FAIL B8: a second live payslip was inserted'; end if;
  -- Feb: joined 15 Feb: 14 days of 30: 7,000 + 2,800 + 747 (1,600 x 14/30 = 746.67) + 3,453 (7,400 x 14/30 = 3,453.33) = 14,000; full month on a 30-day basis in a 28-day month: 30,000
  select gross_pay into v from hr.payslip where run_id = rk and snapshot ->> 'code' = 'F15'; perform pg_temp.chk('B5 joiner on 15 Feb gets 14 days (not 16)', v, 14000);
  select gross_pay into v from hr.payslip where run_id = rk and snapshot ->> 'code' = 'P1';  perform pg_temp.chk('B5 full February on a 30-day basis', v, 30000);
  perform pg_temp.as_user(upay);
  perform hr.delete_run(rl);
  perform pg_temp.as_system();
  update hr.employee set location_id = l1 where id = (ids ->> 'P3')::bigint;
  perform pg_temp.as_user(upay);
  perform hr.delete_run(rk);
  rk := hr.create_run(o1, '2026-02-01');
  perform hr.calculate_run(rk);
  perform hr.submit_run(rk);
  perform pg_temp.as_user(uhr1);
  perform hr.approve_run(rk);

  -- ============================================================ B6: January cannot be reversed while February stands
  if pg_temp.denied(format($f$select hr.reverse_run(%s, 'wrong month')$f$, rj)) is not true then raise exception 'FAIL B6: reversed a month with a later approved month'; end if;
  perform hr.reverse_run(rk, 'February first');
  perform hr.reverse_run(rj, 'then January');
  perform pg_temp.as_system();
  if exists (select 1 from hr.stat_ledger where org_id = o1) then raise exception 'FAIL B2: ledger rows left after reversal'; end if;

  -- ============================================================ B2: an earlier month that changes after calculation makes a run stale
  perform pg_temp.as_user(upay);
  rj := hr.create_run(o1, '2026-01-01');
  perform hr.calculate_run(rj);
  perform hr.submit_run(rj);
  perform pg_temp.as_system();
  perform pg_temp.as_user(uhr1);
  perform hr.approve_run(rj);
  perform pg_temp.as_system();
  perform pg_temp.as_user(upay);
  rf := hr.create_run(o1, '2026-02-01');
  perform hr.calculate_run(rf);
  perform hr.submit_run(rf);
  perform pg_temp.as_system();
  update hr.stat_ledger set taxable = taxable + 1 where employee_id = (ids ->> 'P1')::bigint and month = '2026-01-01';     -- January changed after February was calculated
  perform pg_temp.as_user(uhr1);
  if pg_temp.denied(format('select hr.approve_run(%s)', rf)) is not true then raise exception 'FAIL B2: a stale run was approved'; end if;
  perform pg_temp.as_system();
  update hr.stat_ledger set taxable = taxable - 1 where employee_id = (ids ->> 'P1')::bigint and month = '2026-01-01';
  perform pg_temp.as_user(uhr1);
  perform hr.approve_run(rf);
  perform pg_temp.as_system();

  -- ============================================================ B7: held salary has a payout path
  -- P4 on hold from January, January run approved: the normal bank file leaves P4 out; after release a supplementary file pays P4 once
  perform pg_temp.as_system();
  insert into hr.employee_secret (org_id, employee_id, bank_account_enc, ifsc_enc)
    select o1, id, hr._enc('123456789012', hr._org_key(o1)), hr._enc('HDFC0001234', hr._org_key(o1)) from hr.employee where org_id = o1 on conflict do nothing;
  insert into hr.salary_hold (org_id, employee_id, from_month, reason) values (o1, (ids ->> 'P4')::bigint, '2026-01-01', 'pending clearance') returning id into hold;
  update hr.payroll_run set approved_at = approved_at - interval '3 days' where id = rj;
  perform pg_temp.as_user(uacc);
  j := hr.bank_file(rj, 'generic');
  if (j ->> 'content') like '%,P4,%' or (j ->> 'content') like 'P4,%' or (j ->> 'content') like E'%\nP4,%' then raise exception 'FAIL B7: held salary in the normal bank file'; end if;
  if not (j -> 'skipped') @> '[{"code":"P4","reason":"Salary on hold"}]'::jsonb then raise exception 'FAIL B7: hold not reported %', j -> 'skipped'; end if;
  perform pg_temp.as_system();
  perform pg_temp.as_user(upay);
  perform hr.release_salary(hold);
  j := hr.bank_file(rj, 'generic');
  if (j ->> 'content') like E'%\nP4,%' then raise exception 'FAIL B7: released salary came out in the normal file as well'; end if;
  perform pg_temp.as_system();
  perform pg_temp.as_user(uacc);
  j := hr.held_payout_file(o1);
  perform pg_temp.chk('B7 supplementary rows', (j ->> 'rows')::numeric, 1);
  if (j ->> 'content') not like E'%\nP4,%' then raise exception 'FAIL B7: P4 missing from the supplementary file %', j ->> 'content'; end if;
  j := hr.held_payout_file(o1);
  perform pg_temp.chk('B7 no second payment', (j ->> 'rows')::numeric, 0);
  perform pg_temp.as_system();
  delete from hr.salary_hold where org_id = o1;

  -- ============================================================ D: calculate from the chosen day of the current month
  perform pg_temp.as_user(upay);
  rm := hr.create_run(o1, date_trunc('month', hr.today())::date);
  if pg_temp.denied(format('select hr.calculate_run(%s)', rm)) is not true then raise exception 'FAIL D: current month calculated with no early day'; end if;
  perform pg_temp.as_system();
  if extract(day from hr.today()) >= 15 and (date_trunc('month', hr.today()) + interval '1 month - 1 day')::date >= hr.today() then
    update hr.payroll_setting set early_calc_day = 15 where org_id = o1;
    perform pg_temp.as_user(upay);
    perform hr.calculate_run(rm);
    perform pg_temp.as_system();
    if not (select projected from hr.payroll_run where id = rm) then raise exception 'FAIL D: run not marked projected'; end if;
    if not exists (select 1 from hr._run_checks(rm) where kind = 'projected') then raise exception 'FAIL D: no projected warning'; end if;
  else
    raise notice 'test-0282 D: today is before the 15th, early calculation not exercised';
  end if;
  perform pg_temp.as_user(upay);
  perform hr.delete_run(rm);
  perform pg_temp.as_system();

  -- ============================================================ hiring an internal applicant reuses the employee record
  declare op bigint; ap bigint; app bigint; ofr bigint; v_emp bigint; desg bigint; n_emp int; k text;
  begin
    update hr.employee set email = 'internal.person@example.test' where id = (ids ->> 'P5')::bigint;
    insert into hr.designation (org_id, name) values (o1, 'Senior post') returning id into desg;
    insert into hr.opening (org_id, title, status) values (o1, 'Senior post', 'open') returning id into op;
    insert into hr.applicant (org_id, full_name, email, source, consent_at, consent_text) values (o1, 'P Five', 'internal.person@example.test', 'internal', now(), 'x') returning id into ap;
    insert into hr.application (org_id, opening_id, applicant_id, stage) values (o1, op, ap, 'selected') returning id into app;
    insert into hr.offer (org_id, application_id, number, joining_on, body, issued_on, status, designation_id) values (o1, app, 'OFR/TEST/1', hr.today(), 'x', hr.today(), 'accepted', desg) returning id into ofr;
    select count(*) into n_emp from hr.employee where org_id = o1;
    perform pg_temp.as_user(uhr1);
    v_emp := hr.hire_candidate(ofr, null);
    perform pg_temp.as_system();
    if v_emp is distinct from (ids ->> 'P5')::bigint then raise exception 'FAIL: hiring an internal applicant made a second employee'; end if;
    if (select count(*) from hr.employee where org_id = o1) <> n_emp then raise exception 'FAIL: employee count changed'; end if;
    if (select designation_id from hr.employee where id = v_emp) is distinct from desg then raise exception 'FAIL: designation not updated'; end if;
    if not exists (select 1 from hr.service_event where employee_id = v_emp and kind = 'promoted') then raise exception 'FAIL: no service-book entry'; end if;
  end;

  raise notice 'test-0282 OK';
end $$;

rollback;
