// Derives the `used_by` column (all | school | higher_ed | university) for mapping.csv from how the code gates each table:
// dashboard routes that touch the table (directly by name, or through an RPC whose LIVE body names it) and the editions
// those routes are limited to in src/core/shared-routes.ts. Manual overrides at the bottom win.
// Usage: node scripts/schema-split/used-by.mjs <mapping.csv>   (rewrites the file in place with the third column)
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { q } from "./db.mjs";

const file = process.argv[2];
const rows = readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1).map((l) => l.split(","));
const routes = readFileSync("src/core/shared-routes.ts", "utf8").split(/\r?\n/).filter((l) => /href: "/.test(l))
  .map((l) => { const h = l.match(/href: "([^"]+)"/)[1]; const e = l.match(/editions: \[([^\]]*)\]/); return { href: h, ed: e ? e[1].match(/"(\w+)"/g).map((x) => x.slice(1, -1)) : ["school", "college", "university"] }; })
  .sort((a, b) => b.href.length - a.href.length);
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|mjs)$/.test(f)) files.push(p); } })("src/app/dashboard");
const text = Object.fromEntries(files.map((f) => [f, readFileSync(f, "utf8")]));
const routeOf = (f) => { const h = "/" + f.split("\\").join("/").replace(/^src\/app\//, "").replace(/\/[^/]+$/, ""); return routes.find((r) => h === r.href || h.startsWith(r.href + "/")); };

const fns = await q(`select p.proname, p.prosrc from pg_proc p where p.pronamespace='public'::regnamespace`);
const out = ["table,area,used_by,kind"];
const why = {};
for (const [t, area, kind] of rows) {
  const re = new RegExp(`\\b${t}\\b`);
  const rpcs = fns.filter((f) => re.test(f.prosrc)).map((f) => f.proname);
  const eds = new Set(); let hits = 0; const c = { h: 0, s: 0, a: 0 };
  for (const [f, s] of Object.entries(text)) {
    if (!(s.includes(`"${t}"`) || s.includes(`'${t}'`) || rpcs.some((r) => s.includes(`"${r}"`)))) continue;
    const r = routeOf(f); if (!r) continue; hits++; r.ed.forEach((e) => eds.add(e)); if (r.ed.length === 3) c.a++; else if (r.ed.includes("school")) c.s++; else c.h++;
  }
  // Only edition-limited screens count as evidence; shared screens branch on session.school.higherEd inside.
  let u = c.h && !c.s && !c.a ? "higher_ed" : c.s && !c.h && !c.a ? "school" : "all";
  why[t] = `higher-only screens ${c.h}, school-only screens ${c.s}, shared screens ${c.a}`;
  out.push([t, area, u, kind].join(","));
}
// Manual overrides (read from migrations / functions, see mapping.md)
const manual = {
  university: "university", transfer_request: "university", academic_unit: "university",
  talk_category: "higher_ed", talk_flag: "higher_ed", talk_mention: "higher_ed", talk_moderator: "higher_ed", talk_post_edit: "higher_ed", talk_read: "higher_ed",
  talk_reply: "higher_ed", talk_seen: "higher_ed", talk_space: "higher_ed", talk_tag: "higher_ed", talk_thread: "higher_ed", talk_thread_tag: "higher_ed",
  talk_vote: "higher_ed", talk_watch: "higher_ed", fee_letter_request: "higher_ed",
  // CBCS / semester / programme structure: only college and university screens use them; shared screens only branch on higherEd
  course: "higher_ed", course_flag: "higher_ed", course_equivalence: "higher_ed", course_reply: "higher_ed", course_thread: "higher_ed",
  course_vote: "higher_ed", course_ta: "higher_ed", course_registration: "higher_ed", course_result: "higher_ed", programme_course: "higher_ed",
  programme: "higher_ed", semester: "higher_ed", semester_result: "higher_ed", reval_request: "higher_ed", supp_registration: "higher_ed",
  position_title: "higher_ed", staff_position: "higher_ed",
  // Holistic progress card (NEP school report)
  hpc_input: "school", observation: "school",
};
const final = out.map((l, i) => { if (!i) return l; const c = l.split(","); if (manual[c[0]]) c[2] = manual[c[0]]; return c.join(","); });
writeFileSync(file, final.join("\n") + "\n");
writeFileSync(file.replace(/\.csv$/, "-used-by-evidence.json"), JSON.stringify(why, null, 1));
console.log("done");
