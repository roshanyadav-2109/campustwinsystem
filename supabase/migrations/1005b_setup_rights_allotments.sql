-- =============================================================================
-- 1005b: two set-up gaps found while moving the screens to app.can_set_up() (1005), owner 13 Dec 2026.
-- 1. Allotments (who teaches what): app.does_allotments() let the head in only while the institution had no IT coordinator; the
--    account's main admin now always may (they set up a new institution together with the coordinator).
-- 2. The bell schedule (acad timetable periods) was written by the office or head only; whoever sets up may now (the IT coordinator
--    too), like the timetable itself (timetable_slot has erp_setup and main_admin_setup).
-- Self-test: scripts/test-1005b.sql. Idempotent.
-- =============================================================================
begin;

create or replace function app.does_allotments() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_erp_coordinator(), false)
      or app.is_main_admin_here()
      or (not app.has_erp_coordinator() and coalesce(app.is_admin_scope(), false));
$$;

do $do$
declare v_s text;
begin
  select n.nspname into v_s from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relname = 'timetable_period' and c.relkind = 'r' limit 1;
  if v_s is null then return; end if;
  execute format('drop policy if exists setup_rights on %I.timetable_period', v_s);
  execute format('create policy setup_rights on %I.timetable_period for all to authenticated using ((select app.can_set_up())) with check ((select app.can_set_up()))', v_s);
end $do$;

commit;
