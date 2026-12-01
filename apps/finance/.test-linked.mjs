// Real-session check of Linked postings (LINK-C, 0580-0585) against the LIVE Finance demo trust on the Westbridge combo
// account (run scripts/demo-link-combo.mjs and scripts/demo-link-money.mjs first). Read-only: every call is a read, or a
// change the role must be refused.
// Usage (repo root):  node apps/finance/.test-linked.mjs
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
const svc = createClient(`https://${REF}.supabase.co`, keys.find((k) => k.name === "service_role").api_key, { db: { schema: "fin" }, auth: { persistSession: false } });
const { data: site } = await svc.from("demo_site").select("org_id").single();
const org = site.org_id;

const head = await as("head"), viewer = await as("viewer"), cashier = await as("cashier"), accountant = await as("accountant");
const { data: ov, error: e1 } = await head.rpc("link_overview", { p_org: org });
check(!e1 && ov && ov.can_manage === true, `head: overview, can manage ${e1?.message ?? ""}`);
check(ov?.links?.filter((l) => l.on).length === 4, "head: the four money links are on for Westbridge");
check(ov?.books?.length === 2, "head: two sets of books in the institution (trust + sister school)");
check(ov?.sources?.every((s) => s.books === org), "head: every campus and the HR demo post into the trust");
check((ov?.waiting ?? []).some((w) => w.link === "hr_finance_payroll"), "head: the salary payment waits for an approver");
const { data: map } = await head.rpc("link_map_keys", { p_org: org, p_link: "campustwin_finance_fees" });
check((map ?? []).some((k) => k.key.startsWith("head:") && k.default_name?.startsWith("4100")), "head: fee heads to map, default 4100 Fee income");
const { data: pmap } = await head.rpc("link_map_keys", { p_org: org, p_link: "hr_finance_payroll" });
check((pmap ?? []).some((k) => k.key === "payable:PF_EE"), "head: HR components to map");
const { data: rec } = await head.rpc("link_fee_recon", { p_org: org, p_from: "2026-09-01", p_to: "2026-12-31" });
check(rec && Array.isArray(rec.days) && rec.campuses.length === 3, "head: fee reconciliation for the three campuses");
const { data: assets } = await accountant.rpc("link_assets", { p_org: org });
check(Array.isArray(assets) && assets.length >= 1 && assets[0].ops?.location !== undefined, "accountant: assets from Operations with their location");
const { data: posts } = await viewer.rpc("link_postings", { p_org: org, p_link: null, p_limit: 5, p_offset: 0 });
check(Array.isArray(posts) && posts.length === 5, "viewer: sees the postings");
const { data: vov } = await viewer.rpc("link_overview", { p_org: org });
check(vov && vov.can_manage === false, "viewer: overview without management");
const { data: m2 } = await viewer.rpc("link_map_set", { p_org: org, p_link: "campustwin_finance_fees", p_key: "kind:other", p_account: null, p_cost_centre: null, p_tax: 5 });
check(typeof m2 === "string" && m2.length > 0, "viewer: cannot change the posting map");
const { data: r2 } = await viewer.rpc("link_route_set", { p_org: org, p_source_ref: ov?.sources?.[0]?.ref ?? "school:1" });
check(typeof r2 === "string" && r2.length > 0, "viewer: cannot move a campus to other books");
const { error: bf } = await viewer.rpc("link_fee_backfill", { p_org: org, p_from: "2026-11-01" });
check(!!bf, "viewer: cannot bring in existing records");
const { data: cov } = await cashier.rpc("link_overview", { p_org: org });
check(cov === null || cov?.can_manage === false, "cashier: no management");
// the internal posting path is not callable from the API
const { error: lp } = await head.rpc("link_post", { p_event: null, p_org: org, p_link: "x", p_source_kind: "x", p_source_id: "x", p_part: "x", p_measure: "x", p_signed: 0, p_doc: {} });
check(!!lp, "head: fin.link_post is not reachable from the API");
console.log(bad ? `${bad} FAILED` : "all ok");
process.exit(bad ? 1 : 0);
