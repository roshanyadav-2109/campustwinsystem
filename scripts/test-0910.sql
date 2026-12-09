-- Self-test for 0910 (student attendance from attendance machines). Rolled-back dry run; raises on failure.
-- A school and a college of their own. The school office switches student machines on, adds a gate machine and a library
-- machine; the machine pushes punches (in time and late, a repeat, an unknown code, an offline earlier punch, a teacher's
-- correction that must stand). The college logs campus entry only until it chooses "count campus entry". Families see their
-- child's punches (school parents yes, college parents no). A hostel machine feeds the hostel in/out log. The 5-minute sweep
-- tells the office about a quiet machine and the family about a child not arrived. Time-of-day checks run only when the clock
-- allows (noted when skipped).
do $t$
declare
  pu uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); gcu uuid := gen_random_uuid();
  ss bigint; sc bigint; yr bigint; cls bigint; sec bigint; yr2 bigint; cls2 bigint; sec2 bigint; v_p bigint; v_cp bigint;
  sa bigint; sb bigint; sx bigint; sd bigint; se bigint; ca bigint; gd bigint; gdc bigint; gate bigint; lib bigint; cgate bigint;
  j jsonb; tok text; dev bigint; dlib bigint; dcol bigint; v_day date; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_sun boolean;
  v_t time := (now() at time zone 'Asia/Kolkata')::time; n int; v_ser text := 'QA910' || substr(md5(random()::text), 1, 8);
  v_ser2 text := 'QA910L' || substr(md5(random()::text), 1, 8); v_ser3 text := 'QA910C' || substr(md5(random()::text), 1, 8);
  d0 text; rows jsonb; hst bigint; hrm bigint;
begin
  v_sun := extract(isodow from v_today) = 7;
  v_day := case when v_sun then v_today - 1 else v_today end;   -- a working day inside the 7-day window
  d0 := to_char(v_day, 'YYYY-MM-DD');
  insert into auth.users (id, email, aud, role) select x, 'qa-910-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[pu, cu, gu, su, gcu]) x;
  insert into public.school (name, slug, is_sample, late_after) values ('QA 910 School', 'qa-910-s-' || substr(md5(random()::text), 1, 8), true, time '09:00') returning id into ss;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 910 College', 'qa-910-c-' || substr(md5(random()::text), 1, 8), true, 'college') returning id into sc;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (ss, 'QA 910', current_date - 60, current_date + 300, true) returning id into yr;
  insert into public.class (school_id, name, level, stage) values (ss, 'QA910 Class 5', 5, 'preparatory') returning id into cls;
  insert into public.section (school_id, class_id, name) values (ss, cls, 'A') returning id into sec;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 910 C', current_date - 60, current_date + 300, true) returning id into yr2;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA910 BSc 1', 13, 'senior') returning id into cls2;
  insert into public.section (school_id, class_id, name) values (sc, cls2, 'A') returning id into sec2;
  insert into public.student (school_id, full_name, admission_no, status) values
    (ss, 'QA910 Asha', 'M910A', 'active'), (ss, 'QA910 Bala', 'M910B', 'active'), (ss, 'QA910 Chetan', 'M910C', 'active'),
    (ss, 'QA910 Dev', 'M910D', 'active'), (ss, 'QA910 Esha', 'M910E', 'active');
  select id into sa from public.student where school_id = ss and admission_no = 'M910A';
  select id into sb from public.student where school_id = ss and admission_no = 'M910B';
  select id into sx from public.student where school_id = ss and admission_no = 'M910C';
  select id into sd from public.student where school_id = ss and admission_no = 'M910D';
  select id into se from public.student where school_id = ss and admission_no = 'M910E';
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status)
    select ss, x, yr, sec, 'active' from unnest(array[sa, sb, sx, sd, se]) x;
  insert into public.student (school_id, full_name, admission_no, university_reg_no, status) values (sc, 'QA910 College Kiran', 'C910K', 'REG910K', 'active') returning id into ca;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (sc, ca, yr2, sec2, 'active');
  insert into public.staff (school_id, full_name, email, role) values (ss, 'QA910 Principal', 'qa-910-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA910 College Office', 'qa-910-co@example.com', 'office') returning id into v_cp;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (pu, 'staff', 'QA910 Principal', ss, v_p), (cu, 'staff', 'QA910 College Office', sc, v_cp);
  insert into public.guardian (school_id, full_name) values (ss, 'QA910 Parent of Asha') returning id into gd;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (gd, sa, ss);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gu, 'guardian', 'QA910 Parent of Asha', ss, gd);
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (gu, ss, 'guardian', gd) on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;
  insert into public.guardian (school_id, full_name) values (sc, 'QA910 Parent of Kiran') returning id into gdc;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (gdc, ca, sc);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gcu, 'guardian', 'QA910 Parent of Kiran', sc, gdc);
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (gcu, sc, 'guardian', gdc) on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA910 Bala', ss, sb);
  insert into ops.ops_unit (school_id, kind, name) values (ss, 'gate', 'QA910 Main gate') returning id into gate;
  insert into ops.ops_unit (school_id, kind, name) values (ss, 'library', 'QA910 Library') returning id into lib;
  insert into ops.ops_unit (school_id, kind, name) values (sc, 'gate', 'QA910 College gate') returning id into cgate;

  -- A. off by default; the office switches on and adds machines
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  j := public.ops_machine_settings();
  if (j ->> 'students_on')::boolean or not (j ->> 'mark_day')::boolean then raise exception '0910 A1: defaults %', j; end if;
  perform public.ops_machine_settings_save(true, true, 'admission', 5, true, null, false, 3);
  j := public.ops_machine_add('Main gate 1', 'zkteco', v_ser, 'K40', 'entry', gate, 'auto', 'Asia/Kolkata');
  dev := (j ->> 'id')::bigint; tok := j ->> 'token';
  if tok !~ '^[0-9a-f]{64}$' then raise exception '0910 A2: no secret'; end if;
  begin perform public.ops_machine_add('Bad', 'zkteco', v_ser2, null, 'library', gate, 'auto', 'Asia/Kolkata'); raise exception '0910 A3: gate accepted as library';
  exception when others then if sqlerrm like '0910%' then raise; end if; end;
  begin perform public.ops_machine_add('Dup', 'zkteco', v_ser, null, 'entry', gate, 'auto', 'Asia/Kolkata'); raise exception '0910 A4: serial twice';
  exception when others then if sqlerrm like '0910%' then raise; end if; end;
  j := public.ops_machine_add('Library door', 'zkteco', v_ser2, null, 'library', lib, 'auto', 'Asia/Kolkata');
  dlib := (j ->> 'id')::bigint;
  if jsonb_array_length(public.ops_machine_list()) <> 2 then raise exception '0910 A5: list %', public.ops_machine_list(); end if;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if not exists (select 1 from hr.punch_device d where d.id = dev and not d.for_staff and d.for_students and d.school_id = ss and d.org_id = (select org_id from public.school where id = ss)) then
    raise exception '0910 A6: machine row'; end if;

  -- B. punches: Asha in at 08:02 (machine says in), again 08:04 (repeat), Bala 09:20 (late), an unknown code at 08:30
  rows := jsonb_build_array(jsonb_build_object('u', 'M910A', 't', d0 || ' 08:02:00', 'd', 'in'), jsonb_build_object('u', 'M910A', 't', d0 || ' 08:04:00'),
                            jsonb_build_object('u', 'M910B', 't', d0 || ' 09:20:00'), jsonb_build_object('u', 'X999', 't', d0 || ' 08:30:00'));
  j := hr.device_ingest(v_ser, null, rows, '10.9.0.6');
  if j ->> 'status' <> 'ok' or (j ->> 'rows')::int <> 4 then raise exception '0910 B1: ingest %', j; end if;
  if exists (select 1 from hr.punch_raw where device_id = dev and employee_id is not null) then raise exception '0910 B2: student machine matched an employee'; end if;
  if (select direction from hr.punch_raw where device_id = dev and user_code = 'M910A' and punched_at = (d0 || ' 08:02:00')::timestamp at time zone 'Asia/Kolkata') <> 'in' then
    raise exception '0910 B3: direction not kept'; end if;
  if (select status::text || '/' || source from acad.attendance_record where student_id = sa and on_date = v_day and period is null) <> 'present/machine' then
    raise exception '0910 B4: Asha %', (select status::text || '/' || source from acad.attendance_record where student_id = sa and on_date = v_day and period is null); end if;
  if (select status::text from acad.attendance_record where student_id = sb and on_date = v_day and period is null) <> 'late' then raise exception '0910 B5: Bala not late'; end if;
  if (select outcome from ops.machine_punch where device_id = dev and user_code = 'M910A' and punched_at = (d0 || ' 08:04:00')::timestamp at time zone 'Asia/Kolkata') <> 'Repeat punch, ignored' then
    raise exception '0910 B6: repeat not ignored'; end if;
  if (select count(*) from ops.gate_log where ops_unit_id = gate and source = 'machine' and device_id = dev) <> 2 then raise exception '0910 B7: gate log %', (select count(*) from ops.gate_log where ops_unit_id = gate); end if;
  if not exists (select 1 from ops.machine_punch where device_id = dev and user_code = 'X999' and student_id is null and not done) then raise exception '0910 B8: unknown code guessed'; end if;
  -- the same upload again (a retried queue message) adds nothing
  j := hr.device_ingest(v_ser, null, rows, '10.9.0.6');
  if (j ->> 'rows')::int <> 0 or (select count(*) from ops.machine_punch where device_id = dev) <> 4 then raise exception '0910 B9: retry added rows'; end if;

  -- C. the office maps the unknown code; an offline earlier punch turns Bala present; a teacher's correction stands
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.ops_machine_unmatched() u where u.code = 'X999';
  if n <> 1 then raise exception '0910 C1: unmatched list'; end if;
  j := public.ops_machine_map(jsonb_build_array(jsonb_build_object('code', 'X999', 'admission', 'M910C'), jsonb_build_object('code', 'Y1', 'admission', 'NOPE')));
  if (j ->> 'mapped')::int <> 1 or jsonb_array_length(j -> 'errors') <> 1 then raise exception '0910 C2: map %', j; end if;
  if exists (select 1 from public.ops_machine_unmatched()) then raise exception '0910 C3: still unmatched'; end if;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if (select status::text from acad.attendance_record where student_id = sx and on_date = v_day and period is null) <> 'present' then raise exception '0910 C4: mapped punch not worked out'; end if;
  j := hr.device_ingest(v_ser, null, jsonb_build_array(jsonb_build_object('u', 'M910B', 't', d0 || ' 08:50:00')), '10.9.0.6');
  if (select status::text from acad.attendance_record where student_id = sb and on_date = v_day and period is null) <> 'present' then raise exception '0910 C5: earlier punch did not fix late'; end if;
  update acad.attendance_record set status = 'absent', source = 'teacher' where student_id = sa and on_date = v_day and period is null;   -- the teacher's correction
  j := hr.device_ingest(v_ser, null, jsonb_build_array(jsonb_build_object('u', 'M910A', 't', d0 || ' 13:00:00'), jsonb_build_object('u', 'M910A', 't', d0 || ' 13:30:00')), '10.9.0.6');
  if (select status::text from acad.attendance_record where student_id = sa and on_date = v_day and period is null) <> 'absent' then raise exception '0910 C6: correction overwritten'; end if;
  if (select string_agg(direction, ',' order by punched_at) from ops.machine_punch where device_id = dev and student_id = sa and outcome <> 'Repeat punch, ignored') <> 'in,out,in' then
    raise exception '0910 C7: directions %', (select string_agg(direction, ',' order by punched_at) from ops.machine_punch where device_id = dev and student_id = sa); end if;

  -- D. library: in, then out closes the visit
  j := hr.device_ingest(v_ser2, null, jsonb_build_array(jsonb_build_object('u', 'M910B', 't', d0 || ' 11:00:00'), jsonb_build_object('u', 'M910B', 't', d0 || ' 11:40:00')), '10.9.0.7');
  if not exists (select 1 from ops.library_visit where student_id = sb and branch_unit_id = lib and source = 'machine' and out_at is not null) then raise exception '0910 D1: library visit'; end if;

  -- E. families: the school parent sees Asha's punches with the machine name; the student sees her own; the college parent sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  if not exists (select 1 from public.my_machine_punches(sa, 15) x where x.machine = 'Main gate 1') then raise exception '0910 E1: parent sees nothing'; end if;
  if exists (select 1 from public.my_machine_punches(sb, 15)) then raise exception '0910 E2: parent sees another child'; end if;
  begin perform public.ops_machine_list(); raise exception '0910 E3: parent saw the machine list';
  exception when others then if sqlerrm like '0910%' then raise; end if; end;
  if exists (select 1 from ops.machine_punch) then raise exception '0910 E4: parent reads punch table'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not exists (select 1 from public.my_machine_punches(sb, 15)) then raise exception '0910 E5: student sees nothing'; end if;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);

  -- F. college: entry is campus presence only, until the college counts it as day attendance; no arrival notices
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  j := public.ops_machine_settings();
  if (j ->> 'mark_day')::boolean then raise exception '0910 F1: college counts entry by default'; end if;
  perform public.ops_machine_settings_save(true, false, 'admission', 5, true, null, false, 3);
  j := public.ops_machine_add('College gate', 'zkteco', v_ser3, null, 'entry', cgate, 'machine', 'Asia/Kolkata');
  dcol := (j ->> 'id')::bigint;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if (select tell_arrival from ops.machine_setting where school_id = sc) then raise exception '0910 F2: arrival notices for a college'; end if;
  j := hr.device_ingest(v_ser3, null, jsonb_build_array(jsonb_build_object('u', 'REG910K', 't', d0 || ' 08:10:00')), '10.9.0.8');
  if exists (select 1 from acad.attendance_record where student_id = ca and on_date = v_day) then raise exception '0910 F3: college day marked'; end if;
  if not exists (select 1 from ops.gate_log where student_id = ca and source = 'machine') then raise exception '0910 F4: college entry not logged'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', gcu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  if exists (select 1 from public.my_machine_punches(ca, 15)) then raise exception '0910 F5: college parent sees punches'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.ops_machine_settings_save(true, true, 'admission', 5, false, null, false, 3);
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  -- the college machine uses its own in / out key: "in" again counts as coming in
  j := hr.device_ingest(v_ser3, null, jsonb_build_array(jsonb_build_object('u', 'REG910K', 't', d0 || ' 08:40:00', 'd', 'in')), '10.9.0.8');
  if not exists (select 1 from acad.attendance_record where student_id = ca and on_date = v_day and source = 'machine') then raise exception '0910 F6: college chose to count entry'; end if;

  -- G. arrival notice (school, a punch a few minutes ago) and the sweep; only on a working day
  if not v_sun then
    insert into public.guardian_student (guardian_id, student_id, school_id) values (gd, sd, ss);
    j := hr.device_ingest(v_ser, null, jsonb_build_array(jsonb_build_object('u', 'M910D',
           't', to_char((now() - interval '10 minutes') at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS'), 'd', 'in')), '10.9.0.6');
    if not exists (select 1 from comms.notification where school_id = ss and event_key = 'arrival' and guardian_id = gd and student_id = sd) then
      raise exception '0910 G1: no arrival notice'; end if;
    -- a machine quiet for 5 hours (told 08:00-18:00 only)
    update hr.punch_device set last_seen_at = now() - interval '5 hours' where id = dlib;
    -- "not arrived": the time just passed, the gate machine working, Esha neither punched nor marked
    update ops.machine_setting set tell_not_arrived = true, not_arrived_by = (now() at time zone 'Asia/Kolkata')::time - interval '5 minutes' where school_id = ss;
    update hr.punch_device set last_seen_at = now() where id = dev;
    insert into public.guardian_student (guardian_id, student_id, school_id) values (gd, se, ss);
    j := public.ops_machine_sweep();
    if v_t between time '08:00' and time '18:00' then
      if not exists (select 1 from ops.machine_told where kind = 'silent' and ref_id = dlib) then raise exception '0910 G2: quiet machine not told %', j; end if;
      if not exists (select 1 from comms.notification where school_id = ss and event_key = 'machine_silent' and staff_id = v_p) then raise exception '0910 G3: principal not told'; end if;
      if exists (select 1 from ops.machine_told where kind = 'silent' and ref_id = dev) then raise exception '0910 G4: working machine told'; end if;
    else
      raise notice '0910 G2-G4 skipped: outside 08:00-18:00';
    end if;
    if v_t > time '00:10' and v_t < time '22:00' and v_day = v_today then
      if not exists (select 1 from ops.machine_told where kind = 'not_arrived' and ref_id = se) then raise exception '0910 G5: not-arrived notice %', j; end if;
      if exists (select 1 from ops.machine_told where kind = 'not_arrived' and ref_id in (sa, sb, sx, sd)) then raise exception '0910 G6: told about a child who came'; end if;
      j := public.ops_machine_sweep();
      if (j ->> 'not_arrived')::int <> 0 then raise exception '0910 G7: told twice'; end if;
    end if;
  else
    raise notice '0910 G skipped: Sunday';
  end if;

  -- G8. hostel: a resident's punches turn round (out first, then back); a non-resident is not logged
  insert into ops.hostel (school_id, name) values (ss, 'QA910 Hostel') returning id into hst;
  insert into ops.hostel_room (school_id, hostel_id, name, beds) values (ss, hst, 'R1', 2) returning id into hrm;
  insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (ss, hrm, 1, sd, current_date - 10);
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  j := public.ops_machine_add('Hostel entry', 'other', null, null, 'hostel', app.opsb_hostel_unit(hst), 'auto', 'Asia/Kolkata');
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  j := hr.device_ingest(null, j ->> 'token', jsonb_build_array(jsonb_build_object('u', 'M910D', 't', d0 || ' 18:00:00'), jsonb_build_object('u', 'M910D', 't', d0 || ' 19:30:00'),
         jsonb_build_object('u', 'M910C', 't', d0 || ' 19:00:00')), '10.9.0.9');
  if (select string_agg(kind, ',' order by at) from ops.hostel_checkin_log where student_id = sd and hostel_id = hst and device_id is not null) <> 'out,in' then
    raise exception '0910 G8: hostel log %', (select string_agg(kind, ',' order by at) from ops.hostel_checkin_log where student_id = sd and hostel_id = hst); end if;
  if exists (select 1 from ops.hostel_checkin_log where student_id = sx) or (select outcome from ops.machine_punch where student_id = sx and place_kind = 'hostel') <> 'Does not live in this hostel' then
    raise exception '0910 G9: non-resident in the hostel log'; end if;

  -- H. a student machine never makes an HR punch
  if exists (select 1 from hr.punch where org_id = (select org_id from public.school where id = ss)) then raise exception '0910 H1: HR punch from a student machine'; end if;

  -- I. guards
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  begin perform public.ops_machine_save(dcol, 'X', 'entry', null, true, 'auto', 'Asia/Kolkata'); raise exception '0910 I1: changed another campus''s machine';
  exception when others then if sqlerrm like '0910%' then raise; end if; end;
  perform public.ops_machine_set_active(dlib, false);
  if exists (select 1 from jsonb_array_elements(public.ops_machine_list()) x where (x ->> 'id')::bigint = dlib and (x ->> 'retired_at') is null) then raise exception '0910 I2: retire'; end if;
  if not exists (select 1 from public.ops_machine_day_report(v_day) r where r.device_id = dev and r.punches >= 5) then raise exception '0910 I3: day report'; end if;
  if not exists (select 1 from public.ops_machine_punches(v_day, dev) p where p.student = 'QA910 Asha') then raise exception '0910 I4: punch log'; end if;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  j := hr.device_ingest(v_ser2, null, jsonb_build_array(jsonb_build_object('u', 'M910B', 't', d0 || ' 12:00:00')), '10.9.0.7');
  if j ->> 'status' <> 'unknown' then raise exception '0910 I5: retired machine still takes punches'; end if;
  if has_function_privilege('authenticated', 'ops._machine_apply(bigint)', 'execute') or has_function_privilege('authenticated', 'ops._machine_take(bigint,bigint[])', 'execute')
     or has_function_privilege('authenticated', 'ops._machine_replay(bigint,integer)', 'execute') or has_function_privilege('authenticated', 'ops._machine_student_for(bigint,text,text)', 'execute')
     or has_function_privilege('authenticated', 'ops._machine_place_ok(bigint,text,bigint)', 'execute') or has_function_privilege('authenticated', 'public.ops_machine_sweep()', 'execute')
     or has_function_privilege('anon', 'public.ops_machine_list()', 'execute') or has_function_privilege('authenticated', 'hr.device_ingest(text,text,jsonb,text)', 'execute') then
    raise exception '0910 I6: internal function open'; end if;
  if not exists (select 1 from cron.job where jobname = 'ops-machine-sweep') then raise exception '0910 I7: sweep not scheduled'; end if;
  raise notice '0910 ok';
end $t$;
