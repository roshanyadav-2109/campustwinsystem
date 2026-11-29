-- Course announcements, pinned resources, and how each person is told (immediately, a daily digest, or the app only).
--   1. An announcement can be for one course in a semester: it reaches the students registered for the course (repeats
--      included), its teachers, and parents only when the institution says so. Posted by the course's teachers (or
--      the office/head) through post_course_announcement; other readers never see it.
--   2. A lesson's material can be pinned as a resource of the course; pinned resources show first.
--   3. Each person chooses, for each non-urgent kind of message, immediately (as now), a daily digest, or the app only
--      ("off": still in Notifications, no SMS/WhatsApp/email). The digest goes out once a day at 19:00 IST: one
--      message per person per channel listing that day's items.
--   4. Event types for the course discussion board (board_*) so its notices are routed and can be digested.
begin;
alter table public.school add column if not exists course_announce_parents boolean not null default false;
alter table public.announcement add column if not exists course_id bigint references public.course(id) on delete cascade;
alter table public.announcement add column if not exists semester_id bigint references public.semester(id) on delete cascade;
alter table public.announcement drop constraint if exists announcement_course_shape;
alter table public.announcement add constraint announcement_course_shape check ((course_id is null) = (semester_id is null) and (course_id is null or (scope = 'school' and section_ids is null)));
create index if not exists idx_announcement_course on public.announcement (course_id, semester_id) where course_id is not null;

-- teaches this course in this semester (or runs the institution)
create or replace function app.teaches_course(p_course bigint, p_semester bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false) or exists (
    select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
    join public.semester s on s.id = p_semester and s.academic_year_id = ta.academic_year_id
    where ta.staff_id = app.my_staff_id() and sb.course_id = p_course and ta.school_id = public.current_school_id());
$$;
-- may read a course's announcements: its teachers, its registered students, their parents when the institution allows
create or replace function app.reads_course(p_course bigint, p_semester bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.teaches_course(p_course, p_semester) or exists (
    select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
    where r.semester_id = p_semester and pc.course_id = p_course and r.status not in ('dropped', 'withdrawn')
      and r.school_id = public.current_school_id() and app.owns_student(r.student_id)
      and (app.my_guardian_id() is null or coalesce((select sc.course_announce_parents from public.school sc where sc.id = r.school_id), false)));
$$;
revoke all on function app.teaches_course(bigint, bigint) from public, anon;
revoke all on function app.reads_course(bigint, bigint) from public, anon;
grant execute on function app.teaches_course(bigint, bigint) to authenticated;
grant execute on function app.reads_course(bigint, bigint) to authenticated;

alter policy announcement_read on public.announcement using (
  course_id is null and (scope = 'school' or (scope = 'class' and app.sees_class(class_id)) or (scope = 'section' and app.sees_section(section_id))));
alter policy announcement_read_sections on public.announcement using (
  course_id is null and section_ids is not null and exists (select 1 from unnest(section_ids) as s(id) where app.sees_section(s.id)));
drop policy if exists announcement_read_course on public.announcement;
create policy announcement_read_course on public.announcement for select to authenticated using (course_id is not null and app.reads_course(course_id, semester_id));

-- only the course's teachers (or the office/head) put an announcement on a course
create or replace function public.announcement_course_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.course_id is null then return new; end if;
  if tg_op = 'UPDATE' and (new.course_id is distinct from old.course_id or new.semester_id is distinct from old.semester_id) then
    raise exception 'An announcement cannot move to another course';
  end if;
  if not exists (select 1 from public.course c where c.id = new.course_id and c.school_id = new.school_id)
     or not exists (select 1 from public.semester s where s.id = new.semester_id and s.school_id = new.school_id) then
    raise exception 'That course belongs to another institution';
  end if;
  if not app.teaches_course(new.course_id, new.semester_id) then raise exception 'Only the teachers of this course can announce to it'; end if;
  return new;
end $$;
drop trigger if exists trg_announcement_course_guard on public.announcement;
create trigger trg_announcement_course_guard before insert or update on public.announcement for each row execute function public.announcement_course_guard();

create or replace function public.post_course_announcement(p_course bigint, p_semester bigint, p_title text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_staff bigint := app.my_staff_id(); v_year bigint;
begin
  if v_staff is null then raise exception 'Only staff can announce'; end if;
  if char_length(coalesce(trim(p_title), '')) not between 3 and 200 then raise exception 'Give a title (3 to 200 characters)'; end if;
  if char_length(coalesce(trim(p_body), '')) not between 1 and 5000 then raise exception 'Write the announcement'; end if;
  select academic_year_id into v_year from public.semester where id = p_semester and school_id = public.current_school_id();
  if v_year is null then raise exception 'Unknown semester'; end if;
  insert into public.announcement (school_id, title, body, scope, academic_year_id, created_by, course_id, semester_id)
  values (public.current_school_id(), trim(p_title), trim(p_body), 'school', v_year, v_staff, p_course, p_semester) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.post_course_announcement(bigint, bigint, text, text) from public, anon;
grant execute on function public.post_course_announcement(bigint, bigint, text, text) to authenticated;

-- the courses a teacher can announce to this semester (the office: every course with registrations)
create or replace function public.my_announce_courses()
returns table (course_id bigint, semester_id bigint, code text, name text, students int)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.semester where school_id = public.current_school_id() and is_current limit 1)
  select c.id, s.id, c.code, c.name,
    (select count(distinct r.student_id)::int from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
      where r.semester_id = s.id and pc.course_id = c.id and r.status not in ('dropped', 'withdrawn'))
  from s join public.course c on c.school_id = s.school_id
  where app.my_staff_id() is not null and (
    exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
            where ta.staff_id = app.my_staff_id() and ta.academic_year_id = s.academic_year_id and sb.course_id = c.id)
    or (coalesce(app.is_admin_scope(), false) and exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
            where r.semester_id = s.id and pc.course_id = c.id and r.status not in ('dropped', 'withdrawn'))))
  order by c.code
  limit 500;
$$;
revoke all on function public.my_announce_courses() from public, anon;
grant execute on function public.my_announce_courses() to authenticated;

-- ---------- event types ----------
insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('course_announcement', 'Course announcement', false, '{email}', 61),
  ('board_reply', 'Reply on a course discussion', false, '{}', 62),
  ('board_answered', 'Doubt answered', false, '{}', 63),
  ('board_new_doubt', 'New doubt in my course', false, '{}', 64),
  ('board_flag', 'A post reported in my course', false, '{email}', 65),
  ('digest', 'Daily digest', false, '{email}', 200)
on conflict (key) do nothing;

-- ---------- preferences ----------
create table if not exists public.notification_pref (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  guardian_id bigint references public.guardian(id) on delete cascade,
  staff_id    bigint references public.staff(id) on delete cascade,
  student_id  bigint references public.student(id) on delete cascade,
  event_key   text not null references public.notification_event_type(key) on delete cascade,
  mode        text not null check (mode in ('digest', 'off')),
  updated_at  timestamptz not null default now(),
  check (num_nonnulls(guardian_id, staff_id, student_id) = 1)
);
create unique index if not exists uq_notification_pref on public.notification_pref (school_id, coalesce(guardian_id, 0), coalesce(staff_id, 0), coalesce(student_id, 0), event_key);
alter table public.notification_pref enable row level security;
drop policy if exists tenant_isolation on public.notification_pref;
create policy tenant_isolation on public.notification_pref as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on public.notification_pref from anon, authenticated;
grant all on public.notification_pref to service_role;

alter table public.notification add column if not exists digest_pending boolean not null default false;
create index if not exists idx_notification_digest on public.notification (school_id) where digest_pending;

-- who "I" am as a recipient here: staff, else parent, else student
create or replace function app.my_recipient() returns table (guardian_id bigint, staff_id bigint, student_id bigint)
language sql stable security definer set search_path = '' as $$
  select null::bigint, app.my_staff_id(), null::bigint where app.my_staff_id() is not null
  union all
  select app.my_guardian_id(), null, null where app.my_staff_id() is null and app.my_guardian_id() is not null
  union all
  select null, null, (select m.student_id from public.current_membership() m where m.role = 'student' limit 1)
  where app.my_staff_id() is null and app.my_guardian_id() is null and exists (select 1 from public.current_membership() m where m.role = 'student');
$$;
revoke all on function app.my_recipient() from public, anon, authenticated;

create or replace function public.my_notification_prefs()
returns table (event_key text, label text, urgent boolean, mode text)
language sql stable security definer set search_path = '' as $$
  select t.key, t.label, t.urgent,
    case when t.urgent then 'immediate' else coalesce((select np.mode from public.notification_pref np, app.my_recipient() me
      where np.school_id = public.current_school_id() and np.event_key = t.key
        and np.guardian_id is not distinct from me.guardian_id and np.staff_id is not distinct from me.staff_id and np.student_id is not distinct from me.student_id), 'immediate') end
  from public.notification_event_type t
  where t.key <> 'digest' and exists (select 1 from app.my_recipient())
  order by t.sort, t.label;
$$;
revoke all on function public.my_notification_prefs() from public, anon;
grant execute on function public.my_notification_prefs() to authenticated;

create or replace function public.set_notification_pref(p_event text, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; v_urgent boolean;
begin
  select * into me from app.my_recipient() limit 1;
  if me is null or num_nonnulls(me.guardian_id, me.staff_id, me.student_id) = 0 then raise exception 'Sign in first'; end if;
  select urgent into v_urgent from public.notification_event_type where key = p_event;
  if v_urgent is null or p_event = 'digest' then raise exception 'Unknown kind of message'; end if;
  if p_mode not in ('immediate', 'digest', 'off') then raise exception 'Choose immediately, daily digest or app only'; end if;
  if v_urgent and p_mode <> 'immediate' then raise exception 'Urgent messages always come straight away'; end if;
  delete from public.notification_pref np where np.school_id = public.current_school_id() and np.event_key = p_event
    and np.guardian_id is not distinct from me.guardian_id and np.staff_id is not distinct from me.staff_id and np.student_id is not distinct from me.student_id;
  if p_mode <> 'immediate' then
    insert into public.notification_pref (school_id, guardian_id, staff_id, student_id, event_key, mode)
    values (public.current_school_id(), me.guardian_id, me.staff_id, me.student_id, p_event, p_mode);
  end if;
end $$;
revoke all on function public.set_notification_pref(text, text) from public, anon;
grant execute on function public.set_notification_pref(text, text) to authenticated;

create or replace function public.notify(p_school bigint, p_event text, p_dedupe text, p_guardian bigint, p_staff bigint,
                                         p_student bigint, p_vars jsonb, p_title text, p_body text, p_link text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_phone text; v_email text; s record; v_body text; v_title text; v_tsub text; v_tbody text; v_text text;
  v_to text; v_raw text; v_type record; v_on boolean; v_status text; v_err text; v_due timestamptz; v_sent int; v_mode text;
begin
  -- colleges and universities: whatever a parent is told, the student is told too (once), and parents only when the institution keeps them informed
  if p_guardian is not null and public.is_higher_ed(p_school) then
    if p_student is not null and p_event <> 'announcement' then
      perform public.notify_safe(p_school, p_event, public.student_copy_key(p_student, p_event, p_title, p_body, p_vars), null, null, p_student, p_vars, p_title, p_body, p_link);
    end if;
    if not coalesce((select sc.notify_guardians from public.school sc where sc.id = p_school), true) then return null; end if;
  end if;
  -- the recipient must belong to this institution
  if p_guardian is not null then
    select g.phone, g.email into v_phone, v_email from public.guardian g where g.id = p_guardian and g.school_id = p_school;
  elsif p_staff is not null then
    select st.phone, st.email into v_phone, v_email from public.staff st where st.id = p_staff and st.school_id = p_school;
  elsif p_student is not null then
    -- colleges and universities: the student is told directly
    select st.phone, st.email into v_phone, v_email from public.student st where st.id = p_student and st.school_id = p_school;
  end if;
  if not found then raise exception 'Recipient is not at this institution'; end if;

  select coalesce(tt.subject, p_title), coalesce(tt.body, p_body) into v_title, v_body
    from (select 1) x left join lateral (
      select subject, body from public.notification_template nt
      where nt.event_key = p_event and nt.channel = 'inbox' and nt.active and (nt.school_id = p_school or nt.school_id is null)
      order by nt.school_id nulls last limit 1) tt on true;
  insert into public.notification (school_id, guardian_id, staff_id, student_id, event_key, title, body, link, dedupe_key)
  values (p_school, p_guardian, p_staff, p_student, p_event,
          left(public.render_template(v_title, p_vars), 200), left(public.render_template(v_body, p_vars), 2000), p_link, p_dedupe)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then return null; end if;   -- already sent for this event

  select * into v_type from public.notification_event_type where key = p_event;
  -- the person's own choice for this kind of message (urgent ones always go straight away)
  if not coalesce(v_type.urgent, false) then
    select np.mode into v_mode from public.notification_pref np
     where np.school_id = p_school and np.event_key = p_event
       and np.guardian_id is not distinct from p_guardian and np.staff_id is not distinct from p_staff
       and (case when p_guardian is null and p_staff is null then np.student_id = p_student else np.student_id is null end);
    if v_mode = 'off' then return v_id; end if;
    if v_mode = 'digest' then update public.notification set digest_pending = true where id = v_id; return v_id; end if;
  end if;
  for s in select * from public.notification_setting ns where ns.school_id = p_school and ns.provider <> 'off' loop
    -- is this channel on for this event? the office's choice, else the default
    select ec.enabled into v_on from public.notification_event_channel ec where ec.school_id = p_school and ec.event_key = p_event and ec.channel = s.channel;
    if v_on is null then v_on := coalesce(s.channel = any(v_type.channels), false); end if;
    if not v_on then continue; end if;

    v_tsub := null; v_tbody := null; v_text := null;
    select nt.subject, nt.body, nt.external_id into v_tsub, v_tbody, v_text from public.notification_template nt
      where nt.event_key = p_event and nt.channel = s.channel and nt.active and (nt.school_id = p_school or nt.school_id is null)
      order by nt.school_id nulls last limit 1;
    v_raw := case when s.channel = 'email' then v_email else v_phone end;
    v_to := case when s.channel = 'email' then nullif(trim(lower(v_email)), '') else public.normalise_phone(v_phone) end;
    v_status := 'queued'; v_err := null; v_due := now();
    if v_to is null then
      v_status := 'skipped';
      v_err := case when v_raw is null or trim(v_raw) = '' then 'No ' || case when s.channel = 'email' then 'email' else 'phone number' end || ' on record'
                    else 'Phone number is not a valid mobile number' end;
    elsif s.daily_limit is not null then
      select count(*) into v_sent from public.notification_delivery d
        where d.school_id = p_school and d.channel = s.channel and d.status in ('queued', 'sending', 'sent')
          and d.created_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata');
      if v_sent >= s.daily_limit then v_status := 'skipped'; v_err := 'Daily limit reached'; end if;
    end if;
    -- a student and a parent often share one number: the same message goes to it once
    if v_status = 'queued' and public.is_higher_ed(p_school) and exists (select 1 from public.notification_delivery d
         where d.school_id = p_school and d.channel = s.channel and d.to_address = v_to and d.created_at > now() - interval '1 day'
           and d.body = left(public.render_template(coalesce(v_tbody, v_body), p_vars), 2000)) then
      v_status := 'skipped'; v_err := 'The same message already went to this number';
    end if;
    if v_status = 'queued' and s.channel <> 'email' and not coalesce(v_type.urgent, false) then v_due := public.after_quiet_hours(now()); end if;
    insert into public.notification_delivery (school_id, notification_id, channel, provider, to_address, subject, body, external_id,
                                              status, last_error, priority, dedupe_key, next_attempt_at)
    values (p_school, v_id, s.channel, s.provider, v_to,
            left(public.render_template(coalesce(v_tsub, v_title), p_vars), 200),
            left(public.render_template(coalesce(v_tbody, v_body), p_vars), 2000),
            v_text, v_status, v_err, case when coalesce(v_type.urgent, false) then 1 else 5 end, p_dedupe, v_due)
    on conflict do nothing;   -- the same number already gets this message (parents sharing a phone)
  end loop;
  return v_id;
end $$;


create or replace function public.send_notification_digests() returns int
language plpgsql security definer set search_path = '' as $$
declare sc record; n int; v_total int := 0; v_day text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
begin
  for sc in select distinct n.school_id from public.notification n where n.digest_pending loop
    with pend as (
      select n.id, n.guardian_id, n.staff_id, case when n.guardian_id is null and n.staff_id is null then n.student_id end student_id, n.title, n.created_at
      from public.notification n where n.school_id = sc.school_id and n.digest_pending),
    grp as (
      select p.guardian_id, p.staff_id, p.student_id, count(*) c, max(p.id) last_id,
        string_agg('- ' || p.title, chr(10) order by p.created_at) lines
      from pend p group by p.guardian_id, p.staff_id, p.student_id),
    who as (
      select g.*, coalesce(gu.phone, st.phone, su.phone) phone, coalesce(gu.email, st.email, su.email) email,
        coalesce('g' || g.guardian_id, 't' || g.staff_id, 's' || g.student_id) rk
      from grp g
      left join public.guardian gu on gu.id = g.guardian_id and gu.school_id = sc.school_id
      left join public.staff st on st.id = g.staff_id and st.school_id = sc.school_id
      left join public.student su on su.id = g.student_id and su.school_id = sc.school_id),
    chan as (
      select ns.channel, ns.provider from public.notification_setting ns
      where ns.school_id = sc.school_id and ns.provider <> 'off'
        and coalesce((select ec.enabled from public.notification_event_channel ec where ec.school_id = sc.school_id and ec.event_key = 'digest' and ec.channel = ns.channel),
                     exists (select 1 from public.notification_event_type t where t.key = 'digest' and ns.channel = any(t.channels))) ),
    ins as (
      insert into public.notification_delivery (school_id, notification_id, channel, provider, to_address, subject, body, status, priority, dedupe_key, next_attempt_at)
      select sc.school_id, w.last_id, ch.channel, ch.provider, x.addr,
        'Today: ' || w.c || ' update' || case when w.c > 1 then 's' else '' end,
        left('Today''s updates (' || w.c || '):' || chr(10) || w.lines || chr(10) || 'Open CampusTwin, Notifications, for details.', 2000),
        'queued', 5, 'digest:' || v_day || ':' || w.rk, now()
      from who w cross join chan ch
      cross join lateral (select case when ch.channel = 'email' then nullif(trim(lower(w.email)), '') else public.normalise_phone(w.phone) end addr) x
      where x.addr is not null
      on conflict do nothing
      returning 1)
    select count(*) into n from ins;
    update public.notification set digest_pending = false where school_id = sc.school_id and digest_pending;
    v_total := v_total + n;
  end loop;
  return v_total;
end $$;
revoke all on function public.send_notification_digests() from public, anon, authenticated;
grant execute on function public.send_notification_digests() to service_role;
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'notifications-digest';
  perform cron.schedule('notifications-digest', '30 13 * * *', 'select public.send_notification_digests()');   -- 19:00 IST
end $$;

create or replace function public.outbox_announcement() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is distinct from new.published_at) and new.course_id is not null then
    insert into public.notification_outbox (school_id, event_key, ref_id, not_before)
    values (new.school_id, 'announcement_course', new.id, greatest(now(), new.published_at));
    return null;
  end if;
  if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is distinct from new.published_at) then
    insert into public.notification_outbox (school_id, event_key, ref_id, not_before)
    values (new.school_id, 'announcement', new.id, greatest(now(), new.published_at));
    -- colleges and universities: notices go to the students themselves too
    if public.is_higher_ed(new.school_id) then
      insert into public.notification_outbox (school_id, event_key, ref_id, not_before)
      values (new.school_id, 'announcement_students', new.id, greatest(now(), new.published_at));
    end if;
  end if;
  return null;
exception when others then raise warning 'outbox_announcement: %', sqlerrm; return null;
end $$;


-- a course announcement to its teachers, registered students and (when allowed) their parents, 500 per pass
create or replace function public.fan_out_course(o public.notification_outbox) returns int
language plpgsql security definer set search_path = '' as $$
declare x record; r record; v_vars jsonb; v_school text; v_n int := 0; v_cnt int := 0; v_last bigint; v_parents boolean;
begin
  select a.id, a.title, a.body, a.course_id, a.semester_id, a.published_at, c.code into x
    from public.announcement a join public.course c on c.id = a.course_id where a.id = o.ref_id and a.school_id = o.school_id;
  if x.id is null or x.published_at > now() + interval '1 minute' then return 0; end if;
  select coalesce(nullif(s.short_name, ''), s.name), s.course_announce_parents and coalesce(s.notify_guardians, true) into v_school, v_parents from public.school s where s.id = o.school_id;
  v_vars := jsonb_build_object('school', v_school, 'course', x.code, 'title', x.code || ': ' || x.title, 'text', left(x.body, 600));
  for r in
    select k, kind, rid from (
      select 1::bigint * 1000000000000 + ta.staff_id k, 't' kind, ta.staff_id rid
      from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id join public.semester sm on sm.id = x.semester_id
      where sb.course_id = x.course_id and ta.academic_year_id = sm.academic_year_id and ta.school_id = o.school_id
      union
      select 2::bigint * 1000000000000 + cr.student_id, 's', cr.student_id
      from public.course_registration cr join public.programme_course pc on pc.id = cr.programme_course_id
      where cr.semester_id = x.semester_id and pc.course_id = x.course_id and cr.status not in ('dropped', 'withdrawn')
      union
      select 3::bigint * 1000000000000 + gs.guardian_id, 'g', gs.guardian_id
      from public.course_registration cr join public.programme_course pc on pc.id = cr.programme_course_id
      join public.guardian_student gs on gs.student_id = cr.student_id and gs.school_id = o.school_id
      where v_parents and cr.semester_id = x.semester_id and pc.course_id = x.course_id and cr.status not in ('dropped', 'withdrawn')) t
    where k > coalesce(o.cursor_id, 0)
    order by k limit 500
  loop
    if public.notify_safe(o.school_id, 'course_announcement',
         case r.kind when 's' then public.student_copy_key(r.rid, 'course_announcement', '{title}', '{text}', v_vars) else 'course_ann:' || x.id end,
         case when r.kind = 'g' then r.rid end, case when r.kind = 't' then r.rid end, case when r.kind = 's' then r.rid end,
         v_vars, '{title}', '{text}', '/dashboard/announcements') is not null then v_n := v_n + 1; end if;
    v_last := r.k; v_cnt := v_cnt + 1;
  end loop;
  if v_cnt = 500 then
    update public.notification_outbox set cursor_id = v_last, sent = coalesce(sent, 0) + v_n where id = o.id;
    return -(v_n + 1);
  end if;
  return v_n;
end $$;
revoke all on function public.fan_out_course(public.notification_outbox) from public, anon, authenticated;

create or replace function public.fan_out_notifications(p_limit int default 200) returns int
language plpgsql security definer set search_path = '' as $$
declare o public.notification_outbox; v_total int := 0; v_n int; v_start timestamptz := clock_timestamp();
begin
  for o in select * from public.notification_outbox where processed_at is null and not_before <= now()
           order by not_before limit p_limit for update skip locked loop
    exit when clock_timestamp() - v_start > interval '20 seconds';
    begin
      v_n := case o.event_key when 'result_published' then public.fan_out_result(o) when 'exam_timetable' then public.fan_out_exam(o) when 'announcement_course' then public.fan_out_course(o) else public.fan_out_one(o) end;
      if v_n < 0 then
        v_total := v_total - v_n - 1;
      else
        update public.notification_outbox set processed_at = now(), sent = coalesce(sent, 0) + v_n, error = null where id = o.id;
        v_total := v_total + v_n;
      end if;
    exception when others then
      update public.notification_outbox set attempts = attempts + 1, error = left(sqlerrm, 300),
        processed_at = case when attempts + 1 >= 3 then now() end,
        not_before = now() + (attempts + 1) * interval '5 minutes'
      where id = o.id;
    end;
  end loop;
  return v_total;
end $$;
revoke all on function public.fan_out_notifications(int) from public, anon, authenticated;
grant execute on function public.fan_out_notifications(int) to service_role;


-- ---------- pinned resources ----------
alter table public.lesson_material add column if not exists pinned boolean not null default false;
create index if not exists idx_lesson_material_pinned on public.lesson_material (lesson_id) where pinned;
create or replace function public.pin_lesson_material(p_id bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.lesson_material m set pinned = coalesce(p_on, false) from public.lesson_log l
  where m.id = p_id and l.id = m.lesson_id and l.school_id = public.current_school_id() and app.can_teach_lesson(l.section_id, l.subject_id);
  if not found then raise exception 'Only the teacher of this subject can pin material'; end if;
end $$;
revoke all on function public.pin_lesson_material(bigint, boolean) from public, anon;
grant execute on function public.pin_lesson_material(bigint, boolean) to authenticated;

-- the pinned resources of a section+subject (and the course-wide ones), newest first
create or replace function public.lesson_resources(p_section bigint, p_subject bigint)
returns table (id bigint, title text, url text, file boolean, on_date date)
language sql stable security definer set search_path = '' as $$
  select m.id, m.title, m.url, m.file_key is not null, l.on_date
  from public.lesson_material m join public.lesson_log l on l.id = m.lesson_id
  where m.pinned and l.school_id = public.current_school_id() and l.subject_id = p_subject and l.academic_year_id = app.current_year_id()
    and (l.section_id = p_section or l.section_id is null)
    and (app.can_see_lessons(p_section, p_subject) or app.can_see_lessons(null, p_subject))
  order by l.on_date desc, m.id desc
  limit 50;
$$;
revoke all on function public.lesson_resources(bigint, bigint) from public, anon;
grant execute on function public.lesson_resources(bigint, bigint) to authenticated;
-- the office/head: do parents also get course announcements
create or replace function public.set_course_announce_parents(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin_scope(), false) then raise exception 'Only the office or the head can change this'; end if;
  update public.school set course_announce_parents = coalesce(p_on, false) where id = public.current_school_id();
end $$;
revoke all on function public.set_course_announce_parents(boolean) from public, anon;
grant execute on function public.set_course_announce_parents(boolean) to authenticated;
commit;
notify pgrst, 'reload schema';
