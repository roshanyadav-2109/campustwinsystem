-- Self-test for 0647 (sponsor share: no late fee, no block; rejected = owed again; student reminders). Meridian (11). Rolled back.
do $$
declare v_off uuid; i fees.fee_invoice; v_sp bigint; v_bal numeric; v_n int;
begin
  select p.id into v_off from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = 11 and s.role = 'office' order by s.id limit 1;
  select f.* into i from fees.fee_invoice f join public.student s on s.id = f.student_id and s.status = 'active'
   where f.school_id = 11 and f.status = 'due' order by f.id limit 1;
  if v_off is null or i.id is null then raise exception 'FAIL setup'; end if;
  update fees.fee_invoice set status = 'cancelled' where student_id = i.student_id and id <> i.id and status in ('due', 'part');
  update fees.fee_invoice set due_date = (now() at time zone 'Asia/Kolkata')::date - 7 where id = i.id;
  delete from fees.fee_invoice_line where invoice_id = i.id and kind = 'late_fee';
  insert into fees.fee_late_rule (school_id, enabled, grace_days, kind, amount) values (11, true, 0, 'once', 100)
  on conflict (school_id) do update set enabled = true, grace_days = 0, kind = 'once', amount = 100, applies_from = null;
  select amount - paid_amount into v_bal from fees.fee_invoice where id = i.id;

  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  begin perform public.fee_sponsor_save(i.id, 'State post-matric scholarship', 'Post-matric', v_bal + 1, null, null); raise exception 'FAIL more than due accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  v_sp := public.fee_sponsor_save(i.id, 'State post-matric scholarship', 'Post-matric', v_bal, 'NSP/123', null);
  perform set_config('request.jwt.claims', '', true);
  if public.overdue_fees(i.student_id, (now() at time zone 'Asia/Kolkata')::date) <> 0 then raise exception 'FAIL sponsor part still blocks'; end if;
  perform public.apply_late_fees(11);
  if exists (select 1 from fees.fee_invoice_line where invoice_id = i.id and kind = 'late_fee') then raise exception 'FAIL late fee on the sponsor part'; end if;
  -- reminders: the student part is zero, so nothing for this student
  perform public.queue_fee_due_reminders();
  -- the claim is rejected: the student owes it again
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  begin perform public.fee_sponsor_status(v_sp, 'rejected', null, null); raise exception 'FAIL rejection without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.fee_sponsor_status(v_sp, 'rejected', null, 'Income certificate missing');
  perform set_config('request.jwt.claims', '', true);
  if public.overdue_fees(i.student_id, (now() at time zone 'Asia/Kolkata')::date) < v_bal then raise exception 'FAIL rejected share not owed'; end if;
  perform public.apply_late_fees(11);
  if not exists (select 1 from fees.fee_invoice_line where invoice_id = i.id and kind = 'late_fee') then raise exception 'FAIL late fee after rejection'; end if;
  -- college student reminder goes to the student (higher ed)
  update fees.fee_invoice set due_date = (now() at time zone 'Asia/Kolkata')::date where id = i.id;
  v_n := public.queue_fee_due_reminders();
  if v_n < 1 then raise exception 'FAIL no reminder'; end if;
  raise notice 'test-0647 OK';
end $$;
