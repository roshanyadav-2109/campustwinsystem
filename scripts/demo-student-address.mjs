// Demo student address (owner, 5 Dec): the student home's ID card shows Address, so the demo student at Demo School
// (snm) gets a made-up address in their profile. Only fills it when empty. Safe to re-run.
// Usage (repo root): node scripts/demo-student-address.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF;
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const admin = createClient(`https://${REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

// the student the "Student" demo login signs in as
const demo = [];
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) if ((u.email ?? "").toLowerCase().endsWith("kv.demo")) demo.push(u.id);
  if (data.users.length < 1000) break;
}
const school = must(await admin.from("school").select("id").eq("slug", "snm").maybeSingle(), "find snm");
const prof = must(await admin.from("profile").select("id, student_id").in("id", demo).not("student_id", "is", null), "demo student profiles");
const ids = prof.map((p) => Number(p.student_id));
const students = must(await admin.from("student").select("id, full_name").in("id", ids).eq("school_id", school.id), "students at snm");
for (const st of students) {
  const cur = must(await admin.from("student_profile").select("student_id, address_line, city").eq("student_id", st.id).maybeSingle(), "profile");
  if (cur?.address_line) { console.log(`${st.full_name}: has an address already`); continue; }
  const row = { address_line: "14, Lake View Road, Salt Lake Sector II", city: "Kolkata", state: "West Bengal", pincode: "700091" };
  if (cur) must(await admin.from("student_profile").update(row).eq("student_id", st.id), "update");
  else must(await admin.from("student_profile").insert({ student_id: st.id, school_id: school.id, ...row }), "insert");
  console.log(`${st.full_name}: address set`);
}
