// Removes the whole QA education group (scripts/qa-group/build.mjs) in one transaction, and nothing else.
//   node scripts/qa-group/remove.mjs sandbox [--dry]        --dry: do everything, report, then roll back
//   node scripts/qa-group/remove.mjs live --yes [--dry]
// Guarded: it stops, changing nothing, if the group's account holds an organisation not named "(QA)", if a qa- institution
// is not named "(QA)", or if a login it would remove is on any record outside the QA campuses.
// Logins removed: every .test QA login, and the owner's own logins the QA scripts made or took over (owner.mjs, app_metadata
// qa_group + qa_owner). Any other login linked to the group (e.g. an owner's login that existed before) is only unlinked: its
// QA memberships, roles and CampusTwin profile at a QA campus go with the group; the login itself stays.
import { GROUP, UNIVERSITY, MAIL } from "./spec.mjs";
import { psql } from "./lib.mjs";

const target = process.argv[2];
if (!["sandbox", "live"].includes(target)) { console.error("usage: remove.mjs sandbox|live [--yes] [--dry]"); process.exit(1); }
if (target === "live" && !process.argv.includes("--yes")) { console.error("live needs --yes"); process.exit(1); }
const dry = process.argv.includes("--dry");
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const MAILLIKE = q(`%.${MAIL}`);

const sql = `
\\set ON_ERROR_STOP on
begin;
set local statement_timeout = '600s';
set local access.purge = 'on';   -- the access log's own purge switch (its rows of the QA campuses go with them)
set local audit.quiet = 'on';    -- no change-log rows for what is being removed (as the demo removers did)
create temp table qa_school on commit drop as select id, org_id from public.school where slug like 'qa-%';
create temp table qa_uni on commit drop as select id, org_id from public.university where slug = ${q(UNIVERSITY.slug)};
create temp table qa_acct on commit drop as select id from core.institution_account where name = ${q(GROUP.name)};
create temp table qa_org on commit drop as
  select id from core.organisation where account_id in (select id from qa_acct)
  union select org_id from qa_school where org_id is not null union select org_id from qa_uni where org_id is not null;
create temp table qa_user on commit drop as select u.id from auth.users u
 where (u.email like ${MAILLIKE} or (u.raw_app_meta_data ->> 'qa_group' = 'true' and u.raw_app_meta_data ->> 'qa_owner' = 'true'))
   and not exists (select 1 from public.platform_owner p where lower(p.email) = lower(u.email))
   and not exists (select 1 from public.support_officer p where lower(p.email) = lower(u.email));
-- other logins linked to the group: unlinked only, never removed
create temp table qa_keep on commit drop as select distinct m.user_id id from public.person_membership m where m.school_id in (select id from qa_school)
  union select m.user_id from core.membership m where m.org_id in (select id from qa_org);
delete from qa_keep where id in (select id from qa_user);
do $$ begin
  if (select count(*) from qa_acct) > 1 then raise exception 'STOPPED: more than one account named %', ${q(GROUP.name)}; end if;
  if exists (select 1 from core.organisation o join qa_org q on q.id = o.id where o.name not like '%(QA)%') then
    raise exception 'STOPPED: the group holds an organisation not named (QA): %', (select string_agg(o.name, ', ') from core.organisation o join qa_org q on q.id = o.id where o.name not like '%(QA)%');
  end if;
  if exists (select 1 from public.school s join qa_school q on q.id = s.id where s.name not like '%(QA)') then
    raise exception 'STOPPED: a qa- institution is not named (QA)';
  end if;
  if exists (select 1 from public.school s where s.university_id in (select id from qa_uni) and s.id not in (select id from qa_school)) then
    raise exception 'STOPPED: the QA university has a campus that is not a qa- campus';
  end if;
  if exists (select 1 from public.person_membership m where m.user_id in (select id from qa_user) and m.school_id not in (select id from qa_school))
     or exists (select 1 from core.membership m where m.user_id in (select id from qa_user) and m.org_id not in (select id from qa_org)) then
    raise exception 'STOPPED: a QA login belongs to something outside the QA group';
  end if;
end $$;
select 'removing', (select count(*) from qa_school) campuses, (select count(*) from qa_org) organisations, (select count(*) from qa_user) logins,
  (select count(*) from qa_user q join auth.users u on u.id = q.id where u.email not like ${MAILLIKE}) owner_logins_made_by_qa,
  (select count(*) from qa_keep) other_logins_unlinked_only;
-- Many tables point at a campus, an organisation or a login without "on delete cascade" (on purpose: a real institution is
-- never deleted by accident). For each row to remove, the rows that point at it are removed first, following every foreign
-- key down (rows reached through a cascading key are only searched for their own blockers; the cascade removes them).
create function pg_temp.clear_refs(p_rel regclass, p_cond text, p_depth int, p_path regclass[] default '{}') returns void language plpgsql as $f$
declare fk record; v_cond text; v_has boolean;
begin
  if p_depth > 20 then raise exception 'clear_refs: too deep at %', p_rel; end if;
  for fk in
    select c.conrelid::regclass child, c.confdeltype t,
           (select string_agg(format('%I', a.attname), ', ' order by k.n) from unnest(c.conkey) with ordinality k(att, n) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.att) ccols,
           (select string_agg(format('%I', a.attname), ', ' order by k.n) from unnest(c.confkey) with ordinality k(att, n) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.att) pcols
      from pg_constraint c where c.contype = 'f' and c.confrelid = p_rel and c.conrelid <> p_rel and c.confdeltype in ('a', 'r', 'c')
       and not (c.conrelid::regclass = any (p_path))
  loop
    v_cond := format('(%s) in (select %s from %s where %s)', fk.ccols, fk.pcols, p_rel, p_cond);
    execute format('select exists (select 1 from %s where %s)', fk.child, v_cond) into v_has;
    continue when not v_has;
    perform pg_temp.clear_refs(fk.child, v_cond, p_depth + 1, p_path || p_rel);
    if fk.t in ('a', 'r') then execute format('delete from %s where %s', fk.child, v_cond); end if;
  end loop;
end $f$;
create function pg_temp.purge(p_rel regclass, p_cond text) returns void language plpgsql as $f$
begin
  perform pg_temp.clear_refs(p_rel, p_cond, 0);
  execute format('delete from %s where %s', p_rel, p_cond);
end $f$;
-- CampusTwin first (campuses carry the students, staff, classes ...), then the university, then every product organisation
-- the logins' CampusTwin profiles first (a profile must keep its record)
select pg_temp.purge('public.profile', 'id in (select id from qa_user) or school_id in (select id from qa_school)');
select pg_temp.purge('public.school', 'id in (select id from qa_school)');
select pg_temp.purge('public.university', 'id in (select id from qa_uni)');
delete from audit.access_event where school_id in (select id from qa_school);
delete from app.result_file_due where school_id in (select id from qa_school);
select pg_temp.purge('core.organisation', 'id in (select id from qa_org)');
delete from core.account_pin where org in (select id from qa_org);
select pg_temp.purge('core.institution_account', 'id in (select id from qa_acct)');
select pg_temp.purge('auth.users', 'id in (select id from qa_user)');
-- the sign-in server's own log of creating and removing these logins
delete from auth.audit_log_entries where payload::text like ${q(`%@%.${MAIL}"%`)} or payload ->> 'actor_id' in (select id::text from qa_user);
select 'left', (select count(*) from public.school where slug like 'qa-%') campuses,
  (select count(*) from core.organisation where name like '%(QA)%') organisations,
  (select count(*) from core.institution_account where name like '%(QA)%') accounts,
  (select count(*) from auth.users where email like ${MAILLIKE}) logins,
  (select count(*) from auth.users where raw_app_meta_data ->> 'qa_owner' = 'true') owner_logins,
  (select count(*) from qa_keep k join auth.users u on u.id = k.id) other_logins_kept;
${dry ? "rollback" : "commit"};
`;
console.log(psql(target, sql, { quiet: false }));
console.log(dry ? "dry run: rolled back" : "removed");
