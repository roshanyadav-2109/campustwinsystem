-- 0812 TALK spaces made from data (campus-messaging-study.md §0; owner decisions 2 Dec 2026).
-- Nobody creates spaces by hand. A space is made the first time one of its members opens TALK, and who is in it is
-- worked out live from CampusTwin's own records, so it never goes stale:
--   campus  : everyone at the campus (the campus's view of today's forum: threads with no room, tagged for or written
--             at that campus). Any member of the TALK can open any campus space, as today.
--   class   : section x academic year (a fresh group every year). Students from student_enrollment, staff from
--             teacher_allotment. Notices style: only staff and moderators start topics; students reply.
--   course  : course x semester (a fresh group every term). Students from acad.course_registration (approved or
--             registered, not withdrawn), staff from teacher_allotment via subject.course_id. Forum style.
-- States for a person: current (read, post, notified) · past (an older year or term: read and post, no notifications)
-- · earlier (moved to another section this year: read up to the move, no posting, no notifications) · mod (TALK
-- moderators of that campus or all) · open (another campus's space). Leaving the institution ends everything at once
-- (app.talk_me needs an active student or academic staff member).
-- section_id is overwritten in place, so moves are recorded here by an additive trigger on student_enrollment.
begin;

create table if not exists talk.talk_room (
  id               bigserial primary key,
  space_id         bigint not null references talk.talk_space(id) on delete cascade,
  school_id        bigint not null references public.school(id) on delete cascade,
  kind             text not null check (kind in ('campus', 'class', 'course')),
  section_id       bigint references public.section(id) on delete cascade,
  academic_year_id bigint references public.academic_year(id) on delete cascade,
  course_id        bigint references acad.course(id) on delete cascade,
  semester_id      bigint references public.semester(id) on delete cascade,
  name             text not null,
  closed_at        timestamptz,
  created_at       timestamptz not null default now(),
  check ((kind = 'campus' and section_id is null and course_id is null)
      or (kind = 'class' and section_id is not null and academic_year_id is not null and course_id is null)
      or (kind = 'course' and course_id is not null and semester_id is not null and section_id is null))
);
create unique index if not exists talk_room_campus_uq on talk.talk_room (space_id, school_id) where kind = 'campus';
create unique index if not exists talk_room_class_uq on talk.talk_room (section_id, academic_year_id) where kind = 'class';
create unique index if not exists talk_room_course_uq on talk.talk_room (course_id, semester_id) where kind = 'course';
create index if not exists talk_room_space on talk.talk_room (space_id, school_id);
alter table talk.talk_room enable row level security;
revoke all on talk.talk_room from public, anon, authenticated;

alter table talk.talk_thread add column if not exists room_id bigint references talk.talk_room(id) on delete set null;
create index if not exists talk_thread_room on talk.talk_thread (room_id, last_activity_at desc) where room_id is not null;

-- moves between sections within a year (section_id is updated in place)
create table if not exists talk.talk_section_move (
  id               bigserial primary key,
  school_id        bigint not null,
  student_id       bigint not null references public.student(id) on delete cascade,
  academic_year_id bigint not null,
  from_section     bigint not null,
  to_section       bigint,
  moved_at         timestamptz not null default now()
);
create index if not exists talk_section_move_student on talk.talk_section_move (student_id, academic_year_id);
alter table talk.talk_section_move enable row level security;
revoke all on talk.talk_section_move from public, anon, authenticated;

create or replace function app.talk_on_section_move() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.section_id is not null and new.section_id is distinct from old.section_id then
    insert into talk.talk_section_move (school_id, student_id, academic_year_id, from_section, to_section)
    values (new.school_id, new.student_id, new.academic_year_id, old.section_id, new.section_id);
  end if;
  return null;
end $$;
revoke all on function app.talk_on_section_move() from public, anon;
drop trigger if exists talk_section_move on public.student_enrollment;
create trigger talk_section_move after update of section_id on public.student_enrollment
  for each row execute function app.talk_on_section_move();

-- spaces a person follows or mutes (no row = following, the default for members)
create table if not exists talk.talk_room_follow (
  uid        uuid not null,
  room_id    bigint not null references talk.talk_room(id) on delete cascade,
  follow     boolean not null default true,
  notify     text not null default 'default' check (notify in ('default', 'all', 'off')),
  updated_at timestamptz not null default now(),
  primary key (uid, room_id)
);
alter table talk.talk_room_follow enable row level security;
revoke all on talk.talk_room_follow from public, anon, authenticated;

-- Make the spaces of one person (their campus rooms, classes and courses, past ones too). Idempotent, set-based,
-- bounded by that person's own records.
create or replace function app.talk_rooms_ensure(p_space bigint, p_staff bigint, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- a campus space for every campus of this TALK
  insert into talk.talk_room (space_id, school_id, kind, name)
  select p_space, s.id, 'campus', s.name from app.talk_space_schools(p_space) x join public.school s on s.id = x
  on conflict do nothing;
  if p_student is not null then
    insert into talk.talk_room (space_id, school_id, kind, section_id, academic_year_id, name)
    select distinct p_space, se.school_id, 'class', e.section_id, e.academic_year_id, concat_ws(' – ', cl.name, se.name)
      from (select e0.section_id, e0.academic_year_id from public.student_enrollment e0 where e0.student_id = p_student and e0.section_id is not null
            union select m.from_section, m.academic_year_id from talk.talk_section_move m where m.student_id = p_student) e
      join public.section se on se.id = e.section_id join public.class cl on cl.id = se.class_id
    on conflict do nothing;
    insert into talk.talk_room (space_id, school_id, kind, course_id, semester_id, name)
    select distinct p_space, c.school_id, 'course', pc.course_id, r.semester_id, c.name
      from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id join acad.course c on c.id = pc.course_id
     where r.student_id = p_student and r.status in ('approved', 'registered') and r.withdrawn_at is null
    on conflict do nothing;
  end if;
  if p_staff is not null then
    insert into talk.talk_room (space_id, school_id, kind, section_id, academic_year_id, name)
    select distinct p_space, se.school_id, 'class', a.section_id, a.academic_year_id, concat_ws(' – ', cl.name, se.name)
      from public.teacher_allotment a join public.section se on se.id = a.section_id join public.class cl on cl.id = se.class_id
     where a.staff_id = p_staff
    on conflict do nothing;
    -- a course the person teaches, in every term of that year in which students registered for it
    insert into talk.talk_room (space_id, school_id, kind, course_id, semester_id, name)
    select distinct p_space, c.school_id, 'course', c.id, sm.id, c.name
      from public.teacher_allotment a join public.subject sb on sb.id = a.subject_id join acad.course c on c.id = sb.course_id
      join public.semester sm on sm.academic_year_id = a.academic_year_id
     where a.staff_id = p_staff
       and exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
                    where r.semester_id = sm.id and pc.course_id = c.id and r.status in ('approved', 'registered') and r.withdrawn_at is null)
    on conflict do nothing;
  end if;
end $$;

-- Every space one person can open, with their state. One row per space (the strongest state wins).
create or replace function app.talk_rooms_for(p_space bigint, p_school bigint, p_staff bigint, p_student bigint, p_mod_all boolean, p_mod_campus bigint)
returns table (room_id bigint, state text, until_at timestamptz, can_ask boolean)
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date d),
  rows as (
    -- campus spaces: their own campus is current; any other campus of this TALK is open, as the forum is today
    select r.id, case when r.school_id = p_school then 'current' else 'open' end st, null::timestamptz u, true ask
      from talk.talk_room r where r.space_id = p_space and r.kind = 'campus'
    union all
    -- class: the student's enrolments (this year current, older years past)
    select r.id, case when ay.is_current then 'current' else 'past' end, null, false
      from public.student_enrollment e
      join talk.talk_room r on r.kind = 'class' and r.section_id = e.section_id and r.academic_year_id = e.academic_year_id
      join public.academic_year ay on ay.id = e.academic_year_id
     where p_student is not null and e.student_id = p_student
    union all
    -- class: a section the student moved out of: readable up to the move, no posting
    select r.id, 'earlier', max(m.moved_at), false
      from talk.talk_section_move m
      join talk.talk_room r on r.kind = 'class' and r.section_id = m.from_section and r.academic_year_id = m.academic_year_id
     where p_student is not null and m.student_id = p_student
     group by r.id
    union all
    -- class: staff who teach the section or are its class teacher
    select r.id, case when ay.is_current then 'current' else 'past' end, null, true
      from public.teacher_allotment a
      join talk.talk_room r on r.kind = 'class' and r.section_id = a.section_id and r.academic_year_id = a.academic_year_id
      join public.academic_year ay on ay.id = a.academic_year_id
     where p_staff is not null and a.staff_id = p_staff
    union all
    -- course: the student's registrations (dropped or withdrawn ones end access)
    select r.id, case when sm.is_current or sm.starts_on > (select d from today) then 'current' else 'past' end, null, true
      from acad.course_registration cr
      join acad.programme_course pc on pc.id = cr.programme_course_id
      join talk.talk_room r on r.kind = 'course' and r.course_id = pc.course_id and r.semester_id = cr.semester_id
      join public.semester sm on sm.id = cr.semester_id
     where p_student is not null and cr.student_id = p_student and cr.status in ('approved', 'registered') and cr.withdrawn_at is null
    union all
    -- course: staff who teach it that year
    select r.id, case when sm.is_current or sm.starts_on > (select d from today) then 'current' else 'past' end, null, true
      from public.teacher_allotment a
      join public.subject sb on sb.id = a.subject_id
      join talk.talk_room r on r.kind = 'course' and r.course_id = sb.course_id
      join public.semester sm on sm.id = r.semester_id and sm.academic_year_id = a.academic_year_id
     where p_staff is not null and a.staff_id = p_staff
    union all
    -- moderators: every class and course space of their campus, or of all campuses
    select r.id, 'mod', null, true
      from talk.talk_room r
     where r.space_id = p_space and r.kind <> 'campus' and (coalesce(p_mod_all, false) or r.school_id = p_mod_campus))
  select distinct on (x.id) x.id, x.st, x.u, x.ask
    from rows x join talk.talk_room r on r.id = x.id
   where r.space_id = p_space
   order by x.id, case x.st when 'current' then 1 when 'mod' then 2 when 'past' then 3 when 'open' then 4 else 5 end;
$$;

-- The caller's state in one space (null: no access).
create or replace function app.talk_room_state(p_room bigint)
returns table (state text, until_at timestamptz, can_ask boolean)
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then return; end if;
  return query select f.state, f.until_at, f.can_ask
    from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
end $$;

-- One gate for every function that touches a thread or a reply: no access to the thread's space → refused; a space
-- the person moved out of is read-only and shows nothing written after the move.
create or replace function app.talk_gate(p_thread bigint, p_reply bigint, p_write boolean) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_thread bigint := p_thread; v_room bigint; v_created timestamptz; v_reply_at timestamptz; st record;
begin
  if v_thread is null and p_reply is not null then
    select r.thread_id, r.created_at into v_thread, v_reply_at from talk.talk_reply r where r.id = p_reply;
  elsif p_reply is not null then
    select r.created_at into v_reply_at from talk.talk_reply r where r.id = p_reply;
  end if;
  select t.room_id, t.created_at into v_room, v_created from talk.talk_thread t where t.id = v_thread;
  if v_room is null then return; end if;
  select * into st from app.talk_room_state(v_room) limit 1;
  if st.state is null then raise exception 'This topic is in a space you are not part of'; end if;
  if st.state = 'earlier' then
    if v_created > st.until_at or coalesce(v_reply_at, '-infinity') > st.until_at then raise exception 'This was posted after you moved section'; end if;
    if p_write then raise exception 'You moved to another section, so this space is read-only for you'; end if;
  end if;
end $$;

-- The caller's spaces for the sidebar: current first, then Earlier this semester, then Past grouped by year or term.
create or replace function public.talk_my_spaces() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; v_uid uuid := auth.uid(); v_seen timestamptz;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  perform app.talk_rooms_ensure(me.space_id, me.staff_id, me.student_id);
  select s.seen_at into v_seen from talk.talk_seen s where s.uid = v_uid and s.space_id = me.space_id;
  v_seen := coalesce(v_seen, now());
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'name', r.name, 'state', f.state, 'until', f.until_at, 'can_ask', f.can_ask,
        'year', ay.name, 'term', case when sm.id is not null then initcap(sm.kind) || ' semester · ' || say.name end,
        'unread', exists (select 1 from talk.talk_thread t left join talk.talk_read rd on rd.uid = v_uid and rd.thread_id = t.id
                           where t.room_id = r.id and not t.hidden and t.deleted_at is null
                             and t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), v_seen)
                             and (f.until_at is null or t.created_at <= f.until_at)))
      order by case f.state when 'current' then 0 when 'mod' then 1 when 'earlier' then 2 else 3 end,
               case r.kind when 'campus' then 0 when 'class' then 1 else 2 end, coalesce(sm.starts_on, ay.start_date) desc nulls last, r.name)
      from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f
      join talk.talk_room r on r.id = f.room_id
      left join public.academic_year ay on ay.id = r.academic_year_id
      left join public.semester sm on sm.id = r.semester_id
      left join public.academic_year say on say.id = sm.academic_year_id
     where f.state in ('current', 'past', 'earlier') and r.closed_at is null), '[]'::jsonb);
end $$;

-- Members of a space, worked out live. Staff first (named), then students (counted, first 60 named).
create or replace function app.talk_room_people(p_room bigint)
returns table (kind text, person_id bigint, name text, detail text)
language sql stable security definer set search_path = '' as $$
  with r as (select * from talk.talk_room where id = p_room)
  -- campus: academic staff and active students of the campus
  select 'staff', st.id, st.full_name, 'Staff' from r join public.staff st on st.school_id = r.school_id
   where r.kind = 'campus' and (st.left_on is null or st.left_on > (now() at time zone 'Asia/Kolkata')::date) and st.role::text in ('subject_teacher', 'class_teacher', 'principal')
  union all
  select 'student', s.id, s.full_name, 'Student' from r join public.student s on s.school_id = r.school_id
   where r.kind = 'campus' and coalesce(s.status, 'active') = 'active'
  union all
  select distinct 'staff', st.id, st.full_name, case when bool_or(a.is_class_teacher) over (partition by st.id) then 'Class teacher' else 'Teacher' end
    from r join public.teacher_allotment a on a.section_id = r.section_id and a.academic_year_id = r.academic_year_id
    join public.staff st on st.id = a.staff_id where r.kind = 'class'
  union all
  select 'student', s.id, s.full_name, 'Student' from r join public.student_enrollment e on e.section_id = r.section_id and e.academic_year_id = r.academic_year_id
    join public.student s on s.id = e.student_id where r.kind = 'class' and coalesce(s.status, 'active') = 'active'
  union all
  select distinct 'staff', st.id, st.full_name, 'Teaches this course'
    from r join public.semester sm on sm.id = r.semester_id
    join public.subject sb on sb.course_id = r.course_id
    join public.teacher_allotment a on a.subject_id = sb.id and a.academic_year_id = sm.academic_year_id
    join public.staff st on st.id = a.staff_id where r.kind = 'course'
  union all
  select distinct 'student', s.id, s.full_name,
         case when exists (select 1 from acad.course_ta ta where ta.course_id = r.course_id and ta.semester_id = r.semester_id and ta.student_id = s.id) then 'Student · TA' else 'Student' end
    from r join acad.course_registration cr on cr.semester_id = r.semester_id and cr.status in ('approved', 'registered') and cr.withdrawn_at is null
    join acad.programme_course pc on pc.id = cr.programme_course_id and pc.course_id = r.course_id
    join public.student s on s.id = cr.student_id where r.kind = 'course' and coalesce(s.status, 'active') = 'active';
$$;

-- A space's header: name, kind, members, four faces, the caller's state, follow and notify.
create or replace function public.talk_space_view(p_room bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; st record; r talk.talk_room; v_uid uuid := auth.uid(); v_people jsonb; v_staff int; v_students int; fo talk.talk_room_follow;
  v_code text; v_term text;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into r from talk.talk_room x where x.id = p_room and x.space_id = me.space_id;
  if r.id is null then raise exception 'This space is not in your TALK'; end if;
  select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
  if st.state is null then raise exception 'This space is for its own members'; end if;
  select count(*) filter (where p.kind = 'staff'), count(*) filter (where p.kind = 'student'),
         (select coalesce(jsonb_agg(q.name), '[]'::jsonb) from (select p2.name from app.talk_room_people(p_room) p2 order by (p2.kind = 'staff') desc, p2.name limit 4) q)
    into v_staff, v_students, v_people from app.talk_room_people(p_room) p;
  select * into fo from talk.talk_room_follow f where f.uid = v_uid and f.room_id = p_room;
  if r.kind = 'course' then
    select c.code into v_code from acad.course c where c.id = r.course_id;
    select initcap(sm.kind) || ' semester · ' || y.name into v_term from public.semester sm join public.academic_year y on y.id = sm.academic_year_id where sm.id = r.semester_id;
  elsif r.kind = 'class' then
    select y.name into v_term from public.academic_year y where y.id = r.academic_year_id;
  end if;
  return jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'code', v_code, 'term', v_term,
    'style', case r.kind when 'class' then 'notices' else 'forum' end,
    'members', v_staff + v_students, 'staff', v_staff, 'students', v_students, 'people', v_people,
    'state', st.state, 'until', st.until_at, 'can_ask', st.can_ask and st.state <> 'earlier' and r.closed_at is null and coalesce(me.can_post, false),
    'can_post', st.state <> 'earlier' and r.closed_at is null and coalesce(me.can_post, false),
    'following', coalesce(fo.follow, st.state in ('current', 'mod')), 'notify', coalesce(fo.notify, 'default'),
    'school_id', r.school_id, 'closed', r.closed_at is not null);
end $$;

-- Conversation cards for a space: oldest to newest (the newest sits by the composer), each with its two latest replies.
create or replace function public.talk_space_topics(p_room bigint, p_before timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; st record; r talk.talk_room; v_uid uuid := auth.uid(); v_seen timestamptz; v_mod boolean;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into r from talk.talk_room x where x.id = p_room and x.space_id = me.space_id;
  select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
  if r.id is null or st.state is null then raise exception 'This space is for its own members'; end if;
  v_mod := me.mod_all or me.mod_campus is not null;
  select s.seen_at into v_seen from talk.talk_seen s where s.uid = v_uid and s.space_id = me.space_id;
  v_seen := coalesce(v_seen, now());
  return coalesce((
    select jsonb_agg(c order by c_at) from (
      select t.last_activity_at c_at, jsonb_build_object(
        'id', t.id, 'title', t.title, 'author', app.talk_author(t.author_staff, t.author_student), 'at', t.created_at,
        'body', case when t.deleted_at is not null then '' else left(regexp_replace(regexp_replace(t.body, '@\[(sf|st):[0-9]+\]', '@', 'g'), '\s+', ' ', 'g'), 400) end,
        'solved', t.accepted_reply_id is not null, 'pinned', t.pinned, 'locked', t.locked,
        'new', t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), v_seen),
        'replies', t.reply_count,
        'last', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'author', app.talk_author(q.author_staff, q.author_student),
                   'body', left(regexp_replace(regexp_replace(q.body, '@\[(sf|st):[0-9]+\]', '@', 'g'), '\s+', ' ', 'g'), 200),
                   'accepted', q.id = t.accepted_reply_id) order by q.created_at), '[]'::jsonb)
                 from (select * from talk.talk_reply q0 where q0.thread_id = t.id and not q0.hidden and q0.deleted_at is null
                         and (st.until_at is null or q0.created_at <= st.until_at)
                       order by q0.created_at desc limit 2) q)) c
        from talk.talk_thread t
        left join talk.talk_read rd on rd.uid = v_uid and rd.thread_id = t.id
       where t.space_id = me.space_id
         and (case when r.kind = 'campus' then t.room_id is null and (
                    exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = r.school_id)
                    or (t.author_school = r.school_id and not exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id is not null)))
                   else t.room_id = r.id end)
         and (t.deleted_at is null or t.reply_count > 0)
         and (not t.hidden or t.author_uid = v_uid or (v_mod and app.talk_mod_of(t.id, me.mod_all, me.mod_campus)))
         and (st.until_at is null or t.created_at <= st.until_at)
         and (p_before is null or t.last_activity_at < p_before)
       order by t.last_activity_at desc limit 30) z), '[]'::jsonb);
end $$;

-- Members tab
create or replace function public.talk_space_members(p_room bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; st record; v_n int;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
  if st.state is null then raise exception 'This space is for its own members'; end if;
  select count(*) into v_n from app.talk_room_people(p_room) p where p.kind = 'student';
  return jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'detail', p.detail) order by p.name), '[]'::jsonb) from app.talk_room_people(p_room) p where p.kind = 'staff'),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('name', q.name, 'detail', q.detail) order by q.name), '[]'::jsonb)
                   from (select p.name, p.detail from app.talk_room_people(p_room) p where p.kind = 'student' order by p.name limit 60) q),
    'student_count', v_n);
end $$;

-- Pinned tab
create or replace function public.talk_space_pinned(p_room bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; st record; r talk.talk_room;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into r from talk.talk_room x where x.id = p_room and x.space_id = me.space_id;
  select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
  if r.id is null or st.state is null then raise exception 'This space is for its own members'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'author', app.talk_author(t.author_staff, t.author_student), 'at', t.created_at) order by t.created_at desc)
    from talk.talk_thread t
   where t.space_id = me.space_id and t.pinned and not t.hidden and t.deleted_at is null
     and (st.until_at is null or t.created_at <= st.until_at)
     and (case when r.kind = 'campus' then t.room_id is null and (exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = r.school_id)
                                                              or t.author_school = r.school_id)
               else t.room_id = r.id end)), '[]'::jsonb);
end $$;

-- Follow a space or not; notify about every new topic, the default, or nothing.
create or replace function public.talk_space_follow(p_room bigint, p_follow boolean, p_notify text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; st record; v_uid uuid := auth.uid();
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
  if st.state is null then raise exception 'This space is for its own members'; end if;
  if p_notify is not null and p_notify not in ('default', 'all', 'off') then raise exception 'Choose all, default or off'; end if;
  insert into talk.talk_room_follow (uid, room_id, follow, notify) values (v_uid, p_room, p_follow, coalesce(p_notify, 'default'))
  on conflict (uid, room_id) do update set follow = excluded.follow, notify = coalesce(p_notify, talk.talk_room_follow.notify), updated_at = now();
  return jsonb_build_object('following', p_follow, 'notify', coalesce(p_notify, (select f.notify from talk.talk_room_follow f where f.uid = v_uid and f.room_id = p_room)));
end $$;

do $$ declare f text; begin
  foreach f in array array['app.talk_rooms_ensure(bigint, bigint, bigint)', 'app.talk_rooms_for(bigint, bigint, bigint, bigint, boolean, bigint)',
    'app.talk_room_state(bigint)', 'app.talk_gate(bigint, bigint, boolean)', 'app.talk_room_people(bigint)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.talk_my_spaces()', 'public.talk_space_view(bigint)', 'public.talk_space_topics(bigint, timestamptz)',
    'public.talk_space_members(bigint)', 'public.talk_space_pinned(bigint)', 'public.talk_space_follow(bigint, boolean, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
