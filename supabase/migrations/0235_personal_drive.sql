-- =============================================================================
-- 0235  Homework in the student's (or parent's) own Google Drive
-- A student or parent can connect their own Google account from the homework page.
-- When the institution lets hand-ins go to "the student's own Drive", their files go
-- into "CampusTwin / <child> / <year> / <class> / <section> / <subject> / Homework /
-- <due date title>" in that Drive. Anyone not connected uploads to the institution's
-- storage instead. Teacher files always stay in the institution's storage.
-- Because the student owns the file, CampusTwin notes its fingerprint (checksum),
-- marks it when it disappears, and can keep a school copy once the teacher has checked it.
--   personal_drive_connection : one per signed-in person; refresh token in the vault.
--   personal_drive_folder     : cache of folders the app made in that Drive.
-- Tables and token functions are for the app's server only. Safe to run more than once.
-- =============================================================================

create table if not exists public.personal_drive_connection (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  google_email   text not null,
  secret_id      uuid not null,
  root_folder_id text not null,
  status         text not null default 'ok' check (status in ('ok', 'broken')),
  broken_reason  text,
  connected_at   timestamptz not null default now()
);
alter table public.personal_drive_connection enable row level security;
revoke all on public.personal_drive_connection from public, anon, authenticated;
grant all on public.personal_drive_connection to service_role;

create table if not exists public.personal_drive_folder (
  user_id   uuid not null references auth.users(id) on delete cascade,
  path      text not null check (char_length(path) between 1 and 2000),
  folder_id text not null,
  primary key (user_id, path)
);
alter table public.personal_drive_folder enable row level security;
revoke all on public.personal_drive_folder from public, anon, authenticated;
grant all on public.personal_drive_folder to service_role;

-- When a person's auth user goes, so does the refresh token kept for them.
create or replace function app.personal_drive_secret_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
drop trigger if exists personal_drive_secret_gone on public.personal_drive_connection;
create trigger personal_drive_secret_gone after delete on public.personal_drive_connection
  for each row execute function app.personal_drive_secret_gone();

create or replace function public.pdrive_save_connection(p_user uuid, p_email text, p_refresh text, p_root text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old uuid; v_new uuid;
begin
  if p_user is null or coalesce(btrim(p_refresh), '') = '' or coalesce(btrim(p_root), '') = '' then
    raise exception 'Drive connection is incomplete.';
  end if;
  select secret_id into v_old from public.personal_drive_connection where user_id = p_user for update;
  v_new := vault.create_secret(p_refresh, 'pdrive:' || p_user || ':' || gen_random_uuid(), 'CampusTwin personal Google Drive refresh token');
  insert into public.personal_drive_connection (user_id, google_email, secret_id, root_folder_id, status, broken_reason, connected_at)
    values (p_user, lower(btrim(p_email)), v_new, p_root, 'ok', null, now())
  on conflict (user_id) do update set google_email = excluded.google_email, secret_id = excluded.secret_id,
    root_folder_id = excluded.root_folder_id, status = 'ok', broken_reason = null, connected_at = now();
  if v_old is not null then delete from vault.secrets where id = v_old; end if;
  delete from public.personal_drive_folder where user_id = p_user;
end $$;

create or replace function public.pdrive_get_token(p_user uuid)
returns table (refresh_token text, root_folder_id text, google_email text)
language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret, c.root_folder_id, c.google_email
    from public.personal_drive_connection c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'pdrive:' || c.user_id || ':%'
   where c.user_id = p_user and c.status = 'ok'
$$;

create or replace function public.pdrive_mark_broken(p_user uuid, p_reason text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.personal_drive_connection set status = 'broken', broken_reason = left(coalesce(p_reason, 'Disconnected'), 300)
   where user_id = p_user
$$;

create or replace function public.pdrive_folder_get(p_user uuid, p_path text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select folder_id from public.personal_drive_folder where user_id = p_user and path = p_path
$$;

create or replace function public.pdrive_folder_put(p_user uuid, p_path text, p_folder text)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.personal_drive_folder (user_id, path, folder_id) values (p_user, p_path, p_folder)
  on conflict (user_id, path) do update set folder_id = excluded.folder_id
$$;

create or replace function public.pdrive_folder_forget(p_user uuid, p_path text)
returns void language sql security definer set search_path = public, pg_temp as $$
  delete from public.personal_drive_folder where user_id = p_user and (path = p_path or path like p_path || '/%')
$$;

create or replace function public.pdrive_disconnect(p_user uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.personal_drive_connection where user_id = p_user;   -- the trigger removes the secret
  delete from public.personal_drive_folder where user_id = p_user;
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'public.pdrive_save_connection(uuid, text, text, text)', 'public.pdrive_get_token(uuid)',
    'public.pdrive_mark_broken(uuid, text)', 'public.pdrive_folder_get(uuid, text)',
    'public.pdrive_folder_put(uuid, text, text)', 'public.pdrive_folder_forget(uuid, text)', 'public.pdrive_disconnect(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- The signed-in person's own connection.
create or replace function public.my_drive_status()
returns table (connected boolean, google_email text, status text)
language sql stable security definer set search_path = '' as $$
  select c.status = 'ok', c.google_email, c.status from public.personal_drive_connection c where c.user_id = auth.uid();
$$;
revoke all on function public.my_drive_status() from public, anon;
grant execute on function public.my_drive_status() to authenticated;

-- ---- Policy: where hand-ins go, and whether a school copy is kept ----
alter table public.file_policy add column if not exists student_storage text check (student_storage in ('institution', 'own_drive'));
alter table public.file_policy add column if not exists keep_copy_after_check boolean not null default true;

-- Schools default to the student's own Drive; colleges and university campuses to the institution's storage.
create or replace function app.student_storage_of(p_school bigint) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(p.student_storage,
           case when s.institution_type = 'college' or s.university_id is not null then 'institution' else 'own_drive' end)
    from public.school s left join public.file_policy p on p.school_id = s.id
   where s.id = p_school;
$$;

create or replace function public.file_student_policy_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('student_storage', app.student_storage_of(public.current_school_id()),
                            'keep_copy_after_check', coalesce((select p.keep_copy_after_check from public.file_policy p where p.school_id = public.current_school_id()), true))
   where public.current_school_id() is not null;
$$;
revoke all on function public.file_student_policy_get() from public, anon;
grant execute on function public.file_student_policy_get() to authenticated;

create or replace function public.file_student_policy_set(p_student_storage text, p_keep_copy boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not (app.is_admin_scope() or app.is_head()) then raise exception 'Only the principal or the office can change file settings.'; end if;
  if p_student_storage not in ('institution', 'own_drive') then raise exception 'Choose where hand-ins are kept.'; end if;
  insert into public.file_policy (school_id, student_storage, keep_copy_after_check, updated_by, updated_at)
  values (v_school, p_student_storage, coalesce(p_keep_copy, true), app.my_staff_id(), now())
  on conflict (school_id) do update set student_storage = excluded.student_storage, keep_copy_after_check = excluded.keep_copy_after_check,
    updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.file_student_policy_set(text, boolean) from public, anon;
grant execute on function public.file_student_policy_set(text, boolean) to authenticated;

-- ---- Files: a third place, and what we know about files the student owns ----
alter table public.homework_file drop constraint if exists homework_file_provider_check;
alter table public.homework_file add constraint homework_file_provider_check check (provider in ('r2', 'gdrive', 'gdrive_personal'));
alter table public.homework_file add column if not exists owner_user uuid references auth.users(id) on delete set null;
alter table public.homework_file add column if not exists checksum text;
alter table public.homework_file add column if not exists missing_at timestamptz;
alter table public.homework_file add column if not exists copy_ref text;
alter table public.homework_file add column if not exists copy_key text;   -- where a school copy would go (set when the upload starts)
create index if not exists homework_file_owner_idx on public.homework_file (owner_user) where owner_user is not null;

-- Start an upload (rebased on 0233): a student's or parent's hand-in goes to their own Drive when the
-- institution allows it and they have connected one; otherwise to the institution's storage.
create or replace function public.homework_file_begin(p_homework bigint, p_student bigint, p_name text, p_mime text, p_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_hw public.homework; v_pol jsonb; v_kind text := app.file_kind(p_mime); v_lim jsonb; v_name text := btrim(coalesce(p_name, ''));
  v_count int; v_max int; v_id bigint; v_path jsonb; v_year text; v_cls public.class; v_prog public.programme; v_sec text;
  v_sem int; v_subj text; v_subj_code text; v_roll int; v_student text; v_provider text; v_mid jsonb;
begin
  select * into v_hw from public.homework where id = p_homework;
  if not found or v_hw.school_id is distinct from public.current_school_id() then raise exception 'This homework no longer exists.'; end if;
  v_pol := app.file_policy_of(v_hw.school_id);

  if p_student is null then
    if app.my_staff_id() is null or v_hw.created_by is distinct from app.my_staff_id() then
      raise exception 'Only the teacher who set this homework can attach files to it.';
    end if;
    if not (v_pol ->> 'teacher_files')::boolean then raise exception 'Your institution has switched off files on homework.'; end if;
    v_max := greatest((v_pol ->> 'max_files')::int, 10);
  else
    if not app.owns_student(p_student) then raise exception 'You can only add files for yourself or your own child.'; end if;
    select e.roll_no into v_roll from public.student_enrollment e
     where e.student_id = p_student and e.section_id = v_hw.section_id and e.academic_year_id = v_hw.academic_year_id;
    if not found then raise exception 'This homework was not set for this student.'; end if;
    if exists (select 1 from public.homework_submission s where s.homework_id = p_homework and s.student_id = p_student and s.checked_at is not null) then
      raise exception 'This homework has already been checked and cannot be changed.';
    end if;
    if not (v_pol ->> 'student_files')::boolean then raise exception 'Your institution does not take files with homework. Add a link instead.'; end if;
    v_max := (v_pol ->> 'max_files')::int;
  end if;

  if v_name = '' or char_length(v_name) > 200 then raise exception 'The file needs a name under 200 characters.'; end if;
  v_lim := v_pol -> 'kinds' -> v_kind;
  if v_kind is null or v_lim is null or not (v_lim ->> 'on')::boolean then
    raise exception 'This kind of file is not allowed. Allowed: %.',
      coalesce((select string_agg(case k when 'pdf' then 'PDF' when 'word' then 'Word' when 'excel' then 'Excel' when 'powerpoint' then 'PowerPoint'
                 when 'text' then 'text' when 'image' then 'photos' when 'video' then 'video' when 'audio' then 'audio' else 'zip' end, ', ' order by k)
                from jsonb_each(v_pol -> 'kinds') as x(k, v) where (v ->> 'on')::boolean), 'none');
  end if;
  if p_size is null or p_size <= 0 then raise exception 'The file is empty.'; end if;
  if p_size > (v_lim ->> 'mb')::bigint * 1048576 then raise exception 'The file is over % MB, the limit for this kind of file.', v_lim ->> 'mb'; end if;

  select count(*) into v_count from public.homework_file f
   where f.homework_id = p_homework and f.student_id is not distinct from p_student
     and (f.status = 'ready' or f.created_at > now() - interval '1 hour');
  if v_count >= v_max then raise exception 'You can attach up to % files here. Remove one to add another.', v_max; end if;

  v_provider := case when v_pol ->> 'storage' = 'google_drive' then 'gdrive' else 'r2' end;
  if p_student is not null and app.student_storage_of(v_hw.school_id) = 'own_drive'
     and exists (select 1 from public.personal_drive_connection c where c.user_id = auth.uid() and c.status = 'ok') then
    v_provider := 'gdrive_personal';
  end if;

  -- the folder tree
  select y.name into v_year from public.academic_year y where y.id = v_hw.academic_year_id;
  select c.* into v_cls from public.section s join public.class c on c.id = s.class_id where s.id = v_hw.section_id;
  select s.name into v_sec from public.section s where s.id = v_hw.section_id;
  select su.name, coalesce(nullif(btrim(su.code), ''), co.code) into v_subj, v_subj_code
    from public.subject su left join public.course co on co.id = su.course_id where su.id = v_hw.subject_id;
  if v_cls.programme_id is not null then
    select * into v_prog from public.programme where id = v_cls.programme_id;
    select (coalesce(v_cls.year_no, 1) - 1) * 2 + case when sm.kind = 'even' then 2 else 1 end into v_sem
      from public.semester sm where sm.school_id = v_hw.school_id and sm.academic_year_id = v_hw.academic_year_id
      order by (v_hw.due_date between sm.starts_on and sm.ends_on) desc, sm.is_current desc, sm.starts_on desc limit 1;
  end if;
  if p_student is not null then select st.full_name into v_student from public.student st where st.id = p_student; end if;

  -- year / class (or programme / semester) / section / subject / Homework / <due title>
  v_mid := jsonb_build_array(jsonb_build_object('label', coalesce(v_year, 'Year'), 'key', coalesce(v_year, 'year')));
  if v_prog.id is not null then
    v_mid := v_mid || jsonb_build_array(
      jsonb_build_object('label', v_prog.name, 'key', coalesce(nullif(v_prog.code, ''), v_prog.name) || '-' || v_prog.id),
      jsonb_build_object('label', 'Semester ' || coalesce(v_sem, 1), 'key', 'semester-' || coalesce(v_sem, 1)));
  else
    v_mid := v_mid || jsonb_build_array(jsonb_build_object('label', coalesce(v_cls.name, 'Class'), 'key', coalesce(v_cls.name, 'class') || '-' || v_cls.id));
  end if;
  v_mid := v_mid || jsonb_build_array(
    jsonb_build_object('label', 'Section ' || coalesce(v_sec, ''), 'key', coalesce(v_sec, 'section') || '-' || v_hw.section_id),
    jsonb_build_object('label', coalesce(v_subj, 'Subject') || coalesce(' (' || v_subj_code || ')', ''), 'key', coalesce(v_subj, 'subject') || '-' || v_hw.subject_id),
    jsonb_build_object('label', 'Homework', 'key', 'homework'),
    jsonb_build_object('label', to_char(v_hw.due_date, 'YYYY-MM-DD') || ' ' || v_hw.title, 'key', v_hw.id || '-' || left(v_hw.title, 40)));

  if v_provider = 'gdrive_personal' then
    -- in the person's own "CampusTwin" folder: <child> first, so a parent with two children stays tidy
    v_path := jsonb_build_array(jsonb_build_object('label', coalesce(v_student, 'Student'), 'key', p_student || '-' || left(coalesce(v_student, 'student'), 40))) || v_mid;
  elsif p_student is null then
    v_path := v_mid || jsonb_build_array(jsonb_build_object('label', 'Teacher files', 'key', 'teacher'));
  else
    v_path := v_mid || jsonb_build_array(
      jsonb_build_object('label', 'Submissions', 'key', 'submissions'),
      jsonb_build_object('label', coalesce(v_roll::text || ' - ', '') || coalesce(v_student, 'Student'), 'key', p_student || '-' || left(coalesce(v_student, 'student'), 40)));
  end if;

  insert into public.homework_file (school_id, homework_id, student_id, provider, name, mime, kind, declared_size, uploaded_by, owner_user)
  values (v_hw.school_id, p_homework, p_student, v_provider, v_name, lower(split_part(p_mime, ';', 1)), v_kind, p_size, auth.uid(),
          case when v_provider = 'gdrive_personal' then auth.uid() end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'provider', v_provider, 'school_id', v_hw.school_id, 'kind', v_kind, 'path', v_path);
end $$;
revoke all on function public.homework_file_begin(bigint, bigint, text, text, bigint) from public, anon;
grant execute on function public.homework_file_begin(bigint, bigint, text, text, bigint) to authenticated;

-- The upload has landed (rebased on 0233; a Drive file of either kind needs its id).
create or replace function public.homework_file_ready(p_id bigint, p_ref text, p_real_size bigint, p_mime text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_f public.homework_file; v_lim jsonb; v_kind text := app.file_kind(p_mime);
begin
  select * into v_f from public.homework_file where id = p_id and status = 'pending' for update;
  if not found then return 'This upload has expired. Please try again.'; end if;
  if v_f.provider = 'r2' and v_f.ref is distinct from p_ref then return 'This upload does not match.'; end if;
  if v_f.provider in ('gdrive', 'gdrive_personal') and coalesce(p_ref, '') = '' then return 'The file did not reach Google Drive.'; end if;
  v_lim := app.file_policy_of(v_f.school_id) -> 'kinds' -> v_kind;
  if p_real_size is null or p_real_size <= 0 then return 'The file did not arrive. Please try again.'; end if;
  if v_kind is null or v_lim is null or not (v_lim ->> 'on')::boolean then return 'This kind of file is not allowed.'; end if;
  if p_real_size > (v_lim ->> 'mb')::bigint * 1048576 then return format('The file is over %s MB, the limit for this kind of file.', v_lim ->> 'mb'); end if;
  update public.homework_file set status = 'ready', ready_at = now(), ref = p_ref, size = p_real_size, kind = v_kind, mime = lower(split_part(p_mime, ';', 1))
   where id = p_id;
  return null;
end $$;
revoke all on function public.homework_file_ready(bigint, text, bigint, text) from public, anon, authenticated;
grant execute on function public.homework_file_ready(bigint, text, bigint, text) to service_role;

-- Metering (rebased on 0233): files in a student's own Drive are listed apart, and school copies of
-- them count with CampusTwin storage.
create or replace function public.storage_usage(p_school bigint)
returns table (provider text, files bigint, bytes bigint)
language sql stable security definer set search_path = '' as $$
  select x.provider, sum(x.files)::bigint, sum(x.bytes)::bigint from (
    select f.provider, count(*) as files, coalesce(sum(f.size), 0) as bytes from public.homework_file f
     where f.school_id = p_school and f.status = 'ready' group by f.provider
    union all
    select 'r2', count(*), coalesce(sum(f.size), 0) from public.homework_file f
     where f.school_id = p_school and f.status = 'ready' and f.copy_ref is not null
  ) x group by x.provider having sum(x.files) > 0;
$$;
revoke all on function public.storage_usage(bigint) from public, anon, authenticated;
grant execute on function public.storage_usage(bigint) to service_role;

notify pgrst, 'reload schema';
