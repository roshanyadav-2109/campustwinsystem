-- Self-test for 0320 (Operations package E: facilities, bookings, maintenance, work orders, assets, preventive work).
-- Westbridge North (14, has hostel rooms). Everything is rolled back. Every failed check raises.
--  * zone scoping: zone B staff cannot read zone A's requests, work orders, bookings or assets; a technician with no unit
--    reads only the work order assigned to them; a teacher reads only their own bookings and requests
--  * booking: a classroom is approved at once, a hall waits; overlapping approved bookings are refused (also on approve);
--    weekly repeats make one row per week; a teacher cannot approve; busy times hide other people's purposes
--  * a student reports problems only for their own allocated hostel room
--  * work order: assign, start, parts from stores (stock goes down, too much is refused), done -> requester confirms
--  * SLA overdue list, preventive schedule makes one work order per due date (twice-run safe), asset AMC/warranty counts
begin;
do $$ declare
  hu uuid := gen_random_uuid(); bu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); t2u uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); su uuid := gen_random_uuid();
  v_head bigint; v_bstaff bigint; v_t bigint; v_t2 bigint; v_tech bigint; v_stu bigint; v_room bigint; v_other_room bigint;
  v_za bigint; v_zb bigint; v_cls bigint; v_hall bigint; v_bfac bigint; r jsonb; v_b bigint; v_b2 bigint; n bigint; ok boolean; v_req bigint; v_sreq bigint; v_breq bigint;
  v_wo bigint; v_item bigint; v_stock numeric; v_asset bigint; v_pm bigint; v_day timestamp; rec record;
begin
  -- the student: an allocated student at 14 without a login of their own
  select a.student_id, a.room_id into v_stu, v_room from public.hostel_allocation a
   where a.school_id = 14 and a.to_date is null and not exists (select 1 from public.profile p where p.student_id = a.student_id) order by a.id limit 1;
  if v_stu is null then raise exception 'SETUP no allocated student without a login at 14'; end if;
  select id into v_other_room from public.hostel_room where school_id = 14 and id <> v_room order by id desc limit 1;

  insert into auth.users (id, email, aud, role) values (hu, 'qa-fac-h@example.com', 'authenticated', 'authenticated'), (bu, 'qa-fac-b@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-fac-t@example.com', 'authenticated', 'authenticated'), (t2u, 'qa-fac-t2@example.com', 'authenticated', 'authenticated'),
    (xu, 'qa-fac-x@example.com', 'authenticated', 'authenticated'), (su, 'qa-fac-s@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Zone A Head', 'qa-fac-h@example.com', 'support') returning id into v_head;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Zone B Staff', 'qa-fac-b@example.com', 'support') returning id into v_bstaff;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Teacher', 'qa-fac-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Teacher Two', 'qa-fac-t2@example.com', 'subject_teacher') returning id into v_t2;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Technician', 'qa-fac-x@example.com', 'support') returning id into v_tech;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (hu, 'staff', 'QA Zone A Head', 14, v_head), (bu, 'staff', 'QA Zone B Staff', 14, v_bstaff),
    (tu, 'staff', 'QA Teacher', 14, v_t), (t2u, 'staff', 'QA Teacher Two', 14, v_t2), (xu, 'staff', 'QA Technician', 14, v_tech);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 14, v_stu);

  insert into public.ops_unit (school_id, kind, name) values (14, 'facility_zone', 'QA Zone A') returning id into v_za;
  insert into public.ops_unit (school_id, kind, name) values (14, 'facility_zone', 'QA Zone B') returning id into v_zb;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role, starts_on) values (14, v_za, v_head, 'head', current_date - 1), (14, v_zb, v_bstaff, 'staff', current_date - 1);
  insert into public.inventory_item (school_id, name, unit, min_stock, stock) values (14, 'QA Tube light', 'pcs', 1, 5) returning id into v_item;
  -- 0420: zone A draws from the store the item is in
  insert into public.ops_unit_store (school_id, unit_id, store_unit_id) select 14, v_za, i.store_unit_id from public.inventory_item i where i.id = v_item on conflict do nothing;

  -- ---------- zone A head: facilities, SLA, assets, schedules
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into public.facility (zone_unit_id, name, kind, capacity, bookable, needs_approval) values (v_za, 'QA Room 101', 'classroom', 40, true, false) returning id into v_cls;
  insert into public.facility (zone_unit_id, name, kind, capacity, bookable, needs_approval) values (v_za, 'QA Main Hall', 'hall', 300, true, true) returning id into v_hall;
  ok := false; begin insert into public.facility (zone_unit_id, name) values (v_zb, 'QA Not Mine'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL zone A head created a facility in zone B'; end if;
  insert into public.asset (unit_id, facility_id, code, name, category, warranty_to, amc_vendor, amc_from, amc_to, purchase_value)
    values (v_za, v_hall, 'QA-AC-1', 'QA Hall air conditioner', 'AC', current_date + 10, 'QA Cool Services', current_date - 300, current_date + 20, 85000) returning id into v_asset;
  insert into public.asset_event (asset_id, kind, note) values (v_asset, 'note', 'Installed');
  ok := false; begin update public.asset_event set note = 'x' where asset_id = v_asset; get diagnostics n = row_count; if n = 0 then ok := true; end if; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL asset history was edited'; end if;
  insert into public.pm_schedule (unit_id, asset_id, title, category, every_n, every_unit, next_due, assignee_staff_id)
    values (v_za, v_asset, 'QA AC filter clean', 'ac', 1, 'month', current_date, v_tech) returning id into v_pm;
  r := public.facilities_summary();
  if (r->>'warranty_30d')::int < 1 or (r->>'amc_30d')::int < 1 then raise exception 'FAIL summary warranty/AMC: %', r; end if;
  reset role;

  -- the zone B staff member sees none of zone A's register
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.asset where id = v_asset) then raise exception 'FAIL zone B reads zone A asset'; end if;
  if exists (select 1 from public.pm_schedule where id = v_pm) then raise exception 'FAIL zone B reads zone A schedule'; end if;
  ok := false; begin update public.asset set name = 'x' where id = v_asset; get diagnostics n = row_count; if n = 0 then ok := true; end if; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL zone B changed zone A asset'; end if;
  reset role;

  -- ---------- booking
  v_day := date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '2 days';   -- local midnight, two days on
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.facility where id = v_hall) then raise exception 'FAIL teacher cannot see the facility list'; end if;
  r := public.book_facility(v_cls, (v_day + interval '10 hours') at time zone 'Asia/Kolkata', (v_day + interval '11 hours') at time zone 'Asia/Kolkata', 'QA revision class', 2);
  if r->>'status' <> 'approved' or (r->>'count')::int <> 3 then raise exception 'FAIL classroom booking: %', r; end if;
  select count(*) into n from public.facility_booking where series_id = (r->>'series')::uuid and status = 'approved';
  if n <> 3 then raise exception 'FAIL weekly repeat made % rows', n; end if;
  r := public.book_facility(v_hall, (v_day + interval '14 hours') at time zone 'Asia/Kolkata', (v_day + interval '16 hours') at time zone 'Asia/Kolkata', 'QA annual day rehearsal', 0, 200);
  if r->>'status' <> 'requested' then raise exception 'FAIL hall was not held for approval: %', r; end if;
  select id into v_b from public.facility_booking where series_id = (r->>'series')::uuid;
  ok := false; begin perform public.decide_booking(v_b, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher approved a hall booking'; end if;
  ok := false; begin perform public.book_facility(v_hall, (v_day + interval '14 hours') at time zone 'Asia/Kolkata', (v_day + interval '15 hours') at time zone 'Asia/Kolkata', 'QA too big', 0, 500); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL booked over capacity'; end if;
  ok := false; begin perform public.book_facility(v_cls, now() - interval '2 days', now() - interval '2 days' + interval '1 hour', 'QA past'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL booked in the past'; end if;
  reset role;

  -- teacher two: the classroom slot is taken; the hall slot is only requested so they may request too; busy hides purposes
  perform set_config('request.jwt.claims', json_build_object('sub', t2u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.book_facility(v_cls, (v_day + interval '10 hours 30 minutes') at time zone 'Asia/Kolkata', (v_day + interval '12 hours') at time zone 'Asia/Kolkata', 'QA clash'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL double booking of a classroom'; end if;
  r := public.book_facility(v_hall, (v_day + interval '15 hours') at time zone 'Asia/Kolkata', (v_day + interval '17 hours') at time zone 'Asia/Kolkata', 'QA quiz finals');
  select id into v_b2 from public.facility_booking where series_id = (r->>'series')::uuid;
  if exists (select 1 from public.facility_booking where id = v_b) then raise exception 'FAIL teacher two reads teacher one''s booking'; end if;
  select count(*) into n from public.facility_busy(v_hall, v_day::date, 1) b where b.purpose is not null and not b.mine;
  if n <> 0 then raise exception 'FAIL busy times show other people''s purposes'; end if;
  select count(*) into n from public.facility_busy(v_hall, v_day::date, 1);
  if n <> 2 then raise exception 'FAIL busy times: % rows', n; end if;
  reset role;

  -- zone B staff cannot decide zone A's bookings; zone A head approves one, the clashing one is refused
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.facility_booking where id = v_b) then raise exception 'FAIL zone B reads zone A booking'; end if;
  ok := false; begin perform public.decide_booking(v_b, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL zone B approved zone A booking'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.facilities_summary()->>'pending_bookings')::int < 2 then raise exception 'FAIL pending bookings count'; end if;
  perform public.decide_booking(v_b, true, 'OK');
  ok := false; begin perform public.decide_booking(v_b2, true); exception when others then ok := (sqlerrm like '%already booked%'); end;
  if not ok then raise exception 'FAIL approving a clashing booking was not refused clearly'; end if;
  perform public.decide_booking(v_b2, false, 'Hall taken');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', t2u, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select status from public.facility_booking where id = v_b2) <> 'declined' then raise exception 'FAIL teacher two cannot see their declined booking'; end if;
  ok := false; begin perform public.cancel_booking(v_b); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher two cancelled someone else''s booking'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.facility_booking where by_staff_id = v_t and status = 'approved';
  if n <> 4 then raise exception 'FAIL teacher one sees % approved bookings', n; end if;
  if public.cancel_booking(v_b) <> 1 then raise exception 'FAIL cancel'; end if;

  -- ---------- maintenance: a teacher reports a problem in the hall (zone A) and one in words (Main zone)
  v_req := public.raise_maintenance('QA Fan not working', 'electrical', 'high', 'Ceiling fan 3 does not start', v_hall);
  if (select unit_id from public.maintenance_request where id = v_req) <> v_za then raise exception 'FAIL request not in the hall''s zone'; end if;
  if (select sla_due_at from public.maintenance_request where id = v_req) > now() + interval '25 hours' then raise exception 'FAIL SLA due time'; end if;
  ok := false; begin perform public.assign_work_order(v_req, v_tech); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher assigned work'; end if;
  reset role;

  -- the student: own room yes, another room no
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select room_id from public.my_hostel_room()) is distinct from v_room then raise exception 'FAIL my_hostel_room'; end if;
  v_sreq := public.raise_maintenance('QA Tap leaking', 'plumbing', 'normal', null, null, v_room);
  if (select location from public.maintenance_request where id = v_sreq) is null then raise exception 'FAIL student request has no room name'; end if;
  ok := false; begin perform public.raise_maintenance('QA Not my room', 'plumbing', 'normal', null, null, v_other_room); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student reported for another room'; end if;
  ok := false; begin perform public.raise_maintenance('QA No room', 'plumbing'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student reported without a room'; end if;
  if exists (select 1 from public.maintenance_request where id = v_req) then raise exception 'FAIL student reads a teacher''s request'; end if;
  if exists (select 1 from public.facility where id = v_hall) then raise exception 'FAIL student reads the facility register'; end if;
  reset role;

  -- the hostel's warden (a unit staff row on the hostel's unit) reads the student's request
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role, starts_on)
    select 14, u.id, v_bstaff, 'viewer', current_date - 1 from public.ops_unit u join public.hostel_room r on r.hostel_id = u.legacy_ref
     where u.kind = 'hostel' and r.id = v_room;
  if not found then raise exception 'SETUP no hostel unit for the room'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.maintenance_request where id = v_sreq) then raise exception 'FAIL warden cannot read the hostel room request'; end if;
  reset role;
  -- zone B staff: cannot read zone A's request
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.fac_staff_options()) or exists (select 1 from public.fac_store_items()) then raise exception 'FAIL a teacher lists staff or store items'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.maintenance_request where id = v_req) then raise exception 'FAIL zone B reads zone A request'; end if;
  if exists (select 1 from public.sla_overdue() where id = v_req) then raise exception 'FAIL zone B overdue list shows zone A'; end if;
  ok := false; begin perform public.assign_work_order(v_req, v_tech); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL zone B assigned zone A work'; end if;
  v_breq := public.raise_maintenance('QA Zone B issue', 'civil', 'low', null, null, null, 'QA Block B corridor');
  reset role;
  -- the request in words went to the campus Main zone, not to zone B
  if (select unit_id from public.maintenance_request where id = v_breq) in (v_za, v_zb) then raise exception 'FAIL request in words not in the Main zone'; end if;

  -- zone A head: assign to the technician
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_wo := public.assign_work_order(v_req, v_tech, null, null, 'Check the capacitor');
  if (select status from public.maintenance_request where id = v_req) <> 'assigned' then raise exception 'FAIL request not assigned'; end if;
  reset role;

  -- the technician (no unit): reads only their work order and its request; issues parts; finishes
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.work_order; if n <> 1 then raise exception 'FAIL technician sees % work orders', n; end if;
  if not exists (select 1 from public.maintenance_request where id = v_req) then raise exception 'FAIL technician cannot read the request'; end if;
  if exists (select 1 from public.maintenance_request where id = v_sreq) then raise exception 'FAIL technician reads an unassigned request'; end if;
  perform public.work_order_update(v_wo, 'in_progress', 'On site');
  if not exists (select 1 from public.fac_store_items() where id = v_item) then raise exception 'FAIL technician cannot list store items'; end if;
  perform public.work_order_issue_part(v_wo, v_item, 2);
  ok := false; begin perform public.work_order_issue_part(v_wo, v_item, 50); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL issued more than in stock'; end if;
  ok := false; begin perform public.work_order_update(v_wo, 'cancelled'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL technician cancelled work'; end if;
  perform public.work_order_update(v_wo, 'done', 'Capacitor replaced', 300, null);
  reset role;
  select stock into v_stock from public.inventory_item where id = v_item;
  if v_stock <> 3 then raise exception 'FAIL stock after issue is %', v_stock; end if;
  if (select status from public.maintenance_request where id = v_req) <> 'done' then raise exception 'FAIL request not done'; end if;
  if not exists (select 1 from public.notification where staff_id = v_t and event_key = 'maintenance' and dedupe_key like 'mr-done:%') then raise exception 'FAIL requester was not told'; end if;

  -- the teacher reopens, then confirms; the log tells the story
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.close_maintenance(v_req, 'reopen', 'Still noisy');
  if (select status from public.maintenance_request where id = v_req) <> 'assigned' then raise exception 'FAIL reopen'; end if;
  ok := false; begin perform public.close_maintenance(v_req, 'close'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL requester closed before done'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.work_order_update(v_wo, 'done', 'Fan balanced');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.close_maintenance(v_req, 'close', 'Works now');
  select count(*) into n from public.maintenance_log where request_id = v_req;
  if n < 6 then raise exception 'FAIL requester sees % log rows', n; end if;
  if exists (select 1 from public.work_order_part) then raise exception 'FAIL teacher reads work order parts'; end if;
  reset role;

  -- ---------- SLA overdue (age the student's request) and preventive work
  update public.maintenance_request set unit_id = v_za, sla_due_at = now() - interval '3 hours' where id = v_sreq;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into rec from public.sla_overdue() where id = v_sreq;
  if rec.id is null or rec.hours_late < 2.9 then raise exception 'FAIL overdue list'; end if;
  n := public.pm_run_now();
  if n < 1 then raise exception 'FAIL no preventive work order'; end if;
  if public.pm_run_now() <> 0 then raise exception 'FAIL preventive run twice made more'; end if;
  if (select next_due from public.pm_schedule where id = v_pm) <= current_date then raise exception 'FAIL schedule did not move on'; end if;
  select count(*) into n from public.work_order where pm_schedule_id = v_pm and assignee_staff_id = v_tech and status = 'assigned';
  if n <> 1 then raise exception 'FAIL preventive work order %', n; end if;
  reset role;
  -- the technician finishes it: the asset's history gets a service entry
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  select id into v_wo from public.work_order where pm_schedule_id = v_pm;
  perform public.work_order_update(v_wo, 'done', 'Filters cleaned', null, 500);
  reset role;
  if not exists (select 1 from public.asset_event where asset_id = v_asset and kind = 'service' and work_order_id = v_wo and cost = 500) then raise exception 'FAIL asset service history'; end if;

  -- a desk-made work order with nobody on it: assigned by its id (zone B staff cannot)
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_wo := public.create_work_order(v_za, 'QA Inspect fire extinguishers', 'security');
  if (select status from public.work_order where id = v_wo) <> 'open' then raise exception 'FAIL new work order not open'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.work_order_assign(v_wo, v_tech); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL zone B assigned a zone A work order'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.work_order_assign(v_wo, v_tech, null, null, 'Monthly check');
  reset role;
  if (select status from public.work_order where id = v_wo) <> 'assigned' or (select assignee_staff_id from public.work_order where id = v_wo) <> v_tech then raise exception 'FAIL assign by id'; end if;

  -- the facilities head (a grant, no unit row) is told of an urgent problem
  insert into public.ops_role_grant (school_id, staff_id, role, starts_on) values (14, v_t2, 'facilities_head', current_date - 1);
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_req := public.raise_maintenance('QA Sparks from socket', 'electrical', 'urgent', null, null, null, 'QA Staff room');
  reset role;
  if not exists (select 1 from public.notification where staff_id = v_t2 and dedupe_key like 'mr-new:' || v_req || ':%') then raise exception 'FAIL facilities head not told'; end if;

  -- the nightly job, with nobody signed in
  perform set_config('request.jwt.claims', '', true);
  update public.pm_schedule set next_due = current_date - 1 where id = v_pm;
  if app.fac_pm_generate(null, null) < 1 then raise exception 'FAIL nightly preventive run made nothing'; end if;
  if not exists (select 1 from public.notification where staff_id = v_tech and title like 'Work order #%' and link like '/ops/maintenance/work/%') then raise exception 'FAIL technician not told by the nightly run'; end if;

  -- anon can call nothing
  if has_function_privilege('anon', 'public.raise_maintenance(text, text, text, text, bigint, bigint, text, bigint)', 'execute')
     or has_function_privilege('anon', 'public.book_facility(bigint, timestamptz, timestamptz, text, integer, integer, bigint)', 'execute')
     or has_function_privilege('authenticated', 'app.fac_pm_generate(bigint, bigint[])', 'execute')
     or has_function_privilege('authenticated', 'app._fac_main_zone(bigint)', 'execute') then raise exception 'FAIL function grants'; end if;
  if has_table_privilege('authenticated', 'public.maintenance_request', 'insert') or has_table_privilege('authenticated', 'public.facility_booking', 'update') then raise exception 'FAIL direct writes allowed'; end if;
  raise notice 'test-0320 OK';
end $$;
rollback;
