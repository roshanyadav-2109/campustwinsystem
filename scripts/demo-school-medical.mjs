// Demo School (snm) medical sample (0260), asked for by the owner so the school nurse,
// class teacher and parent demos aren't empty: the nurse login, and a small medical
// record for about 10 children (the demo parent's children and the demo class
// teacher's class first). Safe to re-run: a child who already has records is skipped.
// Usage (repo root): node scripts/demo-school-medical.mjs   (also run by demo-higher-ed.mjs)
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF, PASSWORD = env.DEMO_PASSWORD;
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const admin = createClient(`https://${REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const SCHOOL = 1, NURSE = "nurse@kv.demo", DOCTOR = "Dr. S. Mehta";
const day = (n) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

// the nurse: non-teaching staff with the tick, and a login
let nurse = must(await admin.from("staff").select("id, full_name").eq("school_id", SCHOOL).eq("email", NURSE).maybeSingle(), "find nurse");
if (!nurse) nurse = must(await admin.from("staff").insert({ school_id: SCHOOL, full_name: "Ms. Kavita Rao", role: "support", email: NURSE, medical_officer: true }).select("id, full_name").single(), "add nurse");
else must(await admin.from("staff").update({ role: "support", medical_officer: true }).eq("id", nurse.id), "nurse tick");
let uid = null;
for (let page = 1; !uid; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  uid = data.users.find((u) => (u.email ?? "").toLowerCase() === NURSE)?.id ?? null;
  if (data.users.length < 1000) break;
}
if (!uid) {
  const { data, error } = await admin.auth.admin.createUser({ email: NURSE, password: PASSWORD, email_confirm: true, user_metadata: { full_name: nurse.full_name } });
  if (error) throw new Error(`nurse login: ${error.message}`);
  uid = data.user.id;
}
must(await admin.from("profile").upsert({ id: uid, role: "staff", full_name: nurse.full_name, staff_id: nurse.id, school_id: SCHOOL }, { onConflict: "id" }), "nurse profile");

// which children: the demo parent's, then the demo class teacher's class, up to 10
const year = must(await admin.from("academic_year").select("id").eq("school_id", SCHOOL).eq("is_current", true).single(), "year");
const parentKids = must(await admin.from("guardian_student").select("student_id").eq("guardian_id", 1), "parent kids").map((r) => r.student_id);
const ctSections = must(await admin.from("teacher_allotment").select("section_id").eq("staff_id", 28).eq("academic_year_id", year.id).eq("is_class_teacher", true), "ct sections").map((r) => r.section_id);
const ctKids = ctSections.length ? must(await admin.from("student_enrollment").select("student_id").in("section_id", ctSections).eq("academic_year_id", year.id).order("student_id").limit(12), "ct kids").map((r) => r.student_id) : [];
const kids = [...new Set([...parentKids, ...ctKids])].slice(0, 10);

const PLANS = [
  { kind: "asthma", name: "Asthma", care: "Inhaler kept in school bag; avoid dusty areas during cleaning.", sos: "Two puffs of the blue inhaler, sit upright, call the nurse; call the parent if no better in 10 minutes." },
  { kind: "allergy", name: "Peanut allergy", care: "No peanuts in lunch box; check snacks on trips.", sos: "Give the EpiPen in the bag if lips or face swell, call 108 and the parent." },
  { kind: "epilepsy", name: "Epilepsy", care: "Takes medicine at home morning and night.", sos: "Lay on side, time the seizure, nothing in mouth; call the nurse and the parent; 108 if over 5 minutes." },
  { kind: "diabetes", name: "Type 1 diabetes", care: "Checks sugar before lunch; may eat in class.", sos: "If shaky or sweaty give juice or glucose tablets, then call the nurse." },
];
const BLOOD = ["B+", "O+", "A+", "AB+", "O-", "B-", "A-", "O+", "B+", "A+"];
let seeded = 0;
for (const [i, k] of kids.entries()) {
  const has = must(await admin.from("student_checkup").select("id").eq("student_id", k).limit(1), "has records");
  if (has.length) continue;
  const prof = must(await admin.from("student_profile").select("student_id, blood_group").eq("student_id", k).maybeSingle(), "profile");
  if (!prof) must(await admin.from("student_profile").insert({ student_id: k, school_id: SCHOOL, blood_group: BLOOD[i], emergency_name: "Family", emergency_phone: "98765 43210" }), "add profile");
  else if (!prof.blood_group) must(await admin.from("student_profile").update({ blood_group: BLOOD[i] }).eq("student_id", k), "blood group");
  const h = 128 + i * 2.5, w = 26 + i * 1.5;
  must(await admin.from("student_checkup").insert({ school_id: SCHOOL, student_id: k, checked_on: day(-40 - i * 7), height_cm: h, weight_kg: w, vision_left: i % 4 === 1 ? "6/9" : "6/6", vision_right: "6/6",
    dental: i % 3 === 0 ? "Two cavities; dentist advised" : "Healthy", hearing: "Normal", doctor: DOCTOR }), "checkup");
  must(await admin.from("student_vaccination").insert([
    { school_id: SCHOOL, student_id: k, vaccine: "Tdap", dose: "Booster", given_on: day(-400 - i * 20), next_due: i % 3 === 0 ? day(12 + i) : null },
    { school_id: SCHOOL, student_id: k, vaccine: "MMR", dose: "Dose 2", given_on: day(-1500 - i * 30) },
  ]), "vaccinations");
  must(await admin.from("student_sports_fitness").upsert({ school_id: SCHOOL, student_id: k, fit: i !== 6, valid_until: day(120 - i * 10), note: i === 6 ? "Rest for 4 weeks after a sprain" : null }, { onConflict: "student_id" }), "fitness");
  if (i < 4) {
    const p = PLANS[i];
    must(await admin.from("student_condition").insert({ school_id: SCHOOL, student_id: k, kind: p.kind, name: p.name, care_plan: p.care, emergency_instruction: p.sos, created_by: nurse.id }), "condition");
  }
  if (i % 3 === 1) must(await admin.from("student_medical_note").insert({ school_id: SCHOOL, student_id: k, noted_on: day(-9), kind: "prescription", body: "Paracetamol 250 mg if fever above 100°F, at most twice in school.", doctor: DOCTOR }), "note");
  if (i < 3) must(await admin.from("health_visit").insert({ school_id: SCHOOL, student_id: k, visited_at: new Date(Date.now() - (i + 1) * 3600_000).toISOString(),
    complaint: ["Headache", "Scraped knee in PE", "Stomach ache"][i], action_taken: ["Rested 20 minutes, water", "Cleaned and bandaged", "Rested; parent called"][i], sent_home: i === 2, tell_parent: true, recorded_by: nurse.id }), "visit");
  seeded++;
}
console.log(`school nurse ready; medical sample for ${seeded} children (${kids.length - seeded} already had records)`);
