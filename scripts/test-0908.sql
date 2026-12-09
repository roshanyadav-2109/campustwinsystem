-- Self-test for 0908 (mess coupons, closures, caterer statement, join requests). Rolled back. Meridian (11, a college).
--  * coupons made per meal for plan members, once; skips void them and an undone skip restores them
--  * the counter: a coupon serves once ("Already served at HH:MI"), only on its day, its meal and inside the meal window; cancelled and
--    reissued coupons; scan_accepts id_card / coupon / either; an ID-card scan uses up the day's coupon for that meal
--  * guest coupons (cash, and billed now in Fees; removing the guest cancels the unpaid bill)
--  * closures void coupons, refuse the counter, survive a student's "undo skip", and come back off when removed
--  * the student sees today's QR only; a parent sees no QR; the share link works without a login
--  * caterer statement; join requests; another mess's staff see nothing; a plan that ends cancels its unused coupons
begin;
create function pg_temp.mk(p_name text, p_role text default 'subject_teacher') returns bigint language plpgsql as $$
declare u uuid := gen_random_uuid(); st bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, lower(replace(p_name, ' ', '')) || '-0908@campustwin.test', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, p_name, lower(replace(p_name, ' ', '')) || '-0908@campustwin.test', p_role::public.staff_role) returning id into st;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', p_name, 11, st);
  return st;
end $$;
create function pg_temp.stu(p_name text, p_adm text) returns bigint language plpgsql as $$
declare u uuid := gen_random_uuid(); s bigint;
begin
  insert into public.student (school_id, full_name, admission_no, gender) values (11, p_name, p_adm, 'male') returning id into s;
  insert into auth.users (id, email, aud, role) values (u, lower(p_adm) || '-0908@campustwin.test', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, student_id) values (u, 'student', p_name, 11, s);
  return s;
end $$;
create function pg_temp.act_staff(p_staff bigint) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profile where staff_id = p_staff), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
  perform set_config('app.m_csi', '', true);
end $$;
create function pg_temp.act_student(p_student bigint) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profile where student_id = p_student and role = 'student'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
  perform set_config('app.m_csi', '', true);
end $$;

do $$ declare
  hA bigint; rA bigint; m1 bigint; m2 bigint; mm bigint; m2s bigint; s1 bigint; s2 bigint; s3 bigint; sG bigint; v_g bigint; u uuid := gen_random_uuid();
  d0 date := app.opsb_today(); n int; v bigint; v2 bigint; t text; t2 text; r record; j jsonb; v_cl bigint; v_gid bigint; v_bill bigint; v_plan bigint;
  w jsonb := '{"breakfast": ["00:00", "00:01"], "lunch": ["00:00", "23:59"], "snacks": ["00:00", "23:59"], "dinner": ["00:00", "23:59"]}';
begin
  insert into ops.hostel (school_id, name, kind) values (11, 'QA Coupon Hostel 0908', 'mixed') returning id into hA;
  insert into ops.hostel_room (school_id, hostel_id, name, beds) values (11, hA, 'QA-C1', 3) returning id into rA;
  insert into ops.ops_unit (school_id, kind, name) values (11, 'mess', 'QA Coupon Mess 0908') returning id into m1;
  insert into ops.ops_unit (school_id, kind, name) values (11, 'mess', 'QA Other Mess 0908') returning id into m2;
  s1 := pg_temp.stu('QA Coupon One', 'QA0908A'); s2 := pg_temp.stu('QA Coupon Two', 'QA0908B'); s3 := pg_temp.stu('QA Coupon Three', 'QA0908C');
  insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (11, rA, 1, s1, d0 - 1), (11, rA, 2, s2, d0 - 1);
  mm := pg_temp.mk('QA Coupon Manager'); m2s := pg_temp.mk('QA Other Mess Staff');
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (11, m1, mm, 'head'), (11, m2, m2s, 'staff');
  -- a guardian of an existing student (no login yet) for the parent view
  select g.id, gs.student_id into v_g, sG from public.guardian g join public.guardian_student gs on gs.guardian_id = g.id join public.student st on st.id = gs.student_id
   where g.school_id = 11 and st.status = 'active' and not exists (select 1 from ops.mess_plan p where p.student_id = gs.student_id and (p.to_date is null or p.to_date >= d0 - 31))
     and not exists (select 1 from public.profile p where p.guardian_id = g.id) limit 1;
  if sG is null then raise exception 'SETUP: no guardian found at Meridian'; end if;

  -- ===== the mess manager sets up and makes coupons
  perform pg_temp.act_staff(mm); set local role authenticated;
  perform public.ops_mess_save_settings(m1, hA, 200, 'per_meal', array[10, 20, 5, 30]::numeric[], 0, 3, 50, 6, 15, 15);
  begin perform public.ops_mess_coupon_settings(m1, 'either', '{"breakfast": ["10:00", "09:00"]}'::jsonb, false, true); raise exception 'FAIL window ending before it starts';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_mess_coupon_settings(m1, 'either', w, false, true);
  n := public.ops_mess_enrol(m1, array[s1, s2, sG], d0 - 1, 15);
  if n <> 3 then raise exception 'FAIL enrol %', n; end if;
  begin perform public.ops_mess_coupons_generate(m1, d0 - 1, d0, null, false, null); raise exception 'FAIL coupons for a past day';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  n := public.ops_mess_coupons_generate(m1, d0, d0 + 2, hA, false, null);
  if n <> 24 then raise exception 'FAIL generate for the hostel made % (want 2 students x 3 days x 4 meals)', n; end if;
  n := public.ops_mess_coupons_generate(m1, d0, d0 + 2, null, false, null);
  if n <> 12 then raise exception 'FAIL second run made % (want only the third student''s 12)', n; end if;
  n := public.ops_mess_coupons_generate(m1, d0, d0 + 2, null, true, null);
  if n <> 0 then raise exception 'FAIL per-day coupons made over live meal coupons: %', n; end if;
  select count(*) into n from public.ops_mess_coupons(m1, d0, d0 + 2, null, null);
  if n <> 36 then raise exception 'FAIL office list %', n; end if;
  select count(*) into n from public.ops_mess_coupons(m1, d0, d0, hA, 'QA0908A');
  if n <> 4 then raise exception 'FAIL search list %', n; end if;
  begin select count(*) into n from ops.mess_coupon; raise exception 'FAIL coupons readable directly';
  exception when insufficient_privilege then null; end;
  reset role;

  -- skips void and restore
  insert into ops.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source) values (11, m1, s2, d0 + 1, 'dinner', 'skipped', 'self');
  if (select void_mask from ops.mess_coupon where student_id = s2 and on_date = d0 + 1 and meals = 8) <> 8 then raise exception 'FAIL skip did not void'; end if;
  delete from ops.mess_meal_log where student_id = s2 and on_date = d0 + 1 and meal = 'dinner';
  if (select void_mask from ops.mess_coupon where student_id = s2 and on_date = d0 + 1 and meals = 8) <> 0 then raise exception 'FAIL undo skip did not restore'; end if;

  -- ===== the counter
  select token into t from ops.mess_coupon where student_id = s1 and on_date = d0 and meals = 2;
  perform pg_temp.act_staff(mm); set local role authenticated;
  select * into r from public.ops_mess_scan(m1, 'lunch', 'CTM:' || upper(t));
  if not r.ok or r.message <> 'Served (coupon)' then raise exception 'FAIL coupon scan: %', r.message; end if;
  select * into r from public.ops_mess_scan(m1, 'lunch', 'CTM:' || t);
  if r.ok or r.message not like 'Already served at __:__' then raise exception 'FAIL second scan: %', r.message; end if;
  select * into r from public.ops_mess_scan(m1, 'lunch', 'CTM:' || md5('nope'));
  if r.ok or r.message <> 'Not a valid coupon' then raise exception 'FAIL made-up coupon: %', r.message; end if;
  reset role;
  if not exists (select 1 from ops.mess_meal_log where student_id = s1 and on_date = d0 and meal = 'lunch' and status = 'present' and source = 'scan') then raise exception 'FAIL coupon scan not in the meal log'; end if;
  select token into t from ops.mess_coupon where student_id = s1 and on_date = d0 + 1 and meals = 2;
  select token into t2 from ops.mess_coupon where student_id = s1 and on_date = d0 and meals = 8;
  perform pg_temp.act_staff(mm); set local role authenticated;
  select * into r from public.ops_mess_scan(m1, 'lunch', 'CTM:' || t);
  if r.ok or r.message not like 'This coupon is for %' then raise exception 'FAIL tomorrow''s coupon: %', r.message; end if;
  select * into r from public.ops_mess_scan(m1, 'lunch', 'CTM:' || t2);
  if r.ok or r.message <> 'This coupon is for dinner' then raise exception 'FAIL wrong meal: %', r.message; end if;
  reset role;
  select token into t from ops.mess_coupon where student_id = s2 and on_date = d0 and meals = 1;
  perform pg_temp.act_staff(mm); set local role authenticated;
  select * into r from public.ops_mess_scan(m1, 'breakfast', 'CTM:' || t);
  if r.ok or r.message not like 'Expired: breakfast ended at 00:01' then raise exception 'FAIL window: %', r.message; end if;
  -- counter settings
  perform public.ops_mess_coupon_settings(m1, 'coupon', w, false, true);
  select * into r from public.ops_mess_scan(m1, 'lunch', 'QA0908B');
  if r.ok or r.message not like '%coupons only%' then raise exception 'FAIL coupon-only counter took an ID: %', r.message; end if;
  perform public.ops_mess_coupon_settings(m1, 'id_card', w, false, true);
  select * into r from public.ops_mess_scan(m1, 'snacks', 'CTM:' || t2);
  if r.ok or r.message not like '%ID cards%' then raise exception 'FAIL ID-only counter took a coupon: %', r.message; end if;
  perform public.ops_mess_coupon_settings(m1, 'either', w, false, true);
  select * into r from public.ops_mess_scan(m1, 'lunch', 'QA0908B');
  if not r.ok then raise exception 'FAIL ID scan: %', r.message; end if;
  reset role;
  if (select used_mask from ops.mess_coupon where student_id = s2 and on_date = d0 and meals = 2) <> 2 then raise exception 'FAIL ID scan left the coupon usable'; end if;
  select token into t from ops.mess_coupon where student_id = s2 and on_date = d0 and meals = 2;
  perform pg_temp.act_staff(mm); set local role authenticated;
  select * into r from public.ops_mess_scan(m1, 'lunch', 'CTM:' || t);
  if r.ok or r.message not like 'Already served at%' then raise exception 'FAIL coupon after ID scan: %', r.message; end if;

  -- lost coupon: cancel and reissue
  select id into v from public.ops_mess_coupons(m1, d0, d0, null, 'QA0908A') where meals = 8;
  begin perform public.ops_mess_coupon_cancel(v, '', true); raise exception 'FAIL cancelled without a reason';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  v2 := public.ops_mess_coupon_cancel(v, 'Lost', true);
  if v2 is null or v2 = v then raise exception 'FAIL no reissue'; end if;
  select * into r from public.ops_mess_scan(m1, 'dinner', 'CTM:' || t2);
  if r.ok or r.message not like 'This coupon was cancelled%' then raise exception 'FAIL old coupon still works: %', r.message; end if;
  select count(*) into n from public.ops_mess_coupon_log(m1) where action = 'reissued' and reason = 'Lost';
  if n <> 1 then raise exception 'FAIL reissue not logged'; end if;
  reset role;
  if (select ops._mc_state(c) from ops.mess_coupon c where c.id = v2) <> 'open' then raise exception 'FAIL reissued coupon not open'; end if;
  perform pg_temp.act_staff(mm); set local role authenticated;

  -- guests: cash, and billed now in Fees
  v := public.ops_mess_guest_coupon(m1, d0, 'lunch', 'QA Visitor', 2, 'cash', null, null);
  reset role;
  select token into t from ops.mess_coupon where id = v;
  perform pg_temp.act_staff(mm); set local role authenticated;
  select * into r from public.ops_mess_scan(m1, 'lunch', 'CTM:' || t);
  if not r.ok or r.student_name not like 'Guest: QA Visitor (2)' then raise exception 'FAIL guest coupon: % %', r.message, r.student_name; end if;
  v := public.ops_mess_guest_coupon(m1, d0, 'dinner', 'QA Parent Guest', 1, 'fee', s1, null);
  reset role;
  select fee_bill_id, guest_id into v_bill, v_gid from ops.mess_coupon where id = v;
  if (select amount from fees.fee_invoice where id = v_bill) <> 50 then raise exception 'FAIL guest fee bill amount'; end if;
  if not exists (select 1 from fees.fee_invoice_line where invoice_id = v_bill and amount = 50) then raise exception 'FAIL guest fee bill line'; end if;
  perform pg_temp.act_staff(mm); set local role authenticated;
  perform public.ops_mess_guest_remove(v_gid);
  reset role;
  if (select status from fees.fee_invoice where id = v_bill) <> 'cancelled' then raise exception 'FAIL removed guest''s bill not cancelled'; end if;

  -- ===== closures
  perform pg_temp.act_staff(mm); set local role authenticated;
  v_cl := public.ops_mess_closure_add(m1, d0 + 1, d0 + 1, 15, null, 'Diwali holiday');
  reset role;
  if exists (select 1 from ops.mess_coupon where on_date = d0 + 1 and mess_id = m1 and status = 'issued' and void_mask <> meals) then raise exception 'FAIL closure left coupons usable'; end if;
  if (select count(*) from ops.mess_meal_log where mess_id = m1 and on_date = d0 + 1 and source = 'closed') <> 12 then raise exception 'FAIL closure rows'; end if;
  perform pg_temp.act_staff(mm); set local role authenticated;
  perform public.ops_mess_closure_remove(v_cl);
  reset role;
  if exists (select 1 from ops.mess_coupon where on_date = d0 + 1 and mess_id = m1 and status = 'issued' and void_mask <> 0) then raise exception 'FAIL removed closure kept coupons void'; end if;
  perform pg_temp.act_staff(mm); set local role authenticated;
  perform public.ops_mess_closure_add(m1, d0, d0, 4, null, 'Snacks off today');
  reset role;
  select token into t from ops.mess_coupon where student_id = s1 and on_date = d0 and meals = 4;
  perform pg_temp.act_staff(mm); set local role authenticated;
  select * into r from public.ops_mess_scan(m1, 'snacks', 'CTM:' || t);
  if r.ok or r.message <> 'Mess closed: Snacks off today' then raise exception 'FAIL closed meal served: %', r.message; end if;
  select * into r from public.ops_mess_scan(m1, 'snacks', 'QA0908A');
  if r.ok or r.message <> 'Mess closed: Snacks off today' then raise exception 'FAIL closed meal served by ID: %', r.message; end if;
  perform public.ops_mess_closure_add(m1, d0 + 2, d0 + 2, 2, null, 'Sports day');
  reset role;
  perform pg_temp.act_student(s1); set local role authenticated;
  begin perform public.mess_skip_meal(s1, d0 + 2, 'lunch', false); exception when raise_exception then null; end;
  j := public.my_mess_coupons(s1);
  reset role;
  if not exists (select 1 from ops.mess_meal_log where student_id = s1 and on_date = d0 + 2 and meal = 'lunch' and source = 'closed') then raise exception 'FAIL undo skip removed a closure'; end if;

  -- ===== what the student, the parent and the share link see
  if not (j ->> 'self')::boolean then raise exception 'FAIL student not self'; end if;
  if exists (select 1 from jsonb_array_elements(j -> 'coupons') c where c ->> 'token' is not null and (c ->> 'day')::date <> d0) then raise exception 'FAIL a QR before its day'; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'coupons') c where c ->> 'token' is not null and c ->> 'state' = 'open') then raise exception 'FAIL no QR today: %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'coupons') c where c ->> 'state' = 'locked') then raise exception 'FAIL tomorrow not locked'; end if;
  if jsonb_array_length(j -> 'closures') < 2 then raise exception 'FAIL closures not shown'; end if;
  insert into auth.users (id, email, aud, role) values (u, 'qa-parent-0908@campustwin.test', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (u, 'guardian', 'QA Parent 0908', 11, v_g);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('app.m_csi', '', true);
  set local role authenticated;
  j := public.my_mess_coupons(sG);
  if j is null or (j ->> 'self')::boolean or exists (select 1 from jsonb_array_elements(j -> 'coupons') c where c ->> 'token' is not null) then raise exception 'FAIL parent sees a QR: %', j; end if;
  if jsonb_array_length(j -> 'coupons') = 0 then raise exception 'FAIL parent sees no coupons'; end if;
  if public.my_mess_coupons(s1) is not null then raise exception 'FAIL parent opens another student'; end if;
  reset role;
  perform pg_temp.act_staff(mm); set local role authenticated;
  t := public.ops_mess_coupon_share(m1, s1, 31);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  j := public.mess_coupons_by_token(t);
  if j is null or j ->> 'student' <> 'QA Coupon One' then raise exception 'FAIL share link: %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'coupons') c where c ->> 'token' is not null) then raise exception 'FAIL share link shows no QR'; end if;
  if public.mess_coupons_by_token(repeat('a', 48)) is not null then raise exception 'FAIL made-up share link'; end if;
  begin perform public.my_mess_coupons(s1); raise exception 'FAIL anon reads coupons';
  exception when insufficient_privilege then null; end;
  reset role;

  -- ===== caterer statement
  perform pg_temp.act_staff(mm); set local role authenticated;
  v := public.ops_mess_caterer_save(m1, null, 'QA Caterers', array[11, 22, 6, 33]::numeric[], d0 - 1, null);
  select * into r from public.ops_mess_vendor_statement(m1, d0) where on_date = d0 and meal = 'lunch';
  if r.students <> 2 or r.guests <> 2 or r.amount <> 88 or r.caterer <> 'QA Caterers' then raise exception 'FAIL statement lunch % % % %', r.students, r.guests, r.amount, r.caterer; end if;
  n := public.mess_close_month(m1, d0);
  if not exists (select 1 from ops.mess_bill where mess_id = m1 and detail ? 'closed_days') then raise exception 'FAIL month close lacks closed days'; end if;

  -- ===== join requests
  reset role;
  perform pg_temp.act_student(s3); set local role authenticated;
  begin perform public.mess_join_request(s3, m1, d0 + 1, 15, null); raise exception 'FAIL request to a mess that takes none';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_staff(mm); set local role authenticated;
  perform public.ops_mess_coupon_settings(m1, 'either', w, true, true);
  reset role;
  perform pg_temp.act_student(s3); set local role authenticated;
  if jsonb_array_length(public.my_mess_options(s3) -> 'messes') < 1 then raise exception 'FAIL options'; end if;
  v := public.mess_join_request(s3, m1, d0 + 1, 10, 'Day scholar');
  reset role;
  perform pg_temp.act_staff(mm); set local role authenticated;
  if (select count(*) from public.ops_mess_join_requests(m1, true)) <> 1 then raise exception 'FAIL request list'; end if;
  perform public.ops_mess_join_decide(v, true, null);
  reset role;
  if not exists (select 1 from ops.mess_plan where student_id = s3 and mess_id = m1 and meals = 10) then raise exception 'FAIL approved request not enrolled'; end if;

  -- ===== another mess's staff
  perform pg_temp.act_staff(m2s); set local role authenticated;
  if (select count(*) from public.ops_mess_coupons(m1, d0, d0 + 2, null, null)) <> 0 then raise exception 'FAIL other mess staff list coupons'; end if;
  begin perform public.ops_mess_coupons_generate(m1, d0, d0, null, false, null); raise exception 'FAIL other mess staff made coupons';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_mess_closure_add(m1, d0, d0, 1, null, 'Not mine'); raise exception 'FAIL other mess staff closed it';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ===== a plan that ends cancels its unused coupons (at commit; forced here)
  select id into v_plan from ops.mess_plan where student_id = s2 and mess_id = m1 and to_date is null;
  perform pg_temp.act_staff(mm); set local role authenticated;
  perform public.ops_mess_end_plan(v_plan, d0);
  reset role;
  set constraints all immediate;
  if exists (select 1 from ops.mess_coupon where student_id = s2 and on_date > d0 and status = 'issued') then raise exception 'FAIL ended plan kept coupons'; end if;
  if not exists (select 1 from ops.mess_coupon where student_id = s2 and on_date = d0 and status = 'issued') then raise exception 'FAIL ended plan cancelled today'; end if;

  -- ===== grants
  if has_function_privilege('authenticated', 'ops._mc_closed(bigint, date, int, bigint)', 'execute') or has_function_privilege('anon', 'ops._mc_token()', 'execute')
     or has_function_privilege('authenticated', 'ops._mc_student_view(bigint, bigint, boolean)', 'execute') then raise exception 'FAIL internal helper open'; end if;
  if has_function_privilege('anon', 'public.ops_mess_scan(bigint, text, text)', 'execute') or has_function_privilege('anon', 'public.my_mess_coupons(bigint)', 'execute') then
    raise exception 'FAIL anon can call staff/student functions'; end if;
  if not has_function_privilege('anon', 'public.mess_coupons_by_token(text)', 'execute') then raise exception 'FAIL share page closed to anon'; end if;
  raise notice 'test-0908 OK';
end $$;
rollback;
