// Eternity HR phase 6, end to end against the LIVE project, on a fictional "Sample —" organisation
// that is removed at the end (also on failure). Checks the public careers page functions through
// the real API: closed to anon, open to the service role, one organisation only, consent, limits.
// Usage: node --env-file=.env.tokens.local --env-file=apps/hr/.env.local scripts/test-hr-recruit-live.mjs
import { createClient } from "@supabase/supabase-js";

const REF = process.env.SUPABASE_REF, TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!REF || !TOKEN || !URL || !ANON || !SERVICE) throw new Error("missing environment");
if (!URL.includes(REF)) throw new Error("apps/hr/.env.local does not point at the live project");

const sql = async (query) => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 400));
  return JSON.parse(t);
};
const ok = (c, m) => { if (!c) throw new Error("FAIL: " + m); console.log("ok  " + m); };

const sub = "sample-e2e-" + Math.random().toString(36).slice(2, 8);
let org;
try {
  const [{ id }] = await sql(`insert into core.organisation (name, kind) values ('Sample — HR careers e2e', 'business') returning id`);
  org = id;
  await sql(`insert into core.subscription (org_id, product_code, status) values ('${org}', 'hr', 'active');
             insert into hr.settings (org_id, brand_name, sub_address) values ('${org}', 'Sample Careers', '${sub}');
             insert into hr.opening (org_id, title, description, status) values ('${org}', 'Sample lecturer', 'Teach.', 'open');`);
  const [{ oid }] = await sql(`select id as oid from hr.opening where org_id = '${org}'`);

  const anon = createClient(URL, ANON, { db: { schema: "hr" }, auth: { persistSession: false } });
  const svc = createClient(URL, SERVICE, { db: { schema: "hr" }, auth: { persistSession: false } });

  const a = await anon.rpc("public_careers", { p_sub: sub });
  ok(!!a.error, "anon cannot call public_careers");
  const a2 = await anon.from("opening").select("id").eq("org_id", org);
  ok(!a2.data?.length, "anon cannot read openings");

  const c = await svc.rpc("public_careers", { p_sub: sub });
  ok(c.data?.name === "Sample Careers" && c.data.openings.length === 1, "careers page lists the open post");
  ok(!JSON.stringify(c.data).includes("applicant"), "careers page carries no candidate data");

  const base = [sub, oid, "Sample Person", "sample.person@example.org", "9000000000", null, 3, "MSc", null];
  const call = (consent, ip, key = null) => svc.rpc("public_apply", {
    p_sub: sub, p_opening: oid, p_name: "Sample Person", p_email: "sample.person@example.org", p_phone: "9000000000", p_employer: null, p_exp: 3, p_qual: "MSc",
    p_cover: null, p_consent: consent, p_ip: ip, p_resume_key: key, p_resume_type: key ? "application/pdf" : null, p_resume_size: key ? 1000 : null, p_trap: null,
  });
  void base;
  ok((await call(false, "203.0.113.5")).data?.error, "no consent, no application");
  const good = await call(true, "203.0.113.5");
  ok(good.data?.ok === true, "application accepted with consent");
  ok((await call(true, "203.0.113.6")).data?.error, "second application for the same post refused");
  const rows = await sql(`select (select count(*) from hr.application where org_id='${org}')::int as apps, (select count(*) from hr.applicant where org_id='${org}')::int as people,
                                 (select consent_at is not null from hr.applicant where org_id='${org}' limit 1) as consented`);
  ok(rows[0].apps === 1 && rows[0].people === 1 && rows[0].consented, "one candidate stored with consent recorded");
  ok((await call(true, "203.0.113.7", "hr/other-org/recruit/x.pdf")).data?.error, "a resume key outside the organisation is refused");
  const other = await svc.rpc("public_careers", { p_sub: "no-such-" + sub });
  ok(other.data === null, "an unknown address shows nothing");

  const purged = await sql(`update hr.application set stage='rejected', stage_changed_at = now() - interval '2 years' where org_id='${org}';
                            select hr._purge_org('${org}') as n`);
  ok(purged[0].n >= 1, "an expired rejected candidate is purged");
  const left = await sql(`select (select count(*) from hr.applicant where org_id='${org}')::int as people`);
  ok(left[0].people === 0, "the candidate record is gone");
  console.log("LIVE_RECRUIT_E2E_PASSED");
} finally {
  if (org) await sql(`delete from core.organisation where id = '${org}'`).catch((e) => console.error("cleanup failed", e.message));
}
