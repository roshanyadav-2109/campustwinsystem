// Eternity Placement demo: nine demo logins (owner, TPO head, coordinator, faculty coordinator, viewer, an eligible student, a placed
// student, a recruiter and an invited recruiter) and a fictional engineering college's placement cell (60 students imported through
// plc.import_students with claim codes, companies, the recruiter accepted through the real invitation, plus whatever packages C, D
// and E add in their demo_extend_<pkg> hooks).
// Idempotent: run again any time. It makes missing logins, then rebuilds the demo organisation (the database also does this by
// itself every night, just after midnight in India: plc.demo_rebuild, pg_cron job plc-demo-rebuild, 0401).
// Undo with: select plc.demo_remove();  (then delete the logins)
// Usage (repo root): node scripts/demo-placement.mjs
// Needs SUPABASE_ACCESS_TOKEN and SUPABASE_REF in .env.tokens.local (gitignored). The shared password is PLC_DEMO_PASSWORD in the
// same file: made at random the first time and never printed. The same value must be set as the Placement Worker secret PLC_DEMO_PASSWORD.
import { readFileSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const FILE = ".env.tokens.local";
const read = () => Object.fromEntries(readFileSync(FILE, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
let env = read();
if (!env.SUPABASE_REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
if (!env.PLC_DEMO_PASSWORD) {
  appendFileSync(FILE, `\nPLC_DEMO_PASSWORD=${randomBytes(24).toString("base64url")}\n`);
  env = read();
  console.log("Made a new random PLC_DEMO_PASSWORD in .env.tokens.local (not shown).");
}
const PASSWORD = env.PLC_DEMO_PASSWORD;
const SUFFIX = "@plc-demo.example.test";
const LOGINS = [
  ["owner", "Demo Account Owner"], ["head", "Demo TPO Head"], ["coordinator", "Demo Placement Coordinator"], ["faculty", "Demo Faculty Coordinator"],
  ["viewer", "Demo Viewer"], ["student", "Demo Student"], ["placed", "Demo Placed Student"], ["recruiter", "Demo Recruiter"], ["pending", "Demo Invited Recruiter"],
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

const res = await api("/database/query", { method: "POST", body: JSON.stringify({ query: "select plc.demo_rebuild() as result" }) });
const body = await res.text();
if (!res.ok) throw new Error(`Rebuild failed (${res.status}): ${body}`);
console.log("Demo organisation rebuilt:", body);
for (const [local] of LOGINS) {
  const r = await api("/database/query", { method: "POST", body: JSON.stringify({ query: `select plc.demo_flag('${local + SUFFIX}')` }) });
  if (!r.ok) throw new Error(`flag ${local}: ${await r.text()}`);
}
console.log("Roles: " + LOGINS.map(([l]) => l).join(", "));
