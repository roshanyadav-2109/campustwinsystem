-- Self-test for 0896 (central HR payroll split across per-campus books). Rolled-back dry run; raises on failure.
-- One account: two campuses with their own books (routes 'school:<id>'), head office books for the HR organisation ('org:<hr>').
-- A central payroll of three staff (campus 1, campus 2, no campus): the salary journal, the payment and the reversal each land in the
-- right books with the right amounts and campus; with no books for the HR organisation the run is held with a clear reason.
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

do $t$
declare
  u uuid := gen_random_uuid(); s1 bigint; s2 bigint; o1 uuid; o2 uuid; a uuid; a2 uuid;
  h uuid := gen_random_uuid(); f0 uuid := gen_random_uuid(); fa uuid := gen_random_uuid(); fb uuid := gen_random_uuid();
  st1 bigint; st2 bigint; e1 bigint; e2 bigint; e3 bigint; r1 bigint; r2 bigint; v bigint; ev core.link_event; x numeric; cu text;
  m1 date := (date_trunc('month', current_date) - interval '3 month')::date; m2 date := (date_trunc('month', current_date) - interval '2 month')::date;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0896@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into public.school (name, slug, is_sample) values ('QA 896 Campus One', 'qa-896-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA 896 Campus Two', 'qa-896-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  a := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform core.account_merge(a, a2, 'qa@example.com');
  insert into core.organisation (id, name, account_id) values (h, 'QA 0896 HR', a), (f0, 'QA 0896 Head office books', a),
    (fa, 'QA 0896 Campus One books', a), (fb, 'QA 0896 Campus Two books', a);
  insert into core.subscription (org_id, product_code, status) values (h, 'hr', 'active'), (f0, 'finance', 'active'), (fa, 'finance', 'active'), (fb, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f0, u, 'owner', 'active'), (fa, u, 'owner', 'active'), (fb, u, 'owner', 'active');
  perform set_config('request.jwt.claims', cu, true);
  perform fin.setup(f0, '29', null); perform fin.setup(fa, '29', null); perform fin.setup(fb, '29', null);
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'hr_finance_payroll', true)
  on conflict (account_id, link_key) do update set enabled = true;
  -- applied routes (as the main admin leaves them)
  insert into core.link_fin_route (account_id, source_ref, org_id) values (a, 'school:' || s1, fa), (a, 'school:' || s2, fb), (a, 'org:' || h, f0)
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id;

  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA 896 One', 'qa-896-one@example.com', 'subject_teacher') returning id into st1;
  insert into public.staff (school_id, full_name, email, role) values (s2, 'QA 896 Two', 'qa-896-two@example.com', 'subject_teacher') returning id into st2;
  insert into hr.employee (org_id, code, full_name) values (h, 'Q961', 'QA One') returning id into e1;
  insert into hr.employee (org_id, code, full_name) values (h, 'Q962', 'QA Two') returning id into e2;
  insert into hr.employee (org_id, code, full_name) values (h, 'Q963', 'QA Shared') returning id into e3;
  insert into core.link_staff (account_id, school_id, staff_id, hr_org, employee_id, employee_code, matched_by) values
    (a, s1, st1, h, e1, 'Q961', 'office'), (a, s2, st2, h, e2, 'Q962', 'office');

  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, m1, m1, (m1 + interval '1 month - 1 day')::date, 'calculated') returning id into r1;
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, m2, m2, (m2 + interval '1 month - 1 day')::date, 'calculated') returning id into r2;
  foreach v in array array[r1, r2] loop
    perform pg_temp.slip(h, v, e1, '[{"code":"BASIC","kind":"earning","amount":40000},{"code":"PF_EE","kind":"deduction","amount":1800},{"code":"PF_ER","kind":"employer","amount":1800}]', 38200);
    perform pg_temp.slip(h, v, e2, '[{"code":"BASIC","kind":"earning","amount":30000},{"code":"PT","kind":"deduction","amount":200}]', 29800);
    perform pg_temp.slip(h, v, e3, '[{"code":"BASIC","kind":"earning","amount":10000}]', 10000);
  end loop;
  perform set_config('hr.payroll_calc', '', true);

  -- 1. approved: the salary journal split across the three sets of books
  update hr.payroll_run set status = 'approved', approved_at = now() where id = r1;
  perform core.link_dispatch(200);
  select * into ev from core.link_event where account_id = a and kind = 'payroll.approved' and payload ->> 'run_id' = r1::text;
  if ev.status <> 'done' then raise exception 'FAIL 0896: salary not posted: % %', ev.status, ev.last_error; end if;
  if pg_temp.salary_in(fa, r1) <> 40000 or pg_temp.salary_in(fb, r1) <> 30000 or pg_temp.salary_in(f0, r1) <> 10000 then
    raise exception 'FAIL 0896: salary split campus1 % campus2 % head office %', pg_temp.salary_in(fa, r1), pg_temp.salary_in(fb, r1), pg_temp.salary_in(f0, r1);
  end if;
  if exists (select 1 from fin.gl_entry g join fin.voucher v2 on v2.id = g.voucher_id where v2.org_id in (f0, fa, fb) group by g.voucher_id having sum(g.debit) <> sum(g.credit)) then
    raise exception 'FAIL 0896: unbalanced share';
  end if;
  -- 0897: statutory dues stay with the head office books; campus 1 owes head office its PF (2190), head office holds the payable (2140)
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.voucher v2 on v2.id = g.voucher_id join fin.account ac on ac.id = g.account_id
       where v2.org_id = fa and ac.code = '2140') <> 0
     or (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.voucher v2 on v2.id = g.voucher_id join fin.account ac on ac.id = g.account_id
       where v2.org_id = fa and ac.code = '2190') <> 3600 then raise exception 'FAIL 0896: campus 1 PF payable'; end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.voucher v2 on v2.id = g.voucher_id join fin.account ac on ac.id = g.account_id
       where v2.org_id = f0 and ac.code = '2140') <> 3800   -- campus 1 PF 3600 + campus 2 PT 200
     or (select coalesce(sum(g.debit), 0) from fin.gl_entry g join fin.voucher v2 on v2.id = g.voucher_id join fin.account ac on ac.id = g.account_id
       where v2.org_id = f0 and ac.code = '1165') <> 3800 then raise exception 'FAIL 0896: head office statutory payable'; end if;
  -- the campus on each share
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = fa and l.source_id = r1::text and l.part = 'salary';
  if (select school_id from fin.voucher_campus where voucher_id = v) is distinct from s1 then raise exception 'FAIL 0896: campus 1 share has no campus'; end if;
  if position('QA 896 Campus One' in (select narration from fin.voucher where id = v)) = 0 then raise exception 'FAIL 0896: narration %', (select narration from fin.voucher where id = v); end if;
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = fb and l.source_id = r1::text and l.part = 'salary';
  if (select school_id from fin.voucher_campus where voucher_id = v) is distinct from s2 then raise exception 'FAIL 0896: campus 2 share has no campus'; end if;
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f0 and l.source_id = r1::text and l.part = 'salary';
  if v is null or exists (select 1 from fin.voucher_campus where voucher_id = v) then raise exception 'FAIL 0896: no-campus share'; end if;
  -- idempotent
  perform core.emit_link_event(h, 'hr', 'payroll.approved', jsonb_build_object('run_id', r1), 'payroll.approved:' || r1 || ':again');
  perform core.link_dispatch(200);
  if (select count(*) from core.link_fin_voucher where org_id in (f0, fa, fb) and source_id = r1::text and part = 'salary') <> 3
     or pg_temp.salary_in(fa, r1) <> 40000 then raise exception 'FAIL 0896: posted twice'; end if;

  -- 2. paid: each campus pays its own staff
  update hr.payroll_run set status = 'paid', paid_at = now(), payment_ref = 'QA-896' where id = r1;
  perform core.link_dispatch(200);
  if (select amount from core.link_fin_voucher where org_id = fa and source_id = r1::text and part = 'payment') is distinct from 38200::numeric
     or (select amount from core.link_fin_voucher where org_id = fb and source_id = r1::text and part = 'payment') is distinct from 29800::numeric
     or (select amount from core.link_fin_voucher where org_id = f0 and source_id = r1::text and part = 'payment') is distinct from 10000::numeric then
    raise exception 'FAIL 0896: payment split %', (select jsonb_agg(jsonb_build_array(org_id, amount, state)) from core.link_fin_voucher where source_id = r1::text and part = 'payment' and org_id in (f0, fa, fb));
  end if;

  -- 3. reversed: undone in every set of books, the reversal keeps the campus
  update hr.payroll_run set status = 'reversed', reversed_at = now(), reverse_reason = 'QA' where id = r1;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_event where account_id = a and payload ->> 'run_id' = r1::text and status <> 'done') then
    raise exception 'FAIL 0896: undelivered %', (select string_agg(kind || ' ' || coalesce(last_error, ''), ' | ') from core.link_event where account_id = a and payload ->> 'run_id' = r1::text and status <> 'done');
  end if;
  if pg_temp.salary_in(fa, r1) <> 0 or pg_temp.salary_in(fb, r1) <> 0 or pg_temp.salary_in(f0, r1) <> 0 then raise exception 'FAIL 0896: reversal not net zero'; end if;
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = fa and l.source_id = r1::text and l.part = 'rev:salary';
  if (select school_id from fin.voucher_campus where voucher_id = v) is distinct from s1 then raise exception 'FAIL 0896: reversal lost the campus'; end if;

  -- 4. no books for the HR organisation: the share with no campus cannot go anywhere, so the run is held with a clear reason
  delete from core.link_fin_route where account_id = a and source_ref = 'org:' || h;
  update hr.payroll_run set status = 'approved', approved_at = now() where id = r2;
  perform core.link_dispatch(200);
  select * into ev from core.link_event where account_id = a and kind = 'payroll.approved' and payload ->> 'run_id' = r2::text;
  if ev.status = 'done' or ev.last_error not like '%1 staff in this payroll have no campus%Linked postings%' then
    raise exception 'FAIL 0896: not held: % %', ev.status, ev.last_error;
  end if;
  if exists (select 1 from core.link_fin_voucher where source_id = r2::text and link_key = 'hr_finance_payroll' and org_id in (f0, fa, fb)) then
    raise exception 'FAIL 0896: part of a held run was posted';
  end if;
  -- the campus books see the HR organisation on their mapping screen
  if not (h = any (fin._payroll_hr_orgs(fa))) then raise exception 'FAIL 0896: campus books do not list the HR organisation'; end if;
  raise notice 'test-0896 passed';
end $t$;
