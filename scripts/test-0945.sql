-- Self-test for 0945 (clearance marked in each department's own product) on Westbridge North (14). Rolled back.
--  * defaults: hostel, mess and transport are separate Operations departments; dues split (room / mess bills / bus);
--  * CampusTwin's board: the office still marks academic departments, never hostel, mess, transport, Finance-kept accounts
--    or placement; the board says where each department is marked;
--  * Operations: the office (all Operations areas) lists and marks hostel rows of its campus, not mess rows through hostel,
--    and a librarian (no hostel area) cannot; a mark by Operations stands over the automatic check;
--  * Finance: once the campus's fees are kept in Finance, accounts move there: an accountant of those books lists and marks,
--    someone without a Finance role cannot, CampusTwin cannot;
--  * Placement: a confirmed placement link adds the department; a coordinator marks it, a stranger cannot;
--  * the student sees one combined status with every department.
begin;
insert into core.official_domain (account_id, domain) select distinct core.account_of_school(x), 'example.com' from unnest(array[8, 11, 14]) x where core.account_of_school(x) is not null on conflict do nothing;  -- fixture: the official-email rule (0988)
do $t$ declare ou uuid := gen_random_uuid(); lu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); au uuid := gen_random_uuid(); pu uuid := gen_random_uuid();
  xu uuid := gen_random_uuid();
  v_o bigint; v_l bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_batch bigint; v_run bigint; v_minv bigint;
  s bigint[] := '{}'; v bigint; i int; n int; ok boolean; r record; v_item bigint; v_ids bigint[]; j jsonb; e text;
  fo uuid; po uuid; v_acc uuid; v_plan uuid;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  delete from acad.clearance_dept where school_id = 14;          -- the defaults of 0945, whatever the copy had
  insert into public.programme (school_id, code, name, years, semesters) values (14, 'Q945', 'QA 0945 Programme', 1, 2) returning id into v_prog;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA 0945 Year 1', 95, 'senior', v_prog, 1) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'C') returning id into v_sec;
  for i in 1..3 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'Q945-' || i, 'QA 945 Student ' || i, 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  insert into acad.graduation_batch (school_id, programme_id, class_id, academic_year_id, name) values (14, v_prog, v_cls, v_year, 'QA 0945 batch') returning id into v_batch;
  -- 1 has a room and an unpaid mess bill (posted to fees); 2 owes fees; 3 nothing
  insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date)
  select 14, rm.id, b, s[1], current_date - 100 from ops.hostel_room rm cross join generate_series(1, rm.beds) b
  where rm.school_id = 14 and not exists (select 1 from ops.hostel_allocation h where h.room_id = rm.id and h.bed_no = b and (h.to_date is null or h.to_date >= current_date))
  order by rm.id, b limit 1;
  if not found then raise exception 'SETUP no free bed at 14'; end if;
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (14, s[1], v_year, 'QA mess bill', 2400, 0, current_date, 'due') returning id into v_minv;
  insert into ops.mess_bill (school_id, mess_id, student_id, month, amount, status, fee_invoice_id) values (14, (select id from ops.ops_unit where school_id = 14 order by (kind = 'mess') desc, id limit 1), s[1], date_trunc('month', current_date)::date, 2400, 'posted', v_minv);
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (14, s[2], v_year, 'QA tuition', 5000, 1000, current_date, 'part');

  insert into auth.users (id, email, aud, role) values (ou, 'qa-945-o@example.com', 'authenticated', 'authenticated'), (lu, 'qa-945-l@example.com', 'authenticated', 'authenticated'),
    (su, 'qa-945-s@example.com', 'authenticated', 'authenticated'), (au, 'qa-945-a@example.com', 'authenticated', 'authenticated'),
    (pu, 'qa-945-p@example.com', 'authenticated', 'authenticated'), (xu, 'qa-945-x@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA 945 Office', 'qa-945-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA 945 Librarian', 'qa-945-l@example.com', 'support') returning id into v_l;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA 945 Office', 14, v_o), (lu, 'staff', 'QA 945 Librarian', 14, v_l);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA 945 Student 1', 14, s[1]);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select 14, v_l, t.id, current_date - 1 from public.position_title t where t.school_id = 14 and t.access_type = 'librarian' order by t.id limit 1;

  -- A. the office opens it: separate hostel, mess and transport departments with split dues
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  v_run := public.open_clearance(v_batch, current_date + 30, null);
  reset role;
  if (select count(*) from acad.clearance_dept where school_id = 14 and source in ('hostel', 'mess', 'transport')) <> 3 then raise exception 'FAIL A1 hostel, mess, transport departments'; end if;
  select i.status, i.auto_amount, i.auto_note into r from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[1] and d.source = 'hostel';
  if r.status <> 'due' or r.auto_amount is not null or r.auto_note <> 'room not vacated' then raise exception 'FAIL A2 hostel: %', row_to_json(r); end if;
  select i.status, i.auto_amount, i.auto_note into r from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[1] and d.source = 'mess';
  if r.status <> 'due' or r.auto_amount <> 2400 or r.auto_note <> 'mess bills unpaid' then raise exception 'FAIL A3 mess: %', row_to_json(r); end if;
  if (select i.status from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[1] and d.source = 'fees') <> 'clear' then
    raise exception 'FAIL A4 the mess bill counted under accounts'; end if;
  if (select i.status from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[3] and d.source = 'transport') <> 'clear' then
    raise exception 'FAIL A5 transport not clear for a student with no bus'; end if;

  -- B. CampusTwin: academic departments yes, Operations departments no
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  select array_agg(i.id) into v_ids from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and d.source = 'none';
  if public.mark_clearance(v_ids, 'clear', null, 'No dues') <> cardinality(v_ids) then raise exception 'FAIL B1 office could not mark labs and sports'; end if;
  select i.id into v_item from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[1] and d.source = 'hostel';
  e := null; begin perform public.mark_clearance(array[v_item], 'clear', null, null); exception when others then e := sqlerrm; end;
  if e is null or e not like '%Eternity Operations%' then raise exception 'FAIL B2 CampusTwin marked the hostel row (%)', e; end if;
  select count(*) into n from public.clearance_board(v_run) b, jsonb_array_elements(b.items) x where x ->> 'home' = 'ops';
  if n <> 9 then raise exception 'FAIL B3 board shows % Operations cells, expected 9', n; end if;
  if exists (select 1 from unnest(public.clearance_my_depts()) d join acad.clearance_dept cd on cd.id = d where cd.source in ('hostel', 'mess', 'transport')) then
    raise exception 'FAIL B4 Operations departments offered for marking in CampusTwin'; end if;

  -- C. Operations: the office works every Operations area of its campus
  j := public.ops_clearance('hostel', true);
  if not (j ->> 'can_mark')::boolean or (select count(*) from jsonb_array_elements(j -> 'rows') x where (x ->> 'run_id')::bigint = v_run) <> 3 then raise exception 'FAIL C1 hostel list %', j; end if;
  if public.ops_clearance_mark('hostel', array[v_item], 'due', 500, 'Broken chair') <> 1 then raise exception 'FAIL C2 hostel mark'; end if;
  select status, amount, decided_in, decided_by into r from acad.clearance_item where id = v_item;
  if r.status <> 'due' or r.amount <> 500 or r.decided_in <> 'ops' or r.decided_by <> v_o then raise exception 'FAIL C3 hostel row %', row_to_json(r); end if;
  perform public.refresh_clearance(v_run);
  if (select amount from acad.clearance_item where id = v_item) <> 500 then raise exception 'FAIL C4 an Operations mark was overwritten'; end if;
  ok := false; begin
    perform public.ops_clearance_mark('hostel', array[(select i.id from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and i.student_id = s[1] and d.source = 'mess')], 'clear');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL C5 a mess row marked through hostel'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (public.ops_clearance('hostel') ->> 'can')::boolean then raise exception 'FAIL C6 the librarian sees hostel clearance'; end if;
  ok := false; begin perform public.ops_clearance_mark('hostel', array[v_item], 'clear'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL C7 the librarian marked hostel'; end if;
  reset role;

  -- D. Placement: a confirmed link adds the department; the coordinator marks it there only
  v_acc := core.account_of_org((select org_id from public.school where id = 14));
  insert into core.organisation (name, kind, account_id) values ('QA 945 Placement', 'college', v_acc) returning id into po;
  select id into v_plan from core.plan where product_code = 'placement' order by id limit 1;
  insert into core.subscription (org_id, product_code, plan_id, status) values (po, 'placement', v_plan, 'active');
  insert into plc.role_grant (org_id, user_id, role) values (po, pu, 'coordinator');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (v_acc, 14, 'placement', po, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into acad.clearance_dept (school_id, code, name, source, sort) values (14, 'placement', 'Training and placement', 'placement', 70);
  perform app.clearance_fill(v_run);
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := plc.clearance_list(po);
  if not (j ->> 'can_mark')::boolean or (select count(*) from jsonb_array_elements(j -> 'rows') x where (x ->> 'run_id')::bigint = v_run) <> 3 then raise exception 'FAIL D1 placement list %', j; end if;
  select array_agg((x ->> 'id')::bigint) into v_ids from jsonb_array_elements(j -> 'rows') x where (x ->> 'run_id')::bigint = v_run;
  if plc.clearance_mark(po, v_ids, 'clear', null, 'No bond') <> 3 then raise exception 'FAIL D2 placement mark'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  ok := false; begin perform plc.clearance_mark(po, v_ids, 'due', 10, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL D3 a stranger marked placement'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  ok := false; begin perform public.mark_clearance(v_ids, 'due', 10, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL D4 CampusTwin marked placement'; end if;
  reset role;

  -- E. Finance: the campus's fees move to Finance books; accounts move with them
  insert into core.organisation (name, kind, account_id) values ('QA 945 Books', 'college', v_acc) returning id into fo;
  select id into v_plan from core.plan where product_code = 'finance' order by id limit 1;
  insert into core.subscription (org_id, product_code, plan_id, status) values (fo, 'finance', v_plan, 'active');
  insert into fin.role_grant (org_id, user_id, role) values (fo, au, 'accountant');
  insert into fees.cutover (school_id, source, org_id) values (14, 'fin', fo)
  on conflict (school_id) do update set source = 'fin', org_id = excluded.org_id;
  select array_agg(i.id) into v_ids from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id where i.run_id = v_run and d.source = 'fees';
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  e := null; begin perform public.mark_clearance(v_ids, 'clear', null, null); exception when others then e := sqlerrm; end;
  if e is null or e not like '%Eternity Finance%' then raise exception 'FAIL E1 CampusTwin marked Finance-kept accounts (%)', e; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := fin.clearance_list(fo);
  if not (j ->> 'can_mark')::boolean or (select count(*) from jsonb_array_elements(j -> 'rows') x where (x ->> 'run_id')::bigint = v_run) <> 3 or j -> 'money' is null then raise exception 'FAIL E2 finance list %', j; end if;
  if fin.clearance_mark(fo, v_ids, 'clear', null, 'Deposit adjusted') <> 3 then raise exception 'FAIL E3 finance mark'; end if;
  reset role;
  if (select count(*) from acad.clearance_item where id = any(v_ids) and decided_in = 'finance' and decided_by is null and decided_user = au) <> 3 then raise exception 'FAIL E4 who marked'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  ok := false; begin perform fin.clearance_list(fo); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL E5 a stranger read Finance clearance'; end if;
  reset role;

  -- F. the student: one combined status, every department in it
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  select count(*) into n from public.student_clearance(s[1]);
  if n <> (select count(*) from acad.clearance_dept where school_id = 14 and active) then raise exception 'FAIL F1 student sees % departments', n; end if;
  select status, amount, note into r from public.student_clearance(s[1]) where dept = 'Hostel';
  if r.status <> 'due' or r.amount <> 500 or r.note <> 'Broken chair' then raise exception 'FAIL F2 student hostel line %', row_to_json(r); end if;
  ok := false; begin perform public.ops_clearance_mark('hostel', array[v_item], 'clear'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL F3 the student marked'; end if;
  reset role;
  raise notice 'test-0945 OK';
end $t$;
rollback;
