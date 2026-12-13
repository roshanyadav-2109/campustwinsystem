-- Self-test for 0999 (Drive storage dropped). Rolled back; raises on failure.
do $t$
begin
  if to_regclass('public.drive_connection') is not null or to_regclass('public.personal_drive_connection') is not null
     or to_regclass('public.ms_drive_connection') is not null or to_regclass('public.drive_invite') is not null then
    raise exception 'FAIL a Drive table is still there';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and (p.proname ~ '^(drive|msdrive|pdrive|pmsdrive)_' or p.proname in ('my_drive_status', 'my_ms_drive_status'))) then
    raise exception 'FAIL a Drive function is still there';
  end if;
  -- Placement's recruitment drives are untouched
  if to_regclass('plc.drive') is null then raise exception 'FAIL plc.drive was dropped'; end if;
  -- what stays still works
  perform * from public.sign_in_options('no-such-slug');
  raise notice 'PASS 0999';
end $t$;
