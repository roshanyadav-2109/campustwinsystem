-- Self-test for 0602 (fee reconciliation in the institution overview counts the campuses it compared and catches a
-- difference). Rolled-back dry run; raises on failure. Runs as the Westbridge chancellor through the public function.
do $$
declare v_mgmt uuid; v_school bigint; v_acc uuid; j jsonb; v_inv record;
begin
  select pr.id, s.school_id into v_mgmt, v_school from public.profile pr join public.staff s on s.id = pr.staff_id where s.email = 'chancellor@westbridge.kv.demo' limit 1;
  if v_mgmt is null then raise exception 'FAIL setup: chancellor missing'; end if;
  v_acc := core.account_of_school(v_school);
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgmt, 'role', 'authenticated')::text, true);
  j := public.institution_overview('finance') -> 'data' -> 'fee_recon';
  if j is null or (j ->> 'campuses')::int < 1 then raise exception 'FAIL no campus compared %', j; end if;
  perform set_config('request.jwt.claims', '', true);
  -- a payment in CampusTwin that Finance has not posted shows as a difference
  select i.id, i.student_id, i.school_id into v_inv from fees.fee_invoice i where i.school_id in (select core.account_schools(v_acc)) and i.status <> 'cancelled' limit 1;
  insert into fees.fee_payment (invoice_id, student_id, amount, paid_on, mode, receipt_no, school_id)
  values (v_inv.id, v_inv.student_id, 1234, (now() at time zone 'Asia/Kolkata')::date, 'cash', 'QA-OV-' || v_inv.id, v_inv.school_id);
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgmt, 'role', 'authenticated')::text, true);
  j := public.institution_overview('finance') -> 'data' -> 'fee_recon';
  if (j ->> 'days_off')::int < 1 or (j ->> 'difference')::numeric < 1234 then raise exception 'FAIL an unposted payment not caught %', j; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0602 OK';
end $$;
