-- =============================================================================
-- 0233  Files on homework
-- Teachers attach files when they set homework; students (or a parent) attach
-- files when they hand it in. Each institution chooses where files are kept
-- (CampusTwin storage or its own Google Drive), which kinds of file are allowed,
-- the size limit per kind and how many files a hand-in may carry.
-- The browser uploads straight to the storage; the database only keeps a row per
-- file and checks who may add, see or remove it. Every file gets a place in a
-- readable folder tree: year / class (or programme / semester) / section /
-- subject / Homework / <due date title> / Teacher files | Submissions / <roll - name>.
-- =============================================================================

-- ---- Policy: one row per institution ----
create table if not exists public.file_policy (
  school_id      bigint primary key references public.school(id) on delete cascade,
  storage        text not null default 'campustwin' check (storage in ('campustwin', 'google_drive')),
  kinds          jsonb not null default '{}'::jsonb,
  max_files      smallint not null default 5 check (max_files between 1 and 20),
  teacher_files  boolean not null default true,
  student_files  boolean not null default true,
  updated_by     bigint references public.staff(id) on delete set null,
  updated_at     timestamptz not null default now()
);
alter table public.file_policy enable row level security;
revoke all on public.file_policy from anon, authenticated;
grant all on public.file_policy to service_role;

-- The kinds a file can be, with the default switch and size limit (MB).
create or replace function app.file_kind_defaults() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"pdf":{"on":true,"mb":25},"word":{"on":true,"mb":25},"excel":{"on":true,"mb":25},"powerpoint":{"on":true,"mb":25},
           "text":{"on":true,"mb":5},"image":{"on":false,"mb":10},"video":{"on":false,"mb":200},
           "audio":{"on":false,"mb":50},"zip":{"on":false,"mb":50}}'::jsonb;
$$;

-- What kind of file a content type is; null when it is not one we take.
create or replace function app.file_kind(p_mime text) returns text
language sql immutable set search_path = '' as $$
  select case
    when m = 'application/pdf' then 'pdf'
    when m in ('application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
               'application/vnd.oasis.opendocument.text', 'application/rtf') then 'word'
    when m in ('application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
               'application/vnd.oasis.opendocument.spreadsheet', 'text/csv') then 'excel'
    when m in ('application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
               'application/vnd.oasis.opendocument.presentation') then 'powerpoint'
    when m = 'text/plain' then 'text'
    when m in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif') then 'image'
    when m in ('video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'video/3gpp', 'video/x-msvideo') then 'video'
    when m in ('audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/aac') then 'audio'
    when m in ('application/zip', 'application/x-zip-compressed', 'application/x-7z-compressed', 'application/vnd.rar', 'application/x-rar-compressed') then 'zip'
  end from (select lower(split_part(coalesce(p_mime, ''), ';', 1)) as m) x;
$$;

-- The institution's policy with every kind filled in (defaults where not set).
create or replace function app.file_policy_of(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'storage', coalesce(p.storage, 'campustwin'),
    'kinds', (select jsonb_object_agg(k, jsonb_build_object(
                 'on', coalesce((p.kinds -> k ->> 'on')::boolean, (d.v ->> 'on')::boolean),
                 'mb', coalesce((p.kinds -> k ->> 'mb')::int, (d.v ->> 'mb')::int)))
              from jsonb_each(app.file_kind_defaults()) as d(k, v)),
    'max_files', coalesce(p.max_files, 5),
    'teacher_files', coalesce(p.teacher_files, true),
    'student_files', coalesce(p.student_files, true))
  from (select 1) one left join public.file_policy p on p.school_id = p_school;
$$;

-- ---- Files ----
create table if not exists public.homework_file (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  homework_id   bigint not null references public.homework(id) on delete cascade,
  student_id    bigint references public.student(id) on delete cascade,   -- null: the teacher's file
  provider      text not null check (provider in ('r2', 'gdrive')),
  ref           text,          -- the storage key, or the Drive file id once uploaded
  folder_ref    text,          -- Drive: the folder the file must land in
  name          text not null check (char_length(name) between 1 and 200),
  mime          text not null,
  kind          text not null,
  declared_size bigint not null check (declared_size > 0),
  size          bigint,
  status        text not null default 'pending' check (status in ('pending', 'ready')),
  uploaded_by   uuid not null,
  created_at    timestamptz not null default now(),
  ready_at      timestamptz
);
create index if not exists homework_file_hw_idx on public.homework_file (homework_id, student_id);
create index if not exists homework_file_school_idx on public.homework_file (school_id, provider) where status = 'ready';
alter table public.homework_file enable row level security;
revoke all on public.homework_file from anon, authenticated;
grant all on public.homework_file to service_role;

-- May the caller see the files of this homework (all of them, or only the teacher's and their own child's)?
create or replace function app.homework_reader(p_hw public.homework) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_hw.school_id is distinct from public.current_school_id() then null
    when app.is_admin_scope() or p_hw.created_by = app.my_staff_id()
         or p_hw.section_id in (select app.my_taught_sections()) or p_hw.section_id in (select app.my_ct_sections()) then 'all'
    when exists (select 1 from public.student_enrollment e where e.section_id = p_hw.section_id and e.academic_year_id = p_hw.academic_year_id
                  and e.student_id in (select app.my_owned_students())) then 'own'
  end;
$$;

-- Start an upload: checks, then a pending row and the folder it belongs in.
create or replace function public.homework_file_begin(p_homework bigint, p_student bigint, p_name text, p_mime text, p_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_hw public.homework; v_pol jsonb; v_kind text := app.file_kind(p_mime); v_lim jsonb; v_name text := btrim(coalesce(p_name, ''));
  v_count int; v_max int; v_id bigint; v_path jsonb; v_year text; v_cls public.class; v_prog public.programme; v_sec text;
  v_sem int; v_subj text; v_subj_code text; v_roll int; v_student text;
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

  v_path := jsonb_build_array(jsonb_build_object('label', coalesce(v_year, 'Year'), 'key', coalesce(v_year, 'year')));
  if v_prog.id is not null then
    v_path := v_path || jsonb_build_array(
      jsonb_build_object('label', v_prog.name, 'key', coalesce(nullif(v_prog.code, ''), v_prog.name) || '-' || v_prog.id),
      jsonb_build_object('label', 'Semester ' || coalesce(v_sem, 1), 'key', 'semester-' || coalesce(v_sem, 1)));
  else
    v_path := v_path || jsonb_build_array(jsonb_build_object('label', coalesce(v_cls.name, 'Class'), 'key', coalesce(v_cls.name, 'class') || '-' || v_cls.id));
  end if;
  v_path := v_path || jsonb_build_array(
    jsonb_build_object('label', 'Section ' || coalesce(v_sec, ''), 'key', coalesce(v_sec, 'section') || '-' || v_hw.section_id),
    jsonb_build_object('label', coalesce(v_subj, 'Subject') || coalesce(' (' || v_subj_code || ')', ''), 'key', coalesce(v_subj, 'subject') || '-' || v_hw.subject_id),
    jsonb_build_object('label', 'Homework', 'key', 'homework'),
    jsonb_build_object('label', to_char(v_hw.due_date, 'YYYY-MM-DD') || ' ' || v_hw.title, 'key', v_hw.id || '-' || left(v_hw.title, 40)));
  if p_student is null then
    v_path := v_path || jsonb_build_array(jsonb_build_object('label', 'Teacher files', 'key', 'teacher'));
  else
    select st.full_name into v_student from public.student st where st.id = p_student;
    v_path := v_path || jsonb_build_array(
      jsonb_build_object('label', 'Submissions', 'key', 'submissions'),
      jsonb_build_object('label', coalesce(v_roll::text || ' - ', '') || coalesce(v_student, 'Student'), 'key', p_student || '-' || left(coalesce(v_student, 'student'), 40)));
  end if;

  insert into public.homework_file (school_id, homework_id, student_id, provider, name, mime, kind, declared_size, uploaded_by)
  values (v_hw.school_id, p_homework, p_student, case when v_pol ->> 'storage' = 'google_drive' then 'gdrive' else 'r2' end,
          v_name, lower(split_part(p_mime, ';', 1)), v_kind, p_size, auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'provider', case when v_pol ->> 'storage' = 'google_drive' then 'gdrive' else 'r2' end,
    'school_id', v_hw.school_id, 'kind', v_kind, 'path', v_path);
end $$;
revoke all on function public.homework_file_begin(bigint, bigint, text, text, bigint) from public, anon;
grant execute on function public.homework_file_begin(bigint, bigint, text, text, bigint) to authenticated;

-- The server notes where the upload goes (storage key, or Drive folder) while it is pending.
create or replace function public.homework_file_target(p_id bigint, p_ref text, p_folder text) returns void
language sql security definer set search_path = '' as $$
  update public.homework_file set ref = coalesce(p_ref, ref), folder_ref = coalesce(p_folder, folder_ref) where id = p_id and status = 'pending';
$$;
revoke all on function public.homework_file_target(bigint, text, text) from public, anon, authenticated;
grant execute on function public.homework_file_target(bigint, text, text) to service_role;

-- The pending upload of the caller, for the finishing step.
create or replace function public.homework_file_pending(p_id bigint)
returns table (provider text, ref text, folder_ref text, school_id bigint, kind text)
language sql stable security definer set search_path = '' as $$
  select f.provider, f.ref, f.folder_ref, f.school_id, f.kind from public.homework_file f
   where f.id = p_id and f.status = 'pending' and f.uploaded_by = auth.uid() and f.school_id = public.current_school_id();
$$;
revoke all on function public.homework_file_pending(bigint) from public, anon;
grant execute on function public.homework_file_pending(bigint) to authenticated;

-- The upload has landed: check what really arrived. Returns null when fine, else the reason (the server then removes it).
create or replace function public.homework_file_ready(p_id bigint, p_ref text, p_real_size bigint, p_mime text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_f public.homework_file; v_lim jsonb; v_kind text := app.file_kind(p_mime);
begin
  select * into v_f from public.homework_file where id = p_id and status = 'pending' for update;
  if not found then return 'This upload has expired. Please try again.'; end if;
  if v_f.provider = 'r2' and v_f.ref is distinct from p_ref then return 'This upload does not match.'; end if;
  if v_f.provider = 'gdrive' and coalesce(p_ref, '') = '' then return 'The file did not reach Google Drive.'; end if;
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

-- Drop a pending row that failed (the caller's own, or by the server).
create or replace function public.homework_file_abandon(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  delete from public.homework_file where id = p_id and status = 'pending'
    and (uploaded_by = auth.uid() or auth.role() = 'service_role');
$$;
revoke all on function public.homework_file_abandon(bigint) from public, anon;
grant execute on function public.homework_file_abandon(bigint) to authenticated, service_role;

-- The files of one homework the caller may see. p_student narrows to one student (and the teacher's files).
create or replace function public.homework_files(p_homework bigint, p_student bigint default null)
returns table (id bigint, student_id bigint, name text, mime text, kind text, size bigint, created_at timestamptz, can_remove boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_hw public.homework; v_who text;
begin
  select * into v_hw from public.homework h where h.id = p_homework;
  if not found then return; end if;
  v_who := app.homework_reader(v_hw);
  if v_who is null then return; end if;
  return query
  select f.id, f.student_id, f.name, f.mime, f.kind, f.size, f.created_at,
         case when f.student_id is null then v_hw.created_by = app.my_staff_id()
              else app.owns_student(f.student_id) and not exists (select 1 from public.homework_submission s
                    where s.homework_id = f.homework_id and s.student_id = f.student_id and s.checked_at is not null) end
    from public.homework_file f
   where f.homework_id = p_homework and f.status = 'ready'
     and (p_student is null or f.student_id is null or f.student_id = p_student)
     and (v_who = 'all' or f.student_id is null or app.owns_student(f.student_id))
   order by f.student_id nulls first, f.created_at;
end $$;
revoke all on function public.homework_files(bigint, bigint) from public, anon;
grant execute on function public.homework_files(bigint, bigint) to authenticated;

-- The same for many homework at once (a student's list page).
create or replace function public.homework_files_many(p_ids bigint[], p_student bigint default null)
returns table (homework_id bigint, id bigint, student_id bigint, name text, mime text, kind text, size bigint, created_at timestamptz, can_remove boolean)
language sql stable security definer set search_path = '' as $$
  select h.hid, f.* from (select distinct unnest(p_ids[1:300]) as hid) h cross join lateral public.homework_files(h.hid, p_student) f;
$$;
revoke all on function public.homework_files_many(bigint[], bigint) from public, anon;
grant execute on function public.homework_files_many(bigint[], bigint) to authenticated;

-- Where one file lives, if the caller may open it.
create or replace function public.homework_file_get(p_id bigint)
returns table (provider text, ref text, school_id bigint, name text, mime text)
language sql stable security definer set search_path = '' as $$
  select f.provider, f.ref, f.school_id, f.name, f.mime
    from public.homework_file f join public.homework h on h.id = f.homework_id
   where f.id = p_id and f.status = 'ready'
     and (app.homework_reader(h) = 'all' or (app.homework_reader(h) = 'own' and (f.student_id is null or app.owns_student(f.student_id))));
$$;
revoke all on function public.homework_file_get(bigint) from public, anon;
grant execute on function public.homework_file_get(bigint) to authenticated;

-- Remove a file: the teacher's own, or a student's until the homework is checked. Returns where it was, to delete it there.
create or replace function public.homework_file_remove(p_id bigint)
returns table (provider text, ref text, school_id bigint)
language plpgsql security definer set search_path = '' as $$
declare v_f public.homework_file; v_hw public.homework;
begin
  select * into v_f from public.homework_file f where f.id = p_id and f.school_id = public.current_school_id() for update;
  if not found then raise exception 'This file is no longer there.'; end if;
  select * into v_hw from public.homework h where h.id = v_f.homework_id;
  if v_f.student_id is null then
    if v_hw.created_by is distinct from app.my_staff_id() then raise exception 'Only the teacher who set this homework can remove its files.'; end if;
  else
    if not app.owns_student(v_f.student_id) then raise exception 'You can remove only your own files.'; end if;
    if exists (select 1 from public.homework_submission s where s.homework_id = v_f.homework_id and s.student_id = v_f.student_id and s.checked_at is not null) then
      raise exception 'This homework has already been checked and cannot be changed.';
    end if;
  end if;
  delete from public.homework_file f where f.id = p_id;
  return query select v_f.provider, v_f.ref, v_f.school_id;
end $$;
revoke all on function public.homework_file_remove(bigint) from public, anon;
grant execute on function public.homework_file_remove(bigint) to authenticated;

-- ---- Policy read / write ----
create or replace function public.file_policy_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.file_policy_of(public.current_school_id()) where public.current_school_id() is not null;
$$;
revoke all on function public.file_policy_get() from public, anon;
grant execute on function public.file_policy_get() to authenticated;

create or replace function public.file_policy_set(p_storage text, p_kinds jsonb, p_max_files int, p_teacher boolean, p_student boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_kinds jsonb := '{}'::jsonb; k text; v jsonb; v_mb int;
begin
  if not (app.is_admin_scope() or app.is_head()) then raise exception 'Only the principal or the office can change file settings.'; end if;
  if p_storage not in ('campustwin', 'google_drive') then raise exception 'Choose where files are kept.'; end if;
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

-- ---- Metering for the console ----
create or replace function public.storage_usage(p_school bigint)
returns table (provider text, files bigint, bytes bigint)
language sql stable security definer set search_path = '' as $$
  select f.provider, count(*), coalesce(sum(f.size), 0)::bigint from public.homework_file f
   where f.school_id = p_school and f.status = 'ready' group by f.provider;
$$;
revoke all on function public.storage_usage(bigint) from public, anon, authenticated;
grant execute on function public.storage_usage(bigint) to service_role;

notify pgrst, 'reload schema';
