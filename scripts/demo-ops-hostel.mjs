// Hostel and mess demo for Eternity Operations (package B), on Westbridge North (after scripts/demo-ops.mjs):
//   rooms in Boys Hostel A (two of them in Block A1), Boys Hostel B and Girls Hostel, a few residents in each, passes
//   (asked, approved, out), complaints and a room-change request, desk entries, and the Central Mess: rates, this week's
//   and next week's menu, meal plans for the residents, coarse diets, a sick-meal request and today's breakfast.
//   Logins (demo-ops.mjs): warden-a (Hostel A, Block A1 included), warden-b (Hostel B), chiefwarden (all hostels),
//   messmanager (Central Mess, head). Finishes with the scoping check: warden-a must not read Hostel B rooms or passes.
// Idempotent. Undo: node scripts/demo-ops-hostel.mjs --remove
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

const REMOVE = `
do $$ declare v_school bigint := (select id from public.school where slug = 'westbridge-north'); v_mess bigint; v_h bigint[];
begin
  select id into v_mess from public.ops_unit where school_id = v_school and kind = 'mess' and name = 'Central Mess';
  select array_agg(id) into v_h from public.hostel where school_id = v_school and name in ('Boys Hostel A', 'Boys Hostel B', 'Girls Hostel');
  perform set_config('audit.quiet', 'on', true);
  if v_mess is not null then
    delete from public.mess_bill where mess_id = v_mess and status <> 'posted';
    delete from public.mess_meal_log where mess_id = v_mess;
    delete from public.mess_sick_meal where mess_id = v_mess;
    delete from public.mess_guest where mess_id = v_mess;
    delete from public.mess_menu where mess_id = v_mess;
    delete from public.mess_plan where mess_id = v_mess and not exists (select 1 from public.mess_bill b where b.mess_id = v_mess and b.student_id = mess_plan.student_id);
    delete from public.mess_setting where unit_id = v_mess and not exists (select 1 from public.mess_bill b where b.mess_id = v_mess);
  end if;
  delete from public.hostel_mess_preference p where p.school_id = v_school and p.student_id in (select a.student_id from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id where r.hostel_id = any(v_h));
  delete from public.hostel_checkin_log where hostel_id = any(v_h);
  delete from public.hostel_complaint where hostel_id = any(v_h);
  delete from public.hostel_roll where hostel_id = any(v_h);
  delete from public.hostel_pass where hostel_id = any(v_h);
  delete from public.hostel_allocation a using public.hostel_room r where r.id = a.room_id and r.hostel_id = any(v_h);
  delete from public.hostel_room where hostel_id = any(v_h);
end $$;`;

const BUILD = `
do $$ declare
  v_school bigint := (select id from public.school where slug = 'westbridge-north');
  hA bigint; hB bigint; hG bigint; blk bigint; v_mess bigint; v_wa bigint; rm record; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_boys bigint[]; v_girls bigint[]; i int; v_room bigint; v_week date; d date;
begin
  if v_school is null then raise exception 'Westbridge North not found'; end if;
  select id into hA from public.hostel where school_id = v_school and name = 'Boys Hostel A';
  select id into hB from public.hostel where school_id = v_school and name = 'Boys Hostel B';
  select id into hG from public.hostel where school_id = v_school and name = 'Girls Hostel';
  select id into blk from public.ops_unit where school_id = v_school and kind = 'block' and name = 'Block A1';
  select id into v_mess from public.ops_unit where school_id = v_school and kind = 'mess' and name = 'Central Mess';
  if hA is null or hB is null or hG is null or blk is null or v_mess is null then raise exception 'Run scripts/demo-ops.mjs first'; end if;
  if exists (select 1 from public.hostel_room where hostel_id = hA) then raise notice 'already built'; return; end if;

  -- rooms
  insert into public.hostel_room (school_id, hostel_id, name, beds, floor, block_unit_id) values
    (v_school, hA, 'A-101', 3, 1, null), (v_school, hA, 'A-102', 3, 1, null), (v_school, hA, 'A1-201', 2, 2, blk), (v_school, hA, 'A1-202', 2, 2, blk),
    (v_school, hB, 'B-101', 3, 1, null), (v_school, hB, 'B-102', 3, 1, null),
    (v_school, hG, 'G-101', 3, 1, null), (v_school, hG, 'G-102', 3, 1, null);

  -- residents: active students without a bed
  select array_agg(id) into v_boys from (select s.id from public.student s where s.school_id = v_school and s.status = 'active' and coalesce(s.gender::text, 'male') <> 'female'
     and not exists (select 1 from public.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= v_today)) order by s.id limit 10) x;
  select array_agg(id) into v_girls from (select s.id from public.student s where s.school_id = v_school and s.status = 'active' and s.gender::text = 'female'
     and not exists (select 1 from public.hostel_allocation a where a.student_id = s.id and (a.to_date is null or a.to_date >= v_today)) order by s.id limit 4) x;
  i := 1;
  for rm in select id, name, beds, hostel_id from public.hostel_room where hostel_id in (hA, hB) order by hostel_id = hB, name loop
    for b in 1 .. least(rm.beds, 2) loop
      exit when i > coalesce(array_length(v_boys, 1), 0);
      insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (v_school, rm.id, b, v_boys[i], date_trunc('month', v_today)::date - 30);
      i := i + 1;
    end loop;
  end loop;
  i := 1;
  for rm in select id from public.hostel_room where hostel_id = hG order by name loop
    for b in 1 .. 2 loop
      exit when i > coalesce(array_length(v_girls, 1), 0);
      insert into public.hostel_allocation (school_id, room_id, bed_no, student_id, from_date) values (v_school, rm.id, b, v_girls[i], date_trunc('month', v_today)::date - 30);
      i := i + 1;
    end loop;
  end loop;

  -- passes: one asked in Hostel A, one asked in Block A1, one approved, one out now; one asked in Hostel B
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by, status, left_at)
  select v_school, a.student_id, r.hostel_id, x.kind, x.reason, now() + x.o, now() + x.b, x.st, case when x.st = 'out' then now() - interval '2 hours' end
    from (values ('A-101', 1, 'outing', 'Demo: market visit', interval '1 day', interval '1 day 6 hours', 'pending'),
                 ('A1-201', 1, 'home', 'Demo: sister''s wedding', interval '2 days', interval '5 days', 'pending'),
                 ('A-102', 1, 'outing', 'Demo: dentist', interval '5 hours', interval '9 hours', 'approved'),
                 ('A-101', 2, 'outing', 'Demo: bank work', interval '-3 hours', interval '2 hours', 'out'),
                 ('B-101', 1, 'home', 'Demo: weekend at home', interval '1 day', interval '3 days', 'pending')) x(room, bed, kind, reason, o, b, st)
    join public.hostel_room r on r.name = x.room and r.hostel_id in (hA, hB)
    join public.hostel_allocation a on a.room_id = r.id and a.bed_no = x.bed and a.to_date is null;

  -- complaints and a room-change request
  insert into public.hostel_complaint (school_id, unit_id, hostel_id, room_id, student_id, kind, category, title, detail, raised_by_staff)
  select v_school, coalesce(r.block_unit_id, app.opsb_hostel_unit(r.hostel_id)), r.hostel_id, r.id, a.student_id, x.kind, x.cat, x.title, x.detail, null
    from (values ('A-101', 'complaint', 'plumbing', 'Bathroom tap leaking', 'Leaks all night'), ('A1-202', 'complaint', 'electrical', 'Fan not working', null),
                 ('B-102', 'room_change', 'roommate', 'Wants to move to the first floor', 'Would like a room on the first floor'),
                 ('A-102', 'complaint', 'internet', 'Wi-Fi drops after 10 pm', null)) x(room, kind, cat, title, detail)
    join public.hostel_room r on r.name = x.room and r.hostel_id in (hA, hB)
    join public.hostel_allocation a on a.room_id = r.id and a.bed_no = 1 and a.to_date is null;

  -- desk: two movements and a visitor in Hostel A today
  insert into public.hostel_checkin_log (school_id, unit_id, hostel_id, student_id, kind, at, visitor_name, visitor_relation, note)
  select v_school, app.opsb_hostel_unit(hA), hA, a.student_id, x.kind, now() - x.ago, x.vname, x.rel, x.note
    from (values ('A-101', 'out', interval '3 hours', null, null, 'Bank work'), ('A-102', 'visitor_in', interval '90 minutes', 'Mr. Ravi Kumar', 'Father', null),
                 ('A-102', 'visitor_out', interval '30 minutes', 'Mr. Ravi Kumar', 'Father', null)) x(room, kind, ago, vname, rel, note)
    join public.hostel_room r on r.name = x.room and r.hostel_id = hA
    join public.hostel_allocation a on a.room_id = r.id and a.bed_no = 1 and a.to_date is null;
  update public.hostel_checkin_log l set pass_id = p.id from public.hostel_pass p where l.hostel_id = hA and l.kind = 'out' and p.student_id = l.student_id and p.status = 'out';

  -- Central Mess: per-meal rates, serves Hostel A; residents of all three hostels on the plan from the first of the month
  insert into public.mess_setting (unit_id, school_id, hostel_id, capacity, billing, rate_breakfast, rate_lunch, rate_snacks, rate_dinner, guest_rate, skip_cutoff_hours, fee_due_days)
  values (v_mess, v_school, hA, 300, 'per_meal', 40, 70, 20, 80, 120, 6, 15) on conflict (unit_id) do nothing;
  insert into public.mess_plan (school_id, mess_id, student_id, from_date, meals)
  select v_school, v_mess, a.student_id, date_trunc('month', v_today)::date, case when row_number() over (order by a.student_id) % 4 = 0 then 10 else 15 end
    from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id where r.hostel_id in (hA, hB, hG) and a.to_date is null
  on conflict do nothing;
  insert into public.hostel_mess_preference (student_id, school_id, diet, avoid)
  select x.student_id, v_school, (array['veg', 'non_veg', 'jain', 'eggetarian', 'non_veg', 'veg'])[1 + (row_number() over (order by x.student_id))::int % 6],
         case when row_number() over (order by x.student_id) % 5 = 0 then array['nuts'] else '{}' end
    from public.mess_plan x where x.mess_id = v_mess on conflict (student_id) do nothing;
  -- menus: this week and next
  v_week := v_today - ((extract(isodow from v_today)::int) - 1);
  for d in select generate_series(v_week, v_week + 13, interval '1 day')::date loop
    insert into public.mess_menu (school_id, mess_id, on_date, meal, items, veg) values
      (v_school, v_mess, d, 'breakfast', string_to_array((array['Poha,Tea,Banana', 'Idli,Sambar,Coffee', 'Aloo paratha,Curd,Tea', 'Upma,Boiled egg,Milk'])[1 + (d - v_week) % 4], ','), (d - v_week) % 4 <> 3),
      (v_school, v_mess, d, 'lunch', string_to_array((array['Rice,Dal tadka,Mixed veg,Roti,Salad', 'Jeera rice,Rajma,Roti,Curd', 'Rice,Sambar,Cabbage poriyal,Papad'])[1 + (d - v_week) % 3], ','), true),
      (v_school, v_mess, d, 'snacks', string_to_array((array['Samosa,Tea', 'Biscuits,Coffee', 'Sprouts chaat,Lemon tea'])[1 + (d - v_week) % 3], ','), true),
      (v_school, v_mess, d, 'dinner', string_to_array((array['Roti,Paneer butter masala,Rice,Dal', 'Roti,Chicken curry,Rice,Dal', 'Veg pulao,Raita,Gulab jamun'])[1 + (d - v_week) % 3], ','), (d - v_week) % 3 <> 1)
    on conflict (mess_id, on_date, meal) do nothing;
  end loop;
  -- today's breakfast served to most, one skip for dinner, a sick-meal request asked by the warden
  insert into public.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source)
  select v_school, v_mess, p.student_id, v_today, 'breakfast', 'present', 'scan' from public.mess_plan p where p.mess_id = v_mess and p.student_id % 3 <> 0
  on conflict do nothing;
  insert into public.mess_meal_log (school_id, mess_id, student_id, on_date, meal, status, source)
  select v_school, v_mess, p.student_id, v_today, 'dinner', 'skipped', 'self' from public.mess_plan p where p.mess_id = v_mess order by p.student_id desc limit 1
  on conflict do nothing;
  select st.id into v_wa from public.staff st join public.profile pr on pr.staff_id = st.id join auth.users u on u.id = pr.id where u.email = 'warden-a@westbridge.kv.demo' limit 1;
  insert into public.mess_sick_meal (school_id, mess_id, student_id, from_date, to_date, meals, service, by_staff)
  select v_school, v_mess, a.student_id, v_today, v_today + 1, 15, 'room_delivery', v_wa
    from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id where r.name = 'A-102' and r.hostel_id = hA and a.bed_no = 2 and a.to_date is null;
end $$;`;

// warden-a must see Hostel A and not Hostel B (row security, as that login)
const CHECK = `
do $$ declare u uuid; hB bigint; hA bigint; n int; m int;
begin
  select id into u from auth.users where email = 'warden-a@westbridge.kv.demo';
  select id into hA from public.hostel where name = 'Boys Hostel A' and school_id = (select id from public.school where slug = 'westbridge-north');
  select id into hB from public.hostel where name = 'Boys Hostel B' and school_id = (select id from public.school where slug = 'westbridge-north');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"westbridge-north"}', true);
  set local role authenticated;
  select count(*) into n from public.hostel_room where hostel_id = hB;
  select count(*) into m from public.hostel_pass where hostel_id = hB;
  if n + m > 0 then raise exception 'SCOPE FAIL: warden-a reads % rooms and % passes of Hostel B', n, m; end if;
  select count(*) into n from public.ops_hostel_rooms(hA);
  if n = 0 then raise exception 'SCOPE FAIL: warden-a sees no room of Hostel A'; end if;
  reset role;
end $$;
select 'scope ok' as result;`;

// Nightly rebuild (0424 app.opsg_demo_rebuild, pg_cron 18:55 UTC): the database keeps this script's SQL and runs remove + build.
const keep = (on) => on
  ? `insert into public.ops_demo_script (name, remove_sql, build_sql, updated_at) values ('hostel', $opsdemo$${REMOVE}$opsdemo$, $opsdemo$${BUILD}$opsdemo$, now())
     on conflict (name) do update set remove_sql = excluded.remove_sql, build_sql = excluded.build_sql, updated_at = now()`
  : "delete from public.ops_demo_script where name = 'hostel'";

if (process.argv.includes("--remove")) {
  await sql(keep(false));
  await sql(REMOVE);
  console.log("Hostel and mess demo records removed (posted mess bills, if any, are kept).");
} else {
  await sql(BUILD);
  console.log(JSON.stringify(await sql(CHECK)));
  await sql(keep(true));
  const counts = await sql(`select (select count(*) from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id join public.hostel h on h.id = r.hostel_id
      where h.school_id = (select id from public.school where slug = 'westbridge-north') and h.name in ('Boys Hostel A', 'Boys Hostel B', 'Girls Hostel') and a.to_date is null) residents,
    (select count(*) from public.mess_plan p join public.ops_unit u on u.id = p.mess_id where u.name = 'Central Mess' and u.school_id = (select id from public.school where slug = 'westbridge-north')) plans`);
  console.log("Hostel and mess demo ready:", JSON.stringify(counts[0]));
}
