// Library, stores, front desk and gate demo for Eternity Operations (package D), on Westbridge North (after
// scripts/demo-ops.mjs): titles with tagged copies in the Engineering Branch Library, loans (one overdue, one returned late
// with a fine due), a reservation, today's door log, a tag file record; visitors and the desk register at Reception,
// today's movements at the Main Gate; items in the Central Store and the Mess Store with deliveries, issues to the
// Central Mess and purchase requests. Dates are relative to today, so running it again refreshes the demo.
//   Logins (demo-ops.mjs): librarian-branch (Engineering Branch only), librarian-main (every branch), frontdesk
//   (Reception), gatekeeper (Main Gate), stores (Central Store, in charge). Ends with the scoping checks.
// Idempotent (removes its own rows, then adds them again). Undo: node scripts/demo-ops-library.mjs --remove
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

// Everything this script adds carries a marker: accession numbers WB-ENG-*, notes / names starting "Demo", or rows of
// the demo-only units (Engineering Branch Library, Reception, Central Store, Mess Store, the Main Gate's log).
const REMOVE = `
do $$ declare v_school bigint := (select id from public.school where slug = 'westbridge-north');
  u_br bigint; u_rec bigint; u_gate bigint; u_cs bigint; u_ms bigint;
begin
  if v_school is null then raise exception 'Run scripts/demo-ops.mjs first (westbridge-north missing)'; end if;
  select id into u_br from public.ops_unit where school_id = v_school and kind = 'library' and name = 'Engineering Branch Library';
  select id into u_rec from public.ops_unit where school_id = v_school and kind = 'gate' and name = 'Reception';
  select id into u_gate from public.ops_unit where school_id = v_school and kind = 'gate' and code = 'MAIN';
  select id into u_cs from public.ops_unit where school_id = v_school and kind = 'store' and name = 'Central Store';
  select id into u_ms from public.ops_unit where school_id = v_school and kind = 'store' and name = 'Mess Store';
  perform set_config('audit.quiet', 'on', true);
  delete from public.library_stock_check where branch_unit_id = u_br;
  delete from public.library_visit where branch_unit_id = u_br;
  delete from public.library_rfid_import where branch_unit_id = u_br and file_name like 'Demo%';
  delete from public.library_hold where book_id in (select id from public.library_book where school_id = v_school and accession_no like 'WB-ENG-%');
  delete from public.library_issue where book_id in (select id from public.library_book where school_id = v_school and accession_no like 'WB-ENG-%');
  delete from public.library_copy where book_id in (select id from public.library_book where school_id = v_school and accession_no like 'WB-ENG-%');
  delete from public.library_book where school_id = v_school and accession_no like 'WB-ENG-%';
  delete from public.library_rule where school_id = v_school and branch_unit_id = u_br;
  delete from public.front_desk_log where ops_unit_id = u_rec;
  delete from public.gate_log where ops_unit_id in (u_gate, u_rec);
  delete from public.visitor where ops_unit_id = u_rec;
  delete from public.inventory_count where store_unit_id in (u_cs, u_ms);
  update public.inventory_move set request_id = null where request_id in (select id from public.inventory_purchase_request where store_unit_id in (u_cs, u_ms));
  delete from public.inventory_purchase_request where store_unit_id in (u_cs, u_ms);
  -- items (and their movements) go only when no other area's records use them (a mess stock issue, a work order part);
  -- those stay, and the add step below then leaves them as they are
  create temp table opsd_demo_items on commit drop as
    select i.id from public.inventory_item i where i.store_unit_id in (u_cs, u_ms)
       and not exists (select 1 from public.inventory_move m where m.item_id = i.id and (m.note is null or m.note not like 'Demo%'));
  if to_regclass('public.mess_stock_issue') is not null then
    execute 'delete from opsd_demo_items d where exists (select 1 from public.mess_stock_issue x where x.item_id = d.id)';
  end if;
  if to_regclass('public.work_order_part') is not null then
    execute 'delete from opsd_demo_items d where exists (select 1 from public.work_order_part x where x.item_id = d.id)';
  end if;
  delete from public.inventory_move where item_id in (select id from opsd_demo_items);
  delete from public.inventory_item where id in (select id from opsd_demo_items);
end $$;`;

const ADD = `
do $$ declare v_school bigint := (select id from public.school where slug = 'westbridge-north');
  u_br bigint; u_main bigint; u_rec bigint; u_gate bigint; u_cs bigint; u_ms bigint; u_mess bigint;
  s_lib bigint; s_fd bigint; s_gk bigint; s_st bigint; stu bigint[]; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  b bigint; i int; v_item bigint; v_pr bigint; t0 timestamptz;
begin
  select id into u_br from public.ops_unit where school_id = v_school and kind = 'library' and name = 'Engineering Branch Library';
  select id into u_main from public.ops_unit where school_id = v_school and kind = 'library' and code = 'MAIN';
  select id into u_rec from public.ops_unit where school_id = v_school and kind = 'gate' and name = 'Reception';
  select id into u_gate from public.ops_unit where school_id = v_school and kind = 'gate' and code = 'MAIN';
  select id into u_cs from public.ops_unit where school_id = v_school and kind = 'store' and name = 'Central Store';
  select id into u_ms from public.ops_unit where school_id = v_school and kind = 'store' and name = 'Mess Store';
  select id into u_mess from public.ops_unit where school_id = v_school and kind = 'mess' and name = 'Central Mess';
  if u_br is null or u_rec is null or u_gate is null or u_cs is null or u_ms is null then raise exception 'Run scripts/demo-ops.mjs first (units missing)'; end if;
  select id into s_lib from public.staff where school_id = v_school and email = 'librarian-branch@westbridge.kv.demo';
  select id into s_fd from public.staff where school_id = v_school and email = 'frontdesk@westbridge.kv.demo';
  select id into s_gk from public.staff where school_id = v_school and email = 'gatekeeper@westbridge.kv.demo';
  select id into s_st from public.staff where school_id = v_school and email = 'stores@westbridge.kv.demo';
  select array_agg(id order by id) into stu from (select id from public.student where school_id = v_school and status = 'active' order by id limit 8) x;
  t0 := v_today::timestamp at time zone 'Asia/Kolkata';
  perform set_config('audit.quiet', 'on', true);

  ---------------------------------------------------------------- library: Engineering Branch
  insert into public.library_book (school_id, accession_no, title, author, publisher, isbn, category, language, shelf, copies_total, library_branch_id, added_by)
  select v_school, x.acc, x.title, x.author, x.pub, x.isbn, x.cat, 'English', x.shelf, x.n, u_br, s_lib from (values
    ('WB-ENG-001', 'Engineering Mathematics', 'B. S. Grewal', 'Khanna Publishers', '9788193328491', 'Mathematics', 'E-1', 3),
    ('WB-ENG-002', 'Fundamentals of Electric Circuits', 'Alexander and Sadiku', 'McGraw Hill', '9789355321131', 'Electrical', 'E-2', 2),
    ('WB-ENG-003', 'Engineering Mechanics', 'R. C. Hibbeler', 'Pearson', '9789332584747', 'Mechanical', 'E-3', 2),
    ('WB-ENG-004', 'Data Structures Using C', 'Reema Thareja', 'Oxford', '9780198099307', 'Computer Science', 'E-4', 2),
    ('WB-ENG-005', 'Thermodynamics: An Engineering Approach', 'Cengel and Boles', 'McGraw Hill', '9789353162214', 'Mechanical', 'E-3', 1),
    ('WB-ENG-006', 'Digital Design', 'M. Morris Mano', 'Pearson', '9789332587212', 'Electronics', 'E-2', 2),
    ('WB-ENG-007', 'Strength of Materials', 'R. K. Bansal', 'Laxmi Publications', '9788131808146', 'Civil', 'E-5', 1),
    ('WB-ENG-008', 'Operating System Concepts', 'Silberschatz, Galvin and Gagne', 'Wiley', '9788126554270', 'Computer Science', 'E-4', 1)
  ) x(acc, title, author, pub, isbn, cat, shelf, n);
  -- every copy has a barcode and an RFID tag (as if loaded from the encoder's file)
  insert into public.library_copy (school_id, book_id, copy_no, barcode, rfid_tag)
  select v_school, bk.id, g, 'ENG' || right(bk.accession_no, 3) || '-' || g, 'E28011600000' || right(bk.accession_no, 3) || lpad(g::text, 4, '0') || 'DE'
    from public.library_book bk, generate_series(1, bk.copies_total) g
   where bk.school_id = v_school and bk.accession_no like 'WB-ENG-%';
  insert into public.library_rfid_import (school_id, branch_unit_id, file_name, rows_total, rows_ok, rows_failed, errors, by_staff, created_at)
  values (v_school, u_br, 'Demo tag list from the encoder.csv', 15, 14, 1,
          '[{"row": 15, "accession": "WB-ENG-099", "tag": "E2801160000009900001", "error": "No title with this accession number"}]'::jsonb, s_lib, now() - interval '3 days');
  -- loans: two out, one overdue, one returned late with the fine not paid yet
  select id into b from public.library_book where school_id = v_school and accession_no = 'WB-ENG-001';
  insert into public.library_issue (school_id, book_id, copy_id, student_id, issued_on, due_on, issued_by, note)
  values (v_school, b, (select id from public.library_copy where book_id = b and copy_no = 1), stu[1], v_today - 5, v_today + 9, s_lib, 'Demo loan');
  update public.library_copy set status = 'issued' where book_id = b and copy_no = 1;
  select id into b from public.library_book where school_id = v_school and accession_no = 'WB-ENG-005';
  insert into public.library_issue (school_id, book_id, copy_id, student_id, issued_on, due_on, issued_by, note)
  values (v_school, b, (select id from public.library_copy where book_id = b and copy_no = 1), stu[2], v_today - 20, v_today - 6, s_lib, 'Demo loan');
  update public.library_copy set status = 'issued' where book_id = b and copy_no = 1;
  -- the only copy of Thermodynamics is out: a student waits for it
  insert into public.library_hold (school_id, book_id, student_id, created_at) values (v_school, b, stu[3], now() - interval '2 days');
  select id into b from public.library_book where school_id = v_school and accession_no = 'WB-ENG-004';
  insert into public.library_issue (school_id, book_id, copy_id, student_id, issued_on, due_on, returned_on, fine_amount, fine_paid, issued_by, returned_to, note)
  values (v_school, b, (select id from public.library_copy where book_id = b and copy_no = 2), stu[4], v_today - 25, v_today - 11, v_today - 1, 20, false, s_lib, s_lib, 'Demo loan');
  -- a loan at the Main Library too, so the head librarian sees both branches
  select id into b from public.library_book where school_id = v_school and library_branch_id = u_main and is_active order by id limit 1;
  if b is not null then
    insert into public.library_issue (school_id, book_id, student_id, issued_on, due_on, note) values (v_school, b, stu[5], v_today - 3, v_today + 11, 'Demo loan');
  end if;
  -- today's door log at the branch
  insert into public.library_visit (school_id, branch_unit_id, student_id, in_at, out_at, source, by_staff) values
    (v_school, u_br, stu[1], t0 + interval '9 hours 5 minutes', t0 + interval '10 hours 40 minutes', 'scan', s_lib),
    (v_school, u_br, stu[6], t0 + interval '10 hours 15 minutes', null, 'scan', s_lib),
    (v_school, u_br, stu[7], t0 + interval '11 hours', null, 'scan', s_lib);
  insert into public.library_visit (school_id, branch_unit_id, guest_name, in_at, source, by_staff) values (v_school, u_br, 'Dr. Meera Iyer (visiting faculty)', t0 + interval '11 hours 20 minutes', 'manual', s_lib);

  ---------------------------------------------------------------- front desk: Reception
  insert into public.visitor (school_id, ops_unit_id, name, phone, purpose, meeting, id_proof, vehicle, badge_no, in_at, out_at, created_by) values
    (v_school, u_rec, 'Mr. Anil Mehta', '9876500011', 'Admission enquiry', 'Admissions office', 'Driving licence', 'PB10AB1234', 'V-01', t0 + interval '9 hours 30 minutes', t0 + interval '10 hours 5 minutes', s_fd),
    (v_school, u_rec, 'Ms. Farah Khan', '9876500012', 'Vendor meeting', 'Stores officer', 'Aadhaar (last 4: 4411)', null, 'V-02', t0 + interval '10 hours 50 minutes', null, s_fd),
    (v_school, u_rec, 'Mr. Joseph Thomas', null, 'Guest lecture', 'Dean of Engineering', 'Company ID', 'PB65CD5678', 'V-03', t0 + interval '11 hours 10 minutes', null, s_fd);
  insert into public.front_desk_log (school_id, ops_unit_id, kind, name, phone, subject, for_person, ref_no, detail, status, by_staff, created_at, closed_at, closed_by, close_note) values
    (v_school, u_rec, 'key', 'Mr. Vikas (lab assistant)', null, 'Physics lab 2', null, 'K-14', null, 'open', s_fd, t0 + interval '8 hours 40 minutes', null, null, null),
    (v_school, u_rec, 'courier_in', 'Blue Dart', null, 'Parcel: question papers', 'Controller of Examinations', 'BD448812', 'Sealed packet', 'open', s_fd, t0 + interval '10 hours', null, null, null),
    (v_school, u_rec, 'call', 'Mrs. Sunita Rana', '9876500013', 'Fee receipt copy', 'Accounts', null, 'Asked to call back after 3 pm', 'closed', s_fd, t0 + interval '9 hours 45 minutes', t0 + interval '11 hours', s_fd, 'Accounts called back'),
    (v_school, u_rec, 'enquiry', 'Mr. Kunal Arora', '9876500014', 'Hostel seats for next year', null, null, null, 'open', s_fd, t0 + interval '11 hours 30 minutes', null, null, null);

  ---------------------------------------------------------------- gate: Main Gate
  insert into public.gate_log (school_id, ops_unit_id, at, direction, subject, student_id, staff_id, label, vehicle_no, result, note, source, by_staff)
  select v_school, u_gate, t0 + x.t, x.dir, x.sub, case when x.sub = 'student' then stu[x.k] end, null, x.lab, x.veh, x.res, x.note, x.src, s_gk from (values
    (interval '8 hours 2 minutes', 'in', 'vehicle', 0, 'Milk delivery van', 'PB10MV0098', 'ok', null, 'manual'),
    (interval '8 hours 20 minutes', 'in', 'student', 1, 'Student', null, 'ok', 'In', 'scan'),
    (interval '8 hours 22 minutes', 'in', 'student', 2, 'Student', null, 'ok', 'In', 'scan'),
    (interval '9 hours 31 minutes', 'in', 'visitor', 0, 'Visitor Mr. Anil Mehta', 'PB10AB1234', 'ok', null, 'scan'),
    (interval '10 hours 6 minutes', 'out', 'visitor', 0, 'Visitor Mr. Anil Mehta', 'PB10AB1234', 'ok', null, 'scan'),
    (interval '11 hours 45 minutes', 'out', 'vehicle', 0, 'Water tanker', 'PB10WT4410', 'ok', null, 'manual')
  ) x(t, dir, sub, k, lab, veh, res, note, src);
  update public.gate_log g set label = left(s.full_name, 120) from public.student s where g.ops_unit_id = u_gate and g.student_id = s.id;

  ---------------------------------------------------------------- stores
  insert into public.inventory_item (school_id, store_unit_id, name, category, unit, min_stock, reorder_qty, code)
  select v_school, x.st, x.n, x.cat, x.u, x.mn, x.ro, x.code from (values
    (u_cs, 'A4 paper', 'Stationery', 'ream', 20, 100, 'CS-ST-01'), (u_cs, 'Whiteboard markers', 'Stationery', 'box', 10, 30, 'CS-ST-02'),
    (u_cs, 'Printer toner (HP 88A)', 'IT supplies', 'piece', 4, 10, 'CS-IT-01'), (u_cs, 'LED tube light 20W', 'Electrical', 'piece', 15, 40, 'CS-EL-01'),
    (u_cs, 'Floor cleaner', 'Housekeeping', 'litre', 25, 60, 'CS-HK-01'), (u_cs, 'Hand wash', 'Housekeeping', 'litre', 10, 30, 'CS-HK-02'),
    (u_ms, 'Rice (Sona Masoori)', 'Grains', 'kg', 200, 500, 'MS-GR-01'), (u_ms, 'Wheat flour', 'Grains', 'kg', 150, 400, 'MS-GR-02'),
    (u_ms, 'Toor dal', 'Pulses', 'kg', 60, 150, 'MS-PU-01'), (u_ms, 'Cooking oil', 'Oil', 'litre', 50, 120, 'MS-OI-01'),
    (u_ms, 'LPG cylinder (commercial)', 'Fuel', 'piece', 4, 6, 'MS-FU-01')
  ) x(st, n, cat, u, mn, ro, code)
  on conflict (school_id, store_unit_id, name) do nothing;
  -- deliveries a week ago, issues since
  insert into public.inventory_move (school_id, item_id, kind, qty, person, note, by_staff, at)
  select v_school, i.id, 'received', x.q, x.who, 'Demo delivery, bill ' || x.bill, s_st, now() - interval '7 days'
    from public.inventory_item i join (values
      ('A4 paper', 120, 'Sharma Stationers', 'SS-2231'), ('Whiteboard markers', 25, 'Sharma Stationers', 'SS-2231'), ('Printer toner (HP 88A)', 6, 'Compu Care', 'CC-889'),
      ('LED tube light 20W', 40, 'Bright Electricals', 'BE-118'), ('Floor cleaner', 30, 'CleanCo', 'CL-77'), ('Hand wash', 20, 'CleanCo', 'CL-77'),
      ('Rice (Sona Masoori)', 600, 'Punjab Grains', 'PG-5512'), ('Wheat flour', 450, 'Punjab Grains', 'PG-5512'), ('Toor dal', 120, 'Punjab Grains', 'PG-5512'),
      ('Cooking oil', 100, 'Fortune Agencies', 'FA-301'), ('LPG cylinder (commercial)', 6, 'Indane', 'IN-7781')
    ) x(n, q, who, bill) on x.n = i.name where i.store_unit_id in (u_cs, u_ms) and not exists (select 1 from public.inventory_move m where m.item_id = i.id);
  insert into public.inventory_move (school_id, item_id, kind, qty, person, dept, to_unit_id, note, by_staff, at)
  select v_school, i.id, 'issued', x.q, x.who, x.dept, case when x.mess then u_mess end, 'Demo issue', s_st, now() - x.ago
    from public.inventory_item i join (values
      ('A4 paper', 40, 'Mr. Gupta', 'Examination branch', false, interval '5 days'), ('A4 paper', 30, 'Ms. Lata', 'Admissions office', false, interval '2 days'),
      ('Whiteboard markers', 17, 'Mr. Rao', 'Academic Block', false, interval '3 days'), ('Printer toner (HP 88A)', 3, 'IT cell', 'IT cell', false, interval '4 days'),
      ('LED tube light 20W', 28, 'Mr. Manoj Yadav', 'Maintenance', false, interval '1 day'), ('Floor cleaner', 12, 'Housekeeping', 'Housekeeping', false, interval '2 days'),
      ('Rice (Sona Masoori)', 420, 'Mess cook', 'Kitchen', true, interval '1 day'), ('Wheat flour', 310, 'Mess cook', 'Kitchen', true, interval '1 day'),
      ('Toor dal', 70, 'Mess cook', 'Kitchen', true, interval '1 day'), ('Cooking oil', 55, 'Mess cook', 'Kitchen', true, interval '1 day'),
      ('LPG cylinder (commercial)', 3, 'Mess cook', 'Kitchen', true, interval '2 days')
    ) x(n, q, who, dept, mess, ago) on x.n = i.name where i.store_unit_id in (u_cs, u_ms)
     and not exists (select 1 from public.inventory_move m where m.item_id = i.id and m.kind = 'issued') and i.stock >= x.q;
  -- purchase requests: one waiting at the Central Store, one approved at the Mess Store
  select id into v_item from public.inventory_item where store_unit_id = u_cs and name = 'LED tube light 20W';
  insert into public.inventory_purchase_request (school_id, store_unit_id, item_id, item_name, qty, unit, est_cost, needed_by, reason, vendor)
  values (v_school, u_cs, v_item, 'LED tube light 20W', 40, 'piece', 7200, v_today + 7, 'Demo: stock below minimum after hostel corridor repairs', 'Bright Electricals');
  perform set_config('opsd.pr_ok', 'on', true);
  update public.inventory_purchase_request set requested_by = s_st where store_unit_id = u_cs and item_id = v_item;
  select id into v_item from public.inventory_item where store_unit_id = u_ms and name = 'Rice (Sona Masoori)';
  insert into public.inventory_purchase_request (school_id, store_unit_id, item_id, item_name, qty, unit, est_cost, needed_by, reason, vendor)
  values (v_school, u_ms, v_item, 'Rice (Sona Masoori)', 500, 'kg', 26000, v_today + 3, 'Demo: monthly rice order', 'Punjab Grains') returning id into v_pr;
  update public.inventory_purchase_request set status = 'approved', requested_by = s_st, decided_by = s_st, decided_at = now() - interval '1 day', decision_note = 'Usual monthly order' where id = v_pr;
  perform set_config('opsd.pr_ok', 'off', true);
end $$;`;

// Scoping checks as real logins would see them (rolled back).
const CHECK = `
begin;
do $$ declare v_br bigint; v_main bigint; n int;
  u_branch uuid := (select id from auth.users where email = 'librarian-branch@westbridge.kv.demo');
  u_head uuid := (select id from auth.users where email = 'librarian-main@westbridge.kv.demo');
  u_fd uuid := (select id from auth.users where email = 'frontdesk@westbridge.kv.demo');
  u_st uuid := (select id from auth.users where email = 'stores@westbridge.kv.demo');
begin
  select id into v_br from public.ops_unit where school_id = (select id from public.school where slug = 'westbridge-north') and kind = 'library' and name = 'Engineering Branch Library';
  select id into v_main from public.ops_unit where school_id = (select id from public.school where slug = 'westbridge-north') and kind = 'library' and code = 'MAIN';
  perform set_config('request.headers', '{"x-campustwin-school":"westbridge-north"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_branch, 'role', 'authenticated', 'email', 'librarian-branch@westbridge.kv.demo', 'amr', '[{"method":"oauth"}]'::json)::text, true);
  set local role authenticated;
  select count(*) into n from public.library_issue where library_branch_id = v_main;
  if n <> 0 then raise exception 'FAIL branch librarian reads Main Library loans (%)', n; end if;
  select count(*) into n from public.library_issue where library_branch_id = v_br;
  if n < 3 then raise exception 'FAIL branch librarian sees % of her loans', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_head, 'role', 'authenticated', 'email', 'librarian-main@westbridge.kv.demo', 'amr', '[{"method":"oauth"}]'::json)::text, true);
  set local role authenticated;
  select count(*) into n from public.library_issue where library_branch_id in (v_main, v_br) and note = 'Demo loan';
  if n < 4 then raise exception 'FAIL head librarian sees % demo loans', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_fd, 'role', 'authenticated', 'email', 'frontdesk@westbridge.kv.demo', 'amr', '[{"method":"oauth"}]'::json)::text, true);
  set local role authenticated;
  if (select count(*) from public.gate_log) <> 0 then raise exception 'FAIL Reception reads the Main Gate log'; end if;
  if (select count(*) from public.visitor) < 3 then raise exception 'FAIL Reception cannot read its visitors'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_st, 'role', 'authenticated', 'email', 'stores@westbridge.kv.demo', 'amr', '[{"method":"oauth"}]'::json)::text, true);
  set local role authenticated;
  if exists (select 1 from public.inventory_item i join public.ops_unit u on u.id = i.store_unit_id where u.name = 'Mess Store') then raise exception 'FAIL Central Store officer reads the Mess Store'; end if;
  if (select count(*) from public.inventory_item) < 6 then raise exception 'FAIL Central Store officer cannot read the Central Store'; end if;
  reset role;
end $$;
rollback;`;

// Nightly rebuild (0424 app.opsg_demo_rebuild, pg_cron 18:55 UTC): the database keeps this script's SQL and runs remove + build.
const keep = (on) => on
  ? `insert into public.ops_demo_script (name, remove_sql, build_sql, updated_at) values ('library', $opsdemo$${REMOVE}$opsdemo$, $opsdemo$${ADD}$opsdemo$, now())
     on conflict (name) do update set remove_sql = excluded.remove_sql, build_sql = excluded.build_sql, updated_at = now()`
  : "delete from public.ops_demo_script where name = 'library'";

if (process.argv.includes("--remove")) {
  await sql(keep(false));
  await sql(REMOVE);
  console.log("Removed the library, stores, front desk and gate demo rows.");
} else {
  await sql(REMOVE);
  await sql(ADD);
  await sql(CHECK);
  await sql(keep(true));
  console.log("Library, stores, front desk and gate demo ready on westbridge-north; scoping checks passed.");
}
