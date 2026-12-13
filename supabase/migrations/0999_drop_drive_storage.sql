-- 0999: Google Drive / OneDrive storage is gone (owner, 13 Dec 2026; 0998 moved everything to our own storage). Drops the
-- Drive-only tables and functions. Live had 0 rows in every one of these tables (checked again below: stops if not).
-- Kept: Placement's recruitment drives (plc.drive*), which have nothing to do with Google Drive; TALK's pasted Drive/OneDrive
-- links (plain links, nothing stored); the trivial helpers app.student_storage_of / storage_follows_sign_in_of /
-- personal_provider_for (still read by sign-in options; they always answer "institution" / false / null since 0998).

do $$
declare n bigint;
begin
  select (select count(*) from public.drive_connection) + (select count(*) from public.drive_folder) + (select count(*) from public.drive_invite)
       + (select count(*) from public.ms_drive_connection) + (select count(*) from public.ms_drive_folder)
       + (select count(*) from public.personal_drive_connection) + (select count(*) from public.personal_drive_folder)
       + (select count(*) from public.personal_ms_connection)
    into n;
  if n > 0 then raise exception '0999: % Drive rows exist; not dropping', n; end if;
end $$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'public' and (p.proname ~ '^(drive|msdrive|pdrive|pmsdrive)_' or p.proname in
              ('drive_status', 'ms_drive_status', 'my_drive_status', 'my_ms_drive_status', 'drive_invites', 'file_student_policy_get', 'file_student_policy_set')))
        or (n.nspname = 'app' and p.proname in ('ms_drive_secret_gone', 'personal_drive_secret_gone'))
  loop
    execute format('drop function %s cascade', f.sig);
  end loop;
end $$;

drop table if exists public.drive_folder, public.drive_invite, public.drive_connection, public.ms_drive_folder, public.ms_drive_connection,
  public.personal_drive_folder, public.personal_drive_connection, public.personal_ms_connection cascade;
