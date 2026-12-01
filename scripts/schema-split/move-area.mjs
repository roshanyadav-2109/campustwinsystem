// Moves one CampusTwin area's tables out of public into its area schema on LIVE, the same way every time.
//
// Usage (repo root, after `set -a; . ./.env.tokens.local; set +a`):
//   node scripts/schema-split/move-area.mjs <area> --dry     build the SQL from the LIVE state, run it + the full check in ONE
//                                                            transaction that is rolled back, print the report (changes nothing)
//   node scripts/schema-split/move-area.mjs <area> --apply   the same, then (only if the dry run is clean) apply it for real,
//                                                            write supabase/migrations/05xx_schema_<area>.sql, run check-area
// Migration numbers are fixed per area: talk 0531, audit 0532, comms 0533, ops 0534, fees 0535, exam 0536, acad 0537.
// Stale lock (a run was hard-killed): read $TEMP/schema-db.lock/owner.txt, make sure that pid is gone, then delete the folder.
// Note: a dry run holds exclusive locks on the area's tables for its duration (about a minute).
// Optional: --allow-new-errors (apply even if the dry run shows new compile errors; never use without reading them).
//
// What the generated SQL does, in one transaction:
//   1. alter table/view public.X set schema <area>   for every mapped relation of the area still in public (partitions too;
//      indexes, constraints, owned sequences, triggers, RLS policies and grants travel with the table)
//   2. create or replace every function (all app schemas) whose LIVE body names a moved table:
//        public.X -> <area>.X  (word boundary; a call of a same-named function, public.x(...), is left alone)
//        if it also names a moved table without a schema and has a non-empty search_path, <area> is added to that search_path
//   3. cron jobs whose command says public.X are rewritten the same way (cron.alter_job)
//   4. compatibility views public.X = select * from <area>.X with (security_invoker = true): the caller's RLS applies;
//      exactly the table's grants (table and column level) are copied; default privileges of public are revoked first
//   5. notify pgrst to reload
// Also written: eternity-plans/schema-split/kit-before-<area>/ (reversal kit), reverse-<area>.sql (undo script),
// baseline-<area>.json (compile errors that existed before the move, so check-area only fails on new ones).
//
// The whole run holds the shared DB lock $TEMP/schema-db.lock (the same folder the shell recipe
// `until mkdir "$TEMP/schema-db.lock" 2>/dev/null; do sleep 20; done` uses), so area agents never move at the same time.
import { readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { q, qRaw, sqlLit } from "./db.mjs";
import { readMapping, reAlt, withDbLock, buildCheckSql, runCheckSql, newErrors, SCAN_SCHEMAS, KIT_DIR, REPO, HERE } from "./split-lib.mjs";
import { checkArea } from "./check-area.mjs";

const area = process.argv[2];
const mode = process.argv.includes("--apply") ? "apply" : process.argv.includes("--dry") ? "dry" : null;
const allowNew = process.argv.includes("--allow-new-errors");
if (!area || !mode) { console.error("usage: move-area.mjs <area> --dry | --apply [--allow-new-errors]"); process.exit(2); }
const ident = (s) => (/^[a-z_][a-z0-9_]*$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`);

/** Rewrites one function definition (pg_get_functiondef text). Returns the new text (same text = untouched). */
export function rewriteDef(def, area, names, fnNames, { addSearchPath }) {
  const alt = reAlt(names);
  const qre = new RegExp(`\\bpublic\\.("?)(${alt})\\1(?![\\w$])`, "gi");
  let out = def.replace(qre, (m, quote, name, off, all) => {
    if (fnNames.has(name.toLowerCase())) {
      const after = all.slice(off + m.length);
      const before = all.slice(Math.max(0, off - 30), off);
      if (/^\s*\(/.test(after) && !/(into|from|join|update|table|references|only)\s*$/i.test(before)) return m; // a call of public.x(...)
    }
    return `${area}.${quote}${name}${quote}`;
  });
  if (addSearchPath) {
    out = out.replace(/^ SET search_path TO (.+)$/m, (line, list) => {
      const items = list.split(/,\s*/);
      if (items.length === 1 && items[0] === "''") return line;
      if (items.some((x) => x.replace(/'/g, "") === area)) return line;
      const at = items.findIndex((x) => x.replace(/'/g, "") === "public");
      const pt = items.findIndex((x) => x.replace(/'/g, "") === "pg_temp");
      // the area goes BEFORE public: unqualified names must reach the moved table, not the public compat view
      // (row types differ: a function taking <area>.x would not accept a public.x view row)
      const pos = at >= 0 ? at : pt >= 0 ? pt : items.length;
      items.splice(pos, 0, `'${area}'`);
      return ` SET search_path TO ${items.join(", ")}`;
    });
  }
  return out;
}

async function build() {
  const rows = readMapping(area);
  const nameList = rows.map((r) => r.table);
  const where = await q(`select c.relname, n.nspname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', ${sqlLit(area)}) and c.relname in (${nameList.map(sqlLit).join(",")}) and c.relkind in ('r','p','v','m')`);
  const inArea = new Set(where.filter((w) => w.nspname === area).map((w) => w.relname));
  const inPublic = new Map(where.filter((w) => w.nspname === "public").map((w) => [w.relname, w.relkind]));
  const toMove = rows.filter((r) => !inArea.has(r.table) && inPublic.has(r.table));
  const notFound = rows.filter((r) => !inArea.has(r.table) && !inPublic.has(r.table)).map((r) => r.table);
  if (notFound.length) console.log(`note: mapped but not in the database (skipped): ${notFound.join(", ")}`);
  if (!toMove.length) return null;
  const moved = toMove.map((r) => r.table);
  const alt = reAlt(moved);

  // grants to copy onto the compatibility views (table level + column level), owner excluded
  const acl = await q(`select c.relname, a.grantee::regrole::text grantee, a.privilege_type priv
    from pg_class c, aclexplode(c.relacl) a where c.relnamespace = 'public'::regnamespace and c.relname in (${moved.map(sqlLit).join(",")}) and a.grantee <> c.relowner`);
  const colAcl = await q(`select c.relname, at.attname, a.grantee::regrole::text grantee, a.privilege_type priv
    from pg_class c join pg_attribute at on at.attrelid = c.oid, aclexplode(at.attacl) a
    where c.relnamespace = 'public'::regnamespace and c.relname in (${moved.map(sqlLit).join(",")}) and at.attacl is not null`);
  const fnNames = new Set((await q(`select distinct lower(proname) p from pg_proc where proname in (${moved.map(sqlLit).join(",")})`)).map((r) => r.p));

  // search_path = pg_catalog so pg_get_functiondef schema-qualifies argument/return row types (e.g. RETURNS public.test_attempt);
  // otherwise they print bare, the rewrite cannot move them and the recreate fails once the table has left public.
  const fns = await q(`begin; set local search_path to pg_catalog; select p.oid::regprocedure::text sig, pg_get_functiondef(p.oid) def, coalesce(array_to_string(p.proconfig, '|'), '') cfg
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
    where n.nspname in (${SCAN_SCHEMAS.map(sqlLit).join(",")}) and p.prokind in ('f','p') and l.lanname in ('plpgsql','sql')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and p.prosrc ~* ${sqlLit(`\\m(${alt})\\M`)}; commit;`);
  const unq = new RegExp(`(^|[^.\\w"$])(${alt})(?![\\w$])`, "i");
  const changed = [], noPath = [];
  for (const f of fns) {
    const body = f.def;
    const addSearchPath = unq.test(body.replace(new RegExp(`\\bpublic\\.("?)(${alt})\\1(?![\\w$])`, "gi"), ""));
    const nd = rewriteDef(body, area, moved, fnNames, { addSearchPath });
    if (addSearchPath && !f.cfg) noPath.push(f.sig);
    if (nd !== body) changed.push({ sig: f.sig, old: body, def: nd });
  }
  const cron = await q(`select jobid, jobname, command from cron.job where command ~* ${sqlLit(`\\mpublic\\.(${alt})\\M`)}`);
  const cronNew = cron.map((j) => ({ ...j, newCommand: j.command.replace(new RegExp(`\\bpublic\\.(${alt})(?![\\w$])`, "gi"), `${area}.$1`) }));

  const L = [];
  L.push(`-- Schema split: move the ${area} area out of public (generated by scripts/schema-split/move-area.mjs from the LIVE state at ${new Date().toISOString()}).`);
  L.push(`-- ${moved.length} relations moved, ${changed.length} functions rewritten, ${cronNew.length} cron jobs rewritten, compatibility views public.<table> left in place.`);
  L.push(`-- Mapping: scripts/schema-split/mapping.csv. Check: node scripts/schema-split/check-area.mjs ${area}`);
  L.push(`create schema if not exists ${area};`, "");
  L.push("-- 1. move");
  for (const r of toMove) {
    const kind = inPublic.get(r.table);
    L.push(`alter ${kind === "v" ? "view" : kind === "m" ? "materialized view" : "table"} public.${ident(r.table)} set schema ${area};`);
  }
  L.push("", "-- 2. functions that name the moved tables, rewritten from their LIVE definitions");
  for (const c of changed) L.push(`-- ${c.sig}`, c.def.trimEnd() + ";", "");
  if (cronNew.length) {
    L.push("-- 3. cron jobs");
    for (const j of cronNew) L.push(`select cron.alter_job((select jobid from cron.job where jobname = ${sqlLit(j.jobname)}), command := ${sqlLit(j.newCommand)});`);
    L.push("");
  }
  L.push("-- 4. compatibility views (the caller's row security applies; same grants as the table)");
  for (const r of toMove) {
    if (r.kind === "partition") continue;
    const t = ident(r.table);
    L.push(`create view public.${t} with (security_invoker = true) as select * from ${area}.${t};`);
    L.push(`revoke all on public.${t} from anon, authenticated, service_role;`);
    const g = {};
    for (const a of acl.filter((x) => x.relname === r.table)) (g[a.grantee] ||= []).push(a.priv);
    for (const [who, privs] of Object.entries(g)) L.push(`grant ${privs.join(", ").toLowerCase()} on public.${t} to ${who};`);
    const cg = {};
    for (const a of colAcl.filter((x) => x.relname === r.table)) (cg[`${a.grantee}|${a.priv}`] ||= []).push(ident(a.attname));
    for (const [k, cols] of Object.entries(cg)) { const [who, priv] = k.split("|"); L.push(`grant ${priv.toLowerCase()} (${cols.join(", ")}) on public.${t} to ${who};`); }
    L.push(`comment on view public.${t} is ${sqlLit(`Compatibility view (schema split): the table is ${area}.${r.table}. Use .schema("${area}") / ${area}.${r.table}.`)};`);
  }
  const body = L.join("\n") + "\n";

  // undo script: drop views, move back, restore old function bodies and cron commands
  const U = [`-- Undo the ${area} schema split move (generated with the move). Run as one transaction.`, "begin;"];
  for (const r of toMove) if (r.kind !== "partition") U.push(`drop view if exists public.${ident(r.table)};`);
  for (const r of toMove) { const kind = inPublic.get(r.table); U.push(`alter ${kind === "v" ? "view" : "table"} ${area}.${ident(r.table)} set schema public;`); }
  for (const c of changed) U.push(c.old.trimEnd() + ";");
  for (const j of cronNew) U.push(`select cron.alter_job((select jobid from cron.job where jobname = ${sqlLit(j.jobname)}), command := ${sqlLit(j.command)});`);
  U.push("commit;", "notify pgrst, 'reload schema';");

  return { rows, toMove, moved, changed, cronNew, noPath, body, undo: U.join("\n") + "\n" };
}

// Each area has its own number (agreed order); the file must not exist yet.
const AREA_NUMBER = { talk: "0531", audit: "0532", comms: "0533", ops: "0534", fees: "0535", exam: "0536", acad: "0537" };
function nextMigrationNumber() {
  const num = AREA_NUMBER[area];
  const taken = readdirSync(join(REPO, "supabase", "migrations")).filter((f) => f.startsWith(num + "_"));
  if (!taken.length) return num;
throw new Error(`migration number ${num} is already used: ${taken.join(", ")}`);
}

await withDbLock(`move-area ${area} ${mode}`, async () => {
  const b = await build();
  if (!b) { console.log(`${area}: nothing left in public to move (already moved). Running the check.`); await checkArea(area); return; }
  console.log(`${area}: ${b.moved.length} relations to move, ${b.changed.length} functions to rewrite, ${b.cronNew.length} cron jobs`);
  if (b.noPath.length) console.log(`note: these name a moved table without a schema and have NO search_path set (they keep working through the compat view only): ${b.noPath.join(", ")}`);
  mkdirSync(KIT_DIR, { recursive: true });
  const draft = join(KIT_DIR, `draft-${area}.sql`);
  writeFileSync(draft, b.body);

  // baseline (before) and dry run (after), both rolled back
  const before = await runCheckSql(buildCheckSql(area, b.rows));
  writeFileSync(join(KIT_DIR, `baseline-${area}.json`), JSON.stringify(before, null, 1));
  const after = await runCheckSql(buildCheckSql(area, b.rows, { prefixSql: b.body }));
  const fresh = newErrors(before, after);
  console.log(`dry run: ${after.functions_checked} functions compiled; new compile errors: ${fresh.length}`);
  for (const k of ["missing_in_area", "bad_or_missing_compat_views", "functions_still_public_qualified", "cron_still_public_qualified"])
    console.log(`  ${after[k].length ? "FAIL" : "ok  "} ${k}: ${after[k].length ? JSON.stringify(after[k]) : 0}`);
  for (const k of ["unqualified_mentions_without_area_on_search_path", "dynamic_sql_review"]) console.log(`  note ${k}: ${JSON.stringify(after[k])}`);
  if (fresh.length) console.log(JSON.stringify(fresh, null, 1));
  const hardFail = fresh.length && !allowNew || ["missing_in_area", "bad_or_missing_compat_views", "functions_still_public_qualified", "cron_still_public_qualified"].some((k) => after[k].length);
  console.log(`draft SQL: ${draft}`);
  if (mode === "dry") { console.log(hardFail ? "DRY RUN: problems above, fix before --apply" : "DRY RUN OK (rolled back)"); return; }
  if (hardFail) { console.log("NOT APPLIED: the dry run has problems (see above)."); process.exitCode = 1; return; }

  // reversal kit, then apply
  const kit = spawnSync(process.execPath, [join(HERE, "save-kit.mjs"), KIT_DIR, `before-${area}`], { stdio: "inherit" });
  if (kit.status !== 0) throw new Error("could not save the reversal kit; not applying");
  writeFileSync(join(KIT_DIR, `reverse-${area}.sql`), b.undo);
  const size0 = (await q(`select pg_size_pretty(pg_database_size(current_database())) s`))[0].s;
  const r = await qRaw(`begin;\n${b.body}\ncommit;`);
  if (!r.ok) { console.error(`APPLY FAILED (nothing committed): ${r.text.slice(0, 3000)}`); process.exitCode = 1; return; }
  await qRaw(`notify pgrst, 'reload schema';`);
  const num = nextMigrationNumber();
  const file = join(REPO, "supabase", "migrations", `${num}_schema_${area}.sql`);
  writeFileSync(file, `${b.body}\nnotify pgrst, 'reload schema';\n`);
  const size1 = (await q(`select pg_size_pretty(pg_database_size(current_database())) s`))[0].s;
  console.log(`APPLIED to LIVE. Migration written: ${file}. DB size ${size0} -> ${size1}. Undo: ${join(KIT_DIR, `reverse-${area}.sql`)}`);
  const chk = await checkArea(area);
  if (!chk.ok) process.exitCode = 1;
});
