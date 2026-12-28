// While a new version goes out, some people still get the page of the version before it, whose styling and script files are no
// longer there: a broken page for up to half a minute (seen on live, 28 Dec 2026). So every deploy also carries the files of the
// last three versions. Their names hold a hash of the content, so files of different versions never clash.
// Usage: node scripts/keep-old-static.mjs [keep dir] [assets dir]   (the workflow restores and saves the keep dir)
import fs from "node:fs";
import path from "node:path";
const keep = process.argv[2] ?? ".static-keep", now = path.join(process.argv[3] ?? ".open-next/assets", "_next", "static"), KEEP = 3;
if (!fs.existsSync(now)) { console.error(`no ${now}: build first`); process.exit(1); }
fs.mkdirSync(keep, { recursive: true });
const older = fs.readdirSync(keep).filter((d) => /^\d+$/.test(d)).sort((a, b) => b - a).slice(0, KEEP);
const files = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(dir, path.join(f.parentPath ?? f.path, f.name)));
const mine = files(now);
const saved = path.join(keep, String(Date.now()));
fs.cpSync(now, saved, { recursive: true }); // this version alone, for the deploys after it
let added = 0;
for (const v of older) for (const f of files(path.join(keep, v))) {
  const to = path.join(now, f);
  if (fs.existsSync(to)) continue;
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(keep, v, f), to); added++;
}
for (const d of fs.readdirSync(keep)) if (path.join(keep, d) !== saved && !older.slice(0, KEEP - 1).includes(d)) fs.rmSync(path.join(keep, d), { recursive: true, force: true });
console.log(`this version: ${mine.length} files; kept from ${older.length} older: ${added}`);
