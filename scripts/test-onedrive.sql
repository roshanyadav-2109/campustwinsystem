-- Self-test for 0238 (OneDrive) on Greenfield (8, a school). Rolled back.
--  * an institution's OneDrive: token reads back, the newest refresh token replaces the old one, folder cache,
--    broken gives no token, reconnecting and disconnecting remove old secrets, only the office sees the status;
--  * the office can choose OneDrive as the institution's storage; teacher files then go to 'onedrive';
--  * a person's own Drive follows how they signed in: Microsoft sign-in -> OneDrive (never Google), Google sign-in
--    -> Google Drive (never OneDrive), email sign-in -> whichever is connected (Google first);
--  * a OneDrive file needs its id to be ready; nobody signed in can read tokens or tables;
--  * invites name their provider (Google or Microsoft), an unknown provider is refused.
begin;
do $$ declare tu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); ou uuid := gen_random_uuid();
  v_t bigint; v_o bigint; v_year bigint; v_sec bigint; v_subj bigint; k bigint; v_hw bigint; r jsonb; v_f bigint; v_sid uuid; v_sid2 uuid;
  ok boolean; v_kinds jsonb;
begin
  insert into auth.users (id, email, aud, role) values (tu, 'qa-od-t@example.com', 'authenticated', 'authenticated'),
    (su, 'qa-od-s@example.com', 'authenticated', 'authenticated'), (ou, 'qa-od-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA OD Teacher', 'qa-od-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA OD Office', 'qa-od-o@example.com', 'office') returning id into v_o;
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select e.section_id, min(e.student_id) into v_sec, k from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year
   group by e.section_id limit 1;
  if v_sec is null then raise exception 'FAIL no Greenfield section to test with'; end if;
  select id into v_subj from public.subject where school_id = 8 limit 1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA OD Teacher', 8, v_t), (ou, 'staff', 'QA OD Office', 8, v_o);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA OD S1', 8, k);
  insert into public.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by)
  values (8, v_year, v_sec, v_subj, 'QA OneDrive', current_date + 3, v_t) returning id into v_hw;
  delete from public.file_policy where school_id = 8;
  delete from public.ms_drive_connection where school_id = 8;

  -- ---- the institution's OneDrive ----
  perform public.msdrive_save_connection(8, 'IT@College.edu', 'ms-refresh-1', 'root-1', ou);
  select secret_id into v_sid from public.ms_drive_connection where school_id = 8;
  if (select refresh_token from public.msdrive_get_token(8)) <> 'ms-refresh-1' then raise exception 'FAIL institution token does not read back'; end if;
  perform public.msdrive_set_refresh(8, 'ms-refresh-2');
  if (select refresh_token from public.msdrive_get_token(8)) <> 'ms-refresh-2' then raise exception 'FAIL newest refresh token not kept'; end if;
  if (select secret_id from public.ms_drive_connection where school_id = 8) <> v_sid then raise exception 'FAIL rotating made a new secret'; end if;
  perform public.msdrive_folder_put(8, '2026-27/Class 8', 'f1');
  if public.msdrive_folder_get(8, '2026-27/Class 8') <> 'f1' then raise exception 'FAIL folder cache'; end if;
  perform public.msdrive_folder_forget(8, '2026-27');
  if public.msdrive_folder_get(8, '2026-27/Class 8') is not null then raise exception 'FAIL folder forget'; end if;
  perform public.msdrive_save_connection(8, 'it@college.edu', 'ms-refresh-3', 'root-2', ou);
  if exists (select 1 from vault.secrets where id = v_sid) then raise exception 'FAIL old secret kept after reconnecting'; end if;
  perform public.msdrive_mark_broken(8, 'invalid_grant');
  if exists (select 1 from public.msdrive_get_token(8)) then raise exception 'FAIL broken connection still gives a token'; end if;
  perform public.msdrive_set_refresh(8, 'ignored');   -- no-op while broken
  perform public.msdrive_save_connection(8, 'it@college.edu', 'ms-refresh-4', 'root-3', ou);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (select connected from public.ms_drive_status()) or (select ms_email from public.ms_drive_status()) <> 'it@college.edu' then raise exception 'FAIL office status'; end if;
  ok := false; begin perform public.msdrive_get_token(8); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a signed-in person read the institution token'; end if;
  ok := false; begin perform 1 from public.ms_drive_connection; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a signed-in person read the connection table'; end if;
  -- the office chooses OneDrive
  v_kinds := app.file_policy_of(8) -> 'kinds';
  perform public.file_policy_set('microsoft_onedrive', v_kinds, 5, true, true);
  if (public.file_policy_get() ->> 'storage') <> 'microsoft_onedrive' then raise exception 'FAIL OneDrive storage not saved'; end if;
  ok := false; begin perform public.file_policy_set('dropbox', v_kinds, 5, true, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL unknown storage accepted'; end if;
  -- invites name their provider
  r := public.drive_invite_create('it@college.edu', repeat('a', 64), 'https://greenfield.campustwin.org/api/onedrive/invite/x', 'microsoft');
  if (select provider from public.drive_invites() where id = (r ->> 'id')::bigint) <> 'microsoft' then raise exception 'FAIL invite provider not kept'; end if;
  r := public.drive_invite_create('it@college.edu', repeat('b', 64), 'https://greenfield.campustwin.org/api/drive/invite/y');
  if (select provider from public.drive_invites() where id = (r ->> 'id')::bigint) <> 'google' then raise exception 'FAIL invite default provider'; end if;
  ok := false; begin perform public.drive_invite_create('it@college.edu', repeat('c', 64), 'https://greenfield.campustwin.org/x', 'dropbox'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL unknown invite provider accepted'; end if;
  reset role;
  if (select provider from public.drive_invite_open(repeat('b', 64))) <> 'google' then raise exception 'FAIL invite open provider'; end if;
  if exists (select 1 from public.drive_invite_open(repeat('a', 64))) then raise exception 'FAIL a newer invite should cancel the older one'; end if;

  -- teacher files go to the institution's OneDrive; a teacher cannot see the status
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.homework_file_begin(v_hw, null, 't.pdf', 'application/pdf', 1000);
  if r ->> 'provider' <> 'onedrive' then raise exception 'FAIL teacher file should go to OneDrive: %', r; end if;
  if r -> 'path' -> -1 ->> 'label' <> 'Teacher files' then raise exception 'FAIL teacher path: %', r -> 'path'; end if;
  v_f := (r ->> 'id')::bigint;
  ok := false; begin perform public.ms_drive_status(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher saw the OneDrive status'; end if;
  reset role;
  if public.homework_file_ready(v_f, '', 1000, 'application/pdf') is null then raise exception 'FAIL OneDrive ready without an id'; end if;
  if public.homework_file_ready(v_f, '01ABCDEF123456', 1000, 'application/pdf') is not null then raise exception 'FAIL OneDrive file not ready'; end if;

  -- ---- a person's own Drive follows how they signed in ----
  -- signed in with Microsoft, only OneDrive connected -> OneDrive
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
  values ('ms-' || su, su, jsonb_build_object('sub', 'ms-' || su, 'email', 'kid@college.edu'), 'azure', now());
  if app.signin_provider(su) <> 'microsoft' then raise exception 'FAIL Microsoft sign-in not seen: %', app.signin_provider(su); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.my_signin_provider() <> 'microsoft' then raise exception 'FAIL my_signin_provider'; end if;
  r := public.homework_file_begin(v_hw, k, 'a.pdf', 'application/pdf', 1000);
  if r ->> 'provider' <> 'onedrive' then raise exception 'FAIL not connected should use the institution storage (OneDrive here): %', r; end if;
  reset role;
  perform public.pmsdrive_save_connection(su, 'Kid@College.edu', 'p-refresh-1', 'approot-1');
  select secret_id into v_sid2 from public.personal_ms_connection where user_id = su;
  perform public.pmsdrive_set_refresh(su, 'p-refresh-2');
  if (select refresh_token from public.pmsdrive_get_token(su)) <> 'p-refresh-2' then raise exception 'FAIL personal refresh rotation'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (select connected from public.my_ms_drive_status()) then raise exception 'FAIL my_ms_drive_status'; end if;
  ok := false; begin perform public.pmsdrive_get_token(su); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a signed-in person read their own token'; end if;
  r := public.homework_file_begin(v_hw, k, 'b.pdf', 'application/pdf', 1000);
  if r ->> 'provider' <> 'onedrive_personal' then raise exception 'FAIL Microsoft sign-in should use own OneDrive: %', r; end if;
  if r -> 'path' -> 0 ->> 'key' not like k || '-%' then raise exception 'FAIL personal OneDrive path should start with the child: %', r -> 'path'; end if;
  reset role;
  if (select owner_user from public.homework_file where id = (r ->> 'id')::bigint) is distinct from su then raise exception 'FAIL owner not recorded'; end if;
  -- also connected to Google, still signed in with Microsoft -> OneDrive
  perform public.pdrive_save_connection(su, 'kid@gmail.com', 'g-refresh', 'g-root');
  if app.personal_provider_for(su) <> 'microsoft' then raise exception 'FAIL Microsoft sign-in should prefer OneDrive'; end if;
  -- signed in with Google later, only OneDrive working -> never OneDrive
  perform public.pdrive_mark_broken(su, 'invalid_grant');
  update auth.identities set last_sign_in_at = now() - interval '1 day' where user_id = su and provider = 'azure';
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
  values ('g-' || su, su, jsonb_build_object('sub', 'g-' || su, 'email', 'kid@gmail.com'), 'google', now());
  if app.signin_provider(su) <> 'google' then raise exception 'FAIL Google sign-in not seen'; end if;
  if app.personal_provider_for(su) is not null then raise exception 'FAIL a Google sign-in used OneDrive: %', app.personal_provider_for(su); end if;
  -- an email sign-in uses whichever is connected (Google first)
  delete from auth.identities where user_id = su;
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
  values (su::text, su, jsonb_build_object('sub', su::text, 'email', 'qa-od-s@example.com'), 'email', now());
  if app.signin_provider(su) <> 'email' then raise exception 'FAIL email sign-in not seen'; end if;
  if app.personal_provider_for(su) <> 'microsoft' then raise exception 'FAIL email sign-in with only OneDrive working'; end if;
  perform public.pdrive_save_connection(su, 'kid@gmail.com', 'g-refresh-2', 'g-root');
  if app.personal_provider_for(su) <> 'google' then raise exception 'FAIL email sign-in should prefer Google when both work'; end if;
  -- a broken OneDrive with a Microsoft sign-in falls back to the institution's storage
  delete from auth.identities where user_id = su;
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
  values ('ms2-' || su, su, jsonb_build_object('sub', 'ms2-' || su), 'azure', now());
  perform public.pmsdrive_mark_broken(su, 'invalid_grant');
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.homework_file_begin(v_hw, k, 'c.pdf', 'application/pdf', 1000) ->> 'provider' <> 'onedrive' then raise exception 'FAIL broken OneDrive should fall back'; end if;
  reset role;

  -- removing the person removes their connection and secret; disconnect removes the institution's
  delete from public.homework_file where uploaded_by in (su, tu) or owner_user = su;
  delete from public.profile where id = su;
  delete from auth.identities where user_id = su;
  delete from auth.users where id = su;
  if exists (select 1 from public.personal_ms_connection where user_id = su) or exists (select 1 from vault.secrets where id = v_sid2) then
    raise exception 'FAIL personal connection or secret left after the person was removed';
  end if;
  select secret_id into v_sid from public.ms_drive_connection where school_id = 8;
  perform public.msdrive_disconnect(8);
  if exists (select 1 from public.ms_drive_connection where school_id = 8) or exists (select 1 from vault.secrets where id = v_sid) then
    raise exception 'FAIL institution disconnect left the row or secret';
  end if;
  raise notice 'PASS onedrive';
end $$;
rollback;
