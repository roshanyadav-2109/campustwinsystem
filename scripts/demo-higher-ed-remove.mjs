// Undo scripts/demo-higher-ed.mjs: removes the demo logins it made (auth users and
// profiles), the staff it created, the positions it added (positions the sample
// people already held stay), its buses, routes, stops, riders, trips and bus crew,
// people already held stay), its hostels, mentor links and TALK posts.
// The original Demo School logins (principal@kv.demo, etc.) are left alone.
// Usage (repo root): node scripts/demo-higher-ed-remove.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { SPECS, HOSTELS, MENTEES, TALK_POSTS, TRANSPORT } from "./demo-higher-ed-spec.mjs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const admin = createClient(`https://${env.SUPABASE_REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { auth: { persistSession: false } });
const KEEP_LOGIN = new Set(["teacher@kv.demo"]); // an original Demo School login

const users = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) users.set((u.email ?? "").toLowerCase(), u);
  if (data.users.length < 1000) break;
}

// the Demo School medical sample (demo-school-medical.mjs): every record of the children it seeded
{
  const { data: seeded } = await admin.from("student_checkup").select("student_id").eq("school_id", 1).eq("doctor", "Dr. S. Mehta");
  const kids = [...new Set((seeded ?? []).map((r) => r.student_id))];
  if (kids.length) for (const t of ["student_condition", "student_vaccination", "student_checkup", "student_medical_note", "student_sports_fitness", "health_visit"])
    await admin.from(t).delete().eq("school_id", 1).in("student_id", kids);
}

// transport first: riders, then routes (stops, runs and trips go with them), buses, crew
for (const net of TRANSPORT) {
  const codes = net.routes.map((r) => r.code);
  const { data: routes } = await admin.schema("ops").from("route").select("id").eq("school_id", net.school).in("code", codes);
  const ids = (routes ?? []).map((r) => r.id);
  if (ids.length) {
    await admin.schema("ops").from("student_transport").delete().in("route_id", ids);
    await admin.schema("ops").from("bus_live").delete().in("route_id", ids);
    await admin.schema("ops").from("route").delete().in("id", ids);
  }
  await admin.schema("ops").from("bus").delete().eq("school_id", net.school).in("code", net.buses.map((b) => b.code));
  for (const c of net.buses.flatMap((b) => [b.driver, b.conductor]).filter(Boolean)) {
    const u = users.get(c.email.toLowerCase());
    if (u) { await admin.from("profile").delete().eq("id", u.id); await admin.auth.admin.deleteUser(u.id); }
    await admin.from("staff").delete().eq("school_id", net.school).eq("email", c.email);
  }
}
for (const t of TALK_POSTS) await admin.schema("talk").from("talk_thread").delete().eq("title", t.title);
for (const h of HOSTELS) {
  const { data: hostel } = await admin.schema("ops").from("hostel").select("id").eq("school_id", h.school).eq("name", h.name).maybeSingle();
  if (hostel) {
    await admin.schema("ops").from("hostel_pass").delete().eq("hostel_id", hostel.id);
    const { data: rooms } = await admin.schema("ops").from("hostel_room").select("id").eq("hostel_id", hostel.id);
    if (rooms?.length) await admin.schema("ops").from("hostel_allocation").delete().in("room_id", rooms.map((r) => r.id));
  }
  await admin.schema("ops").from("hostel").delete().eq("school_id", h.school).eq("name", h.name);
}
for (const m of MENTEES) await admin.schema("acad").from("student_mentor").delete().eq("staff_id", m.staffId).in("student_id", m.students);

for (const s of SPECS) {
  if (s.kind === "staff") {
    const staffId = s.staffId ?? (await admin.from("staff").select("id").eq("school_id", s.school).eq("email", s.email).maybeSingle()).data?.id;
    if (staffId) {
      for (const p of s.positions ?? []) {
        if (p.keep) continue;
        const { data: title } = await admin.from("position_title").select("id").eq("school_id", s.school).eq("name", p.title).maybeSingle();
        if (title) await admin.from("staff_position").delete().eq("staff_id", staffId).eq("title_id", title.id);
      }
    }
    if (!KEEP_LOGIN.has(s.email)) {
      const u = users.get(s.email.toLowerCase());
      if (u) { await admin.from("profile").delete().eq("id", u.id); await admin.auth.admin.deleteUser(u.id); }
    }
    if (s.newStaff && staffId) await admin.from("staff").delete().eq("id", staffId);
  } else {
    const u = users.get(s.email.toLowerCase());
    if (u) { await admin.from("profile").delete().eq("id", u.id); await admin.auth.admin.deleteUser(u.id); }
  }
}
// the demo contact cards (demo-contact-cards.mjs): the ones carrying a demo login email
{ const { error } = await admin.from("staff_contact_card").delete().ilike("work_email", "%kv.demo"); if (error) throw new Error(`contact cards: ${error.message}`); }
console.log("demo logins removed");
