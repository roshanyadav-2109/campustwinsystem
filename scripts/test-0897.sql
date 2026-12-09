-- Self-test for 0897 (split payroll: statutory dues stay with the employer books). Rolled-back dry run; raises on failure.
-- Split run: campus books owe head office the statutory part, head office books carry the dues and the PF challan clears them there;
-- every set of books balances; the reversal undoes both. Not split (an HR organisation with no campus staff): exactly as before.
create function pg_temp.slip(p_org uuid, p_run bigint, p_emp bigint, p_lines jsonb, p_net numeric) returns void language plpgsql as $$
declare s bigint; r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, period_start, period_end, snapshot, gross_pay, total_deduction, net_pay)
  values (p_org, p_run, p_emp, r.month, 30, 30, 30, 30, r.period_start, r.period_end, '{"department": "Teaching"}',
          (select sum((x ->> 'amount')::numeric) from jsonb_array_elements(p_lines) x where x ->> 'kind' = 'earning'),
          coalesce((select sum((x ->> 'amount')::numeric) from jsonb_array_elements(p_lines) x where x ->> 'kind' = 'deduction'), 0), p_net)
  returning id into s;
  insert into hr.payslip_line (org_id, payslip_id, code, label, kind, amount)
  select p_org, s, x ->> 'code', x ->> 'code', x ->> 'kind', (x ->> 'amount')::numeric from jsonb_array_elements(p_lines) x;
end $$;

create function pg_temp.salary_in(p_books uuid, p_run bigint) returns numeric language sql as $$
  select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.voucher v on v.id = g.voucher_id join fin.account a on a.id = g.account_id
   where v.org_id = p_books and v.source_ref like 'hr_finance_payroll:payroll_run:' || p_run || ':%' and a.code = '5100'
$$;

create function pg_temp.net(p_books uuid, p_code text) returns numeric language sql as $$
  select coalesce(sum(g.credit - g.debit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = p_books and a.code = p_code
$$;

do $t$
declare
  u uuid := gen_random_uuid(); s1 bigint; s2 bigint; o1 uuid; o2 uuid; a uuid; a2 uuid;
  h uuid := gen_random_uuid(); h2 uuid := gen_random_uuid(); f0 uuid := gen_random_uuid(); fa uuid := gen_random_uuid(); fb uuid := gen_random_uuid();
  st1 bigint; st2 bigint; e1 bigint; e2 bigint; e3 bigint; e4 bigint; r1 bigint; r4 bigint; v bigint; ev core.link_event; cu text;
  m1 date := (date_trunc('month', current_date) - interval '3 month')::date;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0897@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into public.school (name, slug, is_sample) values ('QA 897 Campus One', 'qa-897-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA 897 Campus Two', 'qa-897-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  a := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform core.account_merge(a, a2, 'qa@example.com');
  insert into core.organisation (id, name, account_id) values (h, 'QA 0897 HR', a), (h2, 'QA 0897 HR Alone', a), (f0, 'QA 0897 Head office books', a),
    (fa, 'QA 0897 Campus One books', a), (fb, 'QA 0897 Campus Two books', a);
  insert into core.subscription (org_id, product_code, status) values (h, 'hr', 'active'), (h2, 'hr', 'active'), (f0, 'finance', 'active'), (fa, 'finance', 'active'), (fb, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f0, u, 'owner', 'active'), (fa, u, 'owner', 'active'), (fb, u, 'owner', 'active');
  perform set_config('request.jwt.claims', cu, true);
  perform fin.setup(f0, '29', null); perform fin.setup(fa, '29', null); perform fin.setup(fb, '29', null);
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'hr_finance_payroll', true)
  on conflict (account_id, link_key) do update set enabled = true;
  insert into core.link_fin_route (account_id, source_ref, org_id) values (a, 'school:' || s1, fa), (a, 'school:' || s2, fb), (a, 'org:' || h, f0), (a, 'org:' || h2, f0)
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA 897 One', 'qa-897-one@example.com', 'subject_teacher') returning id into st1;
  insert into public.staff (school_id, full_name, email, role) values (s2, 'QA 897 Two', 'qa-897-two@example.com', 'subject_teacher') returning id into st2;
  insert into hr.employee (org_id, code, full_name) values (h, 'Q971', 'QA One') returning id into e1;
  insert into hr.employee (org_id, code, full_name) values (h, 'Q972', 'QA Two') returning id into e2;
  insert into hr.employee (org_id, code, full_name) values (h, 'Q973', 'QA Shared') returning id into e3;
  insert into hr.employee (org_id, code, full_name) values (h2, 'Q974', 'QA Alone') returning id into e4;
  insert into core.link_staff (account_id, school_id, staff_id, hr_org, employee_id, employee_code, matched_by) values
    (a, s1, st1, h, e1, 'Q971', 'office'), (a, s2, st2, h, e2, 'Q972', 'office');
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, m1, m1, (m1 + interval '1 month - 1 day')::date, 'calculated') returning id into r1;
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h2, m1, m1, (m1 + interval '1 month - 1 day')::date, 'calculated') returning id into r4;
  perform pg_temp.slip(h, r1, e1, '[{"code":"BASIC","kind":"earning","amount":40000},{"code":"PF_EE","kind":"deduction","amount":1800},{"code":"PF_ER","kind":"employer","amount":1800},{"code":"CANTEEN","kind":"deduction","amount":300}]', 37900);
  perform pg_temp.slip(h, r1, e2, '[{"code":"BASIC","kind":"earning","amount":30000},{"code":"PT","kind":"deduction","amount":200}]', 29800);
  perform pg_temp.slip(h, r1, e3, '[{"code":"BASIC","kind":"earning","amount":10000},{"code":"TDS","kind":"deduction","amount":500}]', 9500);
  perform pg_temp.slip(h2, r4, e4, '[{"code":"BASIC","kind":"earning","amount":20000},{"code":"PF_EE","kind":"deduction","amount":900},{"code":"PF_ER","kind":"employer","amount":900}]', 19100);
  perform set_config('hr.payroll_calc', '', true);
  insert into fin.link_map (org_id, link_key, source_key, account_id)
  select fa, 'hr_finance_payroll', 'payable:CANTEEN', id from fin.account where org_id = fa and code = '2100';

  -- 1. the split run
  update hr.payroll_run set status = 'approved', approved_at = now() where id = r1;
  perform core.link_dispatch(200);
  select * into ev from core.link_event where account_id = a and kind = 'payroll.approved' and payload ->> 'run_id' = r1::text;
  if ev.status <> 'done' then raise exception 'FAIL 0897: split salary not posted: % %', ev.status, ev.last_error; end if;
  -- campus books: no statutory payable, the statutory part owed to head office; local deductions stay
  if pg_temp.net(fa, '2140') <> 0 or pg_temp.net(fa, '2190') <> 3600 or pg_temp.net(fa, '2100') <> 300 or pg_temp.net(fa, '2130') <> 37900 then
    raise exception 'FAIL 0897: campus 1 books: 2140 % 2190 % 2100 % 2130 %', pg_temp.net(fa, '2140'), pg_temp.net(fa, '2190'), pg_temp.net(fa, '2100'), pg_temp.net(fa, '2130');
  end if;
  if pg_temp.net(fb, '2140') <> 0 or pg_temp.net(fb, '2190') <> 200 then raise exception 'FAIL 0897: campus 2 books'; end if;
  -- head office: all the statutory dues, owed back by the campuses
  if pg_temp.net(f0, '2140') <> 3800 or pg_temp.net(f0, '2120') <> 500 or pg_temp.net(f0, '1165') <> -3800 then
    raise exception 'FAIL 0897: head office 2140 % 2120 % 1165 %', pg_temp.net(f0, '2140'), pg_temp.net(f0, '2120'), pg_temp.net(f0, '1165');
  end if;
  if exists (select 1 from fin.gl_entry g where g.org_id in (f0, fa, fb) group by g.org_id, g.voucher_id having sum(g.debit) <> sum(g.credit))
     or exists (select 1 from fin.gl_entry g where g.org_id in (f0, fa, fb) group by g.org_id having sum(g.debit) <> sum(g.credit)) then
    raise exception 'FAIL 0897: a set of books does not balance';
  end if;
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f0 and l.source_id = r1::text and l.part = 'salary:dues:' || fa;
  if (select school_id from fin.voucher_campus where voucher_id = v) is distinct from s1 then raise exception 'FAIL 0897: head office dues journal has no campus'; end if;
  -- the PF challan, paid centrally, clears the dues where they sit
  insert into hr.challan (org_id, kind, period, trrn, paid_on, amount) values (h, 'pf', m1, '8970000000001', current_date, 3600);
  perform core.link_dispatch(200);
  if pg_temp.net(f0, '2140') <> 200 then raise exception 'FAIL 0897: PF challan left % in head office PF and ESI payable', pg_temp.net(f0, '2140'); end if;
  -- reversal undoes both sides
  update hr.payroll_run set status = 'reversed', reversed_at = now(), reverse_reason = 'QA' where id = r1;
  perform core.link_dispatch(200);
  if pg_temp.net(fa, '2190') <> 0 or pg_temp.net(fb, '2190') <> 0 or pg_temp.net(f0, '1165') <> 0 then raise exception 'FAIL 0897: reversal left inter-unit balances'; end if;

  -- 2. not split: exactly as before (the dues in its own books, no inter-unit ledger)
  update hr.payroll_run set status = 'approved', approved_at = now() where id = r4;
  perform core.link_dispatch(200);
  select * into ev from core.link_event where account_id = a and kind = 'payroll.approved' and payload ->> 'run_id' = r4::text;
  if ev.status <> 'done' then raise exception 'FAIL 0897: unsplit salary: % %', ev.status, ev.last_error; end if;
  if (select count(*) from core.link_fin_voucher where source_id = r4::text and link_key = 'hr_finance_payroll') <> 1
     or (select count(*) from core.link_fin_voucher where source_id = r4::text and org_id = f0 and part = 'salary') <> 1 then raise exception 'FAIL 0897: unsplit run made other vouchers'; end if;
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f0 and l.source_id = r4::text and l.part = 'salary';
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.account ac on ac.id = g.account_id where g.voucher_id = v and ac.code = '2140') <> 1800
     or exists (select 1 from fin.gl_entry g join fin.account ac on ac.id = g.account_id where g.voucher_id = v and ac.code in ('2190', '1165')) then
    raise exception 'FAIL 0897: unsplit run changed';
  end if;
  raise notice 'test-0897 passed';
end $t$;
