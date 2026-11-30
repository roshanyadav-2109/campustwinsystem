// Undo scripts/demo-hr.mjs: removes the demo organisation (every row of it) and the seven demo logins.
// Usage (repo root): node scripts/demo-hr-remove.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const api = (path, init) => fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}${path}`, { ...init, headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" } });
const keys = await (await api("/api-keys")).json();
const admin = createClient(`https://${env.SUPABASE_REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { auth: { persistSession: false } });

// the organisation first (the nightly job then finds nothing to rebuild)
const res = await api("/database/query", { method: "POST", body: JSON.stringify({ query: "select hr.demo_remove()" }) });
if (!res.ok) throw new Error(`Removal failed (${res.status}): ${await res.text()}`);
console.log("Demo organisation removed.");

let gone = 0;
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  for (const u of data.users) {
    if ((u.email ?? "").toLowerCase().endsWith("@hr-demo.example.test")) {
      const { error: e2 } = await admin.auth.admin.deleteUser(u.id);
      if (e2) throw new Error(`login ${u.email}: ${e2.message}`);
      gone++;
    }
  }
  if (data.users.length < 1000) break;
}
console.log(`${gone} demo logins removed.`);
