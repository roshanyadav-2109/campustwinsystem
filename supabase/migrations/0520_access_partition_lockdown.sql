-- 0520: lock down CampusTwin access-log partitions.
-- Found in the 2 Dec 2026 database audit: monthly partitions of public.access_event
-- (and the default partition) inherited Supabase's default grants, so anon and
-- authenticated could SELECT them directly, bypassing the parent's revoke and
-- row security. Reads go through the parent's functions only, so the
-- partitions need no grants at all.

do $$
declare r record;
begin
  for r in
    select c.oid::regclass as t
    from pg_inherits i join pg_class c on c.oid = i.inhrelid
    where i.inhparent = 'public.access_event'::regclass
  loop
    execute format('revoke all on %s from anon, authenticated, public', r.t);
    execute format('alter table %s enable row level security', r.t);
  end loop;
end $$;

-- New monthly partitions get the same treatment (live definition + 2 lines).
create or replace function app.access_ensure_partitions()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare m date; nm text;
begin
  for i in -1..2 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'access_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('public.' || nm) is null then
      -- rows already sitting in the default partition for that month would block it; move them first
      perform set_config('access.purge', 'on', true);
      execute format('create table public.%I (like public.access_event including defaults including constraints)', nm);
      execute format('revoke all on public.%I from anon, authenticated, public', nm);
      execute format('alter table public.%I enable row level security', nm);
      execute format('with moved as (delete from public.access_event_default where at >= %L and at < %L returning *) insert into public.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table public.access_event attach partition public.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('access.purge', 'off', true);
    end if;
  end loop;
end $function$;

-- self-check
do $$
begin
  if exists (
    select 1 from pg_inherits i join pg_class c on c.oid = i.inhrelid
    where i.inhparent = 'public.access_event'::regclass
      and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select') or not c.relrowsecurity)
  ) then raise exception 'access_event partition still open'; end if;
end $$;
