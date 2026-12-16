-- 1043 Eternity Admissions joins the central write guard (0930 closure, 0932, 1024 restricted = read-only): the adm schema is added to
-- core.closure_tables(), so every adm table gets core.closure_guard now and every new one gets it automatically (core._closure_autoattach).
-- A closed institution, or an account restricted by billing, can then read everything in Admissions and change nothing, like every
-- other product. The applicant portal's sign-in bookkeeping (codes, sessions) and Admissions' own logs keep working ('skip'), so
-- applicants and office people can still sign in and read. Idempotent. Self-test: scripts/test-1043.sql.
begin;

create or replace function core.closure_tables() returns setof regclass
language sql stable security definer set search_path to '' as $function$
  select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition
     and n.nspname in ('acad', 'adm', 'alum', 'app', 'audit', 'comms', 'core', 'desk', 'exam', 'fees', 'fin', 'hr', 'ops', 'plc', 'public', 'talk')
     and not (n.nspname = 'core' and c.relname like 'closure%')
     and not (n.nspname = 'app' and c.relname in ('migration_ledger', 'archive_inbox'))
   order by 1
$function$;

do $a$
declare r regclass;
begin
  for r in select c.oid::regclass from pg_class c where c.relnamespace = 'adm'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition loop
    perform core.closure_guard_attach(r);
  end loop;
  -- sign-in bookkeeping and Admissions' own trail and access log: left out quietly, never refused
  foreach r in array array['adm.applicant_code'::regclass, 'adm.applicant_session'::regclass, 'adm.audit_event'::regclass, 'adm.access_event'::regclass] loop
    execute format('drop trigger if exists aaa_closure_guard on %s', r);
    execute format('create trigger aaa_closure_guard before insert or update or delete on %s for each row execute function core.closure_guard(%L, %L)', r, 'skip', 'org_id');
  end loop;
end $a$;

commit;
