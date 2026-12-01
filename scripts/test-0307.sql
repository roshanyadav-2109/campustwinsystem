-- Self-test for 0307 (salary payouts through the customer's own provider). python scripts/dry-run.py supabase/migrations/0307_hr_salary_payouts.sql scripts/test-0307.sql
begin;
create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin execute p_sql; return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true; end $$;
grant execute on function pg_temp.denied(text) to public;

do $$
declare uown uuid; ua uuid; ub uuid; uemp uuid; o uuid; o2 uuid; run bigint; j jsonb; e1 bigint; e2 bigint; e3 bigint; e4 bigint; s1 bigint; s2 bigint;
        k text; pid1 bigint; pid2 bigint; cr jsonb;
begin
  select id into uown from auth.users order by created_at limit 1 offset 0;
  select id into ua from auth.users order by created_at limit 1 offset 1;
  select id into ub from auth.users order by created_at limit 1 offset 2;
  select id into uemp from auth.users order by created_at limit 1 offset 3;
  if uemp is null then raise exception 'SETUP: need four logins'; end if;
  insert into core.organisation (name, kind) values ('Sample — HR payout', 'business') returning id into o;
  insert into core.organisation (name, kind) values ('Sample — HR payout other', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uown, 'owner'), (o2, uemp, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, ua, 'accounts'), (o, ub, 'hr_head');
  k := hr._org_key(o);
  insert into hr.employee (org_id, code, full_name, date_of_joining, employment_type, status) values
    (o, 'P1', 'Asha One', '2024-01-01', 'permanent', 'active'), (o, 'P2', 'Bala Two', '2024-01-01', 'permanent', 'active'),
    (o, 'P3', 'Chitra Three', '2024-01-01', 'permanent', 'active'), (o, 'P4', 'Dev Four', '2024-01-01', 'permanent', 'active');
  select id into e1 from hr.employee where org_id = o and code = 'P1'; select id into e2 from hr.employee where org_id = o and code = 'P2';
  select id into e3 from hr.employee where org_id = o and code = 'P3'; select id into e4 from hr.employee where org_id = o and code = 'P4';
  insert into hr.employee_secret (org_id, employee_id, bank_account_enc, ifsc_enc) values
    (o, e1, hr._enc('111122223333', k), hr._enc('SBIN0001234', k)),
    (o, e2, hr._enc('444455556666', k), hr._enc('HDFC0001234', k)),
    (o, e3, hr._enc('12', k), hr._enc('BADIFSC', k));          -- e3 fails the bank check; e4 has no bank details
  insert into hr.payroll_run (org_id, month, status, prepared_by, calculated_by, approved_by, approved_at, employee_count)
    values (o, '2026-10-01', 'approved', uown, uown, ua, now(), 4) returning id into run;
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, basis_days, paid_days, gross_pay, net_pay) values
    (o, run, e1, '2026-10-01', '{"code":"P1","name":"Asha One"}', 31, 31, 31, 31, 50000, 45000),
    (o, run, e2, '2026-10-01', '{"code":"P2","name":"Bala Two"}', 31, 31, 31, 31, 250000, 220000.50),
    (o, run, e3, '2026-10-01', '{"code":"P3","name":"Chitra Three"}', 31, 31, 31, 31, 1, 1000),
    (o, run, e4, '2026-10-01', '{"code":"P4","name":"Dev Four"}', 31, 31, 31, 31, 1, 1000);
  perform set_config('hr.payroll_calc', 'off', true);
  select id into s1 from hr.payslip where run_id = run and employee_id = e1; select id into s2 from hr.payslip where run_id = run and employee_id = e2;

  -- settings: owner or HR Head only; paying needs a connected provider
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.payout_save(%L, 'cashfree', 'test', '{}', '{"client_id":"abcd1234"}', null)$f$, o)) is not true then raise exception 'FAIL accounts saved settings'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.payout_start(%s)$f$, run)) is not true then raise exception 'FAIL start without a provider'; end if;
  if pg_temp.denied(format($f$select hr.payout_save(%L, 'bogus', 'test', '{}', '{}', null)$f$, o)) is not true then raise exception 'FAIL unknown provider accepted'; end if;
  if pg_temp.denied(format($f$select hr.payout_save(%L, 'cashfree', 'live', '{}', '{"client_id":"x"}', 'wrong name')$f$, o)) is not true then raise exception 'FAIL live without confirmation'; end if;
  perform hr.payout_save(o, 'cashfree', 'test', '{"fundsource_id":"FS1"}'::jsonb, '{"client_id":"CFID1234","client_secret":"SECRET9876"}'::jsonb, null);
  j := hr.payout_get(o);
  if j ->> 'provider' <> 'cashfree' or (j -> 'hints' ->> 'client_secret') <> '9876' or j::text like '%SECRET%' then raise exception 'FAIL get shows %', j; end if;
  -- a blank secret keeps the stored one
  perform hr.payout_save(o, 'cashfree', 'test', '{"fundsource_id":"FS1"}'::jsonb, '{"client_id":"","client_secret":""}'::jsonb, null);
  if (hr.payout_get(o) -> 'hints' ->> 'client_secret') <> '9876' then raise exception 'FAIL blank secret wiped the key'; end if;
  reset role;
  cr := hr.payout_svc_creds(o);
  if cr -> 'secrets' ->> 'client_secret' <> 'SECRET9876' then raise exception 'FAIL service creds %', cr; end if;
  -- the service functions are not for logged-in people
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.payout_svc_creds(%L)$f$, o)) is not true then raise exception 'FAIL creds callable by a user'; end if;
  if pg_temp.denied(format($f$select hr.payout_svc_next(%s, 5)$f$, run)) is not true then raise exception 'FAIL svc_next callable by a user'; end if;
  reset role;
  -- another organisation's owner cannot read or change this one
  perform set_config('request.jwt.claims', json_build_object('sub', uemp, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.payout_get(%L)$f$, o)) is not true then raise exception 'FAIL cross-tenant read'; end if;
  if pg_temp.denied(format($f$select hr.payout_start(%s)$f$, run)) is not true then raise exception 'FAIL cross-tenant start'; end if;
  reset role;

  -- the approver (ua, Accounts) may not pay when another eligible person (ub) exists
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.payout_start(%s)$f$, run)) is not true then raise exception 'FAIL approver paid own run'; end if;
  reset role;
  -- the owner (not Accounts or HR Head) cannot pay either
  perform set_config('request.jwt.claims', json_build_object('sub', uown, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.payout_start(%s)$f$, run)) is not true then raise exception 'FAIL owner paid'; end if;
  reset role;

  -- the HR Head pays
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.payout_start(run);
  if (j ->> 'queued')::int <> 2 or jsonb_array_length(j -> 'left_out') <> 2 then raise exception 'FAIL start %', j; end if;
  if (select count(*) from jsonb_array_elements(j -> 'left_out') x where x ->> 'reason' = 'No bank details') <> 1 then raise exception 'FAIL left_out reasons %', j; end if;
  j := hr.payout_start(run);       -- again adds nobody twice
  if (j ->> 'queued')::int <> 0 then raise exception 'FAIL start twice %', j; end if;
  reset role;
  select mode into k from hr.payout where payslip_id = s2;
  if k <> 'RTGS' then raise exception 'FAIL 2,20,000 should be RTGS, got %', k; end if;
  -- the access log has counts, not rupees or bank numbers
  if exists (select 1 from hr.access_event where org_id = o and action = 'pay_started' and (detail::text ~ '2200|45000|1111')) then raise exception 'FAIL log shows amounts'; end if;
  if not exists (select 1 from hr.access_event where org_id = o and action = 'connected' and entity = 'payout_setting') then raise exception 'FAIL connect not logged'; end if;

  -- sending: decrypted details come only through the service function, once
  j := hr.payout_svc_next(run, 10);
  -- the order payouts are created in is not promised (0321 pays by payslip, not by name), so look the first person up rather than expect them first
  if jsonb_array_length(j) <> 2 or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'account' = '111122223333' and x ->> 'ref' = 'ETH' || s1 || 'A1') then raise exception 'FAIL svc_next %', j; end if;
  if jsonb_array_length(hr.payout_svc_next(run, 10)) <> 0 then raise exception 'FAIL claimed twice'; end if;
  select id into pid1 from hr.payout where payslip_id = s1; select id into pid2 from hr.payout where payslip_id = s2;
  -- find from the reference we made; the organisation comes from our row
  if (hr.payout_svc_find('cashfree', 'ETH' || s1 || 'A1', null) ->> 'org')::uuid <> o then raise exception 'FAIL find'; end if;
  if hr.payout_svc_find('payu', 'ETH' || s1 || 'A1', null) <> 'null'::jsonb then raise exception 'FAIL find other provider'; end if;
  -- status moves forward only
  perform hr.payout_svc_record(pid1, 'processing', 'cf1', null, null);
  perform hr.payout_svc_record(pid1, 'queued', null, null, null);
  if (select status from hr.payout where id = pid1) <> 'processing' then raise exception 'FAIL went backwards'; end if;
  perform hr.payout_svc_record(pid1, 'paid', 'cf1', 'UTR1', null);
  perform hr.payout_svc_record(pid1, 'paid', 'cf1', 'UTR1', null);   -- repeat
  perform hr.payout_svc_record(pid1, 'failed', null, null, 'late noise');
  if (select status from hr.payout where id = pid1) <> 'paid' then raise exception 'FAIL paid overwritten'; end if;
  perform hr.payout_svc_record(pid2, 'failed', 'cf2', null, 'Invalid account');
  if (select status from hr.payroll_run where id = run) <> 'approved' then raise exception 'FAIL run paid with a failure'; end if;
  -- retry: a new attempt for the failed one only
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.payout_retry(run) <> 1 then raise exception 'FAIL retry count'; end if;
  if hr.payout_retry(run) <> 0 then raise exception 'FAIL retry twice'; end if;
  j := hr.payout_status(run);
  if (j -> 'counts' ->> 'paid')::int <> 1 or (j -> 'counts' ->> 'queued')::int <> 1 then raise exception 'FAIL status counts %', j; end if;
  reset role;
  j := hr.payout_svc_next(run, 10);
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'ref') <> 'ETH' || s2 || 'A2' then raise exception 'FAIL retry attempt ref %', j; end if;
  select id into pid2 from hr.payout where payslip_id = s2 and attempt = 2;
  j := hr.payout_svc_record(pid2, 'paid', 'cf3', 'UTR2', null);
  if (j ->> 'run_paid')::boolean is not true or (select status from hr.payroll_run where id = run) <> 'paid' then raise exception 'FAIL run not paid when all paid %', j; end if;
  perform hr.payout_svc_record(pid2, 'reversed', null, null, 'Returned by bank');
  if (select status from hr.payout where id = pid2) <> 'reversed' then raise exception 'FAIL reversal'; end if;
  -- disconnect removes the keys
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.payout_disconnect(o);
  reset role;
  if hr.payout_svc_creds(o) is not null or exists (select 1 from vault.secrets where name like 'hr-payout:' || o::text || '%') then raise exception 'FAIL keys left after disconnect'; end if;
  raise notice 'TEST 0307 OK';
end $$;
rollback;
