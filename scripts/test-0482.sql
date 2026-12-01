-- Self-test for 0482/0487 (convocation) on Westbridge North (14) and Meridian (11). Rolled back.
--  * the roll = degree audit Eligible AND every clearance row clear; re-building adds and drops;
--  * rank within the programme by CGPA; medals only for first-attempt passes (setting on); divisions from CGPA;
--  * the student chooses in person / in absentia for their own row only, until the closing date;
--  * a final roll can't be rebuilt; "mark graduated" makes students alumni with their leaving date;
--  * another campus and other students see nothing.
begin;
do $$ declare ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); s1u uuid := gen_random_uuid();
  v_o bigint; v_m bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_s1 bigint; v_s2 bigint; v_batch bigint; v_run bigint; v_conv bigint; v_inv bigint;
  c1 bigint; c2 bigint; s bigint[] := '{}'; v bigint; i int; n int; ok boolean; r record; j jsonb; v_ids bigint[]; e1 bigint; e3 bigint;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  select id into v_s2 from public.semester where academic_year_id = v_year and kind = 'even';
  insert into public.programme (school_id, code, name, years, semesters) values (14, 'QCONV', 'QA Convocation Programme', 1, 2) returning id into v_prog;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QCV1', 'QA Conv 1', 'core', 4) returning id into c1;
  insert into public.course (school_id, code, name, kind, credits) values (14, 'QCV2', 'QA Conv 2', 'core', 4) returning id into c2;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1), (14, v_prog, c2, 2);
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Conv Year 1', 94, 'senior', v_prog, 1) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'V') returning id into v_sec;
  for i in 1..6 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'QV-' || i, 'QA Conv ' || i, 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, kind, published_at)
  select 14, x.sem, s[x.k], x.c, x.att, 4, x.g, x.p, x.pass, x.kind, now() - (5 - x.att) * interval '1 day' from (values
    (1, c1, v_s1, 1, 'A+', 9, true, 'regular'), (1, c2, v_s2, 1, 'A+', 9, true, 'regular'),
    (2, c1, v_s1, 1, 'F', 0, false, 'regular'), (2, c1, v_s2, 2, 'O', 10, true, 'supplementary'), (2, c2, v_s2, 1, 'A+', 9, true, 'regular'),
    (3, c1, v_s1, 1, 'A', 8, true, 'regular'), (3, c2, v_s2, 1, 'A', 8, true, 'regular'),
    (4, c1, v_s1, 1, 'B', 6, true, 'regular'), (4, c2, v_s2, 1, 'B', 6, true, 'regular'),
    (5, c1, v_s1, 1, 'F', 0, false, 'regular'), (5, c2, v_s2, 1, 'A', 8, true, 'regular'),
    (6, c1, v_s1, 1, 'B+', 7, true, 'regular'), (6, c2, v_s2, 1, 'B+', 7, true, 'regular')
  ) x(k, c, sem, att, g, p, pass, kind);
  insert into public.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (14, s[6], v_year, 'QA fees', 1000, 0, current_date, 'due') returning id into v_inv;

  insert into auth.users (id, email, aud, role) values (ou, 'qa-conv-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-conv-m@example.com', 'authenticated', 'authenticated'),
    (s1u, 'qa-conv-s1@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Conv Office', 'qa-conv-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Conv Meridian', 'qa-conv-m@example.com', 'office') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Conv Office', 14, v_o), (mu, 'staff', 'QA Conv Meridian', 11, v_m);
  insert into public.profile (id, role, full_name, school_id, student_id) values (s1u, 'student', 'QA Conv 1', 14, s[1]);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into public.graduation_rule (programme_id, degree_title, total_credits, min_cgpa) values (v_prog, 'Bachelor of Convocation Tests', 8, 5);
  insert into public.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, 'QA conv batch') returning id into v_batch;
  insert into public.convocation (title, held_on, venue) values ('QA Convocation', current_date + 20, 'Main hall') returning id into v_conv;
  ok := false; begin perform public.build_convocation_roll(v_conv, v_batch); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL roll built without a clearance'; end if;
  v_run := public.open_clearance(v_batch);
  select array_agg(i.id) into v_ids from public.clearance_item i join public.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and d.source = 'none';
  perform public.mark_clearance(v_ids, 'clear');
  j := public.build_convocation_roll(v_conv, v_batch);
  if (j ->> 'added')::int <> 4 then raise exception 'FAIL roll: % (expected 1-4 on it; 5 not eligible, 6 owes fees)', j; end if;
  if exists (select 1 from public.convocation_entry where student_id in (s[5], s[6])) then raise exception 'FAIL an ineligible or uncleared student is on the roll'; end if;
  select * into r from public.convocation_entry where student_id = s[2];
  if r.rank <> 1 or r.medal is not null or r.division <> 'First class with distinction' or r.first_attempt then raise exception 'FAIL student 2: %', row_to_json(r); end if;
  select * into r from public.convocation_entry where student_id = s[1];
  if r.rank <> 2 or r.medal <> 'Gold' or r.degree_title <> 'Bachelor of Convocation Tests' then raise exception 'FAIL student 1: %', row_to_json(r); end if;
  if (select medal from public.convocation_entry where student_id = s[3]) <> 'Silver' then raise exception 'FAIL student 3 not silver'; end if;
  select * into r from public.convocation_entry where student_id = s[4];
  if r.medal <> 'Bronze' or r.division <> 'Second class' then raise exception 'FAIL student 4: %', row_to_json(r); end if;
  select count(*) into n from public.convocation_roll(v_conv); if n <> 4 then raise exception 'FAIL roll lists %', n; end if;
  reset role;

  -- student 6 pays; the next check and re-build bring them in, and the medals move
  update public.fee_invoice set paid_amount = 1000, status = 'paid' where id = v_inv;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.refresh_clearance(v_run);
  j := public.build_convocation_roll(v_conv, v_batch);
  if (j ->> 'added')::int <> 1 or (j ->> 'on_roll')::int <> 5 then raise exception 'FAIL re-build: %', j; end if;
  select * into r from public.convocation_entry where student_id = s[6];
  if r.medal <> 'Bronze' or r.division <> 'First class' then raise exception 'FAIL student 6: %', row_to_json(r); end if;
  if (select medal from public.convocation_entry where student_id = s[4]) is not null then raise exception 'FAIL student 4 kept a medal'; end if;
  -- a clearance row turning due drops a student at the next re-build
  perform public.mark_clearance(array[(select i.id from public.clearance_item i join public.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[4] and d.code = 'sports')], 'due', 300, 'Kit not returned');
  j := public.build_convocation_roll(v_conv, v_batch);
  if (j ->> 'removed')::int <> 1 or exists (select 1 from public.convocation_entry where student_id = s[4]) then raise exception 'FAIL student with dues stayed: %', j; end if;
  select id into e1 from public.convocation_entry where student_id = s[1];
  select id into e3 from public.convocation_entry where student_id = s[3];
  perform public.update_convocation_entry(e3, 'Bachelor of Convocation Tests (Honours)', null);
  if (select degree_title from public.convocation_entry where id = e3) <> 'Bachelor of Convocation Tests (Honours)' then raise exception 'FAIL degree title edit'; end if;
  reset role;

  -- the student: own row, own choice
  perform set_config('request.jwt.claims', json_build_object('sub', s1u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_convocation_attendance(e1, 'in_absentia');
  ok := false; begin perform public.set_convocation_attendance(e3, 'in_person'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student chose for another student'; end if;
  select count(*) into n from public.convocation_entry; if n <> 1 then raise exception 'FAIL student reads % roll rows', n; end if;
  ok := false; begin perform * from public.convocation_roll(v_conv); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student read the whole roll'; end if;
  ok := false; begin perform public.build_convocation_roll(v_conv, v_batch); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student built the roll'; end if;
  reset role;
  if (select attendance from public.convocation_entry where id = e1) <> 'in_absentia' then raise exception 'FAIL choice not saved'; end if;

  -- choices close; the roll goes final; graduated
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  update public.convocation set choice_until = current_date - 1 where id = v_conv;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s1u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_convocation_attendance(e1, 'in_person'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a choice after the closing date'; end if;
  reset role;
  -- the next year is open by convocation time, as at most institutions: graduation writes a promotion row into it
  if not exists (select 1 from public.academic_year y where y.school_id = 14 and y.start_date > (select start_date from public.academic_year where id = v_year)) then
    insert into public.academic_year (school_id, name, start_date, end_date, is_current)
    select 14, 'QA next year', end_date + 1, end_date + 365, false from public.academic_year where id = v_year;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.mark_convocation_graduated(v_conv); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL graduated a draft roll'; end if;
  update public.convocation set status = 'final' where id = v_conv;
  ok := false; begin perform public.build_convocation_roll(v_conv, v_batch); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL re-built a final roll'; end if;
  n := public.mark_convocation_graduated(v_conv);
  if n <> 4 then raise exception 'FAIL % graduated, expected 4', n; end if;
  ok := false; begin perform public.update_convocation_entry(e3, 'Changed after', null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL changed a graduated row'; end if;
  ok := false; begin update public.convocation set status = 'draft' where id = v_conv; if not found then raise exception 'locked'; end if; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL reopened a finished convocation'; end if;
  reset role;
  select * into r from public.student where id = s[1];
  if r.status <> 'alumni' or r.left_on <> current_date + 20 or r.exit_remark not like 'Graduated: Bachelor of Convocation Tests%' then raise exception 'FAIL student 1 after graduation: %', row_to_json(r); end if;
  if (select status from public.student where id = s[4]) <> 'active' then raise exception 'FAIL a student not on the roll was graduated'; end if;
  select * into r from public.promotion where student_id = s[1] and outcome = 'graduated';
  if r.id is null or r.from_year_id <> v_year or r.decided_by <> v_o or r.from_section_id <> v_sec then raise exception 'FAIL promotion row: %', row_to_json(r); end if;

  -- another campus: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform * from public.convocation_roll(v_conv); exception when others then ok := true; end;
  if ok then
    select count(*) into n from public.convocation_roll(v_conv); if n <> 0 then raise exception 'FAIL another campus reads the roll'; end if;
  end if;
  select count(*) into n from public.convocation where id = v_conv; if n <> 0 then raise exception 'FAIL another campus reads the convocation'; end if;
  ok := false; begin perform public.build_convocation_roll(v_conv, v_batch); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another campus built the roll'; end if;
  reset role;
  raise notice 'test-0482 OK';
end $$;
rollback;
