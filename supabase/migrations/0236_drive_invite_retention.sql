-- =============================================================================
-- 0236: two things for homework files.
--
-- 1. Drive invite. The principal or office may not be signed in to the Google
--    account that should hold the files. They send a one-time link (7 days) to
--    whoever owns that account; the link needs no CampusTwin sign-in and starts
--    the same Google flow as Settings → Files (0234). Only a hash of the token is
--    kept. When an email channel is set up the link is emailed; the page always
--    shows it so it can be copied.
--
-- 2. Retention. Each institution may have homework files deleted after a while,
--    separately for teachers' files and students' hand-ins: N days after the due
--    date, at the end of the semester, at the end of the session, or N days after
--    the student leaves. Holds (on a homework or on a student) stop deletion.
--    Nothing is deleted without 14 days' notice: a file that falls due is first
--    put on a plan with a date at least 14 days away and the principal and office
--    are told. Only files go; marks, remarks and the hand-in stay, and a record of
--    each deleted file is kept ("Deleted by the retention rule").
--    A daily job queues the notices and wakes the app, which deletes the files
--    from storage in small batches (/api/cron/files/purge).
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Drive invite
-- ---------------------------------------------------------------------------
create table if not exists public.drive_invite (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  email         text not null check (char_length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by    bigint not null references public.staff(id) on delete cascade,
  created_user  uuid not null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '7 days',
  used_at       timestamptz,
  cancelled_at  timestamptz,
  emailed       boolean not null default false
);
create index if not exists drive_invite_school_idx on public.drive_invite (school_id, created_at desc);
alter table public.drive_invite enable row level security;
revoke all on public.drive_invite from anon, authenticated;
grant all on public.drive_invite to service_role;

insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('drive_invite', 'Invite to connect Google Drive', false, '{}', 900),
  ('files_retention', 'Homework files about to be deleted', false, '{email}', 910)
on conflict (key) do nothing;

-- The principal or office makes an invite (any earlier open one is cancelled). The token is made by the app; only
-- its SHA-256 comes here. When the institution has an email channel, the link is queued to that address.
create or replace function public.drive_invite_create(p_email text, p_token_hash text, p_link text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_email text := lower(btrim(coalesce(p_email, '')));
  v_id bigint; v_note bigint; v_mail record; v_name text; v_emailed boolean := false;
begin
  if v_school is null or v_staff is null or not app.is_admin_scope() then raise exception 'Only the principal or the office can invite someone to connect Google Drive.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then raise exception 'Enter a valid email address.'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'Could not make the invite. Please try again.'; end if;
  if coalesce(p_link, '') !~ '^https://' or char_length(p_link) > 300 then raise exception 'Could not make the invite. Please try again.'; end if;
  if (select count(*) from public.drive_invite i where i.school_id = v_school and i.created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many invites today. Try again tomorrow.';
  end if;

  update public.drive_invite set cancelled_at = now()
   where school_id = v_school and used_at is null and cancelled_at is null;
  insert into public.drive_invite (school_id, email, token_hash, created_by, created_user)
  values (v_school, v_email, p_token_hash, v_staff, auth.uid()) returning id into v_id;

  select s.name into v_name from public.school s where s.id = v_school;
  select * into v_mail from public.notification_setting ns where ns.school_id = v_school and ns.channel = 'email' and ns.provider <> 'off';
  if found then
    insert into public.notification (school_id, staff_id, event_key, title, body, link, dedupe_key)
    values (v_school, v_staff, 'drive_invite', left('Google Drive invite sent to ' || v_email, 200),
            'The invite link works once and for 7 days.', '/dashboard/settings/files', 'drive_invite:' || v_id)
    returning id into v_note;
    insert into public.notification_delivery (school_id, notification_id, channel, provider, to_address, subject, body, status)
    values (v_school, v_note, 'email', v_mail.provider, v_email,
            left(coalesce(v_name, 'CampusTwin') || ': please connect Google Drive for homework files', 200),
            left(coalesce(v_name, 'Your institution') || ' would like homework files to be kept in a Google Drive you look after. '
              || 'Open this link, sign in with that Google account and allow access: ' || p_link
              || E'\n\nCampusTwin can only see the folder it makes; nothing else in the Drive. The link works once and for 7 days.', 2000),
            'queued');
    update public.drive_invite set emailed = true where id = v_id;
    v_emailed := true;
  end if;
  return jsonb_build_object('id', v_id, 'emailed', v_emailed);
end $$;
revoke all on function public.drive_invite_create(text, text, text) from public, anon;
grant execute on function public.drive_invite_create(text, text, text) to authenticated;

create or replace function public.drive_invite_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin_scope() then raise exception 'Only the principal or the office can cancel an invite.'; end if;
  update public.drive_invite set cancelled_at = now()
   where id = p_id and school_id = public.current_school_id() and used_at is null and cancelled_at is null;
end $$;
revoke all on function public.drive_invite_cancel(bigint) from public, anon;
grant execute on function public.drive_invite_cancel(bigint) to authenticated;

-- The latest invites of this institution, for the settings page.
create or replace function public.drive_invites()
returns table (id bigint, email text, created_at timestamptz, expires_at timestamptz, state text, emailed boolean, by_name text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.email, i.created_at, i.expires_at,
         case when i.used_at is not null then 'used' when i.cancelled_at is not null then 'cancelled'
              when i.expires_at <= now() then 'expired' else 'waiting' end,
         i.emailed, s.full_name
    from public.drive_invite i left join public.staff s on s.id = i.created_by
   where i.school_id = public.current_school_id() and app.is_admin_scope()
   order by i.created_at desc limit 5;
$$;
revoke all on function public.drive_invites() from public, anon;
grant execute on function public.drive_invites() to authenticated;

-- Server only: the open invite behind a token (for the link) and marking it used (after the Drive is saved).
create or replace function public.drive_invite_open(p_token_hash text)
returns table (id bigint, school_id bigint, school_name text, email text, created_by bigint, created_user uuid)
language sql stable security definer set search_path = '' as $$
  select i.id, i.school_id, sc.name, i.email, i.created_by, i.created_user
    from public.drive_invite i join public.school sc on sc.id = i.school_id
   where i.token_hash = p_token_hash and i.used_at is null and i.cancelled_at is null and i.expires_at > now();
$$;
create or replace function public.drive_invite_still_open(p_id bigint, p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.drive_invite i where i.id = p_id and i.school_id = p_school
                   and i.used_at is null and i.cancelled_at is null and i.expires_at > now());
$$;
create or replace function public.drive_invite_used(p_id bigint, p_school bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.drive_invite set used_at = now() where id = p_id and school_id = p_school and used_at is null and cancelled_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.drive_invite_open(text) from public, anon, authenticated;
revoke all on function public.drive_invite_still_open(bigint, bigint) from public, anon, authenticated;
revoke all on function public.drive_invite_used(bigint, bigint) from public, anon, authenticated;
grant execute on function public.drive_invite_open(text), public.drive_invite_still_open(bigint, bigint), public.drive_invite_used(bigint, bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Retention
-- ---------------------------------------------------------------------------
create table if not exists public.file_retention (
  school_id     bigint primary key references public.school(id) on delete cascade,
  teacher_mode  text not null default 'forever' check (teacher_mode in ('forever', 'days', 'semester_end', 'session_end')),
  teacher_days  smallint not null default 0 check (teacher_days between 0 and 3650),
  student_mode  text not null default 'forever' check (student_mode in ('forever', 'days', 'semester_end', 'session_end', 'student_left')),
  student_days  smallint not null default 0 check (student_days between 0 and 3650),
  check (teacher_mode <> 'days' or teacher_days >= 1),
  check (student_mode <> 'days' or student_days >= 1),
  updated_by    bigint references public.staff(id) on delete set null,
  updated_at    timestamptz not null default now()
);
alter table public.file_retention enable row level security;
revoke all on public.file_retention from anon, authenticated;
grant all on public.file_retention to service_role;

create table if not exists public.file_hold (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  homework_id bigint references public.homework(id) on delete cascade,
  student_id  bigint references public.student(id) on delete cascade,
  reason      text not null default '' check (char_length(reason) <= 200),
  created_by  bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  check ((homework_id is null) <> (student_id is null))
);
create unique index if not exists file_hold_uq on public.file_hold (school_id, coalesce(homework_id, 0), coalesce(student_id, 0));
alter table public.file_hold enable row level security;
revoke all on public.file_hold from anon, authenticated;
grant all on public.file_hold to service_role;

-- A file that fell due gets a deletion date at least 14 days after the notice went out.
create table if not exists public.file_deletion_plan (
  file_id      bigint primary key references public.homework_file(id) on delete cascade,
  school_id    bigint not null references public.school(id) on delete cascade,
  delete_after date not null,
  planned_at   timestamptz not null default now()
);
create index if not exists file_deletion_plan_due_idx on public.file_deletion_plan (delete_after);
alter table public.file_deletion_plan enable row level security;
revoke all on public.file_deletion_plan from anon, authenticated;
grant all on public.file_deletion_plan to service_role;

-- What is left of a file once it is deleted: shown as "Deleted by the retention rule".
create table if not exists public.homework_file_removed (
  id          bigint primary key,           -- the homework_file id it had
  school_id   bigint not null references public.school(id) on delete cascade,
  homework_id bigint not null references public.homework(id) on delete cascade,
  student_id  bigint references public.student(id) on delete cascade,
  name        text not null,
  kind        text not null,
  size        bigint,
  removed_at  timestamptz not null default now(),
  reason      text not null default 'Deleted by the retention rule'
);
create index if not exists homework_file_removed_hw_idx on public.homework_file_removed (homework_id, student_id);
alter table public.homework_file_removed enable row level security;
revoke all on public.homework_file_removed from anon, authenticated;
grant all on public.homework_file_removed to service_role;

-- The date a file falls due under a rule (null: kept). For 'days' the days count from the due date; for the
-- semester, the session and a student leaving they are extra days after that date.
create or replace function app.file_delete_on(p_mode text, p_days int, p_due date, p_year bigint, p_school bigint, p_student bigint)
returns date language sql stable security definer set search_path = '' as $$
  select case p_mode
    when 'days' then p_due + greatest(coalesce(p_days, 0), 1)
    when 'session_end' then (select ay.end_date from public.academic_year ay where ay.id = p_year) + coalesce(p_days, 0)
    when 'semester_end' then coalesce(
        (select sm.ends_on from public.semester sm where sm.school_id = p_school and sm.academic_year_id = p_year
            and p_due between sm.starts_on and sm.ends_on order by sm.ends_on limit 1),
        (select ay.end_date from public.academic_year ay where ay.id = p_year)) + coalesce(p_days, 0)
    when 'student_left' then (select st.left_on + coalesce(p_days, 0) from public.student st
                               where st.id = p_student and st.status in ('transferred', 'alumni') and st.left_on is not null)
    else null end;
$$;

-- Files of one institution (or all) that fall due by p_until and are not held.
create or replace function app.file_due_rows(p_until date, p_school bigint default null)
returns table (id bigint, school_id bigint, homework_id bigint, student_id bigint, delete_on date)
language sql stable security definer set search_path = '' as $$
  select f.id, f.school_id, f.homework_id, f.student_id, d.delete_on
    from public.file_retention r
    join public.homework_file f on f.school_id = r.school_id and f.status = 'ready'
    join public.homework h on h.id = f.homework_id
    cross join lateral (select app.file_delete_on(
        case when f.student_id is null then r.teacher_mode else r.student_mode end,
        case when f.student_id is null then r.teacher_days else r.student_days end,
        h.due_date, h.academic_year_id, f.school_id, f.student_id) as delete_on) d
   where (p_school is null or r.school_id = p_school)
     and (r.teacher_mode <> 'forever' or r.student_mode <> 'forever')
     and d.delete_on is not null and d.delete_on <= p_until
     and not exists (select 1 from public.file_hold x where x.school_id = f.school_id
                       and (x.homework_id = f.homework_id or (f.student_id is not null and x.student_id = f.student_id)));
$$;

create or replace function public.file_retention_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.is_admin_scope() or app.is_head() then jsonb_build_object(
    'teacher_mode', coalesce(r.teacher_mode, 'forever'), 'teacher_days', coalesce(r.teacher_days, 0),
    'student_mode', coalesce(r.student_mode, 'forever'), 'student_days', coalesce(r.student_days, 0),
    'higher_ed', public.is_higher_ed(public.current_school_id())) end
    from (select 1) x left join public.file_retention r on r.school_id = public.current_school_id();
$$;
revoke all on function public.file_retention_get() from public, anon;
grant execute on function public.file_retention_get() to authenticated;

create or replace function public.file_retention_set(p_teacher_mode text, p_teacher_days int, p_student_mode text, p_student_days int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or not (app.is_admin_scope() or app.is_head()) then raise exception 'Only the principal or the office can change how long files are kept.'; end if;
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
end $$;
revoke all on function public.file_retention_set(text, int, text, int) from public, anon;
grant execute on function public.file_retention_set(text, int, text, int) to authenticated;

-- Holds: keep every file of one homework, or of one student.
create or replace function public.file_hold_add(p_homework bigint, p_student bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or not (app.is_admin_scope() or app.is_head()) then raise exception 'Only the principal or the office can keep files from deletion.'; end if;
  if (p_homework is null) = (p_student is null) then raise exception 'Choose a homework or a student.'; end if;
  if p_homework is not null and not exists (select 1 from public.homework h where h.id = p_homework and h.school_id = v_school) then raise exception 'This homework no longer exists.'; end if;
  if p_student is not null and not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then raise exception 'This student is not at this institution.'; end if;
  insert into public.file_hold (school_id, homework_id, student_id, reason, created_by)
  values (v_school, p_homework, p_student, left(btrim(coalesce(p_reason, '')), 200), app.my_staff_id())
  on conflict do nothing;
  delete from public.file_deletion_plan p using public.homework_file f
   where p.file_id = f.id and p.school_id = v_school
     and ((p_homework is not null and f.homework_id = p_homework) or (p_student is not null and f.student_id = p_student));
end $$;
create or replace function public.file_hold_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (app.is_admin_scope() or app.is_head()) then raise exception 'Only the principal or the office can change this.'; end if;
  delete from public.file_hold where id = p_id and school_id = public.current_school_id();
end $$;
create or replace function public.file_holds()
returns table (id bigint, homework_id bigint, student_id bigint, label text, reason text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.id, x.homework_id, x.student_id,
         coalesce('Homework: ' || h.title || ' (' || c.name || ' ' || sec.name || ')', 'Student: ' || st.full_name || coalesce(' (' || st.admission_no || ')', ''), 'Removed'),
         x.reason, x.created_at
    from public.file_hold x
    left join public.homework h on h.id = x.homework_id
    left join public.section sec on sec.id = h.section_id
    left join public.class c on c.id = sec.class_id
    left join public.student st on st.id = x.student_id
   where x.school_id = public.current_school_id() and (app.is_admin_scope() or app.is_head())
   order by x.created_at desc;
$$;
revoke all on function public.file_hold_add(bigint, bigint, text) from public, anon;
revoke all on function public.file_hold_remove(bigint) from public, anon;
revoke all on function public.file_holds() from public, anon;
grant execute on function public.file_hold_add(bigint, bigint, text), public.file_hold_remove(bigint), public.file_holds() to authenticated;

-- Files on a deletion plan, for the settings page (with what they belong to).
create or replace function public.files_to_be_deleted(p_limit int default 200)
returns table (id bigint, delete_after date, name text, size bigint, homework_id bigint, homework text, class_section text,
               student_id bigint, student text)
language sql stable security definer set search_path = '' as $$
  select f.id, p.delete_after, f.name, f.size, h.id, h.title, c.name || ' ' || sec.name, f.student_id, st.full_name
    from public.file_deletion_plan p
    join public.homework_file f on f.id = p.file_id
    join public.homework h on h.id = f.homework_id
    left join public.section sec on sec.id = h.section_id
    left join public.class c on c.id = sec.class_id
    left join public.student st on st.id = f.student_id
   where p.school_id = public.current_school_id() and (app.is_admin_scope() or app.is_head())
   order by p.delete_after, c.name, sec.name, h.title, st.full_name
   limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;
revoke all on function public.files_to_be_deleted(int) from public, anon;
grant execute on function public.files_to_be_deleted(int) to authenticated;

-- Daily: plan files that fall due within 14 days (deletion never sooner than 14 days from now), drop plans that
-- no longer fall due, and tell the principal and office once per institution and date.
create or replace function public.plan_file_deletions() returns int
language plpgsql security definer set search_path = '' as $$
declare v_today date := app.school_today(); g record; s record; n int := 0;
begin
  delete from public.file_deletion_plan p
   where not exists (select 1 from app.file_due_rows(p.delete_after, p.school_id) d where d.id = p.file_id);

  create temp table if not exists _new_plans (file_id bigint, school_id bigint, delete_after date) on commit drop;
  truncate _new_plans;
  with ins as (
    insert into public.file_deletion_plan (file_id, school_id, delete_after)
    select d.id, d.school_id, greatest(d.delete_on, v_today + 14)
      from app.file_due_rows(v_today + 14) d
     where not exists (select 1 from public.file_deletion_plan p where p.file_id = d.id)
    on conflict (file_id) do nothing
    returning file_id, school_id, delete_after)
  insert into _new_plans select * from ins;

  for g in
    select np.school_id, np.delete_after, count(*) as files,
           string_agg(distinct c.name || ' ' || sec.name, ', ') as classes
      from _new_plans np
      join public.homework_file f on f.id = np.file_id
      join public.homework h on h.id = f.homework_id
      left join public.section sec on sec.id = h.section_id
      left join public.class c on c.id = sec.class_id
     group by np.school_id, np.delete_after
  loop
    n := n + 1;
    for s in select st.id from public.staff st where st.school_id = g.school_id and st.role in ('principal', 'office') and st.left_on is null loop
      perform public.notify_safe(g.school_id, 'files_retention', 'files_retention:' || g.delete_after || ':' || g.files, null, s.id, null,
        jsonb_build_object('files', g.files, 'date', to_char(g.delete_after, 'DD Mon YYYY'), 'classes', coalesce(g.classes, '')),
        g.files || ' homework files will be deleted on ' || to_char(g.delete_after, 'DD Mon YYYY'),
        'Under your file rules, ' || g.files || ' homework files' || coalesce(' (' || left(g.classes, 300) || ')', '')
          || ' will be deleted on ' || to_char(g.delete_after, 'DD Mon YYYY')
          || '. Download any you need, or keep a homework or a student''s files, in Settings → Files and storage.',
        '/dashboard/settings/files');
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.plan_file_deletions() from public, anon, authenticated;

-- Server only: the next files to delete (planned, date reached, still due, not held), and abandoned uploads
-- (still pending after 2 days). Each row is the whole homework_file row as JSON.
create or replace function public.files_due_for_deletion(p_limit int default 200)
returns table (id bigint, school_id bigint, reason text, f jsonb)
language sql stable security definer set search_path = '' as $$
  (select hf.id, hf.school_id, 'retention', to_jsonb(hf)
     from public.file_deletion_plan p
     join public.homework_file hf on hf.id = p.file_id
    where p.delete_after <= app.school_today()
      and exists (select 1 from app.file_due_rows(app.school_today(), p.school_id) d where d.id = p.file_id)
    order by p.delete_after
    limit least(greatest(coalesce(p_limit, 200), 1), 500))
  union all
  (select hf.id, hf.school_id, 'unfinished', to_jsonb(hf)
     from public.homework_file hf
    where hf.status = 'pending' and hf.created_at < now() - interval '2 days'
    order by hf.created_at
    limit least(greatest(coalesce(p_limit, 200), 1), 500));
$$;

-- Server only: after the stored objects are gone, keep a record of deleted files and remove the rows.
create or replace function public.files_mark_deleted(p_ids bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.homework_file_removed (id, school_id, homework_id, student_id, name, kind, size)
  select f.id, f.school_id, f.homework_id, f.student_id, f.name, f.kind, f.size
    from public.homework_file f where f.id = any(p_ids) and f.status = 'ready'
  on conflict (id) do nothing;
  delete from public.homework_file where id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.files_due_for_deletion(int) from public, anon, authenticated;
revoke all on function public.files_mark_deleted(bigint[]) from public, anon, authenticated;
grant execute on function public.files_due_for_deletion(int), public.files_mark_deleted(bigint[]), public.plan_file_deletions() to service_role;

-- Deleted files of a homework, for anyone who may see its files (shown as "Deleted by the retention rule").
create or replace function public.homework_files_removed(p_homework bigint, p_student bigint default null)
returns table (id bigint, student_id bigint, name text, kind text, size bigint, removed_at timestamptz, reason text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.student_id, r.name, r.kind, r.size, r.removed_at, r.reason
    from public.homework_file_removed r join public.homework h on h.id = r.homework_id
   where r.homework_id = p_homework and r.school_id = public.current_school_id()
     and (p_student is null or r.student_id is null or r.student_id = p_student)
     and case app.homework_reader(h) when 'all' then true
           when 'own' then r.student_id is null or r.student_id in (select app.my_owned_students())
           else false end;
$$;
revoke all on function public.homework_files_removed(bigint, bigint) from public, anon;
grant execute on function public.homework_files_removed(bigint, bigint) to authenticated;

-- Daily at 01:30 IST: plan (and give notice), then wake the app to delete what is due.
create or replace function public.run_file_retention() returns text
language plpgsql security definer set search_path = '' as $$
declare v_groups int; v_due int; v_url text := app.vault_secret('notify_dispatch_url'); v_key text := app.vault_secret('notify_dispatch_key');
begin
  v_groups := public.plan_file_deletions();
  select count(*) into v_due from public.files_due_for_deletion(1);
  if v_due > 0 and v_url is not null and v_key is not null then
    perform net.http_post(url := regexp_replace(v_url, '/api/notifications/dispatch.*$', '') || '/api/cron/files/purge',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-key', v_key), body := '{}'::jsonb);
  end if;
  return format('notices %s, due %s', v_groups, v_due);
end $$;
revoke all on function public.run_file_retention() from public, anon, authenticated;
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'files-retention';
  perform cron.schedule('files-retention', '0 20 * * *', 'select public.run_file_retention()');   -- 01:30 IST
end $$;

notify pgrst, 'reload schema';
commit;
