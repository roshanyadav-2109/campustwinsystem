-- Self-test for 0640 (append-only receipts, refunds with approval, receipt cancel, cheque bounce/clear, credit,
-- FY receipt numbers). Sample institution Meridian (school 11). Rolled-back dry run; raises on failure.
do $$
declare v_school bigint := 11; v_off uuid; v_off2 uuid; v_pri uuid; v_inv record; v_inv2 record; j jsonb; v_pay bigint; v_no text;
  v_n int; v_paid numeric; v_ok boolean; v_appr bigint; v_net numeric;
begin
  select p.id into v_off from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'office' order by s.id limit 1;
  select p.id into v_off2 from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'office' order by s.id offset 1 limit 1;
  select p.id into v_pri from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'principal' limit 1;
  if v_off is null or v_pri is null then raise exception 'FAIL setup: users'; end if;
  -- two open bills of one student with nothing paid
  select i.* into v_inv from fees.fee_invoice i where i.school_id = v_school and i.status = 'due' and i.amount >= 1000 and i.paid_amount = 0 order by i.id limit 1;
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status)
  values (v_school, v_inv.student_id, v_inv.section_id, v_inv.academic_year_id, 'QA second bill', 0, 0, v_inv.due_date, 'due') returning * into v_inv2;
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (v_inv2.id, 5000, 'other', 'QA', v_school);
  if v_inv.id is null or v_inv2.id is null then raise exception 'FAIL setup: invoices'; end if;

  -- 1. office records a cash payment straight from the screen (direct insert as the signed-in user)
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into fees.fee_payment (invoice_id, amount, paid_on, mode) values (v_inv.id, 600, (now() at time zone 'Asia/Kolkata')::date, 'cash')
  returning id, receipt_no into v_pay, v_no;
  if v_no !~ '^R-20[0-9]{2}-[0-9]{2}-[0-9]{6}$' then raise exception 'FAIL FY receipt number %', v_no; end if;
  -- more than the balance is refused
  v_ok := false;
  begin insert into fees.fee_payment (invoice_id, amount, paid_on, mode) values (v_inv.id, v_inv.amount, (now() at time zone 'Asia/Kolkata')::date, 'cash');
  exception when others then v_ok := sqlerrm like '%more than the balance%'; end;
  if not v_ok then raise exception 'FAIL overpayment not refused'; end if;
  -- backdated 30 days by office: refused
  v_ok := false;
  begin insert into fees.fee_payment (invoice_id, amount, paid_on, mode, note) values (v_inv.id, 1, (now() at time zone 'Asia/Kolkata')::date - 30, 'cash', 'x');
  exception when others then v_ok := sqlerrm like '%principal or the finance head%'; end;
  if not v_ok then raise exception 'FAIL backdate not refused'; end if;
  -- a refund row straight in: refused
  v_ok := false;
  begin insert into fees.fee_payment (invoice_id, amount, paid_on, mode, is_refund) values (v_inv.id, 1, (now() at time zone 'Asia/Kolkata')::date, 'cash', true);
  exception when others then v_ok := sqlerrm like '%own steps%'; end;
  if not v_ok then raise exception 'FAIL direct refund not refused'; end if;
  -- delete and edit: refused; note edit: allowed
  v_ok := false;
  begin delete from fees.fee_payment where id = v_pay; exception when others then v_ok := sqlerrm like '%cannot be deleted%'; end;
  if not v_ok then
    -- with the delete policy gone RLS may simply hide the row: it must still be there
    if not exists (select 1 from fees.fee_payment where id = v_pay) then raise exception 'FAIL receipt deleted'; end if;
  end if;
  v_ok := false;
  begin update fees.fee_payment set amount = 1 where id = v_pay; exception when others then v_ok := sqlerrm like '%cannot be changed%'; end;
  if not v_ok then raise exception 'FAIL receipt edit not refused'; end if;
  update fees.fee_payment set note = 'counter 2' where id = v_pay;
  execute 'reset role';
  if (select received_by from fees.fee_payment where id = v_pay) is distinct from (select staff_id from public.profile where id = v_off) then raise exception 'FAIL received_by'; end if;
  if (select paid_amount from fees.fee_invoice where id = v_inv.id) <> 600 then raise exception 'FAIL settle'; end if;

  -- 2. refund by office needs approval; office cannot approve; principal approves; payee recorded; RF series
  j := public.fee_refund(v_inv.id, 100, 'cash', null, null, 'Parent of the student', 'Excess paid');
  v_appr := (j ->> 'pending')::bigint;
  if v_appr is null then raise exception 'FAIL refund not held for approval %', j; end if;
  v_ok := false;
  begin perform public.fee_decide_approval(v_appr, true, null); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL office approved'; end if;
  begin j := public.fee_refund(v_inv.id, 700, 'cash', null, null, 'Parent', 'Too much'); raise exception 'FAIL refund above paid accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  j := public.fee_decide_approval(v_appr, true, 'ok');
  if (j ->> 'receipt_no') !~ '^RF-' then raise exception 'FAIL refund receipt %', j; end if;
  if (select payee from fees.fee_payment where id = (j ->> 'payment_id')::bigint) is null then raise exception 'FAIL payee'; end if;
  if (select paid_amount from fees.fee_invoice where id = v_inv.id) <> 500 then raise exception 'FAIL refund settle'; end if;
  if (select status from fees.fee_approval where id = v_appr) <> 'done' then raise exception 'FAIL approval status'; end if;
  -- the principal is not the cashier
  begin j := public.fee_refund(v_inv.id, 50, 'upi', null, 'UTR1', 'Parent', 'Bus not used'); raise exception 'FAIL principal refunded';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- institution switched refund approval off: office refunds on the spot
  insert into fees.fee_settings (school_id, refund_approval) values (v_school, false);
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  j := public.fee_refund(v_inv.id, 50, 'upi', null, 'UTR1', 'Parent', 'Bus not used');
  if j ? 'pending' then raise exception 'FAIL setting ignored'; end if;
  delete from fees.fee_settings where school_id = v_school;

  -- 3. cancel receipt: office asks, principal approves; receipt kept as cancelled; bill reopens
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode) values (v_school, v_inv2.id, 200, (now() at time zone 'Asia/Kolkata')::date, 'cash') returning id into v_pay;
  j := public.fee_cancel_receipt(v_pay, 'Wrong student');
  v_appr := (j ->> 'pending')::bigint;
  if v_appr is null then raise exception 'FAIL cancel not held %', j; end if;
  begin j := public.fee_cancel_receipt(v_pay, 'Again'); raise exception 'FAIL duplicate request';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  perform public.fee_decide_approval(v_appr, true, null);
  if (select status from fees.fee_payment where id = v_pay) <> 'cancelled' then raise exception 'FAIL not marked cancelled'; end if;
  if (select paid_amount from fees.fee_invoice where id = v_inv2.id) <> 0 then raise exception 'FAIL cancel settle'; end if;
  if not exists (select 1 from fees.fee_payment where reversal_of = v_pay and kind = 'cancel' and is_refund) then raise exception 'FAIL reversal row'; end if;

  -- 4. cheque: received → bounce with charge (no approval); another cheque → cleared
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference) values (v_school, v_inv2.id, 300, (now() at time zone 'Asia/Kolkata')::date, 'cheque', 'CHQ 1') returning id into v_pay;
  if (select cheque_status from fees.fee_payment where id = v_pay) <> 'received' then raise exception 'FAIL cheque status'; end if;
  v_paid := (select amount from fees.fee_invoice where id = v_inv2.id);
  j := public.fee_cheque_bounce(v_pay, 'Insufficient funds', 250);
  if (select status || cheque_status from fees.fee_payment where id = v_pay) <> 'bouncedbounced' then raise exception 'FAIL bounce marks'; end if;
  if (select amount from fees.fee_invoice where id = v_inv2.id) <> v_paid + 250 then raise exception 'FAIL bounce charge'; end if;
  if (select paid_amount from fees.fee_invoice where id = v_inv2.id) <> 0 then raise exception 'FAIL bounce settle'; end if;
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference) values (v_school, v_inv2.id, 100, (now() at time zone 'Asia/Kolkata')::date, 'dd', 'DD 9') returning id into v_pay;
  perform public.fee_cheque_cleared(v_pay, null);
  if (select cheque_status from fees.fee_payment where id = v_pay) <> 'cleared' then raise exception 'FAIL cleared'; end if;
  begin perform public.fee_cheque_bounce(v_pay, 'Late return', 0); raise exception 'FAIL bounced a cleared cheque';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 5. student credit: bill 1 overpaid after its amount drops → credit moves to bill 2 as a pair, no cash
  perform set_config('request.jwt.claims', '', true);
  perform set_config('fees.internal', '1', true);
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id)
  values (v_inv.id, greatest(v_inv.amount - 400, 0), 'concession', 'QA later concession', v_school);
  perform set_config('fees.internal', '', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  v_net := public.fee_student_credit(v_inv.student_id);
  if v_net < 50 then raise exception 'FAIL credit not seen %', v_net; end if;
  v_paid := public.fee_apply_credit(v_inv.student_id);
  if v_paid <= 0 or public.fee_student_credit(v_inv.student_id) <> v_net - v_paid then raise exception 'FAIL credit move % %', v_net, v_paid; end if;
  select count(*) into v_n from fees.fee_payment where student_id = v_inv.student_id and mode = 'credit';
  if v_n <> 2 then raise exception 'FAIL credit pair %', v_n; end if;

  -- 6. calendar series setting: principal only
  begin perform public.fee_save_settings('{"receipt_series":"calendar"}'); raise exception 'FAIL office changed settings';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0640 OK';
end $$;
