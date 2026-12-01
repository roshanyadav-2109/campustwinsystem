// Combo demo for the institution overview (LINK-E, 0600-0601) on the combo account Westbridge University
// (scripts/demo-link-combo.mjs first; the LINK-B/C/D demos switch most links on). The overview makes no data of its own:
// it reads each product's summary. This script makes sure one CampusTwin link per product is on for Westbridge's account
// (so every section shows), then prints what the chancellor sees, section by section, through the same summaries.
// Links this script had to switch on are marked updated_by_email = 'demo-link-overview' and only those are removed.
// Sign in as chancellor@westbridge.kv.demo (or vc@westbridge.kv.demo) and open /dashboard/overview to see the screen.
// Usage (repo root):
//   node scripts/demo-link-overview.mjs           switch on what is missing and print the overview
//   node scripts/demo-link-overview.mjs --remove  switch off only the links this script switched on
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
if (!env.SUPABASE_REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 800));
  return JSON.parse(t);
}

const ACC = `(select o.account_id from public.university u join core.organisation o on o.id = u.org_id where u.slug = 'westbridge')`;
// one CampusTwin link per product section (see core.overview_links)
const KEYS = ["campustwin_hr_staff", "campustwin_finance_fees", "desk_campustwin_requests", "campustwin_placement_students", "campustwin_alumni_graduates"];
const KEYLIST = KEYS.map((k) => `'${k}'`).join(", ");
const MARK = "demo-link-overview";

if (process.argv.includes("--remove")) {
  const out = await sql(`delete from core.link_setting where account_id = ${ACC} and link_key in (${KEYLIST}) and updated_by_email = '${MARK}' returning link_key;`);
  console.log(`Switched off ${out.length} link(s) this script had switched on.`);
  process.exit(0);
}

// switch on only what is missing; the account must hold both products (core.link_on checks that too)
const added = await sql(`
insert into core.link_setting (account_id, link_key, enabled, updated_by_email)
select ${ACC}, k, true, '${MARK}' from unnest(array[${KEYLIST}]) k
 where not exists (select 1 from core.link_setting s where s.account_id = ${ACC} and s.link_key = k)
on conflict (account_id, link_key) do nothing
returning link_key;`);
if (added.length) console.log(`Switched on: ${added.map((x) => x.link_key).join(", ")}`);
const off = await sql(`select link_key from core.link_setting where account_id = ${ACC} and link_key in (${KEYLIST}) and not enabled;`);
if (off.length) console.log(`Switched off by the institution (left as they are, so those sections stay hidden): ${off.map((x) => x.link_key).join(", ")}`);

const sections = (await sql(`select core.overview_sections(${ACC}, true) s;`))[0].s;
console.log(`Sections the chancellor sees: ${sections.join(", ")}`);
for (const s of sections) {
  const [row] = await sql(`select core.overview_section(${ACC}, array(select x from core.account_schools(${ACC}) x order by x limit 50), '${s}', true) j;`);
  console.log(`\n${s}: ${JSON.stringify(row.j.data)}`);
}
