// The feature catalogue (migration 1181) against the real pages: every page it names must exist, and every menu page must be in it
// or in KEEP below (pages that must never be switched off). Run: node scripts/check-features.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
const cat = {}; let p = "";
for (const l of readFileSync("supabase/migrations/1181_feature_switches.sql", "utf8").split("$cat$")[1].split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
  if (l[0] === "#") { cat[(p = l.slice(1))] = []; continue; }
  const [key, , pages = ""] = l.split("|"); for (const x of pages.split(",").filter(Boolean)) cat[p].push([key, x]);
}
// pages added by later migrations: one comment line each, "-- catalogue: <product>|<key>|<name>|<pages>"
for (const f of readdirSync("supabase/migrations").filter((x) => x > "1182" && x.endsWith(".sql")))
  for (const m of readFileSync(join("supabase/migrations", f), "utf8").matchAll(/^-- catalogue: (\w+)\|([^|\r\n]+)\|[^|\r\n]*\|(\S+)/gm)) for (const x of m[3].split(",")) cat[m[1]].push([m[2], x]);
const KEEP = {
  campustwin: /^\/dashboard(|\/(twin|activity|notifications|search|overview|it.*|settings(|\/(institution|programmes|positions|exam-areas|attendance-rules|evaluation|classes|teachers|exams|access|files|student-menu|sign-in|official-email|close-institution|admin|access-log|support|parent-codes))))$/,
  hr: /^\/(home|approvals|profile|help|status|opening|organisation|notifications.*|chat\/settings|settings(|\/(branding|locations|group|roles|admins|access-log|data-protection|campuses|billing))|it.*|console.*|devices)$/,
  finance: /^\/(home|fees|approvals|audit|opening|upgrade|devices|it.*|console.*|settings(|\/(details|branding|roles|approvals|admins|billing|campuses|currency)))$/,
  ops: /^\/(home|requests|university|units|people|audit|devices|it.*|settings(|\/(campuses|admins)))$/,
  desk: /^\/(home|it.*|console|audit|settings(|\/(types|teams|roles|admins|branding|billing|campuses|access-log)))$/,
  placement: /^\/(home|devices|console|it.*|s\/(consent|notifications)|office\/(notifications|privacy|settings)|settings\/(team|audit|access-log|billing))$/,
  alumni: /^\/(home|devices|console|it.*|notifications|privacy|profile.*|office\/(privacy|settings)|settings\/(team|audit|access-log|billing))$/,
  admissions: /^\/(home|devices|ai.*|setup\/(programmes|sources|form)|settings\/institution)$/,
};
const dirs = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()) : []);
const has = (root, segs) => {           // a folder path, looking through (groups) and [ids]
  if (!segs.length) return existsSync(root);
  return dirs(root).some((d) => (d.name === segs[0] && has(join(root, d.name), segs.slice(1))) || (/^\(/.test(d.name) && has(join(root, d.name), segs)) || (/^\[/.test(d.name) && segs[0] === "#" && has(join(root, d.name), segs.slice(1))));
};
const covers = (c, h) => (c[0] === "=" ? h === c.slice(1) : c.endsWith("/#") ? false : h === c || h.startsWith(c + "/"));
let bad = 0;
for (const [prod, list] of Object.entries(cat)) {
  const root = prod === "campustwin" ? "src/app" : `apps/${prod}/src/app`, seen = new Map();
  for (const [key, x] of list) {
    if (!has(root, x.replace("=", "").split("/").filter(Boolean))) { console.log(prod, key, "no such page:", x); bad++; }
    if (seen.has(x)) { console.log(prod, "named twice:", x, seen.get(x), key); bad++; } seen.set(x, key);
  }
  const files = prod === "campustwin" ? ["src/core/shared-routes.ts", "src/lib/nav-facilities.ts", "src/lib/nav-linkd.ts", ...["school", "college", "university"].map((e) => `src/editions/${e}/index.ts`)]
    : readdirSync(`apps/${prod}/src/lib`).filter((f) => /^nav.*\.ts$/.test(f)).map((f) => `apps/${prod}/src/lib/${f}`);
  const hrefs = new Set(files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/(?:href: |one\("[a-z-]+", )"(\/[^"]*)"/g)].map((m) => m[1])));
  for (const h of hrefs) if (!KEEP[prod].test(h) && !list.some(([, x]) => covers(x, h))) { console.log(prod, "menu page without a switch:", h); bad++; }
}
console.log(bad ? `${bad} to fix` : "catalogue and pages agree"); process.exit(bad ? 1 : 0);
