// Eternity HR launch check: customer pages must not be indexed; only the product page and careers pages may be.
// Usage: node scripts/check-hr-indexing.mjs <base url> [careers address]      e.g. http://localhost:3400 some-org
// Makes signed-out requests only. Exits 1 on any problem.
const base = (process.argv[2] || "http://localhost:3400").replace(/\/$/, "");
const careers = process.argv[3];
let bad = 0;
const say = (ok, msg) => { if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + msg); };

async function get(path) {
  const res = await fetch(base + path, { redirect: "manual" });
  const html = res.status === 200 ? await res.text() : "";
  const meta = /<meta[^>]+name="robots"[^>]+content="([^"]*)"/i.exec(html)?.[1] ?? null;
  return { status: res.status, meta, header: res.headers.get("x-robots-tag"), location: res.headers.get("location"), html };
}
const noindex = (r) => /noindex/i.test(r.meta ?? "") || /noindex/i.test(r.header ?? "");
const indexable = (r) => r.status === 200 && !noindex(r);

const robots = await get("/robots.txt");
say(robots.status === 200, `/robots.txt answers without sign-in (status ${robots.status})`);
say(/Disallow:\s*\/\s*$/m.test(robots.html) && /Allow:\s*\/careers\//.test(robots.html) && /Allow:\s*\/\$/.test(robots.html),
  "robots.txt closes the site and opens only the root and /careers/");

const home = await get("/");
say(home.status === 200, `product page opens for a signed-out visitor (status ${home.status})`);
say(indexable(home), "product page may be indexed");
say(/Start free trial/.test(home.html) && /Sign in/.test(home.html), "product page has the trial and sign-in links");

for (const p of ["/login", "/signup", "/home", "/payroll", "/employees", "/status", "/console", "/print/payslip/1", "/setup"]) {
  const r = await get(p);
  const closed = r.status >= 300 && r.status < 400 ? /\/login/.test(r.location ?? "") : noindex(r);
  say(closed, `${p} is not indexable (status ${r.status}${r.meta ? `, robots ${r.meta}` : ""})`);
}
if (careers) {
  const r = await get(`/careers/${careers}`);
  say(indexable(r), `/careers/${careers} may be indexed (status ${r.status}${r.meta ? `, robots ${r.meta}` : ""})`);
}
console.log(bad ? `${bad} problem(s)` : "all good");
process.exit(bad ? 1 : 0);
