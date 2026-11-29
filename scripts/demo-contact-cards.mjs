// Demo contact cards (0266), asked for by the owner so the "Who to contact" chart shows real-looking work details on
// the demo sites: every demo role holder (the staff record each …kv.demo demo login signs in as) at Demo School (snm), Meridian and
// Westbridge North gets a card with their work email, an office phone, a room and hours. Safe to re-run.
// Usage (repo root): node scripts/demo-contact-cards.mjs   (also run by demo-higher-ed.mjs)
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF;
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const admin = createClient(`https://${REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

const SITES = [{ slug: "snm", code: "079" }, { slug: "meridian", code: "080" }, { slug: "westbridge-north", code: "0141" }];
const ROOM = { management: "Admin block, chairman's office", principal: "Admin block, principal's office", office: "Admin block, front office",
  transport: "Transport office, near the main gate", support: "Admin block, room 3" };
// demo logins (…kv.demo) and the staff record each one signs in as (many are existing sample staff with other emails)
const demoEmail = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) if ((u.email ?? "").toLowerCase().endsWith("kv.demo")) demoEmail.set(u.id, u.email.toLowerCase());
  if (data.users.length < 1000) break;
}
const profiles = must(await admin.from("profile").select("id, staff_id").in("id", [...demoEmail.keys()]).not("staff_id", "is", null), "demo profiles");
const loginOf = new Map(profiles.map((p) => [Number(p.staff_id), demoEmail.get(p.id)]));
let n = 0;
for (const site of SITES) {
  const school = must(await admin.from("school").select("id").eq("slug", site.slug).maybeSingle(), `find ${site.slug}`);
  if (!school) { console.log(`skip ${site.slug}: not found`); continue; }
  const staff = must(await admin.from("staff").select("id, role, email, medical_officer").eq("school_id", school.id).in("id", [...loginOf.keys()]).is("left_on", null), "demo staff");
  const rows = staff.map((s) => ({
    staff_id: s.id, school_id: school.id, work_email: loginOf.get(Number(s.id)) ?? ((s.email ?? "").toLowerCase() || null),
    work_phone: `${site.code}-2${String(4000000 + (s.id % 1000000)).slice(-6)}`,
    office_room: s.medical_officer ? "Health room, ground floor" : ROOM[s.role] ?? "Staff room, first floor",
    hours: s.role === "transport" ? "Mon to Sat, 6:30 to 4:30" : "Mon to Sat, 9:00 to 4:00",
  }));
  if (rows.length) must(await admin.from("staff_contact_card").upsert(rows, { onConflict: "staff_id" }), `cards ${site.slug}`);
  n += rows.length;
}
console.log(`contact cards ready (${n})`);
