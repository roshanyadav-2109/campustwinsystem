-- One-off (7 Dec 2026, owner's request before real users): remove every demo/sample/test institution, organisation and login.
-- Run on the Hostinger database:  ssh root@62.72.29.5 'docker exec -i eternity-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < this-file
-- SAFE: it stops (nothing changes) if any institution, organisation or login exists that is not one of the known demo/test ones.
\set ON_ERROR_STOP on
begin;
set local statement_timeout = '300s';
do $$ begin
  if exists (select 1 from public.school where slug not in ('demo','snm','greenfield','lakeview','meridian','riverside','st-aldric',
       'westbridge-city','westbridge-health','westbridge-north','srmktr-1795719410674','srmrmp-1795719410674')) then
    raise exception 'STOPPED: a non-demo institution exists: %', (select string_agg(slug, ', ') from public.school where slug not in
      ('demo','snm','greenfield','lakeview','meridian','riverside','st-aldric','westbridge-city','westbridge-health','westbridge-north','srmktr-1795719410674','srmrmp-1795719410674'));
  end if;
  if exists (select 1 from core.organisation where not (name ilike 'Demo%' or slug in ('snm','westbridge','srmtest-1795719410674') or billing_email ilike '%demo.example.test')) then
    raise exception 'STOPPED: a non-demo organisation exists: %', (select string_agg(name, ', ') from core.organisation
      where not (name ilike 'Demo%' or slug in ('snm','westbridge','srmtest-1795719410674') or billing_email ilike '%demo.example.test'));
  end if;
  if exists (select 1 from auth.users where not (email ilike any (array['%kv.demo','%.example.test','%.example','%@example.com','%@gmail.com']))) then
    raise exception 'STOPPED: a login that is not a known demo/test one exists: % of them', (select count(*) from auth.users
      where not (email ilike any (array['%kv.demo','%.example.test','%.example','%@example.com','%@gmail.com'])));
  end if;
end $$;
select cron.unschedule(jobname) from cron.job where jobname like '%-demo-rebuild';
create temp table keep_audit as select * from core.audit_event where org_id is null;
create temp table keep_sweep as select * from desk.sweep_run;
truncate table public.school, core.organisation, core.institution_account cascade;
insert into core.audit_event overriding system value select * from keep_audit;
insert into desk.sweep_run overriding system value select * from keep_sweep;
delete from plc.demo_site; delete from desk.demo_site; delete from alum.demo_site; delete from fin.demo_site; delete from hr.demo_site;
delete from plc.recruiter_accept_try;
delete from auth.users where email ilike any (array['%kv.demo','%.example.test','%.example','%@example.com']);
select json_build_object('schools',(select count(*) from public.school),'orgs',(select count(*) from core.organisation),
  'logins_left',(select count(*) from auth.users),'demo_jobs',(select count(*) from cron.job where jobname like '%-demo-rebuild')) as result;
commit;
