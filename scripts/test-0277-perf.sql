-- Eternity HR phase 3: timing of a large run (migration 0277). 600 employees in one
-- statement, and 2000 employees in four id-range batches. Fails with the measured
-- milliseconds when a single calculation takes more than the limit, and ends with
-- a failure that prints the timings (a dry run rolls back either way).
-- Run: python scripts/dry-run.py supabase/migrations/0277_hr_payroll.sql scripts/test-0277-perf.sql
begin;
do $$
declare
  upay uuid; o uuid; s_std bigint; rid bigint; t0 timestamptz; ms1 numeric; ms2 numeric := 0; ms numeric; n int; lo bigint; hi bigint; step bigint; k int;
  cuts bigint[]; j jsonb;
begin
  select id into upay from auth.users order by created_at limit 1 offset 3;
  insert into core.organisation (name, kind) values ('Sample — HR payroll timing', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into hr.role_grant (org_id, user_id, role) values (o, upay, 'payroll');
  insert into hr.employee (org_id, code, full_name, date_of_joining)
  select o, 'T' || g, 'Timing person ' || g, '2025-01-01' from generate_series(1, 2000) g;
  insert into hr.attendance (org_id, employee_id, day, status)
  select o, e.id, d::date, 'present' from hr.employee e, generate_series('2026-01-01'::date, '2026-01-31'::date, interval '1 day') d
  where e.org_id = o and extract(dow from d) <> 0 and e.code in (select 'T' || g from generate_series(1, 2000) g);

  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.seed_pay_defaults(o);
  select id into s_std from hr.pay_structure where org_id = o and name = 'Standard (private)';
  reset role;
  -- pay for everyone, set-based (the assign function is for one person at a time)
  insert into hr.employee_pay (org_id, employee_id, effective_from, structure_id, monthly_gross)
  select o, e.id, '2025-01-01', s_std, 20000 + (e.id % 50) * 1000 from hr.employee e where e.org_id = o;

  -- 600 in one statement: an organisation of 600
  delete from hr.employee where org_id = o and code in (select 'T' || g from generate_series(601, 2000) g);
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rid := hr.create_run(o, '2026-01-01');
  t0 := clock_timestamp();
  j := hr.calculate_run(rid);
  ms1 := extract(milliseconds from clock_timestamp() - t0);
  reset role;
  select count(*) into n from hr.payslip where run_id = rid;
  if n <> 600 then raise exception 'FAIL: % payslips', n; end if;
  if ms1 > 6000 then raise exception 'FAIL: 600 employees took % ms', ms1; end if;

  -- 2000 in batches of about 500 by employee id
  insert into hr.employee (org_id, code, full_name, date_of_joining)
  select o, 'T' || g, 'Timing person ' || g, '2025-01-01' from generate_series(601, 2000) g;
  insert into hr.attendance (org_id, employee_id, day, status)
  select o, e.id, d::date, 'present' from hr.employee e, generate_series('2026-01-01'::date, '2026-01-31'::date, interval '1 day') d
  where e.org_id = o and extract(dow from d) <> 0 and e.code in (select 'T' || g from generate_series(601, 2000) g);
  insert into hr.employee_pay (org_id, employee_id, effective_from, structure_id, monthly_gross)
  select o, e.id, '2025-01-01', s_std, 20000 + (e.id % 50) * 1000 from hr.employee e
  where e.org_id = o and not exists (select 1 from hr.employee_pay p where p.employee_id = e.id);
  select array_agg(x order by x) into cuts from (select e.id as x from hr.employee e where e.org_id = o order by e.id) q
    where (select count(*) from hr.employee e2 where e2.org_id = o and e2.id <= x) % 500 = 0;
  lo := (select min(id) from hr.employee where org_id = o);
  perform set_config('request.jwt.claims', json_build_object('sub', upay, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for k in 1 .. coalesce(cardinality(cuts), 0) + 1 loop
    hi := case when k <= coalesce(cardinality(cuts), 0) then cuts[k] else (select max(id) from hr.employee where org_id = o) end;
    t0 := clock_timestamp();
    perform hr.calculate_run(rid, lo, hi);
    ms := extract(milliseconds from clock_timestamp() - t0);
    ms2 := greatest(ms2, ms);
    if ms > 6000 then raise exception 'FAIL: a batch took % ms', ms; end if;
    lo := hi + 1;
  end loop;
  reset role;
  select count(*) into n from hr.payslip where run_id = rid;
  if n <> 2000 then raise exception 'FAIL: % payslips after batches', n; end if;
  raise exception 'TIMING: 600 employees in one statement % ms %; 2000 employees, slowest batch % ms (payslips: %)', round(ms1), j, round(ms2), n;
end $$;
