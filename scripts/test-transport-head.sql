-- Self-test for 0257 on Greenfield (8, a school) and Meridian (11, a college). Rolled back.
--  * the transport in-charge (school tick / college position) runs transport: writes buses, reads pupils, sees the panel;
--  * the office keeps transport; the PRINCIPAL no longer writes transport or sees the panel;
--  * a plain teacher gets nothing; only office/principal tick the in-charge.
begin;
do $$ declare pu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); hu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); cu uuid := gen_random_uuid();
  v_p bigint; v_o bigint; v_h bigint; v_t bigint; v_c bigint; v_title bigint; ok boolean; n bigint; r jsonb;
begin
  insert into auth.users (id, email, aud, role) values (pu, 'qa-th-p@example.com', 'authenticated', 'authenticated'),
    (ou, 'qa-th-o@example.com', 'authenticated', 'authenticated'), (hu, 'qa-th-h@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-th-t@example.com', 'authenticated', 'authenticated'), (cu, 'qa-th-c@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA TH Principal', 'qa-th-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA TH Office', 'qa-th-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA TH Incharge', 'qa-th-h@example.com', 'subject_teacher') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA TH Teacher', 'qa-th-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA TH College', 'qa-th-c@example.com', 'subject_teacher') returning id into v_c;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (pu, 'staff', 'QA TH Principal', 8, v_p), (ou, 'staff', 'QA TH Office', 8, v_o),
    (hu, 'staff', 'QA TH Incharge', 8, v_h), (tu, 'staff', 'QA TH Teacher', 8, v_t), (cu, 'staff', 'QA TH College', 11, v_c);

  -- a teacher cannot tick the in-charge; the office can
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_transport_head(v_h, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher chose the transport in-charge'; end if;
  ok := false; begin insert into public.bus (code, registration_no, capacity) values ('QAT0', null, 20); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher added a bus'; end if;
  ok := false; begin r := public.transport_head_summary(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher saw the transport panel'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_transport_head(v_h, true);
  insert into public.bus (code, registration_no, capacity) values ('QAT1', null, 30);      -- the office keeps transport
  r := public.transport_head_summary();
  reset role;

  -- the principal: no transport writes, no panel
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.is_transport_admin() then raise exception 'FAIL principal counted as transport admin'; end if;
  ok := false; begin insert into public.bus (code, registration_no, capacity) values ('QAT2', null, 30); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal added a bus'; end if;
  update public.route set notes = 'QA principal edit' where school_id = 8;
  get diagnostics n = row_count; if n > 0 then raise exception 'FAIL principal edited % routes', n; end if;
  ok := false; begin r := public.transport_head_summary(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal saw the transport panel'; end if;
  reset role;

  -- the in-charge: writes buses and routes, reads pupils to allot riders, sees the panel, nothing outside transport
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.is_transport_head() or not app.is_transport_admin() then raise exception 'FAIL school in-charge flags'; end if;
  if app.is_admin_scope() or app.is_office() then raise exception 'FAIL in-charge got office powers'; end if;
  insert into public.bus (code, registration_no, capacity) values ('QAT3', null, 40);
  select count(*) into n from public.bus where code = 'QAT3'; if n <> 1 then raise exception 'FAIL in-charge cannot see the bus it added'; end if;
  select count(*) into n from public.student; if n = 0 then raise exception 'FAIL in-charge reads no pupils'; end if;
  select count(*) into n from app.my_transport_buses(); if n = 0 then raise exception 'FAIL in-charge sees no buses on the fleet'; end if;
  r := public.transport_head_summary();
  if r ->> 'routes_without_conductor' is null or r ->> 'transport_fee_overdue' is null or r ->> 'late' is null then raise exception 'FAIL summary: %', r; end if;
  ok := false; begin insert into public.class (name, level) values ('QA class', 99); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL in-charge wrote outside transport'; end if;
  reset role;

  -- untick: the in-charge loses transport
  update public.staff set transport_head = false where id = v_h;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.is_transport_head() then raise exception 'FAIL in-charge kept transport after the tick was removed'; end if;
  reset role;

  -- a college: the Transport Manager position
  select id into v_title from public.position_title where school_id = 11 and access_type = 'transport_head' limit 1;
  if v_title is null then raise exception 'FAIL Meridian has no Transport Manager title'; end if;
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (11, v_c, v_title, current_date - 1);
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.is_transport_head() then raise exception 'FAIL college Transport Manager is not the in-charge'; end if;
  r := public.transport_head_summary();
  reset role;

  raise notice 'transport in-charge: OK';
end $$;
rollback;
