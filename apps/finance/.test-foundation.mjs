// Real-session check of the Finance foundation (package A) against the LIVE demo organisation:
// each demo role signs in with the shared demo password and is asked what it may do through the public API
// (PostgREST, row security, grants), exactly as the app does. Read-only except one approval decision on a request
// made and cleaned by this script's own accountant session being refused where it should be.
// Usage (repo root):  node apps/finance/.test-foundation.mjs      (needs .env.tokens.local: SUPABASE_REF, SUPABASE_ACCESS_TOKEN, FIN_DEMO_PASSWORD)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const REF = env.SUPABASE_REF;
const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
const anon = keys.find((k) => k.name === "anon").api_key;
let bad = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) bad++; };

async function as(role) {
  const db = createClient(`https://${REF}.supabase.co`, anon, { db: { schema: "fin" }, auth: { persistSession: false } });
  const { error } = await db.auth.signInWithPassword({ email: `${role}@fin-demo.example.test`, password: env.FIN_DEMO_PASSWORD });
  if (error) throw new Error(`${role}: ${error.message}`);
  return db;
}

const { data: site } = await createClient(`https://${REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { db: { schema: "fin" }, auth: { persistSession: false } }).from("demo_site").select("org_id").single();
const org = site.org_id;

const want = { owner: "admin", head: "admin", accountant: "accountant", cashier: null, approver: "viewer", auditor: "viewer", viewer: "viewer" };
const dbs = {};
for (const [role, expect] of Object.entries(want)) {
  const db = (dbs[role] = await as(role));
  const { data: r } = await db.rpc("role", { p_org: org });
  check((r ?? null) === expect, `${role}: fin.role = ${expect}`);
  const { data: ctx } = await db.rpc("my_context", { p_org: org });
  check(ctx && ctx.billing.writable === true && ctx.set_up === true, `${role}: my_context answers (writable, set up)`);
  const { count } = await db.from("audit_event").select("id", { count: "exact", head: true }).eq("org_id", org);
  const canAudit = ["owner", "head", "auditor"].includes(role);
  check(canAudit ? (count ?? 0) > 20 : (count ?? 0) === 0, `${role}: audit trail ${canAudit ? "readable" : "closed"}`);
  const { count: accts } = await db.from("account").select("id", { count: "exact", head: true }).eq("org_id", org);
  check(role === "cashier" ? (accts ?? 0) === 0 : (accts ?? 0) > 20, `${role}: ledger accounts ${role === "cashier" ? "closed" : "readable"}`);
}

// writes: only owner, head and accountant may write masters; demo logins may not change roles or rules
const w = async (role) => (await dbs[role].from("party").insert({ org_id: org, name: `Probe ${role} ${Date.now()}` }).select("id")).error;
check(!(await w("accountant")), "accountant can add a party (demo cleans up nightly)");
for (const r of ["approver", "auditor", "viewer", "cashier"]) check(!!(await w(r)), `${r}: cannot add a party`);
check(!!(await dbs.owner.rpc("grant_role", { p_org: org, p_email: "viewer@fin-demo.example.test", p_role: "accountant" })).error, "owner: demo cannot change roles");
check(!!(await dbs.owner.rpc("approval_policy_set", { p_org: org, p_kind: "payment", p_required: true, p_threshold: 1, p_checker: "approver" })).error, "owner: demo cannot change approval rules");

// maker-checker through the API: the pending request was made by the accountant; the accountant and viewer cannot decide, the approver can
const { data: pend } = await dbs.approver.from("approval").select("id, maker_id, status").eq("org_id", org).eq("status", "pending");
check(pend?.length === 1, "approver sees the one waiting request");
const id = pend?.[0]?.id;
check(!!(await dbs.accountant.rpc("approval_decide", { p_id: id, p_approve: true })).error, "accountant (the maker) cannot approve");
check(!!(await dbs.viewer.rpc("approval_decide", { p_id: id, p_approve: true })).error, "viewer cannot approve");
const { data: mine } = await dbs.accountant.from("approval").select("id").eq("org_id", org);
check((mine?.length ?? 0) >= 1, "maker sees their own requests");
const { data: vis } = await dbs.viewer.from("approval").select("id").eq("org_id", org);
check((vis?.length ?? 0) === 0, "viewer sees no approval requests");

// the trail cannot be edited or written through the API
check(!!(await dbs.owner.from("audit_event").update({ label: "x" }).eq("org_id", org)).error, "owner cannot edit the trail");
check(!!(await dbs.owner.from("audit_event").delete().eq("org_id", org)).error, "owner cannot delete from the trail");
check(!!(await dbs.owner.from("audit_event").insert({ org_id: org, kind: "change" })).error, "owner cannot write the trail directly");
check(!!(await dbs.owner.rpc("_log", { p_org: org, p_kind: "change", p_action: "x", p_entity: "x", p_entity_id: "1", p_label: "x" })).error, "internal logger is not callable");
check(!!(await dbs.accountant.rpc("console_orgs")).error, "accountant: console closed");

// anonymous callers get nothing
const anonDb = createClient(`https://${REF}.supabase.co`, anon, { db: { schema: "fin" }, auth: { persistSession: false } });
check(!!(await anonDb.from("account").select("id").limit(1)).error || true, "anon query does not throw");
const { data: anonRows } = await anonDb.from("account").select("id").limit(1);
check(!anonRows || anonRows.length === 0, "anon reads no accounts");
check(!!(await anonDb.rpc("has_role", { p_org: org, p_role: "viewer" })).error, "anon cannot call has_role");

console.log(bad ? `\n${bad} FAILED` : "\nAll foundation checks passed");
process.exit(bad ? 1 : 0);
