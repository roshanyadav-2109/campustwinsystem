-- 0810 TALK redesign (Discourse-like community + staff "Waiting on you" inbox). Read from LIVE before writing:
-- public.talk_threads and public.talk_thread_view (as after the 0531 schema split), app.talk_me (0300),
-- public.decide_student_leave (0633), public.advance_staff_leave, public.board_queue, public.desk_req_list.
--
-- * talk.talk_bookmark + public.talk_bookmark(thread, on): a person's own saved topics ("Bookmarks").
-- * public.talk_topics(...): the same arguments, rules and order as talk_threads (kept unchanged for older pages), plus
--   posters (writer + up to four latest repliers), views (people who opened it, from talk_read) and bookmarked; new
--   filters 'solved', 'bookmarks' and 'activity' (started or replied).
-- * public.talk_thread_view: unchanged, plus 'bookmarked' and 'views'.
-- * public.talk_directory(): People: who posts in this TALK (topics, replies, solutions), most active first.
-- * public.talk_waiting(): the staff inbox. Only what this person can decide, with the same rules as the functions that
--   decide it: student leave (decide_student_leave: class teacher of the section, the office or the head), staff leave at
--   the Head of Department / Dean step (advance_staff_leave: head or dean of the teacher's department), staff leave at
--   the last step (the head or office, not their own; decided in HR), Desk requests (desk_req_list decides who sees
--   them) and course doubts (board_queue: unanswered or reported threads on the person's course boards).
begin;

create index if not exists idx_talk_read_thread on talk.talk_read (thread_id);

create table if not exists talk.talk_bookmark (
  uid        uuid not null,
  thread_id  bigint not null references talk.talk_thread(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (uid, thread_id)
);
create index if not exists idx_talk_bookmark_thread on talk.talk_bookmark (thread_id);
alter table talk.talk_bookmark enable row level security;
revoke all on talk.talk_bookmark from public, anon, authenticated;

create or replace function public.talk_bookmark(p_thread bigint, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; v_uid uuid := auth.uid();
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if not exists (select 1 from talk.talk_thread t where t.id = p_thread and t.space_id = me.space_id) then raise exception 'This thread is not in your TALK'; end if;
  if p_on then
    insert into talk.talk_bookmark (uid, thread_id) values (v_uid, p_thread) on conflict do nothing;
  else
    delete from talk.talk_bookmark b where b.uid = v_uid and b.thread_id = p_thread;
  end if;
  return p_on;
end $$;

CREATE OR REPLACE FUNCTION public.talk_topics(p_category bigint DEFAULT NULL::bigint, p_tag bigint DEFAULT NULL::bigint, p_campus bigint DEFAULT NULL::bigint, p_sort text DEFAULT 'latest'::text, p_q text DEFAULT NULL::text, p_offset integer DEFAULT 0, p_filter text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, title text, snippet text, category_id bigint, category text, author text, author_role text, author_campus text, tags jsonb, pinned boolean, locked boolean, hidden boolean, reply_count integer, upvotes integer, accepted boolean, mine boolean, voted boolean, flags integer, last_activity_at timestamp with time zone, created_at timestamp with time zone, unread boolean, edited boolean, deleted boolean, posters jsonb, views integer, bookmarked boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare me record; v_uid uuid := auth.uid(); v_tsq tsquery; v_sort text := coalesce(p_sort, 'latest'); v_mod boolean; v_seen timestamptz;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  v_mod := me.mod_all or me.mod_campus is not null;
  select s.seen_at into v_seen from talk.talk_seen s where s.uid = v_uid and s.space_id = me.space_id;
  v_seen := coalesce(v_seen, now());
  if coalesce(btrim(p_q), '') <> '' then v_tsq := websearch_to_tsquery('simple'::regconfig, left(p_q, 200)); end if;
  return query
  select t.id, t.title, case when t.deleted_at is not null then 'This post was deleted by its author.' else left(regexp_replace(regexp_replace(t.body, '@\[(sf|st):[0-9]+\]', '@', 'g'), '\s+', ' ', 'g'), 180) end,
    t.category_id, c.name,
    app.talk_author(t.author_staff, t.author_student), app.talk_role(t.author_staff, t.author_student),
    case when me.is_uni then (select g.name from talk.talk_tag g where g.space_id = t.space_id and g.campus_id = t.author_school) end,
    app.talk_tags(t.id), t.pinned, t.locked, t.hidden, t.reply_count, t.upvotes, t.accepted_reply_id is not null, t.author_uid = v_uid,
    exists (select 1 from talk.talk_vote v where v.uid = v_uid and v.thread_id = t.id),
    case when v_mod then (select count(*)::int from talk.talk_flag f where f.thread_id = t.id and f.resolved_at is null) else 0 end,
    t.last_activity_at, t.created_at,
    t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), v_seen),
    t.edited_at is not null, t.deleted_at is not null,
    -- the people in the thread: the writer first, then up to four who replied most recently
    (select jsonb_build_array(app.talk_author(t.author_staff, t.author_student)) || coalesce(jsonb_agg(app.talk_author(p.author_staff, p.author_student) order by p.last_at desc), '[]'::jsonb)
       from (select r.author_staff, r.author_student, max(r.created_at) last_at from talk.talk_reply r
              where r.thread_id = t.id and r.author_uid <> t.author_uid and r.deleted_at is null and not r.hidden
              group by r.author_staff, r.author_student order by 3 desc limit 4) p),
    -- views: the people who have opened it (talk_read, one row per person)
    (select count(*)::int from talk.talk_read v2 where v2.thread_id = t.id),
    exists (select 1 from talk.talk_bookmark b where b.uid = v_uid and b.thread_id = t.id)
  from talk.talk_thread t join talk.talk_category c on c.id = t.category_id
  left join talk.talk_read rd on rd.uid = v_uid and rd.thread_id = t.id
  where t.space_id = me.space_id
    and (t.deleted_at is null or t.reply_count > 0)
    and (not t.hidden or t.author_uid = v_uid or (v_mod and app.talk_mod_of(t.id, me.mod_all, me.mod_campus)))
    and (p_category is null or t.category_id = p_category)
    and (p_tag is null or exists (select 1 from talk.talk_thread_tag x where x.thread_id = t.id and x.tag_id = p_tag))
    and (p_campus is null
         or exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = p_campus)
         or (t.author_school = p_campus and not exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id is not null)))
    and (v_tsq is null or t.search @@ v_tsq)
    and (v_sort <> 'unanswered' or (t.reply_count = 0 and not t.locked))
    and case coalesce(p_filter, '')
          when 'mine' then t.author_uid = v_uid
          when 'following' then exists (select 1 from talk.talk_watch w where w.thread_id = t.id and w.uid = v_uid)
          when 'unread' then t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), v_seen)
          when 'solved' then t.accepted_reply_id is not null
          when 'bookmarks' then exists (select 1 from talk.talk_bookmark b where b.uid = v_uid and b.thread_id = t.id)
          when 'activity' then t.author_uid = v_uid or exists (select 1 from talk.talk_reply r where r.thread_id = t.id and r.author_uid = v_uid)
          when 'reported' then v_mod and exists (select 1 from talk.talk_flag f where f.thread_id = t.id and f.resolved_at is null) and app.talk_mod_of(t.id, me.mod_all, me.mod_campus)
          else true end
  order by case when v_tsq is not null then ts_rank(t.search, v_tsq) end desc nulls last,
    case when v_sort = 'latest' and v_tsq is null then t.pinned end desc nulls last,
    case when v_sort = 'top' then t.upvotes end desc nulls last,
    case when v_sort = 'top' then t.reply_count end desc nulls last,
    t.last_activity_at desc, t.id desc
  offset greatest(coalesce(p_offset, 0), 0) limit 25;
end $function$;

CREATE OR REPLACE FUNCTION public.talk_thread_view(p_thread bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me record; t talk.talk_thread; c talk.talk_category; v_uid uuid := auth.uid(); v_mod boolean; v_hours int; v_text text;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into t from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  v_mod := app.talk_mod_of(t.id, me.mod_all, me.mod_campus);
  if t.hidden and not v_mod and t.author_uid <> v_uid then raise exception 'A moderator hid this thread'; end if;
  select * into c from talk.talk_category x where x.id = t.category_id;
  select x.edit_hours into v_hours from talk.talk_space x where x.id = t.space_id;
  select t.body || ' ' || coalesce(string_agg(r.body, ' '), '') into v_text from talk.talk_reply r where r.thread_id = t.id and r.deleted_at is null;
  return jsonb_build_object('bookmarked', exists (select 1 from talk.talk_bookmark b where b.uid = v_uid and b.thread_id = t.id),
      'views', (select count(*)::int from talk.talk_read v2 where v2.thread_id = t.id)) || jsonb_build_object(
    'id', t.id, 'title', t.title, 'body', case when t.deleted_at is not null then '' else t.body end, 'category_id', t.category_id, 'category', c.name, 'answers', c.answers,
    'author', app.talk_author(t.author_staff, t.author_student), 'author_role', app.talk_role(t.author_staff, t.author_student),
    'author_campus', case when me.is_uni then (select g.name from talk.talk_tag g where g.space_id = t.space_id and g.campus_id = t.author_school) end,
    'mine', t.author_uid = v_uid, 'tags', app.talk_tags(t.id), 'pinned', t.pinned, 'locked', t.locked, 'hidden', t.hidden,
    'hidden_reason', case when v_mod or t.author_uid = v_uid then t.hidden_reason end,
    'upvotes', t.upvotes, 'voted', exists (select 1 from talk.talk_vote v where v.uid = v_uid and v.thread_id = t.id),
    'accepted_reply_id', t.accepted_reply_id, 'created_at', t.created_at, 'last_activity_at', t.last_activity_at,
    'edited_at', t.edited_at, 'deleted', t.deleted_at is not null,
    'can_edit', t.deleted_at is null and (v_mod or (t.author_uid = v_uid and not t.locked and now() - t.created_at <= make_interval(hours => v_hours))),
    'can_delete', t.deleted_at is null and t.author_uid = v_uid,
    'has_history', v_mod and exists (select 1 from talk.talk_post_edit e where e.thread_id = t.id),
    'following', exists (select 1 from talk.talk_watch w where w.thread_id = t.id and w.uid = v_uid),
    'can_moderate', v_mod, 'can_accept', c.answers and (t.author_uid = v_uid or v_mod),
    'can_reply', coalesce(me.can_post, false) and not t.locked and not t.hidden and t.deleted_at is null, 'can_vote', coalesce(me.can_post, false),
    'edit_hours', v_hours,
    'people', app.talk_people_map(t.space_id, v_text),
    'flags', case when v_mod then (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'reply_id', f.reply_id, 'reason', f.reason, 'at', f.created_at) order by f.created_at), '[]'::jsonb)
                                   from talk.talk_flag f where f.thread_id = t.id and f.resolved_at is null) else '[]'::jsonb end,
    'replies', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'body', case when r.deleted_at is not null then '' else r.body end, 'author', app.talk_author(r.author_staff, r.author_student),
        'author_role', app.talk_role(r.author_staff, r.author_student),
        'author_campus', case when me.is_uni then (select g.name from talk.talk_tag g where g.space_id = r.space_id and g.campus_id = r.author_school) end,
        'mine', r.author_uid = v_uid, 'hidden', r.hidden, 'hidden_reason', case when v_mod or r.author_uid = v_uid then r.hidden_reason end,
        'upvotes', r.upvotes, 'voted', exists (select 1 from talk.talk_vote v where v.uid = v_uid and v.reply_id = r.id),
        'accepted', r.id = t.accepted_reply_id, 'created_at', r.created_at, 'edited_at', r.edited_at, 'deleted', r.deleted_at is not null,
        'can_edit', r.deleted_at is null and (v_mod or (r.author_uid = v_uid and not t.locked and now() - r.created_at <= make_interval(hours => v_hours))),
        'can_delete', r.deleted_at is null and r.author_uid = v_uid,
        'has_history', v_mod and exists (select 1 from talk.talk_post_edit e where e.reply_id = r.id))
        order by (r.id = t.accepted_reply_id) desc, r.created_at), '[]'::jsonb)
      from (select * from talk.talk_reply r0 where r0.thread_id = t.id and (not r0.hidden or v_mod or r0.author_uid = v_uid) order by r0.created_at limit 300) r));
end $function$;

-- People: everyone who has written in this TALK, most active first (posts that are hidden or deleted do not count).
create or replace function public.talk_directory()
returns table (name text, role text, campus text, topics integer, replies integer, solutions integer)
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  return query
  with posts as (
    select t.author_staff s, t.author_student u, t.author_school sc, 1 tp, 0 rp, 0 so
      from talk.talk_thread t where t.space_id = me.space_id and not t.hidden and t.deleted_at is null
    union all
    select r.author_staff, r.author_student, r.author_school, 0, 1,
           case when exists (select 1 from talk.talk_thread a where a.accepted_reply_id = r.id) then 1 else 0 end
      from talk.talk_reply r where r.space_id = me.space_id and not r.hidden and r.deleted_at is null),
  g as (select p.s, p.u, max(p.sc) sc, sum(p.tp)::int tp, sum(p.rp)::int rp, sum(p.so)::int so from posts p
        where p.s is not null or p.u is not null group by p.s, p.u)
  select app.talk_author(g.s, g.u), app.talk_role(g.s, g.u),
    case when me.is_uni then (select x.name from talk.talk_tag x where x.space_id = me.space_id and x.campus_id = g.sc) end,
    g.tp, g.rp, g.so
  from g order by g.so desc, g.tp + g.rp desc, 1 limit 60;
end $$;

-- The staff inbox ("Waiting on you"). Staff of TALK only; each list uses the rule of the function that decides it.
create or replace function public.talk_waiting() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_admin boolean;
  v_student jsonb; v_step jsonb; v_final jsonb; v_desk jsonb; v_doubts jsonb;
begin
  select * into me from app.talk_me() limit 1;
  if me.kind is distinct from 'staff' or not coalesce(me.can_read, false) or v_staff is null or v_school is null then
    raise exception 'This is for staff';
  end if;
  v_admin := coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false);
  -- student leave: decide_student_leave's rule
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'student', st.full_name, 'section', concat_ws(' – ', cl.name, se.name),
      'from', l.from_date, 'to', l.to_date, 'reason', l.reason, 'kind', l.kind, 'proof', l.file_key is not null, 'at', l.created_at)
      order by l.from_date, l.id), '[]'::jsonb)
    into v_student
    from (select * from acad.leave_application l0 where l0.school_id = v_school and l0.status = 'pending'
            and (v_admin or app.ct_of_section(l0.section_id, l0.academic_year_id)) order by l0.from_date, l0.id limit 100) l
    join public.student st on st.id = l.student_id
    left join public.section se on se.id = l.section_id left join public.class cl on cl.id = se.class_id;
  -- staff leave at the Head of Department / Dean step: advance_staff_leave's rule (the step owner)
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'staff', sf.full_name, 'type', ty.name, 'from', l.from_date, 'to', l.to_date,
      'days', l.days, 'reason', l.reason, 'step', l.step, 'at', l.created_at) order by l.from_date, l.id), '[]'::jsonb)
    into v_step
    from (select * from public.staff_leave l0 where l0.school_id = v_school and l0.status = 'pending' and l0.step in ('hod', 'dean')
            and l0.staff_id <> v_staff
            and case l0.step
                  when 'hod' then exists (select 1 from app.staff_home_departments(l0.staff_id) d where d in (select app.my_headed_departments()))
                  else exists (select 1 from app.staff_home_departments(l0.staff_id) d where d in (select app.my_dean_departments())) end
          order by l0.from_date, l0.id limit 100) l
    join public.staff sf on sf.id = l.staff_id left join public.staff_leave_type ty on ty.id = l.leave_type_id;
  -- staff leave at the last step: the head or office decides it in HR (never their own)
  if coalesce(app.is_admin_scope(), false) then
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'staff', sf.full_name, 'type', ty.name, 'from', l.from_date, 'to', l.to_date,
        'days', l.days, 'reason', l.reason, 'at', l.created_at) order by l.from_date, l.id), '[]'::jsonb)
      into v_final
      from (select * from public.staff_leave l0 where l0.school_id = v_school and l0.status = 'pending' and coalesce(l0.step, 'final') = 'final'
              and l0.staff_id <> v_staff order by l0.from_date, l0.id limit 100) l
      join public.staff sf on sf.id = l.staff_id left join public.staff_leave_type ty on ty.id = l.leave_type_id;
  end if;
  -- Desk requests: desk_req_list decides who may see them
  begin
    v_desk := public.desk_req_list('campustwin', null, 'open', 30, 0);
    if not coalesce((v_desk ->> 'can')::boolean, false) or not coalesce((v_desk ->> 'on')::boolean, false) then v_desk := null;
    else v_desk := v_desk -> 'rows'; end if;
  exception when others then v_desk := null;
  end;
  -- course doubts: unanswered or reported threads on this person's course boards
  select coalesce(jsonb_agg(jsonb_build_object('id', q.thread_id, 'course', q.course_code, 'title', q.title, 'why', q.why, 'at', q.created_at)), '[]'::jsonb)
    into v_doubts from public.board_queue() q;
  return jsonb_build_object('student_leave', v_student, 'staff_step', v_step, 'staff_final', coalesce(v_final, '[]'::jsonb),
    'desk', coalesce(v_desk, '[]'::jsonb), 'doubts', v_doubts);
end $$;

do $$ declare f text; begin
  foreach f in array array['public.talk_bookmark(bigint, boolean)', 'public.talk_topics(bigint, bigint, bigint, text, text, integer, text)',
    'public.talk_directory()', 'public.talk_waiting()', 'public.talk_thread_view(bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
