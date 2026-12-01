-- Self-test for 0486 on Westbridge North (14) and Greenfield (8). Rolled back.
--  * a new due since the last clearance check keeps a student off the roll at the next build;
--  * a department sees only its own amounts on the board, the Registrar sees all;
--  * a teacher of the student's section reads and verifies non-private portfolio items; other teachers don't;
--  * a convocation can't be set "done" by hand; changing the medal count re-ranks at once.
begin;
do $$ declare ou uuid := gen_random_uuid(); lu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); xu uuid := gen_random_uuid();
  v_o bigint; v_l bigint; v_t bigint; v_x bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_s1 bigint; v_batch bigint; v_run bigint; v_conv bigint;
  c1 bigint; s bigint[] := '{}'; v bigint; i int; n int; ok boolean; j jsonb; v_ids bigint[]; v_item bigint; v_ssec bigint; v_syear bigint; v_subj bigint; v_pstu bigint; r record;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  insert into public.programme (school_id, code, name, years, semesters) values (14, 'QREV', 'QA Review Programme', 1, 2) returning id into v_prog;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QRV1', 'QA Review 1', 'core', 4) returning id into c1;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1);
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Review Year 1', 92, 'senior', v_prog, 1) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'R') returning id into v_sec;
  for i in 1..3 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'QR-' || i, 'QA Review ' || i, 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed) values (14, v_s1, v, c1, 1, 4, 'A', 10 - i, true);
    s := s || v;
  end loop;
  insert into public.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (14, s[3], v_year, 'QA fees', 700, 0, current_date, 'due');
  insert into auth.users (id, email, aud, role) values (ou, 'qa-rev-o@example.com', 'authenticated', 'authenticated'), (lu, 'qa-rev-l@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Rev Office', 'qa-rev-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Rev Librarian', 'qa-rev-l@example.com', 'support') returning id into v_l;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Rev Office', 14, v_o), (lu, 'staff', 'QA Rev Librarian', 14, v_l);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select 14, v_l, t.id, current_date - 1 from public.position_title t where t.school_id = 14 and t.access_type = 'librarian' order by t.id limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into public.graduation_rule (programme_id, total_credits) values (v_prog, 4);
  insert into public.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, 'QA review batch') returning id into v_batch;
  v_run := public.open_clearance(v_batch);
  select array_agg(i2.id) into v_ids from public.clearance_item i2 join public.clearance_dept d on d.id = i2.dept_id where i2.run_id = v_run and d.source = 'none';
  perform public.mark_clearance(v_ids, 'clear');
  reset role;
  -- a fee raised after the last check, for student 2
  insert into public.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (14, s[2], v_year, 'QA late fee', 500, 0, current_date, 'due');
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into public.convocation (title, held_on) values ('QA review convocation', current_date + 10) returning id into v_conv;
  j := public.build_convocation_roll(v_conv, v_batch);
  if (j ->> 'added')::int <> 1 or not exists (select 1 from public.convocation_entry where student_id = s[1]) then raise exception 'FAIL roll used stale clearance: %', j; end if;
  -- the Registrar sees the fees amount on the board
  select (x -> 'amount')::text into j from public.clearance_board(v_run) b, jsonb_array_elements(b.items) x where b.student_id = s[3] and x ->> 'dept' like 'Accounts%';
  if j is null or j::text = 'null' then raise exception 'FAIL registrar does not see the fees amount'; end if;
  -- the medal count changes the medals at once; "done" by hand is refused
  update public.convocation set medals = 0 where id = v_conv;
  if exists (select 1 from public.convocation_entry where convocation_id = v_conv and medal is not null) then raise exception 'FAIL medals kept after the count went to 0'; end if;
  ok := false; begin update public.convocation set status = 'done' where id = v_conv; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a convocation set to done by hand'; end if;
  reset role;

  -- the librarian: own amounts only
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated')::text, true); set local role authenticated;
  select x into r from public.clearance_board(v_run) b, jsonb_array_elements(b.items) x where b.student_id = s[3] and x ->> 'dept' like 'Accounts%';
  if (r.x ->> 'status') <> 'due' or (r.x -> 'amount') <> 'null'::jsonb or (r.x -> 'note') <> 'null'::jsonb then raise exception 'FAIL librarian sees fees detail: %', r.x; end if;
  reset role;

  -- portfolio: a teacher of the student's section verifies; another teacher sees nothing
  select e.student_id, e.section_id, e.academic_year_id into v_pstu, v_ssec, v_syear from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current where e.school_id = 8 limit 1;
  select id into v_subj from public.subject where school_id = 8 limit 1;
  insert into auth.users (id, email, aud, role) values (su, 'qa-rev-s@example.com', 'authenticated', 'authenticated'), (tu, 'qa-rev-t@example.com', 'authenticated', 'authenticated'), (xu, 'qa-rev-x@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Rev Teacher', 'qa-rev-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Rev Other', 'qa-rev-x@example.com', 'subject_teacher') returning id into v_x;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA Rev Teacher', 8, v_t), (xu, 'staff', 'QA Rev Other', 8, v_x);
  delete from public.person_membership where student_id = v_pstu;
  delete from public.profile where student_id = v_pstu;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Rev Student', 8, v_pstu);
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (8, v_t, v_ssec, v_subj, v_syear);
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  v_item := public.save_portfolio_item(null, v_pstu, 'project', 'QA review project', null, null, null, null, null, null, null, 'institution');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item where id = v_item; if n <> 1 then raise exception 'FAIL the section''s teacher cannot read the item'; end if;
  perform public.verify_portfolio_item(v_item, true, 'Seen in class');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item where id = v_item; if n <> 0 then raise exception 'FAIL an unrelated teacher reads the item'; end if;
  reset role;
  raise notice 'test-0486 OK';
end $$;
rollback;
