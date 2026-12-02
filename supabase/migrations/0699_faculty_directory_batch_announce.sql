-- =============================================================================
-- 0699: Faculty directory for students and parents (colleges and universities),
--       and batch / course announcements that only the right faculty can send.
--
--  1. staff_contact_card gets the optional "About" fields staff fill in
--     themselves (qualifications, specialisation, short bio), whether the work
--     phone is shown to students (off by default) and whether they are listed.
--     Nothing is pulled from HR or the staff record: personal phone, address,
--     salary never leave the database through these functions.
--  2. school.faculty_directory: the institution switches the directory on or off
--     for students and parents (on by default). Staff always see it.
--  3. faculty_directory(): SECURITY DEFINER, only allowed columns, only this
--     institution's (campus's) teaching staff, courses taken from the live
--     teaching allocation of the current year (never typed by staff).
--  4. announcements:
--       * a BEFORE INSERT/UPDATE guard: the whole institution only for the office
--         or principal; a batch (section) audience only for batches the poster is
--         in charge of (colleges/universities) or has an allotment in (schools);
--         several batches in one post are fine when every one is the poster's own;
--       * course announcements may be narrowed to chosen batches that the teacher
--         teaches the course in; students outside those batches neither read nor
--         get the notice;
--       * my_announce_courses() lists each course's batches for the picker.
-- =============================================================================

alter table public.staff_contact_card
  add column if not exists show_phone     boolean not null default false,
  add column if not exists in_directory   boolean not null default true,
  add column if not exists qualifications text check (qualifications is null or char_length(qualifications) <= 200),
  add column if not exists specialisation text check (specialisation is null or char_length(specialisation) <= 300),
  add column if not exists bio            text check (bio is null or char_length(bio) <= 600);

alter table public.school add column if not exists faculty_directory boolean not null default true;

-- ---------------------------------------------------------------------------
-- My card (extended): the caller's own card, to edit it.
-- ---------------------------------------------------------------------------
drop function if exists public.my_contact_card();
create function public.my_contact_card()
returns table (staff_id bigint, full_name text, work_email text, work_phone text, office_room text, hours text,
               show_phone boolean, in_directory boolean, qualifications text, specialisation text, bio text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, c.work_email, c.work_phone, c.office_room, c.hours,
         coalesce(c.show_phone, false), coalesce(c.in_directory, true), c.qualifications, c.specialisation, c.bio
    from public.staff s left join public.staff_contact_card c on c.staff_id = s.id
   where s.id = app.my_staff_id() and s.school_id = public.current_school_id();
$$;
revoke all on function public.my_contact_card() from public, anon;
grant execute on function public.my_contact_card() to authenticated;

-- Save my own card, About fields included. Only the person edits this.
create or replace function public.save_my_card(p_email text, p_phone text, p_room text, p_hours text, p_show_phone boolean,
                                               p_in_directory boolean, p_qualifications text, p_specialisation text, p_bio text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me bigint := app.my_staff_id();
  v_school bigint := public.current_school_id();
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_me is null then raise exception 'Only staff have a contact card.'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Check the email address.'; end if;
  if v_phone is not null and (v_phone !~ '^[0-9+()\- ]+$' or char_length(v_phone) not between 6 and 20) then raise exception 'Check the phone number.'; end if;
  if char_length(coalesce(p_qualifications, '')) > 200 then raise exception 'Qualifications: up to 200 characters.'; end if;
  if char_length(coalesce(p_specialisation, '')) > 300 then raise exception 'Specialisation: up to 300 characters.'; end if;
  if char_length(coalesce(p_bio, '')) > 600 then raise exception 'Short bio: up to 600 characters.'; end if;
  insert into public.staff_contact_card (staff_id, school_id, work_email, work_phone, office_room, hours, show_phone, in_directory,
                                         qualifications, specialisation, bio, updated_by, updated_at)
  values (v_me, v_school, v_email, v_phone, nullif(btrim(coalesce(p_room, '')), ''), nullif(btrim(coalesce(p_hours, '')), ''),
          coalesce(p_show_phone, false) and v_phone is not null, coalesce(p_in_directory, true),
          nullif(btrim(coalesce(p_qualifications, '')), ''), nullif(btrim(coalesce(p_specialisation, '')), ''), nullif(btrim(coalesce(p_bio, '')), ''), v_me, now())
  on conflict (staff_id) do update set work_email = excluded.work_email, work_phone = excluded.work_phone,
    office_room = excluded.office_room, hours = excluded.hours, show_phone = excluded.show_phone, in_directory = excluded.in_directory,
    qualifications = excluded.qualifications, specialisation = excluded.specialisation, bio = excluded.bio,
    updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.save_my_card(text, text, text, text, boolean, boolean, text, text, text) from public, anon;
grant execute on function public.save_my_card(text, text, text, text, boolean, boolean, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The institution's switch for students and parents.
-- ---------------------------------------------------------------------------
create or replace function public.faculty_directory_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.faculty_directory from public.school s where s.id = public.current_school_id()), false)
         and public.is_higher_ed(public.current_school_id())
         and auth.uid() is not null;
$$;
revoke all on function public.faculty_directory_enabled() from public, anon;
grant execute on function public.faculty_directory_enabled() to authenticated;

create or replace function public.set_faculty_directory(p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) or coalesce(app.is_office(), false)) then
    raise exception 'Only the office or the head can change this';
  end if;
  update public.school set faculty_directory = coalesce(p_on, true) where id = public.current_school_id();
end $$;
revoke all on function public.set_faculty_directory(boolean) from public, anon;
grant execute on function public.set_faculty_directory(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The directory. Teaching staff of the caller's own institution (campus), with
-- the courses they teach this academic year from the teaching allocation.
-- Work phone only when the person chose to show it.
-- ---------------------------------------------------------------------------
create or replace function public.faculty_directory()
returns table (staff_id bigint, full_name text, photo text, designation text, dept text, courses jsonb,
               office_room text, hours text, work_email text, work_phone text, qualifications text, specialisation text, bio text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or auth.uid() is null then return; end if;
  if not public.is_higher_ed(v_school) then return; end if;
  if app.my_staff_id() is null then
    -- students and parents: only when the institution keeps it on
    if not exists (select 1 from app.my_owned_students() x) then return; end if;
    if not coalesce((select s.faculty_directory from public.school s where s.id = v_school), false) then return; end if;
  end if;
  return query
    with yr as (select coalesce((select sm.academic_year_id from public.semester sm where sm.school_id = v_school and sm.is_current limit 1),
                                (select ay.id from public.academic_year ay where ay.school_id = v_school and ay.is_current limit 1)) id),
    t as (select distinct ta.staff_id, c.id cid, c.code, c.name, c.department_id
            from public.teacher_allotment ta
            join yr on yr.id = ta.academic_year_id
            join public.subject sb on sb.id = ta.subject_id and sb.course_id is not null
            join acad.course c on c.id = sb.course_id and c.school_id = v_school
           where ta.school_id = v_school),
    agg as (select t.staff_id, jsonb_agg(jsonb_build_object('code', t.code, 'name', t.name) order by t.code) courses,
                   (array_agg(t.department_id order by t.code) filter (where t.department_id is not null))[1] dept_id
              from t group by t.staff_id),
    pos as (select distinct on (sp.staff_id) sp.staff_id, pt.name title, sp.department_id
              from public.staff_position sp join public.position_title pt on pt.id = sp.title_id
             where sp.school_id = v_school
               and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
               and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date
             order by sp.staff_id, pt.sort, pt.id)
    select st.id, st.full_name, case when st.photo_path like 'https://%' then st.photo_path end,
           coalesce(pos.title, 'Faculty'), coalesce(d.name, 'Other'), agg.courses,
           c.office_room, c.hours, c.work_email, case when coalesce(c.show_phone, false) then c.work_phone end,
           c.qualifications, c.specialisation, c.bio
      from agg
      join public.staff st on st.id = agg.staff_id and st.school_id = v_school and st.left_on is null
      left join public.staff_contact_card c on c.staff_id = st.id
      left join pos on pos.staff_id = st.id
      left join public.department d on d.id = coalesce(pos.department_id, agg.dept_id) and d.school_id = v_school
     where coalesce(c.in_directory, true)
     order by coalesce(d.name, 'Other'), st.full_name
     limit 600;
end $$;
revoke all on function public.faculty_directory() from public, anon;
grant execute on function public.faculty_directory() to authenticated;

-- ---------------------------------------------------------------------------
-- Announcement guard: who may post to which audience.
-- ---------------------------------------------------------------------------
create or replace function public.announcement_post_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_staff bigint := app.my_staff_id();
  v_admin boolean := coalesce(app.is_admin_scope(), false);
  v_ids bigint[]; v_year bigint; v_he boolean;
begin
  if auth.uid() is null or v_staff is null then return new; end if;
  if tg_op = 'UPDATE' and new.scope is not distinct from old.scope and new.class_id is not distinct from old.class_id
     and new.section_id is not distinct from old.section_id and new.section_ids is not distinct from old.section_ids
     and new.course_id is not distinct from old.course_id then
    return new;
  end if;
  v_he := public.is_higher_ed(new.school_id);
  v_ids := coalesce((select array_agg(distinct i) from unnest(array[new.section_id] || coalesce(new.section_ids, '{}')) i where i is not null), '{}');

  if new.course_id is null then
    if new.scope in ('school', 'class') then
      if not v_admin then raise exception 'Only the principal or office can post to the whole institution'; end if;
      return new;
    end if;
    if cardinality(v_ids) = 0 then raise exception 'Choose at least one batch'; end if;
  end if;

  if cardinality(v_ids) > 0 and exists (select 1 from unnest(v_ids) i where not exists (select 1 from public.section se where se.id = i and se.school_id = new.school_id)) then
    raise exception 'That batch belongs to another institution';
  end if;
  if v_admin or cardinality(v_ids) = 0 then return new; end if;

  if new.course_id is null then
    v_year := coalesce(new.academic_year_id, app.current_year_id());
    if exists (select 1 from unnest(v_ids) i where not exists (
         select 1 from public.teacher_allotment ta
          where ta.staff_id = v_staff and ta.section_id = i and ta.academic_year_id = v_year and (not v_he or ta.is_class_teacher))) then
      raise exception '%', case when v_he then 'You can post only to the batches you are in charge of' else 'You can post only to your own classes' end;
    end if;
  else
    select sm.academic_year_id into v_year from public.semester sm where sm.id = new.semester_id;
    if exists (select 1 from unnest(v_ids) i where not exists (
         select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
          where ta.staff_id = v_staff and ta.section_id = i and ta.academic_year_id = v_year and sb.course_id = new.course_id)) then
      raise exception 'You can choose only the batches where you teach this course';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.announcement_post_guard() from public, anon, authenticated;
drop trigger if exists trg_announcement_post_guard on comms.announcement;
create trigger trg_announcement_post_guard before insert or update on comms.announcement
  for each row execute function public.announcement_post_guard();

-- a student's batch for a course: the batch they attend it in, else their own batch
create or replace function app.my_course_batch_in(p_course bigint, p_semester bigint, p_ids bigint[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from acad.course_registration r
      join acad.programme_course pc on pc.id = r.programme_course_id
      join public.semester sm on sm.id = r.semester_id
     where r.semester_id = p_semester and pc.course_id = p_course and r.status not in ('dropped', 'withdrawn')
       and r.school_id = public.current_school_id() and r.student_id in (select app.my_owned_students())
       and coalesce(r.attend_section_id, (select e.section_id from public.student_enrollment e
              where e.student_id = r.student_id and e.academic_year_id = sm.academic_year_id order by (e.status = 'active') desc limit 1)) = any (p_ids));
$$;
revoke all on function app.my_course_batch_in(bigint, bigint, bigint[]) from public, anon;
grant execute on function app.my_course_batch_in(bigint, bigint, bigint[]) to authenticated;

drop policy if exists announcement_read_course on comms.announcement;
create policy announcement_read_course on comms.announcement for select using (
  course_id is not null and app.reads_course(course_id, semester_id)
  and (section_ids is null or app.teaches_course(course_id, semester_id) or app.my_course_batch_in(course_id, semester_id, section_ids)));

-- a course announcement may now carry the batches it is limited to (scope 'section' with the batch list)
alter table comms.announcement drop constraint if exists announcement_course_shape;
alter table comms.announcement add constraint announcement_course_shape check (
  (course_id is null) = (semester_id is null)
  and (course_id is null or (scope = 'school' and section_ids is null) or (scope = 'section' and section_ids is not null)));

-- course announcement, optionally to chosen batches (the guard checks them)
drop function if exists public.post_course_announcement(bigint, bigint, text, text);
create or replace function public.post_course_announcement(p_course bigint, p_semester bigint, p_title text, p_body text, p_section_ids bigint[] default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_staff bigint := app.my_staff_id(); v_year bigint;
begin
  if v_staff is null then raise exception 'Only staff can announce'; end if;
  if char_length(coalesce(trim(p_title), '')) not between 3 and 200 then raise exception 'Give a title (3 to 200 characters)'; end if;
  if char_length(coalesce(trim(p_body), '')) not between 1 and 5000 then raise exception 'Write the announcement'; end if;
  select academic_year_id into v_year from public.semester where id = p_semester and school_id = public.current_school_id();
  if v_year is null then raise exception 'Unknown semester'; end if;
  p_section_ids := (select array_agg(distinct i order by i) from unnest(p_section_ids) i where i is not null);
  if coalesce(cardinality(p_section_ids), 0) = 0 then
    insert into comms.announcement (school_id, title, body, scope, academic_year_id, created_by, course_id, semester_id)
    values (public.current_school_id(), trim(p_title), trim(p_body), 'school', v_year, v_staff, p_course, p_semester) returning id into v_id;
  else
    insert into comms.announcement (school_id, title, body, scope, section_id, section_ids, academic_year_id, created_by, course_id, semester_id)
    values (public.current_school_id(), trim(p_title), trim(p_body), 'section', p_section_ids[1], p_section_ids, v_year, v_staff, p_course, p_semester) returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.post_course_announcement(bigint, bigint, text, text, bigint[]) from public, anon;
grant execute on function public.post_course_announcement(bigint, bigint, text, text, bigint[]) to authenticated;

-- the picker: my courses with the batches each is taught in (office: every batch with students)
drop function if exists public.my_announce_courses();
create function public.my_announce_courses()
returns table (course_id bigint, semester_id bigint, code text, name text, students integer, sections jsonb)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.semester where school_id = public.current_school_id() and is_current limit 1),
  adm as (select coalesce(app.is_admin_scope(), false) a)
  select c.id, s.id, c.code, c.name,
    (select count(distinct r.student_id)::int from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
      where r.semester_id = s.id and pc.course_id = c.id and r.status not in ('dropped', 'withdrawn')),
    coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label) order by x.label) from (
        select distinct se.id, cl.name || '-' || se.name label
          from public.section se join public.class cl on cl.id = se.class_id
         where se.school_id = s.school_id
           and ((not adm.a and exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
                 where ta.staff_id = app.my_staff_id() and ta.section_id = se.id and ta.academic_year_id = s.academic_year_id and sb.course_id = c.id))
             or (adm.a and exists (select 1 from public.student_enrollment e where e.section_id = se.id and e.academic_year_id = s.academic_year_id)))
      ) x), '[]'::jsonb)
  from s cross join adm join acad.course c on c.school_id = s.school_id
  where app.my_staff_id() is not null and (
    exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
            where ta.staff_id = app.my_staff_id() and ta.academic_year_id = s.academic_year_id and sb.course_id = c.id)
    or (adm.a and exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
            where r.semester_id = s.id and pc.course_id = c.id and r.status not in ('dropped', 'withdrawn'))))
  order by c.code
  limit 500;
$$;
revoke all on function public.my_announce_courses() from public, anon;
grant execute on function public.my_announce_courses() to authenticated;

-- notifications: a batch-limited course announcement only reaches students (and parents) of those batches
create or replace function public.fan_out_course(o comms.notification_outbox)
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; r record; v_vars jsonb; v_school text; v_n int := 0; v_cnt int := 0; v_last bigint; v_parents boolean;
begin
  select a.id, a.title, a.body, a.course_id, a.semester_id, a.section_ids, a.published_at, c.code into x
    from comms.announcement a join acad.course c on c.id = a.course_id where a.id = o.ref_id and a.school_id = o.school_id;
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
      from acad.course_registration cr join acad.programme_course pc on pc.id = cr.programme_course_id join public.semester sm on sm.id = cr.semester_id
      where cr.semester_id = x.semester_id and pc.course_id = x.course_id and cr.status not in ('dropped', 'withdrawn')
        and (x.section_ids is null or coalesce(cr.attend_section_id, (select e.section_id from public.student_enrollment e
              where e.student_id = cr.student_id and e.academic_year_id = sm.academic_year_id order by (e.status = 'active') desc limit 1)) = any (x.section_ids))
      union
      select 3::bigint * 1000000000000 + gs.guardian_id, 'g', gs.guardian_id
      from acad.course_registration cr join acad.programme_course pc on pc.id = cr.programme_course_id join public.semester sm on sm.id = cr.semester_id
      join public.guardian_student gs on gs.student_id = cr.student_id and gs.school_id = o.school_id
      where v_parents and cr.semester_id = x.semester_id and pc.course_id = x.course_id and cr.status not in ('dropped', 'withdrawn')
        and (x.section_ids is null or coalesce(cr.attend_section_id, (select e.section_id from public.student_enrollment e
              where e.student_id = cr.student_id and e.academic_year_id = sm.academic_year_id order by (e.status = 'active') desc limit 1)) = any (x.section_ids))) t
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
    update comms.notification_outbox set cursor_id = v_last, sent = coalesce(sent, 0) + v_n where id = o.id;
    return -(v_n + 1);
  end if;
  return v_n;
end $$;
revoke all on function public.fan_out_course(comms.notification_outbox) from public, anon, authenticated;

notify pgrst, 'reload schema';
