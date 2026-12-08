-- One-off (8 Dec 2026, owner's request "remove all demo data existing"): rows the 7 Dec demo purge left behind.
-- Run on the Hostinger database (dry run: change the last line to rollback):
--   ssh root@62.72.29.5 'docker exec -i eternity-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < this-file
-- What it removes (found 8 Dec on live; every other product table was already empty or holds reference data):
--   ops.ops_demo_script        3 demo build/remove scripts for the deleted Westbridge North demo campus
--   audit.access_event         access-log rows of the 12 deleted demo institutions (school ids no longer in public.school)
--   talk.talk_embed            1 link preview cached from a demo TALK post
--   desk.rate_hit              1 rate-limit counter of a deleted demo student
--   core.auth_throttle         sign-in throttle counters older than a day (short-lived by design; demo logins' entries)
-- Left on purpose (reported, not data of any institution): core.audit_event (4 platform rows, append-only), desk.sweep_run and
-- cron.job_run_details (job logs), app.result_file_sum / app.result_block_sum (checksums of the marks files of deleted demo
-- students in R2: removing them needs the R2 objects removed too, an owner decision), demo FUNCTIONS (code; schema change).
-- SAFE: it stops (nothing changes) if any institution or organisation exists (run it before any new institution is created).
\set ON_ERROR_STOP on
begin;
set local statement_timeout = '120s';
set local access.purge = 'on';   -- the access log's own purge switch (as its nightly retention job uses)
do $$ begin
  if exists (select 1 from public.school where slug not like 'qa-%') or exists (select 1 from core.organisation o
      where not exists (select 1 from core.institution_account a where a.id = o.account_id and a.name like '%(QA)')) then
    raise exception 'STOPPED: a real institution or organisation exists; this one-off is only for the empty database of 8 Dec 2026';
  end if;
end $$;
with a as (delete from ops.ops_demo_script returning 1),
     b as (delete from audit.access_event e where not exists (select 1 from public.school s where s.id = e.school_id) returning 1),
     c as (delete from talk.talk_embed returning 1),
     d as (delete from desk.rate_hit returning 1),
     e as (delete from core.auth_throttle where updated_at < now() - interval '1 day' returning 1)
select (select count(*) from a) ops_demo_script, (select count(*) from b) access_events, (select count(*) from c) talk_embed,
       (select count(*) from d) desk_rate_hit, (select count(*) from e) auth_throttle_stale;
commit;
