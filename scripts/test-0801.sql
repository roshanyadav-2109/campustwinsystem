-- Self-test for 0801 (one payment over several bills). Rolled back by scripts/dry-run.py; raises 'FAIL ...' on a failure.
-- Runs as the Westbridge North office login, so fees.payment_guard runs exactly as at the counter, then dispatches the
-- Finance link events inside the transaction and proves the fee reconciliation (0679/0696) still matches.
do $$
declare
  v_acc uuid; v_f uuid[]; r0 jsonb; r1 jsonb; v_s bigint; v_other bigint; b1 record; b2 record; v_other_inv bigint;
  ja jsonb; jb jsonb; v_today date := (now() at time zone 'Asia/Kolkata')::date; n int; v text; v_charge int; n0 int;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select array_agg(x) into v_f from core.account_orgs(v_acc, 'finance') x;
  perform core.link_dispatch(1000);   -- anything already waiting, so the baseline is settled
  r0 := fin.mgmt_summary(v_f, true) -> 'fee_recon';

  -- a student with two open bills, and an open bill of someone else
  select i.student_id into v_s from fees.fee_invoice i where i.school_id = 14 and i.status in ('due', 'part')
   group by i.student_id having count(*) >= 2 order by i.student_id limit 1;
  if v_s is null then raise exception 'SETUP: no student with two open bills'; end if;
  select id, round(amount - paid_amount, 2) bal, due_date into b1 from fees.fee_invoice where student_id = v_s and status in ('due', 'part') order by due_date, id limit 1;
  select id, round(amount - paid_amount, 2) bal, due_date into b2 from fees.fee_invoice where student_id = v_s and status in ('due', 'part') order by due_date, id offset 1 limit 1;
  if b1.bal < 1000 or b2.bal < 1500 then raise exception 'SETUP: bills too small % %', b1.bal, b2.bal; end if;
  select id, student_id into v_other_inv, v_other from fees.fee_invoice where school_id = 14 and status in ('due', 'part') and student_id <> v_s order by id limit 1;
  select count(*) into n0 from fees.fee_invoice_line l where l.invoice_id in (b1.id, b2.id) and l.label like 'Cheque bounce charge%';
  delete from fees.cash_day where school_id = 14 and staff_id = 317 and day = v_today;   -- the counter day must be open for the test

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', 'b2f123d7-cd73-4377-9578-c2148e35200b', 'role', 'authenticated', 'email', 'office@westbridge.kv.demo')::text, true);

  -- 1. the default split: oldest due first, by due date then bill
  select string_agg(s.invoice_id || ':' || s.amount, ',' order by s.due_date, s.invoice_id) into v
    from public.fee_split_oldest_first(v_s, b1.bal + 1000) s;
  if v <> b1.id || ':' || b1.bal || ',' || b2.id || ':1000.00' then raise exception 'FAIL split %', v; end if;

  -- 2. refusals: more than the total due, a split that does not add up, someone else's bill, a bill twice
  begin perform public.fee_pay_bills(v_s, b1.bal + b2.bal + 1, 'cash', v_today); raise exception 'FAIL overpayment taken';
  exception when others then if sqlerrm like 'FAIL%' or sqlerrm not like 'This is more than the total due%' then raise; end if; end;
  begin perform public.fee_pay_bills(v_s, 2000, 'cash', v_today, null, null, jsonb_build_array(jsonb_build_object('invoice_id', b1.id, 'amount', 1500)));
    raise exception 'FAIL wrong sum taken';
  exception when others then if sqlerrm like 'FAIL%' or sqlerrm not like 'The split adds up%' then raise; end if; end;
  begin perform public.fee_pay_bills(v_s, 2000, 'cash', v_today, null, null, jsonb_build_array(jsonb_build_object('invoice_id', b1.id, 'amount', 1000), jsonb_build_object('invoice_id', v_other_inv, 'amount', 1000)));
    raise exception 'FAIL other student bill taken';
  exception when others then if sqlerrm like 'FAIL%' or sqlerrm not like 'A bill in the split is not%' then raise; end if; end;
  begin perform public.fee_pay_bills(v_s, 2000, 'cash', v_today, null, null, jsonb_build_array(jsonb_build_object('invoice_id', b1.id, 'amount', 1000), jsonb_build_object('invoice_id', b1.id, 'amount', 1000)));
    raise exception 'FAIL duplicate taken';
  exception when others then if sqlerrm like 'FAIL%' or sqlerrm not like 'A bill is listed twice%' then raise; end if; end;

  -- 6. cash with an edited split (not oldest first): what the cashier changed is what is saved
  jb := public.fee_pay_bills(v_s, 1500, 'cash', v_today, null, null,
          jsonb_build_array(jsonb_build_object('invoice_id', b1.id, 'amount', 500), jsonb_build_object('invoice_id', b2.id, 'amount', 1000)));
  if (select string_agg(p.invoice_id || ':' || p.amount, ',' order by p.due) from (select x.invoice_id, x.amount, i.due_date due from fees.fee_payment x join fees.fee_invoice i on i.id = x.invoice_id where x.group_id = (jb ->> 'group_id')::bigint) p)
     <> b1.id || ':500.00,' || b2.id || ':1000.00' then raise exception 'FAIL edited split not kept'; end if;

  -- 3. a cheque over both bills (default split): one combined number, one R- row per bill, settled through the guard
  ja := public.fee_pay_bills(v_s, b1.bal - 500 + 200, 'cheque', v_today, 'CHQ 0801', 'test 0801', null);
  if ja ->> 'receipt_no' not like 'RC-%' or jsonb_array_length(ja -> 'lines') <> 2 then raise exception 'FAIL combined %', ja; end if;
  if (ja -> 'lines' -> 0 ->> 'receipt_no') not like 'R-%' or (ja -> 'lines' -> 0 ->> 'receipt_no') = (ja -> 'lines' -> 1 ->> 'receipt_no') then
    raise exception 'FAIL line receipts %', ja -> 'lines'; end if;
  select count(*) into n from fees.fee_payment p where p.group_id = (ja ->> 'group_id')::bigint and p.received_by = 317 and p.cheque_status = 'received';
  if n <> 2 then raise exception 'FAIL guard did not run on both lines (%)', n; end if;
  if (select status from fees.fee_invoice where id = b1.id) <> 'paid' or (select status from fees.fee_invoice where id = b2.id) <> 'part' then
    raise exception 'FAIL bills not settled'; end if;
  -- the family can read its own combined receipt; it is in the office's list too
  if not exists (select 1 from fees.receipt_group g where g.id = (ja ->> 'group_id')::bigint) then raise exception 'FAIL office cannot read the group'; end if;

  -- 4. a forged line cannot join that combined receipt (another student's bill)
  begin
    insert into fees.fee_payment (invoice_id, amount, paid_on, mode, group_id) values (v_other_inv, 1, v_today, 'cheque', (ja ->> 'group_id')::bigint);
    raise exception 'FAIL forged line joined';
  exception when others then if sqlerrm like 'FAIL%' or sqlerrm not like 'This line does not belong%' then raise; end if; end;

  -- 7. the Finance link: run the dispatcher here (as the cron does: no signed-in user), then the reconciliation must still match
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  perform core.link_dispatch(1000);
  perform core.link_dispatch(1000);
  select count(*) into n from core.link_event e where e.status <> 'done' and e.kind like 'fee.%'
     and e.created_at >= now() - interval '1 minute';
  if n <> 0 then raise exception 'FAIL % fee link events not done: %', n, (select string_agg(e.kind || '/' || e.status || '/' || e.attempts || '/' || coalesce(e.last_error, '-') || '/' || e.next_try, ' | ') from core.link_event e where e.status <> 'done' and e.kind like 'fee.%' and e.created_at >= now() - interval '1 minute'); end if;
  select count(*) into n from fees.fee_payment p
   where p.student_id = v_s and p.paid_on = v_today and p.created_at >= now() - interval '1 minute' and p.kind = 'payment'   -- reversals post against the original receipt
     and not exists (select 1 from core.link_fin_voucher l where l.source_kind = 'fee_payment' and l.source_id = p.id::text);
  if n <> 0 then raise exception 'FAIL % new receipts did not reach Finance: %', n, (select string_agg(p.kind || '/' || p.id, ',') from fees.fee_payment p where p.student_id = v_s and p.paid_on = v_today and p.created_at >= now() - interval '1 minute' and not exists (select 1 from core.link_fin_voucher l where l.source_kind = 'fee_payment' and l.source_id = p.id::text)); end if;
  r1 := fin.mgmt_summary(v_f, true) -> 'fee_recon';
  if (r1 ->> 'days_off')::int <> 0 or (r1 ->> 'invoices_missing')::int > (r0 ->> 'invoices_missing')::int
     or (r1 ->> 'invoice_gap')::numeric > (r0 ->> 'invoice_gap')::numeric or (r1 ->> 'difference')::numeric <> 0 then
    raise exception 'FAIL reconciliation before % after %', r0 - 'invoice_campuses', r1 - 'invoice_campuses';
  end if;
  -- 8. after the reconciliation check (a bounce reversal over Finance's approval limit waits as a draft, by design):
  -- the cheque bounces: every line of the combined receipt is reversed, the charge is added once
  perform set_config('request.jwt.claims', json_build_object('sub', 'b2f123d7-cd73-4377-9578-c2148e35200b', 'role', 'authenticated', 'email', 'office@westbridge.kv.demo')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.fee_cheque_bounce_group((ja -> 'lines' -> 1 ->> 'payment_id')::bigint, 'Test 0801 bounce', 250);
  select count(*) into n from fees.fee_payment p where p.group_id = (ja ->> 'group_id')::bigint and p.status = 'bounced';
  if n <> 2 then raise exception 'FAIL bounce reversed % lines', n; end if;
  perform set_config('role', 'postgres', true);
  select count(*) into v_charge from fees.fee_invoice_line l where l.invoice_id in (b1.id, b2.id) and l.label like 'Cheque bounce charge%';
  if v_charge <> n0 + 1 then raise exception 'FAIL bounce charge added % times', v_charge; end if;
  raise notice 'TEST 0801 OK % %', ja ->> 'receipt_no', r1 - 'invoice_campuses';
end $$;
