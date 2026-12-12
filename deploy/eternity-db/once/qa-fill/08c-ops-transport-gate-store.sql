-- 08c Transport (4 routes with stops, buses, crew, riders, passes, documents, fuel, service), gate (visitors with gate names, gate log, early-leave
-- passes, pick-up persons, front desk), store (items, stock moves, purchase requests, vendor, a purchase request with approval steps).
-- Run after 08-ops-setup.sql (needs the main gate, store and route-group units).
create temp table _tr on commit drop as
select (select id from public.academic_year where school_id = pg_temp.qa_id() and is_current) ay,
       app.ops_main_unit(pg_temp.qa_id(), 'route_group') rg, app.ops_main_unit(pg_temp.qa_id(), 'gate') gate_main,
       app.ops_main_unit(pg_temp.qa_id(), 'store') store,
       (select id from ops.ops_unit where school_id = pg_temp.qa_id() and kind = 'gate' and code = 'BACK') gate_back,
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'principal' order by id limit 1) head,
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'office' order by id limit 1) office,
       (select case slug when 'qa-vps-jaipur' then 'RJ14' when 'qa-vcc-jaipur' then 'RJ14' when 'qa-vnu-jaipur' then 'RJ14' when 'qa-vps-ajmer' then 'RJ01' when 'qa-vps-kota' then 'RJ20'
                        when 'qa-vcs-udaipur' then 'RJ27' when 'qa-vnu-jodhpur' then 'RJ19' else 'RJ07' end from qa_s) rto,
       (select case slug when 'qa-vps-jaipur' then 26.9124 when 'qa-vcc-jaipur' then 26.9124 when 'qa-vnu-jaipur' then 26.9124 when 'qa-vps-ajmer' then 26.4499 when 'qa-vps-kota' then 25.2138
                        when 'qa-vcs-udaipur' then 24.5854 when 'qa-vnu-jodhpur' then 26.2389 else 28.0229 end from qa_s) lat0,
       (select case slug when 'qa-vps-jaipur' then 75.7873 when 'qa-vcc-jaipur' then 75.7873 when 'qa-vnu-jaipur' then 75.7873 when 'qa-vps-ajmer' then 74.6399 when 'qa-vps-kota' then 75.8648
                        when 'qa-vcs-udaipur' then 73.7125 when 'qa-vnu-jodhpur' then 73.0243 else 73.3119 end from qa_s) lng0;

-- ---------------------------------------------------------------- routes and stops
insert into ops.route (school_id, code, name, notes, annual_fee, ops_unit_id)
select pg_temp.qa_id(), 'R' || n, (array['North Loop','South Loop','East Loop','West Loop'])[n], 'Morning pick-up and afternoon drop', 9000 + n * 1200, t.rg
  from _tr t cross join generate_series(1, 4) n on conflict (school_id, code) do nothing;
insert into ops.route_stop (school_id, route_id, seq, name, landmark, lat, lng, geofence_m, sched_am, sched_pm, cum_distance_m)
select pg_temp.qa_id(), r.id, k, (array['Bus stand','Main chowk','Gandhi Nagar','Station road','Civil lines','Hospital circle','Market square','Garden gate'])[1 + ((r.n * 3 + k) % 8)] || ' ' || r.code,
       (array['Near the petrol pump','Opposite the temple','Next to the post office','Beside the water tank'])[1 + (k % 4)],
       t.lat0 + (r.n - 2.5) * 0.018 * ((k::float) / 6) + ((k % 2) * 0.002), t.lng0 + (r.n % 2 * 2 - 1) * 0.012 * k / 6 + (r.n - 2.5) * 0.004, 120,
       (time '06:50' + ((7 - k) * 6 || ' minutes')::interval)::time, (time '14:30' + (k * 6 || ' minutes')::interval)::time, k * 1900
  from _tr t cross join (select id, code, substr(code, 2)::int n from ops.route where school_id = pg_temp.qa_id()) r cross join generate_series(1, 6) k
on conflict (route_id, seq) do nothing;

-- ---------------------------------------------------------------- buses, crew
insert into ops.bus (school_id, code, registration_no, capacity)
select pg_temp.qa_id(), 'BUS-' || n, t.rto || ' PA ' || (1000 + n * 111 + pg_temp.qa_id() % 100)::text, 40 + (n % 2) * 12 from _tr t cross join generate_series(1, 4) n
on conflict (school_id, code) do nothing;
create temp table _crew on commit drop as
select row_number() over (order by (role <> 'transport'), id) rn, id staff_id from public.staff where school_id = pg_temp.qa_id() and role in ('transport', 'support');
insert into ops.bus_assignment (school_id, bus_id, route_id, academic_year_id, driver_staff_id, conductor_staff_id)
select pg_temp.qa_id(), b.id, r.id, t.ay, d.staff_id, c.staff_id
  from _tr t join ops.bus b on b.school_id = pg_temp.qa_id() join ops.route r on r.school_id = pg_temp.qa_id() and substr(r.code, 2) = substr(b.code, 5)
  join _crew d on d.rn = substr(b.code, 5)::int join _crew c on c.rn = substr(b.code, 5)::int + 1
on conflict (bus_id, route_id, academic_year_id) do nothing;

-- ---------------------------------------------------------------- riders and passes
insert into ops.student_transport (school_id, student_id, academic_year_id, route_id, pickup_stop_id, drop_stop_id)
select pg_temp.qa_id(), s.id, t.ay, r.id,
       (select id from ops.route_stop where route_id = r.id and seq = 1 + pg_temp.hz(s.id::text || 'pk', 6)),
       (select id from ops.route_stop where route_id = r.id and seq = 1 + pg_temp.hz(s.id::text || 'pk', 6))
  from _tr t join public.student s on s.school_id = pg_temp.qa_id() and s.status = 'active'
  join lateral (select id from ops.route where school_id = pg_temp.qa_id() order by code offset pg_temp.hz(s.id::text || 'rt', 4) limit 1) r on true
 where pg_temp.hz(s.id::text || 'tr', 100) < case when (select higher from qa_s) then 22 else 38 end
on conflict (student_id, academic_year_id) do nothing;
insert into ops.bus_pass (school_id, student_transport_id, student_id, academic_year_id, code, valid_to, status)
select pg_temp.qa_id(), st.id, st.student_id, st.academic_year_id, upper(substr(md5('buspass' || st.id || pg_temp.qa_id()), 1, 12)), date '2027-03-31', 'active'
  from ops.student_transport st where st.school_id = pg_temp.qa_id() and pg_temp.hz(st.id::text || 'bp', 100) < 70
on conflict do nothing;

-- ---------------------------------------------------------------- bus documents, fuel, service
insert into ops.bus_document (school_id, bus_id, kind, doc_no, issued_on, expires_on)
select pg_temp.qa_id(), b.id, d.k, upper(left(d.k, 3)) || '/' || b.code || '/' || extract(year from current_date)::int, date '2026-01-10' + b.id::int % 20, date '2026-01-10' + d.days + b.id::int % 20
  from ops.bus b cross join (values ('registration', 3650), ('insurance', 365), ('fitness', 365), ('pollution', 180), ('permit', 1825)) d(k, days)
 where b.school_id = pg_temp.qa_id() and not exists (select 1 from ops.bus_document z where z.bus_id = b.id and z.kind = d.k);
insert into ops.bus_fuel_log (school_id, bus_id, filled_on, litres, amount, odometer_km, full_tank, station)
select pg_temp.qa_id(), b.id, date '2026-12-12' - w * 9 - b.id::int % 3, 60 + pg_temp.hz(b.id::text || w, 30), (60 + pg_temp.hz(b.id::text || w, 30)) * 92, 41000 + b.id::int % 500 * 10 + (6 - w) * 410, true, 'Indian Oil, ring road'
  from ops.bus b cross join generate_series(0, 5) w
 where b.school_id = pg_temp.qa_id() and not exists (select 1 from ops.bus_fuel_log z where z.bus_id = b.id and z.filled_on = date '2026-12-12' - w * 9 - b.id::int % 3);
insert into ops.bus_service (school_id, bus_id, kind, done_on, odometer_km, cost, vendor, notes, next_due_on)
select pg_temp.qa_id(), b.id, 'service', date '2026-10-05' + b.id::int % 15, 39000 + b.id::int % 300, 6800, 'Shree Auto Works', 'Oil, filters and brake check', date '2027-01-05' + b.id::int % 15
  from ops.bus b where b.school_id = pg_temp.qa_id() and not exists (select 1 from ops.bus_service z where z.bus_id = b.id);
insert into ops.transport_duty (school_id, bus_assignment_id, on_date, shift, driver_staff_id, conductor_staff_id, status, created_by)
select pg_temp.qa_id(), a.id, d::date, sh.s::public.trip_shift, a.driver_staff_id, a.conductor_staff_id, 'planned', null
  from ops.bus_assignment a cross join generate_series(date '2026-12-14', date '2026-12-16', interval '1 day') d cross join (values ('morning'), ('afternoon')) sh(s)
 where a.school_id = pg_temp.qa_id() on conflict do nothing;

-- ---------------------------------------------------------------- gate: visitors for the last five working days, gate log
insert into ops.visitor (school_id, name, phone, purpose, meeting, id_proof, vehicle, badge_no, in_at, out_at, created_by, ops_unit_id, host_staff_id, in_gate_unit, in_gate, out_gate_unit, out_gate)
select pg_temp.qa_id(), (array['Rajesh Khandelwal','Sunil Meena','Pooja Agarwal','Mohan Lal','Anil Bhatt','Savita Devi','Imran Khan','Deepak Joshi','Ritu Sharma','Kailash Gupta','Neeraj Saxena','Farida Begum'])[1 + (g % 12)],
       '98' || lpad((pg_temp.hz('ph' || g, 90000000) + 10000000)::text, 8, '0'),
       (array['Meeting the principal','Parent meeting','Courier delivery','Book supplier','Fee enquiry','Admission enquiry','Maintenance work','Guest lecture'])[1 + (g % 8)],
       (select full_name from public.staff where school_id = pg_temp.qa_id() and role in ('principal', 'office', 'subject_teacher') order by id offset pg_temp.hz('hs' || g, 12) limit 1),
       (array['Aadhaar','Driving licence','Voter ID','College ID'])[1 + (g % 4)], case when g % 3 = 0 then t.rto || ' ' || chr(65 + g % 26) || chr(66 + g % 20) || ' ' || (1000 + g * 7) end, 'V-' || lpad(g::text, 3, '0'),
       d.day + time '08:30' - interval '5.5 hours' + ((g * 37) % 480 || ' minutes')::interval,
       case when not (d.day = date '2026-12-12' and g % 6 = 0) then d.day + time '08:30' - interval '5.5 hours' + (((g * 37) % 480 + 20 + g % 50) || ' minutes')::interval end,
       t.office, case when g % 4 = 0 then t.gate_back else t.gate_main end,
       (select id from public.staff where school_id = pg_temp.qa_id() and role in ('principal', 'office', 'subject_teacher') order by id offset pg_temp.hz('hs' || g, 12) limit 1),
       case when g % 4 = 0 then t.gate_back else t.gate_main end, case when g % 4 = 0 then 'Back Gate' else 'Main Gate' end,
       case when g % 4 = 0 then t.gate_back else t.gate_main end, case when g % 4 = 0 then 'Back Gate' else 'Main Gate' end
  from _tr t cross join generate_series(1, 40) g
  join lateral (select (date '2026-12-12' - (g % 6))::date as day) d on true
 where not exists (select 1 from ops.visitor v where v.school_id = pg_temp.qa_id() and v.badge_no = 'V-' || lpad(g::text, 3, '0'));

insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, visitor_id, label, vehicle_no, result, note, source, by_staff, entry_gate_unit, entry_gate)
select v.school_id, v.ops_unit_id, v.in_at, 'in', 'visitor', v.id, v.name, v.vehicle, 'ok', v.purpose, 'manual', v.created_by, v.ops_unit_id, (select name from ops.ops_unit where id = v.ops_unit_id)
  from ops.visitor v where v.school_id = pg_temp.qa_id()
   and not exists (select 1 from ops.gate_log l where l.school_id = v.school_id and l.visitor_id = v.id and l.direction = 'in');
insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, visitor_id, label, vehicle_no, result, source, by_staff, entry_gate_unit, entry_gate)
select v.school_id, v.ops_unit_id, v.out_at, 'out', 'visitor', v.id, v.name, v.vehicle, 'ok', 'manual', v.created_by, v.ops_unit_id, (select name from ops.ops_unit where id = v.ops_unit_id)
  from ops.visitor v where v.school_id = pg_temp.qa_id() and v.out_at is not null
   and not exists (select 1 from ops.gate_log l where l.school_id = v.school_id and l.visitor_id = v.id and l.direction = 'out');
-- staff and delivery vehicles at the gate this week, one flagged entry
insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, label, vehicle_no, result, note, source, by_staff, entry_gate_unit, entry_gate)
select pg_temp.qa_id(), t.gate_main, d::date + time '07:30' - interval '5.5 hours' + (x.i * 11 || ' minutes')::interval, 'in', x.subj, x.lbl, x.veh, x.res, x.note, 'manual', t.office, t.gate_main, 'Main Gate'
  from _tr t cross join generate_series(date '2026-12-08', date '2026-12-12', interval '1 day') d
  cross join (values (1, 'vehicle', 'Water tanker', 'RJ14 GA 4421', 'ok', null), (2, 'vehicle', 'Stationery supplier van', 'RJ14 GB 3310', 'ok', 'Delivery for the store'),
                     (3, 'other', 'Contractor team', null, 'flagged', 'No gate pass shown at entry; sent to the office')) x(i, subj, lbl, veh, res, note)
 where not exists (select 1 from ops.gate_log l where l.school_id = pg_temp.qa_id() and l.label = x.lbl and l.at::date = d::date);
-- early-leave passes (history rows: the screen forces new passes to start as requested, so the triggers are skipped for this insert only)
set local session_replication_role = replica;
insert into ops.gate_pass (school_id, student_id, reason, pickup_name, pickup_relation, pickup_phone, leave_at, status, decided_by, decision_note, left_at, ops_unit_id, pickup_check, requested_by)
select pg_temp.qa_id(), s.id, x.r, x.pn, x.rel, '9812300011', x.lv::timestamptz, x.st, case when x.st <> 'requested' then t.head end, null,
       case when x.st = 'left' then x.lv::timestamptz + interval '5 minutes' end, t.gate_main, case when x.st in ('approved', 'left') then 'guardian' end, (select p.id from public.profile p where p.student_id = s.id limit 1)
  from _tr t cross join (values (3, 'Medical appointment', 'Mr. Suresh', 'Father', '2026-12-12 12:30+05:30', 'requested'),
                                (9, 'Family function', 'Mrs. Kavita', 'Mother', '2026-12-12 11:00+05:30', 'approved'),
                                (15, 'Fever', 'Mr. Anil', 'Uncle', '2026-12-11 10:30+05:30', 'left'),
                                (21, 'Going home early', 'Mr. Dinesh', 'Father', '2026-12-10 13:00+05:30', 'rejected')) x(i, r, pn, rel, lv, st)
  join public.student s on s.id = (select id from public.student where school_id = pg_temp.qa_id() and status = 'active' order by id offset x.i limit 1)
 where not exists (select 1 from ops.gate_pass p where p.student_id = s.id and p.leave_at = x.lv::timestamptz);
set local session_replication_role = origin;
insert into ops.pickup_person (school_id, student_id, name, relation, phone, active)
select pg_temp.qa_id(), s.id, x.n, x.rel, '98' || lpad((pg_temp.hz(s.id::text || x.n, 90000000) + 10000000)::text, 8, '0'), true
  from (select id, row_number() over (order by id) rn from public.student where school_id = pg_temp.qa_id() and status = 'active') s
  join (values (1, 'Ramesh Verma', 'Uncle'), (2, 'Seema Verma', 'Aunt'), (3, 'Hari Singh', 'Family driver')) x(i, n, rel) on x.i = s.rn
 where not exists (select 1 from ops.pickup_person p where p.student_id = s.id and p.name = x.n);
insert into ops.front_desk_log (school_id, ops_unit_id, kind, name, phone, subject, for_person, ref_no, detail, status, by_staff, created_at)
select pg_temp.qa_id(), t.gate_main, x.k, x.n, '9811100022', x.s, x.f, x.ref, x.d, x.st, t.office, timestamptz '2026-12-10 10:00+05:30' + (x.i || ' hours')::interval
  from _tr t cross join (values (1, 'enquiry', 'Mrs. Anjali Rawat', 'Admission for next session', 'Admissions desk', null, 'Wanted fee structure and seat availability.', 'closed'),
                                (2, 'courier_in', 'Speed Post', 'Parcel for the principal', 'Principal', 'EE123456789IN', 'Received at the front desk.', 'open'),
                                (3, 'call', 'Mr. Vikas Goyal', 'Asked for the bus route timing', 'Transport in-charge', null, 'Call back requested.', 'open'),
                                (4, 'key', 'Hall key', 'Seminar hall key taken by the sports teacher', 'Sports teacher', null, 'To be returned by 5 pm.', 'closed')) x(i, k, n, s, f, ref, d, st)
 where not exists (select 1 from ops.front_desk_log f where f.school_id = pg_temp.qa_id() and f.name = x.n and f.kind = x.k);

-- ---------------------------------------------------------------- store: items, stock moves, purchase requests
insert into ops.inventory_item (school_id, name, category, unit, min_stock, stock, store_unit_id, code, reorder_qty)
select pg_temp.qa_id(), x.n, x.c, x.u, x.mn, 0, t.store, 'ITM-' || lpad(x.i::text, 3, '0'), x.ro
  from _tr t cross join (values (1, 'A4 paper ream', 'Stationery', 'ream', 20, 60), (2, 'Whiteboard marker (black)', 'Stationery', 'piece', 40, 120), (3, 'Duster', 'Stationery', 'piece', 10, 30),
        (4, 'Floor cleaner 5 L', 'Housekeeping', 'can', 5, 20), (5, 'Phenyl 5 L', 'Housekeeping', 'can', 5, 20), (6, 'Hand wash 500 ml', 'Housekeeping', 'bottle', 20, 60),
        (7, 'Dustbin liner (large)', 'Housekeeping', 'packet', 15, 40), (8, 'LED tube light 20 W', 'Electrical', 'piece', 10, 30), (9, 'Ceiling fan', 'Electrical', 'piece', 2, 6),
        (10, 'Extension board', 'Electrical', 'piece', 5, 12), (11, 'First aid kit', 'Medical', 'kit', 3, 6), (12, 'Chalk box', 'Stationery', 'box', 15, 40),
        (13, 'Printer toner (black)', 'Stationery', 'cartridge', 3, 6), (14, 'Water purifier filter', 'Maintenance', 'piece', 2, 6), (15, 'Bench (3 seater)', 'Furniture', 'piece', 5, 10),
        (16, 'Register (200 pages)', 'Stationery', 'piece', 20, 60), (17, 'Broom', 'Housekeeping', 'piece', 10, 30), (18, 'Padlock', 'Maintenance', 'piece', 5, 15),
        (19, 'Staple pin box', 'Stationery', 'box', 20, 50), (20, 'Sanitiser 500 ml', 'Medical', 'bottle', 15, 40)) x(i, n, c, u, mn, ro)
on conflict do nothing;
insert into ops.inventory_move (school_id, item_id, kind, qty, person, note, by_staff, at, store_unit_id, dept)
select pg_temp.qa_id(), i.id, 'received', 40 + pg_temp.hz('rc' || i.id, 60), 'Supplier', 'Opening and purchase receipt', t.office, timestamptz '2026-10-01 11:00+05:30', t.store, null
  from _tr t join ops.inventory_item i on i.school_id = pg_temp.qa_id() and i.store_unit_id = t.store
 where not exists (select 1 from ops.inventory_move m where m.item_id = i.id and m.kind = 'received');
insert into ops.inventory_move (school_id, item_id, kind, qty, person, note, by_staff, at, store_unit_id, dept)
select pg_temp.qa_id(), i.id, 'issued', 3 + pg_temp.hz('is' || i.id || w, 10), (array['Class teacher','Office','Science lab','Accounts','Housekeeping'])[1 + pg_temp.hz('pp' || i.id || w, 5)], 'Issued against indent', t.office,
       timestamptz '2026-11-02 12:00+05:30' + (w * 9 || ' days')::interval, t.store, (array['Academics','Administration','Science','Accounts','Housekeeping'])[1 + pg_temp.hz('pp' || i.id || w, 5)]
  from _tr t join ops.inventory_item i on i.school_id = pg_temp.qa_id() and i.store_unit_id = t.store cross join generate_series(0, 2) w
 where not exists (select 1 from ops.inventory_move m where m.item_id = i.id and m.kind = 'issued' and m.at = timestamptz '2026-11-02 12:00+05:30' + (w * 9 || ' days')::interval);
-- a count adjustment leaves some items near zero, below their minimum
insert into ops.inventory_move (school_id, item_id, kind, qty, person, note, by_staff, at, store_unit_id)
select pg_temp.qa_id(), i.id, 'adjusted', -(i.stock - 2), 'Stock count', 'Count adjustment: damaged and missing stock written off', t.office, timestamptz '2026-12-05 16:00+05:30', t.store
  from _tr t join ops.inventory_item i on i.school_id = pg_temp.qa_id() and i.store_unit_id = t.store
 where pg_temp.hz('low' || i.id, 6) = 0 and i.stock > 3
   and not exists (select 1 from ops.inventory_move m where m.item_id = i.id and m.kind = 'adjusted');

insert into ops.inventory_purchase_request (school_id, store_unit_id, item_id, item_name, qty, unit, est_cost, needed_by, reason, vendor, status, requested_by, decided_by, decided_at, decision_note, created_at)
select pg_temp.qa_id(), t.store, (select id from ops.inventory_item where school_id = pg_temp.qa_id() and name = x.n), x.n, x.q, x.u, x.c, date '2026-12-28', x.r, x.v, x.st, t.office,
       case when x.st <> 'requested' then t.head end, case when x.st <> 'requested' then timestamptz '2026-12-09 15:00+05:30' end, case when x.st = 'approved' then 'Approved. Order from the usual supplier.' end, timestamptz '2026-12-08 10:00+05:30'
  from _tr t cross join (values ('Whiteboard marker (black)', 100, 'piece', 3000, 'Stock is below the minimum before exams', 'Classic Stationers', 'requested'),
                                ('A4 paper ream', 80, 'ream', 28000, 'Exam question papers and notices', 'Classic Stationers', 'approved'),
                                ('Printer toner (black)', 4, 'cartridge', 24000, 'Two printers in the office', 'Office Mart', 'ordered')) x(n, q, u, c, r, v, st)
 where not exists (select 1 from ops.inventory_purchase_request p where p.school_id = pg_temp.qa_id() and p.item_name = x.n);

-- a full purchase request with a vendor, two lines and approval steps (what the Purchase screens list)
insert into ops.pur_vendor (school_id, name, gstin, pan, contact_name, phone, email, address, categories, status)
select pg_temp.qa_id(), 'Classic Stationers', null, null, 'Rakesh Jain', '9414000111', 'sales@classic-stationers.example', 'Station road', array['Stationery'], 'active'
 where not exists (select 1 from ops.pur_vendor v where v.school_id = pg_temp.qa_id() and v.name = 'Classic Stationers');
insert into ops.pur_request (school_id, req_no, department_id, dept_name, store_unit_id, purpose, needed_by, est_total, status, requested_by, submitted_at, created_at)
select pg_temp.qa_id(), 'PR-2026-27-' || lpad((pg_temp.qa_id() % 1000)::text, 3, '0'), null, 'Administration', t.store, 'Furniture and stationery for the new reading hall', date '2027-01-15', 61000, 'pending', t.office, timestamptz '2026-12-09 10:30+05:30', timestamptz '2026-12-09 10:00+05:30'
  from _tr t where not exists (select 1 from ops.pur_request r where r.school_id = pg_temp.qa_id() and r.purpose like 'Furniture and stationery%');
insert into ops.pur_request_line (school_id, request_id, line_no, item_id, description, category, unit, qty, est_rate, est_amount)
select pg_temp.qa_id(), r.id, x.n, null, x.d, x.c, x.u, x.q, x.rt, x.q * x.rt
  from ops.pur_request r cross join (values (1, 'Bench (3 seater)', 'Furniture', 'piece', 10, 4200), (2, 'Register (200 pages)', 'Stationery', 'piece', 50, 380)) x(n, d, c, u, q, rt)
 where r.school_id = pg_temp.qa_id() and r.purpose like 'Furniture and stationery%' and not exists (select 1 from ops.pur_request_line l where l.request_id = r.id and l.line_no = x.n);
insert into ops.pur_step (school_id, request_id, seq, level, status)
select pg_temp.qa_id(), r.id, x.n, x.lv, x.st
  from ops.pur_request r cross join (values (1, 'store_head', 'approved'), (2, 'head', 'pending')) x(n, lv, st)
 where r.school_id = pg_temp.qa_id() and r.purpose like 'Furniture and stationery%' and not exists (select 1 from ops.pur_step s where s.request_id = r.id and s.seq = x.n);
update ops.pur_step s set decided_by = (select office from _tr), decided_name = 'Office', decided_at = timestamptz '2026-12-10 12:00+05:30', note = 'Needed for the new hall.'
 where s.school_id = pg_temp.qa_id() and s.status = 'approved' and s.decided_at is null;

update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
