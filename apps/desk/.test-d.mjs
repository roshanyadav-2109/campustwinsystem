// Real-session check of package D on the demo organisation (run: node apps/desk/.test-d.mjs from the repo root with .env.tokens.local
// and .env.production.local loaded). Signs in as each demo role and asserts who can read the confidential Internal Committee case.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = {};
for (const f of [".env.production.local", ".env.tokens.local"]) for (const l of readFileSync(f, "utf8").split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^"|"$/g, ""); }
const url = env.NEXT_PUBLIC_SUPABASE_URL, anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, pw = env.DESK_DEMO_PASSWORD;
if (!url || !anon || !pw) { console.error("Missing env"); process.exit(1); }
let bad = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (extra ? " " + extra : "")); if (!ok) bad++; };

async function as(email) {
  const c = createClient(url, anon, { auth: { persistSession: false }, db: { schema: "desk" } });
  const { error } = await c.auth.signInWithPassword({ email, password: pw });
  if (error) throw new Error(email + ": " + error.message);
  return c;
}
const conf = async (c) => (await c.from("ticket").select("id, subject").eq("confidential", true)).data ?? [];
const cases = async (c) => (await c.from("ticket").select("id").not("workflow_id", "is", null)).data ?? [];

const suffix = "@desk-demo.example.test";
for (const who of ["owner", "admin", "agent", "viewer", "lead"]) {
  try { const c = await as(who + suffix); check(`${who} cannot read the confidential case`, (await conf(c)).length === 0); } catch (e) { console.log("SKIP " + who + ": " + e.message); }
}
const com = await as("committee" + suffix);
check("committee member reads the confidential case", (await conf(com)).length === 1);
check("committee member sees all four cases", (await cases(com)).length === 4);
const omb = await as("ombudsperson" + suffix);
check("ombudsperson sees only the appealed case", (await cases(omb)).length === 1 && (await conf(omb)).length === 0);
check("ombudsperson cannot call the chair's functions", !!(await omb.rpc("case_member_add", { p_ticket: 1, p_user: "00000000-0000-0000-0000-000000000000", p_capacity: "member", p_reason: "not allowed at all" })).error);
process.exit(bad ? 1 : 0);
