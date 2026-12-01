// Saves a reversal kit (LIVE state before/around a schema move) into a folder outside the repo.
// Usage: node scripts/schema-split/save-kit.mjs <out-dir> [label]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { q, api } from "./db.mjs";

const dir = process.argv[2]; const label = process.argv[3] || new Date().toISOString().replace(/[:.]/g, "-");
if (!dir) { console.error("usage: save-kit.mjs <out-dir> [label]"); process.exit(1); }
const out = join(dir, `kit-${label}`); mkdirSync(out, { recursive: true });
const APP = `('public','app','core','hr','fin','desk','alum','plc','acad','exam','fees','ops','talk','comms','audit')`;

const fns = await q(`select n.nspname, p.proname, p.oid::regprocedure::text sig, pg_get_functiondef(p.oid) def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ${APP} and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
  order by 1,2,3`);
writeFileSync(join(out, "functions.sql"), fns.map((f) => `-- ${f.sig}\n${f.def};\n`).join("\n"));
const views = await q(`select schemaname, viewname, definition, (select array_to_string(reloptions, ',') from pg_class c where c.oid=(schemaname||'.'||viewname)::regclass) opts
  from pg_views where schemaname in ${APP} order by 1,2`);
writeFileSync(join(out, "views.json"), JSON.stringify(views, null, 1));
const cron = await q(`select jobid, jobname, schedule, command, active from cron.job order by jobid`);
writeFileSync(join(out, "cron.json"), JSON.stringify(cron, null, 1));
const pgrst = await api(`/postgrest`); delete pgrst.jwt_secret;
writeFileSync(join(out, "postgrest.json"), JSON.stringify(pgrst, null, 1));
const tables = await q(`select n.nspname, c.relname, c.relkind, c.relispartition, c.relacl::text acl, c.relrowsecurity rls
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ${APP} and c.relkind in ('r','p','v','m') order by 1,2`);
writeFileSync(join(out, "tables.json"), JSON.stringify(tables, null, 1));
const pols = await q(`select schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check from pg_policies where schemaname in ${APP} order by 1,2,3`);
writeFileSync(join(out, "policies.json"), JSON.stringify(pols, null, 1));
const misc = await q(`select pg_size_pretty(pg_database_size(current_database())) db_size, pg_database_size(current_database()) db_bytes,
  (select json_agg(json_build_object('schema', n.nspname, 'acl', n.nspacl::text)) from pg_namespace n where n.nspname in ${APP}) schema_acls,
  (select json_agg(json_build_object('role', pg_get_userbyid(defaclrole), 'schema', defaclnamespace::regnamespace::text, 'type', defaclobjtype, 'acl', defaclacl::text)) from pg_default_acl) default_acls,
  (select json_agg(json_build_object('pub', p.pubname, 'table', t.schemaname||'.'||t.tablename)) from pg_publication_tables t join pg_publication p on p.pubname=t.pubname) publications`);
writeFileSync(join(out, "misc.json"), JSON.stringify(misc[0], null, 1));
console.log(`kit saved to ${out}: ${fns.length} functions, ${views.length} views, ${cron.length} cron jobs, ${tables.length} relations, ${pols.length} policies, db ${misc[0].db_size}`);
