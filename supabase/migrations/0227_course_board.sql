-- Course discussion and doubts board (colleges and universities, regular classes).
--   One private board per course per semester: only the students registered for the course (repeaters and backlog
--   batches included), its teachers, the student teaching assistants (TAs) the teacher names, the heads whose sections
--   take the course, and the office/principal can open it.
--   Threads are doubts, discussions, resources or announcements (the last two by the teacher or a TA); a thread can be
--   for the whole course or only the writer's section. A student may ask anonymously: classmates see "A classmate",
--   teachers see who asked. Replies; the asker, the teacher or a TA accepts the answer; upvotes; pin, close, hide with a
--   reason (the writer still sees a hidden post); reports go to the course teachers; a graded lock keeps replies hidden
--   from students and closed until a date (no solutions to a graded assignment before it is due).
--   Search (full text) and "similar questions" while typing a title (trigram), lists of 30 at a time.
--   The tables are reached only through these functions; every function checks the institution and the board.
begin;
create table if not exists public.course_thread (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id     bigint not null references public.semester(id) on delete cascade,
  course_id       bigint not null references public.course(id) on delete cascade,
  section_id      bigint references public.section(id) on delete set null,
  author_uid      uuid not null default auth.uid(),
  author_student  bigint references public.student(id) on delete set null,
  author_staff    bigint references public.staff(id) on delete set null,
  kind            text not null default 'doubt' check (kind in ('doubt', 'discussion', 'resource', 'announcement')),
  title           text not null check (char_length(title) between 3 and 160),
  body            text not null check (char_length(body) between 1 and 8000),
  week            smallint check (week is null or week between 1 and 30),
  tags            text[] not null default '{}' check (cardinality(tags) <= 5),
  anonymous       boolean not null default false,
  pinned          boolean not null default false,
  closed          boolean not null default false,
  hidden          boolean not null default false,
  hidden_reason   text check (hidden_reason is null or char_length(hidden_reason) <= 200),
  locked_until    timestamptz,
  accepted_reply_id bigint,
  staff_replied   boolean not null default false,
  reply_count     int not null default 0,
  upvotes         int not null default 0,
  last_activity_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  search          tsvector generated always as (to_tsvector('simple'::regconfig, title || ' ' || body)) stored
);
create index if not exists idx_course_thread_board on public.course_thread (semester_id, course_id, pinned desc, last_activity_at desc);
create index if not exists idx_course_thread_search on public.course_thread using gin (search);
create index if not exists idx_course_thread_title_trgm on public.course_thread using gin (title public.gin_trgm_ops);
create index if not exists idx_course_thread_author on public.course_thread (author_uid, created_at);

create table if not exists public.course_reply (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  thread_id      bigint not null references public.course_thread(id) on delete cascade,
  author_uid     uuid not null default auth.uid(),
  author_student bigint references public.student(id) on delete set null,
  author_staff   bigint references public.staff(id) on delete set null,
  body           text not null check (char_length(body) between 1 and 8000),
  anonymous      boolean not null default false,
  hidden         boolean not null default false,
  hidden_reason  text check (hidden_reason is null or char_length(hidden_reason) <= 200),
  upvotes        int not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists idx_course_reply_thread on public.course_reply (thread_id, created_at);
create index if not exists idx_course_reply_author on public.course_reply (author_uid, created_at);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'course_thread_accepted_fk') then
    alter table public.course_thread add constraint course_thread_accepted_fk foreign key (accepted_reply_id) references public.course_reply(id) on delete set null;
  end if;
end $$;

create table if not exists public.course_vote (
  uid       uuid not null default auth.uid(),
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  thread_id bigint references public.course_thread(id) on delete cascade,
  reply_id  bigint references public.course_reply(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((thread_id is null) <> (reply_id is null))
);
create unique index if not exists uq_course_vote_thread on public.course_vote (uid, thread_id) where thread_id is not null;
create unique index if not exists uq_course_vote_reply on public.course_vote (uid, reply_id) where reply_id is not null;

create table if not exists public.course_ta (
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id bigint not null references public.semester(id) on delete cascade,
  course_id   bigint not null references public.course(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  named_by    bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (semester_id, course_id, student_id)
);

create table if not exists public.course_flag (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  thread_id  bigint not null references public.course_thread(id) on delete cascade,
  reply_id   bigint references public.course_reply(id) on delete cascade,
  uid        uuid not null default auth.uid(),
  reason     text not null check (char_length(reason) between 3 and 200),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_course_flag on public.course_flag (uid, thread_id, coalesce(reply_id, 0));
create index if not exists idx_course_flag_open on public.course_flag (thread_id) where resolved_at is null;

do $$ declare t text; begin
  foreach t in array array['course_thread', 'course_reply', 'course_vote', 'course_ta', 'course_flag'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

insert into public.notification_event_type (key, label, urgent, channels, sort)
values ('board_flag', 'Course discussion: a post was reported', false, '{}', 300)
on conflict (key) do nothing;

-- ---------- who the user is on a course board ----------
-- role: student, ta (a student named TA), teacher (teaches it), lead (a head whose sections take it), admin (office, principal)
create or replace function app.board_me(p_semester bigint, p_course bigint)
returns table (role text, staff_id bigint, student_id bigint, section_id bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint; v_staff bigint := app.my_staff_id(); v_stu bigint := app.me_student();
begin
  select s.academic_year_id into v_year from public.semester s where s.id = p_semester and s.school_id = v_school;
  if v_year is null or not exists (select 1 from public.course c where c.id = p_course and c.school_id = v_school) then return; end if;
  if v_stu is not null then
    if exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
               where r.semester_id = p_semester and r.student_id = v_stu and pc.course_id = p_course and r.status not in ('dropped', 'withdrawn'))
       or exists (select 1 from public.backlog_batch b join public.backlog_batch_member m on m.batch_id = b.id
                  where b.semester_id = p_semester and b.course_id = p_course and m.student_id = v_stu) then
      return query select case when exists (select 1 from public.course_ta t where t.semester_id = p_semester and t.course_id = p_course and t.student_id = v_stu) then 'ta' else 'student' end,
        null::bigint, v_stu, public.section_in_semester(v_stu, p_semester);
    end if;
    return;
  end if;
  if v_staff is null then return; end if;
  if exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
             where ta.staff_id = v_staff and ta.academic_year_id = v_year and sb.course_id = p_course)
     or exists (select 1 from public.backlog_batch b where b.semester_id = p_semester and b.course_id = p_course and v_staff = any(b.teacher_ids)) then
    return query select 'teacher'::text, v_staff, null::bigint, null::bigint; return;
  end if;
  if coalesce(app.is_admin_scope(), false) then return query select 'admin'::text, v_staff, null::bigint, null::bigint; return; end if;
  if exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
             where ta.academic_year_id = v_year and sb.course_id = p_course and ta.section_id in (select app.my_scope_sections())) then
    return query select 'lead'::text, v_staff, null::bigint, null::bigint;
  end if;
end $$;
revoke all on function app.board_me(bigint, bigint) from public, anon, authenticated;

-- the name shown for a writer
create or replace function app.board_name(p_student bigint, p_staff bigint, p_anonymous boolean, p_viewer_role text, p_mine boolean, p_ta boolean)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_anonymous and not p_mine and p_viewer_role in ('student', 'ta') then 'A classmate'
    when p_staff is not null then coalesce((select st.full_name from public.staff st where st.id = p_staff), 'Staff') || ' (teacher)'
    else coalesce((select st.full_name from public.student st where st.id = p_student), 'Student')
         || case when p_ta then ' (TA)' else '' end
         || case when p_anonymous then ' (anonymous to classmates)' else '' end end;
$$;
revoke all on function app.board_name(bigint, bigint, boolean, text, boolean, boolean) from public, anon, authenticated;

-- a thread the user can see, with their role (null: no)
create or replace function app.board_thread(p_thread bigint)
returns table (role text, staff_id bigint, student_id bigint, section_id bigint, semester_id bigint, course_id bigint)
language plpgsql stable security definer set search_path = '' as $$
declare t public.course_thread; me record;
begin
  select * into t from public.course_thread x where x.id = p_thread and x.school_id = public.current_school_id();
  if t.id is null then return; end if;
  select * into me from app.board_me(t.semester_id, t.course_id) limit 1;
  if me.role is null then return; end if;
  if me.role in ('student', 'ta') and t.section_id is not null and t.section_id is distinct from me.section_id and t.author_uid <> auth.uid() then return; end if;
  if t.hidden and me.role in ('student', 'ta') and t.author_uid <> auth.uid() then return; end if;
  return query select me.role, me.staff_id, me.student_id, me.section_id, t.semester_id, t.course_id;
end $$;
revoke all on function app.board_thread(bigint) from public, anon, authenticated;

-- ---------- boards of the user ----------
create or replace function public.my_course_boards()
returns table (semester_id bigint, course_id bigint, code text, name text, role text, threads int, unanswered int, flagged int)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; v_staff bigint := app.my_staff_id(); v_stu bigint := app.me_student();
begin
  select * into s from public.semester x where x.school_id = v_school and x.is_current;
  if s.id is null then return; end if;
  return query
  with c as (
    select distinct pc.course_id from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
    where v_stu is not null and r.semester_id = s.id and r.student_id = v_stu and r.status not in ('dropped', 'withdrawn')
    union select b.course_id from public.backlog_batch b join public.backlog_batch_member m on m.batch_id = b.id where v_stu is not null and b.semester_id = s.id and m.student_id = v_stu
    union select sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
          where v_staff is not null and ta.staff_id = v_staff and ta.academic_year_id = s.academic_year_id and sb.course_id is not null
    union select b.course_id from public.backlog_batch b where v_staff is not null and b.semester_id = s.id and v_staff = any(b.teacher_ids)
    union select sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
          where v_staff is not null and ta.academic_year_id = s.academic_year_id and sb.course_id is not null
            and (coalesce(app.is_admin_scope(), false) or ta.section_id in (select app.my_scope_sections())))
  select s.id, co.id, co.code, co.name, me.role,
    (select count(*)::int from public.course_thread t where t.semester_id = s.id and t.course_id = co.id and not t.hidden),
    (select count(*)::int from public.course_thread t where t.semester_id = s.id and t.course_id = co.id and not t.hidden and t.kind = 'doubt' and t.accepted_reply_id is null and not t.staff_replied and not t.closed),
    case when me.role in ('teacher', 'lead', 'admin') then (select count(distinct f.thread_id)::int from public.course_flag f join public.course_thread t on t.id = f.thread_id
      where t.semester_id = s.id and t.course_id = co.id and f.resolved_at is null) else 0 end
  from c join public.course co on co.id = c.course_id and co.school_id = v_school
  cross join lateral (select * from app.board_me(s.id, co.id) limit 1) me
  where me.role is not null
  order by co.code
  limit 300;
end $$;
revoke all on function public.my_course_boards() from public, anon;
grant execute on function public.my_course_boards() to authenticated;

-- ---------- the list (30 at a time) ----------
create or replace function public.course_threads(p_semester bigint, p_course bigint, p_filter text default 'all', p_week int default null,
                                                 p_tag text default null, p_q text default null, p_offset int default 0)
returns table (id bigint, title text, snippet text, kind text, week smallint, tags text[], author text, section_only boolean, pinned boolean, closed boolean,
               hidden boolean, locked_until timestamptz, reply_count int, upvotes int, answered boolean, accepted boolean, mine boolean, voted boolean,
               flags int, last_activity_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare me record; v_uid uuid := auth.uid(); v_mod boolean; v_tsq tsquery;
begin
  select * into me from app.board_me(p_semester, p_course) limit 1;
  if me.role is null then raise exception 'This course board is for the students and teachers of the course'; end if;
  v_mod := me.role in ('teacher', 'lead', 'admin');
  if coalesce(trim(p_q), '') <> '' then v_tsq := websearch_to_tsquery('simple'::regconfig, left(p_q, 200)); end if;
  return query
  select t.id, t.title, left(regexp_replace(t.body, '\s+', ' ', 'g'), 160), t.kind, t.week, t.tags,
    app.board_name(t.author_student, t.author_staff, t.anonymous, me.role, t.author_uid = v_uid,
                   exists (select 1 from public.course_ta x where x.semester_id = t.semester_id and x.course_id = t.course_id and x.student_id = t.author_student)),
    t.section_id is not null, t.pinned, t.closed, t.hidden, t.locked_until, t.reply_count, t.upvotes,
    t.accepted_reply_id is not null or t.staff_replied, t.accepted_reply_id is not null, t.author_uid = v_uid,
    exists (select 1 from public.course_vote v where v.uid = v_uid and v.thread_id = t.id),
    case when v_mod then (select count(*)::int from public.course_flag f where f.thread_id = t.id and f.resolved_at is null) else 0 end,
    t.last_activity_at, t.created_at
  from public.course_thread t
  where t.school_id = public.current_school_id() and t.semester_id = p_semester and t.course_id = p_course
    and (v_mod or me.role = 'ta' or t.section_id is null or t.section_id = me.section_id or t.author_uid = v_uid)
    and (not t.hidden or v_mod or t.author_uid = v_uid)
    and (p_week is null or t.week = p_week)
    and (p_tag is null or p_tag = any(t.tags))
    and (v_tsq is null or t.search @@ v_tsq)
    and case coalesce(p_filter, 'all')
          when 'unanswered' then t.kind = 'doubt' and t.accepted_reply_id is null and not t.staff_replied and not t.closed
          when 'mine' then t.author_uid = v_uid
          when 'flagged' then v_mod and exists (select 1 from public.course_flag f where f.thread_id = t.id and f.resolved_at is null)
          when 'pinned' then t.pinned
          when 'resources' then t.kind in ('resource', 'announcement')
          else true end
  order by t.pinned desc, case when v_tsq is not null then ts_rank(t.search, v_tsq) end desc nulls last, t.last_activity_at desc, t.id desc
  offset greatest(coalesce(p_offset, 0), 0) limit 30;
end $$;
revoke all on function public.course_threads(bigint, bigint, text, int, text, text, int) from public, anon;
grant execute on function public.course_threads(bigint, bigint, text, int, text, text, int) to authenticated;

-- questions like the one being typed (shown before posting)
create or replace function public.similar_threads(p_semester bigint, p_course bigint, p_title text)
returns table (id bigint, title text, answered boolean, reply_count int)
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  if char_length(coalesce(trim(p_title), '')) < 8 then return; end if;
  select * into me from app.board_me(p_semester, p_course) limit 1;
  if me.role is null then return; end if;
  return query
  select t.id, t.title, t.accepted_reply_id is not null or t.staff_replied, t.reply_count
  from public.course_thread t
  where t.school_id = public.current_school_id() and t.semester_id = p_semester and t.course_id = p_course and not t.hidden
    and (me.role not in ('student', 'ta') or me.role = 'ta' or t.section_id is null or t.section_id = me.section_id)
    and (public.similarity(t.title, p_title) > 0.25 or t.search @@ plainto_tsquery('simple'::regconfig, left(p_title, 160)))
  order by public.similarity(t.title, p_title) desc
  limit 5;
end $$;
revoke all on function public.similar_threads(bigint, bigint, text) from public, anon;
grant execute on function public.similar_threads(bigint, bigint, text) to authenticated;

-- ---------- one thread ----------
create or replace function public.thread_view(p_thread bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; t public.course_thread; v_uid uuid := auth.uid(); v_mod boolean; v_locked boolean; v_out jsonb;
begin
  select * into me from app.board_thread(p_thread) limit 1;
  if me.role is null then raise exception 'You cannot open this thread'; end if;
  select * into t from public.course_thread where id = p_thread;
  v_mod := me.role in ('teacher', 'lead', 'admin');
  v_locked := t.locked_until is not null and t.locked_until > now();
  select jsonb_build_object(
    'id', t.id, 'semester_id', t.semester_id, 'course_id', t.course_id,
    'course', (select c.code || ' ' || c.name from public.course c where c.id = t.course_id),
    'title', t.title, 'body', t.body, 'kind', t.kind, 'week', t.week, 'tags', to_jsonb(t.tags),
    'author', app.board_name(t.author_student, t.author_staff, t.anonymous, me.role, t.author_uid = v_uid,
                exists (select 1 from public.course_ta x where x.semester_id = t.semester_id and x.course_id = t.course_id and x.student_id = t.author_student)),
    'mine', t.author_uid = v_uid, 'anonymous', t.anonymous, 'section_only', t.section_id is not null,
    'student_id', case when v_mod then t.author_student end,
    'pinned', t.pinned, 'closed', t.closed, 'hidden', t.hidden, 'hidden_reason', case when v_mod or t.author_uid = v_uid then t.hidden_reason end,
    'locked_until', t.locked_until, 'locked', v_locked, 'upvotes', t.upvotes, 'accepted_reply_id', t.accepted_reply_id,
    'voted', exists (select 1 from public.course_vote v where v.uid = v_uid and v.thread_id = t.id),
    'created_at', t.created_at, 'role', me.role,
    'can_accept', t.author_uid = v_uid or me.role in ('teacher', 'ta'),
    'can_moderate', v_mod,
    'can_reply', not t.closed and not t.hidden and (v_mod or not v_locked),
    'flags', case when v_mod then (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'reply_id', f.reply_id, 'reason', f.reason, 'at', f.created_at) order by f.created_at), '[]'::jsonb)
                                   from public.course_flag f where f.thread_id = t.id and f.resolved_at is null) else '[]'::jsonb end,
    'replies', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'body', case when r.hidden and not (v_mod or r.author_uid = v_uid) then null else r.body end,
        'author', app.board_name(r.author_student, r.author_staff, r.anonymous, me.role, r.author_uid = v_uid,
                    exists (select 1 from public.course_ta x where x.semester_id = t.semester_id and x.course_id = t.course_id and x.student_id = r.author_student)),
        'staff', r.author_staff is not null, 'mine', r.author_uid = v_uid, 'hidden', r.hidden,
        'student_id', case when v_mod then r.author_student end,
        'hidden_reason', case when v_mod or r.author_uid = v_uid then r.hidden_reason end,
        'upvotes', r.upvotes, 'voted', exists (select 1 from public.course_vote v where v.uid = v_uid and v.reply_id = r.id),
        'accepted', r.id = t.accepted_reply_id, 'created_at', r.created_at)
        order by (r.id = t.accepted_reply_id) desc, r.created_at), '[]'::jsonb)
      from public.course_reply r
      where r.thread_id = t.id and (not v_locked or v_mod or r.author_uid = v_uid)
        and (not r.hidden or v_mod or r.author_uid = v_uid)),
    'replies_held', case when v_locked and not v_mod then (select count(*) from public.course_reply r where r.thread_id = t.id and r.author_uid <> v_uid) else 0 end)
  into v_out;
  return v_out;
end $$;
revoke all on function public.thread_view(bigint) from public, anon;
grant execute on function public.thread_view(bigint) to authenticated;

-- ---------- writing ----------
create or replace function public.post_thread(p_semester bigint, p_course bigint, p_title text, p_body text, p_kind text default 'doubt',
                                              p_week int default null, p_tags text[] default '{}', p_anonymous boolean default false, p_section_only boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me record; v_id bigint; v_tags text[];
begin
  select * into me from app.board_me(p_semester, p_course) limit 1;
  if me.role is null then raise exception 'This course board is for the students and teachers of the course'; end if;
  if not exists (select 1 from public.semester s where s.id = p_semester and s.is_current) then raise exception 'Only the current semester''s boards take new posts'; end if;
  if me.role = 'lead' or me.role = 'admin' then
    if coalesce(p_kind, '') <> 'announcement' then raise exception 'Heads and the office can post announcements here'; end if;
  end if;
  if p_kind not in ('doubt', 'discussion', 'resource', 'announcement') then raise exception 'Choose doubt, discussion, resource or announcement'; end if;
  if p_kind = 'announcement' and me.role not in ('teacher', 'lead', 'admin') then raise exception 'Announcements are posted by the teachers'; end if;
  if p_kind = 'resource' and me.role not in ('teacher', 'ta') then raise exception 'Resources are posted by the teachers and TAs'; end if;
  if char_length(coalesce(trim(p_title), '')) < 3 then raise exception 'Give the thread a title that says what it is about'; end if;
  if char_length(coalesce(trim(p_body), '')) < 1 then raise exception 'Write the question or the post'; end if;
  if (select count(*) from public.course_thread x where x.author_uid = auth.uid() and x.created_at > now() - interval '1 day') >= 30 then
    raise exception 'That is enough new threads for today';
  end if;
  select coalesce(array_agg(distinct lower(left(trim(x), 24))), '{}') into v_tags from unnest(coalesce(p_tags, '{}')) x where trim(x) <> '';
  if cardinality(v_tags) > 5 then raise exception 'At most 5 tags'; end if;
  insert into public.course_thread (semester_id, course_id, section_id, author_student, author_staff, kind, title, body, week, tags, anonymous)
  values (p_semester, p_course, case when p_section_only and me.role in ('student', 'ta') then me.section_id end, me.student_id,
          case when me.student_id is null then me.staff_id end, p_kind, left(trim(p_title), 160), left(trim(p_body), 8000),
          case when p_week between 1 and 30 then p_week end, v_tags, coalesce(p_anonymous, false) and me.role in ('student', 'ta'))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.post_thread(bigint, bigint, text, text, text, int, text[], boolean, boolean) from public, anon;
grant execute on function public.post_thread(bigint, bigint, text, text, text, int, text[], boolean, boolean) to authenticated;

create or replace function public.post_reply(p_thread bigint, p_body text, p_anonymous boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me record; t public.course_thread; v_id bigint; v_mod boolean;
begin
  select * into me from app.board_thread(p_thread) limit 1;
  if me.role is null then raise exception 'You cannot open this thread'; end if;
  select * into t from public.course_thread where id = p_thread for update;
  v_mod := me.role in ('teacher', 'lead', 'admin');
  if t.closed then raise exception 'This thread is closed'; end if;
  if t.hidden then raise exception 'This thread is hidden'; end if;
  if not v_mod and t.locked_until is not null and t.locked_until > now() then
    raise exception 'Replies open on % (a graded question)', to_char(t.locked_until at time zone 'Asia/Kolkata', 'DD/MM/YYYY HH24:MI');
  end if;
  if char_length(coalesce(trim(p_body), '')) < 1 then raise exception 'Write the reply'; end if;
  if (select count(*) from public.course_reply x where x.author_uid = auth.uid() and x.created_at > now() - interval '1 day') >= 200 then
    raise exception 'That is enough replies for today';
  end if;
  insert into public.course_reply (school_id, thread_id, author_student, author_staff, body, anonymous)
  values (t.school_id, t.id, me.student_id, case when me.student_id is null then me.staff_id end, left(trim(p_body), 8000), coalesce(p_anonymous, false) and me.role in ('student', 'ta'))
  returning id into v_id;
  update public.course_thread set reply_count = reply_count + 1, last_activity_at = now(),
    staff_replied = staff_replied or me.role in ('teacher', 'ta', 'lead', 'admin')
  where id = t.id;
  return v_id;
end $$;
revoke all on function public.post_reply(bigint, text, boolean) from public, anon;
grant execute on function public.post_reply(bigint, text, boolean) to authenticated;

-- the asker, a teacher or a TA marks the answer (again to take it back)
create or replace function public.accept_reply(p_reply bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; r public.course_reply; t public.course_thread;
begin
  select * into r from public.course_reply where id = p_reply and school_id = public.current_school_id();
  if r.id is null then raise exception 'Unknown reply'; end if;
  select * into me from app.board_thread(r.thread_id) limit 1;
  select * into t from public.course_thread where id = r.thread_id for update;
  if me.role is null or not (t.author_uid = auth.uid() or me.role in ('teacher', 'ta')) then raise exception 'The asker, a teacher or a TA marks the answer'; end if;
  if r.hidden then raise exception 'A hidden reply cannot be the answer'; end if;
  update public.course_thread set accepted_reply_id = case when accepted_reply_id = r.id then null else r.id end, last_activity_at = now() where id = t.id;
  return t.accepted_reply_id is distinct from r.id;
end $$;
revoke all on function public.accept_reply(bigint) from public, anon;
grant execute on function public.accept_reply(bigint) to authenticated;

-- upvote a thread or a reply (again to take it back); not one's own
create or replace function public.board_vote(p_thread bigint, p_reply bigint default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread; v_author uuid; n int;
begin
  if p_reply is not null then
    select r.thread_id, r.author_uid into v_thread, v_author from public.course_reply r where r.id = p_reply and r.school_id = public.current_school_id();
  else
    select t.author_uid into v_author from public.course_thread t where t.id = p_thread and t.school_id = public.current_school_id();
  end if;
  if v_author is null then raise exception 'Unknown post'; end if;
  select * into me from app.board_thread(v_thread) limit 1;
  if me.role is null then raise exception 'You cannot open this thread'; end if;
  if v_author = auth.uid() then raise exception 'You cannot upvote your own post'; end if;
  if p_reply is null then
    delete from public.course_vote where uid = auth.uid() and thread_id = v_thread;
    get diagnostics n = row_count;
    if n = 0 then insert into public.course_vote (school_id, thread_id) select school_id, id from public.course_thread where id = v_thread; end if;
    update public.course_thread set upvotes = (select count(*) from public.course_vote v where v.thread_id = v_thread) where id = v_thread;
  else
    delete from public.course_vote where uid = auth.uid() and reply_id = p_reply;
    get diagnostics n = row_count;
    if n = 0 then insert into public.course_vote (school_id, reply_id) select school_id, id from public.course_reply where id = p_reply; end if;
    update public.course_reply set upvotes = (select count(*) from public.course_vote v where v.reply_id = p_reply) where id = p_reply;
  end if;
  return n = 0;
end $$;
revoke all on function public.board_vote(bigint, bigint) from public, anon;
grant execute on function public.board_vote(bigint, bigint) to authenticated;

-- teachers, heads and the office: pin, close, hide (with a reason), lock until a date; reports are cleared with it
create or replace function public.moderate_post(p_thread bigint, p_reply bigint, p_action text, p_reason text default null, p_until timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread;
begin
  if p_reply is not null then select r.thread_id into v_thread from public.course_reply r where r.id = p_reply and r.school_id = public.current_school_id(); end if;
  select * into me from app.board_thread(v_thread) limit 1;
  if me.role is null or me.role not in ('teacher', 'lead', 'admin') then raise exception 'Only the course teachers, heads and the office moderate'; end if;
  if p_action = 'hide' and char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason for hiding it (the writer sees it)'; end if;
  if p_reply is not null then
    if p_action not in ('hide', 'unhide', 'dismiss') then raise exception 'A reply can be hidden, shown again, or its report dismissed'; end if;
    if p_action in ('hide', 'unhide') then
      update public.course_reply set hidden = p_action = 'hide', hidden_reason = case when p_action = 'hide' then left(trim(p_reason), 200) end where id = p_reply;
      update public.course_thread set accepted_reply_id = null where id = v_thread and accepted_reply_id = p_reply and p_action = 'hide';
    end if;
    update public.course_flag set resolved_at = now() where reply_id = p_reply and resolved_at is null;
    return;
  end if;
  case p_action
    when 'pin' then update public.course_thread set pinned = true where id = v_thread;
    when 'unpin' then update public.course_thread set pinned = false where id = v_thread;
    when 'close' then update public.course_thread set closed = true where id = v_thread;
    when 'open' then update public.course_thread set closed = false where id = v_thread;
    when 'hide' then update public.course_thread set hidden = true, hidden_reason = left(trim(p_reason), 200) where id = v_thread;
    when 'unhide' then update public.course_thread set hidden = false, hidden_reason = null where id = v_thread;
    when 'lock' then
      if p_until is null or p_until <= now() or p_until > now() + interval '180 days' then raise exception 'Give the date replies open (within 180 days)'; end if;
      update public.course_thread set locked_until = p_until where id = v_thread;
    when 'unlock' then update public.course_thread set locked_until = null where id = v_thread;
    when 'dismiss' then null;
    else raise exception 'Unknown action';
  end case;
  if p_action in ('hide', 'dismiss') then update public.course_flag set resolved_at = now() where thread_id = v_thread and reply_id is null and resolved_at is null; end if;
end $$;
revoke all on function public.moderate_post(bigint, bigint, text, text, timestamptz) from public, anon;
grant execute on function public.moderate_post(bigint, bigint, text, text, timestamptz) to authenticated;

-- report a post: the course teachers are told
create or replace function public.flag_post(p_thread bigint, p_reply bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread; t public.course_thread; v_year bigint; r record;
begin
  if p_reply is not null then select x.thread_id into v_thread from public.course_reply x where x.id = p_reply and x.school_id = public.current_school_id(); end if;
  select * into me from app.board_thread(v_thread) limit 1;
  if me.role is null then raise exception 'You cannot open this thread'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Say what is wrong with the post'; end if;
  select * into t from public.course_thread where id = v_thread;
  insert into public.course_flag (school_id, thread_id, reply_id, reason) values (t.school_id, t.id, p_reply, left(trim(p_reason), 200))
  on conflict do nothing;
  if not found then return; end if;
  select academic_year_id into v_year from public.semester where id = t.semester_id;
  for r in select distinct ta.staff_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
           where ta.academic_year_id = v_year and sb.course_id = t.course_id and ta.school_id = t.school_id loop
    perform public.notify_safe(t.school_id, 'board_flag', 'board_flag:' || t.id || ':' || coalesce(p_reply, 0) || ':' || r.staff_id, null, r.staff_id, null,
      jsonb_build_object('title', t.title), 'A course discussion post was reported', 'Someone reported a post in "{title}". Have a look and hide it if it breaks the rules.',
      '/dashboard/discuss?thread=' || t.id);
  end loop;
end $$;
revoke all on function public.flag_post(bigint, bigint, text) from public, anon;
grant execute on function public.flag_post(bigint, bigint, text) to authenticated;

-- the teacher names (or removes) a student teaching assistant for the course
create or replace function public.set_course_ta(p_semester bigint, p_course bigint, p_student bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.board_me(p_semester, p_course) limit 1;
  if me.role is null or me.role not in ('teacher', 'lead', 'admin') then raise exception 'The course teachers name the TAs'; end if;
  if p_on then
    if not exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
                   where r.semester_id = p_semester and r.student_id = p_student and pc.course_id = p_course and r.status not in ('dropped', 'withdrawn')
                     and r.school_id = public.current_school_id()) then
      raise exception 'A TA must be a student registered for the course this semester';
    end if;
    insert into public.course_ta (semester_id, course_id, student_id, named_by) values (p_semester, p_course, p_student, me.staff_id) on conflict do nothing;
  else
    delete from public.course_ta where semester_id = p_semester and course_id = p_course and student_id = p_student and school_id = public.current_school_id();
  end if;
end $$;
revoke all on function public.set_course_ta(bigint, bigint, bigint, boolean) from public, anon;
grant execute on function public.set_course_ta(bigint, bigint, bigint, boolean) to authenticated;

create or replace function public.course_tas(p_semester bigint, p_course bigint)
returns table (student_id bigint, name text, admission_no text)
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.board_me(p_semester, p_course) limit 1;
  if me.role is null then return; end if;
  return query select st.id, st.full_name, case when me.role in ('teacher', 'lead', 'admin') then st.admission_no end
  from public.course_ta t join public.student st on st.id = t.student_id
  where t.semester_id = p_semester and t.course_id = p_course and t.school_id = public.current_school_id() order by st.full_name;
end $$;
revoke all on function public.course_tas(bigint, bigint) from public, anon;
grant execute on function public.course_tas(bigint, bigint) to authenticated;

-- the teacher's queue across their courses: doubts with no answer yet, and reported posts
create or replace function public.board_queue()
returns table (thread_id bigint, course_id bigint, course_code text, title text, kind text, why text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester;
begin
  select * into s from public.semester x where x.school_id = v_school and x.is_current;
  if s.id is null or app.my_staff_id() is null then return; end if;
  return query
  with b as (select * from public.my_course_boards() m where m.role in ('teacher', 'lead', 'admin'))
  select t.id, t.course_id, c.code, t.title, t.kind,
    case when exists (select 1 from public.course_flag f where f.thread_id = t.id and f.resolved_at is null) then 'reported' else 'unanswered' end, t.created_at
  from b join public.course_thread t on t.semester_id = b.semester_id and t.course_id = b.course_id
  join public.course c on c.id = t.course_id
  where (t.kind = 'doubt' and t.accepted_reply_id is null and not t.staff_replied and not t.closed and not t.hidden)
     or exists (select 1 from public.course_flag f where f.thread_id = t.id and f.resolved_at is null)
  order by 6 desc, t.created_at
  limit 100;
end $$;
revoke all on function public.board_queue() from public, anon;
grant execute on function public.board_queue() to authenticated;
commit;
notify pgrst, 'reload schema';
