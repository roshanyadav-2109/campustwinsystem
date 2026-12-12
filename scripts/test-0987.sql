-- Self-test for 0987 (which gate or entrance wrote the row). Rolled back; raises on failure.
--  A. a visitor signed in and out from a registered tablet carries its name on both; a gate log row too; a gate pass that leaves too
--  B. an email login leaves it empty; a value typed into the columns is overwritten; the sign-in stamp never changes later
--  C. the day report returns the gate of each visitor
begin;
do $t$
declare
  sc bigint; ug uuid := gen_random_uuid(); sid uuid := gen_random_uuid(); sg bigint; g1 bigint; dev uuid; vid bigint; vid2 bigint; stu bigint; gp bigint; lg bigint;
begin
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (ug, ug || '@device.campustwin.invalid', 'authenticated', 'authenticated', '{"device_identity": true}');
  insert into public.school (name, slug, is_sample) values ('QA 987 School', 'qa-987-' || substr(md5(random()::text), 1, 8), true) returning id into sc;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 987 Guard', 'subject_teacher') returning id into sg;
  insert into ops.ops_unit (school_id, kind, name) values (sc, 'gate', 'QA 987 Gate') returning id into g1;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (sc, g1, sg, 'staff');
  insert into public.ops_device (school_id, name, kind, unit_id, key_hash, enrolled_at) values (sc, 'North entrance', 'gate', g1, repeat('c', 64), now()) returning id into dev;
  insert into public.ops_device_staff (staff_id, school_id, user_id, enabled) values (sg, sc, ug, true);
  insert into public.ops_device_session (session_id, school_id, device_id, staff_id, user_id) values (sid, sc, dev, sg, ug);
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 987 Student', 'QA9871') returning id into stu;

  -- B. a plain insert (no tablet): empty, typed values overwritten
  insert into ops.visitor (school_id, name, ops_unit_id, in_gate, in_device) values (sc, 'QA 987 Walk-in', g1, 'Forged gate', dev) returning id into vid2;
  if (select in_gate from ops.visitor where id = vid2) is not null or (select in_device from ops.visitor where id = vid2) is not null then raise exception '0987 B1 forged gate kept'; end if;

  -- A. from the tablet
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'session_id', sid, 'app_metadata', json_build_object('device_identity', true))::text, true);
  set local role authenticated;
  insert into ops.visitor (name, ops_unit_id, purpose, badge_no, created_by) values ('QA 987 Visitor', g1, 'Meeting', 'V-987', sg) returning id into vid;
  if (select in_gate from ops.visitor where id = vid) <> 'North entrance' or (select in_device from ops.visitor where id = vid) <> dev or (select in_gate_unit from ops.visitor where id = vid) <> g1 then
    raise exception '0987 A1 sign-in stamp'; end if;
  update ops.visitor set out_at = now() where id = vid;
  if (select out_gate from ops.visitor where id = vid) <> 'North entrance' then raise exception '0987 A2 sign-out stamp'; end if;
  begin update ops.visitor set in_gate = 'Changed' where id = vid; raise exception '0987 B2a a tablet changed the gate column';
  exception when insufficient_privilege then null; end;
  reset role;
  update ops.visitor set in_gate = 'Changed' where id = vid;
  if (select in_gate from ops.visitor where id = vid) <> 'North entrance' then raise exception '0987 B2 sign-in stamp changed'; end if;
  update public.ops_device set name = 'Renamed' where id = dev;
  perform set_config('app.m_dev', '', true);
  if (select in_gate from ops.visitor where id = vid) <> 'North entrance' then raise exception '0987 B3 history changed by a rename'; end if;

  -- gate log and gate pass (written as the database owner with the tablet's claims: the stamp reads the request)
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'session_id', sid, 'app_metadata', json_build_object('device_identity', true))::text, true);
  insert into ops.gate_log (school_id, ops_unit_id, subject, direction, label, source) values (sc, g1, 'visitor', 'in', 'QA 987', 'manual') returning id into lg;
  if (select entry_gate from ops.gate_log where id = lg) <> 'Renamed' then raise exception '0987 A3 gate log stamp'; end if;
  alter table ops.gate_pass disable trigger trg_gate_pass_rules;
  alter table ops.gate_pass disable trigger trg_gate_pass_notify;
  insert into ops.gate_pass (school_id, student_id, reason, pickup_name, leave_at, status, requested_by, ops_unit_id) values (sc, stu, 'QA', 'Parent', now(), 'approved', ug, g1) returning id into gp;
  if (select left_gate from ops.gate_pass where id = gp) is not null then raise exception '0987 A4 stamped before leaving'; end if;
  update ops.gate_pass set status = 'left', left_at = now() where id = gp;
  if (select left_gate from ops.gate_pass where id = gp) <> 'Renamed' then raise exception '0987 A5 gate pass stamp'; end if;

  -- C. the day report
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'session_id', sid, 'app_metadata', json_build_object('device_identity', true))::text, true);
  set local role authenticated;
  if not exists (select 1 from public.opsg_visitors_day(g1, (now() at time zone 'Asia/Kolkata')::date) r where r.id = vid and r.in_gate = 'North entrance' and r.out_gate = 'North entrance')
     or not exists (select 1 from public.opsg_visitors_day(g1, (now() at time zone 'Asia/Kolkata')::date) r where r.id = vid2 and r.in_gate is null) then
    raise exception '0987 C1 day report gates';
  end if;
  reset role;
  raise notice 'test-0987: ALL PASS';
end $t$;
rollback;
