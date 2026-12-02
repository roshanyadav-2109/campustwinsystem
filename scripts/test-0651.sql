-- Self-test for 0651 (library and transport rules). Rolled-back dry run on the Westbridge North demo campus; raises on failure.
do $$
declare v_school bigint := 14; v_branch bigint := 316; v_lib uuid; v_office uuid; v_stu bigint; v_copy record; j jsonb; v_issue bigint; v_ok boolean; v_code text; v_asg record;
begin
  select p.id into v_lib from ops.ops_unit_staff us join public.profile p on p.staff_id = us.staff_id where us.unit_id = v_branch and us.ends_on is null limit 1;
  select p.id into v_office from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  if v_lib is null or v_office is null then raise exception 'FAIL setup: librarian or office login missing'; end if;
  select s.id into v_stu from public.student s where s.school_id = v_school and s.status = 'active'
     and not exists (select 1 from ops.library_issue i where i.student_id = s.id and (i.returned_on is null or (i.fine_amount > 0 and not i.fine_paid))) limit 1;

  -- 2. late days skip whole-institution holidays
  insert into public.event (school_id, title, event_type, start_date, end_date) values (v_school, 'QA holiday', 'holiday', current_date - 5, current_date - 4);
  if app.ops_lib_late_days(v_school, current_date - 10, current_date) <> 8 then raise exception 'FAIL holidays counted as late (% days)', app.ops_lib_late_days(v_school, current_date - 10, current_date); end if;
  if app.ops_lib_late_days(v_school, current_date, current_date - 1) <> 0 then raise exception 'FAIL early return counted late'; end if;

  -- 3. a lost book: the loan closes, the copy is lost, the charge is a fine
  perform set_config('request.jwt.claims', json_build_object('sub', v_lib, 'role', 'authenticated')::text, true);
  select c.* into v_copy from ops.library_copy c where c.branch_unit_id = v_branch and c.status = 'available' and c.barcode is not null limit 1;
  j := public.ops_lib_issue(v_branch, 'student', v_stu, v_copy.barcode);
  v_issue := (j ->> 'issue_id')::bigint;
  j := public.ops_lib_lost(v_issue, 450, 'QA lost on the bus');
  if (select status from ops.library_copy where id = v_copy.id) <> 'lost' then raise exception 'FAIL copy not marked lost'; end if;
  if (select fine_amount from ops.library_issue where id = v_issue) <> 450 or (select fine_paid from ops.library_issue where id = v_issue) then raise exception 'FAIL replacement not charged'; end if;
  if (select returned_on from ops.library_issue where id = v_issue) is null then raise exception 'FAIL loan not closed'; end if;
  if not exists (select 1 from app.student_open_dues(array[v_stu]) d where d.source = 'library' and d.amount >= 450) then raise exception 'FAIL lost charge not in no-dues'; end if;
  v_ok := false;
  begin perform public.ops_lib_lost(v_issue, 10); exception when others then v_ok := sqlerrm like '%already closed%'; end;
  if not v_ok then raise exception 'FAIL lost twice'; end if;

  -- 1. unpaid fines above Rs 100 stop new loans
  select c.* into v_copy from ops.library_copy c where c.branch_unit_id = v_branch and c.status = 'available' and c.barcode is not null limit 1;
  v_ok := false;
  begin perform public.ops_lib_issue(v_branch, 'student', v_stu, v_copy.barcode); exception when others then v_ok := sqlerrm like '%unpaid library fines%'; end;
  if not v_ok then raise exception 'FAIL issued with Rs 450 unpaid'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 4. a pass of a student who left shows inactive
  select bp.code, bp.student_id into v_code, v_stu from ops.bus_pass bp join ops.student_transport st on st.id = bp.student_transport_id
   where bp.school_id = v_school and bp.status = 'active' and st.is_active and (bp.valid_to is null or bp.valid_to >= current_date) limit 1;
  update public.student set status = 'transferred' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  j := public.ops_verify_bus_pass(v_code);
  -- (0656 also revokes the pass when the student leaves; either way it is refused)
  if j ->> 'result' not in ('inactive', 'revoked') then raise exception 'FAIL left student pass shows %', j ->> 'result'; end if;

  -- 5. an expired driving licence stops the run
  select a.* into v_asg from ops.bus_assignment a where a.school_id = v_school and a.is_active and a.driver_staff_id is not null
     and not exists (select 1 from ops.trip t where t.bus_assignment_id = a.id and t.service_date = app.school_today()) limit 1;
  delete from ops.transport_duty where bus_assignment_id = v_asg.id and on_date = app.school_today();
  delete from ops.bus_document where staff_id = v_asg.driver_staff_id and kind = 'driving_licence';
  insert into ops.bus_document (school_id, staff_id, kind, doc_no, expires_on) values (v_school, v_asg.driver_staff_id, 'driving_licence', 'QA-DL', current_date - 1);
  v_ok := false;
  begin perform public.ops_start_trip(v_asg.id, 'morning'); exception when others then v_ok := sqlerrm like '%licence%'; end;
  if not v_ok then raise exception 'FAIL run started with an expired licence'; end if;
  insert into ops.bus_document (school_id, staff_id, kind, doc_no, expires_on) values (v_school, v_asg.driver_staff_id, 'driving_licence', 'QA-DL2', current_date + 300);
  if public.ops_start_trip(v_asg.id, 'morning') is null then raise exception 'FAIL renewed licence still refused'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0651 OK';
end $$;
