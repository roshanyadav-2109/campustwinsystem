// Demo role logins for the sample institutions (owner asked for them, 29 Nov 2026):
//   Demo School (snm): Management (Head) + Subject teacher added to the existing ones;
//   Westbridge University (North Campus) and Meridian Institute of Technology: one login
//   per position and base role, mostly on existing sample staff so the dashboards have data.
// Idempotent: run again any time. Undo with scripts/demo-higher-ed-remove.mjs.
// Usage (repo root): node scripts/demo-higher-ed.mjs
// Needs SUPABASE_ACCESS_TOKEN, SUPABASE_REF and DEMO_PASSWORD in .env.tokens.local.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { SPECS, HOSTELS, MENTEES, TALK_POSTS } from "./demo-higher-ed-spec.mjs";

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
  if (found) return found.id;
  const row = must(await admin.from("staff").insert({ school_id: s.school, full_name: s.newStaff.name, role: s.newStaff.role, email: s.email }).select("id").single(), `new staff ${s.email}`);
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

// a hostel for each warden, and mentees for each mentor (small, so those dashboards aren't empty)
for (const h of HOSTELS) {
  const staffId = must(await admin.from("staff_position").select("staff_id, position_title!inner(name)").eq("school_id", h.school).eq("position_title.name", "Warden").is("ends_on", null).limit(1), "warden")[0]?.staff_id;
  const prof = SPECS.find((s) => s.email === h.wardenEmail);
  const wid = prof?.staffId ?? staffId;
  const exists = must(await admin.from("hostel").select("id").eq("school_id", h.school).eq("name", h.name).maybeSingle(), "hostel");
  if (!exists) must(await admin.from("hostel").insert({ school_id: h.school, name: h.name, kind: h.kind, warden_staff_id: wid }), "hostel insert");
  else must(await admin.from("hostel").update({ warden_staff_id: wid }).eq("id", exists.id), "hostel warden");
}
for (const m of MENTEES) {
  for (const sid of m.students) {
    must(await admin.from("student_mentor").upsert({ school_id: m.school, student_id: sid, staff_id: m.staffId }, { onConflict: "student_id" }), "mentor");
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
  const already = must(await admin.from("talk_thread").select("id").eq("title", t.title).limit(1), "talk find");
  if (already.length) continue;
  const { error } = await c.rpc("talk_post_thread", { p_category: t.category, p_title: t.title, p_body: t.body, p_tags: t.tags, p_campuses: t.campuses });
  if (error) throw new Error(`talk post "${t.title}" (${uid}): ${error.message}`);
  await c.auth.signOut();
}
console.log("TALK posts ready");
