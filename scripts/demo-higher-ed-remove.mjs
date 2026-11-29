// Undo scripts/demo-higher-ed.mjs: removes the demo logins it made (auth users and
// profiles), the staff it created, the positions it added (positions the sample
// people already held stay), its hostels, mentor links and TALK posts.
// The original Demo School logins (principal@kv.demo, etc.) are left alone.
// Usage (repo root): node scripts/demo-higher-ed-remove.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { SPECS, HOSTELS, MENTEES, TALK_POSTS } from "./demo-higher-ed-spec.mjs";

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

for (const t of TALK_POSTS) await admin.from("talk_thread").delete().eq("title", t.title);
for (const h of HOSTELS) await admin.from("hostel").delete().eq("school_id", h.school).eq("name", h.name);
for (const m of MENTEES) await admin.from("student_mentor").delete().eq("staff_id", m.staffId).in("student_id", m.students);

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
console.log("demo logins removed");
