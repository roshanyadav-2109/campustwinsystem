-- 0811 TALK: a "Mentions" list (topics where the person was @mentioned, in the topic or a reply; talk_mention from 0244).
-- public.talk_topics as applied in 0810 (LIVE), plus the filter 'mentions'. Same arguments and result, so no grant change.
begin;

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
          when 'mentions' then exists (select 1 from talk.talk_mention m where m.thread_id = t.id and (m.staff_id = me.staff_id or m.student_id = me.student_id))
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

commit;

notify pgrst, 'reload schema';
