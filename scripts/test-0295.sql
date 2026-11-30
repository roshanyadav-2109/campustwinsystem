-- Self-test for 0295 (loan recovery cap in payroll; stored-file clean-up queue). Run through scripts/dry-run.py with the migration (rolled back):
--   python scripts/dry-run.py supabase/migrations/0295_hr_last_fixes.sql scripts/test-0295.sql
-- Worked by hand:
--   Pay 24,000 basic + 6,000 HRA = 30,000 a month. Two salary advances fall due last month: A1 10,000 and A2 12,000 (together 22,000).
--   Limit 50 percent of 30,000 = 15,000: A1 is taken (10,000); A2 would take it to 22,000 so it waits (run_id stays empty).
--   Limit 40 percent = 12,000: A1 10,000 taken, A2 held.  Limit 80 percent = 24,000: both taken, 22,000.
--   Limit 20 percent = 6,000: A1 alone (10,000) is over it, but the oldest is always taken, so 10,000; A2 held.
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
-- one salary line
create or replace function pg_temp.sal(p_amt numeric, p_esi boolean default false) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', p_amt, 'taxable', true, 'pf_wage', true, 'esi_wage', p_esi, 'source', 'pay', 'role', 'basic'))
$$;
grant execute on function pg_temp.denied(text), pg_temp.as_user(uuid), pg_temp.sup(), pg_temp.chk(text, numeric, numeric), pg_temp.items(bigint), pg_temp.sal(numeric, boolean) to public;


do $$
declare
  uown uuid; uhr1 uuid; upay uuid; uemp uuid; o uuid; o2 uuid;
  v_m0 date := date_trunc('month', hr.today() - interval '1 month')::date; today date := hr.today();
  p1 bigint; c_basic bigint; c_hra bigint; s_fix bigint; a1 bigint; a2 bigint; rid bigint; slip bigint; n int; v numeric; ks text[]; k1 text; k2 text; k3 text;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into uhr1 from auth.users order by created_at limit 1 offset 1;
  select id into upay from auth.users order by created_at limit 1 offset 3;
  select id into uemp from auth.users order by created_at limit 1 offset 5;
  if uemp is null then raise exception 'SETUP: need six logins on this project'; end if;

  insert into core.organisation (name, kind) values ('Sample — HR last fixes', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uown, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, uhr1, 'hr_head'), (o, upay, 'payroll');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample', 'Karnataka') on conflict (org_id) do update set default_state = 'Karnataka';
  insert into core.organisation (name, kind) values ('Sample — HR last fixes other', 'business') returning id into o2;
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values (o, 'P1', 'Priya Borrower', '2020-01-01', 'permanent', 'active') returning id into p1;

  perform pg_temp.as_user(upay);
  perform hr.seed_pay_defaults(o);
  select id into c_basic from hr.pay_component where org_id = o and code = 'BASIC';
  select id into c_hra from hr.pay_component where org_id = o and code = 'HRA';
  s_fix := hr.save_structure(o, null, 'Fixed 24k plus 6k', null,
    jsonb_build_array(jsonb_build_object('component_id', c_basic, 'calc', 'fixed', 'value', 24000), jsonb_build_object('component_id', c_hra, 'calc', 'fixed', 'value', 6000)));
  perform hr.assign_pay(p1, '2019-01-01', s_fix);
  a1 := hr.request_loan(o, p1, 'advance', 10000, 1, 'First');
  a2 := hr.request_loan(o, p1, 'advance', 12000, 1, 'Second');
  perform pg_temp.as_user(uhr1);
  perform hr.sanction_loan(a1, 0, 1, 'reducing', v_m0, today);
  perform hr.sanction_loan(a2, 0, 1, 'reducing', v_m0, today);
  perform pg_temp.as_user(upay);
  rid := hr.create_run(o, v_m0);

  -- L1 limit 50 percent
  perform pg_temp.as_user(uhr1); perform hr.save_flow_setting(o, '{"loan_max_emi_pct": 50}'::jsonb); perform pg_temp.as_user(upay);
  perform hr.calculate_run(rid); perform pg_temp.sup();
  select s.id into slip from hr.payslip s where s.run_id = rid and s.employee_id = p1;
  perform pg_temp.chk('L1 advance recovered at 50 percent', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = slip and code = 'ADVANCE'), 10000);
  perform pg_temp.chk('L1 second instalment waits', (select count(*) from hr.one_time_pay x join hr.loan_installment i on i.otp_id = x.id where i.loan_id = a2 and x.run_id is null), 1);
  perform pg_temp.chk('L1 first instalment in the run', (select count(*) from hr.one_time_pay x join hr.loan_installment i on i.otp_id = x.id where i.loan_id = a1 and x.run_id = rid), 1);
  -- L2 limit 40 percent
  perform pg_temp.as_user(uhr1); perform hr.save_flow_setting(o, '{"loan_max_emi_pct": 40}'::jsonb); perform pg_temp.as_user(upay);
  perform hr.calculate_run(rid); perform pg_temp.sup();
  select s.id into slip from hr.payslip s where s.run_id = rid and s.employee_id = p1;
  perform pg_temp.chk('L2 advance recovered at 40 percent', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = slip and code = 'ADVANCE'), 10000);
  -- L3 limit 80 percent: both
  perform pg_temp.as_user(uhr1); perform hr.save_flow_setting(o, '{"loan_max_emi_pct": 80}'::jsonb); perform pg_temp.as_user(upay);
  perform hr.calculate_run(rid); perform pg_temp.sup();
  select s.id into slip from hr.payslip s where s.run_id = rid and s.employee_id = p1;
  perform pg_temp.chk('L3 both recovered at 80 percent', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = slip and code = 'ADVANCE'), 22000);
  perform pg_temp.chk('L3 nothing waits', (select count(*) from hr.one_time_pay x join hr.loan_installment i on i.otp_id = x.id where i.loan_id in (a1, a2) and x.run_id is null), 0);
  -- L4 limit 20 percent: the oldest is always taken, the other waits
  perform pg_temp.as_user(uhr1); perform hr.save_flow_setting(o, '{"loan_max_emi_pct": 20}'::jsonb); perform pg_temp.as_user(upay);
  perform hr.calculate_run(rid); perform pg_temp.sup();
  select s.id into slip from hr.payslip s where s.run_id = rid and s.employee_id = p1;
  perform pg_temp.chk('L4 oldest instalment always taken', (select coalesce(sum(amount), 0) from hr.payslip_line where payslip_id = slip and code = 'ADVANCE'), 10000);
  perform pg_temp.chk('L4 the other waits', (select count(*) from hr.one_time_pay x join hr.loan_installment i on i.otp_id = x.id where i.loan_id = a2 and x.run_id is null), 1);

  -- ============================================================ F. stored-file clean-up queue
  k1 := 'hr/' || o || '/' || p1 || '/test-one.pdf';
  k2 := 'hr/' || o || '/' || p1 || '/test-two.pdf';
  k3 := 'hr/' || o || '/' || p1 || '/test-three.pdf';
  perform pg_temp.as_user(uemp);
  if pg_temp.denied(format('select hr.queue_file_delete(%L, %L, ''x'')', o, k1)) is not true then raise exception 'FAIL F1: an outsider queued a file'; end if;
  perform pg_temp.as_user(upay);
  perform hr.queue_file_delete(o, k1, 'Storage answered 500');
  perform hr.queue_file_delete(o, 'hr/' || o2 || '/x/other.pdf', 'x');
  perform hr.queue_file_delete(o, 'hr/' || o || '/../escape.pdf', 'x');
  perform pg_temp.sup();
  perform pg_temp.chk('F2 only the own-folder key is queued', (select count(*) from hr.storage_purge where org_id = o), 1);
  perform pg_temp.as_user(upay);
  ks := hr.pending_purge(o, 20);
  perform pg_temp.chk('F3 payroll gets nothing', coalesce(array_length(ks, 1), 0), 0);
  perform pg_temp.as_user(uhr1);
  ks := hr.pending_purge(o, 20);
  perform pg_temp.chk('F4 HR Head gets the key', coalesce(array_length(ks, 1), 0), 1);
  ks := hr.pending_purge(o, 20);
  perform pg_temp.chk('F5 a batch is handed out once', coalesce(array_length(ks, 1), 0), 0);
  perform hr.finish_purge(o, '{}', array[k1], 'Storage answered 500');
  perform pg_temp.sup();
  select attempts, (last_error is not null)::int into n, v from hr.storage_purge where storage_key = k1;
  perform pg_temp.chk('F6 failure counted', n, 2);
  perform pg_temp.chk('F6b outcome recorded', v, 1);
  update hr.storage_purge set not_before = now() - interval '1 minute' where storage_key = k1;
  perform pg_temp.as_user(uhr1);
  ks := hr.pending_purge(o, 20);
  perform pg_temp.chk('F7 retried after the wait', coalesce(array_length(ks, 1), 0), 1);
  perform hr.finish_purge(o, array[k1], '{}', null);
  perform pg_temp.sup();
  perform pg_temp.chk('F8 removed once done', (select count(*) from hr.storage_purge where storage_key = k1), 0);
  insert into hr.storage_purge (org_id, storage_key, kind, attempts) values (o, k3, 'delete', 8);
  perform pg_temp.as_user(uhr1);
  ks := hr.pending_purge(o, 20);
  perform pg_temp.chk('F9 stuck rows are not handed out', coalesce(array_length(ks, 1), 0), 0);
  if pg_temp.denied('select hr.console_purge_status()') is not true then raise exception 'FAIL F10: a customer read the Eternity status'; end if;
  if pg_temp.denied('select * from hr.console_purge_batch(10)') is not true then raise exception 'FAIL F11: a customer took the Eternity batch'; end if;
  perform pg_temp.as_user(upay);
  perform hr.note_upload(o, k1); perform hr.note_upload(o, k2);
  perform pg_temp.sup();
  perform pg_temp.chk('F12 intents recorded', (select count(*) from hr.storage_purge where kind = 'unfinished' and org_id = o), 2);
  perform pg_temp.as_user(uhr1);
  ks := hr.pending_purge(o, 20);
  perform pg_temp.chk('F13 not before 24 hours', coalesce(array_length(ks, 1), 0), 0);
  perform pg_temp.sup();
  update hr.storage_purge set not_before = now() - interval '1 minute' where kind = 'unfinished' and org_id = o;
  update hr.employee set photo_key = k1 where id = p1;
  perform pg_temp.as_user(uhr1);
  ks := hr.pending_purge(o, 20);
  perform pg_temp.chk('F14 only the unused upload is swept', coalesce(array_length(ks, 1), 0), 1);
  perform pg_temp.chk('F14b it is the unused one', (ks[1] = k2)::int, 1);
  perform pg_temp.sup();
  perform pg_temp.chk('F15 a used file leaves the queue', (select count(*) from hr.storage_purge where storage_key = k1), 0);

  raise notice 'OK 0295: loan recovery capped at the instalment limit (oldest first, held ones wait), file clean-up queue (queue, hand out once, retry, stuck, unfinished uploads, in-use guard)';
end $$;

rollback;
