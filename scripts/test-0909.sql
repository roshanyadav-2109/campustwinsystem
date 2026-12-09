-- Self-test for 0909 (hostel booking from CampusTwin, allotment in Operations). Rolled back. Meridian (11, a college); SNM (1, a school).
--  * on by default for a college, off for a school; drafts hidden from students; room types need rooms of that size
--  * students apply (choices, roommate, gender rules), the booking fee is billed through the fee door
--  * auto-allot by first come with roommates together and the girls' hostel kept for girls; the rest on a ranked waiting list
--  * hostel staff confirm only rooms in their hostel; confirmation books the bed from check-in and bills the hostel fee
--  * a withdrawn place and a removed stay move the waiting list up (the student told); reject needs a reason; place by hand; check in
--  * eligibility rules; students see only their own applications; internal helpers closed
begin;
create function pg_temp.mk(p_name text, p_role text default 'subject_teacher') returns bigint language plpgsql as $$
declare u uuid := gen_random_uuid(); st bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, lower(replace(p_name, ' ', '')) || '-0909@campustwin.test', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, p_name, lower(replace(p_name, ' ', '')) || '-0909@campustwin.test', p_role::public.staff_role) returning id into st;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', p_name, 11, st);
  return st;
end $$;
create function pg_temp.stu(p_name text, p_adm text, p_gender text) returns bigint language plpgsql as $$
declare u uuid := gen_random_uuid(); s bigint;
begin
  insert into public.student (school_id, full_name, admission_no, gender) values (11, p_name, p_adm, p_gender::public.gender_type) returning id into s;
  insert into auth.users (id, email, aud, role) values (u, lower(p_adm) || '-0909@campustwin.test', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, student_id) values (u, 'student', p_name, 11, s);
  return s;
end $$;
create function pg_temp.as_staff(p_staff bigint) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profile where staff_id = p_staff), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
  perform set_config('app.m_csi', '', true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_stu(p_student bigint) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profile where student_id = p_student and role = 'student'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
  perform set_config('app.m_csi', '', true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.as_staff(bigint), pg_temp.as_stu(bigint) to public;

do $$ declare
  d0 date := app.opsb_today(); hB bigint; hG bigint; r1 bigint; r2 bigint; r3 bigint; g1 bigint; office bigint; hs bigint;
  sa bigint; sb bigint; sc bigint; sd bigint; se bigint; sf bigint; sg bigint; sh bigint; si bigint;
  w bigint; w2 bigint; oB bigint; oG bigint; oF bigint; xa bigint; xb bigint; xc bigint; xd bigint; xe bigint; xf bigint; xg bigint; xh bigint; xi bigint;
  j jsonb; n int; v bigint; v_alloc bigint;
begin
  insert into ops.hostel (school_id, name, kind) values (11, 'QA HB0909', 'mixed') returning id into hB;
  insert into ops.hostel (school_id, name, kind) values (11, 'QA HG0909', 'girls') returning id into hG;
  insert into ops.hostel_room (school_id, hostel_id, name, beds) values (11, hB, 'R1', 2) returning id into r1;
  insert into ops.hostel_room (school_id, hostel_id, name, beds) values (11, hB, 'R2', 2) returning id into r2;
  insert into ops.hostel_room (school_id, hostel_id, name, beds) values (11, hB, 'R3', 2) returning id into r3;
  insert into ops.hostel_room (school_id, hostel_id, name, beds) values (11, hG, 'G1', 1) returning id into g1;
  office := pg_temp.mk('QA Booking Office', 'office'); hs := pg_temp.mk('QA Booking Warden');
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (11, app.opsb_hostel_unit(hB), hs, 'staff');
  sa := pg_temp.stu('QA Book A', 'QA0909A', 'male'); sb := pg_temp.stu('QA Book B', 'QA0909B', 'male'); sc := pg_temp.stu('QA Book C', 'QA0909C', 'male');
  sd := pg_temp.stu('QA Book D', 'QA0909D', 'female'); se := pg_temp.stu('QA Book E', 'QA0909E', 'male'); sf := pg_temp.stu('QA Book F', 'QA0909F', 'male');
  sg := pg_temp.stu('QA Book G', 'QA0909G', 'male'); sh := pg_temp.stu('QA Book H', 'QA0909H', 'male'); si := pg_temp.stu('QA Book I', 'QA0909I', 'male');
  if ops._hb_on(1) then raise exception 'FAIL booking on by default for a school'; end if;
  if not ops._hb_on(11) then raise exception 'FAIL booking off by default for a college'; end if;

  -- ===== the office opens a booking
  perform pg_temp.as_staff(office);
  if not (public.ops_hostel_booking_settings() ->> 'manage')::boolean then raise exception 'FAIL office cannot manage'; end if;
  w := public.ops_hostel_booking_window_save(null, 'QA Booking 0909', now() - interval '1 hour', now() + interval '1 day', d0 + 5, 2, true, 'first_come', 500, false,
         '{}', '{}', '{}', null);
  begin perform public.ops_hostel_booking_option_save(null, w, hB, 3, 'Three sharing', 20000, 3); raise exception 'FAIL a room type with no rooms';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  oB := public.ops_hostel_booking_option_save(null, w, hB, 2, 'Two sharing', 30000, 4);
  oG := public.ops_hostel_booking_option_save(null, w, hG, 1, 'Single', 40000, 1);
  reset role;
  perform pg_temp.as_stu(sa);
  if jsonb_array_length(public.my_hostel_booking(sa) -> 'windows') <> 0 then raise exception 'FAIL draft shown to a student'; end if;
  reset role;
  perform pg_temp.as_staff(office);
  perform public.ops_hostel_booking_window_step(w, 'open');
  reset role;

  -- ===== students apply
  perform pg_temp.as_stu(sa);
  j := public.my_hostel_booking(sa);
  if jsonb_array_length(j -> 'windows') <> 1 or jsonb_array_length(j -> 'windows' -> 0 -> 'options') <> 2 then raise exception 'FAIL student view %', j; end if;
  begin perform public.hostel_booking_apply(sa, w, array[oG], null, null); raise exception 'FAIL a boy chose the girls'' hostel';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.hostel_booking_apply(sa, w, array[oB, oG, oB], null, null); raise exception 'FAIL three choices';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  xa := public.hostel_booking_apply(sa, w, array[oB], 'QA0909B', null);
  begin perform public.hostel_booking_apply(sb, w, array[oB], null, null); raise exception 'FAIL applied for another student';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from ops.hostel_booking_app) <> 1 then raise exception 'FAIL student reads other applications'; end if;
  reset role;
  if (select amount from fees.fee_invoice where id = (select booking_bill_id from ops.hostel_booking_app where id = xa)) <> 500 then raise exception 'FAIL booking fee bill'; end if;
  if not exists (select 1 from fees.fee_invoice_line where invoice_id = (select booking_bill_id from ops.hostel_booking_app where id = xa) and kind = 'hostel') then raise exception 'FAIL booking fee line'; end if;
  perform pg_temp.as_stu(sb); xb := public.hostel_booking_apply(sb, w, array[oB], 'QA0909A', null); reset role;
  perform pg_temp.as_stu(sc); xc := public.hostel_booking_apply(sc, w, array[oB], null, null); reset role;
  perform pg_temp.as_stu(se); xe := public.hostel_booking_apply(se, w, array[oB], null, null); reset role;
  perform pg_temp.as_stu(sf); xf := public.hostel_booking_apply(sf, w, array[oB], null, null); reset role;
  perform pg_temp.as_stu(sd); xd := public.hostel_booking_apply(sd, w, array[oG, oB], null, null); reset role;

  -- ===== the warden allots
  perform pg_temp.as_staff(hs);
  if (select count(*) from public.ops_hostel_booking_apps(w, null)) <> 6 then raise exception 'FAIL warden list'; end if;
  j := public.ops_hostel_booking_auto(w);
  if (j ->> 'allotted')::int <> 5 or (j ->> 'waitlisted')::int <> 1 then raise exception 'FAIL auto %', j; end if;
  reset role;
  if (select room_id from ops.hostel_booking_app where id = xa) is distinct from (select room_id from ops.hostel_booking_app where id = xb) then raise exception 'FAIL roommates apart'; end if;
  if (select room_id from ops.hostel_booking_app where id = xd) <> g1 then raise exception 'FAIL the girl not in the girls'' hostel'; end if;
  if (select status from ops.hostel_booking_app where id = xf) <> 'waitlisted' or ops._hb_rank(xf) <> 1 then raise exception 'FAIL waiting list'; end if;
  perform pg_temp.as_staff(hs);
  j := public.ops_hostel_booking_confirm(w, null);
  if (j ->> 'confirmed')::int <> 4 or jsonb_array_length(j -> 'failed') <> 1 then raise exception 'FAIL warden confirm %', j; end if;
  reset role;
  perform pg_temp.as_staff(office);
  j := public.ops_hostel_booking_confirm(w, xd);
  if (j ->> 'confirmed')::int <> 1 then raise exception 'FAIL office confirm %', j; end if;
  reset role;
  if (select count(*) from ops.hostel_allocation where student_id in (sa, sb, sc, sd, se) and from_date = d0 + 5 and to_date is null) <> 5 then raise exception 'FAIL beds not booked'; end if;
  if (select amount from fees.fee_invoice where id = (select fee_bill_id from ops.hostel_booking_app where id = xa)) <> 30000 then raise exception 'FAIL hostel fee bill'; end if;

  -- ===== what students see
  perform pg_temp.as_stu(sa);
  j := public.my_hostel_booking(sa) -> 'apps' -> 0;
  if j ->> 'status' <> 'confirmed' or j ->> 'room' <> 'QA HB0909 R1' or not (j -> 'roommates') ? 'QA Book B' then raise exception 'FAIL student sees %', j; end if;
  if public.my_hostel_booking(sb) is not null then raise exception 'FAIL student opens another'; end if;
  reset role;
  perform pg_temp.as_stu(sf);
  j := public.my_hostel_booking(sf) -> 'apps' -> 0;
  if j ->> 'status' <> 'waitlisted' or (j ->> 'rank')::int <> 1 then raise exception 'FAIL waiting student sees %', j; end if;
  reset role;

  -- ===== a withdrawn place goes to the waiting list
  perform pg_temp.as_stu(se); perform public.hostel_booking_withdraw(xe); reset role;
  if exists (select 1 from ops.hostel_allocation where student_id = se) then raise exception 'FAIL withdrawn stay kept'; end if;
  if (select status from fees.fee_invoice where id = (select fee_bill_id from ops.hostel_booking_app where id = xe)) <> 'cancelled' then raise exception 'FAIL withdrawn fee not cancelled'; end if;
  if (select status from ops.hostel_booking_app where id = xf) <> 'allotted' then raise exception 'FAIL waiting list did not move up'; end if;
  perform pg_temp.as_staff(hs); perform public.ops_hostel_booking_confirm(w, xf); reset role;
  -- a removed stay frees the place (trigger)
  perform pg_temp.as_stu(sg); xg := public.hostel_booking_apply(sg, w, array[oB], null, null); reset role;
  perform pg_temp.as_staff(hs); perform public.ops_hostel_booking_auto(w); reset role;
  if (select status from ops.hostel_booking_app where id = xg) <> 'waitlisted' then raise exception 'FAIL fifth boy not waiting'; end if;
  delete from ops.hostel_allocation where student_id = sc;
  if (select status from ops.hostel_booking_app where id = xg) <> 'allotted' then raise exception 'FAIL removed stay did not move the list up'; end if;

  -- ===== reject with a reason; place by hand; check in
  perform pg_temp.as_stu(sh); xh := public.hostel_booking_apply(sh, w, array[oB], null, null); reset role;
  perform pg_temp.as_stu(si); xi := public.hostel_booking_apply(si, w, array[oB], null, null); reset role;
  perform pg_temp.as_staff(hs);
  begin perform public.ops_hostel_booking_decide(xh, 'reject', ''); raise exception 'FAIL rejected without a reason';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_hostel_booking_decide(xh, 'reject', 'Lives in town');
  if not exists (select 1 from public.ops_hostel_booking_free_beds(xi) where room_id = r3) then raise exception 'FAIL free beds'; end if;
  perform public.ops_hostel_booking_place(xi, r3, 1);
  begin perform public.ops_hostel_booking_place(xh, r3, 1); raise exception 'FAIL placed a rejected one';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_hostel_booking_checkin(xa);
  reset role;
  if (select status from ops.hostel_booking_app where id = xh) <> 'rejected' or (select status from ops.hostel_booking_app where id = xi) <> 'allotted' then raise exception 'FAIL decide/place'; end if;
  if (select status from ops.hostel_booking_app where id = xa) <> 'checked_in' or (select from_date from ops.hostel_allocation where student_id = sa and to_date is null) <> d0 then raise exception 'FAIL check in'; end if;

  -- ===== eligibility
  perform pg_temp.as_staff(office);
  w2 := public.ops_hostel_booking_window_save(null, 'QA Girls only 0909', now() - interval '1 hour', now() + interval '1 day', d0 + 5, 1, false, 'merit', 0, false, '{}', array['female'], '{}', null);
  oF := public.ops_hostel_booking_option_save(null, w2, hB, 2, 'Two sharing', 0, 2);
  perform public.ops_hostel_booking_window_step(w2, 'open');
  reset role;
  perform pg_temp.as_stu(sb);
  if not exists (select 1 from jsonb_array_elements(public.my_hostel_booking(sb) -> 'windows') x where (x ->> 'id')::bigint = w2 and x ->> 'why_not' is not null) then raise exception 'FAIL rule not shown'; end if;
  begin perform public.hostel_booking_apply(sb, w2, array[oF], null, null); raise exception 'FAIL rule not applied';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_booking_auto(w); raise exception 'FAIL student allotted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ===== grants
  if has_function_privilege('authenticated', 'ops._hb_run(bigint, int)', 'execute') or has_function_privilege('authenticated', 'ops._hb_bill(bigint, bigint, numeric, text, date, text)', 'execute')
     or has_function_privilege('anon', 'public.my_hostel_booking(bigint)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0909 OK';
end $$;
rollback;
