-- 0341c: nightly job for recurring invoices and bills (0340). It only ever makes DRAFTS (fin.recurring_run uses fin.tax_save_document);
-- nothing is posted, so every approval and period rule still applies when a person posts the draft.
--   fin.recurring_run_all() runs every organisation that has a schedule due today, one organisation at a time (a failure in one
--   is logged and does not stop the others). Skips organisations whose Finance plan has ended and the demo organisation.
--   pg_cron: 02:30 India time (21:00 UTC), after the fee sync (20:45 UTC) and the demo rebuild (18:40 UTC).
-- Idempotent.
begin;

create table if not exists fin.recurring_error (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  at timestamptz not null default now(),
  message text not null check (char_length(message) <= 400)
);
do $$
begin
  alter table fin.recurring_error enable row level security;
  drop policy if exists recurring_error_read on fin.recurring_error;
  create policy recurring_error_read on fin.recurring_error for select to authenticated using (fin.has_role(org_id, 'accountant') or fin.has_role(org_id, 'auditor'));
  revoke all on fin.recurring_error from anon, authenticated;
  grant select on fin.recurring_error to authenticated;
  grant all on fin.recurring_error to service_role;
  perform fin.audit_attach('fin.recurring_error'::regclass);
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

create or replace function fin.recurring_run_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare o record; n int := 0; k int; v_today date := fin.today();
begin
  perform set_config('fin.system', '1', true);   -- no signed-in person: the same switch the fee sync uses
  for o in select distinct r.org_id from fin.recurring r
            where r.active and r.next_date <= v_today and (r.end_date is null or r.next_date <= r.end_date)
              and fin.subscribed(r.org_id) and not exists (select 1 from fin.demo_site d where d.org_id = r.org_id) loop
    begin
      k := fin.recurring_run(o.org_id, v_today);
      n := n + coalesce(k, 0);
    exception when others then
      insert into fin.recurring_error (org_id, message) values (o.org_id, left(sqlerrm, 400));
    end;
  end loop;
  perform set_config('fin.system', '', true);
  return n;
exception when others then
  perform set_config('fin.system', '', true);
  raise;
end $$;
revoke all on function fin.recurring_run_all() from public, anon, authenticated;
grant execute on function fin.recurring_run_all() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'fin-recurring-nightly';
    perform cron.schedule('fin-recurring-nightly', '0 21 * * *', 'select fin.recurring_run_all();');
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
