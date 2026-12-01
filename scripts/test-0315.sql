-- Self-test for 0315 (Operations hostel scope). Rolled back. Meridian (11).
-- Core acceptance: the warden of Hostel A never reads or changes Hostel B rows (old tables and new ones);
-- block staff act only on their block; viewers read but never write.
begin;
create function pg_temp.mk(p_name text) returns bigint language plpgsql as $$
declare u uuid := gen_random_uuid(); st bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, lower(replace(p_name, ' ', '')) || '-0315@campustwin.test', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, p_name, lower(replace(p_name, ' ', '')) || '-0315@campustwin.test', 'subject_teacher') returning id into st;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', p_name, 11, st);
  return st;
end $$;
create function pg_temp.uid(p_staff bigint) returns uuid language sql as $$ select id from public.profile where staff_id = p_staff $$;
create function pg_temp.act(p_staff bigint) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(p_staff), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
end $$;

do $$ declare
  hA bigint; hB bigint; uA bigint; uB bigint; blk bigint; rA1 bigint; rA2 bigint; rB1 bigint;
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; wA bigint; wB bigint; wK bigint; vA bigint;
  pA bigint; pK bigint; pB bigint; n int; b boolean; v bigint; c1 bigint; r record;
begin
  insert into public.hostel (school_id, name, kind) values (11, 'QA Hostel A 0315', 'boys') returning id into hA;
  insert into public.hostel (school_id, name, kind) values (11, 'QA Hostel B 0315', 'girls') returning id into hB;
  uA := app.opsb_hostel_unit(hA); uB := app.opsb_hostel_unit(hB);
  if uA is null or uB is null then raise exception 'FAIL hostels got no ops unit'; end if;
  insert into public.ops_unit (school_id, kind, name, parent_id) values (11, 'block', 'QA Block A1 0315', uA) returning id into blk;
  insert into public.hostel_room (school_id, hostel_id, name, beds) values (11, hA, 'QA-A1', 2) returning id into rA1;
  insert into public.hostel_room (school_id, hostel_id, name, beds, block_unit_id) values (11, hA, 'QA-A2', 2, blk) returning id into rA2;
  insert into public.hostel_room (school_id, hostel_id, name, beds) values (11, hB, 'QA-B1', 2) returning id into rB1;
  -- a block of another hostel is refused
  begin update public.hostel_room set block_unit_id = blk where id = rB1; raise exception 'FAIL block of hostel A put on a hostel B room';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  select id into s1 from public.student s where s.school_id = 11 and s.status = 'active' and not exists (select 1 from public.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= app.opsb_today())) order by id limit 1;
  select id into s2 from public.student s where s.school_id = 11 and s.status = 'active' and s.id > s1 and not exists (select 1 from public.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= app.opsb_today())) order by id limit 1;
  select id into s3 from public.student s where s.school_id = 11 and s.status = 'active' and s.id > s2 and not exists (select 1 from public.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= app.opsb_today())) order by id limit 1;
  select id into s4 from public.student s where s.school_id = 11 and s.status = 'active' and s.id > s3 and not exists (select 1 from public.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= app.opsb_today())) order by id limit 1;
  insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (11, rA1, 1, s1, app.opsb_today() - 10), (11, rA2, 1, s2, app.opsb_today() - 10), (11, rB1, 1, s3, app.opsb_today() - 10);
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by) values (11, s1, hA, 'outing', 'QA test', now() + interval '1 day', now() + interval '2 days') returning id into pA;
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by) values (11, s2, hA, 'outing', 'QA test', now() + interval '1 day', now() + interval '2 days') returning id into pK;
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by) values (11, s3, hB, 'outing', 'QA test', now() + interval '1 day', now() + interval '2 days') returning id into pB;
  insert into public.hostel_roll (school_id, hostel_id, on_date, student_id, status) values (11, hB, app.opsb_today() - 1, s3, 'present');
  wA := pg_temp.mk('QA Warden A'); wB := pg_temp.mk('QA Warden B'); wK := pg_temp.mk('QA Block Warden'); vA := pg_temp.mk('QA Viewer A');
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (11, uA, wA, 'staff'), (11, uB, wB, 'staff'), (11, blk, wK, 'staff'), (11, uA, vA, 'viewer');

  -- ===== warden of Hostel A
  perform pg_temp.act(wA); set local role authenticated;
  if public.current_school_id() is distinct from 11 or app.my_staff_id() is distinct from wA then raise exception 'FAIL impersonation: % %', public.current_school_id(), app.my_staff_id(); end if;
  if not app.runs_hostel(hA) then raise exception 'FAIL warden A does not run hostel A'; end if;
  if app.runs_hostel(hB) then raise exception 'FAIL warden A runs hostel B'; end if;
  select count(*) into n from public.hostel where id = hB; if n <> 0 then raise exception 'FAIL warden A reads hostel B'; end if;
  select count(*) into n from public.hostel_room where hostel_id = hB; if n <> 0 then raise exception 'FAIL warden A reads hostel B rooms'; end if;
  select count(*) into n from public.hostel_allocation where room_id = rB1; if n <> 0 then raise exception 'FAIL warden A reads hostel B beds'; end if;
  select count(*) into n from public.hostel_pass where hostel_id = hB; if n <> 0 then raise exception 'FAIL warden A reads hostel B passes'; end if;
  select count(*) into n from public.hostel_roll where hostel_id = hB; if n <> 0 then raise exception 'FAIL warden A reads hostel B roll'; end if;
  select count(*) into n from public.hostel_allocation where room_id in (rA1, rA2); if n <> 2 then raise exception 'FAIL warden A should read 2 beds of A, got %', n; end if;
  select count(*) into n from public.ops_hostel_list() x where x.hostel_id in (hA, hB); if n <> 1 then raise exception 'FAIL ops_hostel_list gives % of A/B', n; end if;
  select count(*) into n from public.ops_hostel_rooms(hB); if n <> 0 then raise exception 'FAIL warden A lists hostel B rooms'; end if;
  select count(*) into n from public.ops_hostel_passes(hB, null, 'open'); if n <> 0 then raise exception 'FAIL warden A lists hostel B passes'; end if;
  select count(*) into n from public.ops_hostel_roll_sheet(hB, null, app.opsb_today()); if n <> 0 then raise exception 'FAIL warden A reads hostel B roll sheet'; end if;
  select count(*) into n from public.hostel_open_passes(hB); if n <> 0 then raise exception 'FAIL old hostel_open_passes opens B to warden A'; end if;
  begin perform public.ops_hostel_allot(rB1, 2, s4, null); raise exception 'FAIL warden A gave a bed in hostel B';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_pass_step(pB, 'approve', null); raise exception 'FAIL warden A approved a hostel B pass';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.hostel_pass_step(pB, 'approve', null); raise exception 'FAIL old hostel_pass_step lets warden A approve B';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_complaint_raise('complaint', 'water', 'No water QA', null, s3, null); raise exception 'FAIL warden A raised a complaint in B';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform * from public.ops_hostel_checkin(hB, 'visitor_in', null, null, null, 'QA Visitor', 'uncle', null); raise exception 'FAIL warden A wrote B visitor book';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- and works in A: approve via the old function too (runs_hostel now knows unit staff), allot, move, check out/in, complaint
  perform public.hostel_pass_step(pA, 'approve', 'ok');
  v := public.ops_hostel_allot(rA1, 2, s4, null);
  if (select count(*) from public.ops_hostel_rooms(hA)) <> 2 then raise exception 'FAIL warden A sees % rooms of A', (select count(*) from public.ops_hostel_rooms(hA)); end if;
  perform public.ops_hostel_move(v, rA2, 2, null, null);
  if app.opsb_student_room(s4) <> rA2 then raise exception 'FAIL move did not move'; end if;
  perform public.ops_hostel_vacate(v, null);
end $$;
reset role;
-- remaining checks run in a second block (state from the first is kept: same transaction)
do $$ declare hA bigint; hB bigint; uA bigint; blk bigint; rA1 bigint; rA2 bigint; rB1 bigint; s1 bigint; s2 bigint; s3 bigint;
  wA bigint; wB bigint; wK bigint; vA bigint; pA bigint; pK bigint; pB bigint; n int; c1 bigint; r record; j jsonb; v_adm text;
begin
  select id into hA from public.hostel where name = 'QA Hostel A 0315'; select id into hB from public.hostel where name = 'QA Hostel B 0315';
  uA := app.opsb_hostel_unit(hA); select id into blk from public.ops_unit where name = 'QA Block A1 0315';
  select id into rA1 from public.hostel_room where name = 'QA-A1' and hostel_id = hA; select id into rA2 from public.hostel_room where name = 'QA-A2' and hostel_id = hA;
  select id into rB1 from public.hostel_room where name = 'QA-B1' and hostel_id = hB;
  select student_id into s1 from public.hostel_allocation where room_id = rA1 and bed_no = 1; select student_id into s2 from public.hostel_allocation where room_id = rA2 and bed_no = 1;
  select student_id into s3 from public.hostel_allocation where room_id = rB1 and bed_no = 1;
  select staff_id into wA from public.profile p where p.full_name = 'QA Warden A' and staff_id is not null; select staff_id into wB from public.profile where full_name = 'QA Warden B';
  select staff_id into wK from public.profile where full_name = 'QA Block Warden'; select staff_id into vA from public.profile where full_name = 'QA Viewer A';
  select id into pA from public.hostel_pass where student_id = s1 and reason = 'QA test'; select id into pK from public.hostel_pass where student_id = s2 and reason = 'QA test';
  select id into pB from public.hostel_pass where student_id = s3 and reason = 'QA test';
  if (select status from public.hostel_pass where id = pA) <> 'approved' then raise exception 'FAIL warden A could not approve an A pass'; end if;
  update public.hostel_pass set out_at = now() - interval '1 hour' where id = pA;
  select admission_no into v_adm from public.student where id = s1;

  -- desk: out on the approved pass, then back
  perform pg_temp.act(wA); set local role authenticated;
  select * into r from public.ops_hostel_checkin(hA, 'out', null, s1, null, null, null, null);
  if not r.ok or r.pass_id is distinct from pA then raise exception 'FAIL check-out did not use the pass: %', r.message; end if;
  if (select status from public.hostel_pass where id = pA) <> 'out' then raise exception 'FAIL pass not out after check-out'; end if;
  select * into r from public.ops_hostel_checkin(hA, 'in', v_adm, null, null, null, null, null);
  if not r.ok or (select status from public.hostel_pass where id = pA) <> 'back' then raise exception 'FAIL check-in by admission no did not close the pass: %', r.message; end if;
  select * into r from public.ops_hostel_checkin(hA, 'visitor_in', null, s1, null, 'QA Visitor', 'uncle', '9876543210');
  if (select count(*) from public.ops_hostel_checkins(hA, null, null)) <> 3 then raise exception 'FAIL desk log has % rows', (select count(*) from public.ops_hostel_checkins(hA, null, null)); end if;
  c1 := public.ops_hostel_complaint_raise('complaint', 'plumbing', 'Tap leaking QA', 'Room tap', s1, null);
  perform public.ops_hostel_complaint_step(c1, 'assign', null, wA);
  perform public.ops_hostel_complaint_step(c1, 'resolve', 'Washer replaced', null);
  perform public.ops_hostel_complaint_raise('discipline', 'conduct', 'Late noise QA', null, s1, null);
  perform public.ops_hostel_mark_roll(hA, null, app.opsb_today(), array[s2]);
  if (select count(*) from public.hostel_roll where hostel_id = hA and on_date = app.opsb_today()) <> (select count(*) from public.ops_hostel_roll_sheet(hA, null, app.opsb_today())) or (select status from public.hostel_roll where hostel_id = hA and on_date = app.opsb_today() and student_id = s2) <> 'absent' then raise exception 'FAIL roll for A'; end if;
  reset role;

  -- ===== block warden: only the block's rooms and residents
  perform pg_temp.act(wK); set local role authenticated;
  if app.runs_hostel(hA) then raise exception 'FAIL block warden runs the whole hostel'; end if;
  select count(*) into n from public.ops_hostel_rooms(hA); if n <> 1 then raise exception 'FAIL block warden sees % rooms (want 1)', n; end if;
  select count(*) into n from public.hostel_allocation where room_id = rA1; if n <> 0 then raise exception 'FAIL block warden reads beds outside the block'; end if;
  select count(*) into n from public.ops_hostel_roll_sheet(hA, blk, app.opsb_today()); if n <> 2 then raise exception 'FAIL block roll sheet has % (want 2: s2 and s4 leaving today)', n; end if;
  select count(*) into n from public.ops_hostel_complaints(hA, blk, 'all', null); if n <> 0 then raise exception 'FAIL block warden sees complaints outside the block'; end if;
  begin perform public.ops_hostel_mark_roll(hA, null, app.opsb_today(), '{}'); raise exception 'FAIL block warden took the whole hostel roll';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_pass_step(pA, 'cancel', 'x'); raise exception 'FAIL block warden acted on a pass outside the block';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_hostel_pass_step(pK, 'approve', null);
  perform public.ops_hostel_mark_roll(hA, blk, app.opsb_today(), '{}');
  reset role;

  -- ===== viewer of hostel A: reads, never writes
  perform pg_temp.act(vA); set local role authenticated;
  select count(*) into n from public.ops_hostel_rooms(hA); if n <> 2 then raise exception 'FAIL viewer sees % rooms', n; end if;
  -- 0423 (owner, L8): a view-only member reads complaints but not discipline notes
  select count(*) into n from public.hostel_complaint where hostel_id = hA; if n <> 1 then raise exception 'FAIL viewer reads % complaints', n; end if;
  begin perform public.ops_hostel_complaint_step(c1, 'reopen', null, null); raise exception 'FAIL viewer changed a complaint';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_mark_roll(hA, null, app.opsb_today(), '{}'); raise exception 'FAIL viewer took the roll';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ===== warden of Hostel B: nothing of A in the new tables
  perform pg_temp.act(wB); set local role authenticated;
  select count(*) into n from public.hostel_complaint where hostel_id = hA; if n <> 0 then raise exception 'FAIL warden B reads A complaints'; end if;
  select count(*) into n from public.hostel_checkin_log where hostel_id = hA; if n <> 0 then raise exception 'FAIL warden B reads A desk log'; end if;
  select count(*) into n from public.hostel_pass where hostel_id = hA; if n <> 0 then raise exception 'FAIL warden B reads A passes'; end if;
  select count(*) into n from public.hostel_pass where hostel_id = hB; if n <> 1 then raise exception 'FAIL warden B cannot read own pass'; end if;
  reset role;

  -- audit trail written for pass decisions and the change log is on the new tables
  if not exists (select 1 from public.ops_audit where entity = 'hostel_pass' and entity_id = pK::text and action = 'hostel_pass_approve') then raise exception 'FAIL no ops_audit row for the block approval'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_log_change' and tgrelid = 'public.hostel_complaint'::regclass) then raise exception 'FAIL no change log on hostel_complaint'; end if;
  raise notice 'test-0315 OK';
end $$;
-- ===== a family (guardian login): own child's complaints only, never discipline notes, no staff steps
do $$ declare u uuid := gen_random_uuid(); v_g bigint; sG bigint; hA bigint; rA1 bigint; s1 bigint; c_own bigint; c_disc bigint; c_other bigint; n int; pA bigint;
  wA bigint; v_unit bigint; v_new bigint;
begin
  select id into hA from public.hostel where name = 'QA Hostel A 0315';
  select id into rA1 from public.hostel_room where name = 'QA-A1' and hostel_id = hA;
  select student_id into s1 from public.hostel_allocation where room_id = rA1 and bed_no = 1;
  select id into pA from public.hostel_pass where student_id = s1 and reason = 'QA test';
  select g.id, gs.student_id into v_g, sG from public.guardian g join public.guardian_student gs on gs.guardian_id = g.id join public.student st on st.id = gs.student_id
   where g.school_id = 11 and st.status = 'active' and st.id <> s1
     and not exists (select 1 from public.hostel_allocation a where a.student_id = st.id and (a.to_date is null or a.to_date >= app.opsb_today()))
     and not exists (select 1 from public.profile p where p.guardian_id = g.id) limit 1;
  if v_g is null then raise exception 'FAIL no parent to test with'; end if;
  update public.hostel_allocation set to_date = app.opsb_today() - 1 where room_id = rA1 and bed_no = 2 and to_date >= app.opsb_today() and from_date < app.opsb_today();
  delete from public.hostel_allocation where room_id = rA1 and bed_no = 2 and from_date >= app.opsb_today();
  insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (11, rA1, 2, sG, app.opsb_today() - 5);
  insert into public.hostel_complaint (school_id, unit_id, hostel_id, room_id, student_id, kind, category, title) values (11, app.opsb_hostel_unit(hA), hA, rA1, sG, 'discipline', 'conduct', 'QA note about sG') returning id into c_disc;
  insert into auth.users (id, email, aud, role) values (u, 'qa-parent-0315@campustwin.test', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (u, 'guardian', 'QA Parent', 11, v_g);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
  set local role authenticated;
  if not app.owns_student(sG) then raise exception 'FAIL parent does not own the child'; end if;
  c_own := public.ops_hostel_complaint_raise('complaint', 'water', 'QA no hot water', null, sG, null);
  begin perform public.ops_hostel_complaint_raise('discipline', 'conduct', 'QA parent note', null, sG, null); raise exception 'FAIL parent wrote a discipline note';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_complaint_raise('complaint', 'water', 'QA other child', null, s1, null); raise exception 'FAIL parent complained for another child';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from public.hostel_complaint; if n <> 1 then raise exception 'FAIL parent reads % complaints (want own 1, no discipline)', n; end if;
  select count(*) into n from public.my_hostel_complaints(sG); if n <> 1 then raise exception 'FAIL my_hostel_complaints gives %', n; end if;
  select count(*) into n from public.my_hostel_complaints(s1); if n <> 0 then raise exception 'FAIL my_hostel_complaints opens another child'; end if;
  select count(*) into n from public.hostel_checkin_log; if n <> 0 then raise exception 'FAIL parent reads the desk log of others'; end if;
  select count(*) into n from public.hostel_pass where student_id = s1; if n <> 0 then raise exception 'FAIL parent reads another child''s pass'; end if;
  select count(*) into n from public.ops_hostel_list(); if n <> 0 then raise exception 'FAIL parent lists hostels in Ops'; end if;
  begin perform public.ops_hostel_complaint_step(c_own, 'resolve', 'x', null); raise exception 'FAIL parent resolved a complaint';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_pass_step(pA, 'approve', null); raise exception 'FAIL parent approved a pass';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ===== setting up a hostel unit made in Units: exactly one unit carries the new hostel
  select staff_id into wA from public.profile where full_name = 'QA Warden A' and staff_id is not null;
  insert into public.ops_role_grant (school_id, staff_id, role) values (11, wA, 'hostel_head');
  insert into public.ops_unit (school_id, kind, name) values (11, 'hostel', 'QA Setup Hostel 0315') returning id into v_unit;
  perform pg_temp.act(wA); set local role authenticated;
  v_new := public.ops_hostel_setup(v_unit, 'girls');
  reset role;
  select count(*) into n from public.ops_unit where kind = 'hostel' and legacy_ref = v_new;
  if n <> 1 or (select legacy_ref from public.ops_unit where id = v_unit) is distinct from v_new then raise exception 'FAIL setup linked % units / not the same unit', n; end if;
  raise notice 'test-0315 family and setup OK';
end $$;
rollback;
