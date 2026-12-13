-- 0998: every institution file lives in our own R2 (owner, 13 Dec 2026). No Google Drive / OneDrive storage any more.
--
-- Step 1 of 2, safe for the code live today and for the new code:
--   * homework files are always kept with us ('r2'); a Drive can no longer be chosen (institution's or a student's own);
--   * the constraints allow only our storage (live had 0 Drive rows when this was written: checked below again, stops if not);
--   * sign-in no longer asks for Drive access ("files follow sign-in" is always off);
--   * audit.file_open: every private-file open (and refusal) on the file address, written by the server only.
-- Step 2 (a later migration, once the new code is live): drop the Drive tables, functions and columns.

do $$
declare n bigint;
begin
  select (select count(*) from acad.homework_file where provider <> 'r2')
       + (select count(*) from public.file_policy where storage <> 'campustwin' or student_storage = 'own_drive')
       + (select count(*) from public.drive_connection) + (select count(*) from public.ms_drive_connection)
       + (select count(*) from public.personal_drive_connection) + (select count(*) from public.personal_ms_connection)
       + (select count(*) from public.drive_invite)
    into n;
  if n > 0 then raise exception '0998: % rows still use Google Drive / OneDrive storage; move them first', n; end if;
end $$;

-- ---- only our storage ----
update public.school set storage_follows_sign_in = false where storage_follows_sign_in is true;
update public.file_policy set student_storage = 'institution' where student_storage is distinct from 'institution';

alter table acad.homework_file drop constraint homework_file_provider_check;
alter table acad.homework_file add constraint homework_file_provider_check check (provider = 'r2');
alter table public.file_policy drop constraint file_policy_storage_check;
alter table public.file_policy add constraint file_policy_storage_check check (storage = 'campustwin');
alter table public.file_policy drop constraint file_policy_student_storage_check;
alter table public.file_policy add constraint file_policy_student_storage_check check (student_storage is null or student_storage = 'institution');

-- where students' hand-ins go and whether files follow sign-in: always the institution's storage, never
create or replace function app.student_storage_of(p_school bigint) returns text
language sql stable security definer set search_path = '' as $f$ select 'institution'::text where p_school is not null $f$;
create or replace function app.storage_follows_sign_in_of(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $f$ select false where p_school is not null $f$;
create or replace function app.personal_provider_for(p_user uuid) returns text
language sql stable security definer set search_path = '' as $f$ select null::text $f$;

create or replace function public.file_policy_set(p_storage text, p_kinds jsonb, p_max_files integer, p_teacher boolean, p_student boolean)
 returns void language plpgsql security definer set search_path = '' as $function$
declare v_school bigint := public.current_school_id(); v_kinds jsonb := '{}'::jsonb; k text; v jsonb; v_mb int;
begin
  if not app.sets_homework_files() then raise exception 'Only the principal, the office or the head of the institution can change homework file rules.'; end if;
  if coalesce(p_storage, 'campustwin') <> 'campustwin' then raise exception 'Files are kept in CampusTwin storage.'; end if;
  if p_max_files is null or p_max_files not between 1 and 20 then raise exception 'Files per hand-in must be between 1 and 20.'; end if;
  for k, v in select * from jsonb_each(coalesce(p_kinds, '{}'::jsonb)) loop
    if not app.file_kind_defaults() ? k then continue; end if;
    v_mb := (v ->> 'mb')::int;
    if v_mb is null or v_mb not between 1 and 2048 then raise exception 'Size limits must be between 1 and 2048 MB.'; end if;
    v_kinds := v_kinds || jsonb_build_object(k, jsonb_build_object('on', coalesce((v ->> 'on')::boolean, false), 'mb', v_mb));
  end loop;
  insert into public.file_policy (school_id, storage, kinds, max_files, teacher_files, student_files, updated_by, updated_at)
  values (v_school, 'campustwin', v_kinds, p_max_files, coalesce(p_teacher, true), coalesce(p_student, true), app.my_staff_id(), now())
  on conflict (school_id) do update set storage = 'campustwin', kinds = excluded.kinds, max_files = excluded.max_files,
    teacher_files = excluded.teacher_files, student_files = excluded.student_files, updated_by = excluded.updated_by, updated_at = now();
end $function$;

create or replace function public.file_student_policy_set(p_student_storage text, p_keep_copy boolean)
 returns void language plpgsql security definer set search_path = '' as $function$
begin
  raise exception 'Hand-ins are kept in CampusTwin storage.';
end $function$;

-- sign-in asks only for who the person is; the second argument is kept (ignored) for the code live today
create or replace function public.sign_in_settings_set(p_methods text[], p_storage_follows boolean default null)
 returns void language plpgsql security definer set search_path = '' as $function$
declare v_m text[];
begin
  if not app.owns_settings() then raise exception 'Only the head of the institution (or, until one is added, the principal or office) can change how people sign in.'; end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_m from unnest(coalesce(p_methods, '{}')) m where m in ('email', 'google', 'microsoft');
  if cardinality(v_m) = 0 then raise exception 'Keep at least one way to sign in.'; end if;
  update public.school set sign_in_methods = v_m, storage_follows_sign_in = false where id = public.current_school_id();
end $function$;

-- ---- homework files: always ours ----
create or replace function public.homework_file_begin(p_homework bigint, p_student bigint, p_name text, p_mime text, p_size bigint)
 returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_hw acad.homework; v_pol jsonb; v_kind text := app.file_kind(p_mime); v_lim jsonb; v_name text := btrim(coalesce(p_name, ''));
  v_count int; v_max int; v_id bigint; v_path jsonb; v_year text; v_cls public.class; v_prog public.programme; v_sec text;
  v_sem int; v_subj text; v_subj_code text; v_roll int; v_student text; v_mid jsonb;
begin
  select * into v_hw from acad.homework where id = p_homework;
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
    if exists (select 1 from acad.homework_submission s where s.homework_id = p_homework and s.student_id = p_student and s.checked_at is not null) then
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

  select count(*) into v_count from acad.homework_file f
   where f.homework_id = p_homework and f.student_id is not distinct from p_student
     and (f.status = 'ready' or f.created_at > now() - interval '1 hour');
  if v_count >= v_max then raise exception 'You can attach up to % files here. Remove one to add another.', v_max; end if;

  -- the folder tree (the key prefix in our storage)
  select y.name into v_year from public.academic_year y where y.id = v_hw.academic_year_id;
  select c.* into v_cls from public.section s join public.class c on c.id = s.class_id where s.id = v_hw.section_id;
  select s.name into v_sec from public.section s where s.id = v_hw.section_id;
  select su.name, coalesce(nullif(btrim(su.code), ''), co.code) into v_subj, v_subj_code
    from public.subject su left join acad.course co on co.id = su.course_id where su.id = v_hw.subject_id;
  if v_cls.programme_id is not null then
    select * into v_prog from public.programme where id = v_cls.programme_id;
    select (coalesce(v_cls.year_no, 1) - 1) * 2 + case when sm.kind = 'even' then 2 else 1 end into v_sem
      from public.semester sm where sm.school_id = v_hw.school_id and sm.academic_year_id = v_hw.academic_year_id
      order by (v_hw.due_date between sm.starts_on and sm.ends_on) desc, sm.is_current desc, sm.starts_on desc limit 1;
  end if;
  if p_student is not null then select st.full_name into v_student from public.student st where st.id = p_student; end if;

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
  if p_student is null then
    v_path := v_mid || jsonb_build_array(jsonb_build_object('label', 'Teacher files', 'key', 'teacher'));
  else
    v_path := v_mid || jsonb_build_array(
      jsonb_build_object('label', 'Submissions', 'key', 'submissions'),
      jsonb_build_object('label', coalesce(v_roll::text || ' - ', '') || coalesce(v_student, 'Student'), 'key', p_student || '-' || left(coalesce(v_student, 'student'), 40)));
  end if;

  insert into acad.homework_file (school_id, homework_id, student_id, provider, name, mime, kind, declared_size, uploaded_by)
  values (v_hw.school_id, p_homework, p_student, 'r2', v_name, lower(split_part(p_mime, ';', 1)), v_kind, p_size, auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'provider', 'r2', 'school_id', v_hw.school_id, 'kind', v_kind, 'path', v_path);
end $function$;

create or replace function public.homework_file_ready(p_id bigint, p_ref text, p_real_size bigint, p_mime text)
 returns text language plpgsql security definer set search_path = '' as $function$
declare v_f acad.homework_file; v_lim jsonb; v_kind text := app.file_kind(p_mime);
begin
  select * into v_f from acad.homework_file where id = p_id and status = 'pending' for update;
  if not found then return 'This upload has expired. Please try again.'; end if;
  if v_f.provider <> 'r2' or v_f.ref is distinct from p_ref then return 'This upload does not match.'; end if;
  v_lim := app.file_policy_of(v_f.school_id) -> 'kinds' -> v_kind;
  if p_real_size is null or p_real_size <= 0 then return 'The file did not arrive. Please try again.'; end if;
  if v_kind is null or v_lim is null or not (v_lim ->> 'on')::boolean then return 'This kind of file is not allowed.'; end if;
  if p_real_size > (v_lim ->> 'mb')::bigint * 1048576 then return format('The file is over %s MB, the limit for this kind of file.', v_lim ->> 'mb'); end if;
  update acad.homework_file set status = 'ready', ready_at = now(), ref = p_ref, size = p_real_size, kind = v_kind, mime = lower(split_part(p_mime, ';', 1))
   where id = p_id;
  return null;
end $function$;

create or replace function public.storage_usage(p_school bigint)
 returns table(provider text, files bigint, bytes bigint) language sql stable security definer set search_path = '' as $f$
  select f.provider, count(*)::bigint, coalesce(sum(f.size), 0)::bigint from acad.homework_file f
   where f.school_id = p_school and f.status = 'ready' group by f.provider;
$f$;

-- ---- every private-file open on the file address (src/app/files/g/[token]) ----
create table if not exists audit.file_open (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  product text check (product in ('campustwin', 'desk', 'hr', 'ops', 'alumni', 'placement')),
  store text check (char_length(store) <= 20),
  object_key text check (char_length(object_key) <= 400),
  institution text check (char_length(institution) <= 80),
  host text check (char_length(host) <= 200),
  file_name text check (char_length(file_name) <= 180),
  ok boolean not null,
  reason text check (char_length(reason) <= 80),
  ip inet, ua text check (char_length(ua) <= 300), country text check (char_length(country) <= 2)
);
create index if not exists file_open_at on audit.file_open (at desc);
create index if not exists file_open_actor on audit.file_open (actor_id, at desc);
create index if not exists file_open_inst on audit.file_open (institution, at desc);
alter table audit.file_open enable row level security;
revoke all on audit.file_open from public, anon, authenticated;
comment on table audit.file_open is 'Every private-file open and refusal on the file address (media.campustwin.org or an institution''s own address); written by the server only (0998).';

create or replace function public.file_open_log(p_user uuid, p_product text, p_store text, p_key text, p_institution text, p_host text,
  p_name text, p_ok boolean, p_reason text, p_ip text, p_ua text, p_country text)
 returns void language sql security definer set search_path = '' as $f$
  insert into audit.file_open (actor_id, product, store, object_key, institution, host, file_name, ok, reason, ip, ua, country)
  values (p_user, case when p_product in ('campustwin', 'desk', 'hr', 'ops', 'alumni', 'placement') then p_product end, left(p_store, 20),
          left(p_key, 400), left(p_institution, 80), left(p_host, 200), left(p_name, 180), coalesce(p_ok, false), left(p_reason, 80),
          case when p_ip ~ '^[0-9a-fA-F:.]{3,45}$' then p_ip::inet end, left(p_ua, 300), left(p_country, 2));
$f$;
revoke all on function public.file_open_log(uuid, text, text, text, text, text, text, boolean, text, text, text, text) from public, anon, authenticated;
grant execute on function public.file_open_log(uuid, text, text, text, text, text, text, boolean, text, text, text, text) to service_role;

