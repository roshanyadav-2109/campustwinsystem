-- Self-test for 0234 on Greenfield (8): the server saves a Drive connection (token in the vault), reads it back,
-- caches folders, marks it broken, replaces it (old secret removed) and disconnects (secret and folders gone).
-- A signed-in office user sees only drive_status(); a teacher is refused; neither can read the token. Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); v_of bigint; v_t bigint; s1 uuid; s2 uuid; n int; ok boolean; r record;
begin
  delete from public.drive_connection where school_id = 8;
  perform public.drive_save_connection(8, 'Drive@Example.com', 'rt-one', 'root-1', null);
  select secret_id into s1 from public.drive_connection where school_id = 8;
  select * into r from public.drive_get_token(8);
  if r.refresh_token is distinct from 'rt-one' or r.root_folder_id <> 'root-1' or r.google_email <> 'drive@example.com' then raise exception 'FAIL token read back %', r; end if;

  perform public.drive_folder_put(8, '2026-27', 'f-a');
  perform public.drive_folder_put(8, '2026-27/Class 8 A', 'f-b');
  perform public.drive_folder_put(8, '2026-27', 'f-a2');
  if public.drive_folder_get(8, '2026-27') <> 'f-a2' then raise exception 'FAIL folder cache update'; end if;
  perform public.drive_folder_forget(8, '2026-27');
  if public.drive_folder_get(8, '2026-27/Class 8 A') is not null then raise exception 'FAIL forget drops sub-folders'; end if;
  perform public.drive_folder_put(8, 'x', 'f-x');

  perform public.drive_mark_broken(8, 'invalid_grant');
  select count(*) into n from public.drive_get_token(8);
  if n <> 0 then raise exception 'FAIL a broken connection still gives a token'; end if;

  perform public.drive_save_connection(8, 'drive@example.com', 'rt-two', 'root-2', null);
  select secret_id into s2 from public.drive_connection where school_id = 8;
  if exists (select 1 from vault.secrets where id = s1) then raise exception 'FAIL old secret kept'; end if;
  if (select refresh_token from public.drive_get_token(8)) <> 'rt-two' then raise exception 'FAIL reconnect token'; end if;
  if public.drive_folder_get(8, 'x') is not null then raise exception 'FAIL folders of the old root kept'; end if;

  -- signed-in users
  insert into auth.users (id, email, aud, role) values (ou, 'qa-dr-o@example.com', 'authenticated', 'authenticated'), (tu, 'qa-dr-t@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office', 'qa-dr-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Teacher', 'qa-dr-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 8, v_of), (tu, 'staff', 'QA Teacher', 8, v_t);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.drive_status();
  if not coalesce(r.connected, false) or r.google_email <> 'drive@example.com' then raise exception 'FAIL office drive_status %', r; end if;
  ok := false; begin perform public.drive_get_token(8); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL office could read the token'; end if;
  ok := false; begin perform 1 from public.drive_connection; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL office could read the table'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.drive_status(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher saw drive status'; end if;
  reset role;

  perform public.drive_disconnect(8);
  if exists (select 1 from public.drive_connection where school_id = 8) or exists (select 1 from vault.secrets where id = s2)
     or exists (select 1 from public.drive_folder where school_id = 8) then raise exception 'FAIL disconnect left data'; end if;
  raise notice 'drive connection test passed';
end $$;
rollback;
