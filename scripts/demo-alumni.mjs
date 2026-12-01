// Eternity Alumni demo: eight demo logins (seven office roles and a verified alumnus) and a fictional college's alumni network
// (alumni across batches, chapters, events, jobs, news, campaigns and 80G donations).
//   Account owner, Office admin, Finance, Chapter admin, Batch admin, Moderator, Viewer, Alumnus
// Idempotent: run again any time. It makes missing logins, then rebuilds the demo organisation
// (the database also does this by itself every night, just after midnight in India: desk.demo_rebuild, 0348).
// Undo with: select alum.demo_remove();  (then delete the logins)
// Usage (repo root): node scripts/demo-alumni.mjs
// Needs SUPABASE_ACCESS_TOKEN and SUPABASE_REF in .env.tokens.local (gitignored). The shared password is ALUM_DEMO_PASSWORD
// in the same file: made at random the first time and never printed. The same value must be set as the Alumni Worker
// secret ALUM_DEMO_PASSWORD.
import { readFileSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const FILE = ".env.tokens.local";
const read = () => Object.fromEntries(readFileSync(FILE, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
let env = read();
if (!env.SUPABASE_REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
if (!env.ALUM_DEMO_PASSWORD) {
  appendFileSync(FILE, `\nALUM_DEMO_PASSWORD=${randomBytes(24).toString("base64url")}\n`);
  env = read();
  console.log("Made a new random ALUM_DEMO_PASSWORD in .env.tokens.local (not shown).");
}
const PASSWORD = env.ALUM_DEMO_PASSWORD;
const SUFFIX = "@alum-demo.example.test";
const LOGINS = [
  ["owner", "Demo Account Owner"], ["admin", "Demo Office Admin"], ["finance", "Demo Finance"], ["chapter", "Demo Chapter Admin"],
  ["batch", "Demo Batch Admin"], ["moderator", "Demo Moderator"], ["viewer", "Demo Viewer"], ["alumnus", "Demo Alumnus"], ["pending", "Demo Pending Alumnus"],
];

const api = (path, init) => fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}${path}`, { ...init, headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" } });
const keys = await (await api("/api-keys")).json();
const admin = createClient(`https://${env.SUPABASE_REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { auth: { persistSession: false } });

const existing = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) existing.set((u.email ?? "").toLowerCase(), u);
  if (data.users.length < 1000) break;
}
let made = 0;
for (const [local, name] of LOGINS) {
  if (existing.has(local + SUFFIX)) continue;
  // the password is set once, here; the database then refuses any later change from anyone
  const { error } = await admin.auth.admin.createUser({ email: local + SUFFIX, password: PASSWORD, email_confirm: true, user_metadata: { full_name: name } });
  if (error) throw new Error(`login ${local}: ${error.message}`);
  made++;
}
console.log(`Logins: ${made} made, ${LOGINS.length - made} already there.`);

const res = await api("/database/query", { method: "POST", body: JSON.stringify({ query: "select alum.demo_rebuild() as result" }) });
const body = await res.text();
if (!res.ok) throw new Error(`Rebuild failed (${res.status}): ${body}`);
console.log("Demo organisation rebuilt:", body);
// mark the logins as demo (skips the second step); the database confirms each is a demo login first
for (const [local] of LOGINS) {
  const r = await api("/database/query", { method: "POST", body: JSON.stringify({ query: `select alum.demo_flag('${local + SUFFIX}')` }) });
  if (!r.ok) throw new Error(`flag ${local}: ${await r.text()}`);
}
console.log("Roles: " + LOGINS.map(([l]) => l).join(", "));
