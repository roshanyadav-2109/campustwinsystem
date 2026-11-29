-- =============================================================================
-- 0262: who changes file settings (owner's decision, 30 Nov 2026).
--  * Storage owner settings - connecting the institution's Drive/OneDrive,
--    invites, where files are kept, where students' hand-ins go, how long
--    files are kept and holds - belong to the head of the institution
--    (Management). Until there is one, the office. The principal no longer.
--  * Homework file rules - kinds, sizes, files per hand-in, who may attach -
--    belong to the principal (office as fallback; Management too).
-- Each function is rebased on its live definition; only the permission
-- check changes.
-- =============================================================================
create or replace function app.owns_storage() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_management() or (not app.has_management() and coalesce(app.is_office(), false));
$$;
create or replace function app.sets_homework_files() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_management() or coalesce(app.is_admin_scope() or app.is_head(), false);
$$;
grant execute on function app.owns_storage(), app.sets_homework_files() to authenticated, service_role;

-- for the screens
create or replace function public.my_file_roles() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('storage', app.owns_storage(), 'homework', app.sets_homework_files(), 'management_here', app.has_management(),
    'title', (select coalesce(nullif(btrim(management_title), ''), 'Management') from public.school where id = public.current_school_id()));
$$;
revoke all on function public.my_file_roles() from public, anon;
grant execute on function public.my_file_roles() to authenticated;


CREATE OR REPLACE FUNCTION public.file_policy_set(p_storage text, p_kinds jsonb, p_max_files integer, p_teacher boolean, p_student boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_kinds jsonb := '{}'::jsonb; k text; v jsonb; v_mb int;
begin
  if not app.sets_homework_files() then raise exception 'Only the principal, the office or the head of the institution can change homework file rules.'; end if;
  if p_storage is distinct from coalesce((select fp.storage from public.file_policy fp where fp.school_id = v_school), 'campustwin') and not app.owns_storage() then
    raise exception 'Only the head of the institution (or the office, where there is no head) can change where files are kept.';
  end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.file_student_policy_set(p_student_storage text, p_keep_copy boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_school bigint := public.current_school_id();

begin

  if not app.owns_storage() then raise exception 'Only the head of the institution (or the office, where there is no head) can change this.'; end if;

  if p_student_storage not in ('institution', 'own_drive') then raise exception 'Choose where hand-ins are kept.'; end if;

  insert into public.file_policy (school_id, student_storage, keep_copy_after_check, updated_by, updated_at)

  values (v_school, p_student_storage, coalesce(p_keep_copy, true), app.my_staff_id(), now())

  on conflict (school_id) do update set student_storage = excluded.student_storage, keep_copy_after_check = excluded.keep_copy_after_check,

    updated_by = excluded.updated_by, updated_at = now();

end $function$;

CREATE OR REPLACE FUNCTION public.file_retention_set(p_teacher_mode text, p_teacher_days integer, p_student_mode text, p_student_days integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_school bigint := public.current_school_id();

begin

  if v_school is null or not app.owns_storage() then raise exception 'Only the head of the institution (or the office, where there is no head) can change this.'; end if;

  if p_teacher_mode not in ('forever', 'days', 'semester_end', 'session_end') then raise exception 'Choose how long teachers'' files are kept.'; end if;

  if p_student_mode not in ('forever', 'days', 'semester_end', 'session_end', 'student_left') then raise exception 'Choose how long handed-in files are kept.'; end if;

  if coalesce(p_teacher_days, -1) not between 0 and 3650 or coalesce(p_student_days, -1) not between 0 and 3650 then

    raise exception 'Days must be between 0 and 3650.';

  end if;

  if (p_teacher_mode = 'days' and p_teacher_days < 1) or (p_student_mode = 'days' and p_student_days < 1) then

    raise exception 'Choose at least 1 day after the due date.';

  end if;

  insert into public.file_retention (school_id, teacher_mode, teacher_days, student_mode, student_days, updated_by, updated_at)

  values (v_school, p_teacher_mode, p_teacher_days, p_student_mode, p_student_days, app.my_staff_id(), now())

  on conflict (school_id) do update set teacher_mode = excluded.teacher_mode, teacher_days = excluded.teacher_days,

    student_mode = excluded.student_mode, student_days = excluded.student_days, updated_by = excluded.updated_by, updated_at = now();

  -- plans that no longer fall due are dropped at once; new ones are made (with notice) by the daily job

  delete from public.file_deletion_plan p where p.school_id = v_school

     and not exists (select 1 from app.file_due_rows(p.delete_after, v_school) d where d.id = p.file_id);

end $function$;

CREATE OR REPLACE FUNCTION public.file_hold_add(p_homework bigint, p_student bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_school bigint := public.current_school_id();

begin

  if v_school is null or not app.owns_storage() then raise exception 'Only the head of the institution (or the office, where there is no head) can change this.'; end if;

  if (p_homework is null) = (p_student is null) then raise exception 'Choose a homework or a student.'; end if;

  if p_homework is not null and not exists (select 1 from public.homework h where h.id = p_homework and h.school_id = v_school) then raise exception 'This homework no longer exists.'; end if;

  if p_student is not null and not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then raise exception 'This student is not at this institution.'; end if;

  insert into public.file_hold (school_id, homework_id, student_id, reason, created_by)

  values (v_school, p_homework, p_student, left(btrim(coalesce(p_reason, '')), 200), app.my_staff_id())

  on conflict do nothing;

  delete from public.file_deletion_plan p using public.homework_file f

   where p.file_id = f.id and p.school_id = v_school

     and ((p_homework is not null and f.homework_id = p_homework) or (p_student is not null and f.student_id = p_student));

end $function$;

CREATE OR REPLACE FUNCTION public.file_hold_remove(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

begin

  if not app.owns_storage() then raise exception 'Only the head of the institution (or the office, where there is no head) can change this.'; end if;

  delete from public.file_hold where id = p_id and school_id = public.current_school_id();

end $function$;

CREATE OR REPLACE FUNCTION public.drive_invite_create(p_email text, p_token_hash text, p_link text, p_provider text DEFAULT 'google'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_email text := lower(btrim(coalesce(p_email, '')));
  v_id bigint; v_note bigint; v_mail record; v_name text; v_emailed boolean := false;
  v_prov text := coalesce(p_provider, 'google'); v_what text;
begin
  if v_prov not in ('google', 'microsoft') then raise exception 'Choose Google Drive or OneDrive.'; end if;
  v_what := case v_prov when 'microsoft' then 'OneDrive' else 'Google Drive' end;
  if v_school is null or v_staff is null or not app.owns_storage() then raise exception 'Only the head of the institution (or the office, where there is no head) can change this.'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.drive_invite_cancel(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

begin

  if not app.owns_storage() then raise exception 'Only the head of the institution (or the office, where there is no head) can change this.'; end if;

  update public.drive_invite set cancelled_at = now()

   where id = p_id and school_id = public.current_school_id() and used_at is null and cancelled_at is null;

end $function$;
