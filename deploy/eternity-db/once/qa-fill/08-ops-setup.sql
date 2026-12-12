-- 08 Operations setup: units (main library / gate / store / route group, mess, hostels with a block each), unit heads, hostel rooms and beds with
-- allotments, hostel booking window with applications and a waiting list, mess (rates, plans, menu, closure, coupons for today and the next days,
-- join requests), hostel passes, complaints and a room-change request, hostel roll. Hostels exist only at colleges, universities and the boarding
-- school (qa-vps-kota). Direct inserts under the same rules the screens use; nothing is mailed.
create temp table _ops_who on commit drop as
select (select id from public.staff where school_id = pg_temp.qa_id() and role = 'principal' order by id limit 1) head,
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'office' order by id limit 1) office,
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'support' order by id limit 1) s1,
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'support' order by id offset 1 limit 1) s2,
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'support' order by id offset 2 limit 1) s3,
       ((select higher from qa_s) or (select slug from qa_s) = 'qa-vps-kota') has_hostel;

-- ---------------------------------------------------------------- units
select app.ops_main_unit(pg_temp.qa_id(), k) from unnest(array['library','route_group','gate','store']) k;
select app.ops_main_unit(pg_temp.qa_id(), 'mess') from _ops_who where has_hostel;
insert into ops.ops_unit (school_id, kind, name, code)
select pg_temp.qa_id(), 'gate', 'Back Gate', 'BACK' on conflict (school_id, kind, name) do nothing;
insert into ops.ops_unit (school_id, kind, name, code)
select pg_temp.qa_id(), 'gate', 'Hostel Gate', 'HOSTEL' from _ops_who where has_hostel on conflict (school_id, kind, name) do nothing;
insert into ops.ops_unit (school_id, kind, name, code)
select pg_temp.qa_id(), 'library', 'Reading Room', 'READ' where (select higher from qa_s) on conflict (school_id, kind, name) do nothing;

insert into ops.hostel (school_id, name, kind, warden, warden_staff_id)
select pg_temp.qa_id(), h.n, h.k, st.full_name, st.id
  from _ops_who w
  cross join (values ('Aravali Boys Hostel', 'boys', 1), ('Meera Girls Hostel', 'girls', 2)) h(n, k, i)
  join lateral (select id, full_name from public.staff where school_id = pg_temp.qa_id() and role = 'support' order by id offset (h.i - 1) limit 1) st on true
 where w.has_hostel
on conflict (school_id, name) do nothing;
create temp table _h on commit drop as
select h.id hostel_id, h.kind, u.id unit_id from ops.hostel h join ops.ops_unit u on u.school_id = h.school_id and u.kind = 'hostel' and u.legacy_ref = h.id
 where h.school_id = pg_temp.qa_id();
insert into ops.ops_unit (school_id, kind, name, code, parent_id)
select pg_temp.qa_id(), 'block', 'Block A (' || initcap(h.kind) || ')', 'A-' || upper(left(h.kind, 1)), h.unit_id from _h h
on conflict (school_id, kind, name) do nothing;

-- unit heads: principal heads everything of the campus, an office clerk staffs the library and gate, support staff work the hostels and mess
insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role, starts_on)
select pg_temp.qa_id(), u.id, w.head, 'head', '2026-04-01'
  from ops.ops_unit u cross join _ops_who w where u.school_id = pg_temp.qa_id() and u.kind in ('library', 'gate', 'store', 'route_group', 'mess', 'hostel') and u.parent_id is null
on conflict (unit_id, staff_id, unit_role) do nothing;
insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role, starts_on)
select pg_temp.qa_id(), u.id, w.office, 'staff', '2026-04-01'
  from ops.ops_unit u cross join _ops_who w where u.school_id = pg_temp.qa_id() and u.kind in ('library', 'gate', 'store')
on conflict (unit_id, staff_id, unit_role) do nothing;
insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role, starts_on)
select pg_temp.qa_id(), u.id, coalesce(w.s3, w.s1), 'staff', '2026-04-01'
  from ops.ops_unit u cross join _ops_who w where u.school_id = pg_temp.qa_id() and u.kind in ('mess', 'hostel') and w.has_hostel
on conflict (unit_id, staff_id, unit_role) do nothing;
insert into ops.ops_role_grant (school_id, staff_id, role, starts_on)
select pg_temp.qa_id(), w.head, 'ops_head', '2026-04-01' from _ops_who w
on conflict (school_id, staff_id, role) do nothing;

-- ---------------------------------------------------------------- rooms (20 rooms x 3 beds per hostel, two floors)
insert into ops.hostel_room (school_id, hostel_id, name, beds, block_unit_id, floor)
select pg_temp.qa_id(), h.hostel_id, (case when n <= 10 then '1' else '2' end) || lpad(((n - 1) % 10 + 1)::text, 2, '0'), 3, b.id, case when n <= 10 then 1 else 2 end
  from _h h cross join generate_series(1, 20) n
  join ops.ops_unit b on b.school_id = pg_temp.qa_id() and b.kind = 'block' and b.parent_id = h.unit_id
on conflict (hostel_id, name) do nothing;

-- ---------------------------------------------------------------- allotments: about 45 % of each gender, same hostel for the same gender
create temp table _res on commit drop as
select s.id student_id, s.gender::text g, h.hostel_id,
       row_number() over (partition by h.hostel_id order by s.id) rn
  from public.student s
  join _h h on (h.kind = 'boys' and s.gender = 'male') or (h.kind = 'girls' and s.gender = 'female')
 where s.school_id = pg_temp.qa_id() and s.status = 'active' and pg_temp.hz(s.id::text || 'host', 100) < 45;
insert into ops.hostel_allocation (school_id, room_id, bed_no, student_id, from_date)
select pg_temp.qa_id(), r.id, ((x.rn - 1) % 3 + 1)::int2, x.student_id, date '2026-06-24' + pg_temp.hz(x.student_id::text || 'hd', 6)
  from _res x join lateral (select id from ops.hostel_room where hostel_id = x.hostel_id order by name offset ((x.rn - 1) / 3)::int limit 1) r on true
 where x.rn <= 60
   and not exists (select 1 from ops.hostel_allocation a where a.student_id = x.student_id and a.to_date is null)
   and not exists (select 1 from ops.hostel_allocation a where a.room_id = r.id and a.bed_no = ((x.rn - 1) % 3 + 1) and a.to_date is null);
-- one student has moved rooms earlier (a closed allocation)
create temp table _cur on commit drop as
select a.student_id, a.room_id, a.bed_no, r.hostel_id, a.id aid from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
 where a.school_id = pg_temp.qa_id() and a.to_date is null;

-- ---------------------------------------------------------------- mess
create temp table _mess on commit drop as
select u.id mess_id from ops.ops_unit u where u.school_id = pg_temp.qa_id() and u.kind = 'mess' and u.code = 'MAIN' and (select has_hostel from _ops_who);
insert into ops.mess_setting (unit_id, school_id, capacity, billing, rate_breakfast, rate_lunch, rate_snacks, rate_dinner, monthly_rate, guest_rate, meals, join_requests, windows)
select m.mess_id, pg_temp.qa_id(), 150, 'per_meal', 30, 60, 20, 60, 4200, 80, 15, true, ops._mc_default_windows() from _mess m
on conflict (unit_id) do nothing;

insert into ops.mess_plan (school_id, mess_id, student_id, from_date, to_date, meals, created_by)
select pg_temp.qa_id(), m.mess_id, c.student_id, date '2026-07-01', null, case when pg_temp.hz(c.student_id::text || 'mp', 5) = 0 then 11 else 15 end, w.head
  from _cur c cross join _mess m cross join _ops_who w
 where not exists (select 1 from ops.mess_plan p where p.student_id = c.student_id and p.to_date is null);
-- a few non-residents also eat in the mess (day scholars), a few plans have ended
insert into ops.mess_plan (school_id, mess_id, student_id, from_date, to_date, meals, created_by)
select pg_temp.qa_id(), m.mess_id, s.id, date '2026-08-01', null, 3, w.head
  from _mess m cross join _ops_who w join public.student s on s.school_id = pg_temp.qa_id() and s.status = 'active'
 where pg_temp.hz(s.id::text || 'ds', 100) < 6
   and not exists (select 1 from ops.hostel_allocation a where a.student_id = s.id and a.to_date is null)
   and not exists (select 1 from ops.mess_plan p where p.student_id = s.id and p.to_date is null)
 limit 6;

-- menu: last two days to the next 7 days
insert into ops.mess_menu (school_id, mess_id, on_date, meal, items, veg, updated_by)
select pg_temp.qa_id(), m.mess_id, d::date, x.meal,
       string_to_array((case x.meal
         when 'breakfast' then (array['Poha,Jalebi,Tea','Aloo paratha,Curd,Tea','Idli,Sambar,Chutney,Tea','Upma,Banana,Tea','Puri bhaji,Tea','Bread omelette,Tea','Chole kulche,Tea'])[1 + (extract(doy from d)::int % 7)]
         when 'lunch' then (array['Dal tadka,Mix veg,Roti,Rice,Salad','Rajma,Jeera rice,Roti,Raita','Kadhi,Aloo gobi,Roti,Rice','Chole,Bhature,Rice,Pickle','Dal makhani,Paneer,Roti,Rice','Sambar,Rice,Papad,Curd','Dal fry,Lauki,Roti,Rice'])[1 + (extract(doy from d)::int % 7)]
         when 'snacks' then (array['Samosa,Tea','Biscuits,Tea','Pakoda,Tea','Sandwich,Tea'])[1 + (extract(doy from d)::int % 4)]
         else (array['Dal,Roti,Rice,Gulab jamun','Paneer butter masala,Roti,Rice','Mix dal,Roti,Jeera rice,Salad','Veg pulao,Raita,Papad','Matar paneer,Roti,Rice','Egg curry,Roti,Rice','Aloo matar,Roti,Rice,Kheer'])[1 + (extract(doy from d)::int % 7)] end), ','),
       not (x.meal = 'dinner' and extract(isodow from d) = 3), (select head from _ops_who)
  from _mess m cross join generate_series(date '2026-12-10', date '2026-12-19', interval '1 day') d
  cross join (values ('breakfast'), ('lunch'), ('snacks'), ('dinner')) x(meal)
on conflict (mess_id, on_date, meal) do nothing;

-- closure: winter break (future) and a past water-supply closure
insert into ops.mess_closure (school_id, mess_id, from_date, to_date, meals, reason, created_by)
select pg_temp.qa_id(), m.mess_id, c.f, c.t, c.ml, c.r, w.head
  from _mess m cross join _ops_who w cross join (values
    (date '2026-12-25', date '2026-12-31', 15, 'Winter break: mess closed'),
    (date '2026-11-18', date '2026-11-18', 3, 'Kitchen water supply repair: breakfast and lunch closed')) c(f, t, ml, r)
 where not exists (select 1 from ops.mess_closure z where z.mess_id = m.mess_id and z.from_date = c.f);

-- coupons for today and the next four days, one per meal (what the screen's Make coupons does); today's breakfast and lunch mostly used
insert into ops.mess_coupon (school_id, mess_id, student_id, on_date, meals, void_mask, token, created_by)
select pg_temp.qa_id(), m.mess_id, p.student_id, d::date, b.bit::smallint, 0, ops._mc_token(), w.head
  from _mess m cross join _ops_who w
  join ops.mess_plan p on p.mess_id = m.mess_id and p.to_date is null and p.from_date <= current_date
  cross join generate_series(date '2026-12-12', date '2026-12-16', interval '1 day') d
  cross join (values (1), (2), (4), (8)) b(bit)
 where (p.meals & b.bit) > 0 and d::date not between date '2026-12-25' and date '2026-12-31'
   and not exists (select 1 from ops.mess_coupon c where c.student_id = p.student_id and c.on_date = d::date and c.meals = b.bit and c.status = 'issued');
update ops.mess_coupon c set used_mask = c.meals, used_at = c.on_date + time '08:30' - interval '5.5 hours' + (pg_temp.hz(c.id::text, 90) || ' minutes')::interval, used_by = (select head from _ops_who)
 where c.school_id = pg_temp.qa_id() and c.on_date = date '2026-12-12' and c.meals in (1, 2) and c.used_mask = 0 and pg_temp.hz(c.id::text || 'u', 100) < 75;
-- meal log for today (present for used coupons, a few skipped dinners tomorrow)
insert into ops.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source, by_staff)
select pg_temp.qa_id(), c.mess_id, c.student_id, c.on_date, case c.meals when 1 then 'breakfast' else 'lunch' end, 'present', 'scan', c.used_by
  from ops.mess_coupon c where c.school_id = pg_temp.qa_id() and c.used_mask > 0 and c.student_id is not null
on conflict (student_id, on_date, meal) do nothing;

-- join requests from day scholars
insert into ops.mess_join_request (school_id, mess_id, student_id, from_date, meals, note, status)
select pg_temp.qa_id(), m.mess_id, s.id, date '2026-12-15', 3, 'I would like lunch in the mess on college days.', 'requested'
  from _mess m join public.student s on s.school_id = pg_temp.qa_id() and s.status = 'active'
 where pg_temp.hz(s.id::text || 'jr', 100) < 10
   and not exists (select 1 from ops.hostel_allocation a where a.student_id = s.id and a.to_date is null)
   and not exists (select 1 from ops.mess_plan p where p.student_id = s.id and p.to_date is null)
   and not exists (select 1 from ops.mess_join_request q where q.student_id = s.id and q.mess_id = m.mess_id)
 limit 3;

-- ---------------------------------------------------------------- hostel booking window, applications, waiting list
insert into ops.hostel_booking_setting (school_id, enabled, updated_by, updated_at)
select pg_temp.qa_id(), true, w.head, now() from _ops_who w where w.has_hostel on conflict (school_id) do nothing;
insert into ops.hostel_booking_window (school_id, name, opens_at, closes_at, check_in, status, max_choices, roommates, allot_by, booking_fee, pay_first, created_by)
select pg_temp.qa_id(), 'Hostel booking 2027-28', timestamptz '2026-12-01 09:00+05:30', timestamptz '2026-12-31 18:00+05:30', date '2027-06-28', 'open', 2, true, 'first_come', 0, false, w.head
  from _ops_who w where w.has_hostel and not exists (select 1 from ops.hostel_booking_window x where x.school_id = pg_temp.qa_id() and x.name = 'Hostel booking 2027-28');
create temp table _win on commit drop as select id from ops.hostel_booking_window where school_id = pg_temp.qa_id() and name = 'Hostel booking 2027-28';
insert into ops.hostel_booking_option (school_id, window_id, hostel_id, sharing, label, fee, seats)
select pg_temp.qa_id(), w.id, h.hostel_id, o.sh, o.lb, o.fee, o.seats from _win w cross join _h h
  cross join (values (3, 'Triple sharing', 42000, 3), (2, 'Double sharing', 60000, 2)) o(sh, lb, fee, seats)
on conflict (window_id, hostel_id, sharing, label) do nothing;
-- applications: 8 per hostel from students without a bed; the first ones get seats pending, the rest wait
insert into ops.hostel_booking_app (school_id, window_id, student_id, choices, note, status, reason, submitted_at)
select pg_temp.qa_id(), w.id, z.student_id, array[z.o1, z.o2], z.note, z.st, z.reason, timestamptz '2026-12-03 10:00+05:30' + (z.rn * 7 || ' hours')::interval
  from _win w cross join lateral (
    select s.id student_id, row_number() over (partition by h.hostel_id order by s.id) rn,
           (select id from ops.hostel_booking_option o where o.window_id = w.id and o.hostel_id = h.hostel_id and o.sharing = 3) o1,
           (select id from ops.hostel_booking_option o where o.window_id = w.id and o.hostel_id = h.hostel_id and o.sharing = 2) o2,
           case when pg_temp.hz(s.id::text || 'n', 3) = 0 then 'Prefer a room on the first floor.' end note,
           null::text reason, 'submitted'::text st
      from _h h join public.student s on ((h.kind = 'boys' and s.gender = 'male') or (h.kind = 'girls' and s.gender = 'female'))
     where s.school_id = pg_temp.qa_id() and s.status = 'active'
       and not exists (select 1 from ops.hostel_allocation a where a.student_id = s.id and a.to_date is null)
       and pg_temp.hz(s.id::text || 'bk', 100) < 22) z
 where z.rn <= 8
on conflict (window_id, student_id) do nothing;
update ops.hostel_booking_app a set status = 'waitlisted', reason = 'All seats in your choices are taken; you are on the waiting list.'
 where a.school_id = pg_temp.qa_id() and a.status = 'submitted' and a.id in (select id from ops.hostel_booking_app where school_id = pg_temp.qa_id() order by submitted_at offset 5);
update ops.hostel_booking_app a set status = 'withdrawn' where a.school_id = pg_temp.qa_id() and a.status = 'submitted' and a.id = (select min(id) from ops.hostel_booking_app where school_id = pg_temp.qa_id() and status = 'submitted' and pg_temp.hz(id::text, 3) = 0);

-- ---------------------------------------------------------------- hostel passes (outing and home), complaints, room change, check-ins, roll
insert into ops.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by, status, decided_by, decision_note, left_at, returned_at, needs_parent, created_at)
select pg_temp.qa_id(), c.student_id, c.hostel_id, x.k, x.r, x.o::timestamptz, x.b::timestamptz, x.st, case when x.st <> 'pending' then w.head end,
       case x.st when 'declined' then 'Exams next week; please apply after the test.' end,
       case when x.st in ('out', 'back') then x.o::timestamptz + interval '10 minutes' end,
       case when x.st = 'back' then x.b::timestamptz - interval '20 minutes' end, false, x.o::timestamptz - interval '1 day'
  from _ops_who w
  join lateral (select * from _cur order by student_id offset 0 limit 30) c on true
  join (values (0, 'outing', 'Visit to the market for stationery', '2026-12-12 16:00+05:30', '2026-12-12 20:00+05:30', 'pending'),
               (1, 'home', 'Cousin''s wedding at home', '2026-12-18 09:00+05:30', '2026-12-21 20:00+05:30', 'approved'),
               (2, 'outing', 'Doctor appointment', '2026-12-12 10:00+05:30', '2026-12-12 14:00+05:30', 'out'),
               (3, 'home', 'Weekend at home', '2026-12-05 17:00+05:30', '2026-12-07 20:00+05:30', 'back'),
               (4, 'outing', 'Movie with friends', '2026-12-09 18:00+05:30', '2026-12-09 22:00+05:30', 'declined'),
               (5, 'outing', 'Meeting a local guardian', '2026-12-10 11:00+05:30', '2026-12-10 18:00+05:30', 'back'),
               (6, 'home', 'Family function', '2026-12-11 09:00+05:30', '2026-12-11 21:00+05:30', 'out')) x(i, k, r, o, b, st)
    on c.student_id = (select student_id from _cur order by student_id offset x.i * 3 limit 1)
 where not exists (select 1 from ops.hostel_pass p where p.student_id = c.student_id and p.out_at = x.o::timestamptz);

insert into ops.hostel_complaint (school_id, unit_id, hostel_id, room_id, student_id, kind, category, title, detail, status, assigned_staff_id, resolution, raised_by_staff, created_at, updated_at, resolved_at)
select pg_temp.qa_id(), h.unit_id, h.hostel_id, c.room_id, c.student_id, x.k, x.cat, x.t, x.d, x.st, case when x.st <> 'open' then w.s1 end,
       case when x.st in ('resolved', 'closed') then 'Fixed by the maintenance team.' end, null,
       timestamptz '2026-12-04 10:00+05:30' + (x.i || ' days')::interval, timestamptz '2026-12-05 10:00+05:30' + (x.i || ' days')::interval,
       case when x.st in ('resolved', 'closed') then timestamptz '2026-12-06 12:00+05:30' + (x.i || ' days')::interval end
  from _ops_who w cross join _h h
  join (values (0, 'complaint', 'water', 'Hot water not coming in the morning', 'The geyser on our floor is not working since Monday.', 'open'),
               (1, 'complaint', 'electrical', 'Fan making noise', 'Ceiling fan in the room wobbles and makes noise at night.', 'in_progress'),
               (2, 'complaint', 'internet', 'Wi-Fi slow in the evening', 'Speed drops after 8 pm so online classes break.', 'resolved'),
               (3, 'room_change', 'roommate', 'Room change request', 'Please move me to a quieter room on the second floor; I study late.', 'open'),
               (4, 'room_change', 'room', 'Room change request: closer to the warden', 'I am recovering from an injury and need a ground floor room.', 'in_progress')) x(i, k, cat, t, d, st) on true
  join lateral (select * from _cur c2 where c2.hostel_id = h.hostel_id order by c2.student_id offset x.i * 2 limit 1) c on true
 where not exists (select 1 from ops.hostel_complaint q where q.hostel_id = h.hostel_id and q.title = x.t);

insert into ops.hostel_checkin_log (school_id, unit_id, hostel_id, student_id, kind, at, note, by_staff)
select pg_temp.qa_id(), h.unit_id, h.hostel_id, c.student_id, case when pg_temp.hz(c.student_id::text || 'k', 4) = 0 then 'out' else 'in' end,
       date '2026-12-11' + time '19:00' - interval '5.5 hours' + (pg_temp.hz(c.student_id::text || 'at', 180) || ' minutes')::interval, null, w.s1
  from _ops_who w cross join _h h join _cur c on c.hostel_id = h.hostel_id
 where pg_temp.hz(c.student_id::text || 'cl', 100) < 40
   and not exists (select 1 from ops.hostel_checkin_log l where l.student_id = c.student_id and l.at::date = date '2026-12-11');
insert into ops.hostel_checkin_log (school_id, unit_id, hostel_id, kind, at, visitor_name, visitor_relation, visitor_phone, note, by_staff)
select pg_temp.qa_id(), h.unit_id, h.hostel_id, 'visitor_in', timestamptz '2026-12-11 17:10+05:30', 'Ramesh Sharma', 'Father', '9876500011', 'Met his son in the visitors room', w.s1
  from _ops_who w cross join _h h where h.kind = 'boys'
   and not exists (select 1 from ops.hostel_checkin_log l where l.hostel_id = h.hostel_id and l.visitor_name = 'Ramesh Sharma');

insert into ops.hostel_roll (school_id, hostel_id, on_date, student_id, status, marked_by, marked_at)
select pg_temp.qa_id(), c.hostel_id, d::date, c.student_id,
       case when pg_temp.hz(c.student_id::text || d::text, 25) = 0 then 'absent' when pg_temp.hz(c.student_id::text || d::text || 'p', 25) = 0 then 'on_pass' else 'present' end,
       w.s1, d::date + time '22:00' - interval '5.5 hours'
  from _ops_who w cross join _cur c cross join generate_series(date '2026-12-09', date '2026-12-11', interval '1 day') d
on conflict (hostel_id, on_date, student_id) do nothing;

-- nothing from here may be sent: any queued message for the QA campus is marked done
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
