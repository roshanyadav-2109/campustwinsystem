-- Self-test for 0316 (Operations mess). Rolled back. Meridian (11).
--  * mess staff see only their mess; hostel staff never post bills
--  * menus, plans, ticking, scanning, guests, counts, sick meals, coarse diet, stock issue
--  * month close: per-meal billing takes off skipped meals and meals away on a hostel pass; flat billing rebates whole days away
--  * posting writes one fee invoice + one "Mess" line per student, once (idempotent); a cancelled unpaid bill cancels its invoice
begin;
create function pg_temp.mk(p_name text) returns bigint language plpgsql as $$
declare u uuid := gen_random_uuid(); st bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, lower(replace(p_name, ' ', '')) || '-0316@campustwin.test', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, p_name, lower(replace(p_name, ' ', '')) || '-0316@campustwin.test', 'subject_teacher') returning id into st;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', p_name, 11, st);
  return st;
end $$;
create function pg_temp.act(p_staff bigint) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profile where staff_id = p_staff), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
end $$;

do $$ declare
  hA bigint; uA bigint; rA bigint; m1 bigint; m2 bigint; s1 bigint; s2 bigint; s3 bigint; wA bigint; mm bigint; m2s bigint;
  v_month date := (date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '1 month')::date; v_days int; n int; v bigint; r record;
  b1 ops.mess_bill; b2 ops.mess_bill; v_item bigint; v_adm text; v_sick bigint;
begin
  v_days := ((v_month + interval '1 month')::date - v_month);
  insert into ops.hostel (school_id, name, kind) values (11, 'QA Mess Hostel 0316', 'mixed') returning id into hA;
  uA := app.opsb_hostel_unit(hA);
  insert into ops.hostel_room (school_id, hostel_id, name, beds) values (11, hA, 'QA-M1', 3) returning id into rA;
  insert into ops.ops_unit (school_id, kind, name) values (11, 'mess', 'QA Mess One 0316') returning id into m1;
  insert into ops.ops_unit (school_id, kind, name) values (11, 'mess', 'QA Mess Two 0316') returning id into m2;
  select id into s1 from public.student s where s.school_id = 11 and s.status = 'active' and not exists (select 1 from ops.mess_plan p where p.student_id = s.id)
     and not exists (select 1 from ops.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= app.opsb_today())) order by id limit 1;
  select id into s2 from public.student s where s.school_id = 11 and s.status = 'active' and s.id > s1 and not exists (select 1 from ops.mess_plan p where p.student_id = s.id)
     and not exists (select 1 from ops.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= app.opsb_today())) order by id limit 1;
  select id into s3 from public.student s where s.school_id = 11 and s.status = 'active' and s.id > s2 and not exists (select 1 from ops.mess_plan p where p.student_id = s.id) order by id limit 1;
  select admission_no into v_adm from public.student where id = s2;
  insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (11, rA, 1, s1, v_month), (11, rA, 2, s2, v_month);
  -- s1 is away on a pass from day 3 07:00 to day 5 22:00 of last month: 12 meals
  insert into ops.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by, status, left_at, returned_at)
  values (11, s1, hA, 'home', 'QA home', ((v_month + 2) + time '07:00') at time zone 'Asia/Kolkata', ((v_month + 4) + time '23:00') at time zone 'Asia/Kolkata', 'back',
          ((v_month + 2) + time '07:00') at time zone 'Asia/Kolkata', ((v_month + 4) + time '22:00') at time zone 'Asia/Kolkata');
  wA := pg_temp.mk('QA Mess Warden'); mm := pg_temp.mk('QA Mess Manager'); m2s := pg_temp.mk('QA Mess Two Staff');
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (11, uA, wA, 'staff'), (11, m1, mm, 'head'), (11, m2, m2s, 'staff');
  insert into ops.inventory_item (school_id, name, unit, stock) values (11, 'QA Rice 0316', 'kg', 10) returning id into v_item;

  -- ===== mess manager of mess one
  perform pg_temp.act(mm); set local role authenticated;
  perform public.ops_mess_save_settings(m1, hA, 200, 'per_meal', array[10, 20, 5, 30]::numeric[], 0, 3, 50, 6, 15, 15);
  if (select count(*) from public.ops_mess_list() x where x.unit_id in (m1, m2)) <> 1 then raise exception 'FAIL mess manager lists the other mess'; end if;
  perform public.ops_mess_menu_save(m1, app.opsb_today(), 'lunch', 'Rice, Dal' || chr(10) || 'Curd', true, null);
  if (select items from ops.mess_menu where mess_id = m1 and on_date = app.opsb_today() and meal = 'lunch') <> array['Rice', 'Dal', 'Curd'] then raise exception 'FAIL menu items split'; end if;
  n := public.ops_mess_menu_copy_week(m1, app.opsb_today(), app.opsb_today() + 7, false);
  if n <> 1 then raise exception 'FAIL copy week copied %', n; end if;
  -- enrolment only starts within a month back (0316 window), so enrol from the earliest allowed day and then move the plans
  -- back to the start of last month as setup (as if enrolled then): the month-close checks below need a whole month on the plan
  begin perform public.ops_mess_enrol_hostel(m1, hA, app.opsb_today() - 32, 15); raise exception 'FAIL enrolled from more than a month back';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  n := public.ops_mess_enrol_hostel(m1, hA, app.opsb_today() - 31, 15);
  if n <> 2 then raise exception 'FAIL enrol hostel gave %', n; end if;
  n := public.ops_mess_enrol(m1, array[s1], app.opsb_today() - 31, 15);
  if n <> 0 then raise exception 'FAIL double enrol'; end if;
  reset role;
  update ops.mess_plan set from_date = v_month where mess_id = m1 and student_id in (s1, s2);
  perform pg_temp.act(mm); set local role authenticated;
  perform public.set_mess_preference(s1, 'jain', array['onion_garlic']);
  begin perform public.set_mess_preference(s1, 'keto', '{}'); raise exception 'FAIL free diet accepted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  select * into r from public.ops_mess_scan(m1, 'dinner', v_adm);
  if not r.ok then raise exception 'FAIL scan: %', r.message; end if;
  select * into r from public.ops_mess_scan(m1, 'dinner', v_adm);
  if r.ok then raise exception 'FAIL second scan served again'; end if;
  perform public.ops_mess_mark(m1, app.opsb_today(), 'lunch', array[s1, s2]);
  perform public.ops_mess_mark(m1, app.opsb_today(), 'lunch', array[s1]);
  if (select count(*) from ops.mess_meal_log where mess_id = m1 and on_date = app.opsb_today() and meal = 'lunch' and status = 'present') <> 1 then raise exception 'FAIL untick did not clear'; end if;
  perform public.ops_mess_guest_add(m1, app.opsb_today(), 'lunch', 'QA Guest', 2, null, true, null);
  select count(*) into n from public.mess_counts(m1, app.opsb_today()); if n < 4 then raise exception 'FAIL counts gave % rows', n; end if;
  select served into n from public.mess_counts(m1, app.opsb_today()) where meal = 'lunch' and diet = 'jain'; if n <> 1 then raise exception 'FAIL jain lunch served %', n; end if;
  select guests into n from public.mess_counts(m1, app.opsb_today()) where meal = 'lunch' and diet = 'all'; if n <> 2 then raise exception 'FAIL guests %', n; end if;
  v := public.ops_mess_stock_issue(m1, v_item, 3, 'QA');
  reset role;
  if (select stock from ops.inventory_item where id = v_item) <> 7 then raise exception 'FAIL stock not reduced'; end if;

  -- ===== staff of mess two: nothing of mess one
  perform pg_temp.act(m2s); set local role authenticated;
  select count(*) into n from ops.mess_plan where mess_id = m1; if n <> 0 then raise exception 'FAIL mess two staff reads mess one plans'; end if;
  select count(*) into n from ops.mess_meal_log where mess_id = m1; if n <> 0 then raise exception 'FAIL mess two staff reads mess one meals'; end if;
  select count(*) into n from public.ops_mess_meal_sheet(m1, app.opsb_today(), 'lunch'); if n <> 0 then raise exception 'FAIL mess two staff reads mess one sheet'; end if;
  select count(*) into n from ops.hostel_mess_preference where student_id = s1; if n <> 0 then raise exception 'FAIL mess two staff reads diet'; end if;
  begin perform public.ops_mess_mark(m1, app.opsb_today(), 'lunch', array[s2]); raise exception 'FAIL mess two staff marked mess one';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.mess_close_month(m1, v_month); raise exception 'FAIL mess two staff closed mess one';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ===== hostel warden: asks sick meals, sees the diet, never bills
  perform pg_temp.act(wA); set local role authenticated;
  v_sick := public.ops_mess_sick_request(s1, app.opsb_today(), app.opsb_today() + 1, 15, 'room_delivery');
  select count(*) into n from ops.hostel_mess_preference where student_id = s1; if n <> 1 then raise exception 'FAIL warden cannot read resident diet'; end if;
  begin perform public.mess_post_bills(v_month, m1); raise exception 'FAIL hostel warden posted mess bills';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_mess_sick_step(v_sick, 'accept'); raise exception 'FAIL warden accepted for the mess';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- last month: s1 skipped lunch on day 10 (in time)
  insert into ops.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source) values (11, m1, s1, v_month + 9, 'lunch', 'skipped', 'self');
  insert into ops.mess_guest (school_id, mess_id, on_date, meal, guest_name, guests, rate, bill_student_id) values (11, m1, v_month + 1, 'dinner', 'QA Parent', 1, 50, s2);

  perform pg_temp.act(mm); set local role authenticated;
  perform public.ops_mess_sick_step(v_sick, 'accept');
  if (select sick from public.ops_mess_meal_sheet(m1, app.opsb_today(), 'dinner') where student_id = s1) is distinct from 'room_delivery' then raise exception 'FAIL sick meal not on the sheet'; end if;
  n := public.mess_close_month(m1, v_month);
  if n <> 2 then raise exception 'FAIL close month made % drafts', n; end if;
  select * into b1 from ops.mess_bill where mess_id = m1 and student_id = s1 and month = v_month;
  select * into b2 from ops.mess_bill where mess_id = m1 and student_id = s2 and month = v_month;
  if b2.amount <> v_days * 65 + 50 then raise exception 'FAIL s2 bill % want %', b2.amount, v_days * 65 + 50; end if;
  if b1.amount <> (v_days - 3) * 65 - 20 then raise exception 'FAIL s1 bill % want %', b1.amount, (v_days - 3) * 65 - 20; end if;
  if b1.meals <> v_days * 4 - 13 then raise exception 'FAIL s1 meals % want %', b1.meals, v_days * 4 - 13; end if;
  n := public.mess_post_bills(v_month, m1);
  if n <> 2 then raise exception 'FAIL posted %', n; end if;
  n := public.mess_post_bills(v_month, m1);
  if n <> 0 then raise exception 'FAIL second post posted % (not idempotent)', n; end if;
  n := public.mess_close_month(m1, v_month);
  if n <> 0 then raise exception 'FAIL re-close touched posted bills (%)', n; end if;
  begin perform public.ops_mess_mark(m1, v_month + 5, 'lunch', array[s2]); raise exception 'FAIL marked meals in a billed month';
  exception when raise_exception then if sqlerrm like 'FAIL%' or sqlerrm like 'Meals are marked%' then if sqlerrm like 'FAIL%' then raise; end if; end if; end;
  reset role;
  select * into b1 from ops.mess_bill where mess_id = m1 and student_id = s1 and month = v_month;
  if b1.status <> 'posted' or b1.fee_invoice_id is null then raise exception 'FAIL s1 bill not posted to fees'; end if;
  if (select amount from fees.fee_invoice where id = b1.fee_invoice_id) <> b1.amount then raise exception 'FAIL invoice amount differs'; end if;
  if not exists (select 1 from fees.fee_invoice_line where invoice_id = b1.fee_invoice_id and kind = 'other' and label like 'Mess (QA Mess One 0316%') then raise exception 'FAIL no Mess fee line'; end if;
  if (select academic_year_id from fees.fee_invoice where id = b1.fee_invoice_id) is null then raise exception 'FAIL invoice without year'; end if;

  perform pg_temp.act(mm); set local role authenticated;
  perform public.mess_bill_cancel(b1.id, 'QA wrong');
  reset role;
  if (select status from fees.fee_invoice where id = b1.fee_invoice_id) <> 'cancelled' then raise exception 'FAIL invoice not cancelled with the bill'; end if;
  if not exists (select 1 from ops.ops_audit where unit_id = m1 and action = 'mess_post_bills') then raise exception 'FAIL no audit for posting'; end if;

  -- flat billing: monthly 3000, rebate when away >= 3 whole days (s1 away day 4 only fully -> no rebate; make min 1)
  perform pg_temp.act(mm); set local role authenticated;
  perform public.ops_mess_save_settings(m1, hA, 200, 'flat', array[10, 20, 5, 30]::numeric[], 3000, 1, 50, 6, 15, 15);
  reset role;
  delete from ops.mess_bill where mess_id = m1 and month = v_month;
  perform pg_temp.act(mm); set local role authenticated;
  n := public.mess_close_month(m1, v_month);
  reset role;
  select * into b1 from ops.mess_bill where mess_id = m1 and student_id = s1 and month = v_month;
  -- whole days away: day 4 only (day 3 breakfast 08:00 after leaving 07:00 -> day 3 also whole; day 5 dinner 20:30 before 22:00 -> whole): 3 days
  if b1.rebate_days <> 3 or b1.amount <> round(3000 - 3000.0 * 3 / v_days, 2) then raise exception 'FAIL flat s1: % days, % amount', b1.rebate_days, b1.amount; end if;
  raise notice 'test-0316 OK';
end $$;
-- ===== a running month cannot be posted; another family sees nothing of these plans and bills
do $$ declare u uuid := gen_random_uuid(); v_g bigint; sG bigint; m1 bigint; mm bigint; n int; s1 bigint;
begin
  select id into m1 from ops.ops_unit where name = 'QA Mess One 0316';
  select staff_id into mm from public.profile where full_name = 'QA Mess Manager' and staff_id is not null;
  select student_id into s1 from ops.mess_plan where mess_id = m1 order by student_id limit 1;
  perform pg_temp.act(mm); set local role authenticated;
  perform public.mess_close_month(m1, app.opsb_today());
  begin perform public.mess_post_bills(app.opsb_today(), m1); raise exception 'FAIL posted a month still running';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from ops.mess_bill where mess_id = m1 and month = date_trunc('month', app.opsb_today())::date and status = 'posted') then raise exception 'FAIL running month posted'; end if;
  reset role;
  select g.id, gs.student_id into v_g, sG from public.guardian g join public.guardian_student gs on gs.guardian_id = g.id
   where g.school_id = 11 and not exists (select 1 from ops.mess_plan p where p.student_id = gs.student_id and p.mess_id = m1)
     and not exists (select 1 from public.profile p where p.guardian_id = g.id) limit 1;
  insert into auth.users (id, email, aud, role) values (u, 'qa-parent-0316@campustwin.test', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (u, 'guardian', 'QA Parent', 11, v_g);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
  set local role authenticated;
  select count(*) into n from ops.mess_plan where mess_id = m1; if n <> 0 then raise exception 'FAIL parent reads other plans'; end if;
  select count(*) into n from ops.mess_bill where mess_id = m1; if n <> 0 then raise exception 'FAIL parent reads other bills'; end if;
  select count(*) into n from ops.mess_meal_log where mess_id = m1; if n <> 0 then raise exception 'FAIL parent reads other meals'; end if;
  select count(*) into n from ops.hostel_mess_preference where student_id = s1; if n <> 0 then raise exception 'FAIL parent reads another diet'; end if;
  if public.my_mess(s1) is not null then raise exception 'FAIL my_mess opens another child'; end if;
  select count(*) into n from public.mess_week_menu(m1, app.opsb_today()); if n = 0 then raise exception 'FAIL the campus menu is hidden from a family'; end if;
  begin perform public.mess_skip_meal(s1, app.opsb_today() + 2, 'lunch', true); raise exception 'FAIL parent skipped another child''s meal';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_mess_mark(m1, app.opsb_today(), 'lunch', array[s1]); raise exception 'FAIL parent marked meals';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  raise notice 'test-0316 month end and family OK';
end $$;
rollback;
