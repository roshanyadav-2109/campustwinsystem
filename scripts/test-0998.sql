-- Self-test for 0998 (files in our own storage). Rolled back; raises on failure.
--  A. only our storage: a Drive provider, a Drive storage choice or "own Drive" hand-ins are refused by the table;
--  B. hand-ins always go to the institution's storage; sign-in never asks for a Drive;
--  C. the file-open log is written by the server only (anon and signed-in people cannot call it or read it).
do $t$
declare ok boolean; sc bigint; n bigint;
begin
  select id into sc from public.school order by id limit 1;
  ok := false; begin insert into public.file_policy (school_id, storage) values (sc, 'google_drive') on conflict (school_id) do update set storage = 'google_drive';
    exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL Google Drive storage was accepted'; end if;
  ok := false; begin insert into public.file_policy (school_id, student_storage) values (sc, 'own_drive') on conflict (school_id) do update set student_storage = 'own_drive';
    exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL own-Drive hand-ins were accepted'; end if;
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'homework_file_provider_check')) not like '%''r2''%'
     or pg_get_constraintdef((select oid from pg_constraint where conname = 'homework_file_provider_check')) like '%drive%' then
    raise exception 'FAIL homework files may still be kept in a Drive';
  end if;
  if app.student_storage_of(sc) <> 'institution' then raise exception 'FAIL hand-ins not in the institution storage'; end if;
  if app.storage_follows_sign_in_of(sc) then raise exception 'FAIL sign-in still asks for a Drive'; end if;
  if app.personal_provider_for(gen_random_uuid()) is not null then raise exception 'FAIL a personal Drive can still be used'; end if;

  perform public.file_open_log(null, 'campustwin', 'private', 'schools/qa/x.pdf', 'qa', 'media.campustwin.org', 'x.pdf', false, 'test', '203.0.113.9', 'qa', 'IN');
  select count(*) into n from audit.file_open where object_key = 'schools/qa/x.pdf' and reason = 'test' and ip = '203.0.113.9'::inet;
  if n <> 1 then raise exception 'FAIL the open was not logged'; end if;
  if has_function_privilege('anon', 'public.file_open_log(uuid, text, text, text, text, text, text, boolean, text, text, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.file_open_log(uuid, text, text, text, text, text, text, boolean, text, text, text, text)', 'execute') then
    raise exception 'FAIL people can write the file-open log';
  end if;
  if has_table_privilege('authenticated', 'audit.file_open', 'select') or has_table_privilege('anon', 'audit.file_open', 'select') then
    raise exception 'FAIL people can read the file-open log';
  end if;
  raise notice 'PASS 0998';
end $t$;
