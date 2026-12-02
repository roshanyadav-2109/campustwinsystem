-- Self-test for 0641 (bill guards, waivers with approval, concessions with approval applied to raised bills).
-- Sample institution Meridian (school 11). Rolled-back dry run; raises on failure.
do $$
declare v_school bigint := 11; v_off uuid; v_pri uuid; v_inv fees.fee_invoice; v_paidinv fees.fee_invoice; j jsonb; v_ok boolean; v_amt numeric;
  v_type bigint; v_appr bigint; v_n int; v_stu bigint;
begin
  select p.id into v_off from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'office' order by s.id limit 1;
  select p.id into v_pri from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'principal' limit 1;
  select * into v_inv from fees.fee_invoice i where school_id = v_school and status = 'due' and paid_amount = 0
    and exists (select 1 from fees.fee_invoice_line l where l.invoice_id = i.id and l.kind = 'charge') order by id limit 1;
  select * into v_paidinv from fees.fee_invoice i where school_id = v_school and status = 'paid' and created_at < now() - interval '1 day'
    and academic_year_id = v_inv.academic_year_id and exists (select 1 from fees.fee_invoice_line l where l.invoice_id = i.id and l.kind = 'charge') order by id limit 1;
  if v_off is null or v_pri is null or v_inv.id is null or v_paidinv.id is null then raise exception 'FAIL setup'; end if;
  -- make both instalment bills (no sample institution has instalments yet)
  insert into fees.fee_instalment (school_id, academic_year_id, seq, name, due_date, share_pct)
  values (v_school, v_inv.academic_year_id, 24, 'QA term', v_inv.due_date, 100) returning id into v_n;
  update fees.fee_invoice set instalment_id = v_n where id in (v_inv.id, v_paidinv.id);

  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- 1. raw edits of a bill are refused; title and due date may change
  v_ok := false;
  begin update fees.fee_invoice set paid_amount = amount, status = 'paid' where id = v_inv.id; exception when others then v_ok := sqlerrm like '%lines and receipts%'; end;
  if not v_ok then raise exception 'FAIL marked paid by hand'; end if;
  update fees.fee_invoice set due_date = due_date + 1 where id = v_inv.id;
  -- an old bill cannot be deleted; a paid bill cannot be cancelled
  v_ok := false;
  begin delete from fees.fee_invoice where id = v_inv.id; exception when others then v_ok := sqlerrm like '%cannot be deleted%'; end;
  if not v_ok and exists (select 1 from fees.fee_invoice where id = v_inv.id) is false then raise exception 'FAIL old bill deleted'; end if;
  v_ok := false;
  begin update fees.fee_invoice set status = 'cancelled', paid_amount = 0 where id = v_paidinv.id; exception when others then v_ok := sqlerrm like '%Refund the amount%'; end;
  if not v_ok then raise exception 'FAIL paid bill cancelled'; end if;
  -- lines cannot be edited or added to an old bill
  v_ok := false;
  begin update fees.fee_invoice_line set amount = 1 where invoice_id = v_inv.id; exception when others then v_ok := sqlerrm like '%cannot be changed%'; end;
  if not v_ok then raise exception 'FAIL line edited'; end if;
  v_ok := false;
  begin insert into fees.fee_invoice_line (invoice_id, amount, kind, label) values (v_inv.id, 5, 'concession', 'x'); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL concession line added by hand'; end if;
  -- a concession cannot be switched on straight
  select id into v_type from fees.fee_concession_type where school_id = v_school and active and auto_rule is null order by id limit 1;
  if v_type is null then
    execute 'reset role';
    insert into fees.fee_concession_type (school_id, name, kind, value) values (v_school, 'QA merit', 'percent', 10) returning id into v_type;
    execute 'set local role authenticated';
  end if;
  v_ok := false;
  begin insert into fees.student_concession (school_id, student_id, concession_type_id, academic_year_id, status)
        values (v_school, v_inv.student_id, v_type, v_inv.academic_year_id, 'active');
  exception when others then v_ok := sqlerrm like '%needs approval%'; end;
  if not v_ok then raise exception 'FAIL concession without approval'; end if;
  execute 'reset role';

  -- 2. small waiver on the spot; large waiver waits; principal approves
  j := public.fee_waive(v_inv.id, 100, 'Hardship');
  if j ? 'pending' then raise exception 'FAIL small waiver held'; end if;
  if (select amount from fees.fee_invoice where id = v_inv.id) <> v_inv.amount - 100 then raise exception 'FAIL waiver amount'; end if;
  j := public.fee_waive(v_inv.id, 1000, 'Death of a parent');
  v_appr := (j ->> 'pending')::bigint;
  if v_appr is null then raise exception 'FAIL large waiver not held'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  perform public.fee_decide_approval(v_appr, true, null);
  if (select amount from fees.fee_invoice where id = v_inv.id) <> v_inv.amount - 1100 then raise exception 'FAIL approved waiver'; end if;

  -- 3. late fee waiver (small: on the spot)
  perform set_config('fees.internal', '1', true);
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (v_inv.id, 200, 'late_fee', 'Late fee', v_school);
  perform set_config('fees.internal', '', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  j := public.fee_waive_late(v_inv.id, 'Bank strike');
  if j ? 'pending' or exists (select 1 from fees.fee_invoice_line where invoice_id = v_inv.id and kind = 'late_fee' and not waived) then raise exception 'FAIL late waiver'; end if;

  -- 4. concession: office asks, principal approves, raised bills of the year get it (paid bill → credit)
  v_stu := v_paidinv.student_id;
  perform set_config('request.jwt.claims', '', true);
  delete from fees.student_concession where student_id = v_stu and concession_type_id = v_type;
  update fees.fee_concession_type set kind = 'percent', value = 10, head_ids = null, active = true where id = v_type;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  j := public.fee_grant_concession(v_stu, v_type, 'Merit list', true);
  v_appr := (j ->> 'pending')::bigint;
  if v_appr is null then raise exception 'FAIL concession not held %', j; end if;
  if (select status from fees.student_concession where student_id = v_stu and concession_type_id = v_type) <> 'pending' then raise exception 'FAIL pending row'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  j := public.fee_decide_approval(v_appr, true, null);
  if coalesce((j ->> 'bills_reduced')::int, 0) < 1 then raise exception 'FAIL raised bills not reduced %', j; end if;
  if public.fee_student_credit(v_stu) <= 0 then raise exception 'FAIL paid bill reduction not credit'; end if;
  -- applying again adds nothing (once per bill)
  if fees._apply_concession_raised((select id from fees.student_concession where student_id = v_stu and concession_type_id = v_type)) <> 0 then raise exception 'FAIL double concession'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0641 OK';
end $$;
