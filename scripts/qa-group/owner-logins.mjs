// The owner's own logins on VNU Jaipur (owner.mjs): takes over the QA people, makes the extra logins and gives their product
// roles through the products' own grant functions, signed in as the campus office. Then checks, signed in as each login
// (rolled back), what it can reach, and signs each in with its password over HTTPS. Prints no email, password or key: the
// owner's addresses appear only by their key in the local file.
//   node scripts/qa-group/owner-logins.mjs live --yes [--dry]     --dry: everything in one transaction, checked, rolled back
//   node scripts/qa-group/owner-logins.mjs live --check            checks and password sign-ins only
// No mail can be sent by any of this: the sign-in server has no mail server set, and logins are made with email_confirm.
import { CAMPUSES, buildCampus, GROUP } from "./spec.mjs";
import { psql, authClient, loadSecrets, env } from "./lib.mjs";
import { TAKEOVERS, EXTRAS, ownerEmails, OWNER_CAMPUS } from "./owner.mjs";

const target = process.argv[2];
if (!["sandbox", "live"].includes(target)) { console.error("usage: owner-logins.mjs sandbox|live [--yes] [--dry] [--check]"); process.exit(1); }
const checkOnly = process.argv.includes("--check");
if (target === "live" && !checkOnly && !process.argv.includes("--yes")) { console.error("live needs --yes"); process.exit(1); }
const dry = process.argv.includes("--dry");
const E = ownerEmails();
if (!E) { console.error("no owner email file (qa-logins.local.owner-emails.json)"); process.exit(1); }
const q = (s) => (s === null || s === undefined ? "null" : `'${String(s).replace(/'/g, "''")}'`);
const raw = buildCampus(CAMPUSES.find((c) => c.slug === OWNER_CAMPUS)); // the plain QA campus: the old .test addresses
const pw = loadSecrets(target).passwords?.[OWNER_CAMPUS];
if (!pw) throw new Error("no campus password for " + OWNER_CAMPUS);

const take = TAKEOVERS.filter((t) => E[t.key]).map((t) => {
  const [kind, id] = t.who.split(/:(.*)/s);
  const old = kind === "office" ? raw.office : (kind === "staff" ? raw.staff.find((s) => s.code === id) : raw.students.find((s) => s.adm === id)).email;
  return { ...t, kind, id, old, email: E[t.key] };
});
const extras = EXTRAS.filter((x) => E[x.key]).map((x) => ({ ...x, email: E[x.key] }));
const office = E.office ?? raw.office;
const all = [...take, ...extras];

// --------------------------------------------------------------------------- 0 what is there
const have = Object.fromEntries(psql(target, `select lower(email), id, coalesce(raw_app_meta_data ->> 'qa_owner', '') from auth.users
  where lower(email) in (${all.map((x) => q(x.email)).join(",")});`).split("\n").filter(Boolean).map((l) => { const [e, id, f] = l.split("|"); return [e, { id, ours: f === "true" }]; }));
for (const t of take) if (have[t.email] && !have[t.email].ours) throw new Error(`STOPPED: ${t.key}: a login with this address already exists and was not made by the QA scripts; link it by hand`);
const preexisting = extras.filter((x) => have[x.email] && !have[x.email].ours).map((x) => x.key);
if (preexisting.length) console.log("reused as they are (pre-existing, not changed):", preexisting.join(", "));

// --------------------------------------------------------------------------- 1 extra logins (sign-in server admin API, as build.mjs)
if (!checkOnly && !dry) {
  const todo = extras.filter((x) => !have[x.email]);
  if (todo.length) {
    const auth = await authClient(target);
    try {
      for (const x of todo) {
        const r = await auth.createUser({ email: x.email, password: pw, email_confirm: true,
          user_metadata: { full_name: `VNU Jaipur ${x.key === "alumniPlacement" ? "Alumni and Placement" : x.key[0].toUpperCase() + x.key.slice(1)} (owner)` },
          app_metadata: { pw_set: true, qa_group: true, qa_owner: true } });
        console.log(r.error ? `could not create ${x.key}: ${r.error}` : `login made: ${x.key}`);
        if (r.error) process.exit(1);
      }
    } finally { auth.close(); }
  }
}

// --------------------------------------------------------------------------- 2 take-overs and grants (one transaction)
const orgs = Object.fromEntries(psql(target, `
  select s.product_code, o.id from core.organisation o join core.subscription s on s.org_id = o.id and s.product_code in ('desk', 'alumni', 'placement', 'hr')
   where o.name = (select name from public.school where slug = ${q(OWNER_CAMPUS)}) and o.account_id = (select id from core.institution_account where name = ${q(GROUP.name)})
  union all select 'finance', coalesce((select m.org_id from core.fin_basic_campus m join public.school s on s.id = m.school_id where s.slug = ${q(OWNER_CAMPUS)}),
    (select r.org_id from core.link_fin_route r join public.school s on r.source_ref = 'school:' || s.id where s.slug = ${q(OWNER_CAMPUS)} limit 1));`)
  .split("\n").filter(Boolean).map((l) => l.split("|")));
for (const p of ["finance", "desk", "alumni", "placement", "hr"]) if (!orgs[p]) throw new Error(`no ${p} organisation for ${OWNER_CAMPUS}`);

const claims = (email) => `select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where lower(email) = lower(${q(email)})), 'role', 'authenticated',
  'email', ${q(email)}, 'aal', 'aal2', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::int)),
  'session_id', gen_random_uuid(), 'app_metadata', json_build_object('provider', 'email'))::text, true) is null;
select set_config('app.m_csi', '', true) is null, set_config('app.m_ssp', '', true) is null;`;

const TAKE_FN = `
create function pg_temp.take(p_old text, p_new text, p_code text) returns void language plpgsql as $f$
declare v_user uuid; v_other uuid; v_school bigint := (select id from public.school where slug = ${q(OWNER_CAMPUS)}); v_staff bigint;
begin
  select id into v_user from auth.users where lower(email) = lower(p_old);
  select id into v_other from auth.users where lower(email) = lower(p_new);
  if v_user is null and v_other is not null and (select raw_app_meta_data ->> 'qa_owner' from auth.users where id = v_other) = 'true' then
    v_user := v_other;                                  -- taken over on an earlier run
  elsif v_user is null then raise exception 'no QA login for a take-over';
  elsif v_other is not null then raise exception 'STOPPED: the new address already has a login';
  end if;
  -- the login: the address changes, the password, roles and everything linked by id stay
  update auth.users set email = p_new, raw_app_meta_data = raw_app_meta_data || '{"qa_owner": true}'::jsonb,
         raw_user_meta_data = case when raw_user_meta_data ? 'email' then raw_user_meta_data || jsonb_build_object('email', p_new) else raw_user_meta_data end,
         updated_at = now()
   where id = v_user and (email is distinct from p_new or coalesce(raw_app_meta_data ->> 'qa_owner', '') <> 'true');
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', p_new), updated_at = now()
   where user_id = v_user and provider = 'email' and identity_data ->> 'email' is distinct from p_new;
  -- every record that names the person by email (what sign-in and the products match on)
  update public.staff set email = p_new where school_id = v_school and lower(email) = lower(p_old);
  update public.student set email = p_new where school_id = v_school and lower(email) = lower(p_old);
  update hr.employee set email = p_new where lower(email) = lower(p_old);
  update fin.party set email = p_new where lower(email) = lower(p_old);
  update fin.payer set email = p_new where lower(email) = lower(p_old);
  update core.organisation set billing_email = p_new where lower(billing_email) = lower(p_old);
  -- a non-teaching record given a CampusTwin login (Settings > staff: add an email), linked as sign-in links it
  if p_code is not null then
    update public.staff set email = p_new where school_id = v_school and employee_code = p_code and email is distinct from p_new;
    select id into v_staff from public.staff where school_id = v_school and employee_code = p_code;
    insert into public.person_membership (user_id, school_id, role, staff_id) values (v_user, v_school, 'staff', v_staff)
    on conflict (user_id, school_id, role) do update set staff_id = excluded.staff_id;
    insert into public.profile (id, role, full_name, school_id, staff_id) values (v_user, 'staff', (select full_name from public.staff where id = v_staff), v_school, v_staff)
    on conflict (id) do update set role = excluded.role, school_id = excluded.school_id, staff_id = excluded.staff_id;
  end if;
end $f$;`;

const opsCode = take.find((t) => t.key === "ops")?.id;
const grants = extras.flatMap((x) => x.grants.map(([p, role]) => {
  if (p === "finance") return `perform fin.grant_role(${q(orgs.finance)}::uuid, ${q(x.email)}, ${q(role)});`;
  if (p === "desk") return `perform desk.grant_role(${q(orgs.desk)}::uuid, ${q(x.email)}, ${q(role)});`;
  if (p === "alumni") return `perform alum.grant_role(${q(orgs.alumni)}::uuid, ${q(x.email)}, ${q(role)}, '{}'::jsonb);`;
  if (p === "placement") return `perform plc.grant_role(${q(orgs.placement)}::uuid, ${q(x.email)}, ${q(role)}, '{}'::jsonb);`;
  throw new Error("unknown product " + p);
}));
// in a dry run the extra logins do not exist yet: their grants are skipped
const grantSql = (dry ? grants.filter((g) => extras.some((x) => have[x.email] && g.includes(q(x.email)))) : grants).join("\n  ");

// --------------------------------------------------------------------------- 3 checks, signed in as each login (rolled back)
const CHECK = `
create function pg_temp.try(p_sql text) returns text language plpgsql as $f$
declare v text; begin execute p_sql into v; return coalesce(v, '-'); exception when others then return 'error: ' || left(sqlerrm, 80); end $f$;`;
const checkAs = (x) => `
${claims(x.email)}
set local role authenticated;
select ${q(x.key)}, 'campus', pg_temp.try('select slug from public.school where id = public.current_school_id()')
union all select ${q(x.key)}, 'university admin', pg_temp.try('select public.current_university_id()::text')
union all select ${q(x.key)}, 'finance', pg_temp.try('select string_agg(x::text, '','') from fin.my_orgs() x')
union all select ${q(x.key)}, 'hr', pg_temp.try('select string_agg(x::text, '','') from hr.my_orgs() x')
union all select ${q(x.key)}, 'desk', pg_temp.try('select string_agg(x::text, '','') from desk.my_orgs() x')
union all select ${q(x.key)}, 'alumni', pg_temp.try('select string_agg(x::text, '','') from alum.my_orgs() x')
union all select ${q(x.key)}, 'placement', pg_temp.try('select string_agg(x::text, '','') from plc.my_orgs() x')
union all select ${q(x.key)}, 'ops campuses', pg_temp.try('select string_agg(e ->> ''slug'', '','') from jsonb_array_elements(public.ops_my_institutions()) e')
union all select ${q(x.key)}, 'ops roles', pg_temp.try('select string_agg(r, '','') from jsonb_array_elements_text(public.ops_nav() -> ''roles'') r')
union all select ${q(x.key)}, 'students visible', pg_temp.try('select count(*)::text || '' ('' || count(*) filter (where school_id <> public.current_school_id()) || '' of other campuses)'' from public.student')
union all select ${q(x.key)}, 'own section', pg_temp.try('select k.name || ''-'' || se.name from public.profile p join public.student_enrollment e on e.student_id = p.student_id join public.section se on se.id = e.section_id join public.class k on k.id = se.class_id where p.id = auth.uid()')
union all select ${q(x.key)}, 'finance roles', pg_temp.try('select string_agg(distinct g.role, '','') from fin.role_grant g where g.user_id = auth.uid()')
union all select ${q(x.key)}, 'desk roles', pg_temp.try('select string_agg(distinct g.role, '','') from desk.role_grant g where g.user_id = auth.uid()');
reset role;`;
const checks = all.map(checkAs).join("\n");

const names = Object.fromEntries(psql(target, `select o.id, o.name || ' [' || string_agg(s.product_code, '/') || ']' from core.organisation o join core.subscription s on s.org_id = o.id
  where o.account_id = (select id from core.institution_account where name = ${q(GROUP.name)}) group by o.id, o.name;`).split("\n").filter(Boolean).map((l) => l.split("|")));
const show = (out) => {
  for (const l of out.split("\n").filter((x) => x.split("|").length === 3)) {
    const [k, what, v] = l.split("|");
    if (v === "-" || v === "0 (0 of other campuses)") continue;
    const nice = v.split(",").map((id) => names[id] ?? id).join("; ");
    console.log(`  ${k.padEnd(16)} ${what.padEnd(17)} ${nice.replace(/ \(QA\)/g, "")}`);
  }
};

if (!checkOnly) {
  const sql = `begin;
set local audit.quiet = 'on';
${TAKE_FN}
${take.map((t) => `select pg_temp.take(${q(t.old)}, ${q(t.email)}, ${t.key === "ops" ? q(opsCode) : "null"});`).join("\n")}
-- the campus office gives the product roles (Finance > Users, Desk > Team, Alumni / Placement > Users, Operations > Access)
${claims(office)}
set local role authenticated;
do $$ begin
  ${grantSql}
  ${opsCode ? `perform public.ops_grant_set((select id from public.staff where school_id = public.current_school_id() and employee_code = ${q(opsCode)}), 'ops_head', null, null);` : ""}
end $$;
reset role;
${dry ? `${CHECK}\n${checks}\nrollback;` : "commit;"}
`;
  const out = psql(target, sql);
  console.log(dry ? "dry run (rolled back):" : "taken over and granted");
  if (dry) show(out);
}
if (dry) process.exit(0);

// checks after the change
console.log("signed in as each login (read-only, rolled back):");
show(psql(target, `begin;\n${CHECK}\n${checks}\nrollback;`));

// real password sign-ins at the sign-in server over HTTPS (the apps' sign-in forms do the same); pre-existing logins skipped
if (target === "live") {
  const e = env();
  for (const x of all) {
    if (preexisting.includes(x.key)) { console.log(`  ${x.key.padEnd(16)} pre-existing login: not signed in (its password is not ours)`); continue; }
    const r = await fetch(`${e.url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: e.anon, "content-type": "application/json" },
      body: JSON.stringify({ email: x.email, password: pw }) });
    const j = await r.json().catch(() => ({}));
    const cl = j.access_token ? JSON.parse(Buffer.from(j.access_token.split(".")[1], "base64url").toString()) : {};
    const same = cl.email && cl.email.toLowerCase() === x.email;
    console.log(`  ${x.key.padEnd(16)} ${r.ok && same ? "password sign-in OK" : `FAILED ${r.status} ${j.error_code || ""}`}`);
  }
}
