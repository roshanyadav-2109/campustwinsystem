-- Self-test for 0989 (admissions nightly jobs paused). Rolled back; raises on failure.
--  A. neither admissions job is scheduled any more
--  B. the functions are all still there (nothing dropped)
begin;
do $t$
begin
  if exists (select 1 from cron.job where jobname in ('admission-offers', 'meritto-purge')) then raise exception 'FAIL A: an admissions job is still scheduled'; end if;
  if to_regprocedure('public.expire_admission_offers()') is null then raise exception 'FAIL B: expire_admission_offers is gone'; end if;
  if to_regprocedure('public.meritto_purge()') is null then raise exception 'FAIL B: meritto_purge is gone'; end if;
end $t$;
rollback;
