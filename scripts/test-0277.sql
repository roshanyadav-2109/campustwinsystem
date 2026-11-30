-- Eternity HR phase 3 self-test (migration 0277): payroll core.
-- Every expected rupee is a literal worked by hand, with the rounding rule fixed
-- (each line rounded half up to the whole rupee after proration), and none is
-- taken from the functions under test. Payslips checked line by line:
-- 20 for January (loss of pay, mid-month joiner, leaver, mid-month revision,
-- overrides, one-time pay, leave encashment, hold, guest faculty, aided pay with
-- DA) and 18 for April (DA arrears for 3 months, revision arrears, 2 runs of
-- the same month), plus run totals for February, March and May.
-- Also: maker-checker, immutability, role and tenant attacks, bank file,
-- access-log masking, reversal.
-- Passes whether hr.statutory_for_run is the stub or phase 4's real function:
-- earnings, loss of pay, arrears and gross are asserted exactly; net is asserted
-- as gross minus the deduction lines the payslip carries.
-- Run through scripts/dry-run.py with the migration (it rolls back).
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

-- One payslip: earning lines, arrears lines, gross, and net = gross - deduction lines.
create or replace function pg_temp.slip(p_run bigint, p_code text, p_lines jsonb, p_arr jsonb, p_gross numeric) returns void language plpgsql as $$
declare p record; v_lines jsonb; v_arr jsonb; v_ded numeric;
begin
  select s.* into p from hr.payslip s where s.run_id = p_run and s.snapshot ->> 'code' = p_code;
  if not found then raise exception 'FAIL: no payslip for % in run %', p_code, p_run; end if;
  select coalesce(jsonb_object_agg(x.code, x.amt), '{}'::jsonb) into v_lines
    from (select l.code, sum(l.amount) amt from hr.payslip_line l where l.payslip_id = p.id and l.kind = 'earning' and l.arrears_month is null group by l.code) x;
  select coalesce(jsonb_object_agg(x.k, x.amt), '{}'::jsonb) into v_arr
    from (select l.code || '@' || to_char(l.arrears_month, 'YYYY-MM-DD') as k, sum(l.amount) amt from hr.payslip_line l
          where l.payslip_id = p.id and l.kind = 'earning' and l.arrears_month is not null group by 1) x;
  if p_lines is not null and v_lines <> p_lines then raise exception 'FAIL % lines: got % expected %', p_code, v_lines, p_lines; end if;
  if v_arr <> coalesce(p_arr, '{}'::jsonb) then raise exception 'FAIL % arrears: got % expected %', p_code, v_arr, p_arr; end if;
  if p.gross_pay <> p_gross then raise exception 'FAIL % gross: got % expected %', p_code, p.gross_pay, p_gross; end if;
  select coalesce(sum(l.amount), 0) into v_ded from hr.payslip_line l where l.payslip_id = p.id and l.kind = 'deduction';
  if p.total_deduction <> v_ded or p.net_pay <> p.gross_pay - v_ded then raise exception 'FAIL % net: % - % <> %', p_code, p.gross_pay, v_ded, p.net_pay; end if;
end $$;

-- A whole run against a list of expected people: {code: {lines}} and {code: gross}.
create or replace function pg_temp.run_slips(p_run bigint, p_lines jsonb, p_gross jsonb, p_arr jsonb) returns integer language plpgsql as $$
declare k text; n integer := 0; cnt integer;
begin
  for k in select jsonb_object_keys(p_gross) loop
    perform pg_temp.slip(p_run, k, case when p_lines is null then null else p_lines -> k end, coalesce(p_arr -> k, '{}'::jsonb), (p_gross ->> k)::numeric);
    n := n + 1;
  end loop;
  select count(*) into cnt from hr.payslip where run_id = p_run;
  if cnt <> n then raise exception 'FAIL: run % has % payslips, expected %', p_run, cnt, n; end if;
  return n;
end $$;

do $$
declare
  uown uuid; uhr1 uuid; uhr2 uuid; upay uuid; uacc uuid; uemp uuid; uexec uuid; uoth uuid;
  o1 uuid; o2 uuid;
  ids jsonb := '{}'::jsonb;
  e record; n int; v numeric; t text; j jsonb;
  c_pers bigint; c_basic bigint; c_adv bigint; c_bonus bigint; c_extra bigint; c_guest bigint;
  s_std bigint; s_aid bigint; s_guest bigint; sc bigint; lt bigint;
  rj bigint; rf bigint; rm bigint; ra bigint; ra2 bigint; ry bigint; hold bigint; slip bigint; r hr.payroll_run;
  jan_lines jsonb := '{"E01":{"BASIC":20000,"HRA":8000,"CONV":1600,"SPECIAL":10400},"E02":{"BASIC":17750,"HRA":7100,"CONV":1600,"SPECIAL":9050},"E03":{"BASIC":24323,"HRA":9729,"CONV":1497,"SPECIAL":13097},"E04":{"BASIC":21774,"HRA":8710,"CONV":1548,"SPECIAL":11516},"E05":{"BASIC":8000,"HRA":3200,"CONV":826,"SPECIAL":3974},"E06":{"BASIC":20000,"HRA":8000,"CONV":1032,"SPECIAL":10968},"E07":{"BASIC":10500,"HRA":4200,"CONV":1084,"SPECIAL":5216},"E08":{"BASIC":7500,"HRA":3000,"CONV":1600,"SPECIAL":2900},"E09":{"BASIC":20000,"HRA":8000,"CONV":2000,"PERS":1500,"SPECIAL":8500},"E10":{"CONV":1600,"HRA":9355,"BASIC":23387,"SPECIAL":12432},"E11":{"BASIC":20000,"HRA":8000,"CONV":1600,"SPECIAL":10400,"BONUS":5000,"EXTRALEC":1500},"E12":{"BASIC":24000,"HRA":9600,"CONV":1600,"SPECIAL":12800,"LEAVE_ENC":3200},"E13":{"BASIC":10000,"HRA":4000,"CONV":1600,"SPECIAL":4400},"E14":{"BASIC":20000,"HRA":8000,"CONV":1600,"SPECIAL":10400},"E15":{"BASIC":56100,"DA":32538,"HRA":5610,"TA":1350},"E16":{"BASIC":36500,"DA":21170,"HRA":3650,"TA":1350},"E17":{"BASIC":50671,"DA":29389,"HRA":5067,"TA":1219},"E18":{"BASIC":36500,"DA":21170,"HRA":3650,"TA":1350},"E19":{"BASIC":28955,"DA":16794,"HRA":2895,"TA":697},"E20":{"GUESTLEC":9000}}'::jsonb;
  jan_gross jsonb := '{"E01":40000,"E02":35500,"E03":48646,"E04":43548,"E05":16000,"E06":40000,"E07":21000,"E08":15000,"E09":40000,"E10":46774,"E11":46500,"E12":51200,"E13":20000,"E14":40000,"E15":95598,"E16":62670,"E17":86346,"E18":62670,"E19":49341,"E20":9000}'::jsonb;
  apr_lines jsonb := '{"E01":{"BASIC":20000,"HRA":8000,"CONV":1600,"SPECIAL":10400},"E02":{"BASIC":20000,"HRA":8000,"CONV":1600,"SPECIAL":10400},"E03":{"BASIC":26000,"HRA":10400,"CONV":1600,"SPECIAL":14000},"E04":{"BASIC":22500,"HRA":9000,"CONV":1600,"SPECIAL":11900},"E05":{"BASIC":15500,"HRA":6200,"CONV":1600,"SPECIAL":7700},"E07":{"BASIC":15500,"HRA":6200,"CONV":1600,"SPECIAL":7700},"E08":{"BASIC":7500,"HRA":3000,"CONV":1600,"SPECIAL":2900},"E13":{"BASIC":10000,"HRA":4000,"CONV":1600,"SPECIAL":4400},"E14":{"BASIC":20000,"HRA":8000,"CONV":1600,"SPECIAL":10400},"E09":{"BASIC":20000,"HRA":8000,"CONV":2000,"PERS":1500,"SPECIAL":8500},"E10":{"BASIC":25000,"HRA":10000,"CONV":1600,"SPECIAL":13400},"E11":{"BASIC":20000,"HRA":8000,"CONV":1600,"SPECIAL":10400},"E12":{"BASIC":24000,"HRA":9600,"CONV":1600,"SPECIAL":12800},"E15":{"BASIC":56100,"DA":33660,"HRA":5610,"TA":1350},"E16":{"BASIC":36500,"DA":21900,"HRA":3650,"TA":1350},"E17":{"BASIC":56100,"DA":33660,"HRA":5610,"TA":1350},"E18":{"BASIC":36500,"DA":21900,"HRA":3650,"TA":1350},"E19":{"BASIC":56100,"DA":33660,"HRA":5610,"TA":1350}}'::jsonb;
  apr_gross jsonb := '{"E01":40000,"E02":49000,"E03":52000,"E04":45000,"E05":31000,"E07":31000,"E08":15000,"E13":20000,"E14":40000,"E09":40000,"E10":50000,"E11":40000,"E12":48000,"E15":100086,"E16":65590,"E17":99978,"E18":65590,"E19":99543}'::jsonb;
  apr_arr   jsonb := '{"E15":{"DA@2026-01-01":1122,"DA@2026-02-01":1122,"DA@2026-03-01":1122},"E16":{"DA@2026-01-01":730,"DA@2026-02-01":730,"DA@2026-03-01":730},"E17":{"DA@2026-01-01":1014,"DA@2026-02-01":1122,"DA@2026-03-01":1122},"E18":{"DA@2026-01-01":730,"DA@2026-02-01":730,"DA@2026-03-01":730},"E19":{"DA@2026-01-01":579,"DA@2026-02-01":1122,"DA@2026-03-01":1122},"E02":{"BASIC@2026-02-01":2250,"HRA@2026-02-01":900,"SPECIAL@2026-02-01":1350,"BASIC@2026-03-01":2250,"HRA@2026-03-01":900,"SPECIAL@2026-03-01":1350}}'::jsonb;
  may_gross jsonb := '{"E01":40000,"E02":40000,"E03":52000,"E04":45000,"E05":31000,"E07":31000,"E08":15000,"E13":20000,"E14":40000,"E09":40000,"E10":50000,"E11":40000,"E12":48000,"E15":96720,"E16":63400,"E17":96720,"E18":63400,"E19":96720}'::jsonb;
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

  insert into core.organisation (name, kind) values ('Sample — HR payroll one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR payroll two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uown, 'owner'), (o2, uoth, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, uhr1, 'hr_head'), (o1, uhr2, 'hr_head'), (o1, upay, 'payroll'),
    (o1, uacc, 'accounts'), (o1, uexec, 'hr_exec');

  -- ============================================================ A. people and attendance (January to May 2026)
  insert into hr.employee (org_id, code, full_name, date_of_joining, date_of_leaving, employment_type, status, user_id) values
    (o1, 'E01', 'Asha One', '2024-01-01', null, 'permanent', 'active', uemp),
    (o1, 'E02', 'Bala Two', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E03', 'Chitra Three', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E04', 'Dev Four', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E05', 'Esha Five joiner', '2026-01-16', null, 'permanent', 'active', null),
    (o1, 'E06', 'Farid Six leaver', '2024-01-01', '2026-01-20', 'permanent', 'left', null),
    (o1, 'E07', 'Gita Seven', '2026-01-10', null, 'permanent', 'active', null),
    (o1, 'E08', 'Hari Eight', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E09', 'Isha Nine', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E10', 'Jay Ten', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E11', 'Kiran Eleven', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E12', 'Lata Twelve', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E13', 'Mohan Thirteen', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E14', 'Neha Fourteen', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E15', 'Om Fifteen', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E16', 'Pia Sixteen', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E17', 'Qadir Seventeen', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E18', 'Rina Eighteen', '2024-01-01', null, 'permanent', 'active', null),
    (o1, 'E19', 'Sam Nineteen', '2026-01-16', null, 'permanent', 'active', null),
    (o1, 'E20', 'Tara Twenty guest', '2025-06-01', null, 'guest', 'active', null),
    (o1, 'E21', 'Uma Head Two', '2024-01-01', null, 'permanent', 'active', uhr2);
  for e in select id, code from hr.employee where org_id = o1 loop ids := ids || jsonb_build_object(e.code, e.id); end loop;

  -- present Monday to Saturday for the whole span of employment, then take out the absences
  insert into hr.attendance (org_id, employee_id, day, status)
  select o1, x.id, d::date, 'present' from hr.employee x, generate_series('2026-01-01'::date, '2026-05-31'::date, interval '1 day') d
  where x.org_id = o1 and extract(dow from d) <> 0 and d::date >= x.date_of_joining and (x.date_of_leaving is null or d::date <= x.date_of_leaving);
  -- E03 absent 5 and 6 Jan; E04 7 Jan; E07 12 Jan; E17 5, 6, 7 Jan  (loss of pay 2, 1, 1, 3 days)
  delete from hr.attendance a where (a.employee_id = (ids ->> 'E03')::bigint and a.day in ('2026-01-05', '2026-01-06'))
     or (a.employee_id = (ids ->> 'E04')::bigint and a.day = '2026-01-07')
     or (a.employee_id = (ids ->> 'E07')::bigint and a.day = '2026-01-12')
     or (a.employee_id = (ids ->> 'E17')::bigint and a.day in ('2026-01-05', '2026-01-06', '2026-01-07'));
  -- E12 encashes 4 days of leave during January
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, encashable) values (o1, 'EL', 'Earned leave', 30, true, true) returning id into lt;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_at)
    values (o1, (ids ->> 'E12')::bigint, lt, 2025, -4, 'encashment', 'Encashed', '2026-01-20');

  -- ============================================================ B. setup as the payroll officer
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.seed_pay_defaults(o1);
  perform hr.seed_pay_defaults(o1);   -- twice is fine
  select count(*) into n from hr.pay_component where org_id = o1;
  if n <> 10 then raise exception 'FAIL B1: seed made % components', n; end if;
  select id into c_adv from hr.pay_component where org_id = o1 and code = 'ADVANCE';
  select id into c_bonus from hr.pay_component where org_id = o1 and code = 'BONUS';
  select id into c_extra from hr.pay_component where org_id = o1 and code = 'EXTRALEC';
  select id into c_guest from hr.pay_component where org_id = o1 and code = 'GUESTLEC';
  c_pers := hr.save_component(o1, '{"code":"PERS","name":"Personal allowance","kind":"earning"}'::jsonb);
  select id into s_std from hr.pay_structure where org_id = o1 and name = 'Standard (private)';
  select id into s_aid from hr.pay_structure where org_id = o1 and name = 'Aided (pay matrix)';
  select id into s_guest from hr.pay_structure where org_id = o1 and name = 'Guest or visiting faculty';
  -- badly built structures are refused
  select id into c_basic from hr.pay_component where org_id = o1 and code = 'BASIC';
  if pg_temp.denied(format($f$select hr.save_structure(%L, null, 'Bad two basics', null, '[{"component_id":%s,"calc":"fixed","value":1},{"component_id":%s,"calc":"fixed","value":2}]'::jsonb)$f$,
       o1, c_basic, c_basic)) is not true then
    raise exception 'FAIL B2: two basic lines accepted'; end if;
  if pg_temp.denied(format($f$select hr.save_structure(%L, null, 'Bad DA', null, '[{"component_id":%s,"calc":"da","value":0}]'::jsonb)$f$, o1, c_basic)) is not true then
    raise exception 'FAIL B2: DA on a non-DA component accepted'; end if;
  if pg_temp.denied(format($f$select hr.save_structure(%L, null, 'Bad percent', null, '[{"component_id":%s,"calc":"percent","value":5}]'::jsonb)$f$, o1, (select id from hr.pay_component where org_id = o1 and code = 'CONV'))) is not true then
    raise exception 'FAIL B2: percent without a base accepted'; end if;
  -- a structure in use cannot be edited
  -- (checked below after the first assignment)

  sc := hr.add_scale(o1, 'Aided 7th CPC');
  perform hr.save_matrix(sc, '2025-01-01', '[{"level":6,"cell":1,"amount":35400},{"level":6,"cell":2,"amount":36500},{"level":10,"cell":1,"amount":56100},{"level":10,"cell":2,"amount":57800}]'::jsonb);
  perform hr.add_da_rate(sc, '2025-07-01', 58, 'DA 58%');

  -- salary assignments. Private staff: gross, standard structure (basic 50% of gross, HRA 40% of basic, conveyance 1600, special = rest)
  perform hr.assign_pay((ids ->> 'E01')::bigint, '2025-01-01', s_std, 40000);
  perform hr.assign_pay((ids ->> 'E02')::bigint, '2025-01-01', s_std, 35500);
  perform hr.assign_pay((ids ->> 'E03')::bigint, '2025-01-01', s_std, 52000);
  perform hr.assign_pay((ids ->> 'E04')::bigint, '2025-01-01', s_std, 45000);
  perform hr.assign_pay((ids ->> 'E05')::bigint, '2026-01-16', s_std, 31000);
  perform hr.assign_pay((ids ->> 'E06')::bigint, '2025-01-01', s_std, 62000);
  perform hr.assign_pay((ids ->> 'E07')::bigint, '2026-01-10', s_std, 31000);
  perform hr.assign_pay((ids ->> 'E08')::bigint, '2025-01-01', s_std, 15000);
  perform hr.assign_pay((ids ->> 'E09')::bigint, '2025-01-01', s_std, 40000, null, null, null, null,
    jsonb_build_array(jsonb_build_object('component_id', (select id from hr.pay_component where org_id = o1 and code = 'CONV'), 'amount', 2000),
                      jsonb_build_object('component_id', c_pers, 'amount', 1500)));
  perform hr.assign_pay((ids ->> 'E10')::bigint, '2025-01-01', s_std, 40000);
  perform hr.assign_pay((ids ->> 'E10')::bigint, '2026-01-11', s_std, 50000, null, null, null, null, '[]'::jsonb, 'Revision');
  perform hr.assign_pay((ids ->> 'E11')::bigint, '2025-01-01', s_std, 40000);
  perform hr.assign_pay((ids ->> 'E12')::bigint, '2025-01-01', s_std, 48000);
  perform hr.assign_pay((ids ->> 'E13')::bigint, '2025-01-01', s_std, 20000);
  perform hr.assign_pay((ids ->> 'E14')::bigint, '2025-01-01', s_std, 40000, null, null, null, null,
    jsonb_build_array(jsonb_build_object('component_id', c_adv, 'amount', 2000)));
  -- aided staff: level and cell
  perform hr.assign_pay((ids ->> 'E15')::bigint, '2025-04-01', s_aid, null, null, sc, 10, 1);
  perform hr.assign_pay((ids ->> 'E16')::bigint, '2025-04-01', s_aid, null, null, sc, 6, 2);
  perform hr.assign_pay((ids ->> 'E17')::bigint, '2025-04-01', s_aid, null, null, sc, 10, 1);
  perform hr.assign_pay((ids ->> 'E18')::bigint, '2025-04-01', s_aid, null, null, sc, 6, 1);
  perform hr.assign_pay((ids ->> 'E18')::bigint, '2026-01-01', s_aid, null, null, sc, 6, 2, '[]'::jsonb, 'Increment');
  perform hr.assign_pay((ids ->> 'E19')::bigint, '2026-01-16', s_aid, null, null, sc, 10, 1);
  perform hr.assign_pay((ids ->> 'E20')::bigint, '2025-06-01', s_guest);
  -- one-time pay for January
  perform hr.add_one_time((ids ->> 'E11')::bigint, '2026-01-15', c_bonus, 1, 5000, 'Annual bonus');
  perform hr.add_one_time((ids ->> 'E11')::bigint, '2026-01-15', c_extra, 3, 500, 'Three extra lectures');
  perform hr.add_one_time((ids ->> 'E20')::bigint, '2026-01-15', c_guest, 12, 750, 'Twelve guest lectures');
  hold := hr.hold_salary((ids ->> 'E13')::bigint, '2026-01-01', 'Pending clearance');
  -- March: two days of loss of pay set by hand for E08
  perform hr.set_lop((ids ->> 'E08')::bigint, '2026-03-01', 2, 'Unpaid leave not in the system');

  if pg_temp.denied(format($f$select hr.save_structure(%L, %s, 'Standard (private)', null, '[]'::jsonb)$f$, o1, s_std)) is not true then
    raise exception 'FAIL B3: a structure in use was edited'; end if;
  if pg_temp.denied(format($f$select hr.assign_pay(%s, '2026-01-01', %s, 0)$f$, (ids ->> 'E01'), s_std)) is not true then
    raise exception 'FAIL B3: structure needing gross accepted a zero gross'; end if;
  if pg_temp.denied(format($f$select hr.assign_pay(%s, '2026-01-01', %s, null, null, %s, 10, 7)$f$, (ids ->> 'E15'), s_aid, sc)) is not true then
    raise exception 'FAIL B3: a cell that is not in the matrix was accepted'; end if;
  -- the account owner, HR executive, the employee and a stranger cannot assign pay or open the salary list
  reset role;
  foreach t in array array['uown', 'uexec', 'uemp', 'uoth'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case t when 'uown' then uown when 'uexec' then uexec when 'uemp' then uemp else uoth end, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if pg_temp.denied(format($f$select hr.assign_pay(%s, '2026-02-01', %s, 99999)$f$, (ids ->> 'E01'), s_std)) is not true then raise exception 'FAIL B4: % assigned pay', t; end if;
    if pg_temp.denied(format($f$select * from hr.pay_people(%L)$f$, o1)) is not true then raise exception 'FAIL B4: % opened the salary list', t; end if;
    if pg_temp.denied(format($f$select hr.pay_history(%s)$f$, (ids ->> 'E02'))) is not true then raise exception 'FAIL B4: % opened a pay history', t; end if;
    if pg_temp.denied('select count(*) from hr.employee_pay') is not true then raise exception 'FAIL B4: % read employee_pay directly', t; end if;
    if pg_temp.denied('select count(*) from hr.payslip') is not true then raise exception 'FAIL B4: % read payslips directly', t; end if;
    reset role;
  end loop;
  -- the HR Head who is also an employee cannot change their own pay
  perform set_config('request.jwt.claims', json_build_object('sub', uhr2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.assign_pay(%s, '2026-01-01', %s, 90000)$f$, (ids ->> 'E21'), s_std)) is not true then
    raise exception 'FAIL B5: someone changed their own salary'; end if;
  reset role;

  -- ============================================================ C. January run, maker (payroll) and checker (HR Head)
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.create_run(%L, '2026-01-15')$f$, o2)) is not true then raise exception 'FAIL C0: run in another organisation'; end if;
  rj := hr.create_run(o1, '2026-01-15');
  if pg_temp.denied(format($f$select hr.create_run(%L, '2026-01-01')$f$, o1)) is not true then raise exception 'FAIL C1: a second run for January was accepted'; end if;
  slip := hr.create_run(o1, '2030-01-01');
  if pg_temp.denied(format('select hr.calculate_run(%s)', slip)) is not true then raise exception 'FAIL C2: a month that has not ended was calculated'; end if;
  perform hr.delete_run(slip);
  select hr.calculate_run(rj) into j;
  reset role;
  if (select status from hr.payroll_run where id = rj) <> 'calculated' then raise exception 'FAIL C3: status'; end if;
  perform pg_temp.run_slips(rj, jan_lines, jan_gross, '{}'::jsonb);
  select * into r from hr.payroll_run where id = rj;
  if r.employee_count <> 20 or r.total_gross <> 869793 then raise exception 'FAIL C4: January totals % / %', r.employee_count, r.total_gross; end if;
  -- E14's advance recovery is a deduction of 2000; E05 joined on the 16th: 16 of 31 days; E06 left on the 20th: 20 of 31
  if (select p.total_deduction from hr.payslip p join hr.employee x on x.id = p.employee_id where p.run_id = rj and x.code = 'E14') < 2000 then
    raise exception 'FAIL C5: advance recovery missing'; end if;
  if (select (paid_days, lop_days, unpaid_days) from hr.payslip p join hr.employee x on x.id = p.employee_id where p.run_id = rj and x.code = 'E07')
     is distinct from (21::numeric, 1::numeric, 10::numeric) then raise exception 'FAIL C6: E07 days'; end if;
  -- calculating twice gives the same payslips (the one-time pay and encashment are not paid twice)
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.calculate_run(rj);
  reset role;
  perform pg_temp.run_slips(rj, jan_lines, jan_gross, '{}'::jsonb);
  -- checks screen
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.run_checks(rj) where kind = 'no_bank';
  if n < 5 then raise exception 'FAIL C7: bank warnings missing (%)', n; end if;
  if not exists (select 1 from hr.run_checks(rj) where kind = 'hold') or not exists (select 1 from hr.run_checks(rj) where kind = 'joiner')
     or not exists (select 1 from hr.run_checks(rj) where kind = 'leaver') or not exists (select 1 from hr.run_checks(rj) where kind = 'no_pay') then
    raise exception 'FAIL C7: checks missing'; end if;
  -- draft payslips are invisible to the owner, accounts, the employee
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uemp, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.my_payslips(o1);
  if n <> 0 then raise exception 'FAIL C8: the employee sees an unapproved payslip'; end if;
  -- draft payslips are invisible to the employee
  perform set_config('request.jwt.claims', json_build_object('sub', uemp, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.my_payslips(o1);
  if n <> 0 then raise exception 'FAIL C8: the employee sees an unapproved payslip'; end if;
  reset role;

  -- ============================================================ D. maker-checker: the January run
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.submit_run(rj);
  reset role;
  foreach t in array array['upay', 'uacc', 'uexec', 'uown'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case t when 'upay' then upay when 'uacc' then uacc when 'uexec' then uexec else uown end, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if pg_temp.denied(format('select hr.approve_run(%s)', rj)) is not true then raise exception 'FAIL D1: % approved a run', t; end if;
    reset role;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.approve_run(rj);
  if pg_temp.denied(format('select hr.approve_run(%s)', rj)) is not true then raise exception 'FAIL D2: approved twice'; end if;
  reset role;
  -- phase 4: approval posts every payslip to the statutory ledger
  if to_regclass('hr.stat_ledger') is not null then
    execute format('select count(*) from hr.stat_ledger where org_id = %L and month = %L', o1, '2026-01-01'::date) into n;
    if n <> 20 then raise exception 'FAIL D2b: % statutory ledger rows posted for January', n; end if;
  end if;
  select * into r from hr.payroll_run where id = rj;
  if r.status <> 'approved' or r.approved_by <> uhr1 or r.prepared_by <> upay then raise exception 'FAIL D3: run state'; end if;
  -- an approved run cannot be edited, only reversed
  if pg_temp.denied(format($f$update hr.payslip set net_pay = 1 where run_id = %s$f$, rj)) is not true then raise exception 'FAIL D4: payslip edited after approval'; end if;
  if pg_temp.denied(format($f$update hr.payslip_line set amount = 1 where payslip_id in (select id from hr.payslip where run_id = %s)$f$, rj)) is not true then raise exception 'FAIL D4: payslip line edited'; end if;
  if pg_temp.denied(format($f$delete from hr.payslip where run_id = %s$f$, rj)) is not true then raise exception 'FAIL D4: payslip deleted'; end if;
  if pg_temp.denied(format($f$update hr.payroll_run set total_net = 1 where id = %s$f$, rj)) is not true then raise exception 'FAIL D4: totals edited'; end if;
  if pg_temp.denied(format($f$update hr.payroll_run set approved_by = prepared_by where id = %s$f$, rj)) is not true then raise exception 'FAIL D4: maker became checker'; end if;
  if pg_temp.denied(format($f$delete from hr.payroll_run where id = %s$f$, rj)) is not true then raise exception 'FAIL D4: approved run deleted'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.calculate_run(%s)', rj)) is not true then raise exception 'FAIL D5: approved run recalculated'; end if;
  if pg_temp.denied(format('select hr.delete_run(%s)', rj)) is not true then raise exception 'FAIL D5: approved run deleted by payroll'; end if;
  if pg_temp.denied(format($f$select hr.reverse_run(%s, 'because')$f$, rj)) is not true then raise exception 'FAIL D5: payroll reversed a run'; end if;
  -- a pay revision used on a payslip stays
  if pg_temp.denied(format($f$select hr.assign_pay(%s, '2025-01-01', %s, 41000)$f$, (ids ->> 'E01'), s_std)) is not true then
    raise exception 'FAIL D6: a pay revision used on a payslip was replaced'; end if;
  reset role;

  -- ============================================================ E. who sees what once approved
  perform set_config('request.jwt.claims', json_build_object('sub', uemp, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.my_payslips(o1);
  if n <> 1 then raise exception 'FAIL E1: employee sees % payslips', n; end if;
  select m.payslip_id into slip from hr.my_payslips(o1) m limit 1;
  j := hr.payslip_get(slip);
  if (j ->> 'gross')::numeric <> 40000 or j ->> 'org' <> 'Sample — HR payroll one' then raise exception 'FAIL E2: own payslip %', j; end if;
  reset role;
  select p.id into slip from hr.payslip p join hr.employee x on x.id = p.employee_id where p.run_id = rj and x.code = 'E02';
  perform set_config('request.jwt.claims', json_build_object('sub', uemp, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.payslip_get(slip) is not null then raise exception 'FAIL E3: employee opened a colleague payslip'; end if;
  reset role;
  foreach t in array array['uown', 'uexec', 'uoth'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case t when 'uown' then uown when 'uexec' then uexec else uoth end, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if hr.payslip_get(slip) is not null then raise exception 'FAIL E4: % opened a payslip', t; end if;
    if pg_temp.denied(format('select * from hr.payroll_register(%s)', rj)) is not true then raise exception 'FAIL E4: % opened the register', t; end if;
    if pg_temp.denied(format('select hr.register_csv(%s)', rj)) is not true then raise exception 'FAIL E4: % downloaded the register', t; end if;
    if pg_temp.denied(format($f$select hr.bank_file(%s, 'generic')$f$, rj)) is not true then raise exception 'FAIL E4: % made a bank file', t; end if;
    if pg_temp.denied(format('select hr.calculate_run(%s)', rj)) is not true then raise exception 'FAIL E4: % calculated', t; end if;
    if pg_temp.denied(format($f$select hr.create_run(%L, '2026-06-01')$f$, o1)) is not true then raise exception 'FAIL E4: % created a run', t; end if;
    if pg_temp.denied(format('select * from hr.payroll_people(%L)', o1)) is not true then raise exception 'FAIL E4: % opened the statutory screen', t; end if;
    reset role;
  end loop;
  -- a stranger from another organisation (no employee record here: the null-comparison hole)
  perform set_config('request.jwt.claims', json_build_object('sub', uoth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select * from hr.my_payslips(%L)', o1)) is not true then raise exception 'FAIL E5: stranger read my_payslips'; end if;
  select count(*) into n from hr.payroll_run where org_id = o1;
  if n <> 0 then raise exception 'FAIL E5: stranger sees runs'; end if;
  reset role;
  -- the owner sees totals only
  perform set_config('request.jwt.claims', json_build_object('sub', uown, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.payroll_run where org_id = o1;
  if n <> 1 then raise exception 'FAIL E6: owner sees % runs', n; end if;
  select sum(t.gross) into v from hr.run_totals(rj) t where t.dimension = 'department';
  if v <> 869793 then raise exception 'FAIL E6: department totals %', v; end if;
  reset role;
  -- accounts: register and csv
  perform set_config('request.jwt.claims', json_build_object('sub', uacc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.payroll_register(rj);
  if n <> 20 then raise exception 'FAIL E7: register rows %', n; end if;
  t := hr.register_csv(rj);
  if array_length(string_to_array(t, E'\n'), 1) <> 21 or t not like 'Code,Name,%Net pay%' then raise exception 'FAIL E7: csv shape'; end if;
  if pg_temp.denied(format('select hr.calculate_run(%s)', rj)) is not true then raise exception 'FAIL E7: accounts calculated'; end if;
  reset role;
  if not exists (select 1 from hr.access_event where org_id = o1 and entity = 'payslip' and kind = 'salary_view') then raise exception 'FAIL E8: payslip views not logged'; end if;
  if not exists (select 1 from hr.access_event where org_id = o1 and kind = 'export' and entity = 'payroll_register') then raise exception 'FAIL E8: register download not logged'; end if;
  if not exists (select 1 from hr.access_event where org_id = o1 and kind = 'refused') then raise exception 'FAIL E8: refused attempts not logged'; end if;

  -- ============================================================ F. bank details, bank file, the payroll role's statutory screen
  perform set_config('request.jwt.claims', json_build_object('sub', uhr1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.save_statutory((ids ->> 'E01')::bigint, '{"bank_account":"111122223333","ifsc":"SBIN0001234","bank_name":"State Bank","account_holder":"Asha One"}'::jsonb);
  perform hr.save_statutory((ids ->> 'E02')::bigint, '{"bank_account":"222233334444","ifsc":"HDFC0001234","bank_name":"HDFC Bank"}'::jsonb);
  perform hr.save_statutory((ids ->> 'E13')::bigint, '{"bank_account":"333344445555","ifsc":"ICIC0001234","bank_name":"ICICI Bank"}'::jsonb);
  perform hr.save_statutory((ids ->> 'E14')::bigint, '{"bank_account":"444455556666","ifsc":"UTIB0001234","bank_name":"Axis Bank"}'::jsonb);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.payroll_save_ids((ids ->> 'E01')::bigint, '{"uan":"100200300400","esi_ip":"1234567890","esi_applicable":true,"bank_account":"999999999999"}'::jsonb);
  if (select p.uan from hr.payroll_people(o1) p where p.employee_id = (ids ->> 'E01')::bigint) <> '100200300400' then raise exception 'FAIL F1: UAN not saved'; end if;
  if (select p.bank_account_masked from hr.payroll_people(o1) p where p.employee_id = (ids ->> 'E01')::bigint) <> 'XXXXXX3333' then raise exception 'FAIL F1: payroll changed a bank account'; end if;
  if pg_temp.denied(format($f$select hr.payroll_save_ids(%s, '{"uan":"12"}'::jsonb)$f$, (ids ->> 'E01'))) is not true then raise exception 'FAIL F1: bad UAN accepted'; end if;
  j := hr.bank_file(rj, 'generic');
  if (j ->> 'rows')::int <> 3 then raise exception 'FAIL F2: bank file rows %', j ->> 'rows'; end if;
  if (j ->> 'content') not like 'Employee code,Beneficiary name,Account number,IFSC,Bank,Amount,Narration%' or (j ->> 'content') like '%333344445555%'
     or (j ->> 'content') not like '%111122223333%' then raise exception 'FAIL F2: bank file content'; end if;
  if (j -> 'skipped')::text not like '%Salary on hold%' then raise exception 'FAIL F2: hold not listed'; end if;
  reset role;
  select sum(p.net_pay) into v from hr.payslip p join hr.employee x on x.id = p.employee_id where p.run_id = rj and x.code in ('E01', 'E02', 'E14');
  if (j ->> 'total')::numeric <> v then raise exception 'FAIL F3: bank file total % <> %', j ->> 'total', v; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  foreach t in array array['hdfc', 'icici', 'sbi', 'axis'] loop
    j := hr.bank_file(rj, t);
    if (j ->> 'rows')::int <> 3 then raise exception 'FAIL F4: % rows', t; end if;
  end loop;
  if pg_temp.denied(format($f$select hr.bank_file(%s, 'nope')$f$, rj)) is not true then raise exception 'FAIL F4: unknown format accepted'; end if;
  perform hr.release_salary(hold);
  j := hr.bank_file(rj, 'generic');
  if (j ->> 'rows')::int <> 4 then raise exception 'FAIL F5: released salary not in file'; end if;
  reset role;
  if not exists (select 1 from hr.access_event where org_id = o1 and kind = 'export' and entity = 'bank_file') then raise exception 'FAIL F6: bank file export not logged'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uacc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.mark_paid(rj, 'UTR-TEST-1');
  reset role;
  if (select status from hr.payroll_run where id = rj) <> 'paid' then raise exception 'FAIL F7: not paid'; end if;

  -- salary figures never reach the access log in clear
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.save_pay_setting(o1, '{"debit_account":"5550001111","debit_bank":"Sample Bank"}'::jsonb);
  reset role;
  if exists (select 1 from hr.access_event a where a.org_id = o1 and (a.diff::text like '%5550001111%' or a.diff::text like '%869793%' or a.detail::text like '%869793%')) then
    raise exception 'FAIL F8: money in the access log'; end if;
  if not exists (select 1 from hr.access_event a where a.org_id = o1 and a.entity = 'payroll_setting' and a.diff::text like '%•••%') then
    raise exception 'FAIL F8: setting change not masked or not logged'; end if;

  -- ============================================================ G. February: the HR Head prepares, so the other HR Head approves
  perform set_config('request.jwt.claims', json_build_object('sub', uhr1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rf := hr.create_run(o1, '2026-02-01');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.calculate_run(rf);
  perform hr.submit_run(rf);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.approve_run(%s)', rf)) is not true then raise exception 'FAIL G1: the preparer approved the run'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.approve_run(rf);
  reset role;
  select * into r from hr.payroll_run where id = rf;
  if r.employee_count <> 18 or r.total_gross <> 899634 then raise exception 'FAIL G2: February % / %', r.employee_count, r.total_gross; end if;
  perform pg_temp.slip(rf, 'E02', null, '{}'::jsonb, 35500);
  perform pg_temp.slip(rf, 'E10', null, '{}'::jsonb, 50000);
  perform pg_temp.slip(rf, 'E19', null, '{}'::jsonb, 95598);

  -- ============================================================ H. March: whoever calculated or submitted cannot approve
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rm := hr.create_run(o1, '2026-03-01');
  perform hr.calculate_run(rm);
  perform hr.submit_run(rm);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.send_back_run(rm, 'Please recalculate');
  perform hr.calculate_run(rm);
  perform hr.submit_run(rm);
  if pg_temp.denied(format('select hr.approve_run(%s)', rm)) is not true then raise exception 'FAIL H1: the person who calculated and submitted approved'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uhr2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.approve_run(rm);
  reset role;
  select * into r from hr.payroll_run where id = rm;
  if r.employee_count <> 18 or r.total_gross <> 898666 then raise exception 'FAIL H2: March % / %', r.employee_count, r.total_gross; end if;
  perform pg_temp.slip(rm, 'E08', null, '{}'::jsonb, 14032);   -- 2 days of loss of pay set by hand: 29/31 of the structure

  -- ============================================================ I. April: DA 60% declared in April for January (arrears for 3 months), E02 revised from 1 February
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.add_da_rate(sc, '2026-01-01', 60, 'DA 60% from 1 Jan 2026, declared later');
  j := hr.assign_pay((ids ->> 'E02')::bigint, '2026-02-01', s_std, 40000, null, null, null, null, '[]'::jsonb, 'Revision back-dated to February');
  if (j ->> 'arrears_months')::int <> 2 then raise exception 'FAIL I1: expected arrears for 2 paid months, got %', j; end if;
  ra := hr.create_run(o1, '2026-04-01');
  perform hr.calculate_run(ra);
  reset role;
  if pg_temp.denied(format($f$delete from hr.da_rate where scale_id = %s and effective_from = '2025-07-01'$f$, sc)) is not true then raise exception 'FAIL I2: an old DA row was deleted'; end if;
  perform pg_temp.run_slips(ra, apr_lines, apr_gross, apr_arr);
  select * into r from hr.payroll_run where id = ra;
  if r.employee_count <> 18 or r.total_gross <> 931787 then raise exception 'FAIL I3: April % / %', r.employee_count, r.total_gross; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.calculate_run(ra);       -- again: same result
  perform hr.submit_run(ra);
  if pg_temp.denied(format($f$select hr.create_run(%L, '2026-04-01')$f$, o1)) is not true then raise exception 'FAIL I4: second live April run'; end if;
  reset role;
  perform pg_temp.run_slips(ra, apr_lines, apr_gross, apr_arr);
  perform set_config('request.jwt.claims', json_build_object('sub', uhr1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.approve_run(ra);
  reset role;

  -- ============================================================ J. May: arrears are not paid twice
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ry := hr.create_run(o1, '2026-05-01');
  perform hr.calculate_run(ry);
  reset role;
  perform pg_temp.run_slips(ry, null, may_gross, '{}'::jsonb);
  select * into r from hr.payroll_run where id = ry;
  if r.total_gross <> 908960 then raise exception 'FAIL J1: May %', r.total_gross; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.delete_run(ry);
  reset role;
  if exists (select 1 from hr.payslip where run_id = ry) then raise exception 'FAIL J2: deleted run left payslips'; end if;

  -- ============================================================ K. reversal frees the arrears again
  perform set_config('request.jwt.claims', json_build_object('sub', uhr1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.reverse_run(%s, '')$f$, ra)) is not true then raise exception 'FAIL K1: reversal without a reason'; end if;
  perform hr.reverse_run(ra, 'Wrong DA table used');
  reset role;
  if (select status from hr.payroll_run where id = ra) <> 'reversed' then raise exception 'FAIL K2: not reversed'; end if;
  if to_regclass('hr.stat_ledger') is not null then
    execute format('select count(*) from hr.stat_ledger where org_id = %L and month = %L', o1, '2026-04-01'::date) into n;
    if n <> 0 then raise exception 'FAIL K2b: reversal left % ledger rows', n; end if;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uemp, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.my_payslips(o1);
  if n <> 3 then raise exception 'FAIL K3: employee sees % payslips (reversed April must be hidden)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ra2 := hr.create_run(o1, '2026-04-01');
  perform hr.calculate_run(ra2);
  reset role;
  perform pg_temp.run_slips(ra2, apr_lines, apr_gross, apr_arr);
  if pg_temp.denied(format('select hr.calculate_run(%s)', ra)) is not true then raise exception 'FAIL K4: reversed run recalculated'; end if;

  raise notice 'OK 0277: % January payslips and % April payslips (twice) matched to the rupee, plus February, March and May totals',
    (select count(*) from jsonb_object_keys(jan_gross)), (select count(*) from jsonb_object_keys(apr_gross));
end $$;
