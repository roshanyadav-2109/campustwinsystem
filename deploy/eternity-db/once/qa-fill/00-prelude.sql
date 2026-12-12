-- QA fill prelude: one campus per run, one transaction. Refuses anything that is not a QA school of the Vidyanidhi group.
-- Usage (see run.sh):  psql -v slug=qa-vcc-jaipur -f 00-prelude.sql -f NN-module.sql
\set ON_ERROR_STOP on
begin;
set local statement_timeout = 0;
set local lock_timeout = '20s';
set local app.qa_fill = 'on';
create temp table qa_s on commit drop as
  select s.id, s.slug, s.name,
         exists (select 1 from public.programme p where p.school_id = s.id) as higher
    from public.school s
   where s.slug = :'slug'
     and s.slug in ('qa-vps-jaipur','qa-vps-ajmer','qa-vps-kota','qa-vcc-jaipur','qa-vcs-udaipur','qa-vnu-jaipur','qa-vnu-jodhpur','qa-vnu-bikaner')
     and s.name like '%(QA)';
do $$ begin
  if (select count(*) from qa_s) <> 1 then raise exception 'QA fill: % is not a QA campus, refusing', current_setting('app.qa_fill'); end if;
end $$;
-- the QA school id, readable in every module as qa_id()
create or replace function pg_temp.qa_id() returns bigint language sql stable as $$ select id from qa_s $$;
-- deterministic pseudo-random integer 0..(n-1) from a seed text (same answer on every run)
create or replace function pg_temp.hz(seed text, n int) returns int language sql immutable as $$ select (abs(hashtextextended(seed, 7)) % n)::int $$;
