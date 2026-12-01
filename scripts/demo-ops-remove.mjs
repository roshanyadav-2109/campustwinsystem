// Undoes scripts/demo-ops.mjs: the Operations demo logins (staff records, profiles, memberships, logins), their head roles
// and unit assignments, the demo units, and the three demo hostels (only while no rooms or passes were added to them).
// The Main units made by migration 0314, the North Campus Hostel and the Westbridge conductor stay.
// Usage (repo root): node scripts/demo-ops-remove.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF;
if (!REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const admin = createClient(`https://${REF}.supabase.co`, keys.find((k) => k.name === "service_role")?.api_key, { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const { SLUG, HOSTELS, UNITS, PEOPLE } = await import("./demo-ops.mjs");

const school = must(await admin.from("school").select("id").eq("slug", SLUG).single(), "school").id;
const emails = PEOPLE.map((p) => `${p.local}@westbridge.kv.demo`);
const staff = must(await admin.from("staff").select("id, email").eq("school_id", school).in("email", emails), "staff");
const ids = staff.map((s) => s.id);

if (ids.length) {
  must(await admin.schema("ops").from("ops_role_grant").delete().in("staff_id", ids), "grants");
  must(await admin.schema("ops").from("ops_unit_staff").delete().in("staff_id", ids), "unit staff");
  must(await admin.schema("ops").from("hostel").update({ warden_staff_id: null }).in("warden_staff_id", ids), "wardens");
}
// demo units, children first (only Ops-made units: legacy hostel units go with their hostel below)
for (const [kind, name] of [...UNITS].reverse()) {
  must(await admin.schema("ops").from("ops_unit").delete().eq("school_id", school).eq("kind", kind).eq("name", name).is("legacy_ref", null).or("code.is.null,code.neq.MAIN"), `unit ${name}`);
}
for (const h of HOSTELS) {
  const row = must(await admin.schema("ops").from("hostel").select("id").eq("school_id", school).eq("name", h.name).maybeSingle(), "hostel");
  if (!row) {
    // a hostel removed earlier leaves its (archived) unit behind: clear it too
    must(await admin.schema("ops").from("ops_unit").delete().eq("school_id", school).eq("kind", "hostel").eq("name", h.name).eq("active", false), `old unit ${h.name}`);
    continue;
  }
  const [{ count: rooms }, { count: passes }] = await Promise.all([
    admin.schema("ops").from("hostel_room").select("id", { count: "exact", head: true }).eq("hostel_id", row.id),
    admin.schema("ops").from("hostel_pass").select("id", { count: "exact", head: true }).eq("hostel_id", row.id),
  ]);
  if (rooms || passes) { console.log(`kept ${h.name}: it has rooms or passes now`); continue; }
  must(await admin.schema("ops").from("hostel").delete().eq("id", row.id), `hostel ${h.name}`);
  must(await admin.schema("ops").from("ops_unit").delete().eq("school_id", school).eq("kind", "hostel").eq("legacy_ref", row.id), `unit ${h.name}`);
}

// logins: profile, memberships, the auth user, then the staff record
const users = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) users.set((u.email ?? "").toLowerCase(), u);
  if (data.users.length < 1000) break;
}
for (const e of emails) {
  const u = users.get(e);
  if (!u) continue;
  must(await admin.from("person_membership").delete().eq("user_id", u.id), `membership ${e}`);
  must(await admin.from("profile").delete().eq("id", u.id), `profile ${e}`);
  const { error } = await admin.auth.admin.deleteUser(u.id);
  if (error) throw new Error(`user ${e}: ${error.message}`);
}
if (ids.length) must(await admin.from("staff").delete().in("id", ids), "staff");
console.log("Operations demo removed:", ids.length, "people");
