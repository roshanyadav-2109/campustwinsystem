// Shared pieces of the CampusTwin schema split (move-area.mjs, check-area.mjs).
import { readFileSync, readdirSync, statSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { q, qRaw, sqlLit } from "./db.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(HERE, "..", "..");
export const AREAS = ["acad", "exam", "fees", "ops", "talk", "comms", "audit"];
// Every schema whose functions may name CampusTwin tables. Functions here are scanned and rewritten.
export const SCAN_SCHEMAS = ["public", "app", "core", "hr", "fin", "desk", "alum", "plc", ...AREAS];
export const KIT_DIR = process.env.SPLIT_KIT_DIR || "D:/Users/singh/downloads/eternity-plans/schema-split";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Rows of mapping.csv for one area: { table, area, used_by, kind } (kind: table | partitioned | partition | view). */
export function readMapping(area) {
  const lines = readFileSync(join(HERE, "mapping.csv"), "utf8").trim().split(/\r?\n/);
  const head = lines[0].split(",");
  const rows = lines.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [head[i], v])));
  if (!area) return rows;
  if (!AREAS.includes(area)) throw new Error(`unknown area ${area}; one of ${AREAS.join(", ")}`);
  return rows.filter((r) => r.area === area);
}

export const reAlt = (names) => [...names].sort((a, b) => b.length - a.length).join("|");

/** Cross-process DB lock shared by every area agent (same folder as the shell `mkdir "$TEMP/schema-db.lock"`). */
export async function withDbLock(label, fn) {
  const dir = join(process.env.TEMP || process.env.TMP || "/tmp", "schema-db.lock");
  for (;;) {
    try { mkdirSync(dir); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let who = ""; try { who = readFileSync(join(dir, "owner.txt"), "utf8"); } catch {}
      console.error(`[lock] ${dir} is held (${who.trim() || "unknown"}); waiting 20 s ...`);
      await sleep(20000);
    }
  }
  writeFileSync(join(dir, "owner.txt"), `${label} pid ${process.pid} since ${new Date().toISOString()}\n`);
  const release = () => { try { rmSync(dir, { recursive: true, force: true }); } catch {} };
  const onSig = () => { release(); process.exit(130); };
  process.once("SIGINT", onSig); process.once("SIGTERM", onSig);
  try { return await fn(); } finally { release(); process.off("SIGINT", onSig); process.off("SIGTERM", onSig); }
}

/**
 * The database-side check for an area, as SQL that always ends in an error carrying a JSON report
 * ("SPLITCHECK {...}"), so it runs inside a transaction that is rolled back no matter what.
 * prefixSql runs first in the same transaction (the migration body for a dry run).
 * opts.withoutViews: drop the area's compatibility views first, to see what still depends on them.
 */
export function buildCheckSql(area, rows, { prefixSql = "", withoutViews = false } = {}) {
  const names = rows.map((r) => r.table);
  const alt = reAlt(names);
  const compat = rows.filter((r) => r.kind !== "partition").map((r) => r.table);
  const arr = (xs) => `array[${xs.map(sqlLit).join(",")}]::text[]`;
  const dropViews = withoutViews
    ? `do $dv$ declare v text; begin foreach v in array ${arr(compat)} loop
         if exists (select 1 from pg_class where oid = to_regclass('public.' || quote_ident(v)) and relkind = 'v') then execute format('drop view public.%I', v); end if;
       end loop; end $dv$;`
    : "";
  return `begin;
${prefixSql}
create extension if not exists plpgsql_check schema extensions;
${dropViews}
do $chk$
declare
  rep jsonb := jsonb_build_object('area', ${sqlLit(area)}, 'without_views', ${withoutViews});
  arr jsonb; r record; c record; rel oid; nchecked int := 0;
  names text[] := ${arr(names)};
  compat text[] := ${arr(compat)};
  re_q text := ${sqlLit(`\\mpublic\\.("?)(${alt})\\1\\M`)};
  re_any text := ${sqlLit(`\\m(${alt})\\M`)};
  re_unq text := ${sqlLit(`(^|[^.[:alnum:]_"$])(${alt})\\M`)};
  schemas text[] := ${arr(SCAN_SCHEMAS)};
begin
  -- 1. every mapped relation sits in the area schema
  select coalesce(jsonb_agg(m.t), '[]') into arr from unnest(names) m(t)
   where to_regclass(${sqlLit(area)} || '.' || quote_ident(m.t)) is null;
  rep := rep || jsonb_build_object('missing_in_area', arr);
  -- 2. compatibility views: present, security_invoker, same grants (table and column level) as the table
  if not ${withoutViews} then
    select coalesce(jsonb_agg(v.t), '[]') into arr from unnest(compat) v(t)
     where not exists (select 1 from pg_class pc where pc.oid = to_regclass('public.' || quote_ident(v.t)) and pc.relkind = 'v'
                         and 'security_invoker=true' = any(coalesce(pc.reloptions, '{}')))
        or (select array_agg(format('%s:%s', a.grantee::regrole, a.privilege_type) order by 1) from pg_class t, aclexplode(t.relacl) a
             where t.oid = to_regclass(${sqlLit(area)} || '.' || quote_ident(v.t)) and a.grantee <> t.relowner)
           is distinct from
           (select array_agg(format('%s:%s', a.grantee::regrole, a.privilege_type) order by 1) from pg_class t, aclexplode(t.relacl) a
             where t.oid = to_regclass('public.' || quote_ident(v.t)) and a.grantee <> t.relowner)
        or (select array_agg(format('%s:%s:%s', at.attname, a.grantee::regrole, a.privilege_type) order by 1) from pg_attribute at, aclexplode(at.attacl) a
             where at.attrelid = to_regclass(${sqlLit(area)} || '.' || quote_ident(v.t)) and at.attacl is not null)
           is distinct from
           (select array_agg(format('%s:%s:%s', at.attname, a.grantee::regrole, a.privilege_type) order by 1) from pg_attribute at, aclexplode(at.attacl) a
             where at.attrelid = to_regclass('public.' || quote_ident(v.t)) and at.attacl is not null);
    rep := rep || jsonb_build_object('bad_or_missing_compat_views', arr);
  end if;
  -- 3. no function body still says public.<moved table> (a call of a same-named function, public.x(...), is allowed)
  select coalesce(jsonb_agg(distinct p.oid::regprocedure::text), '[]') into arr
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = any(schemas) and p.prosrc ~* re_q
     and exists (select 1 from regexp_matches(p.prosrc, ${sqlLit(`(into\\s+)?\\mpublic\\.("?)(${alt})\\2\\M(\\s*\\()?`)}, 'gi') m
                  where m[4] is null or m[1] is not null);
  rep := rep || jsonb_build_object('functions_still_public_qualified', arr);
  -- 4. cron jobs
  select coalesce(jsonb_agg(jobname), '[]') into arr from cron.job where command ~* re_q;
  rep := rep || jsonb_build_object('cron_still_public_qualified', arr);
  select coalesce(jsonb_agg(jobname), '[]') into arr from cron.job where command ~* re_unq and command !~* re_q;
  rep := rep || jsonb_build_object('cron_unqualified_mentions_review', arr);
  -- 5. functions that name a moved table without a schema: their search_path must reach the area
  select coalesce(jsonb_agg(p.oid::regprocedure::text), '[]') into arr
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
   where n.nspname = any(schemas) and l.lanname in ('plpgsql', 'sql') and p.prosrc ~* re_unq
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) s where s ~ ('^search_path=.*\\m' || ${sqlLit(area)} || '\\M'))
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) s where s = 'search_path=""');
  rep := rep || jsonb_build_object('unqualified_mentions_without_area_on_search_path', arr);
  -- 6. dynamic SQL that may build public.<table> names at run time (read these by hand)
  select coalesce(jsonb_agg(p.oid::regprocedure::text), '[]') into arr
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = any(schemas) and p.prosrc ~* re_any and p.prosrc ~* '\\mexecute\\M'
     and (p.prosrc ~* '''public''' or p.prosrc ~* 'public\\.%' or p.prosrc ~* 'tg_table_schema');
  rep := rep || jsonb_build_object('dynamic_sql_review', arr);
  -- 7. compile every function that names a moved table: plpgsql_check for plpgsql, re-create for sql
  arr := '[]';
  for r in select p.oid, l.lanname, p.prorettype from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
            where n.nspname = any(schemas) and l.lanname in ('plpgsql', 'sql') and p.prokind in ('f', 'p') and p.prosrc ~* re_any
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    nchecked := nchecked + 1;
    begin
      if r.lanname = 'sql' then
        execute pg_get_functiondef(r.oid);
      elsif r.prorettype = 'trigger'::regtype then
        select t.tgrelid into rel from pg_trigger t where t.tgfoid = r.oid limit 1;
        if rel is not null then
          for c in select * from extensions.plpgsql_check_function_tb(r.oid, rel) x where x.level = 'error' loop
            arr := arr || jsonb_build_object('fn', r.oid::regprocedure::text, 'error', c.message);
          end loop;
        end if;
      elsif r.prorettype <> 'event_trigger'::regtype then
        for c in select * from extensions.plpgsql_check_function_tb(r.oid) x where x.level = 'error' loop
          arr := arr || jsonb_build_object('fn', r.oid::regprocedure::text, 'error', c.message);
        end loop;
      end if;
    exception when others then
      arr := arr || jsonb_build_object('fn', r.oid::regprocedure::text, 'error', sqlerrm);
    end;
  end loop;
  rep := rep || jsonb_build_object('functions_checked', nchecked, 'compile_errors', arr);
  raise exception 'SPLITCHECK %', rep::text;
end $chk$;
`;
}

/** Runs a buildCheckSql() text and returns the parsed report (throws on any other error). */
export async function runCheckSql(sql) {
  const r = await qRaw(sql);
  if (r.ok) throw new Error("check SQL did not report (expected the SPLITCHECK error)");
  let msg = r.text;
  try { msg = JSON.parse(r.text).message; } catch {}
  const i = msg.indexOf("SPLITCHECK ");
  if (i < 0) throw new Error(`check failed before reporting: ${msg.slice(0, 3000)}`);
  const body = msg.slice(i + 11).replace(/\nCONTEXT:[\s\S]*$/, "").trim();
  return JSON.parse(body);
}

/** Compile errors in `after` that were not already in `before` (same function + message). */
export function newErrors(before, after) {
  const seen = new Set((before?.compile_errors || []).map((e) => e.fn + "|" + e.error));
  return (after.compile_errors || []).filter((e) => !seen.has(e.fn + "|" + e.error));
}

/** App code still reaching a moved table through the public compatibility view: .from("x") without .schema("<area>"). */
export function codeUsage(area, names) {
  const roots = [join(REPO, "src"), ...readdirSync(join(REPO, "apps")).map((a) => join(REPO, "apps", a, "src"))].filter(existsSync);
  const skip = new Set(["node_modules", ".next", ".open-next", ".wrangler"]);
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { if (skip.has(f)) continue; const p = join(d, f); const s = statSync(p); if (s.isDirectory()) walk(p); else if (/\.(tsx?|mjs|js)$/.test(f)) files.push(p); } };
  roots.forEach(walk);
  const re = new RegExp(`\\.from\\(\\s*["'\`](${reAlt(names)})["'\`]`, "g");
  const out = [];
  // .schema("acad"), .schema('acad'), .schema("acad" as never)
  const schemaCall = new RegExp(String.raw`\.schema\(\s*["'` + "`" + String.raw`]${area}["'` + "`" + String.raw`](\s+as\s+\w+)?\s*\)`);
  for (const f of files) {
    const lines = readFileSync(f, "utf8").split(/\r?\n/);
    lines.forEach((l, i) => {
      for (const m of l.matchAll(re)) {
        const before = l.slice(Math.max(0, m.index - 60), m.index);
        if (!schemaCall.test(before)) out.push(`${f.slice(REPO.length + 1)}:${i + 1}: ${m[1]}`);
      }
    });
  }
  return out;
}
