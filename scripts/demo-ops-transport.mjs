// Transport demo for Eternity Operations (package C), on Westbridge North (after scripts/demo-ops.mjs):
//   a second route group "North Depot" holding one of the campus's two routes and its bus, a transport desk login
//   (transport-desk@westbridge.kv.demo) on that group only, and a little of each transport record so every screen has
//   something to show: bus papers (one expiring soon), a service, fuel fills, a relief conductor on tomorrow's roster,
//   bus passes for the riders. The transport head (transport-head@, demo-ops.mjs) sees both groups.
// Finishes with the scoping check: the desk login must not read the other group's riders or change its route.
// Idempotent. Undo: node scripts/demo-ops-transport.mjs --remove
// Needs SUPABASE_ACCESS_TOKEN, SUPABASE_REF and DEMO_PASSWORD in .env.tokens.local.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF, PASSWORD = env.DEMO_PASSWORD;
if (!REF || !PASSWORD || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF, DEMO_PASSWORD and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const key = (n) => keys.find((k) => k.name === n)?.api_key;
const URL_ = `https://${REF}.supabase.co`;
const admin = createClient(URL_, key("service_role"), { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

const SLUG = "westbridge-north";
const GROUP = "North Depot";
const DESK = { email: "transport-desk@westbridge.kv.demo", name: "Mr. Vikram Sethi" };
const RELIEF = { email: "relief-conductor@westbridge.kv.demo", name: "Mr. Arjun Das" };
const NOTE = "demo";
const day = (n) => { const d = new Date(Date.now() + 5.5 * 3600e3); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const school = must(await admin.from("school").select("id").eq("slug", SLUG).single(), "school").id;
const main = must(await admin.schema("ops").from("ops_unit").select("id").eq("school_id", school).eq("kind", "route_group").eq("code", "MAIN").maybeSingle(), "main group");
let users = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) users.set((u.email ?? "").toLowerCase(), u);
  if (data.users.length < 1000) break;
}

if (process.argv.includes("--remove")) {
  const grp = must(await admin.schema("ops").from("ops_unit").select("id").eq("school_id", school).eq("kind", "route_group").eq("name", GROUP).maybeSingle(), "group");
  const staff = must(await admin.from("staff").select("id").eq("school_id", school).in("email", [DESK.email, RELIEF.email]), "staff");
  const ids = staff.map((s) => s.id);
  if (grp && main) {
    must(await admin.schema("ops").from("route").update({ ops_unit_id: main.id }).eq("ops_unit_id", grp.id), "routes back");
    must(await admin.schema("ops").from("bus").update({ ops_unit_id: main.id }).eq("ops_unit_id", grp.id), "buses back");
  }
  const buses = must(await admin.schema("ops").from("bus").select("id").eq("school_id", school), "buses").map((b) => b.id);
  if (buses.length) {
    must(await admin.schema("ops").from("bus_document").delete().in("bus_id", buses).eq("notes", NOTE), "papers");
    must(await admin.schema("ops").from("bus_service").delete().in("bus_id", buses).eq("notes", NOTE), "service");
    must(await admin.schema("ops").from("bus_fuel_log").delete().in("bus_id", buses).eq("notes", NOTE), "fuel");
  }
  must(await admin.schema("ops").from("transport_duty").delete().eq("school_id", school).eq("note", NOTE), "roster");
  if (ids.length) {
    must(await admin.schema("ops").from("bus_document").delete().in("staff_id", ids), "crew papers");
    must(await admin.schema("ops").from("ops_unit_staff").delete().in("staff_id", ids), "unit staff");
  }
  if (grp) must(await admin.schema("ops").from("ops_unit").delete().eq("id", grp.id), "group");
  for (const p of [DESK, RELIEF]) {
    const u = users.get(p.email);
    if (u) { must(await admin.from("profile").delete().eq("id", u.id), "profile"); await admin.auth.admin.deleteUser(u.id); }
  }
  if (ids.length) must(await admin.from("staff").delete().in("id", ids), "staff");
  console.log("transport demo removed (bus passes stay: they belong to the riders)");
  process.exit(0);
}

// people
const staffId = {};
for (const [p, role] of [[DESK, "support"], [RELIEF, "transport"]]) {
  let st = must(await admin.from("staff").select("id").eq("school_id", school).eq("email", p.email).maybeSingle(), "find staff");
  if (!st) st = must(await admin.from("staff").insert({ school_id: school, full_name: p.name, role, email: p.email }).select("id").single(), `staff ${p.email}`);
  staffId[p.email] = st.id;
  let u = users.get(p.email);
  if (!u) {
    const { data, error } = await admin.auth.admin.createUser({ email: p.email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: p.name }, app_metadata: { demo: true } });
    if (error) throw new Error(`user ${p.email}: ${error.message}`);
    u = data.user;
  }
  must(await admin.from("profile").upsert({ id: u.id, role: "staff", full_name: p.name, staff_id: st.id, school_id: school, university_id: null }, { onConflict: "id" }), `profile ${p.email}`);
}

// the second route group, holding the campus's last route and its bus
let grp = must(await admin.schema("ops").from("ops_unit").select("id").eq("school_id", school).eq("kind", "route_group").eq("name", GROUP).maybeSingle(), "group");
if (!grp) grp = must(await admin.schema("ops").from("ops_unit").insert({ school_id: school, kind: "route_group", name: GROUP }).select("id").single(), "add group");
const year = must(await admin.from("academic_year").select("id").eq("school_id", school).eq("is_current", true).single(), "year").id;
const runs = must(await admin.schema("ops").from("bus_assignment").select("id, bus_id, route_id, driver_staff_id").eq("school_id", school).eq("academic_year_id", year).eq("is_active", true).order("route_id"), "runs");
if (runs.length < 2) throw new Error("Westbridge North needs two runs (scripts/demo-higher-ed.mjs)");
const north = runs[runs.length - 1], other = runs[0];
must(await admin.schema("ops").from("route").update({ ops_unit_id: grp.id }).eq("id", north.route_id), "route to group");
must(await admin.schema("ops").from("bus").update({ ops_unit_id: grp.id }).eq("id", north.bus_id), "bus to group");
must(await admin.schema("ops").from("ops_unit_staff").upsert({ school_id: school, unit_id: grp.id, staff_id: staffId[DESK.email], unit_role: "staff", ends_on: null }, { onConflict: "unit_id,staff_id,unit_role" }), "desk staff");

// records (marked "demo" so --remove finds them)
const buses = [...new Set(runs.map((r) => r.bus_id))];
for (const [i, b] of buses.entries()) {
  const have = must(await admin.schema("ops").from("bus_document").select("id").eq("bus_id", b).eq("notes", NOTE), "papers");
  if (!have.length) must(await admin.schema("ops").from("bus_document").insert([
    { school_id: school, bus_id: b, kind: "insurance", doc_no: `INS-${4100 + i}`, issued_on: day(-340), expires_on: day(i === 0 ? 20 : 200), notes: NOTE },
    { school_id: school, bus_id: b, kind: "fitness", doc_no: `FC-${880 + i}`, issued_on: day(-200), expires_on: day(165), notes: NOTE },
    { school_id: school, bus_id: b, kind: "pollution", doc_no: `PUC-${51 + i}`, issued_on: day(-170), expires_on: day(i === 0 ? -5 : 10), notes: NOTE },
  ]), "add papers");
  const svc = must(await admin.schema("ops").from("bus_service").select("id").eq("bus_id", b).eq("notes", NOTE), "service");
  if (!svc.length) must(await admin.schema("ops").from("bus_service").insert({ school_id: school, bus_id: b, kind: "service", done_on: day(-60), odometer_km: 48200 + i * 3000, cost: 7800, vendor: "City Motors", next_due_on: day(i === 0 ? 4 : 30), next_due_km: 53200 + i * 3000, notes: NOTE }), "add service");
  const fuel = must(await admin.schema("ops").from("bus_fuel_log").select("id").eq("bus_id", b).eq("notes", NOTE), "fuel");
  if (!fuel.length) must(await admin.schema("ops").from("bus_fuel_log").insert([0, 1, 2].map((k) => ({
    school_id: school, bus_id: b, filled_on: day(-21 + k * 7), litres: 55 + k * 2, amount: Math.round((55 + k * 2) * 92.4), odometer_km: 49100 + i * 3000 + k * 330, station: "HP, Ring Road", notes: NOTE,
  }))), "add fuel");
}
if (north.driver_staff_id) {
  const lic = must(await admin.schema("ops").from("bus_document").select("id").eq("staff_id", north.driver_staff_id).eq("kind", "driving_licence"), "licence");
  if (!lic.length) must(await admin.schema("ops").from("bus_document").insert({ school_id: school, staff_id: north.driver_staff_id, kind: "driving_licence", doc_no: "DL-0420110012345", expires_on: day(400), notes: NOTE }), "licence");
}
must(await admin.schema("ops").from("transport_duty").upsert({ school_id: school, bus_assignment_id: north.id, on_date: day(1), shift: "morning", driver_staff_id: north.driver_staff_id,
  conductor_staff_id: staffId[RELIEF.email], status: "planned", note: NOTE }, { onConflict: "bus_assignment_id,on_date,shift" }), "roster");

// passes for every rider without one (the same rule as the Issue passes button)
const riders = must(await admin.schema("ops").from("student_transport").select("id, student_id").eq("school_id", school).eq("academic_year_id", year).eq("is_active", true), "riders");
const passes = must(await admin.schema("ops").from("bus_pass").select("student_id").eq("school_id", school).eq("academic_year_id", year), "passes");
const hasPass = new Set(passes.map((p) => p.student_id));
const hex = () => [...crypto.getRandomValues(new Uint8Array(6))].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
const fresh = riders.filter((r) => !hasPass.has(r.student_id)).map((r) => ({ school_id: school, student_transport_id: r.id, student_id: r.student_id, academic_year_id: year, code: hex() }));
if (fresh.length) must(await admin.schema("ops").from("bus_pass").insert(fresh), "passes");
console.log(`transport demo ready: group ${GROUP}, ${buses.length} buses with papers, ${fresh.length} new passes`);

// ---- scoping check through the desk login's own session ----
const c = createClient(URL_, key("anon"), { auth: { persistSession: false }, global: { headers: { "x-campustwin-school": SLUG } } });
const { error } = await c.auth.signInWithPassword({ email: DESK.email, password: PASSWORD });
if (error) throw new Error(`sign in desk: ${error.message}`);
const fail = [];
const otherRiders = must(await c.schema("ops").from("student_transport").select("id").eq("route_id", other.route_id), "other riders");
if (otherRiders.length) fail.push("desk reads the other group's riders");
const own = must(await c.rpc("ops_transport_riders", { p_route: null, p_q: null, p_limit: 200, p_offset: 0 }), "riders rpc");
if (own.some((r) => r.route_id !== north.route_id)) fail.push("desk rider list shows another route");
const upd = must(await c.schema("ops").from("route").update({ notes: "x" }).eq("id", other.route_id).select("id"), "update other");
if (upd.length) fail.push("desk changed the other group's route");
const ov = must(await c.rpc("ops_transport_overview"), "overview");
if (ov.all || ov.routes !== 1) fail.push(`desk overview ${JSON.stringify(ov)}`);
if (fail.length) { console.error("SCOPE CHECK FAILED:\n - " + fail.join("\n - ")); process.exit(1); }
console.log("scope check passed: the North Depot desk sees and changes only its own route");
