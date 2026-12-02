-- Self-test for 0642 (late-fee skips, reminders and instalments skip students who left, fee letters only for higher-ed).
-- Sample institutions Greenfield (school 8) and Meridian (school 11). Rolled-back dry run; raises on failure.
do $$
declare v_a fees.fee_invoice; v_b fees.fee_invoice; v_c fees.fee_invoice; v_par uuid; v_n int;
begin
  -- three overdue unpaid bills at Meridian: one with an approved extension... (pending bank payment), one for a student who left, one normal
  select * into v_a from fees.fee_invoice where school_id = 11 and status = 'due' order by id limit 1;
  select * into v_b from fees.fee_invoice where school_id = 11 and status = 'due' and student_id <> v_a.student_id order by id limit 1;
  select * into v_c from fees.fee_invoice where school_id = 11 and status = 'due' and student_id not in (v_a.student_id, v_b.student_id) order by id limit 1;
  if v_c.id is null then raise exception 'FAIL setup'; end if;
  update fees.fee_invoice set due_date = (now() at time zone 'Asia/Kolkata')::date - 40 where id in (v_a.id, v_b.id, v_c.id);
  delete from fees.fee_invoice_line where invoice_id in (v_a.id, v_b.id, v_c.id) and kind = 'late_fee';
  insert into fees.fee_late_rule (school_id, enabled, grace_days, kind, amount, applies_from) values (11, true, 5, 'once', 100, null)
  on conflict (school_id) do update set enabled = true, grace_days = 5, kind = 'once', amount = 100, applies_from = null, max_amount = null;
  insert into fees.payment_gateway (school_id, provider, mode, active) values (11, 'test', 'test', false) on conflict (school_id, provider, mode) do nothing;
  insert into fees.payment_order (school_id, invoice_id, student_id, gateway_id, provider, mode, amount, status)
  values (11, v_a.id, v_a.student_id, (select id from fees.payment_gateway where school_id = 11 and provider = 'test' and mode = 'test'), 'test', 'test', 10, 'pending');
  update public.student set status = 'transferred' where id = v_b.student_id;
  perform public.apply_late_fees(11);
  if exists (select 1 from fees.fee_invoice_line where invoice_id = v_a.id and kind = 'late_fee') then raise exception 'FAIL late fee while the bank confirms'; end if;
  if exists (select 1 from fees.fee_invoice_line where invoice_id = v_b.id and kind = 'late_fee') then raise exception 'FAIL late fee for a student who left'; end if;
  if not exists (select 1 from fees.fee_invoice_line where invoice_id = v_c.id and kind = 'late_fee') then raise exception 'FAIL normal late fee missing'; end if;

  -- reminders: none for the student who left
  update fees.fee_invoice set due_date = (now() at time zone 'Asia/Kolkata')::date - 7 where id = v_b.id;
  delete from comms.notification_outbox where event_key = 'fee_due' and school_id = 11 and payload ->> 'date' = ((now() at time zone 'Asia/Kolkata')::date)::text;
  perform public.queue_fee_due_reminders();
  if exists (select 1 from comms.notification_outbox o join public.guardian_student gs on gs.guardian_id = o.ref_id
             where o.event_key = 'fee_due' and o.school_id = 11 and gs.student_id = v_b.student_id
               and o.payload ->> 'date' = ((now() at time zone 'Asia/Kolkata')::date)::text
               and not exists (select 1 from public.guardian_student g2 join public.student s2 on s2.id = g2.student_id and s2.status = 'active'
                                join fees.fee_invoice i2 on i2.student_id = s2.id and i2.status in ('due','part')
                               where g2.guardian_id = o.ref_id)) then
    raise exception 'FAIL reminder for a student who left';
  end if;

  -- fee letter requested by a school parent: refused
  select gs_p.id into v_par from public.profile gs_p join public.guardian_student gs on gs.guardian_id = gs_p.guardian_id where gs.school_id = 8 limit 1;
  if v_par is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_par, 'role', 'authenticated')::text, true);
    begin
      insert into fees.fee_letter_request (school_id, student_id, academic_year_id, purpose)
      select 8, gs.student_id, (select id from public.academic_year where school_id = 8 and is_current limit 1), 'other'
      from public.guardian_student gs join public.profile p on p.guardian_id = gs.guardian_id where p.id = v_par limit 1;
      raise exception 'FAIL school fee letter accepted';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if;
    end;
    perform set_config('request.jwt.claims', '', true);
  end if;
  raise notice 'test-0642 OK';
end $$;
