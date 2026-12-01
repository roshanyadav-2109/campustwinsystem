// Demo role logins for the sample institutions (owner asked for them, 29 Nov 2026):
//   plus a small bus network (buses, routes, stops, crew, riders, route fees, recent trips)
//   at Westbridge North and Meridian so transport can be tried end to end;
//   Demo School (snm): Management (Head) + Subject teacher added to the existing ones;
//   Westbridge University (North Campus) and Meridian Institute of Technology: one login
//   per position and base role, mostly on existing sample staff so the dashboards have data.
// Idempotent: run again any time. Undo with scripts/demo-higher-ed-remove.mjs.
// Usage (repo root): node scripts/demo-higher-ed.mjs
// Needs SUPABASE_ACCESS_TOKEN, SUPABASE_REF and DEMO_PASSWORD in .env.tokens.local.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { SPECS, HOSTELS, MENTEES, TALK_POSTS, TRANSPORT, MODULES_ON } from "./demo-higher-ed-spec.mjs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF, PASSWORD = env.DEMO_PASSWORD;
if (!REF || !PASSWORD || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF, DEMO_PASSWORD and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const key = (n) => keys.find((k) => k.name === n)?.api_key;
const URL_ = `https://${REF}.supabase.co`;
const admin = createClient(URL_, key("service_role"), { auth: { persistSession: false } });
const today = new Date().toISOString().slice(0, 10);
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

// all auth users once (a few hundred at most)
const users = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) users.set((u.email ?? "").toLowerCase(), u);
  if (data.users.length < 1000) break;
}

async function ensureStaff(s) {
  if (s.staffId) return s.staffId;
  const found = must(await admin.from("staff").select("id").eq("school_id", s.school).eq("email", s.email).maybeSingle(), "find staff");
  if (found) { if (s.flags) must(await admin.from("staff").update(s.flags).eq("id", found.id), `flags ${s.email}`); return found.id; }
  const row = must(await admin.from("staff").insert({ school_id: s.school, full_name: s.newStaff.name, role: s.newStaff.role, email: s.email, ...(s.flags ?? {}) }).select("id").single(), `new staff ${s.email}`);
  return row.id;
}

async function ensurePosition(school, staffId, p) {
  const title = must(await admin.from("position_title").select("id").eq("school_id", school).eq("name", p.title).maybeSingle(), `title ${p.title}`);
  if (!title) throw new Error(`no position title "${p.title}" at school ${school}`);
  const open = must(await admin.from("staff_position").select("id").eq("staff_id", staffId).eq("title_id", title.id).is("ends_on", null), "positions");
  if (open.length) return;
  must(await admin.from("staff_position").insert({ school_id: school, staff_id: staffId, title_id: title.id, unit_id: p.unit ?? null,
    department_id: p.department ?? null, programme_id: p.programme ?? null, starts_on: today }), `position ${p.title}`);
}

async function ensureUser(email, fullName) {
  const u = users.get(email.toLowerCase());
  if (u) return u.id;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error) throw new Error(`user ${email}: ${error.message}`);
  users.set(email.toLowerCase(), data.user);
  return data.user.id;
}

let made = 0;
for (const s of SPECS) {
  let profile;
  if (s.kind === "staff") {
    const staffId = await ensureStaff(s);
    for (const p of s.positions ?? []) await ensurePosition(s.school, staffId, p);
    const st = must(await admin.from("staff").select("full_name").eq("id", staffId).single(), "staff name");
    profile = { role: "staff", full_name: st.full_name, staff_id: staffId };
  } else if (s.kind === "student") {
    const st = must(await admin.from("student").select("full_name").eq("id", s.studentId).single(), "student");
    profile = { role: "student", full_name: st.full_name, student_id: s.studentId };
  } else {
    const g = must(await admin.from("guardian").select("full_name").eq("id", s.guardianId).single(), "guardian");
    profile = { role: "guardian", full_name: g.full_name, guardian_id: s.guardianId };
  }
  const uid = await ensureUser(s.email, profile.full_name);
  must(await admin.from("profile").upsert({ id: uid, ...profile, school_id: s.school, university_id: s.university ?? null }, { onConflict: "id" }), `profile ${s.email}`);
  made++;
}
console.log("demo logins ready:", made);

// the modules these demos need, switched on for the institution
for (const mo of MODULES_ON) {
  const table = mo.university ? "university" : "school", id = mo.university ?? mo.school;
  const sc = must(await admin.from(table).select("module_overrides").eq("id", id).single(), `${table} modules`);
  const overrides = { ...(sc.module_overrides ?? {}) };
  for (const k of mo.modules) overrides[k] = true;
  // the plan trigger works out the institution's modules (and a university's campuses') from the overrides
  must(await admin.from(table).update({ module_overrides: overrides }).eq("id", id), "modules on");
}

// a hostel for each warden, and mentees for each mentor (small, so those dashboards aren't empty)
for (const h of HOSTELS) {
  const staffId = must(await admin.from("staff_position").select("staff_id, position_title!inner(name)").eq("school_id", h.school).eq("position_title.name", "Warden").is("ends_on", null).limit(1), "warden")[0]?.staff_id;
  const prof = SPECS.find((s) => s.email === h.wardenEmail);
  const byEmail = prof && !prof.staffId ? must(await admin.from("staff").select("id").eq("school_id", h.school).eq("email", prof.email).maybeSingle(), "warden by email")?.id : null;
  const wid = prof?.staffId ?? byEmail ?? staffId;
  const exists = must(await admin.schema("ops").from("hostel").select("id").eq("school_id", h.school).eq("name", h.name).maybeSingle(), "hostel");
  if (!exists) must(await admin.schema("ops").from("hostel").insert({ school_id: h.school, name: h.name, kind: h.kind, warden_staff_id: wid }), "hostel insert");
  else must(await admin.schema("ops").from("hostel").update({ warden_staff_id: wid }).eq("id", exists.id), "hostel warden");
}
// rooms, beds, students allotted, and a couple of students out on an outing right now (one late back)
for (const h of HOSTELS) {
  if (!h.rooms) continue;
  const hostel = must(await admin.schema("ops").from("hostel").select("id").eq("school_id", h.school).eq("name", h.name).single(), "hostel id");
  const roomIds = [];
  for (let i = 1; i <= h.rooms; i++) {
    const name = `${h.prefix}${100 + i}`;
    let room = must(await admin.schema("ops").from("hostel_room").select("id").eq("hostel_id", hostel.id).eq("name", name).maybeSingle(), "find room");
    if (!room) room = must(await admin.schema("ops").from("hostel_room").insert({ school_id: h.school, hostel_id: hostel.id, name, beds: 2 }).select("id").single(), `room ${name}`);
    roomIds.push(room.id);
  }
  for (const [k, sid] of h.students.entries()) {
    const have = must(await admin.schema("ops").from("hostel_allocation").select("id").eq("student_id", sid).is("to_date", null).maybeSingle(), "find allocation");
    if (have) continue;
    must(await admin.schema("ops").from("hostel_allocation").insert({ school_id: h.school, room_id: roomIds[Math.floor(k / 2)], bed_no: (k % 2) + 1, student_id: sid,
      from_date: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10) }), `allot ${sid}`);
  }
  for (const [k, sid] of (h.out ?? []).entries()) {
    const out = must(await admin.schema("ops").from("hostel_pass").select("id").eq("student_id", sid).eq("status", "out").maybeSingle(), "find pass");
    if (out) continue;
    const now = Date.now(), late = k === h.out.length - 1;
    const outAt = new Date(now - (late ? 5 : 1) * 3600_000).toISOString(), backBy = new Date(now + (late ? -1 : 3) * 3600_000).toISOString();
    must(await admin.schema("ops").from("hostel_pass").insert({ school_id: h.school, student_id: sid, hostel_id: hostel.id, kind: "outing",
      reason: late ? "Market for stationery" : "Visiting a relative in the city", out_at: outAt, back_by: backBy, status: "out", left_at: outAt }), `pass ${sid}`);
  }
}
for (const m of MENTEES) {
  for (const sid of m.students) {
    must(await admin.schema("acad").from("student_mentor").upsert({ school_id: m.school, student_id: sid, staff_id: m.staffId }, { onConflict: "student_id" }), "mentor");
  }
}
console.log("hostels and mentees ready");

// a few TALK threads, posted as the demo people themselves (only if the forum has none from them yet)
const anon = key("anon");
for (const t of TALK_POSTS) {
  const c = createClient(URL_, anon, { auth: { persistSession: false }, global: { headers: { "x-campustwin-school": t.slug } } });
  const { error: e1 } = await c.auth.signInWithPassword({ email: t.email, password: PASSWORD });
  if (e1) throw new Error(`sign in ${t.email}: ${e1.message}`);
  const uid = users.get(t.email.toLowerCase())?.id;
  const already = must(await admin.schema("talk").from("talk_thread").select("id").eq("title", t.title).limit(1), "talk find");
  if (already.length) continue;
  const { error } = await c.rpc("talk_post_thread", { p_category: t.category, p_title: t.title, p_body: t.body, p_tags: t.tags, p_campuses: t.campuses });
  if (error) throw new Error(`talk post "${t.title}" (${uid}): ${error.message}`);
  await c.auth.signOut();
}
console.log("TALK posts ready");

// ---- transport: buses, routes and stops, crew, riders, route fees and a few finished trips ----
const ist = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`).toISOString();
const shiftMin = (hhmm, d) => { const [h, mi] = hhmm.split(":").map(Number); const t = h * 60 + mi + d; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
const istDate = (offsetDays) => new Date(Date.now() + 5.5 * 3600_000 - offsetDays * 86_400_000).toISOString().slice(0, 10);

async function ensureCrew(school, c) {
  const found = must(await admin.from("staff").select("id").eq("school_id", school).eq("email", c.email).maybeSingle(), "find crew");
  const id = found?.id ?? must(await admin.from("staff").insert({ school_id: school, full_name: c.name, role: "transport", email: c.email }).select("id").single(), `crew ${c.email}`).id;
  return id;
}

for (const net of TRANSPORT) {
  const busIds = {}, crewIds = {};
  for (const b of net.buses) {
    let bus = must(await admin.schema("ops").from("bus").select("id").eq("school_id", net.school).eq("code", b.code).maybeSingle(), "find bus");
    if (!bus) bus = must(await admin.schema("ops").from("bus").insert({ school_id: net.school, code: b.code, registration_no: b.reg, capacity: b.capacity }).select("id").single(), `bus ${b.code}`);
    busIds[b.code] = bus.id;
    if (b.driver) crewIds[b.code] = { driver: await ensureCrew(net.school, b.driver), conductor: await ensureCrew(net.school, b.conductor) };
  }
  // every crew member gets a demo login (the conductor buttons use them; drivers can be tried too)
  for (const b of net.buses) for (const c of [b.driver, b.conductor].filter(Boolean)) {
    const staffId = await ensureCrew(net.school, c);
    const uid = await ensureUser(c.email, c.name);
    must(await admin.from("profile").upsert({ id: uid, role: "staff", full_name: c.name, staff_id: staffId, school_id: net.school }, { onConflict: "id" }), `crew profile ${c.email}`);
  }
  for (const r of net.routes) {
    let route = must(await admin.schema("ops").from("route").select("id").eq("school_id", net.school).eq("code", r.code).maybeSingle(), "find route");
    if (!route) route = must(await admin.schema("ops").from("route").insert({ school_id: net.school, code: r.code, name: r.name, annual_fee: r.fee }).select("id").single(), `route ${r.code}`);
    else must(await admin.schema("ops").from("route").update({ name: r.name, annual_fee: r.fee }).eq("id", route.id), "route fee");
    const stopIds = [];
    for (const [i, [name, lat, lng, am, pm]] of r.stops.entries()) {
      let st = must(await admin.schema("ops").from("route_stop").select("id").eq("route_id", route.id).eq("seq", i + 1).maybeSingle(), "find stop");
      if (!st) st = must(await admin.schema("ops").from("route_stop").insert({ school_id: net.school, route_id: route.id, seq: i + 1, name, lat, lng, sched_am: am, sched_pm: pm }).select("id").single(), `stop ${name}`);
      stopIds.push(st.id);
    }
    const busId = busIds[r.bus], cr = crewIds[r.bus];
    let asg = must(await admin.schema("ops").from("bus_assignment").select("id").eq("bus_id", busId).eq("route_id", route.id).eq("academic_year_id", net.year).maybeSingle(), "find run");
    if (!asg) asg = must(await admin.schema("ops").from("bus_assignment").insert({ school_id: net.school, bus_id: busId, route_id: route.id, academic_year_id: net.year,
      driver_staff_id: cr.driver, conductor_staff_id: cr.conductor }).select("id").single(), `run ${r.code}`);
    // riders: spread over the stops before the campus gate
    const riders = net.riders[r.code] ?? [];
    for (const [k, sid] of riders.entries()) {
      const stop = stopIds[k % (stopIds.length - 1)];
      must(await admin.schema("ops").from("student_transport").upsert({ school_id: net.school, student_id: sid, academic_year_id: net.year, route_id: route.id,
        pickup_stop_id: stop, drop_stop_id: stop, is_active: true }, { onConflict: "student_id,academic_year_id" }), `rider ${sid}`);
    }
    // finished trips: yesterday morning and afternoon, today morning, with arrivals at each stop
    const trips = [[istDate(1), "morning"], [istDate(1), "afternoon"], [istDate(0), "morning"]];
    for (const [date, shift] of trips) {
      const have = must(await admin.schema("ops").from("trip").select("id").eq("bus_assignment_id", asg.id).eq("service_date", date).eq("shift", shift).maybeSingle(), "find trip");
      if (have) continue;
      const order = shift === "morning" ? r.stops.map((x, i) => [i, x[3]]) : r.stops.map((x, i) => [i, x[4]]).reverse();
      const first = order[0][1], last = order[order.length - 1][1];
      const trip = must(await admin.schema("ops").from("trip").insert({ school_id: net.school, bus_assignment_id: asg.id, service_date: date, shift, status: "completed",
        started_at: ist(date, shiftMin(first, -5)), ended_at: ist(date, shiftMin(last, 3)) }).select("id").single(), `trip ${r.code} ${date} ${shift}`);
      const events = [];
      for (const [k, [i, t]] of order.entries()) {
        const late = k === 2 ? 4 : 1; // one stop a few minutes late, so delays show
        events.push({ school_id: net.school, trip_id: trip.id, route_stop_id: stopIds[i], event: "arrived", at: ist(date, shiftMin(t, late)) });
        events.push({ school_id: net.school, trip_id: trip.id, route_stop_id: stopIds[i], event: "departed", at: ist(date, shiftMin(t, late + 1)) });
      }
      must(await admin.schema("ops").from("trip_stop_event").insert(events), "stop events");
    }
    // where the bus was left: parked at the campus gate, not running
    const gate = r.stops[r.stops.length - 1];
    must(await admin.schema("ops").from("bus_live").upsert({ school_id: net.school, bus_id: busId, route_id: route.id, lat: gate[1], lng: gate[2], is_running: false,
      updated_at: ist(istDate(0), shiftMin(gate[3], 3)) }, { onConflict: "bus_id" }), "bus live");
  }
}
console.log("transport ready");

// the school nurse's sample records at Demo School (0260)
await import("./demo-school-medical.mjs");

// demo contact cards for the "Who to contact" chart (0266)
await import("./demo-contact-cards.mjs");
