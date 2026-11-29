-- Self-test for 0235 on Greenfield (8, a school) and Meridian (11, a college). Rolled back.
--  * a school's hand-ins default to the student's own Drive, a college's to the institution's storage;
--  * a student with no connection falls back to the institution's storage; once connected, their hand-in goes to
--    their own Drive, the path starts with the child's name, and the row belongs to them;
--  * teacher files never go to a personal Drive; a broken connection falls back; the college ignores the connection;
--  * nobody signed in can read the token or the tables; my_drive_status shows only one's own;
--  * only the office can change where hand-ins go; usage counts school copies with our storage;
--  * removing the person removes the connection and its secret.
begin;
do $$ declare tu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  v_t bigint; v_o bigint; v_year bigint; v_sec bigint; v_subj bigint; k bigint; v_hw bigint; r jsonb; v_f bigint; v_sid uuid;
  m_year bigint; m_sec bigint; m_subj bigint; mk bigint; m_t bigint; m_hw bigint; ok boolean; n int; v_bytes bigint;
begin
  insert into auth.users (id, email, aud, role) values (tu, 'qa-pd-t@example.com', 'authenticated', 'authenticated'),
    (su, 'qa-pd-s@example.com', 'authenticated', 'authenticated'), (ou, 'qa-pd-o@example.com', 'authenticated', 'authenticated'),
    (mu, 'qa-pd-m@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA PD Teacher', 'qa-pd-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA PD Office', 'qa-pd-o@example.com', 'office') returning id into v_o;
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select e.section_id, min(e.student_id) into v_sec, k from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year
   group by e.section_id limit 1;
  if v_sec is null then raise exception 'FAIL no Greenfield section to test with'; end if;
  select id into v_subj from public.subject where school_id = 8 limit 1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA PD Teacher', 8, v_t), (ou, 'staff', 'QA PD Office', 8, v_o);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA PD S1', 8, k);
  insert into public.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by)
  values (8, v_year, v_sec, v_subj, 'QA Plants', current_date + 3, v_t) returning id into v_hw;
  delete from public.file_policy where school_id in (8, 11);

  if app.student_storage_of(8) <> 'own_drive' then raise exception 'FAIL a school should default to the student''s own Drive'; end if;
  if app.student_storage_of(11) <> 'institution' then raise exception 'FAIL a college should default to the institution''s storage'; end if;

  -- not connected: falls back to our storage
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.homework_file_begin(v_hw, k, 'a.pdf', 'application/pdf', 1000);
  if r ->> 'provider' <> 'r2' then raise exception 'FAIL not connected should fall back to our storage: %', r; end if;
  if (select count(*) from public.my_drive_status()) <> 0 then raise exception 'FAIL status before connecting'; end if;
  reset role;

  -- connect (the server does this after Google's handshake)
  perform public.pdrive_save_connection(su, 'Kid@Example.com', 'refresh-1', 'root-folder-1');
  select secret_id into v_sid from public.personal_drive_connection where user_id = su;
  if (select refresh_token from public.pdrive_get_token(su)) <> 'refresh-1' then raise exception 'FAIL token does not read back'; end if;
  perform public.pdrive_save_connection(su, 'kid@example.com', 'refresh-2', 'root-folder-2');
  if exists (select 1 from vault.secrets where id = v_sid) then raise exception 'FAIL old secret kept after reconnecting'; end if;
  perform public.pdrive_folder_put(su, 'Asha/2026-27', 'f1');
  if public.pdrive_folder_get(su, 'Asha/2026-27') <> 'f1' then raise exception 'FAIL folder cache'; end if;
  perform public.pdrive_folder_forget(su, 'Asha');
  if public.pdrive_folder_get(su, 'Asha/2026-27') is not null then raise exception 'FAIL folder forget'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (select connected from public.my_drive_status()) or (select google_email from public.my_drive_status()) <> 'kid@example.com' then
    raise exception 'FAIL my_drive_status after connecting';
  end if;
  ok := false; begin perform public.pdrive_get_token(su); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a signed-in person read the token'; end if;
  ok := false; begin perform 1 from public.personal_drive_connection; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a signed-in person read the connection table'; end if;
  r := public.homework_file_begin(v_hw, k, 'b.pdf', 'application/pdf', 2000);
  v_f := (r ->> 'id')::bigint;
  if r ->> 'provider' <> 'gdrive_personal' then raise exception 'FAIL connected hand-in should go to the own Drive: %', r; end if;
  if r -> 'path' -> 0 ->> 'key' not like k || '-%' or r -> 'path' -> -1 ->> 'label' not like '% QA Plants' or r -> 'path' -> 1 ->> 'label' is null then
    raise exception 'FAIL personal path: %', r -> 'path';
  end if;
  if exists (select 1 from jsonb_array_elements(r -> 'path') p where p ->> 'label' = 'Submissions') then raise exception 'FAIL personal path has Submissions'; end if;
  reset role;
  if (select owner_user from public.homework_file where id = v_f) is distinct from su then raise exception 'FAIL owner not recorded'; end if;
  if public.homework_file_ready(v_f, '', 2000, 'application/pdf') is null then raise exception 'FAIL personal ready without a Drive id'; end if;
  if public.homework_file_ready(v_f, 'driveFileId_123', 2000, 'application/pdf') is not null then raise exception 'FAIL personal file not ready'; end if;

  -- usage: personal files apart; a school copy counts with ours
  update public.homework_file set copy_ref = 'k/copy.pdf' where id = v_f;
  select bytes into v_bytes from public.storage_usage(8) where provider = 'r2';
  if coalesce(v_bytes, 0) < 2000 then raise exception 'FAIL copy not counted with our storage'; end if;
  if not exists (select 1 from public.storage_usage(8) where provider = 'gdrive_personal') then raise exception 'FAIL personal files not metered'; end if;

  -- the teacher's own files never go to a personal Drive, even with a connection of their own
  perform public.pdrive_save_connection(tu, 'teacher@example.com', 'refresh-t', 'root-t');
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.homework_file_begin(v_hw, null, 't.pdf', 'application/pdf', 1000);
  if r ->> 'provider' <> 'r2' then raise exception 'FAIL teacher file went to a personal Drive: %', r; end if;
  ok := false; begin perform public.file_student_policy_set('institution', true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher changed where hand-ins go'; end if;
  reset role;

  -- broken connection: back to our storage
  perform public.pdrive_mark_broken(su, 'invalid_grant');
  if exists (select 1 from public.pdrive_get_token(su)) then raise exception 'FAIL broken connection still gives a token'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select connected from public.my_drive_status()) then raise exception 'FAIL broken shows connected'; end if;
  if public.homework_file_begin(v_hw, k, 'c.pdf', 'application/pdf', 1000) ->> 'provider' <> 'r2' then raise exception 'FAIL broken should fall back'; end if;
  reset role;
  perform public.pdrive_save_connection(su, 'kid@example.com', 'refresh-3', 'root-3');

  -- the office switches hand-ins to the institution: the connection is then ignored
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.file_student_policy_set('institution', false);
  if (public.file_student_policy_get() ->> 'student_storage') <> 'institution' or (public.file_student_policy_get() ->> 'keep_copy_after_check')::boolean then
    raise exception 'FAIL policy did not save: %', public.file_student_policy_get();
  end if;
  ok := false; begin perform public.file_student_policy_set('somewhere', true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL bad storage choice accepted'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.homework_file_begin(v_hw, k, 'd.pdf', 'application/pdf', 1000) ->> 'provider' <> 'r2' then raise exception 'FAIL institution choice ignored'; end if;
  reset role;

  -- a college ignores a personal connection by default
  select id into m_year from public.academic_year where school_id = 11 and is_current;
  select e.section_id, min(e.student_id) into m_sec, mk from public.student_enrollment e where e.school_id = 11 and e.academic_year_id = m_year group by e.section_id limit 1;
  select id into m_subj from public.subject where school_id = 11 limit 1;
  select id into m_t from public.staff where school_id = 11 limit 1;
  if m_sec is not null then
    insert into public.profile (id, role, full_name, school_id, student_id) values (mu, 'student', 'QA PD M1', 11, mk);
    insert into public.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by)
    values (11, m_year, m_sec, m_subj, 'QA College', current_date + 3, m_t) returning id into m_hw;
    perform public.pdrive_save_connection(mu, 'col@example.com', 'refresh-m', 'root-m');
    perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
    if public.homework_file_begin(m_hw, mk, 'e.pdf', 'application/pdf', 1000) ->> 'provider' <> 'r2' then raise exception 'FAIL college hand-in went to a personal Drive'; end if;
    reset role;
  end if;

  -- removing the person removes the connection and its secret
  select secret_id into v_sid from public.personal_drive_connection where user_id = su;
  delete from public.homework_file where uploaded_by = su or owner_user = su;
  delete from public.profile where id = su;
  delete from auth.users where id = su;
  if exists (select 1 from public.personal_drive_connection where user_id = su) or exists (select 1 from vault.secrets where id = v_sid) then
    raise exception 'FAIL connection or secret left after the person was removed';
  end if;
  perform public.pdrive_disconnect(tu);
  if exists (select 1 from public.personal_drive_connection where user_id = tu) then raise exception 'FAIL disconnect left the row'; end if;
  raise notice 'PASS personal drive';
end $$;
rollback;
