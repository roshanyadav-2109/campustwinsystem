-- The admissions office was removed from CampusTwin on 12 Dec 2026 (owner); the admissions CRM (Version 2) takes the data over.
-- Pause the two nightly admissions jobs so nothing keeps changing or deleting admissions data with no screen to see it.
-- Nothing is dropped: tables, data and functions stay as they are, ready for the CRM.
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('admission-offers', 'meritto-purge');
exception when others then raise notice 'cron not changed: %', sqlerrm;
end $$;
