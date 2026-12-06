-- 0813 TALK: every function that touches a thread or reply now checks the thread's space (0812 app.talk_gate):
-- no access → refused; a section the person moved out of is read-only and shows nothing written after the move.
-- Lists (talk_topics, talk_threads) and the unread count only include spaces the person can read; the thread view
-- cuts replies at the move and names its space; new-reply notices skip followers who lost the space; mentions in a
-- class or course space must name people of that space. Each body is the LIVE definition (pg_get_functiondef,
-- 3 Dec 2026) with only the lines marked 0813 added. Same signatures, so grants are unchanged.
begin;

CREATE OR REPLACE FUNCTION public.talk_accept(p_reply bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; r talk.talk_reply; t talk.talk_thread;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(null, p_reply, true);   -- 0813: the thread's space

  select * into r from talk.talk_reply x where x.id = p_reply and x.space_id = me.space_id;

  if r.id is null or not coalesce(me.can_read, false) then raise exception 'Unknown reply'; end if;

  select * into t from talk.talk_thread x where x.id = r.thread_id for update;

  if not exists (select 1 from talk.talk_category c where c.id = t.category_id and c.answers) then raise exception 'Answers are marked in the Help and Academics kind of categories'; end if;

  if not (t.author_uid = auth.uid() or app.talk_mod_of(t.id, me.mod_all, me.mod_campus)) then raise exception 'The writer of the thread or a moderator marks the answer'; end if;

  if r.hidden then raise exception 'A hidden reply cannot be the answer'; end if;

  update talk.talk_thread set accepted_reply_id = case when accepted_reply_id = r.id then null else r.id end where id = t.id;

  return t.accepted_reply_id is distinct from r.id;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_bookmark(p_thread bigint, p_on boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me record; v_uid uuid := auth.uid();
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  perform app.talk_gate(p_thread, null, false);   -- 0813: the thread's space
  if not exists (select 1 from talk.talk_thread t where t.id = p_thread and t.space_id = me.space_id) then raise exception 'This thread is not in your TALK'; end if;
  if p_on then
    insert into talk.talk_bookmark (uid, thread_id) values (v_uid, p_thread) on conflict do nothing;
  else
    delete from talk.talk_bookmark b where b.uid = v_uid and b.thread_id = p_thread;
  end if;
  return p_on;
end $function$;

CREATE OR REPLACE FUNCTION public.talk_delete(p_thread bigint, p_reply bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; t talk.talk_thread; r talk.talk_reply;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, p_reply, true);   -- 0813: the thread's space

  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;

  if p_reply is not null then

    select * into r from talk.talk_reply x where x.id = p_reply and x.space_id = me.space_id for update;

    if r.id is null then raise exception 'Unknown reply'; end if;

    if r.author_uid <> auth.uid() then raise exception 'Only the writer can delete a post (moderators hide it instead)'; end if;

    if r.deleted_at is not null then return; end if;

    insert into talk.talk_post_edit (space_id, thread_id, reply_id, kind, body) values (r.space_id, r.thread_id, r.id, 'delete', r.body);

    update talk.talk_reply set body = 'This post was deleted by its author.', deleted_at = now() where id = r.id;

    update talk.talk_thread set accepted_reply_id = null where id = r.thread_id and accepted_reply_id = r.id;

    delete from talk.talk_mention where reply_id = r.id;

  else

    select * into t from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id for update;

    if t.id is null then raise exception 'This thread is not in your TALK'; end if;

    if t.author_uid <> auth.uid() then raise exception 'Only the writer can delete a post (moderators hide it instead)'; end if;

    if t.deleted_at is not null then return; end if;

    insert into talk.talk_post_edit (space_id, thread_id, reply_id, kind, title, body) values (t.space_id, t.id, null, 'delete', t.title, t.body);

    update talk.talk_thread set title = 'Deleted thread', body = 'This post was deleted by its author.', deleted_at = now() where id = t.id;

    delete from talk.talk_thread_tag where thread_id = t.id;

    delete from talk.talk_mention where thread_id = t.id and reply_id is null;

  end if;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_edit(p_thread bigint, p_reply bigint, p_title text, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; t talk.talk_thread; r talk.talk_reply; v_mod boolean; v_hours int; v_body text := left(btrim(coalesce(p_body, '')), 10000);

  v_title text := left(btrim(coalesce(p_title, '')), 160); v_name text;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, p_reply, true);   -- 0813: the thread's space

  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;

  if p_reply is not null then

    select * into r from talk.talk_reply x where x.id = p_reply and x.space_id = me.space_id for update;

    if r.id is null then raise exception 'Unknown reply'; end if;

    select * into t from talk.talk_thread x where x.id = r.thread_id;

  else

    select * into t from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id for update;

  end if;

  if t.id is null then raise exception 'This thread is not in your TALK'; end if;

  v_mod := app.talk_mod_of(t.id, me.mod_all, me.mod_campus);

  select x.edit_hours into v_hours from talk.talk_space x where x.id = t.space_id;

  if char_length(v_body) < 1 then raise exception 'Write the post'; end if;

  if p_reply is null and char_length(v_title) < 3 then raise exception 'Give the thread a title that says what it is about'; end if;

  if (p_reply is not null and r.deleted_at is not null) or (p_reply is null and t.deleted_at is not null) then raise exception 'This post was deleted by its author'; end if;

  if not v_mod then

    if (p_reply is not null and r.author_uid <> auth.uid()) or (p_reply is null and t.author_uid <> auth.uid()) then raise exception 'Only the writer or a moderator can edit a post'; end if;

    if t.locked then raise exception 'This thread is locked, so its posts cannot be edited'; end if;

    if now() - coalesce(r.created_at, t.created_at) > make_interval(hours => v_hours) then

      raise exception 'Posts can be edited for % hours after they are written', v_hours;

    end if;

  end if;

  perform 1 from app.talk_mentions_of(t.space_id, v_body);

  v_name := app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end);

  if p_reply is not null then

    if r.body = v_body then return; end if;

    insert into talk.talk_post_edit (space_id, thread_id, reply_id, kind, body) values (t.space_id, t.id, r.id, 'edit', r.body);

    update talk.talk_reply set body = v_body, edited_at = now() where id = r.id;

    perform app.talk_record_mentions(t.space_id, t.id, r.id, v_body, t.title, v_name);

  else

    if t.body = v_body and t.title = v_title then return; end if;

    insert into talk.talk_post_edit (space_id, thread_id, reply_id, kind, title, body) values (t.space_id, t.id, null, 'edit', t.title, t.body);

    update talk.talk_thread set title = v_title, body = v_body, edited_at = now() where id = t.id;

    perform app.talk_record_mentions(t.space_id, t.id, null, v_body, v_title, v_name);

  end if;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_flag(p_thread bigint, p_reply bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; v_thread bigint := p_thread; t talk.talk_thread; v_space text; r record;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, p_reply, false);   -- 0813: the thread's space

  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;

  if p_reply is not null then select x.thread_id into v_thread from talk.talk_reply x where x.id = p_reply and x.space_id = me.space_id; end if;

  select * into t from talk.talk_thread x where x.id = v_thread and x.space_id = me.space_id;

  if t.id is null then raise exception 'This thread is not in your TALK'; end if;

  if char_length(coalesce(btrim(p_reason), '')) < 3 then raise exception 'Say what is wrong with the post'; end if;

  insert into talk.talk_flag (thread_id, reply_id, reason) values (t.id, p_reply, left(btrim(p_reason), 200)) on conflict do nothing;

  if not found then return; end if;

  select x.name into v_space from talk.talk_space x where x.id = t.space_id;

  for r in

    select z.staff_id, z.school_id from (

      (select st.id staff_id, st.school_id from public.staff st where st.school_id = t.author_school and st.role in ('principal', 'office') order by st.id limit 5)

      union

      (select st.id, st.school_id from talk.talk_moderator m join public.staff st on st.id = m.staff_id

        where m.space_id = t.space_id and (m.campus_id is null or m.campus_id = t.author_school) order by st.id limit 10)) z

  loop

    perform public.notify_safe(r.school_id, 'talk_flag', 'talk_flag:' || t.id || ':' || coalesce(p_reply, 0) || ':' || r.staff_id, null, r.staff_id, null,

      jsonb_build_object('title', t.title, 'space', v_space), 'A post was reported in {space}',

      'Someone reported a post in "{title}". Have a look and hide it if it breaks the rules.', '/dashboard/talk/' || t.id);

  end loop;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_follow(p_thread bigint, p_on boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, null, false);   -- 0813: the thread's space

  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;

  if not exists (select 1 from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id) then raise exception 'This thread is not in your TALK'; end if;

  if p_on then perform app.talk_follow(p_thread, me.campus_id, me.staff_id, me.student_id);

  else delete from talk.talk_watch where thread_id = p_thread and uid = auth.uid(); end if;

  return p_on;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_mark_read(p_thread bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, null, false);   -- 0813: the thread's space

  if not coalesce(me.can_read, false) then return; end if;

  if not exists (select 1 from talk.talk_thread t where t.id = p_thread and t.space_id = me.space_id) then return; end if;

  insert into talk.talk_read (uid, thread_id, read_at) values (auth.uid(), p_thread, now())

  on conflict (uid, thread_id) do update set read_at = excluded.read_at;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_moderate(p_thread bigint, p_reply bigint, p_action text, p_reason text DEFAULT NULL::text, p_category bigint DEFAULT NULL::bigint, p_tags text[] DEFAULT NULL::text[], p_campuses bigint[] DEFAULT NULL::bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; v_thread bigint := p_thread; t talk.talk_thread;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, p_reply, false);   -- 0813: the thread's space

  if p_reply is not null then select r.thread_id into v_thread from talk.talk_reply r where r.id = p_reply and r.space_id = me.space_id; end if;

  select * into t from talk.talk_thread x where x.id = v_thread and x.space_id = me.space_id;

  if t.id is null or not coalesce(app.talk_mod_of(t.id, me.mod_all, me.mod_campus), false) then raise exception 'Only TALK moderators can do that'; end if;

  if p_action = 'hide' and char_length(coalesce(btrim(p_reason), '')) < 3 then raise exception 'Give the reason for hiding it (the writer sees it)'; end if;

  if p_reply is not null then

    if p_action not in ('hide', 'unhide', 'dismiss') then raise exception 'A reply can be hidden, shown again, or its report dismissed'; end if;

    if p_action in ('hide', 'unhide') then

      update talk.talk_reply set hidden = p_action = 'hide', hidden_reason = case when p_action = 'hide' then left(btrim(p_reason), 200) end where id = p_reply;

      if p_action = 'hide' then update talk.talk_thread set accepted_reply_id = null where id = v_thread and accepted_reply_id = p_reply; end if;

    end if;

    update talk.talk_flag set resolved_at = now() where reply_id = p_reply and resolved_at is null;

    return;

  end if;

  case p_action

    when 'pin' then update talk.talk_thread set pinned = true where id = v_thread;

    when 'unpin' then update talk.talk_thread set pinned = false where id = v_thread;

    when 'lock' then update talk.talk_thread set locked = true where id = v_thread;

    when 'unlock' then update talk.talk_thread set locked = false where id = v_thread;

    when 'hide' then update talk.talk_thread set hidden = true, hidden_reason = left(btrim(p_reason), 200) where id = v_thread;

    when 'unhide' then update talk.talk_thread set hidden = false, hidden_reason = null where id = v_thread;

    when 'move' then

      if not exists (select 1 from talk.talk_category c where c.id = p_category and c.space_id = t.space_id and not c.archived) then raise exception 'Choose a category of this TALK'; end if;

      update talk.talk_thread set category_id = p_category where id = v_thread;

    when 'retag' then perform app.talk_set_tags(v_thread, t.space_id, app.talk_tag_names(p_tags), coalesce(p_campuses, '{}'));

    when 'dismiss' then null;

    else raise exception 'Unknown action';

  end case;

  if p_action in ('hide', 'dismiss') then update talk.talk_flag set resolved_at = now() where thread_id = v_thread and reply_id is null and resolved_at is null; end if;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_post_history(p_thread bigint, p_reply bigint DEFAULT NULL::bigint)
 RETURNS TABLE(kind text, title text, body text, by_name text, at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; v_thread bigint := p_thread;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, p_reply, false);   -- 0813: the thread's space

  if p_reply is not null then select r.thread_id into v_thread from talk.talk_reply r where r.id = p_reply and r.space_id = me.space_id; end if;

  if v_thread is null or not exists (select 1 from talk.talk_thread t where t.id = v_thread and t.space_id = me.space_id)

     or not coalesce(app.talk_mod_of(v_thread, me.mod_all, me.mod_campus), false) then

    raise exception 'Only TALK moderators see earlier versions';

  end if;

  return query

  select e.kind, e.title, e.body,

    coalesce((select app.talk_author(m.staff_id, m.student_id) from public.person_membership m join public.school s on s.id = m.school_id

               where m.user_id = e.by_uid and m.role::text in ('staff', 'student') and s.id in (select app.talk_space_schools(me.space_id)) order by m.role limit 1), 'Someone'),

    e.at

  from talk.talk_post_edit e

  where e.thread_id = v_thread and e.reply_id is not distinct from p_reply

  order by e.at desc limit 50;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_post_reply(p_thread bigint, p_body text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; t talk.talk_thread; v_id bigint; v_name text; v_space text; w record;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, null, true);   -- 0813: the thread's space

  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;

  select * into t from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id for update;

  if t.id is null then raise exception 'This thread is not in your TALK'; end if;

  if t.locked then raise exception 'This thread is locked'; end if;

  if t.hidden then raise exception 'A moderator hid this thread'; end if;

  if t.deleted_at is not null then raise exception 'This thread was deleted by its author'; end if;

  if char_length(coalesce(btrim(p_body), '')) < 1 then raise exception 'Write the reply'; end if;

  if (select count(*) from talk.talk_reply x where x.author_uid = auth.uid() and x.created_at > now() - interval '1 day') >= 200 then

    raise exception 'That is enough replies for today';

  end if;

  perform 1 from app.talk_mentions_of(me.space_id, p_body);   -- only people of this TALK

  insert into talk.talk_reply (space_id, thread_id, author_school, author_student, author_staff, body)

  values (t.space_id, t.id, me.campus_id, case when me.staff_id is null then me.student_id end, me.staff_id, left(btrim(p_body), 10000))

  returning id into v_id;

  update talk.talk_thread set reply_count = reply_count + 1, last_activity_at = now() where id = t.id;

  perform app.talk_follow(t.id, me.campus_id, me.staff_id, me.student_id);

  v_name := app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end);

  perform app.talk_record_mentions(t.space_id, t.id, v_id, left(btrim(p_body), 10000), t.title, v_name);

  insert into talk.talk_read (uid, thread_id, read_at) values (auth.uid(), t.id, now()) on conflict (uid, thread_id) do update set read_at = excluded.read_at;

  select x.name into v_space from talk.talk_space x where x.id = t.space_id;

  for w in select * from talk.talk_watch x where x.thread_id = t.id and x.uid <> auth.uid()
      -- 0813: only followers who can still read the thread's space (not those who moved section or left it)
      and (t.room_id is null or exists (select 1 from app.talk_rooms_for(t.space_id, x.school_id, x.staff_id, x.student_id, false, null) f
                                         where f.room_id = t.room_id and f.state in ('current', 'past')))
      order by x.created_at limit 300 loop

    perform public.notify_safe(w.school_id, 'talk_reply', 'talk_reply:' || v_id || ':' || w.uid, null, w.staff_id, w.student_id,

      jsonb_build_object('title', t.title, 'name', v_name, 'space', v_space), 'New reply in {space}', '{name} replied to "{title}".', '/dashboard/talk/' || t.id);

  end loop;

  return v_id;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_vote(p_thread bigint, p_reply bigint DEFAULT NULL::bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare me record; v_thread bigint := p_thread; v_author uuid; v_gone timestamptz; n int;

begin

  select * into me from app.talk_me() limit 1;
  perform app.talk_gate(p_thread, p_reply, true);   -- 0813: the thread's space

  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;

  if p_reply is not null then

    select r.thread_id, r.author_uid, r.deleted_at into v_thread, v_author, v_gone from talk.talk_reply r where r.id = p_reply and r.space_id = me.space_id;

  else

    select t.author_uid, t.deleted_at into v_author, v_gone from talk.talk_thread t where t.id = p_thread and t.space_id = me.space_id;

  end if;

  if v_author is null then raise exception 'Unknown post'; end if;

  if v_gone is not null then raise exception 'This post was deleted by its author'; end if;

  if v_author = auth.uid() then raise exception 'You cannot upvote your own post'; end if;

  if p_reply is null then

    delete from talk.talk_vote where uid = auth.uid() and thread_id = v_thread;

    get diagnostics n = row_count;

    if n = 0 then insert into talk.talk_vote (thread_id) values (v_thread); end if;

    update talk.talk_thread set upvotes = (select count(*) from talk.talk_vote v where v.thread_id = v_thread) where id = v_thread;

  else

    delete from talk.talk_vote where uid = auth.uid() and reply_id = p_reply;

    get diagnostics n = row_count;

    if n = 0 then insert into talk.talk_vote (reply_id) values (p_reply); end if;

    update talk.talk_reply set upvotes = (select count(*) from talk.talk_vote v where v.reply_id = p_reply) where id = p_reply;

  end if;

  return n = 0;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_thread_view(p_thread bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_until timestamptz; me record; t talk.talk_thread; c talk.talk_category; v_uid uuid := auth.uid(); v_mod boolean; v_hours int; v_text text;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  perform app.talk_gate(p_thread, null, false);   -- 0813: the thread's space
  select * into t from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  if t.room_id is not null then select f.until_at into v_until from app.talk_room_state(t.room_id) f; end if;   -- 0813
  v_mod := app.talk_mod_of(t.id, me.mod_all, me.mod_campus);
  if t.hidden and not v_mod and t.author_uid <> v_uid then raise exception 'A moderator hid this thread'; end if;
  select * into c from talk.talk_category x where x.id = t.category_id;
  select x.edit_hours into v_hours from talk.talk_space x where x.id = t.space_id;
  select t.body || ' ' || coalesce(string_agg(r.body, ' '), '') into v_text from talk.talk_reply r where r.thread_id = t.id and r.deleted_at is null;
  return jsonb_build_object('room', (select jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind) from talk.talk_room x where x.id = t.room_id),
      'until', v_until) || jsonb_build_object('bookmarked', exists (select 1 from talk.talk_bookmark b where b.uid = v_uid and b.thread_id = t.id),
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
    'can_reply', coalesce(me.can_post, false) and v_until is null and not t.locked and not t.hidden and t.deleted_at is null, 'can_vote', coalesce(me.can_post, false) and v_until is null,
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
      from (select * from talk.talk_reply r0 where r0.thread_id = t.id and (not r0.hidden or v_mod or r0.author_uid = v_uid) and (v_until is null or r0.created_at <= v_until) order by r0.created_at limit 300) r));
end $function$;

CREATE OR REPLACE FUNCTION public.talk_topics(p_category bigint DEFAULT NULL::bigint, p_tag bigint DEFAULT NULL::bigint, p_campus bigint DEFAULT NULL::bigint, p_sort text DEFAULT 'latest'::text, p_q text DEFAULT NULL::text, p_offset integer DEFAULT 0, p_filter text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, title text, snippet text, category_id bigint, category text, author text, author_role text, author_campus text, tags jsonb, pinned boolean, locked boolean, hidden boolean, reply_count integer, upvotes integer, accepted boolean, mine boolean, voted boolean, flags integer, last_activity_at timestamp with time zone, created_at timestamp with time zone, unread boolean, edited boolean, deleted boolean, posters jsonb, views integer, bookmarked boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

#variable_conflict use_column

declare v_rooms bigint[]; v_erooms bigint[]; v_euntil timestamptz[]; me record; v_uid uuid := auth.uid(); v_tsq tsquery; v_sort text := coalesce(p_sort, 'latest'); v_mod boolean; v_seen timestamptz;

begin

  select * into me from app.talk_me() limit 1;

  -- 0813: the spaces this person can read (a section they moved out of only up to the move)
  select coalesce(array_agg(f.room_id) filter (where f.state <> 'earlier'), '{}'), coalesce(array_agg(f.room_id) filter (where f.state = 'earlier'), '{}'),
         coalesce(array_agg(f.until_at) filter (where f.state = 'earlier'), '{}')
    into v_rooms, v_erooms, v_euntil from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f;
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
    and (t.room_id is null or t.room_id = any(v_rooms) or (t.room_id = any(v_erooms) and t.created_at <= v_euntil[array_position(v_erooms, t.room_id)]))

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

CREATE OR REPLACE FUNCTION public.talk_threads(p_category bigint DEFAULT NULL::bigint, p_tag bigint DEFAULT NULL::bigint, p_campus bigint DEFAULT NULL::bigint, p_sort text DEFAULT 'latest'::text, p_q text DEFAULT NULL::text, p_offset integer DEFAULT 0, p_filter text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, title text, snippet text, category_id bigint, category text, author text, author_role text, author_campus text, tags jsonb, pinned boolean, locked boolean, hidden boolean, reply_count integer, upvotes integer, accepted boolean, mine boolean, voted boolean, flags integer, last_activity_at timestamp with time zone, created_at timestamp with time zone, unread boolean, edited boolean, deleted boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

#variable_conflict use_column

declare v_rooms bigint[]; v_erooms bigint[]; v_euntil timestamptz[]; me record; v_uid uuid := auth.uid(); v_tsq tsquery; v_sort text := coalesce(p_sort, 'latest'); v_mod boolean; v_seen timestamptz;

begin

  select * into me from app.talk_me() limit 1;

  -- 0813: the spaces this person can read (a section they moved out of only up to the move)
  select coalesce(array_agg(f.room_id) filter (where f.state <> 'earlier'), '{}'), coalesce(array_agg(f.room_id) filter (where f.state = 'earlier'), '{}'),
         coalesce(array_agg(f.until_at) filter (where f.state = 'earlier'), '{}')
    into v_rooms, v_erooms, v_euntil from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f;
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

    t.edited_at is not null, t.deleted_at is not null

  from talk.talk_thread t join talk.talk_category c on c.id = t.category_id

  left join talk.talk_read rd on rd.uid = v_uid and rd.thread_id = t.id

  where t.space_id = me.space_id
    and (t.room_id is null or t.room_id = any(v_rooms) or (t.room_id = any(v_erooms) and t.created_at <= v_euntil[array_position(v_erooms, t.room_id)]))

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

          when 'reported' then v_mod and exists (select 1 from talk.talk_flag f where f.thread_id = t.id and f.resolved_at is null) and app.talk_mod_of(t.id, me.mod_all, me.mod_campus)

          else true end

  order by case when v_tsq is not null then ts_rank(t.search, v_tsq) end desc nulls last,

    case when v_sort = 'latest' and v_tsq is null then t.pinned end desc nulls last,

    case when v_sort = 'top' then t.upvotes end desc nulls last,

    case when v_sort = 'top' then t.reply_count end desc nulls last,

    t.last_activity_at desc, t.id desc

  offset greatest(coalesce(p_offset, 0), 0) limit 25;

end $function$;

CREATE OR REPLACE FUNCTION public.talk_unread_count()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_rooms bigint[]; v_erooms bigint[]; v_euntil timestamptz[]; me record; v_uid uuid := auth.uid(); v_seen timestamptz; n int;

begin

  select * into me from app.talk_me() limit 1;

  -- 0813: the spaces this person can read (a section they moved out of only up to the move)
  select coalesce(array_agg(f.room_id) filter (where f.state <> 'earlier'), '{}'), coalesce(array_agg(f.room_id) filter (where f.state = 'earlier'), '{}'),
         coalesce(array_agg(f.until_at) filter (where f.state = 'earlier'), '{}')
    into v_rooms, v_erooms, v_euntil from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f;
  if not coalesce(me.can_read, false) then return 0; end if;

  select s.seen_at into v_seen from talk.talk_seen s where s.uid = v_uid and s.space_id = me.space_id;

  select count(*)::int into n

  from talk.talk_watch w join talk.talk_thread t on t.id = w.thread_id

  left join talk.talk_read rd on rd.uid = v_uid and rd.thread_id = t.id

  where w.uid = v_uid and t.space_id = me.space_id and not t.hidden
    and (t.room_id is null or t.room_id = any(v_rooms) or (t.room_id = any(v_erooms) and t.created_at <= v_euntil[array_position(v_erooms, t.room_id)]))

    and t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), coalesce(v_seen, '-infinity'::timestamptz));

  return coalesce(n, 0);

end $function$;

CREATE OR REPLACE FUNCTION app.talk_record_mentions(p_space bigint, p_thread bigint, p_reply bigint, p_body text, p_title text, p_by text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_room bigint; x record; v_space text; v_school bigint; n int := 0; v_me_staff bigint := app.my_staff_id(); v_me_stu bigint := app.me_student();

begin

  select name into v_space from talk.talk_space where id = p_space;
  select t.room_id into v_room from talk.talk_thread t where t.id = p_thread;   -- 0813

  for x in select distinct m.staff_id, m.student_id from app.talk_mentions_of(p_space, p_body) m loop

    n := n + 1;

    if n > 20 then raise exception 'Mention at most 20 people in a post'; end if;
    -- 0813: in a class or course space, only people of that space can be mentioned
    if v_room is not null and not exists (
         select 1 from app.talk_rooms_for(p_space, coalesce((select s.school_id from public.staff s where s.id = x.staff_id), (select s.school_id from public.student s where s.id = x.student_id)),
                                         x.staff_id, x.student_id, false, null) f where f.room_id = v_room and f.state in ('current', 'past')) then
      raise exception '% is not in this space', app.talk_author(x.staff_id, x.student_id);
    end if;

    insert into talk.talk_mention (thread_id, reply_id, staff_id, student_id) values (p_thread, p_reply, x.staff_id, x.student_id) on conflict do nothing;

    if found and not ((x.staff_id is not null and x.staff_id = v_me_staff) or (x.student_id is not null and x.student_id = v_me_stu)) then

      if x.staff_id is not null then select s.school_id into v_school from public.staff s where s.id = x.staff_id;

      else select s.school_id into v_school from public.student s where s.id = x.student_id; end if;

      perform public.notify_safe(v_school, 'talk_mention', 'talk_mention:' || p_thread || ':' || coalesce(p_reply, 0) || ':' || coalesce(x.staff_id, 0) || ':' || coalesce(x.student_id, 0),

        null, x.staff_id, x.student_id, jsonb_build_object('title', p_title, 'name', p_by, 'space', v_space),

        '{name} mentioned you in {space}', '{name} mentioned you in "{title}".', '/dashboard/talk/' || p_thread);

    end if;

  end loop;

  -- a mention taken out on an edit is forgotten

  delete from talk.talk_mention tm where tm.thread_id = p_thread and tm.reply_id is not distinct from p_reply

    and not exists (select 1 from app.talk_mentions_of(p_space, p_body) m where m.staff_id is not distinct from tm.staff_id and m.student_id is not distinct from tm.student_id);

end $function$;

commit;

notify pgrst, 'reload schema';
