-- Self-test for 1182 (pay by day, hour, class, or typed for the month). Run inside a rolled-back transaction; raises on failure.
do $$
declare v_org uuid; v_head uuid; v_me bigint; p bigint[]; v_run bigint; m1 date := date '2026-12-01'; d date; j jsonb; r jsonb; n numeric; n2 numeric; ok boolean; k bigint;
begin
  select g.org_id, g.user_id into v_org, v_head from hr.role_grant g join core.organisation o on o.id = g.org_id
   where g.role = 'hr_head' and hr.writable(g.org_id) and hr.campus_limit(g.org_id) is null
     and (select count(*) from hr.employee e where e.org_id = g.org_id and e.status = 'active') >= 8
     and not exists (select 1 from hr.payroll_run x where x.org_id = g.org_id and x.month >= m1) order by o.name limit 1;
  if v_org is null then raise notice 'test-1182 skipped: no organisation to try on'; return; end if;
  select id into v_me from hr.employee where org_id = v_org and user_id = v_head;
  select array_agg(id) into p from (select e.id from hr.employee e where e.org_id = v_org and e.status = 'active' and e.id is distinct from v_me
      and e.date_of_joining < m1 and hr._emp_freq(v_org, e.id, m1) = 'monthly' order by e.id limit 5) x;
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);

  perform hr.set_work_rate(p[1], m1, 'day', 800);
  perform hr.set_work_rate(p[2], m1, 'hour', 300);
  perform hr.set_work_rate(p[3], m1, 'class', 500);
  perform hr.set_work_rate(p[4], m1, 'varies');
  begin perform hr.set_work_rate(p[5], m1, 'day', 0); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a rate of zero was taken'; end if;
  if v_me is not null then
    begin perform hr.set_work_rate(v_me, m1, 'day', 9000); ok := false; exception when others then ok := true; end;
    if not ok then raise exception 'FAIL own pay changed'; end if;
  end if;

  -- attendance: 10 full days and a half day by the day; 3 days of 2.5 hours and one without a time by the hour
  perform set_config('hr.quiet', 'on', true);
  delete from hr.attendance where employee_id = any (p[1:2]) and day between m1 and m1 + 30;
  delete from hr.leave_day where employee_id = p[1] and day between m1 and m1 + 30;
  insert into hr.attendance (org_id, employee_id, day, status, source) select v_org, p[1], m1 + i, case when i = 10 then 'half_day' else 'present' end, 'manual' from generate_series(0, 10) i;
  insert into hr.attendance (org_id, employee_id, day, status, source, worked_minutes) select v_org, p[2], m1 + i, 'present', 'manual', case when i < 3 then 150 end from generate_series(0, 3) i;
  select sum(q.qty) into n from hr._work_qty(v_org, m1, m1 + 30, p[1:1]) q;
  if n <> 10.5 then raise exception 'FAIL days counted % not 10.5', n; end if;
  select sum(q.qty), sum(q.no_time) into n, n2 from hr._work_qty(v_org, m1, m1 + 30, p[2:2]) q;
  if n <> 7.5 or n2 <> 1 then raise exception 'FAIL hours % no time %', n, n2; end if;

  -- the sheet
  j := hr.work_month(v_org, m1);
  if jsonb_array_length(j) < 4 then raise exception 'FAIL sheet has % people', jsonb_array_length(j); end if;
  select x into r from jsonb_array_elements(j) x where (x ->> 'employee_id')::bigint = p[1];
  if (r ->> 'counted_amount')::numeric <> 8400 then raise exception 'FAIL counted amount %', r; end if;
  if hr.work_save(v_org, m1, jsonb_build_array(jsonb_build_object('employee_id', p[3], 'qty', 12), jsonb_build_object('employee_id', p[4], 'amount', 23500, 'note', 'December'))) <> 2 then
    raise exception 'FAIL save'; end if;
  begin perform hr.work_save(v_org, m1, jsonb_build_array(jsonb_build_object('employee_id', p[5], 'qty', 5))); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a fixed salary person was entered'; end if;
  begin perform hr.work_save(v_org, m1, jsonb_build_array(jsonb_build_object('employee_id', p[1], 'qty', 40))); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 40 days in a month'; end if;

  -- the run pays it, twice calculated gives the same, a typed figure wins
  v_run := hr.create_run(v_org, m1, null, 'QA');
  perform hr.calculate_run(v_run, null, null);
  perform hr.calculate_run(v_run, null, null);
  for k, n in select * from (values (1, 8400), (2, 2250), (3, 6000), (4, 23500)) v(a, b) loop
    select coalesce(sum(l.amount), 0) into n2 from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = v_run and s.employee_id = p[k] and l.code = 'WORK_PAY';
    if n2 <> n then raise exception 'FAIL person % paid % not %', k, n2, n; end if;
    select s.gross_pay into n2 from hr.payslip s where s.run_id = v_run and s.employee_id = p[k];
    if n2 < n then raise exception 'FAIL gross of person %: %', k, n2; end if;
  end loop;
  if not exists (select 1 from hr._run_checks(v_run) c where c.kind = 'no_time' and c.employee_id = p[2]) then raise exception 'FAIL no warning about missing time'; end if;
  perform hr.work_save(v_org, m1, jsonb_build_array(jsonb_build_object('employee_id', p[1], 'qty', 5)));
  begin perform hr.submit_run(v_run); ok := false; exception when others then ok := sqlerrm like '%changed after%'; end;
  if not ok then raise exception 'FAIL submitted with an old figure'; end if;
  perform hr.calculate_run(v_run, null, null);
  select sum(l.amount) into n from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = v_run and s.employee_id = p[1] and l.code = 'WORK_PAY';
  if n <> 4000 then raise exception 'FAIL typed days not used: %', n; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(hr.pay_extras(v_org, m1)::jsonb -> 'one_time', '[]')) x where x ->> 'code' = 'WORK_PAY') then raise exception 'FAIL shown as one-time pay'; end if;

  -- locked once sent
  update hr.payroll_run set status = 'submitted' where id = v_run;
  begin perform hr.work_save(v_org, m1, jsonb_build_array(jsonb_build_object('employee_id', p[1], 'qty', 6))); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL changed after it was sent'; end if;
  begin perform hr.set_work_rate(p[1], m1 + 5, 'day', 900); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL rate changed inside a sent month'; end if;
  -- next month shows what was paid
  select x into r from jsonb_array_elements(hr.work_month(v_org, date '2027-01-01')) x where (x ->> 'employee_id')::bigint = p[3];
  if (r ->> 'last_amount')::numeric is distinct from 6000 then raise exception 'FAIL last month %', r; end if;
  -- an ordinary member sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  begin perform hr.work_month(v_org, m1); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL open to anyone'; end if;
  raise notice 'test-1182 passed';
end $$;
