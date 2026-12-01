// Facilities, maintenance and assets demo for Eternity Operations (package E), on Westbridge North (after scripts/demo-ops.mjs):
//   rooms and halls in the Academic Block and Hostel Zone, bookings by the demo teachers (professor@, classteacher@) including a
//   hall request waiting for approval, maintenance requests at every stage (one from student@ for their hostel room), work
//   orders for technician@, assets with warranty and AMC (one AMC lapsed, one ending soon), preventive schedules and
//   time-to-fix rules. Logins (demo-ops.mjs): facilities (head of facilities), technician (Academic Block staff).
// Idempotent. Undo: node scripts/demo-ops-facilities.mjs --remove
// Needs SUPABASE_ACCESS_TOKEN and SUPABASE_REF in .env.tokens.local.
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
if (!env.SUPABASE_REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 1500));
  return JSON.parse(t);
}

// Everything of the two demo zones (they exist only for the demo), and the campus's time-to-fix rules.
const REMOVE = `
do $$ declare v_school bigint := (select id from public.school where slug = 'westbridge-north'); v_z bigint[];
begin
  select array_agg(id) into v_z from public.ops_unit where school_id = v_school and kind = 'facility_zone' and name in ('Academic Block', 'Hostel Zone');
  perform set_config('audit.quiet', 'on', true);
  delete from public.work_order where unit_id = any(v_z);
  delete from public.maintenance_request where school_id = v_school and (unit_id = any(v_z) or title like 'Demo: %');
  delete from public.pm_schedule where unit_id = any(v_z);
  delete from public.asset where unit_id = any(v_z);
  delete from public.facility_booking where unit_id = any(v_z);
  delete from public.facility where zone_unit_id = any(v_z);
  delete from public.sla_policy where school_id = v_school;
end $$;`;

const BUILD = `
do $$ declare
  v_school bigint := (select id from public.school where slug = 'westbridge-north');
  zA bigint; zH bigint; v_tech bigint; v_prof bigint := 322; v_ct bigint := 332; v_stu bigint; v_room bigint; v_hunit bigint; v_room_name text;
  f_101 bigint; f_102 bigint; f_lab bigint; f_cl bigint; f_sem bigint; f_aud bigint; f_common bigint; f_ground bigint;
  a_ac bigint; a_proj bigint; a_gen bigint; a_ups bigint; r1 bigint; r2 bigint; r3 bigint; r4 bigint; r5 bigint; w bigint; pm bigint;
  d0 timestamp := date_trunc('day', now() at time zone 'Asia/Kolkata'); v_today date := (now() at time zone 'Asia/Kolkata')::date; s uuid := gen_random_uuid();
begin
  if v_school is null then raise exception 'Westbridge North not found'; end if;
  select id into zA from public.ops_unit where school_id = v_school and kind = 'facility_zone' and name = 'Academic Block';
  select id into zH from public.ops_unit where school_id = v_school and kind = 'facility_zone' and name = 'Hostel Zone';
  select st.id into v_tech from public.staff st join public.ops_unit_staff s on s.staff_id = st.id and s.unit_id = zA where st.full_name = 'Mr. Manoj Yadav';
  if zA is null or zH is null or v_tech is null then raise exception 'Run scripts/demo-ops.mjs first'; end if;
  if exists (select 1 from public.facility where zone_unit_id = zA) then raise notice 'already built'; return; end if;
  perform set_config('audit.quiet', 'on', true);

  -- rooms and halls
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zA, 'Room 101', 'A-101', 'classroom', 'Academic Block', '1', 60, true, false, 'Projector') returning id into f_101;
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zA, 'Room 102', 'A-102', 'classroom', 'Academic Block', '1', 60, true, false, null) returning id into f_102;
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zA, 'Physics Lab', 'A-PL', 'lab', 'Academic Block', '2', 30, true, false, 'Optics benches') returning id into f_lab;
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zA, 'Computer Lab 1', 'A-CL1', 'lab', 'Academic Block', '2', 40, true, false, '40 desktops, AC') returning id into f_cl;
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zA, 'Seminar Hall', 'A-SH', 'seminar', 'Academic Block', 'G', 120, true, true, 'Projector, sound system, AC') returning id into f_sem;
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zA, 'Main Auditorium', 'AUD', 'auditorium', 'Admin Block', 'G', 600, true, true, 'Stage, lights, sound') returning id into f_aud;
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zH, 'Hostel Common Room', 'H-CR', 'meeting', 'Boys Hostel A', 'G', 50, true, false, 'TV') returning id into f_common;
  insert into public.facility (school_id, zone_unit_id, name, code, kind, building, floor, capacity, bookable, needs_approval, features) values
    (v_school, zH, 'Sports Ground', 'GRD', 'sports', null, null, 500, true, true, 'Floodlights') returning id into f_ground;

  -- bookings: the professor's weekly lab slot, the class teacher's room, a seminar hall request waiting for approval
  insert into public.facility_booking (school_id, unit_id, facility_id, series_id, by_staff_id, purpose, starts_at, ends_at, status, decided_at)
  select v_school, zA, f_lab, s, v_prof, 'Physics practical, B.Tech year 1', (d0 + make_interval(days => 1 + 7 * i, hours => 10)) at time zone 'Asia/Kolkata',
         (d0 + make_interval(days => 1 + 7 * i, hours => 12)) at time zone 'Asia/Kolkata', 'approved', now() from generate_series(0, 3) i;
  insert into public.facility_booking (school_id, unit_id, facility_id, by_staff_id, purpose, attendees, starts_at, ends_at, status, decided_at) values
    (v_school, zA, f_101, v_ct, 'Extra class before the mid-semester exam', 55, (d0 + interval '2 days 14 hours') at time zone 'Asia/Kolkata', (d0 + interval '2 days 15 hours') at time zone 'Asia/Kolkata', 'approved', now()),
    (v_school, zA, f_sem, v_prof, 'Guest lecture: renewable energy', 110, (d0 + interval '5 days 11 hours') at time zone 'Asia/Kolkata', (d0 + interval '5 days 13 hours') at time zone 'Asia/Kolkata', 'requested', null),
    (v_school, zA, f_aud, v_ct, 'Department fest rehearsal', 300, (d0 + interval '9 days 15 hours') at time zone 'Asia/Kolkata', (d0 + interval '9 days 18 hours') at time zone 'Asia/Kolkata', 'requested', null);

  -- time-to-fix rules
  insert into public.sla_policy (school_id, category, priority, respond_hours, resolve_hours) values
    (v_school, 'any', 'urgent', 1, 4), (v_school, 'any', 'high', 4, 24), (v_school, 'electrical', 'high', 2, 8), (v_school, 'plumbing', 'normal', 8, 48);

  -- assets
  insert into public.asset (school_id, unit_id, facility_id, code, name, category, make, model, serial_no, purchase_date, purchase_value, supplier, invoice_no, warranty_to, amc_vendor, amc_contact, amc_from, amc_to, amc_cost, amc_visits_per_year, status)
  values (v_school, zA, f_cl, 'AC-CL1-01', 'Split AC 2 t, Computer Lab 1', 'AC', 'Voltas', '243V', 'VOL24-88213', v_today - 700, 68000, 'Cool Point Traders', 'CPT/23/118', v_today - 335,
          'Cool Point Services', 'Mr. Arora, 98100 00000', v_today - 340, v_today + 25, 9000, 4, 'in_use') returning id into a_ac;
  insert into public.asset (school_id, unit_id, facility_id, code, name, category, make, model, serial_no, purchase_date, purchase_value, supplier, warranty_to, status)
  values (v_school, zA, f_sem, 'PRJ-SH-01', 'Projector, Seminar Hall', 'Projector', 'Epson', 'EB-X51', 'EPX51-55410', v_today - 200, 52000, 'Vision AV', v_today + 530, 'under_repair') returning id into a_proj;
  insert into public.asset (school_id, unit_id, code, name, category, make, model, serial_no, purchase_date, purchase_value, supplier, warranty_to, amc_vendor, amc_from, amc_to, amc_cost, amc_visits_per_year, status)
  values (v_school, zA, 'GEN-01', 'Diesel generator 125 kVA', 'Generator', 'Kirloskar', 'KG1-125', 'KG125-3021', v_today - 1500, 1150000, 'Power Systems Ltd', v_today - 770,
          'Power Systems Ltd', v_today - 400, v_today - 35, 48000, 4, 'in_use') returning id into a_gen;
  insert into public.asset (school_id, unit_id, facility_id, code, name, category, make, model, purchase_date, purchase_value, warranty_to, status)
  values (v_school, zH, f_common, 'UPS-H-01', 'UPS 5 kVA, Hostel Common Room', 'UPS', 'APC', 'SRV5K', v_today - 90, 61000, v_today + 20, 'in_use') returning id into a_ups;
  insert into public.asset_event (school_id, asset_id, kind, on_date, cost, note) values
    (v_school, a_ac, 'amc_visit', v_today - 60, null, 'Quarterly AMC visit: gas pressure fine'),
    (v_school, a_gen, 'service', v_today - 95, 14500, 'Oil and filter change, load test'),
    (v_school, a_proj, 'status', v_today - 2, null, 'Lamp failed; sent for warranty repair');

  -- preventive schedules
  insert into public.pm_schedule (school_id, unit_id, asset_id, title, category, every_n, every_unit, next_due, lead_days, assignee_staff_id)
  values (v_school, zA, a_ac, 'Clean AC filters, Computer Lab 1', 'ac', 1, 'month', v_today + 3, 2, v_tech);
  insert into public.pm_schedule (school_id, unit_id, asset_id, title, category, every_n, every_unit, next_due, lead_days, vendor)
  values (v_school, zA, a_gen, 'Generator service (AMC)', 'electrical', 3, 'month', v_today + 12, 7, 'Power Systems Ltd');
  insert into public.pm_schedule (school_id, unit_id, facility_id, title, category, every_n, every_unit, next_due, assignee_staff_id)
  values (v_school, zA, f_aud, 'Check fire extinguishers, Admin Block', 'security', 6, 'month', v_today + 40, v_tech) returning id into pm;

  -- maintenance requests at every stage
  insert into public.maintenance_request (school_id, unit_id, facility_id, category, priority, title, description, status, raised_staff_id, sla_due_at, created_at)
  values (v_school, zA, f_101, 'electrical', 'high', 'Two ceiling fans not working', 'Fans 2 and 3 near the windows do not start.', 'new', v_prof, now() + interval '6 hours', now() - interval '2 hours') returning id into r1;
  insert into public.maintenance_request (school_id, unit_id, facility_id, category, priority, title, status, raised_staff_id, sla_due_at, created_at)
  values (v_school, zA, f_cl, 'it', 'normal', 'Projector cable loose, Computer Lab 1', 'in_progress', v_ct, now() + interval '30 hours', now() - interval '42 hours') returning id into r2;
  insert into public.maintenance_request (school_id, unit_id, facility_id, category, priority, title, status, raised_staff_id, sla_due_at, done_at, created_at)
  values (v_school, zA, f_102, 'carpentry', 'low', 'Door hinge broken, Room 102', 'done', v_prof, now() + interval '3 days', now() - interval '3 hours', now() - interval '4 days') returning id into r3;
  insert into public.maintenance_request (school_id, unit_id, facility_id, category, priority, title, status, raised_staff_id, sla_due_at, created_at)
  values (v_school, zA, f_lab, 'plumbing', 'normal', 'Wash basin blocked, Physics Lab', 'assigned', v_ct, now() - interval '5 hours', now() - interval '53 hours') returning id into r4;
  -- the demo student's hostel room
  select p.student_id into v_stu from public.profile p join auth.users u on u.id = p.id where u.email = 'student@westbridge.kv.demo';
  select a.room_id, h.name || ', room ' || r.name, (select u.id from public.ops_unit u where u.kind = 'hostel' and u.legacy_ref = r.hostel_id)
    into v_room, v_room_name, v_hunit
    from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id join public.hostel h on h.id = r.hostel_id where a.student_id = v_stu and a.to_date is null;
  if v_room is not null then
    insert into public.maintenance_request (school_id, unit_id, hostel_unit_id, hostel_room_id, location, category, priority, title, status, raised_by, raised_student_id, sla_due_at, created_at)
    values (v_school, zH, v_hunit, v_room, v_room_name, 'plumbing', 'normal', 'Tap in the bathroom keeps dripping', 'new',
            (select p.id from public.profile p where p.student_id = v_stu), v_stu, now() + interval '40 hours', now() - interval '8 hours') returning id into r5;
    insert into public.maintenance_log (school_id, request_id, at, by_name, action) values (v_school, r5, now() - interval '8 hours', (select full_name from public.student where id = v_stu), 'Reported');
  end if;
  update public.maintenance_request m set raised_by = p.id from public.profile p where p.staff_id = m.raised_staff_id and m.id in (r1, r2, r3, r4);

  insert into public.work_order (school_id, unit_id, request_id, facility_id, title, category, priority, status, assignee_staff_id, due_at, started_at, notes)
  values (v_school, zA, r2, f_cl, 'Projector cable loose, Computer Lab 1', 'it', 'normal', 'in_progress', v_tech, now() + interval '30 hours', now() - interval '20 hours', 'HDMI cable to be replaced') returning id into w;
  insert into public.maintenance_log (school_id, request_id, work_order_id, at, by_name, action, note) values
    (v_school, r2, null, now() - interval '42 hours', 'Mr. Darsh Chauhan', 'Reported', null),
    (v_school, r2, w, now() - interval '30 hours', 'Mr. Suresh Nair', 'Assigned to Mr. Manoj Yadav', null),
    (v_school, r2, w, now() - interval '20 hours', 'Mr. Manoj Yadav', 'Work started', 'HDMI cable to be replaced');
  insert into public.work_order (school_id, unit_id, request_id, facility_id, title, category, priority, status, assignee_staff_id, due_at, started_at, finished_at, labour_cost, notes)
  values (v_school, zA, r3, f_102, 'Door hinge broken, Room 102', 'carpentry', 'low', 'done', v_tech, now() + interval '3 days', now() - interval '5 hours', now() - interval '3 hours', 250, 'Hinge replaced') returning id into w;
  insert into public.maintenance_log (school_id, request_id, work_order_id, at, by_name, action, note) values
    (v_school, r3, null, now() - interval '4 days', 'Ms. Kiara Banerjee', 'Reported', null),
    (v_school, r3, w, now() - interval '2 days', 'Mr. Suresh Nair', 'Assigned to Mr. Manoj Yadav', null),
    (v_school, r3, w, now() - interval '3 hours', 'Mr. Manoj Yadav', 'Done', 'Hinge replaced');
  insert into public.work_order (school_id, unit_id, request_id, facility_id, title, category, priority, status, assignee_staff_id, vendor, due_at)
  values (v_school, zA, r4, f_lab, 'Wash basin blocked, Physics Lab', 'plumbing', 'normal', 'assigned', v_tech, null, now() - interval '5 hours') returning id into w;
  insert into public.maintenance_log (school_id, request_id, work_order_id, at, by_name, action) values
    (v_school, r4, null, now() - interval '53 hours', 'Mr. Darsh Chauhan', 'Reported'),
    (v_school, r4, w, now() - interval '50 hours', 'Mr. Suresh Nair', 'Assigned to Mr. Manoj Yadav');
  insert into public.maintenance_log (school_id, request_id, at, by_name, action) values (v_school, r1, now() - interval '2 hours', 'Ms. Kiara Banerjee', 'Reported');
  -- a work order for the projector under repair (with the vendor), and the asset's own repair
  insert into public.work_order (school_id, unit_id, asset_id, facility_id, title, category, priority, status, vendor, due_at, notes)
  values (v_school, zA, a_proj, f_sem, 'Projector lamp replacement (warranty)', 'it', 'high', 'assigned', 'Vision AV', now() + interval '2 days', 'Picked up by the vendor');
end $$;`;

// Nightly rebuild (0424 app.opsg_demo_rebuild, pg_cron 18:55 UTC): the database keeps this script's SQL and runs remove + build.
const keep = (on) => on
  ? `insert into public.ops_demo_script (name, remove_sql, build_sql, updated_at) values ('facilities', $opsdemo$${REMOVE}$opsdemo$, $opsdemo$${BUILD}$opsdemo$, now())
     on conflict (name) do update set remove_sql = excluded.remove_sql, build_sql = excluded.build_sql, updated_at = now()`
  : "delete from public.ops_demo_script where name = 'facilities'";

if (process.argv.includes("--remove")) {
  await sql(keep(false));
  await sql(REMOVE);
  console.log("Facilities demo removed.");
} else {
  await sql(BUILD);
  await sql(keep(true));
  const [c] = await sql(`select (select count(*) from public.facility f join public.ops_unit u on u.id = f.zone_unit_id where u.school_id = (select id from public.school where slug = 'westbridge-north') and u.name in ('Academic Block', 'Hostel Zone')) facilities,
    (select count(*) from public.maintenance_request m where m.school_id = (select id from public.school where slug = 'westbridge-north')) requests,
    (select count(*) from public.asset a where a.school_id = (select id from public.school where slug = 'westbridge-north')) assets`);
  console.log("Facilities demo ready:", JSON.stringify(c));
}
