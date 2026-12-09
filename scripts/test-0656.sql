-- Self-test for 0656 (Operations reacts when a student leaves). Rolled-back dry run on the Westbridge North demo campus; raises on failure.
-- the product's days are India days (Asia/Kolkata); between 18:30 and 24:00 UTC current_date would be the day before
set local timezone = 'Asia/Kolkata';
do $$
declare v_school bigint := 14; v_stu bigint := 3744; v_office uuid; v_gate uuid; v_unit bigint := 317; j jsonb; v_hold bigint; v_tok text; v_other bigint;
begin
  -- the head (this campus is higher ed, where only the head lets a student leave with dues such as an unvacated room)
  select p.id into v_office from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'principal' and sf.left_on is null order by p.id limit 1;
  select p.id into v_gate from ops.ops_unit_staff us join public.profile p on p.staff_id = us.staff_id where us.unit_id = v_unit and us.ends_on is null limit 1;
  if not exists (select 1 from ops.hostel_allocation where student_id = v_stu and to_date is null) or not exists (select 1 from ops.mess_plan where student_id = v_stu and to_date is null)
     or not exists (select 1 from ops.student_transport where student_id = v_stu and is_active) then raise exception 'FAIL setup: demo student lost bed, mess or bus'; end if;
  insert into ops.library_hold (school_id, book_id, student_id, status) select v_school, b.id, v_stu, 'waiting' from ops.library_book b where b.school_id = v_school limit 1 returning id into v_hold;
  insert into ops.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by, status)
  select v_school, v_stu, r.hostel_id, 'outing', 'QA later', now() + interval '3 days', now() + interval '3 days 2 hours', 'pending'
    from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id where a.student_id = v_stu and a.to_date is null;
  -- someone else is untouched
  select a.student_id into v_other from ops.hostel_allocation a where a.school_id = v_school and a.to_date is null and a.student_id <> v_stu limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  j := public.student_leave(v_stu, 'transfer', null, 'QA TC', true);
  perform set_config('request.jwt.claims', '', true);
  if (select status from public.student where id = v_stu) <> 'transferred' then raise exception 'FAIL setup: student not left %', j; end if;

  if exists (select 1 from ops.hostel_allocation where student_id = v_stu and (to_date is null or to_date > current_date)) then raise exception 'FAIL bed not ended'; end if;
  if exists (select 1 from ops.mess_plan where student_id = v_stu and (to_date is null or to_date > current_date)) then raise exception 'FAIL mess plan not ended'; end if;
  if exists (select 1 from ops.student_transport where student_id = v_stu and is_active) then raise exception 'FAIL rider still active'; end if;
  if exists (select 1 from ops.bus_pass where student_id = v_stu and status = 'active') then raise exception 'FAIL bus pass not revoked'; end if;
  if (select status from ops.library_hold where id = v_hold) <> 'cancelled' then raise exception 'FAIL reservation not cancelled'; end if;
  if exists (select 1 from ops.hostel_pass where student_id = v_stu and status in ('pending', 'approved')) then raise exception 'FAIL hostel pass not cancelled'; end if;
  if not exists (select 1 from ops.hostel_allocation where student_id = v_other and to_date is null) then raise exception 'FAIL another student lost a bed'; end if;

  -- a suspended student is told apart at the gate
  select s.id into v_stu from public.student s where s.school_id = v_school and s.status = 'active' and s.id <> 3744 limit 1;
  update public.student set status = 'suspended', suspended_from = current_date, suspended_until = current_date + 5 where id = v_stu;
  update public.school set university_id = null where id = v_school;
  insert into public.id_card (school_id, student_id, academic_year_id) values (v_school, v_stu, (select id from public.academic_year where school_id = v_school and is_current limit 1)) returning verify_token into v_tok;
  perform set_config('request.jwt.claims', json_build_object('sub', v_gate, 'role', 'authenticated')::text, true);
  j := public.ops_gate_scan(v_unit, v_tok, 'in');
  perform set_config('request.jwt.claims', '', true);
  if j ->> 'message' not like 'Suspended until%' then raise exception 'FAIL suspended message %', j; end if;
  raise notice 'test-0656 OK';
end $$;
