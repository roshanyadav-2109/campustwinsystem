-- Self-test for 0422 (the High findings of ops-review1.md, and the mess close M1/M2). Rolled back. One regression per finding.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
create or replace function pg_temp.mk(p_school bigint, p_name text, p_email text, p_role text default 'support') returns table (u uuid, s bigint) language plpgsql as $$
declare v_u uuid := gen_random_uuid(); v_s bigint;
begin
  insert into public.staff (school_id, full_name, email, role, employee_code) values (p_school, p_name, p_email, p_role::public.staff_role, upper(left(md5(p_email), 8))) returning id into v_s;
  insert into auth.users (id, email, aud, role) values (v_u, p_email, 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values (v_u, 'staff', p_name, p_school, v_s);
  return query select v_u, v_s;
end $$;
do $$
declare
  v_slug text := 'sample-opsg-highs'; v_school bigint; v_year bigint; v_class bigint; v_sec bigint; v_stu bigint; v_tok text := md5('qa-opsg-card');
  a record; b record; nobody record; messhead record; ga record; gb record; lib record; libhead record; zs record; zh record; tech record;
  v_hostel bigint; v_mess bigint; g bigint; v_lib bigint; v_zone bigint; v_bill bigint; v_pass bigint; v_book bigint; v_iss bigint; v_iss2 bigint;
  v_asset bigint; v_wo bigint; j jsonb; n int; v_month date := (date_trunc('month', current_date) - interval '1 month')::date;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — Ops G highs', v_slug, true) returning id into v_school;
  select * into nobody from pg_temp.mk(v_school, 'QA Nobody', 'qa-opsg-h-no@example.com');
  select * into messhead from pg_temp.mk(v_school, 'QA Mess Head', 'qa-opsg-h-mh@example.com');
  select * into ga from pg_temp.mk(v_school, 'QA Gate A', 'qa-opsg-h-ga@example.com');
  select * into gb from pg_temp.mk(v_school, 'QA Gate B', 'qa-opsg-h-gb@example.com');
  select * into lib from pg_temp.mk(v_school, 'QA Librarian', 'qa-opsg-h-lb@example.com');
  select * into zs from pg_temp.mk(v_school, 'QA Zone Clerk', 'qa-opsg-h-zs@example.com');
  select * into zh from pg_temp.mk(v_school, 'QA Zone Head', 'qa-opsg-h-zh@example.com');
  select * into tech from pg_temp.mk(v_school, 'QA Technician', 'qa-opsg-h-te@example.com');
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (v_school, 'QA year', current_date - 200, current_date + 200, true) returning id into v_year;
  insert into public.class (school_id, name, level, stage) values (v_school, 'QA 6', 6, (select stage from public.class limit 1)) returning id into v_class;
  insert into public.section (school_id, class_id, name) values (v_school, v_class, 'A') returning id into v_sec;
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-H-1', 'QA Pupil H') returning id into v_stu;
  -- 0652: the father is on the pick-up list (otherwise the gate asks for a written ID check)
  insert into ops.pickup_person (school_id, student_id, name, relation) values (v_school, v_stu, 'QA Father', 'Father');
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (v_school, v_stu, v_year, v_sec, 'active');
  insert into public.id_card (school_id, student_id, academic_year_id, verify_token, status) values (v_school, v_stu, v_year, v_tok, 'active');

  ---------------------------------------------------------------- H1: a non-hostel login learns nothing
  insert into ops.hostel (school_id, name, kind) values (v_school, 'QA Hostel', 'boys') returning id into v_hostel;
  perform pg_temp.act_as(nobody.u, 'qa-opsg-h-no@example.com', v_slug); set local role authenticated;
  begin perform * from public.ops_hostel_checkin(v_hostel, 'in', 'QA-H-1'); raise exception 'FAIL H1 outsider used the hostel desk';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like 'Only the hostel staff%' then raise exception 'FAIL H1 wrong refusal: %', sqlerrm; end if; end;
  reset role;

  ---------------------------------------------------------------- H2 / M1: stale drafts refused, cancelled bills kept
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'mess', 'QA Mess') returning id into v_mess;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_mess, messhead.s, 'head');
  insert into ops.mess_setting (unit_id, school_id, billing, rate_breakfast, rate_lunch, rate_snacks, rate_dinner, monthly_rate, rebate_min_days, meals)
  values (v_mess, v_school, 'per_meal', 20, 40, 15, 40, 3000, 5, 15);
  insert into ops.mess_plan (school_id, mess_id, student_id, from_date, meals) values (v_school, v_mess, v_stu, v_month, 15);
  -- a preview draft made during the month
  insert into ops.mess_bill (school_id, mess_id, student_id, month, meals, amount, created_at) values (v_school, v_mess, v_stu, v_month, 3, 0, v_month + 3) returning id into v_bill;
  perform pg_temp.act_as(messhead.u, 'qa-opsg-h-mh@example.com', v_slug); set local role authenticated;
  begin perform public.mess_post_bills(v_month, v_mess); raise exception 'FAIL H2 posted a stale draft';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.mess_close_month(v_mess, v_month);
  reset role;
  if (select count(*) from ops.mess_bill where mess_id = v_mess and status = 'draft') <> 1 then raise exception 'FAIL close did not remake the draft'; end if;
  perform pg_temp.act_as(messhead.u, 'qa-opsg-h-mh@example.com', v_slug); set local role authenticated;
  n := public.mess_post_bills(v_month, v_mess);
  reset role;
  if n <> 1 then raise exception 'FAIL H2 fresh draft not posted (%)', n; end if;
  update ops.mess_bill set status = 'cancelled', cancel_reason = 'QA' where mess_id = v_mess;
  perform pg_temp.act_as(messhead.u, 'qa-opsg-h-mh@example.com', v_slug); set local role authenticated;
  perform public.mess_close_month(v_mess, v_month);
  reset role;
  if (select count(*) from ops.mess_bill where mess_id = v_mess) <> 1 or (select status from ops.mess_bill where mess_id = v_mess) <> 'cancelled' then
    raise exception 'FAIL M1 cancelled bill was remade'; end if;

  ---------------------------------------------------------------- D-H1: no self-approval; decided_by from the session
  -- leave_at = now(): the scan below accepts a pass from an hour before leave_at on the same IST day, so the test must not depend on the hour
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'gate', 'QA Gate') returning id into g;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, g, ga.s, 'staff'), (v_school, g, gb.s, 'staff');
  perform pg_temp.act_as(ga.u, 'qa-opsg-h-ga@example.com', v_slug); set local role authenticated;
  insert into ops.gate_pass (student_id, reason, pickup_name, leave_at, ops_unit_id, requested_by) values (v_stu, 'QA dentist', 'QA Father', now(), g, ga.u) returning id into v_pass;
  begin update ops.gate_pass set status = 'approved' where id = v_pass; raise exception 'FAIL D-H1 gate staff approved own pass';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(gb.u, 'qa-opsg-h-gb@example.com', v_slug); set local role authenticated;
  update ops.gate_pass set status = 'approved', decided_by = ga.s where id = v_pass;
  reset role;
  if (select decided_by from ops.gate_pass where id = v_pass) <> gb.s then raise exception 'FAIL D-H1 decided_by taken from the client'; end if;

  ---------------------------------------------------------------- D-H2: typed admission number is a hand entry
  perform pg_temp.act_as(ga.u, 'qa-opsg-h-ga@example.com', v_slug); set local role authenticated;
  j := public.ops_gate_scan(g, 'QA-H-1', 'out', true);
  if coalesce((j ->> 'need_reason')::boolean, false) is not true then raise exception 'FAIL D-H2 typed number accepted without a reason: %', j; end if;
  j := public.ops_gate_scan(g, 'QA-H-1', 'out', true, 'Card left at home');
  reset role;
  if (select status from ops.gate_pass where id = v_pass) <> 'approved' then raise exception 'FAIL D-H2 typed number used the pass'; end if;
  if not exists (select 1 from ops.gate_log where student_id = v_stu and source = 'manual' and result = 'flagged') then raise exception 'FAIL D-H2 hand entry not flagged'; end if;
  perform pg_temp.act_as(ga.u, 'qa-opsg-h-ga@example.com', v_slug); set local role authenticated;
  j := public.ops_gate_scan(g, 'QA-H-1', 'in', true, 'Card left at home');
  reset role;
  if exists (select 1 from acad.attendance_record where student_id = v_stu) then raise exception 'FAIL D-H2 typed number marked attendance'; end if;
  perform pg_temp.act_as(ga.u, 'qa-opsg-h-ga@example.com', v_slug); set local role authenticated;
  j := public.ops_gate_scan(g, 'https://x.example/verify/' || v_tok, 'out', true);
  reset role;
  if (select status from ops.gate_pass where id = v_pass) <> 'left' then raise exception 'FAIL D-H2 card scan did not use the pass: %', j; end if;

  ---------------------------------------------------------------- D-H3: a non-library unit id is refused
  perform pg_temp.act_as(messhead.u, 'qa-opsg-h-mh@example.com', v_slug); set local role authenticated;
  begin perform public.ops_lib_member(v_mess, 'student', v_stu); raise exception 'FAIL D-H3 mess head read a library member';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_lib_door(v_mess, 'QA-H-1'); raise exception 'FAIL D-H3 mess head wrote the library door log';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- D-H4: fines
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'library', 'QA Library') returning id into v_lib;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_lib, lib.s, 'staff');
  insert into ops.library_book (school_id, accession_no, title, author, category, library_branch_id) values (v_school, 'QA-ACC-1', 'QA Book', 'QA Author', 'General', v_lib) returning id into v_book;
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on, returned_on, fine_amount, library_branch_id)
  values (v_school, v_book, v_stu, current_date - 30, current_date - 16, current_date - 1, 15, v_lib) returning id into v_iss;
  insert into ops.library_issue (school_id, book_id, staff_id, issued_on, due_on, returned_on, fine_amount, library_branch_id)
  values (v_school, v_book, lib.s, current_date - 30, current_date - 16, current_date - 1, 15, v_lib) returning id into v_iss2;
  perform pg_temp.act_as(lib.u, 'qa-opsg-h-lb@example.com', v_slug); set local role authenticated;
  begin perform public.ops_lib_fine(v_iss, 'paid'); raise exception 'FAIL D-H4 paid without an amount';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_lib_fine(v_iss2, 'paid', null, 15); raise exception 'FAIL D-H4 settled own fine';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_lib_fine(v_iss, 'paid', null, 15);
  reset role;
  if not exists (select 1 from ops.ops_audit where school_id = v_school and action = 'fine_paid' and entity_id = v_iss::text) then raise exception 'FAIL D-H4 not audited'; end if;

  ---------------------------------------------------------------- E-H1: assets
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'facility_zone', 'QA Zone') returning id into v_zone;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, v_zone, zs.s, 'staff'), (v_school, v_zone, zh.s, 'head'), (v_school, v_zone, tech.s, 'staff');
  insert into ops.asset (school_id, unit_id, code, name, category, purchase_value, status) values (v_school, v_zone, 'QA-A-1', 'QA Projector', 'it', 50000, 'in_use') returning id into v_asset;
  perform pg_temp.act_as(zs.u, 'qa-opsg-h-zs@example.com', v_slug); set local role authenticated;
  begin update ops.asset set status = 'written_off' where id = v_asset; raise exception 'FAIL E-H1 clerk wrote off';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update ops.asset set purchase_value = 1 where id = v_asset; raise exception 'FAIL E-H1 clerk revalued';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from ops.asset where id = v_asset; exception when others then null; end;
  reset role;
  if not exists (select 1 from ops.asset where id = v_asset) then raise exception 'FAIL E-H1 clerk deleted an asset'; end if;
  perform pg_temp.act_as(zh.u, 'qa-opsg-h-zh@example.com', v_slug); set local role authenticated;
  update ops.asset set status = 'written_off' where id = v_asset;
  reset role;
  if not exists (select 1 from ops.ops_audit where school_id = v_school and action = 'asset_written_off') then raise exception 'FAIL E-H1 write-off not audited'; end if;

  ---------------------------------------------------------------- E-H2: finished work orders locked
  update ops.asset set status = 'in_use' where id = v_asset;
  perform pg_temp.act_as(zh.u, 'qa-opsg-h-zh@example.com', v_slug); set local role authenticated;
  v_wo := public.create_work_order(v_zone, 'QA lamp', 'electrical', 'normal', tech.s, null, null, v_asset);
  reset role;
  perform pg_temp.act_as(tech.u, 'qa-opsg-h-te@example.com', v_slug); set local role authenticated;
  perform public.work_order_update(v_wo, 'done', null, 500, 0);
  reset role;
  update ops.ops_unit_staff set unit_role = 'viewer' where unit_id = v_zone and staff_id = tech.s;  -- the technician is only the assignee now
  perform pg_temp.act_as(tech.u, 'qa-opsg-h-te@example.com', v_slug); set local role authenticated;
  begin perform public.work_order_update(v_wo, null, null, 5000, null); raise exception 'FAIL E-H2 assignee changed costs after done';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(zs.u, 'qa-opsg-h-zs@example.com', v_slug); set local role authenticated;
  begin perform public.work_order_update(v_wo, null, 'QA', 5000, null); raise exception 'FAIL E-H2 clerk changed costs after done';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(zh.u, 'qa-opsg-h-zh@example.com', v_slug); set local role authenticated;
  begin perform public.work_order_update(v_wo, null, null, 700, null); raise exception 'FAIL E-H2 head corrected without a reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.work_order_update(v_wo, null, 'Invoice was 700', 700, null);
  reset role;
  if (select count(*) from ops.asset_event where work_order_id = v_wo) <> 1 or (select cost from ops.asset_event where work_order_id = v_wo) <> 700 then
    raise exception 'FAIL E-M2 asset history not one entry with the corrected cost'; end if;
  if not exists (select 1 from ops.ops_audit where school_id = v_school and action = 'work_cost_corrected') then raise exception 'FAIL E-H2 correction not audited'; end if;
  raise notice 'test-0422 passed';
end $$;
rollback;
