-- Self-test for 0319 (Operations front desk, gates and stores) on a throwaway campus "Sample — gate". Rolled back.
-- Core acceptance: staff of gate A cannot read or work gate B's visitors, passes, desk log or movements; store A's
-- staff cannot read or move store B's stock; heads see every unit; CampusTwin's office still works as before.
begin;
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
do $$
declare
  v_slug text := 'sample-ops-d-gate-selftest'; v_school bigint;
  u_ga uuid := gen_random_uuid(); u_gb uuid := gen_random_uuid(); u_fdh uuid := gen_random_uuid(); u_office uuid := gen_random_uuid();
  u_mgmt uuid := gen_random_uuid(); u_sa uuid := gen_random_uuid(); u_sah uuid := gen_random_uuid(); u_sb uuid := gen_random_uuid(); u_teacher uuid := gen_random_uuid();
  s_ga bigint; s_gb bigint; s_fdh bigint; s_office bigint; s_mgmt bigint; s_sa bigint; s_sah bigint; s_sb bigint; s_teacher bigint;
  g_a bigint; g_b bigint; st_a bigint; st_b bigint; v_mess bigint; v_main_gate bigint;
  v_stu bigint; v_stu2 bigint; v_year bigint; v_class bigint; v_sec bigint; v_tok text := md5('qa-opsd-card');
  v_vis_b bigint; v_pass bigint; v_pass_b bigint; v_log bigint; it_a bigint; it_b bigint; v_pr bigint; j jsonb; n int; v bigint;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — gate', v_slug, true) returning id into v_school;
  insert into public.staff (school_id, full_name, email, role, employee_code) values (v_school, 'QA Gate A', 'qa-opsd-ga@example.com', 'support', 'QAG-A') returning id into s_ga;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Desk B', 'qa-opsd-gb@example.com', 'support') returning id into s_gb;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Front Desk Head', 'qa-opsd-fh@example.com', 'support') returning id into s_fdh;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Office', 'qa-opsd-go@example.com', 'office') returning id into s_office;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Management', 'qa-opsd-gm@example.com', 'management') returning id into s_mgmt;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Store A', 'qa-opsd-sa@example.com', 'support') returning id into s_sa;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Store A Head', 'qa-opsd-sh@example.com', 'support') returning id into s_sah;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Store B', 'qa-opsd-sb@example.com', 'support') returning id into s_sb;
  insert into public.staff (school_id, full_name, email, role, employee_code) values (v_school, 'QA Teacher', 'qa-opsd-gt@example.com', 'subject_teacher', 'QAG-T') returning id into s_teacher;
  insert into auth.users (id, email, aud, role) values
    (u_ga, 'qa-opsd-ga@example.com', 'authenticated', 'authenticated'), (u_gb, 'qa-opsd-gb@example.com', 'authenticated', 'authenticated'),
    (u_fdh, 'qa-opsd-fh@example.com', 'authenticated', 'authenticated'), (u_office, 'qa-opsd-go@example.com', 'authenticated', 'authenticated'),
    (u_mgmt, 'qa-opsd-gm@example.com', 'authenticated', 'authenticated'), (u_sa, 'qa-opsd-sa@example.com', 'authenticated', 'authenticated'),
    (u_sah, 'qa-opsd-sh@example.com', 'authenticated', 'authenticated'), (u_sb, 'qa-opsd-sb@example.com', 'authenticated', 'authenticated'),
    (u_teacher, 'qa-opsd-gt@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_ga, 'staff', 'QA Gate A', v_school, s_ga), (u_gb, 'staff', 'QA Desk B', v_school, s_gb), (u_fdh, 'staff', 'QA Front Desk Head', v_school, s_fdh),
    (u_office, 'staff', 'QA Office', v_school, s_office), (u_mgmt, 'staff', 'QA Management', v_school, s_mgmt), (u_sa, 'staff', 'QA Store A', v_school, s_sa),
    (u_sah, 'staff', 'QA Store A Head', v_school, s_sah), (u_sb, 'staff', 'QA Store B', v_school, s_sb), (u_teacher, 'staff', 'QA Teacher', v_school, s_teacher);
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'gate', 'North Gate') returning id into g_a;
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'gate', 'Reception') returning id into g_b;
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'store', 'General Store') returning id into st_a;
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'store', 'Kitchen Store') returning id into st_b;
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'mess', 'QA Mess') returning id into v_mess;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values
    (v_school, g_a, s_ga, 'staff'), (v_school, g_b, s_gb, 'staff'), (v_school, st_a, s_sa, 'staff'), (v_school, st_a, s_sah, 'head'), (v_school, st_b, s_sb, 'staff');
  insert into ops.ops_role_grant (school_id, staff_id, role) values (v_school, s_fdh, 'front_desk_head');
  -- a student with a class and an ID card
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (v_school, 'QA year', current_date - 100, current_date + 200, true) returning id into v_year;
  insert into public.class (school_id, name, level, stage) values (v_school, 'QA 5', 5, (select stage from public.class limit 1)) returning id into v_class;
  insert into public.section (school_id, class_id, name) values (v_school, v_class, 'A') returning id into v_sec;
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-G-1', 'QA Pupil One') returning id into v_stu;
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-G-2', 'QA Pupil Two') returning id into v_stu2;
  -- 0652: the uncle is on pupil one's pick-up list (otherwise the gate asks for a written ID check)
  insert into ops.pickup_person (school_id, student_id, name, relation) values (v_school, v_stu, 'QA Uncle', 'Uncle');
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (v_school, v_stu, v_year, v_sec, 'active'), (v_school, v_stu2, v_year, v_sec, 'active');
  insert into public.id_card (school_id, student_id, academic_year_id, verify_token, status) values (v_school, v_stu, v_year, v_tok, 'active');

  ---------------------------------------------------------------- the office (CampusTwin) keeps working; rows land at the Main Gate
  perform pg_temp.act_as(u_office, 'qa-opsd-go@example.com', v_slug); set local role authenticated;
  insert into ops.visitor (name, purpose) values ('QA Old Visitor', 'Meeting') returning id into v;
  v_main_gate := (select ops_unit_id from ops.visitor where id = v);
  if v_main_gate is null or (select code from ops.ops_unit where id = v_main_gate) <> 'MAIN' then raise exception 'FAIL CampusTwin visitor not at Main Gate'; end if;
  insert into ops.gate_pass (student_id, reason, pickup_name, leave_at) values (v_stu, 'Dentist', 'QA Father', now() + interval '1 hour') returning id into v;
  update ops.gate_pass set status = 'approved', decided_by = s_office where id = v;
  if (select status from ops.gate_pass where id = v) <> 'approved' then raise exception 'FAIL office approve'; end if;
  insert into ops.inventory_item (name, unit, min_stock) values ('QA chalk', 'box', 2) returning id into v;
  if (select code from ops.ops_unit where id = (select store_unit_id from ops.inventory_item where id = v)) <> 'MAIN' then raise exception 'FAIL CampusTwin item not in Main Store'; end if;
  reset role;

  ---------------------------------------------------------------- desk B: a visitor, a pass, a log entry (for A not to see)
  perform pg_temp.act_as(u_gb, 'qa-opsd-gb@example.com', v_slug); set local role authenticated;
  insert into ops.visitor (name, badge_no, ops_unit_id) values ('QA Visitor B', 'B-7', g_b) returning id into v_vis_b;
  insert into ops.gate_pass (student_id, reason, pickup_name, leave_at, ops_unit_id) values (v_stu2, 'Fever', 'QA Mother', now() + interval '1 hour', g_b) returning id into v_pass_b;
  insert into ops.front_desk_log (ops_unit_id, kind, name, subject) values (g_b, 'key', 'QA Lab Asst', 'Lab 3') returning id into v_log;
  begin insert into ops.visitor (name, ops_unit_id) values ('QA Rogue', g_a); raise exception 'FAIL B signed a visitor in at A';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- gate A: own gate only
  perform pg_temp.act_as(u_ga, 'qa-opsd-ga@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.visitor where id = v_vis_b) <> 0 or (select count(*) from ops.gate_pass where id = v_pass_b) <> 0
     or (select count(*) from ops.front_desk_log where id = v_log) <> 0 then raise exception 'FAIL gate A reads desk B'; end if;
  update ops.visitor set out_at = now() where id = v_vis_b;
  update ops.front_desk_log set status = 'closed' where id = v_log;
  begin update ops.gate_pass set status = 'approved' where id = v_pass_b; exception when others then null; end;
  -- a pass at A, approved by A's staff (the extended rules)
  insert into ops.gate_pass (student_id, reason, pickup_name, pickup_relation, leave_at, ops_unit_id) values (v_stu, 'Wedding', 'QA Uncle', 'Uncle', now() + interval '30 minutes', g_a) returning id into v_pass;
  -- 0422 (D-H1): A's staff raised it, so they cannot approve it; the front desk head does (decided_by comes from the session)
  begin update ops.gate_pass set status = 'approved' where id = v_pass; raise exception 'FAIL gate staff approved their own pass';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(u_fdh, 'qa-opsd-fh@example.com', v_slug); set local role authenticated;
  update ops.gate_pass set status = 'approved', decided_by = s_ga where id = v_pass;
  reset role;
  if (select decided_by from ops.gate_pass where id = v_pass) <> s_fdh then raise exception 'FAIL decided_by not from the session'; end if;
  perform pg_temp.act_as(u_ga, 'qa-opsd-ga@example.com', v_slug); set local role authenticated;
  if (select status from ops.gate_pass where id = v_pass) <> 'approved' then raise exception 'FAIL head could not approve'; end if;
  begin update ops.gate_pass set ops_unit_id = g_b where id = v_pass; raise exception 'FAIL pass moved to a gate A does not work at';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- scans: card in (attendance), card out (pass -> left), stranger out (flagged), staff code, visitor badge, nonsense
  j := public.ops_gate_scan(g_a, 'https://x.campustwin.org/verify/' || v_tok, 'in');
  if not (j ->> 'ok')::boolean then raise exception 'FAIL card in %', j; end if;
  -- 0422 (D-H2): a typed admission number never uses the pass; the card does
  j := public.ops_gate_scan(g_a, 'QA-G-1', 'out');
  if coalesce((j ->> 'need_reason')::boolean, false) is not true then raise exception 'FAIL typed number accepted %', j; end if;
  j := public.ops_gate_scan(g_a, 'https://x.campustwin.org/verify/' || v_tok, 'out');
  if not (j ->> 'ok')::boolean or (select status from ops.gate_pass where id = v_pass) <> 'left' then raise exception 'FAIL pass out %', j; end if;
  j := public.ops_gate_scan(g_a, 'QA-G-2', 'out', true, 'No card');      -- pupil two: typed with a reason, a flagged hand entry (0422)
  if not coalesce((j ->> 'flagged')::boolean, false) then raise exception 'FAIL no-pass not flagged %', j; end if;
  if (public.ops_gate_scan(g_a, 'QAG-T', 'in') ->> 'ok')::boolean is not true then raise exception 'FAIL staff code'; end if;
  if (public.ops_gate_scan(g_a, 'nothing-here', 'in') ->> 'ok')::boolean then raise exception 'FAIL nonsense accepted'; end if;
  begin perform public.ops_gate_scan(g_b, 'QA-G-1', 'in'); raise exception 'FAIL A scanned at B';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into ops.gate_log (ops_unit_id, direction, subject, label, vehicle_no) values (g_a, 'in', 'vehicle', 'Water tanker', 'KA01AB1234');
  begin insert into ops.gate_log (ops_unit_id, direction, subject, label, source) values (g_a, 'in', 'other', 'Fake scan', 'scan'); raise exception 'FAIL manual row posed as a scan';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from ops.gate_log where ops_unit_id = g_a) <> 5 or (select count(*) from ops.gate_log where result = 'flagged') <> 1 then
    raise exception 'FAIL gate log %', (select count(*) from ops.gate_log where ops_unit_id = g_a);
  end if;
  if (public.ops_fd_summary() ->> 'flagged_today')::int <> 1 or (public.ops_fd_summary() ->> 'keys_out')::int <> 0 then raise exception 'FAIL A summary %', public.ops_fd_summary(); end if;
  reset role;
  if (select out_at from ops.visitor where id = v_vis_b) is not null or (select status from ops.front_desk_log where id = v_log) <> 'open'
     or (select status from ops.gate_pass where id = v_pass_b) <> 'requested' then raise exception 'FAIL gate A changed desk B rows'; end if;
  if extract(isodow from (now() at time zone 'Asia/Kolkata')) <> 7
     and not exists (select 1 from acad.attendance_record where student_id = v_stu and source = 'gate') then raise exception 'FAIL gate scan did not mark attendance'; end if;

  ---------------------------------------------------------------- desk B: badge scan signs the visitor out at any of B's gates
  perform pg_temp.act_as(u_gb, 'qa-opsd-gb@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.gate_log) <> 0 then raise exception 'FAIL B reads A movements'; end if;
  j := public.ops_gate_scan(g_b, 'B-7', 'out');
  if (select out_at from ops.visitor where id = v_vis_b) is null then raise exception 'FAIL badge sign-out %', j; end if;
  reset role;

  ---------------------------------------------------------------- front desk head: every gate; management reads only; teacher nothing
  perform pg_temp.act_as(u_fdh, 'qa-opsd-fh@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.gate_pass where id in (v_pass, v_pass_b)) <> 2 or (select count(*) from ops.gate_log where school_id = v_school) < 6 then raise exception 'FAIL head reads all gates'; end if;
  update ops.gate_pass set status = 'rejected', decision_note = 'Call parent' where id = v_pass_b;
  if (select status from ops.gate_pass where id = v_pass_b) <> 'rejected' then raise exception 'FAIL head decided pass'; end if;
  reset role;
  perform pg_temp.act_as(u_mgmt, 'qa-opsd-gm@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.front_desk_log where school_id = v_school) <> 1 then raise exception 'FAIL management reads desk log'; end if;
  begin perform public.ops_gate_scan(g_a, 'QA-G-1', 'in'); raise exception 'FAIL management scanned';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(u_teacher, 'qa-opsd-gt@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.gate_log) + (select count(*) from ops.front_desk_log) + (select count(*) from ops.visitor) <> 0 then raise exception 'FAIL teacher reads gate rows'; end if;
  reset role;

  ---------------------------------------------------------------- stores
  perform pg_temp.act_as(u_sb, 'qa-opsd-sb@example.com', v_slug); set local role authenticated;
  insert into ops.inventory_item (name, unit, min_stock, store_unit_id) values ('Rice', 'kg', 50, st_b) returning id into it_b;
  perform public.ops_inv_move(it_b, 'received', 100, 'Supplier');
  reset role;
  perform pg_temp.act_as(u_sa, 'qa-opsd-sa@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.inventory_item where id = it_b) <> 0 or (select count(*) from ops.inventory_move where item_id = it_b) <> 0 then raise exception 'FAIL store A reads store B'; end if;
  begin perform public.ops_inv_move(it_b, 'issued', 1); raise exception 'FAIL A issued B stock';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into ops.inventory_move (item_id, kind, qty) values (it_b, 'issued', 1); raise exception 'FAIL A moved B stock directly';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- same name in two stores is fine now
  insert into ops.inventory_item (name, unit, min_stock, reorder_qty, store_unit_id) values ('Rice', 'kg', 10, 40, st_a) returning id into it_a;
  j := public.ops_inv_import(st_a, '[{"name":"Soap","unit":"bar","min_stock":"5","opening":"12"},{"name":"rice","unit":"kg","min_stock":"20"},{"name":""},{"name":"Soap"}]'::jsonb);
  if (j ->> 'added')::int <> 1 or (j ->> 'updated')::int <> 1 or (j ->> 'failed')::int <> 2 then raise exception 'FAIL item import %', j; end if;
  if (select stock from ops.inventory_item where store_unit_id = st_a and name = 'Soap') <> 12 or (select min_stock from ops.inventory_item where id = it_a) <> 20 then raise exception 'FAIL import values'; end if;
  perform public.ops_inv_move(it_a, 'received', 30);
  perform public.ops_inv_move(it_a, 'issued', 15, 'Cook', 'Kitchen', v_mess);
  if (select stock from ops.inventory_item where id = it_a) <> 15 then raise exception 'FAIL stock after moves'; end if;
  if (select store_unit_id from ops.inventory_move where item_id = it_a and kind = 'issued') <> st_a then raise exception 'FAIL move store'; end if;
  begin perform public.ops_inv_move(it_a, 'issued', 100); raise exception 'FAIL stock below zero';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_inv_move(it_a, 'adjusted', -1); raise exception 'FAIL staff adjusted stock';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into ops.inventory_move (item_id, kind, qty) values (it_a, 'adjusted', -1); raise exception 'FAIL staff wrote off stock directly';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if not exists (select 1 from public.ops_inv_targets() where id = v_mess) or not exists (select 1 from public.ops_inv_targets() where id = st_b) then raise exception 'FAIL store targets'; end if;
  if (select sum(qty) from public.ops_inv_consumption(st_a, current_date - 1, current_date) where to_unit = 'QA Mess') <> 15 then raise exception 'FAIL consumption'; end if;
  if not exists (select 1 from public.ops_inv_reorder(st_a) where item_id = it_a) then raise exception 'FAIL reorder list'; end if;
  -- counting: any difference needs the head (0425, D-M5)
  begin perform public.ops_inv_count(st_a, jsonb_build_array(jsonb_build_object('item_id', it_a, 'counted', '16'))); raise exception 'FAIL staff posted a surplus';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_inv_count(st_a, jsonb_build_array(jsonb_build_object('item_id', it_a, 'counted', '10'))); raise exception 'FAIL staff posted a shortfall';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- a transfer needs a role at the receiving store (0425, D-L6): A's staff are refused, the office does it
  begin perform public.ops_inv_transfer(it_a, st_b, 6); raise exception 'FAIL transfer into a store A does not work at';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(u_sah, 'qa-opsd-sh@example.com', v_slug); set local role authenticated;
  j := public.ops_inv_count(st_a, jsonb_build_array(jsonb_build_object('item_id', it_a, 'counted', '16')));
  reset role;
  if (select stock from ops.inventory_item where id = it_a) <> 16 then raise exception 'FAIL head count surplus'; end if;
  perform pg_temp.act_as(u_office, 'qa-opsd-go@example.com', v_slug); set local role authenticated;
  perform public.ops_inv_transfer(it_a, st_b, 6);
  reset role;
  if (select stock from ops.inventory_item where id = it_a) <> 10 then raise exception 'FAIL transfer out'; end if;
  insert into ops.pur_setting (school_id, approvals_on) values (v_school, true) on conflict (school_id) do update set approvals_on = true;
  perform pg_temp.act_as(u_sa, 'qa-opsd-sa@example.com', v_slug); set local role authenticated;
  -- purchase request: raise, cannot approve own as staff
  -- 0850: the old one-item request table is a read-only archive; store requests are pur_request with store_unit_id
  -- (approval chain, quotations, PO and goods receipt are covered end to end by test-0850)
  begin insert into ops.inventory_purchase_request (store_unit_id, item_id, item_name, qty, unit, est_cost) values (st_a, it_a, 'Rice', 50, 'kg', 2500); raise exception 'FAIL old request table still writable';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  v_pr := public.pur_request_save(jsonb_build_object('store_unit_id', st_a, 'purpose', 'Kitchen stock', 'lines', jsonb_build_array(jsonb_build_object('item_id', it_a, 'qty', 50, 'est_rate', 50))));
  perform public.pur_request_submit(v_pr);
  begin perform public.pur_request_decide(v_pr, 'approve'); raise exception 'FAIL staff approved';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update ops.pur_request set status = 'approved' where id = v_pr; if found then raise exception 'FAIL direct approve'; end if;
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if (select status from ops.pur_request where id = v_pr) <> 'pending' then raise exception 'FAIL store request not pending'; end if;
  if (select stock from ops.inventory_item where id = it_b) <> 106 then raise exception 'FAIL transfer in (same name in B) %', (select stock from ops.inventory_item where id = it_b); end if;

  perform pg_temp.act_as(u_sah, 'qa-opsd-sh@example.com', v_slug); set local role authenticated;
  perform public.pur_request_decide(v_pr, 'approve', 'OK');
  reset role;
  if not exists (select 1 from ops.pur_step where request_id = v_pr and status = 'approved' and decided_by = s_sah) then raise exception 'FAIL store head approval'; end if;
  perform pg_temp.act_as(u_sah, 'qa-opsd-sh@example.com', v_slug); set local role authenticated;
  j := public.ops_inv_count(st_a, jsonb_build_array(jsonb_build_object('item_id', it_a, 'counted', '7', 'note', 'spilt')));
  if (select stock from ops.inventory_item where id = it_a) <> 7 then raise exception 'FAIL head shortfall'; end if;
  if (select count(*) from ops.inventory_count where store_unit_id = st_a) <> 2 then raise exception 'FAIL count lines'; end if;
  if (public.ops_inv_summary(st_a) ->> 'items')::int <> 2 then raise exception 'FAIL store summary %', public.ops_inv_summary(st_a); end if;
  reset role;
  if not exists (select 1 from ops.ops_audit where action = 'stock_check_posted') then raise exception 'FAIL store audit'; end if;

  select count(*) into n from pg_trigger where tgname = 'trg_log_change' and tgrelid in ('ops.front_desk_log'::regclass, 'ops.gate_log'::regclass,
    'ops.inventory_purchase_request'::regclass, 'ops.inventory_count'::regclass, 'ops.gate_pass'::regclass,
    'ops.inventory_item'::regclass, 'ops.inventory_move'::regclass);
  if n <> 7 then raise exception 'FAIL audit triggers %', n; end if;
  -- 0425 (D-M8): the visitor change log is back; the retention job runs with audit.quiet so ID details are not copied
  if not exists (select 1 from pg_trigger where tgname = 'trg_log_change' and tgrelid = 'ops.visitor'::regclass) then raise exception 'FAIL visitor change log missing'; end if;
  if exists (select 1 from cron.job where jobname = 'visitor-retention' and position('audit.quiet' in command) = 0) then raise exception 'FAIL visitor retention not quiet'; end if;
  if has_function_privilege('anon', 'public.ops_gate_scan(bigint, text, text, boolean, text)', 'execute')
     or has_function_privilege('authenticated', 'app._opsd_unit_of(bigint, bigint, text)', 'execute') then raise exception 'FAIL grants too wide'; end if;
  perform pg_temp.act_as(u_ga, 'qa-opsd-ga@example.com', v_slug); set local role authenticated;
  if exists (select 1 from public.ops_fd_passes(null, 'recent') where unit_id <> g_a) or not exists (select 1 from public.ops_fd_passes(g_a, 'recent') where id = v_pass) then raise exception 'FAIL pass list scope'; end if;
  reset role;
  perform pg_temp.act_as(u_fdh, 'qa-opsd-fh@example.com', v_slug); set local role authenticated;
  if (select count(*) from public.ops_fd_passes(null, 'recent')) <> 3 then raise exception 'FAIL head pass list'; end if;
  reset role;
  raise notice '0319 gate and stores ok';
end $$;
rollback;
