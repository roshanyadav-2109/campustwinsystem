-- Self-test for 1085 (proof of an offline payment). One rolled-back transaction on the sandbox; raises 'FAIL ...' on a failure.
-- School 14 keeps its fees in CampusTwin; school 345 is switched to Finance inside this transaction.
begin;

create function pg_temp.as_user(u uuid) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'email', (select email from auth.users where id = u),
    'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', json_build_array(json_build_object('method', 'totp')))::text, true);
  perform set_config('app.m_csi', '', true); perform set_config('app.m_mem', '', true);
end $$;
-- runs a statement that must be refused with a message like p_like
create function pg_temp.refused(p_sql text, p_like text, p_what text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like p_like then return; end if;
    raise exception 'FAIL %: refused with "%"', p_what, sqlerrm;
  end;
  raise exception 'FAIL %: was allowed', p_what;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

do $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  office14 uuid := 'b2f123d7-cd73-4377-9578-c2148e35200b'; other uuid := '242db996-d55e-4f7e-be65-5ab0b3f9d80b';
  org14 uuid := '904816c0-1f29-406b-8643-3d6dec22bf3c'; org345 uuid := 'fd052208-b480-4728-841a-e209d52c08d7';
  st14 uuid; s14 bigint := 3736; st345 uuid; s345 bigint := 192541; office14_staff bigint := 317;
  b1 record; b2 record; v_prefix text; v_key text; tok uuid := gen_random_uuid(); p1 bigint; p2 bigint; v_total numeric; v_amt numeric;
  before numeric; after numeric; j jsonb; n int; v_head bigint; v_payer bigint; d1 bigint; d2 bigint; v_file text;
begin
  select m.user_id into st14 from public.person_membership m where m.school_id = 14 and m.student_id = s14 and m.role = 'student' limit 1;
  select m.user_id into st345 from public.person_membership m where m.school_id = 345 and m.student_id = s345 and m.role = 'student' limit 1;
  delete from fees.cash_day where school_id = 14 and staff_id = office14_staff and day = v_today;
  insert into fin.role_grant (org_id, user_id, role) values (org14, office14, 'accountant') on conflict do nothing;

  select i.id, fees.student_part(i.id) bal into b1 from fees.fee_invoice i where i.student_id = s14 and i.status in ('due','part') order by due_date, id limit 1;
  select i.id, fees.student_part(i.id) bal into b2 from fees.fee_invoice i where i.student_id = s14 and i.status in ('due','part') and i.id <> b1.id order by due_date, id limit 1;
  if b1.id is null then raise exception 'SETUP: no open bill'; end if;
  if b2.id is null then
    insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date)
    select 14, s14, academic_year_id, 'Self-test bill', 3000, v_today + 10 from fees.fee_invoice where id = b1.id returning id, 3000 into b2.id, b2.bal;
  end if;
  select case when u.slug is null then 'schools/' || s.slug else 'universities/' || u.slug || '/campuses/' || s.slug end || '/students/' || s14 || '/fee-proof/'
    into v_prefix from public.school s left join public.university u on u.id = s.university_id where s.id = 14;
  v_key := v_prefix || gen_random_uuid() || '.pdf';
  v_total := b1.bal + b2.bal; v_amt := b1.bal + 100;

  set local role authenticated;
  -- ---------------------------------------------------------- the student uploads
  perform pg_temp.as_user(office14);
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s]::bigint[], 100, %L, %L, %L, null, %L, %L)', s14, b1.id, v_today, 'upi', 'ST1085AAA', v_key, gen_random_uuid()),
    'Payment proof cannot be uploaded%', 'office uploading as a student');
  perform pg_temp.as_user(st345);
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s]::bigint[], 100, %L, %L, %L, null, %L, %L)', s14, b1.id, v_today, 'upi', 'ST1085AAA', v_key, gen_random_uuid()),
    'Payment proof cannot be uploaded%', 'a student of another institution');
  perform pg_temp.refused(format('select public.my_fee_proofs(%s)', s14), 'That student could not be found', 'reading another student');
  perform pg_temp.as_user(st14);
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s,%s]::bigint[], %s, %L, %L, %L, null, %L, %L)', s14, b1.id, b2.id, v_total + 1, v_today, 'upi', 'ST1085AAA', v_key, gen_random_uuid()),
    'The amount is more than%', 'more than due');
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s]::bigint[], 100, %L, %L, %L, null, %L, %L)', s14, b1.id, v_today, 'upi', 'ST1085AAA', 'schools/x/students/1/fee-proof/a.pdf', gen_random_uuid()),
    'Attach the proof%', 'a file that is not the student''s own');
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s]::bigint[], 100, %L, %L, %L, null, %L, %L)', s14, b1.id, v_today + 1, 'upi', 'ST1085AAA', v_key, gen_random_uuid()),
    'Enter the date%', 'a future date');
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s]::bigint[], 100, %L, %L, %L, null, %L, %L)', s14, b1.id, v_today, 'cheque', '000123', v_key, gen_random_uuid()),
    'Enter the bank name', 'a cheque without its bank');
  p1 := public.submit_fee_proof(s14, array[b1.id, b2.id], v_amt, v_today, 'upi', 'ST1085 AAA-1', null, v_key, tok);
  if public.submit_fee_proof(s14, array[b1.id, b2.id], v_amt, v_today, 'upi', 'ST1085 AAA-1', null, v_key, tok) <> p1 then raise exception 'FAIL double press made two'; end if;
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s]::bigint[], 100, %L, %L, %L, null, %L, %L)', s14, b1.id, v_today, 'upi', 'OTHER123456', v_prefix || gen_random_uuid() || '.pdf', gen_random_uuid()),
    '%already waiting', 'a second proof on a waiting due');
  if (public.my_fee_proofs(s14) -> 'rows' -> 0 ->> 'status') <> 'waiting' then raise exception 'FAIL not waiting'; end if;
  if public.my_fee_proof_file(p1) <> v_key then raise exception 'FAIL own file'; end if;
  perform pg_temp.refused('select count(*) from fees.payment_proof', 'permission denied%', 'reading the table directly');

  -- ---------------------------------------------------------- the wrong people
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, %s)', org14, p1, v_amt), 'You cannot approve%', 'the student approving');
  perform pg_temp.refused(format('select fin.proof_list(%L)', org14), 'You cannot see%', 'the student listing');
  perform pg_temp.refused(format('select fin.proof_refuse(%L, %s, %L)', org14, p1, 'no'), 'You cannot refuse%', 'the student refusing');
  perform pg_temp.as_user(other);
  perform pg_temp.refused(format('select fin.proof_list(%L)', org14), 'You cannot see%', 'another institution listing');
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, %s)', org14, p1, v_amt), 'You cannot approve%', 'another institution approving');
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, %s)', org345, p1, v_amt), 'You cannot approve%', 'approving under other books');
  if fin.proof_file(org345, p1) is not null or public.my_fee_proof_file(p1) is not null then raise exception 'FAIL file leaked'; end if;
  reset role; if not fees.proof_waiting('ct', b1.id) then raise exception 'FAIL late fee not held'; end if;
  select sum(paid_amount) into before from fees.fee_invoice where id in (b1.id, b2.id); set local role authenticated;

  -- ---------------------------------------------------------- approve: once, with the right amount
  perform pg_temp.as_user(office14);
  if not (fin.proof_list(org14) @> jsonb_build_array(jsonb_build_object('id', p1, 'can_decide', true))) then raise exception 'FAIL not listed %', fin.proof_list(org14); end if;
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, %s)', org14, p1, v_amt - 1), 'The amount entered is not%', 'a wrong amount');
  j := fin.proof_approve(org14, p1, v_amt);
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, %s)', org14, p1, v_amt), 'This proof has already been checked', 'approving twice');
  perform pg_temp.refused(format('select fin.proof_refuse(%L, %s, %L)', org14, p1, 'late'), 'This proof has already been checked', 'refusing an approved one');
  reset role;
  select sum(paid_amount) into after from fees.fee_invoice where id in (b1.id, b2.id);
  if after - before <> v_amt then raise exception 'FAIL bills moved by %, not %', after - before, v_amt; end if;
  select count(*), sum(amount) into n, after from fees.fee_payment where group_id = (j ->> 'receipt_id')::bigint;
  if n <> 2 or after <> v_amt then raise exception 'FAIL receipt lines % %', n, after; end if;
  if (select amount from fees.receipt_group where id = (j ->> 'receipt_id')::bigint) <> v_amt then raise exception 'FAIL receipt total'; end if;
  if (select status from fees.fee_invoice where id = b1.id) <> 'paid' then raise exception 'FAIL oldest not paid first'; end if;
  set local role authenticated;
  perform pg_temp.as_user(st14);
  j := public.my_fee_proofs(s14) -> 'rows' -> 0;
  if j ->> 'status' <> 'approved' or j ->> 'receipt_no' not like 'RC-%' then raise exception 'FAIL payer view %', j; end if;
  perform pg_temp.refused(format('select public.withdraw_fee_proof(%s)', p1), 'This proof has already been checked%', 'taking back an approved one');
  perform pg_temp.refused(format('select public.submit_fee_proof(%s, array[%s]::bigint[], 100, %L, %L, %L, null, %L, %L)', s14, b2.id, v_today, 'bank', 'st1085-aaa 1', v_prefix || gen_random_uuid() || '.jpg', gen_random_uuid()),
    'This reference number has already been used', 'the same reference again');

  -- ---------------------------------------------------------- paid meanwhile, then refused with a reason
  p2 := public.submit_fee_proof(s14, array[b2.id], b2.bal - 100, v_today, 'cheque', '000555', 'State Bank', v_prefix || gen_random_uuid() || '.png', gen_random_uuid());
  perform pg_temp.as_user(office14);
  perform public.fee_pay_bills(s14, b2.bal - 100, 'cash', v_today, null, null, jsonb_build_array(jsonb_build_object('invoice_id', b2.id, 'amount', b2.bal - 100)));
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, %s)', org14, p2, b2.bal - 100), 'Some of these dues were paid meanwhile%', 'dues paid meanwhile');
  perform pg_temp.refused(format('select fin.proof_refuse(%L, %s, %L)', org14, p2, ''), 'Write why%', 'refusing without a reason');
  perform fin.proof_refuse(org14, p2, 'Already paid at the counter');
  perform pg_temp.as_user(st14);
  if (select e ->> 'reason' from jsonb_array_elements(public.my_fee_proofs(s14) -> 'rows') e where (e ->> 'id')::bigint = p2) <> 'Already paid at the counter' then
    raise exception 'FAIL reason not shown'; end if;

  -- ---------------------------------------------------------- the same where Finance keeps the fees
  reset role;
  insert into fees.cutover (school_id, source, org_id, switched_at) values (345, 'fin', org345, now())
    on conflict (school_id) do update set source = 'fin', org_id = org345, switched_at = now();
  perform set_config('fin.wok', org345::text, true);
  select id into v_payer from fin.payer where org_id = org345 and campus_student_id = s345;
  insert into fin.fee_head (org_id, name, kind, account_id) values (org345, 'Self-test head', 'fee', (select id from fin.account where org_id = org345 and code = '4100')) returning id into v_head;
  insert into fin.fee_demand (org_id, payer_id, label, demand_date, due_date, gross) values (org345, v_payer, 'Self-test term 1', v_today - 20, v_today - 5, 4000.50) returning id into d1;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross) values (org345, d1, v_payer, v_head, v_today - 5, 4000.50);
  insert into fin.fee_demand (org_id, payer_id, label, demand_date, due_date, gross) values (org345, v_payer, 'Self-test term 2', v_today - 20, v_today + 30, 2500) returning id into d2;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross) values (org345, d2, v_payer, v_head, v_today + 30, 2500);
  delete from fin.fee_day_close where org_id = org345 and cashier_id = other and day = v_today;
  select case when u.slug is null then 'schools/' || s.slug else 'universities/' || u.slug || '/campuses/' || s.slug end || '/students/' || s345 || '/fee-proof/'
    into v_prefix from public.school s left join public.university u on u.id = s.university_id where s.id = 345;
  set local role authenticated;
  perform pg_temp.as_user(st345);
  p1 := public.submit_fee_proof(s345, (select array[coalesce((public.my_fee_ledger(s345) -> 'invoices' -> 0 ->> 'id')::bigint, 0)]), 2000, v_today, 'bank', 'NEFT1085XYZ', null,
          v_prefix || gen_random_uuid() || '.pdf', gen_random_uuid());
  perform pg_temp.as_user(office14);
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, 2000)', org345, p1), 'You cannot approve%', 'another institution approving (Finance books)');
  perform pg_temp.as_user(other);
  j := fin.proof_approve(org345, p1, 2000);
  perform pg_temp.refused(format('select fin.proof_approve(%L, %s, 2000)', org345, p1), 'This proof has already been checked', 'approving twice (Finance books)');
  reset role;
  if (select amount from fin.fee_receipt where id = (j ->> 'receipt_id')::bigint) <> 2000
     or (select sum(amount) from fin.fee_receipt_alloc where receipt_id = (j ->> 'receipt_id')::bigint) <> 2000
     or (select sum(paid) from fin.fee_demand where id in (d1, d2)) <> 2000 then raise exception 'FAIL Finance totals'; end if;
  if (select count(*) from fin.fee_receipt where org_id = org345 and reference = 'NEFT1085XYZ') <> 1 then raise exception 'FAIL two receipts'; end if;
  raise notice '1085 passed';
end $$;

rollback;
