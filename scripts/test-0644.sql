-- Self-test for 0644 (fees react to a student leaving or dying). Sample institution Meridian (school 11). Rolled back.
do $$
declare v_school bigint := 11; v_off uuid; v_pri uuid; a fees.fee_invoice; f bigint; b fees.fee_invoice; j jsonb;
begin
  select p.id into v_off from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'office' order by s.id limit 1;
  select p.id into v_pri from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = v_school and s.role = 'principal' limit 1;
  select i.* into a from fees.fee_invoice i join public.student s on s.id = i.student_id and s.status = 'active'
   where i.school_id = v_school and i.status = 'due' and i.paid_amount = 0 order by i.id limit 1;
  select i.* into b from fees.fee_invoice i join public.student s on s.id = i.student_id and s.status = 'active'
   where i.school_id = v_school and i.status in ('due', 'part') and i.student_id <> a.student_id order by i.id limit 1;
  if v_off is null or v_pri is null or a.id is null or b.id is null then raise exception 'FAIL setup'; end if;
  -- a bill due next month for the student who will leave
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status)
  values (v_school, a.student_id, a.section_id, a.academic_year_id, 'QA next term', 0, 0, (now() at time zone 'Asia/Kolkata')::date + 30, 'due') returning id into f;
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (f, 9000, 'other', 'QA', v_school);
  update fees.fee_invoice set due_date = (now() at time zone 'Asia/Kolkata')::date - 5 where id = a.id;

  -- 1. dropout (college: the head confirms leaving with dues): next term's bill cancelled, the overdue bill stays owed
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  j := public.student_leave(a.student_id, 'dropout', null, 'QA', true);
  if (select status from fees.fee_invoice where id = f) <> 'cancelled' then raise exception 'FAIL future bill not cancelled %', j; end if;
  if (select status from fees.fee_invoice where id = a.id) = 'cancelled' then raise exception 'FAIL overdue bill cancelled'; end if;
  -- late fees and reminders no longer reach this student
  if exists (select 1 from public.student where id = a.student_id and app.student_on_roll(status)) then raise exception 'FAIL still on roll'; end if;

  -- 2. the head records a death: open dues waived on the spot
  perform set_config('request.jwt.claims', json_build_object('sub', v_pri, 'role', 'authenticated')::text, true);
  j := public.student_leave(b.student_id, 'deceased', null, 'QA', false);
  if exists (select 1 from fees.fee_invoice where student_id = b.student_id and status in ('due', 'part') and amount > paid_amount) then
    raise exception 'FAIL dues of a deceased student still open';
  end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0644 OK';
end $$;
