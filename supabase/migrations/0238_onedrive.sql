-- =============================================================================
-- 0238 — Microsoft OneDrive as file storage, alongside Google Drive (0234, 0235, 0236).
--   ms_drive_connection / ms_drive_folder         : an institution's OneDrive (one per school); the refresh token
--                                                   in the vault; folders the app made, cached by path.
--   personal_ms_connection / personal_ms_folder   : a student's or parent's own OneDrive.
-- The app works only inside its own app folder in OneDrive ("Apps/CampusTwin"); it cannot see anything else.
-- file_policy.storage gains 'microsoft_onedrive'; homework files gain the providers 'onedrive' and
-- 'onedrive_personal'; Drive invites name which provider they are for.
-- A person's own Drive follows how they signed in: someone who signed in with Microsoft uses OneDrive, with
-- Google uses Google Drive (app.personal_provider_for). Token functions are for the app's server only.
-- Safe to run more than once.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Connections and folder caches
-- ---------------------------------------------------------------------------
create table if not exists public.ms_drive_connection (
  school_id      bigint primary key references public.school(id) on delete cascade,
  ms_email       text not null,
  secret_id      uuid not null,
  root_folder_id text not null,
  status         text not null default 'ok' check (status in ('ok', 'broken')),
  broken_reason  text,
  connected_by   uuid references auth.users(id) on delete set null,
  connected_at   timestamptz not null default now()
);
alter table public.ms_drive_connection enable row level security;
revoke all on public.ms_drive_connection from public, anon, authenticated;
grant all on public.ms_drive_connection to service_role;

create table if not exists public.ms_drive_folder (
  school_id bigint not null references public.school(id) on delete cascade,
  path      text not null check (char_length(path) between 1 and 2000),
  folder_id text not null,
  primary key (school_id, path)
);
alter table public.ms_drive_folder enable row level security;
revoke all on public.ms_drive_folder from public, anon, authenticated;
grant all on public.ms_drive_folder to service_role;

create table if not exists public.personal_ms_connection (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  ms_email       text not null,
  secret_id      uuid not null,
  root_folder_id text not null,
  status         text not null default 'ok' check (status in ('ok', 'broken')),
  broken_reason  text,
  connected_at   timestamptz not null default now()
);
alter table public.personal_ms_connection enable row level security;
revoke all on public.personal_ms_connection from public, anon, authenticated;
grant all on public.personal_ms_connection to service_role;

create table if not exists public.personal_ms_folder (
  user_id   uuid not null references auth.users(id) on delete cascade,
  path      text not null check (char_length(path) between 1 and 2000),
  folder_id text not null,
  primary key (user_id, path)
);
alter table public.personal_ms_folder enable row level security;
revoke all on public.personal_ms_folder from public, anon, authenticated;
grant all on public.personal_ms_folder to service_role;

-- When a connection row goes (disconnect, or the school or person is deleted), so does its secret.
create or replace function app.ms_drive_secret_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
drop trigger if exists ms_drive_secret_gone on public.ms_drive_connection;
create trigger ms_drive_secret_gone after delete on public.ms_drive_connection
  for each row execute function app.ms_drive_secret_gone();
drop trigger if exists personal_ms_secret_gone on public.personal_ms_connection;
create trigger personal_ms_secret_gone after delete on public.personal_ms_connection
  for each row execute function app.ms_drive_secret_gone();

-- ---------------------------------------------------------------------------
-- 2. Server-only token and folder functions (institution: msdrive_*, person: pmsdrive_*)
-- ---------------------------------------------------------------------------
create or replace function public.msdrive_save_connection(p_school bigint, p_email text, p_refresh text, p_root text, p_by uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old uuid; v_new uuid;
begin
  if p_school is null or coalesce(btrim(p_refresh), '') = '' or coalesce(btrim(p_root), '') = '' then
    raise exception 'OneDrive connection is incomplete.';
  end if;
  select secret_id into v_old from public.ms_drive_connection where school_id = p_school for update;
  v_new := vault.create_secret(p_refresh, 'msdrive:' || p_school || ':' || gen_random_uuid(), 'CampusTwin OneDrive refresh token');
  insert into public.ms_drive_connection (school_id, ms_email, secret_id, root_folder_id, status, broken_reason, connected_by, connected_at)
    values (p_school, lower(btrim(p_email)), v_new, p_root, 'ok', null, p_by, now())
  on conflict (school_id) do update set ms_email = excluded.ms_email, secret_id = excluded.secret_id,
    root_folder_id = excluded.root_folder_id, status = 'ok', broken_reason = null,
    connected_by = excluded.connected_by, connected_at = now();
  if v_old is not null then delete from vault.secrets where id = v_old; end if;
  delete from public.ms_drive_folder where school_id = p_school;
end $$;

create or replace function public.msdrive_get_token(p_school bigint)
returns table (refresh_token text, root_folder_id text, ms_email text)
language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret, c.root_folder_id, c.ms_email
    from public.ms_drive_connection c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'msdrive:' || c.school_id || ':%'
   where c.school_id = p_school and c.status = 'ok'
$$;

-- Microsoft hands out a new refresh token with each use; the newest replaces the old one in the vault.
create or replace function public.msdrive_set_refresh(p_school bigint, p_refresh text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if coalesce(btrim(p_refresh), '') = '' then return; end if;
  select secret_id into v_id from public.ms_drive_connection where school_id = p_school and status = 'ok';
  if v_id is not null then perform vault.update_secret(v_id, p_refresh); end if;
end $$;

create or replace function public.msdrive_mark_broken(p_school bigint, p_reason text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.ms_drive_connection set status = 'broken', broken_reason = left(coalesce(p_reason, 'Disconnected'), 300)
   where school_id = p_school
$$;

create or replace function public.msdrive_folder_get(p_school bigint, p_path text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select folder_id from public.ms_drive_folder where school_id = p_school and path = p_path
$$;

create or replace function public.msdrive_folder_put(p_school bigint, p_path text, p_folder text)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.ms_drive_folder (school_id, path, folder_id) values (p_school, p_path, p_folder)
  on conflict (school_id, path) do update set folder_id = excluded.folder_id
$$;

create or replace function public.msdrive_folder_forget(p_school bigint, p_path text)
returns void language sql security definer set search_path = public, pg_temp as $$
  delete from public.ms_drive_folder where school_id = p_school and (path = p_path or path like p_path || '/%')
$$;

create or replace function public.msdrive_disconnect(p_school bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.ms_drive_connection where school_id = p_school;   -- the trigger removes the secret
  delete from public.ms_drive_folder where school_id = p_school;
end $$;

create or replace function public.pmsdrive_save_connection(p_user uuid, p_email text, p_refresh text, p_root text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old uuid; v_new uuid;
begin
  if p_user is null or coalesce(btrim(p_refresh), '') = '' or coalesce(btrim(p_root), '') = '' then
    raise exception 'OneDrive connection is incomplete.';
  end if;
  select secret_id into v_old from public.personal_ms_connection where user_id = p_user for update;
  v_new := vault.create_secret(p_refresh, 'pmsdrive:' || p_user || ':' || gen_random_uuid(), 'CampusTwin personal OneDrive refresh token');
  insert into public.personal_ms_connection (user_id, ms_email, secret_id, root_folder_id, status, broken_reason, connected_at)
    values (p_user, lower(btrim(p_email)), v_new, p_root, 'ok', null, now())
  on conflict (user_id) do update set ms_email = excluded.ms_email, secret_id = excluded.secret_id,
    root_folder_id = excluded.root_folder_id, status = 'ok', broken_reason = null, connected_at = now();
  if v_old is not null then delete from vault.secrets where id = v_old; end if;
  delete from public.personal_ms_folder where user_id = p_user;
end $$;

create or replace function public.pmsdrive_get_token(p_user uuid)
returns table (refresh_token text, root_folder_id text, ms_email text)
language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret, c.root_folder_id, c.ms_email
    from public.personal_ms_connection c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'pmsdrive:' || c.user_id || ':%'
   where c.user_id = p_user and c.status = 'ok'
$$;

create or replace function public.pmsdrive_set_refresh(p_user uuid, p_refresh text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if coalesce(btrim(p_refresh), '') = '' then return; end if;
  select secret_id into v_id from public.personal_ms_connection where user_id = p_user and status = 'ok';
  if v_id is not null then perform vault.update_secret(v_id, p_refresh); end if;
end $$;

create or replace function public.pmsdrive_mark_broken(p_user uuid, p_reason text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.personal_ms_connection set status = 'broken', broken_reason = left(coalesce(p_reason, 'Disconnected'), 300)
   where user_id = p_user
$$;

create or replace function public.pmsdrive_folder_get(p_user uuid, p_path text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select folder_id from public.personal_ms_folder where user_id = p_user and path = p_path
$$;

create or replace function public.pmsdrive_folder_put(p_user uuid, p_path text, p_folder text)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.personal_ms_folder (user_id, path, folder_id) values (p_user, p_path, p_folder)
  on conflict (user_id, path) do update set folder_id = excluded.folder_id
$$;

create or replace function public.pmsdrive_folder_forget(p_user uuid, p_path text)
returns void language sql security definer set search_path = public, pg_temp as $$
  delete from public.personal_ms_folder where user_id = p_user and (path = p_path or path like p_path || '/%')
$$;

create or replace function public.pmsdrive_disconnect(p_user uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.personal_ms_connection where user_id = p_user;   -- the trigger removes the secret
  delete from public.personal_ms_folder where user_id = p_user;
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'public.msdrive_save_connection(bigint, text, text, text, uuid)', 'public.msdrive_get_token(bigint)',
    'public.msdrive_set_refresh(bigint, text)', 'public.msdrive_mark_broken(bigint, text)',
    'public.msdrive_folder_get(bigint, text)', 'public.msdrive_folder_put(bigint, text, text)',
    'public.msdrive_folder_forget(bigint, text)', 'public.msdrive_disconnect(bigint)',
    'public.pmsdrive_save_connection(uuid, text, text, text)', 'public.pmsdrive_get_token(uuid)',
    'public.pmsdrive_set_refresh(uuid, text)', 'public.pmsdrive_mark_broken(uuid, text)',
    'public.pmsdrive_folder_get(uuid, text)', 'public.pmsdrive_folder_put(uuid, text, text)',
    'public.pmsdrive_folder_forget(uuid, text)', 'public.pmsdrive_disconnect(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- For the signed-in principal / office: is OneDrive connected, to which account.
create or replace function public.ms_drive_status()
returns table (connected boolean, ms_email text, status text, broken_reason text, connected_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not app.is_admin_scope() then raise exception 'Only the principal or the office can see this.'; end if;
  return query
    select c.status = 'ok', c.ms_email, c.status, c.broken_reason, c.connected_at
      from public.ms_drive_connection c where c.school_id = public.current_school_id();
end $$;
revoke all on function public.ms_drive_status() from public, anon;
grant execute on function public.ms_drive_status() to authenticated;

-- The signed-in person's own OneDrive.
create or replace function public.my_ms_drive_status()
returns table (connected boolean, ms_email text, status text)
language sql stable security definer set search_path = '' as $$
  select c.status = 'ok', c.ms_email, c.status from public.personal_ms_connection c where c.user_id = auth.uid();
$$;
revoke all on function public.my_ms_drive_status() from public, anon;
grant execute on function public.my_ms_drive_status() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. How a person signed in, and whose Drive their own files go to
-- ---------------------------------------------------------------------------
-- 'microsoft', 'google' or 'email' (a magic link, password or phone): the identity they used last.
create or replace function app.signin_provider(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when z.p is null then null when z.p = 'azure' then 'microsoft' when z.p = 'google' then 'google' else 'email' end
    from (select coalesce(
            (select i.provider from auth.identities i where i.user_id = p_user order by i.last_sign_in_at desc nulls last limit 1),
            (select u.raw_app_meta_data ->> 'provider' from auth.users u where u.id = p_user)) as p) z;
$$;

create or replace function public.my_signin_provider() returns text
language sql stable security definer set search_path = '' as $$
  select app.signin_provider(auth.uid());
$$;
revoke all on function public.my_signin_provider() from public, anon;
grant execute on function public.my_signin_provider() to authenticated;

-- Which of the person's own Drives takes their files: the one that matches how they signed in, else whichever
-- is connected (Google first). Null when neither is connected and working.
create or replace function app.personal_provider_for(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  with s as (select app.signin_provider(p_user) as how,
                    exists (select 1 from public.personal_drive_connection c where c.user_id = p_user and c.status = 'ok') as g,
                    exists (select 1 from public.personal_ms_connection c where c.user_id = p_user and c.status = 'ok') as m)
  select case when s.how = 'microsoft' and s.m then 'microsoft'
              when s.how = 'google' and s.g then 'google'
              when s.how = 'microsoft' then null          -- a Microsoft sign-in never uses a Google Drive
              when s.how = 'google' then null             -- and the other way round
              when s.g then 'google'
              when s.m then 'microsoft' end
    from s;
$$;

-- ---------------------------------------------------------------------------
-- 4. Policy and files: the new storage and providers
-- ---------------------------------------------------------------------------
alter table public.file_policy drop constraint if exists file_policy_storage_check;
alter table public.file_policy add constraint file_policy_storage_check check (storage in ('campustwin', 'google_drive', 'microsoft_onedrive'));

alter table public.homework_file drop constraint if exists homework_file_provider_check;
alter table public.homework_file add constraint homework_file_provider_check
  check (provider in ('r2', 'gdrive', 'gdrive_personal', 'onedrive', 'onedrive_personal'));

-- Rebased on 0233: OneDrive is a choice too.
create or replace function public.file_policy_set(p_storage text, p_kinds jsonb, p_max_files int, p_teacher boolean, p_student boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_kinds jsonb := '{}'::jsonb; k text; v jsonb; v_mb int;
begin
  if not (app.is_admin_scope() or app.is_head()) then raise exception 'Only the principal or the office can change file settings.'; end if;
  if p_storage not in ('campustwin', 'google_drive', 'microsoft_onedrive') then raise exception 'Choose where files are kept.'; end if;
  if p_max_files is null or p_max_files not between 1 and 20 then raise exception 'Files per hand-in must be between 1 and 20.'; end if;
  for k, v in select * from jsonb_each(coalesce(p_kinds, '{}'::jsonb)) loop
    if not app.file_kind_defaults() ? k then continue; end if;
    v_mb := (v ->> 'mb')::int;
    if v_mb is null or v_mb not between 1 and 2048 then raise exception 'Size limits must be between 1 and 2048 MB.'; end if;
    v_kinds := v_kinds || jsonb_build_object(k, jsonb_build_object('on', coalesce((v ->> 'on')::boolean, false), 'mb', v_mb));
  end loop;
  insert into public.file_policy (school_id, storage, kinds, max_files, teacher_files, student_files, updated_by, updated_at)
  values (v_school, p_storage, v_kinds, p_max_files, coalesce(p_teacher, true), coalesce(p_student, true), app.my_staff_id(), now())
  on conflict (school_id) do update set storage = excluded.storage, kinds = excluded.kinds, max_files = excluded.max_files,
    teacher_files = excluded.teacher_files, student_files = excluded.student_files, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.file_policy_set(text, jsonb, int, boolean, boolean) from public, anon;
grant execute on function public.file_policy_set(text, jsonb, int, boolean, boolean) to authenticated;

-- Start an upload (rebased on 0235): the institution's OneDrive when it keeps files there; a student's or
-- parent's hand-in in their own Drive (Google or OneDrive, by how they signed in) when the institution allows it.
create or replace function public.homework_file_begin(p_homework bigint, p_student bigint, p_name text, p_mime text, p_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_hw public.homework; v_pol jsonb; v_kind text := app.file_kind(p_mime); v_lim jsonb; v_name text := btrim(coalesce(p_name, ''));
  v_count int; v_max int; v_id bigint; v_path jsonb; v_year text; v_cls public.class; v_prog public.programme; v_sec text;
  v_sem int; v_subj text; v_subj_code text; v_roll int; v_student text; v_provider text; v_mid jsonb; v_own text;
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

  v_provider := case v_pol ->> 'storage' when 'google_drive' then 'gdrive' when 'microsoft_onedrive' then 'onedrive' else 'r2' end;
  if p_student is not null and app.student_storage_of(v_hw.school_id) = 'own_drive' then
    v_own := app.personal_provider_for(auth.uid());
    if v_own = 'google' then v_provider := 'gdrive_personal';
    elsif v_own = 'microsoft' then v_provider := 'onedrive_personal';
    end if;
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

  if v_provider in ('gdrive_personal', 'onedrive_personal') then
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
          case when v_provider in ('gdrive_personal', 'onedrive_personal') then auth.uid() end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'provider', v_provider, 'school_id', v_hw.school_id, 'kind', v_kind, 'path', v_path);
end $$;
revoke all on function public.homework_file_begin(bigint, bigint, text, text, bigint) from public, anon;
grant execute on function public.homework_file_begin(bigint, bigint, text, text, bigint) to authenticated;

-- The upload has landed (rebased on 0235; every Drive kind needs its file id).
create or replace function public.homework_file_ready(p_id bigint, p_ref text, p_real_size bigint, p_mime text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_f public.homework_file; v_lim jsonb; v_kind text := app.file_kind(p_mime);
begin
  select * into v_f from public.homework_file where id = p_id and status = 'pending' for update;
  if not found then return 'This upload has expired. Please try again.'; end if;
  if v_f.provider = 'r2' and v_f.ref is distinct from p_ref then return 'This upload does not match.'; end if;
  if v_f.provider in ('gdrive', 'gdrive_personal') and coalesce(p_ref, '') = '' then return 'The file did not reach Google Drive.'; end if;
  if v_f.provider in ('onedrive', 'onedrive_personal') and coalesce(p_ref, '') = '' then return 'The file did not reach OneDrive.'; end if;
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

-- ---------------------------------------------------------------------------
-- 5. Invites name their provider (rebased on 0236)
-- ---------------------------------------------------------------------------
alter table public.drive_invite add column if not exists provider text not null default 'google';
alter table public.drive_invite drop constraint if exists drive_invite_provider_check;
alter table public.drive_invite add constraint drive_invite_provider_check check (provider in ('google', 'microsoft'));

drop function if exists public.drive_invite_create(text, text, text);
create or replace function public.drive_invite_create(p_email text, p_token_hash text, p_link text, p_provider text default 'google') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_email text := lower(btrim(coalesce(p_email, '')));
  v_id bigint; v_note bigint; v_mail record; v_name text; v_emailed boolean := false;
  v_prov text := coalesce(p_provider, 'google'); v_what text;
begin
  if v_prov not in ('google', 'microsoft') then raise exception 'Choose Google Drive or OneDrive.'; end if;
  v_what := case v_prov when 'microsoft' then 'OneDrive' else 'Google Drive' end;
  if v_school is null or v_staff is null or not app.is_admin_scope() then raise exception 'Only the principal or the office can invite someone to connect %.', v_what; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then raise exception 'Enter a valid email address.'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'Could not make the invite. Please try again.'; end if;
  if coalesce(p_link, '') !~ '^https://' or char_length(p_link) > 300 then raise exception 'Could not make the invite. Please try again.'; end if;
  if (select count(*) from public.drive_invite i where i.school_id = v_school and i.created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many invites today. Try again tomorrow.';
  end if;

  update public.drive_invite set cancelled_at = now()
   where school_id = v_school and used_at is null and cancelled_at is null;
  insert into public.drive_invite (school_id, email, token_hash, created_by, created_user, provider)
  values (v_school, v_email, p_token_hash, v_staff, auth.uid(), v_prov) returning id into v_id;

  select s.name into v_name from public.school s where s.id = v_school;
  select * into v_mail from public.notification_setting ns where ns.school_id = v_school and ns.channel = 'email' and ns.provider <> 'off';
  if found then
    insert into public.notification (school_id, staff_id, event_key, title, body, link, dedupe_key)
    values (v_school, v_staff, 'drive_invite', left(v_what || ' invite sent to ' || v_email, 200),
            'The invite link works once and for 7 days.', '/dashboard/settings/files', 'drive_invite:' || v_id)
    returning id into v_note;
    insert into public.notification_delivery (school_id, notification_id, channel, provider, to_address, subject, body, status)
    values (v_school, v_note, 'email', v_mail.provider, v_email,
            left(coalesce(v_name, 'CampusTwin') || ': please connect ' || v_what || ' for homework files', 200),
            left(coalesce(v_name, 'Your institution') || ' would like homework files to be kept in a ' || v_what || ' you look after. '
              || 'Open this link, sign in with that ' || case v_prov when 'microsoft' then 'Microsoft' else 'Google' end || ' account and allow access: ' || p_link
              || E'\n\nCampusTwin can only see the folder it makes; nothing else in the Drive. The link works once and for 7 days.', 2000),
            'queued');
    update public.drive_invite set emailed = true where id = v_id;
    v_emailed := true;
  end if;
  return jsonb_build_object('id', v_id, 'emailed', v_emailed);
end $$;
revoke all on function public.drive_invite_create(text, text, text, text) from public, anon;
grant execute on function public.drive_invite_create(text, text, text, text) to authenticated;

drop function if exists public.drive_invites();
create or replace function public.drive_invites()
returns table (id bigint, email text, created_at timestamptz, expires_at timestamptz, state text, emailed boolean, by_name text, provider text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.email, i.created_at, i.expires_at,
         case when i.used_at is not null then 'used' when i.cancelled_at is not null then 'cancelled'
              when i.expires_at <= now() then 'expired' else 'waiting' end,
         i.emailed, s.full_name, i.provider
    from public.drive_invite i left join public.staff s on s.id = i.created_by
   where i.school_id = public.current_school_id() and app.is_admin_scope()
   order by i.created_at desc limit 5;
$$;
revoke all on function public.drive_invites() from public, anon;
grant execute on function public.drive_invites() to authenticated;

drop function if exists public.drive_invite_open(text);
create or replace function public.drive_invite_open(p_token_hash text)
returns table (id bigint, school_id bigint, school_name text, email text, created_by bigint, created_user uuid, provider text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.school_id, sc.name, i.email, i.created_by, i.created_user, i.provider
    from public.drive_invite i join public.school sc on sc.id = i.school_id
   where i.token_hash = p_token_hash and i.used_at is null and i.cancelled_at is null and i.expires_at > now();
$$;
revoke all on function public.drive_invite_open(text) from public, anon, authenticated;
grant execute on function public.drive_invite_open(text) to service_role;

notify pgrst, 'reload schema';
