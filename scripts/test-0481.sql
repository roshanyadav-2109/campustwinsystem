-- Self-test for 0481 (graduation clearance) on Westbridge North (14) and Meridian (11). Rolled back.
--  * opening a clearance makes a row per student and department; automatic dues: unpaid fees (amount),
--    library books and fines, hostel room and mess bills (a mess bill's fee invoice is not counted twice), exam cell;
--  * departments mark only their own rows; a manual decision stands over the automatic check until reset;
--  * paying an invoice clears the fees row on the next check; a closed clearance takes no marks;
--  * a student sees only their own clearance; another campus sees nothing.
begin;
do $$ declare ou uuid := gen_random_uuid(); lu uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); su uuid := gen_random_uuid();
  v_o bigint; v_l bigint; v_m bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_batch bigint; v_run bigint; v_inv bigint; v_minv bigint;
  s bigint[] := '{}'; v bigint; i int; n int; ok boolean; r record; v_item bigint; v_ids bigint[];
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  insert into public.programme (school_id, code, name, years, semesters) values (14, 'QCLR', 'QA Clearance Programme', 1, 2) returning id into v_prog;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Clearance Year 1', 95, 'senior', v_prog, 1) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'C') returning id into v_sec;
  for i in 1..4 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'QC-' || i, 'QA Clear ' || i, 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  insert into acad.graduation_batch (school_id, programme_id, class_id, academic_year_id, name) values (14, v_prog, v_cls, v_year, 'QA clearance batch') returning id into v_batch;
  -- dues: 1 owes fees; 2 has a book out and an unpaid fine; 3 has a room and an unpaid mess bill (posted to fees); 4 owes nothing
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (14, s[1], v_year, 'QA tuition', 5000, 1000, current_date, 'part') returning id into v_inv;
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on) values (14, (select id from ops.library_book where school_id = 14 limit 1), s[2], current_date - 30, current_date - 10);
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on, returned_on, fine_amount, fine_paid) values (14, (select id from ops.library_book where school_id = 14 limit 1), s[2], current_date - 60, current_date - 40, current_date - 35, 50, false);
  insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date)
  select 14, rm.id, b, s[3], current_date - 100 from ops.hostel_room rm cross join generate_series(1, rm.beds) b
  where rm.school_id = 14 and not exists (select 1 from ops.hostel_allocation h where h.room_id = rm.id and h.bed_no = b and (h.to_date is null or h.to_date >= current_date))
  order by rm.id, b limit 1;
  if not found then raise exception 'SETUP no free bed at 14'; end if;
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (14, s[3], v_year, 'QA mess bill', 2400, 0, current_date, 'due') returning id into v_minv;
  insert into ops.mess_bill (school_id, mess_id, student_id, month, amount, status, fee_invoice_id) values (14, (select id from ops.ops_unit where school_id = 14 order by (kind = 'mess') desc, id limit 1), s[3], date_trunc('month', current_date)::date, 2400, 'posted', v_minv);

  insert into auth.users (id, email, aud, role) values (ou, 'qa-clr-o@example.com', 'authenticated', 'authenticated'), (lu, 'qa-clr-l@example.com', 'authenticated', 'authenticated'),
    (mu, 'qa-clr-m@example.com', 'authenticated', 'authenticated'), (su, 'qa-clr-s@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Clr Office', 'qa-clr-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Clr Librarian', 'qa-clr-l@example.com', 'support') returning id into v_l;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Clr Meridian', 'qa-clr-m@example.com', 'office') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Clr Office', 14, v_o), (lu, 'staff', 'QA Clr Librarian', 14, v_l), (mu, 'staff', 'QA Clr Meridian', 11, v_m);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Clear 4', 14, s[4]);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select 14, v_l, t.id, current_date - 1 from public.position_title t where t.school_id = 14 and t.access_type = 'librarian' order by t.id limit 1;

  -- the office opens the clearance
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  v_run := public.open_clearance(v_batch, current_date + 30, 'Final-year clearance');
  select count(*) into n from acad.clearance_item where run_id = v_run;
  if n <> 4 * (select count(*) from acad.clearance_dept where active) then raise exception 'FAIL % rows for 4 students', n; end if;
  ok := false; begin perform public.open_clearance(v_batch); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a second clearance for the same batch'; end if;
  -- automatic dues
  select i.status, i.auto_amount, i.auto_note into r from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[1] and d.code = 'fees';
  if r.status <> 'due' or r.auto_amount <> 4000 or r.auto_note <> '1 unpaid fee invoice' then raise exception 'FAIL fees due: %', row_to_json(r); end if;
  select i.status, i.auto_amount, i.auto_note into r from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[2] and d.code = 'library';
  if r.status <> 'due' or r.auto_amount <> 50 or r.auto_note <> '1 book not returned; unpaid fines' then raise exception 'FAIL library due: %', row_to_json(r); end if;
  select i.status, i.auto_amount, i.auto_note into r from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[3] and d.code = 'hostel';
  -- 0945: the hostel row is the room only; mess bills are the mess department's (both marked in Eternity Operations)
  if r.status <> 'due' or r.auto_amount is not null or r.auto_note <> 'room not vacated' then raise exception 'FAIL hostel due: %', row_to_json(r); end if;
  select i.status, i.auto_amount, i.auto_note into r from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[3] and d.source = 'mess';
  if r.status <> 'due' or r.auto_amount <> 2400 or r.auto_note <> 'mess bills unpaid' then raise exception 'FAIL mess due: %', row_to_json(r); end if;
  if (select i.status from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[3] and d.code = 'fees') <> 'clear' then
    raise exception 'FAIL the mess bill was counted under fees too';
  end if;
  select count(*) into n from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[4] and d.source <> 'none' and i.status <> 'clear';
  if n <> 0 then raise exception 'FAIL student 4 has % automatic rows not clear', n; end if;
  select count(*) into n from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and d.source = 'none' and i.status <> 'pending';
  if n <> 0 then raise exception 'FAIL manual departments were decided automatically'; end if;
  select count(*) into n from public.clearance_board(v_run) where all_clear; if n <> 0 then raise exception 'FAIL someone all clear before labs and sports'; end if;
  -- the office clears labs and sports for everyone
  select array_agg(i.id) into v_ids from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and d.source = 'none';
  perform public.mark_clearance(v_ids, 'clear', null, 'No dues');
  select count(*) into n from public.clearance_board(v_run) where all_clear; if n <> 1 then raise exception 'FAIL % all clear, expected 1 (student 4)', n; end if;
  ok := false; begin perform public.mark_clearance(v_ids, 'due', null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL due accepted without amount or note'; end if;
  reset role;

  -- the student pays: the next check clears fees (the row was never decided by hand)
  update fees.fee_invoice set paid_amount = 5000, status = 'paid' where id = v_inv;

  -- the librarian: marks library rows only
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.refresh_clearance(v_run);
  if (select i.status from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[1] and d.code = 'fees') <> 'clear' then
    raise exception 'FAIL fees still due after payment';
  end if;
  select i.id into v_item from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[2] and d.code = 'library';
  perform public.mark_clearance(array[v_item], 'clear', null, 'Fine waived by the librarian, book returned at the desk');
  ok := false; begin
    perform public.mark_clearance(array[(select i.id from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[3] and d.code = 'hostel')], 'clear', null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL the librarian marked the hostel row'; end if;
  -- the manual clear stands when checked again
  perform public.refresh_clearance(v_run);
  if (select status from acad.clearance_item where id = v_item) <> 'clear' then raise exception 'FAIL a manual clear was overwritten'; end if;
  -- reset to automatic: due again (the book is still out in the data)
  perform public.mark_clearance(array[v_item], 'automatic');
  if (select status from acad.clearance_item where id = v_item) <> 'due' then raise exception 'FAIL reset to automatic did not follow the data'; end if;
  perform public.mark_clearance(array[v_item], 'clear', null, 'Waived');
  reset role;

  -- the student: own clearance only, no marks
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.student_clearance(s[4]); if n = 0 then raise exception 'FAIL student does not see own clearance'; end if;
  select count(*) into n from public.student_clearance(s[1]); if n <> 0 then raise exception 'FAIL student sees another student''s clearance'; end if;
  select count(*) into n from acad.clearance_item where student_id <> s[4]; if n <> 0 then raise exception 'FAIL student reads others'' rows'; end if;
  ok := false; begin perform * from public.clearance_board(v_run); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student read the board'; end if;
  ok := false; begin perform public.mark_clearance(array[(select id from acad.clearance_item where student_id = s[4] limit 1)], 'clear'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student marked a row'; end if;
  reset role;

  -- another campus: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform * from public.clearance_board(v_run); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another campus read the board'; end if;
  select count(*) into n from acad.clearance_item where run_id = v_run; if n <> 0 then raise exception 'FAIL another campus reads rows'; end if;
  ok := false; begin perform public.mark_clearance(array[v_item], 'due', 10, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another campus marked a row'; end if;
  reset role;

  -- closed: no marks
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.close_clearance(v_run);
  ok := false; begin perform public.mark_clearance(array[v_item], 'due', 10, 'late'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL marked a closed clearance'; end if;
  select count(*) into n from public.clearance_board(v_run) where all_clear; if n <> 3 then raise exception 'FAIL % all clear at the end, expected 3 (not the hostel one)', n; end if;
  reset role;
  raise notice 'test-0481 OK';
end $$;
rollback;
