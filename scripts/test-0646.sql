-- Self-test for 0646 (mid-year joiner billing, hostel rent from allocations). Sample institution Meridian (11). Rolled back.
do $$
declare v_school bigint := 11; v_off uuid; v_year bigint; v_class bigint; v_stu bigint; i1 bigint; i2 bigint; j jsonb; v_n int; v_head bigint;
  v_amt numeric;
begin
  select p.id into v_off from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'office' order by s.id limit 1;
  select id into v_year from public.academic_year where school_id = v_school and is_current;
  select fs.class_id into v_class from fees.fee_structure fs where fs.school_id = v_school and fs.academic_year_id = v_year group by 1 having count(*) >= 2 limit 1;
  select en.student_id into v_stu from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.student s on s.id = en.student_id
   where en.academic_year_id = v_year and sec.class_id = v_class and s.status = 'active' order by en.id limit 1;
  if v_off is null or v_class is null or v_stu is null then raise exception 'FAIL setup'; end if;
  -- the student has no bills this year; two raised instalments: one already over, one still to come; one head is one-time
  update fees.fee_invoice set status = 'cancelled' where student_id = v_stu and academic_year_id = v_year;
  select fee_head_id into v_head from fees.fee_structure where academic_year_id = v_year and class_id = v_class and amount > 0 order by fee_head_id limit 1;
  update fees.fee_head set charge = 'once' where id = v_head;
  delete from fees.fee_instalment where academic_year_id = v_year and not exists (select 1 from fees.fee_invoice x where x.instalment_id = fee_instalment.id);
  insert into fees.fee_instalment (school_id, academic_year_id, seq, name, due_date, share_pct, raised_at)
  values (v_school, v_year, 20, 'QA Term A', (now() at time zone 'Asia/Kolkata')::date - 60, 50, now()) returning id into i1;
  insert into fees.fee_instalment (school_id, academic_year_id, seq, name, due_date, share_pct, raised_at)
  values (v_school, v_year, 21, 'QA Term B', (now() at time zone 'Asia/Kolkata')::date + 60, 50, now()) returning id into i2;

  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  -- pro-rata: Term A is over, so only Term B, which carries the one-time head
  j := public.fee_bill_joiner(v_stu, (now() at time zone 'Asia/Kolkata')::date, 'prorata', 15);
  if (j ->> 'bills')::int <> 1 then raise exception 'FAIL prorata bills %', j; end if;
  if not exists (select 1 from fees.fee_invoice x join fees.fee_invoice_line l on l.invoice_id = x.id
                  where x.student_id = v_stu and x.instalment_id = i2 and l.fee_head_id = v_head) then raise exception 'FAIL one-time head missing'; end if;
  -- full: Term A now billed too, due date not before joining + grace, one-time head not twice
  j := public.fee_bill_joiner(v_stu, (now() at time zone 'Asia/Kolkata')::date, 'full', 15);
  if (j ->> 'bills')::int <> 1 then raise exception 'FAIL full bills %', j; end if;
  if (select due_date from fees.fee_invoice where student_id = v_stu and instalment_id = i1) < (now() at time zone 'Asia/Kolkata')::date + 15 then raise exception 'FAIL back-dated due'; end if;
  select count(*) into v_n from fees.fee_invoice x join fees.fee_invoice_line l on l.invoice_id = x.id
   where x.student_id = v_stu and x.academic_year_id = v_year and x.status <> 'cancelled' and l.fee_head_id = v_head;
  if v_n <> 1 then raise exception 'FAIL one-time head billed % times', v_n; end if;
  -- running again bills nothing
  if (public.fee_bill_joiner(v_stu, (now() at time zone 'Asia/Kolkata')::date, 'full', 15) ->> 'bills')::int <> 0 then raise exception 'FAIL twice'; end if;

  -- hostel rent: Rs 3000 a month for every hostel; this month billed pro-rata per allocation, once
  perform public.fee_hostel_rent_set(null, 3000);
  v_n := public.fee_bill_hostel_rent((now() at time zone 'Asia/Kolkata')::date, null);
  if v_n < 1 then raise exception 'FAIL no hostel rent bills'; end if;
  select max(amount) into v_amt from fees.fee_invoice where school_id = v_school and title = 'Hostel rent ' || to_char((now() at time zone 'Asia/Kolkata')::date, 'Mon YYYY');
  if v_amt > 3000 or v_amt <= 0 then raise exception 'FAIL rent amount %', v_amt; end if;
  if public.fee_bill_hostel_rent((now() at time zone 'Asia/Kolkata')::date, null) <> 0 then raise exception 'FAIL rent billed twice'; end if;
  if exists (select 1 from fees.fee_invoice i where i.school_id = v_school and i.title like 'Hostel rent %'
              and not exists (select 1 from ops.hostel_allocation a where a.student_id = i.student_id)) then raise exception 'FAIL day scholar billed'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0646 OK';
end $$;
