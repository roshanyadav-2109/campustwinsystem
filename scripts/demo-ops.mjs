// Demo logins for Eternity Operations (ops.campustwin.org), on Westbridge University's North Campus (westbridge-north):
//   three more hostels (Boys Hostel A, Boys Hostel B, Girls Hostel) and the Ops units around them (a block, a mess, a
//   branch library, a reception desk, stores, facility zones), plus one login per Operations role, each on exactly the
//   units the role should see. People, units and assignments only: no records of any area (memory rule; packages B-E
//   add their own demo hooks). Finishes with the scoping check: warden-a must not read Hostel B.
// Idempotent: run again any time. Undo with scripts/demo-ops-remove.mjs.
// Usage (repo root): node scripts/demo-ops.mjs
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

export const SLUG = "westbridge-north";
const w = (l) => `${l}@westbridge.kv.demo`;
export const HOSTELS = [
  { name: "Boys Hostel A", kind: "boys", warden: "warden-a" },
  { name: "Boys Hostel B", kind: "boys", warden: "warden-b" },
  { name: "Girls Hostel", kind: "girls", warden: null },
];
// [kind, name, parent name or null]
export const UNITS = [
  ["block", "Block A1", "Boys Hostel A"],
  ["mess", "Central Mess", null],
  ["library", "Engineering Branch Library", null],
  ["gate", "Reception", null],
  ["store", "Central Store", null],
  ["store", "Mess Store", null],
  ["facility_zone", "Academic Block", null],
  ["facility_zone", "Hostel Zone", null],
];
// login -> name, base role, head grant, [unit name, unit role]
export const PEOPLE = [
  { local: "ops-head", name: "Ms. Kavita Rao", role: "support", grant: "ops_head" },
  { local: "chiefwarden", name: "Mr. Harish Chauhan", role: "support", grant: "hostel_head" },
  { local: "warden-a", name: "Mr. Deepak Verma", role: "support" },   // warden of Boys Hostel A (CampusTwin hostel warden)
  { local: "warden-b", name: "Mr. Imran Sheikh", role: "support" },   // warden of Boys Hostel B
  { local: "messmanager", name: "Mrs. Anita Joshi", role: "support", unit: ["Central Mess", "head"] },
  { local: "librarian-main", name: "Ms. Rekha Pillai", role: "support", grant: "library_head" },
  { local: "librarian-branch", name: "Mr. Sameer Khan", role: "support", unit: ["Engineering Branch Library", "staff"] },
  { local: "transport-head", name: "Mr. Rajesh Gill", role: "support", grant: "transport_head" },
  { local: "frontdesk", name: "Ms. Neha Kapoor", role: "support", unit: ["Reception", "staff"] },
  { local: "gatekeeper", name: "Mr. Ram Singh", role: "support", unit: ["Main Gate", "staff"] },
  { local: "stores", name: "Mr. Prakash Rao", role: "support", unit: ["Central Store", "head"] },
  { local: "facilities", name: "Mr. Suresh Nair", role: "support", grant: "facilities_head" },
  { local: "technician", name: "Mr. Manoj Yadav", role: "support", unit: ["Academic Block", "staff"] },
];

if (process.argv[1] && process.argv[1].endsWith("demo-ops.mjs")) {
  const school = must(await admin.from("school").select("id").eq("slug", SLUG).single(), "school").id;

  // all auth users once
  const users = new Map();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) users.set((u.email ?? "").toLowerCase(), u);
    if (data.users.length < 1000) break;
  }

  // the people: staff record, login (marked demo), profile (the database adds the membership)
  const staffId = {};
  for (const p of PEOPLE) {
    const email = w(p.local);
    let st = must(await admin.from("staff").select("id").eq("school_id", school).eq("email", email).maybeSingle(), `find ${email}`);
    if (!st) st = must(await admin.from("staff").insert({ school_id: school, full_name: p.name, role: p.role, email }).select("id").single(), `staff ${email}`);
    staffId[p.local] = st.id;
    let u = users.get(email);
    if (!u) {
      const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: p.name }, app_metadata: { demo: true } });
      if (error) throw new Error(`user ${email}: ${error.message}`);
      u = data.user; users.set(email, u);
    } else if (u.app_metadata?.demo !== true) {
      must(await admin.auth.admin.updateUserById(u.id, { app_metadata: { demo: true } }), `mark ${email}`);
    }
    must(await admin.from("profile").upsert({ id: u.id, role: "staff", full_name: p.name, staff_id: st.id, school_id: school, university_id: null }, { onConflict: "id" }), `profile ${email}`);
  }
  console.log("Operations demo logins ready:", PEOPLE.length);

  // the hostels (CampusTwin's own list; a trigger makes each one's Ops unit and mirrors its warden as the head)
  for (const h of HOSTELS) {
    const warden = h.warden ? staffId[h.warden] : null;
    const have = must(await admin.schema("ops").from("hostel").select("id").eq("school_id", school).eq("name", h.name).maybeSingle(), "hostel");
    if (!have) must(await admin.schema("ops").from("hostel").insert({ school_id: school, name: h.name, kind: h.kind, warden_staff_id: warden }), `hostel ${h.name}`);
    else must(await admin.schema("ops").from("hostel").update({ warden_staff_id: warden }).eq("id", have.id), `warden ${h.name}`);
  }
  // the Main units (code MAIN; 0314 made them where records existed): the main gate and the main library
  for (const [kind, name] of [["gate", "Main Gate"], ["library", "Main Library"]]) {
    const have = must(await admin.schema("ops").from("ops_unit").select("id").eq("school_id", school).eq("kind", kind).eq("code", "MAIN").maybeSingle(), "find main");
    if (!have) must(await admin.schema("ops").from("ops_unit").insert({ school_id: school, kind, name, code: "MAIN" }), `main ${kind}`);
  }
  const unitId = async (name) => must(await admin.schema("ops").from("ops_unit").select("id").eq("school_id", school).eq("name", name).single(), `unit ${name}`).id;
  for (const [kind, name, parent] of UNITS) {
    const have = must(await admin.schema("ops").from("ops_unit").select("id").eq("school_id", school).eq("kind", kind).eq("name", name).maybeSingle(), "find unit");
    const parent_id = parent ? await unitId(parent) : null;
    if (!have) must(await admin.schema("ops").from("ops_unit").insert({ school_id: school, kind, name, parent_id }), `unit ${name}`);
  }

  // who sees what: head roles for the heads, one unit each for the others
  for (const p of PEOPLE) {
    if (p.grant) must(await admin.schema("ops").from("ops_role_grant").upsert({ school_id: school, staff_id: staffId[p.local], role: p.grant, ends_on: null }, { onConflict: "school_id,staff_id,role" }), `grant ${p.local}`);
    if (p.unit) {
      const unit = await unitId(p.unit[0]);
      must(await admin.schema("ops").from("ops_unit_staff").upsert({ school_id: school, unit_id: unit, staff_id: staffId[p.local], unit_role: p.unit[1], ends_on: null }, { onConflict: "unit_id,staff_id,unit_role" }), `unit staff ${p.local}`);
    }
  }
  // which store each mess / facilities zone draws from (0420: stock is taken only from linked stores)
  for (const [unitName, storeName] of [["Central Mess", "Mess Store"], ["Academic Block", "Central Store"], ["Hostel Zone", "Central Store"]]) {
    must(await admin.schema("ops").from("ops_unit_store").upsert({ school_id: school, unit_id: await unitId(unitName), store_unit_id: await unitId(storeName) }, { onConflict: "unit_id,store_unit_id" }), `store link ${unitName}`);
  }
  console.log("units and assignments ready");

  // the existing Westbridge conductor (made by demo-higher-ed.mjs) is an Operations login too
  const cond = users.get(w("conductor"));
  if (cond && cond.app_metadata?.demo !== true) must(await admin.auth.admin.updateUserById(cond.id, { app_metadata: { demo: true } }), "mark conductor");

  // ---- the acceptance check: each demo login, through its own session, sees only its units ----
  const anon = key("anon");
  async function as(local) {
    const c = createClient(URL_, anon, { auth: { persistSession: false }, global: { headers: { "x-campustwin-school": SLUG } } });
    const { error } = await c.auth.signInWithPassword({ email: w(local), password: PASSWORD });
    if (error) throw new Error(`sign in ${local}: ${error.message}`);
    return c;
  }
  const hostelA = await unitId("Boys Hostel A"), hostelB = await unitId("Boys Hostel B"), girls = await unitId("Girls Hostel"), blockA1 = await unitId("Block A1");
  const hB = must(await admin.schema("ops").from("hostel").select("id").eq("school_id", school).eq("name", "Boys Hostel B").single(), "hostel B").id;
  const fail = [];
  const check = (ok, what) => { if (!ok) fail.push(what); };

  const wa = await as("warden-a");
  // the units a person sees, of one kind (app.my_ops_units through the shell RPC, as the app reads them)
  const unitsOf = async (c, kind) => ((must(await c.rpc("ops_nav"), "nav"))?.units ?? []).filter((u) => u.kind === kind).map((u) => u.id);
  const mine = await unitsOf(wa, "hostel");
  check(JSON.stringify(mine) === JSON.stringify([hostelA]), `warden-a hostels = ${JSON.stringify(mine)}`);
  check((must(await wa.schema("ops").from("ops_unit").select("id").eq("id", hostelB), "wa unit B")).length === 0, "warden-a reads the Hostel B unit");
  check((must(await wa.schema("ops").from("ops_unit").select("id").in("id", [hostelA, blockA1]), "wa own")).length === 2, "warden-a cannot read Hostel A and its block");
  check((must(await wa.schema("ops").from("hostel_room").select("id").eq("hostel_id", hB), "wa rooms B")).length === 0, "warden-a reads Hostel B rooms");
  check((must(await wa.schema("ops").from("hostel_pass").select("id").eq("hostel_id", hB), "wa passes B")).length === 0, "warden-a reads Hostel B passes");
  check(!(must(await wa.rpc("my_hostels"), "wa my_hostels")).some((h) => h.id === hB), "my_hostels gives warden-a Hostel B");
  const nav = must(await wa.rpc("ops_nav"), "wa nav");
  check(nav?.school?.slug === SLUG && nav.units.length === 2, `warden-a nav ${JSON.stringify(nav?.units?.map((u) => u.name))}`);
  check(!!(await wa.rpc("ops_unit_staff_set", { p_unit: hostelB, p_staff: staffId["warden-a"], p_role: "staff" })).error, "warden-a could give herself Hostel B");

  const cw = await as("chiefwarden");
  const all = await unitsOf(cw, "hostel");
  check([hostelA, hostelB, girls].every((id) => all.includes(id)), "chief warden does not see every hostel");
  const wb = await as("warden-b");
  check(!(await unitsOf(wb, "hostel")).includes(hostelA), "warden-b sees Hostel A");
  const lb = await as("librarian-branch");
  const libs = await unitsOf(lb, "library");
  check(libs.length === 1 && libs[0] === await unitId("Engineering Branch Library"), `branch librarian libraries ${JSON.stringify(libs)}`);
  const gk = await as("gatekeeper");
  const gates = await unitsOf(gk, "gate");
  check(gates.length === 1, `gatekeeper gates ${JSON.stringify(gates)}`);
  for (const local of ["ops-head", "messmanager", "librarian-main", "transport-head", "frontdesk", "stores", "facilities", "technician", "conductor"]) {
    const c = await as(local);
    const n = must(await c.rpc("ops_nav"), `${local} nav`);
    check(Array.isArray(n?.roles) && n.roles.length > 0, `${local} has no Operations role`);
  }
  // Demo School's own transport logins (snm) are Operations logins too
  for (const email of ["transport@kv.demo", "conductor@kv.demo"]) {
    const u = users.get(email);
    if (u && u.app_metadata?.demo !== true) must(await admin.auth.admin.updateUserById(u.id, { app_metadata: { demo: true } }), `mark ${email}`);
    const c = createClient(URL_, anon, { auth: { persistSession: false }, global: { headers: { "x-campustwin-school": "snm" } } });
    const { error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) { fail.push(`sign in ${email}: ${error.message}`); continue; }
    const n = must(await c.rpc("ops_nav"), `${email} nav`);
    check(n?.school?.slug === "snm" && n.roles.length > 0, `${email} has no Operations role at snm (${JSON.stringify(n?.roles)})`);
  }
  const st = await as("student");
  const sn = (await st.rpc("ops_nav")).data;
  check(!sn || !sn.roles?.length, "a student has Operations roles");

  if (fail.length) { console.error("SCOPE CHECK FAILED:\n - " + fail.join("\n - ")); process.exit(1); }
  console.log("scope check passed: warden-a cannot read Hostel B; heads see all; staff see only their units; students have no access");
}
