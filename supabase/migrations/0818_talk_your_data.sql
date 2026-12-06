-- 0818 TALK "Your data" (Settings, last section): download my posts, delete all my posts.
-- * public.talk_my_data(): the caller's own topics and replies (title, text, space, dates) and likes given, as one file.
-- * public.talk_delete_mine(): deletes every topic and reply the caller wrote, set-based, with the same record per post as
--   talk_delete (talk_post_edit 'delete', so moderators can still see what was there); replies from others stay.
begin;

create or replace function public.talk_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; v_uid uuid := auth.uid();
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  return jsonb_build_object(
    'name', app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end), 'made_at', now(),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'text', t.body, 'category', c.name, 'space', r.name,
                 'created_at', t.created_at, 'edited_at', t.edited_at) order by t.created_at), '[]'::jsonb)
                 from talk.talk_thread t join talk.talk_category c on c.id = t.category_id left join talk.talk_room r on r.id = t.room_id
                where t.space_id = me.space_id and t.author_uid = v_uid and t.deleted_at is null),
    'replies', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'topic', t.title, 'text', x.body, 'created_at', x.created_at, 'edited_at', x.edited_at) order by x.created_at), '[]'::jsonb)
                  from talk.talk_reply x join talk.talk_thread t on t.id = x.thread_id
                 where x.space_id = me.space_id and x.author_uid = v_uid and x.deleted_at is null),
    'likes_given', (select count(*) from talk.talk_vote v where v.uid = v_uid));
end $$;

create or replace function public.talk_delete_mine() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; v_uid uuid := auth.uid(); n_t int; n_r int;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  insert into talk.talk_post_edit (space_id, thread_id, reply_id, kind, body)
  select x.space_id, x.thread_id, x.id, 'delete', x.body from talk.talk_reply x where x.space_id = me.space_id and x.author_uid = v_uid and x.deleted_at is null;
  update talk.talk_thread t set accepted_reply_id = null
   where t.space_id = me.space_id and t.accepted_reply_id in (select x.id from talk.talk_reply x where x.author_uid = v_uid and x.space_id = me.space_id);
  delete from talk.talk_mention m where m.reply_id in (select x.id from talk.talk_reply x where x.author_uid = v_uid and x.space_id = me.space_id);
  update talk.talk_reply x set body = 'This post was deleted by its author.', deleted_at = now()
   where x.space_id = me.space_id and x.author_uid = v_uid and x.deleted_at is null;
  get diagnostics n_r = row_count;
  insert into talk.talk_post_edit (space_id, thread_id, reply_id, kind, title, body)
  select t.space_id, t.id, null, 'delete', t.title, t.body from talk.talk_thread t where t.space_id = me.space_id and t.author_uid = v_uid and t.deleted_at is null;
  delete from talk.talk_mention m where m.reply_id is null and m.thread_id in (select t.id from talk.talk_thread t where t.author_uid = v_uid and t.space_id = me.space_id);
  update talk.talk_thread t set body = 'This post was deleted by its author.', deleted_at = now()
   where t.space_id = me.space_id and t.author_uid = v_uid and t.deleted_at is null;
  get diagnostics n_t = row_count;
  delete from talk.talk_attachment a where a.by_uid = v_uid and a.space_id = me.space_id;
  return jsonb_build_object('topics', n_t, 'replies', n_r);
end $$;

revoke all on function public.talk_my_data(), public.talk_delete_mine() from public, anon;
grant execute on function public.talk_my_data(), public.talk_delete_mine() to authenticated;

commit;

notify pgrst, 'reload schema';
