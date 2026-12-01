// Contract test for package E's open API: every endpoint the spec promises is routed by alum.api_call, and nothing private is offered.
// Usage (repo root or here): node apps/alumni/.test-e.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const spec = readFileSync(join(here, "src/lib/api-spec.ts"), "utf8");
const sql = readFileSync(join(here, "../../supabase/migrations/0372_alum_api_privacy.sql"), "utf8");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };

const paths = [...spec.matchAll(/path: "(\/[^"]*)"/g)].map((m) => m[1]);
if (paths.length < 5) fail("spec lists too few endpoints");
for (const p of paths) {
  const first = p.split("/")[1];
  if (!new RegExp(`v_p1 = '${first}'`).test(sql)) fail(`api_call has no route for ${p}`);
}
for (const s of [...spec.matchAll(/code: "([a-z]+:[a-z]+)"/g)].map((m) => m[1])) {
  if (!sql.includes(`'${s}'`)) fail(`scope ${s} is in the spec but not in the database`);
}
for (const e of [...spec.matchAll(/code: "([a-z]+\.[a-z]+)"/g)].map((m) => m[1])) {
  if (!sql.includes(`'${e}'`)) fail(`event ${e} is in the spec but not in the database`);
}
// nothing private in what members/events/giving return
const members = sql.slice(sql.indexOf("elsif v_p1 = 'members'"), sql.indexOf("elsif v_p1 = 'events'"));
for (const bad of ["email", "phone", "company", "roll_number", "city", "linkedin", "bio", "donor_pan", "donor_name"]) {
  if (new RegExp(`\bm\.${bad}`).test(members)) fail(`members route exposes ${bad}`);
}
const giving = sql.slice(sql.indexOf("elsif v_p1 = 'giving'"), sql.indexOf("exception when others then\n    return alum._api_err(500"));
for (const bad of ["donor_pan", "donor_email", "donor_address", "'donor_name'"]) if (giving.includes(bad)) fail(`giving route exposes ${bad}`);
console.log(`OK: ${paths.length} endpoints routed, scopes and events match, no private fields offered`);
