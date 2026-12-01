// Demo data for CT-E (data import log, parent sign-up codes, API keys) on the demo school (snm) and Meridian (college).
// Usage: node scripts/demo-ct-e.mjs            add (idempotent: replaces earlier CT-E demo rows)
//        node scripts/demo-ct-e.mjs --remove   remove
// Needs SUPABASE_ACCESS_TOKEN and SUPABASE_REF (repo-root .env.tokens.local). Prints the demo parent codes once; only their
// hashes are stored. The demo API keys are made with a random key that is not printed, so they show in the list but cannot be used.
const REF = process.env.SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) { console.error("Set SUPABASE_REF and SUPABASE_ACCESS_TOKEN"); process.exit(1); }
const remove = process.argv.includes("--remove");

async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 500));
  return JSON.parse(t);
}

const CLEAN = `
  delete from public.parent_code where label like 'Demo: %' and school_id in (select id from public.school where slug in ('snm', 'meridian'));
  delete from public.ct_api_key where name like 'Demo %' and school_id in (select id from public.school where slug in ('snm', 'meridian'));
  delete from public.ct_import_run where source = 'demo' and school_id in (select id from public.school where slug in ('snm', 'meridian'));`;

if (remove) {
  await sql(CLEAN);
  console.log("CT-E demo rows removed.");
  process.exit(0);
}

const rows = await sql(`
  ${CLEAN}
  with s as (
    select st.id, st.school_id, st.full_name, row_number() over (partition by st.school_id order by st.id) n
      from public.student st where st.status = 'active' and st.school_id in (select id from public.school where slug in ('snm', 'meridian'))),
  picked as (select s.*, public._pc_new() code from s where n <= 3),
  ins as (
    insert into public.parent_code (school_id, student_id, code_hash, hint, label, expires_at)
    select school_id, id, public._pc_hash(code), right(code, 4), 'Demo: parent code for ' || full_name, now() + interval '30 days' from picked
    returning student_id)
  select (select slug from public.school where id = p.school_id) slug, p.full_name, p.code from picked p order by 1, 2;`);

await sql(`
  insert into public.ct_api_key (school_id, name, key_hash, key_hint, scopes, rate_limit)
  select id, 'Demo ERP link', encode(extensions.digest(convert_to('ctk_' || encode(extensions.gen_random_bytes(24), 'hex'), 'UTF8'), 'sha256'), 'hex'), 'ctk_demo...0000',
         array['students:read', 'classes:read', 'attendance:read'], 120 from public.school where slug in ('snm', 'meridian');
  insert into public.ct_api_key_use (key_id, school_id) select id, school_id from public.ct_api_key where name = 'Demo ERP link' on conflict do nothing;
  insert into public.ct_import_run (school_id, kind, source, file_name, label, total, added, updated, failed)
  select id, case when slug = 'snm' then 'subjects' else 'courses' end, 'demo', 'demo-' || slug || '-setup.xlsx', 'Demo import', 24, 20, 3, 1
    from public.school where slug in ('snm', 'meridian');`);

console.log("CT-E demo data added. Demo parent codes (shown once; try them at /parent-join on the institution's site):");
for (const r of rows) console.log(`  ${r.slug}  ${r.full_name}  ${r.code}`);
