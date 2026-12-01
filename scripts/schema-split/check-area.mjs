// Verifies one area of the CampusTwin schema split on LIVE. Read-only: the database part runs in a transaction that is
// always rolled back (it installs plpgsql_check only inside that transaction).
//
// Usage (repo root, after `set -a; . ./.env.tokens.local; set +a`):
//   node scripts/schema-split/check-area.mjs <area>                  tables moved, compat views + grants, no public.<moved> left in
//                                                                    functions or cron, every function naming the area's tables compiles
//   node scripts/schema-split/check-area.mjs <area> --without-views  same, with the compat views dropped inside the rolled-back
//                                                                    transaction: shows whether anything in the database still needs them
//   add --code to list every app-code line that still reaches the area through public.<table> (.from("x") without .schema("<area>"))
//
// Compile errors are compared with the baseline that move-area.mjs saved before the move (eternity-plans/schema-split/baseline-<area>.json);
// only NEW errors fail the check (some functions use temporary tables that plpgsql_check cannot see).
// Exit code 0 = all hard checks pass.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readMapping, buildCheckSql, runCheckSql, newErrors, codeUsage, KIT_DIR } from "./split-lib.mjs";


export async function checkArea(area, { withoutViews = false, quiet = false, showCode = false } = {}) {
  const rows = readMapping(area);
  const rep = await runCheckSql(buildCheckSql(area, rows, { withoutViews }));
  const basePath = join(KIT_DIR, `baseline-${area}.json`);
  const base = existsSync(basePath) ? JSON.parse(readFileSync(basePath, "utf8")) : null;
  const fresh = base ? newErrors(base, rep) : rep.compile_errors;
  const hard = {
    missing_in_area: rep.missing_in_area,
    bad_or_missing_compat_views: withoutViews ? [] : rep.bad_or_missing_compat_views,
    functions_still_public_qualified: rep.functions_still_public_qualified,
    cron_still_public_qualified: rep.cron_still_public_qualified,
    new_compile_errors: fresh,
  };
  const warn = {
    unqualified_mentions_without_area_on_search_path: rep.unqualified_mentions_without_area_on_search_path,
    cron_unqualified_mentions_review: rep.cron_unqualified_mentions_review,
    dynamic_sql_review: rep.dynamic_sql_review,
    preexisting_compile_errors: base ? rep.compile_errors.length - fresh.length : "(no baseline file)",
  };
  const code = codeUsage(area, rows.filter((r) => r.kind !== "partition").map((r) => r.table));
  const ok = Object.values(hard).every((v) => !v.length);
  if (!quiet) {
    console.log(`== check ${area}${withoutViews ? " (compat views dropped in a rolled-back transaction)" : ""}: ${rows.length} mapped relations, ${rep.functions_checked} functions compiled`);
    for (const [k, v] of Object.entries(hard)) console.log(`${v.length ? "FAIL" : "ok  "} ${k}: ${v.length ? JSON.stringify(v, null, 1) : 0}`);
    for (const [k, v] of Object.entries(warn)) console.log(`note ${k}: ${Array.isArray(v) ? (v.length ? JSON.stringify(v) : 0) : v}`);
    console.log(`note app code lines still using public.<table> for this area: ${code.length}`);
    if (showCode) code.forEach((l) => console.log("  " + l));
    console.log(ok ? `RESULT ${area}: OK` : `RESULT ${area}: FAILED`);
  }
  return { ok, rep, hard, warn, code };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("schema-split/check-area.mjs")) {
  const area = process.argv[2];
  if (!area) { console.error("usage: check-area.mjs <area> [--without-views] [--code]"); process.exit(2); }
  const r = await checkArea(area, { withoutViews: process.argv.includes("--without-views"), showCode: process.argv.includes("--code") });
  process.exit(r.ok ? 0 : 1);
}
