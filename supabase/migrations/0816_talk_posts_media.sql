-- 0816 TALK posts with link previews and attachments, asking in a space.
-- * Link previews ("embeds"): a post keeps at most 3, each a small card description copied into the post (embeds
--   jsonb), so showing a post never fetches anything. talk.talk_embed is a shared cache of unfurled links, written
--   only by the server (service role, /api/talk/unfurl) so nobody can plant a fake title for others.
-- * Attachments (talk.talk_attachment): metadata only. Google Drive and OneDrive links work now (they are plain links).
--   Photos, files and voice messages need file storage, which the owner has not chosen: talk_space.attach_storage
--   stays null and the database refuses them until it is set (see the TALK report for what switching on needs).
--   Limits: 10 photos and 5 files a post (links count as files), 1 voice message, files up to 20 MB.
-- * public.talk_ask(room, …): ask in a space. Class spaces are notices (staff and moderators start topics); course and
--   campus spaces are forums. In a class or course space only its people can be mentioned. Followers who asked for
--   every new topic (or switched on "New topics in my spaces") are told once, set-based, by their settings.
-- * public.talk_reply_x, talk_thread_extras, talk_space_files, talk_attachment_remove, talk_media_status.
begin;

alter table talk.talk_space add column if not exists attach_storage text;   -- null: photos, files and voice are off
alter table talk.talk_thread add column if not exists embeds jsonb not null default '[]'::jsonb;
alter table talk.talk_reply add column if not exists embeds jsonb not null default '[]'::jsonb;

create table if not exists talk.talk_embed (
  url        text primary key,
  ok         boolean not null,
  data       jsonb not null default '{}'::jsonb,
  fetched_at timestamptz not null default now()
);
alter table talk.talk_embed enable row level security;
revoke all on talk.talk_embed from public, anon, authenticated;

create table if not exists talk.talk_attachment (
  id          bigserial primary key,
  space_id    bigint not null references talk.talk_space(id) on delete cascade,
  thread_id   bigint not null references talk.talk_thread(id) on delete cascade,
  reply_id    bigint references talk.talk_reply(id) on delete cascade,
  kind        text not null check (kind in ('drive', 'onedrive', 'photo', 'file', 'voice')),
  name        text not null,
  url         text,
  object_key  text,
  mime        text,
  bytes       bigint,
  orig_bytes  bigint,
  duration_s  integer,
  waveform    jsonb,
  by_uid      uuid,
  created_at  timestamptz not null default now(),
  removed_at  timestamptz,
  removed_reason text,
  check ((kind in ('drive', 'onedrive') and url is not null) or (kind in ('photo', 'file', 'voice') and object_key is not null))
);
create index if not exists talk_attachment_thread on talk.talk_attachment (thread_id);
alter table talk.talk_attachment enable row level security;
revoke all on talk.talk_attachment from public, anon, authenticated;

-- at most 3 previews, each with known fields and sane lengths; only https links
create or replace function app.talk_clean_embeds(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(e order by n), '[]'::jsonb) from (
    select n, jsonb_strip_nulls(jsonb_build_object(
      'url', left(x ->> 'url', 500),
      'kind', case when x ->> 'kind' in ('video', 'doc', 'sheet', 'slides', 'office', 'pdf', 'image', 'code', 'topic', 'site') then x ->> 'kind' else 'site' end,
      'title', left(x ->> 'title', 200), 'sub', left(x ->> 'sub', 200), 'site', left(x ->> 'site', 100), 'dur', left(x ->> 'dur', 10),
      'pages', case when (x ->> 'pages') ~ '^[0-9]{1,4}$' then (x ->> 'pages')::int end, 'skip', case when (x ->> 'skip')::boolean then true end)) e
      from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality a(x, n)
     where jsonb_typeof(x) = 'object' and coalesce(x ->> 'url', '') ~ '^https://[^\s<>"]+$' limit 3) z;
$$;

create or replace function app.talk_save_attachments(p_space bigint, p_thread bigint, p_reply bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare x jsonb; v_store text; v_photos int := 0; v_files int := 0; v_voice int := 0; v_kind text;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then return; end if;
  select s.attach_storage into v_store from talk.talk_space s where s.id = p_space;
  for x in select * from jsonb_array_elements(p) loop
    v_kind := x ->> 'kind';
    if v_kind in ('drive', 'onedrive') then
      v_files := v_files + 1;
      if coalesce(x ->> 'url', '') !~ '^https://(drive\.google\.com|docs\.google\.com|onedrive\.live\.com|1drv\.ms|[a-z0-9-]+\.sharepoint\.com|[a-z0-9-]+-my\.sharepoint\.com)/' then
        raise exception 'Attach a Google Drive or OneDrive link';
      end if;
    elsif v_kind in ('photo', 'file', 'voice') then
      if v_store is null then raise exception 'Photos, files and voice messages are not available yet. Share a Drive or OneDrive link instead.'; end if;
      if coalesce(x ->> 'object_key', '') = '' then raise exception 'The upload did not finish'; end if;
      if v_kind = 'photo' then v_photos := v_photos + 1; elsif v_kind = 'file' then v_files := v_files + 1; else v_voice := v_voice + 1; end if;
      if v_kind = 'file' and coalesce((x ->> 'bytes')::bigint, 0) > 20 * 1024 * 1024 then raise exception '% is too big (max 20 MB)', left(x ->> 'name', 80); end if;
    else
      raise exception 'Unknown attachment';
    end if;
  end loop;
  if v_photos > 10 or v_files > 5 then raise exception 'Up to 10 photos and 5 files per post'; end if;
  if v_voice > 1 then raise exception 'One voice message per post'; end if;
  insert into talk.talk_attachment (space_id, thread_id, reply_id, kind, name, url, object_key, mime, bytes, orig_bytes, duration_s, waveform, by_uid)
  select p_space, p_thread, p_reply, a ->> 'kind', left(coalesce(nullif(btrim(a ->> 'name'), ''), 'Attachment'), 200),
         case when a ->> 'kind' in ('drive', 'onedrive') then left(a ->> 'url', 1000) end,
         case when a ->> 'kind' in ('photo', 'file', 'voice') then left(a ->> 'object_key', 500) end,
         left(a ->> 'mime', 100), (a ->> 'bytes')::bigint, (a ->> 'orig_bytes')::bigint, (a ->> 'duration')::int,
         case when jsonb_typeof(a -> 'waveform') = 'array' and jsonb_array_length(a -> 'waveform') <= 200 then a -> 'waveform' end, auth.uid()
    from jsonb_array_elements(p) a;
end $$;

-- Ask: in a space (p_room) or, with no room, in a category of the forum as today.
create or replace function public.talk_ask(p_room bigint, p_category bigint, p_title text, p_body text, p_tags text[], p_campuses bigint[],
  p_embeds jsonb default '[]'::jsonb, p_atts jsonb default '[]'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me record; st record; r talk.talk_room; v_cat bigint := p_category; v_campuses bigint[] := coalesce(p_campuses, '{}'); v_id bigint; m record;
  v_name text; v_space text; v_uid uuid := auth.uid();
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_room is not null then
    select * into r from talk.talk_room x where x.id = p_room and x.space_id = me.space_id;
    select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
    if r.id is null or st.state is null then raise exception 'This space is for its own members'; end if;
    if st.state = 'earlier' then raise exception 'You moved to another section, so this space is read-only for you'; end if;
    if r.closed_at is not null then raise exception 'This space is closed'; end if;
    if not st.can_ask then raise exception 'In a class space the teachers post notices; reply under them'; end if;
    if r.kind <> 'campus' then
      for m in select distinct x.staff_id, x.student_id from app.talk_mentions_of(me.space_id, p_body) x loop
        if not exists (select 1 from app.talk_rooms_for(me.space_id, coalesce((select s.school_id from public.staff s where s.id = m.staff_id), (select s.school_id from public.student s where s.id = m.student_id)),
                         m.staff_id, m.student_id, false, null) f where f.room_id = r.id and f.state in ('current', 'past')) then
          raise exception '% is not in this space', app.talk_author(m.staff_id, m.student_id);
        end if;
      end loop;
    else
      v_campuses := array_append(array_remove(v_campuses, r.school_id), r.school_id);
    end if;
    if v_cat is null then
      select c.id into v_cat from talk.talk_category c where c.space_id = me.space_id and not c.archived and not c.staff_only
       order by c.answers desc, c.sort, c.id limit 1;
    end if;
  end if;
  if v_cat is null then raise exception 'Choose a category'; end if;
  v_id := public.talk_post_thread(v_cat, p_title, p_body, p_tags, v_campuses);
  update talk.talk_thread set room_id = case when r.kind in ('class', 'course') then r.id end, embeds = app.talk_clean_embeds(p_embeds) where id = v_id;
  perform app.talk_save_attachments(me.space_id, v_id, null, p_atts);
  -- tell the space's followers who want every new topic (set-based, once each, by their own settings)
  if r.kind in ('class', 'course') then
    v_name := app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end);
    select x.name into v_space from talk.talk_space x where x.id = me.space_id;
    perform public.notify_safe(q.school_id, 'talk_new', 'talk_new:' || v_id || ':' || q.uid, null, q.staff_id, q.student_id,
              jsonb_build_object('title', left(btrim(p_title), 200), 'name', v_name, 'space', r.name), 'New in {space}', '{name} posted "{title}".', '/dashboard/talk/' || v_id)
      from (select distinct pr.id uid, pr.school_id, p.person_id staff_id, null::bigint student_id from app.talk_room_people(r.id) p join public.profile pr on pr.staff_id = p.person_id where p.kind = 'staff'
            union select distinct pr.id, pr.school_id, null::bigint, p.person_id from app.talk_room_people(r.id) p join public.profile pr on pr.student_id = p.person_id where p.kind = 'student') q
      left join talk.talk_room_follow fo on fo.uid = q.uid and fo.room_id = r.id
     where q.uid <> v_uid and coalesce(fo.follow, true) and coalesce(fo.notify, 'default') <> 'off'
       -- "every new topic" for this space, or the person's own "New topics in my spaces"; pause and quiet hours hold both
       and ((fo.notify = 'all' and app.talk_notify_ok(q.uid, 'space', false)) or app.talk_notify_ok(q.uid, 'new', false))
     limit 3000;
  end if;
  return v_id;
end $$;

create or replace function public.talk_reply_x(p_thread bigint, p_body text, p_embeds jsonb default '[]'::jsonb, p_atts jsonb default '[]'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_space bigint;
begin
  v_id := public.talk_post_reply(p_thread, p_body);   -- every rule of a reply, the space gate included
  update talk.talk_reply set embeds = app.talk_clean_embeds(p_embeds) where id = v_id returning space_id into v_space;
  perform app.talk_save_attachments(v_space, p_thread, v_id, p_atts);
  return v_id;
end $$;

-- Previews and attachments of a thread and its replies (the same cut-off as the thread view).
create or replace function public.talk_thread_extras(p_thread bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; t talk.talk_thread; v_until timestamptz; v_mod boolean;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  perform app.talk_gate(p_thread, null, false);
  select * into t from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  if t.room_id is not null then select f.until_at into v_until from app.talk_room_state(t.room_id) f; end if;
  v_mod := app.talk_mod_of(t.id, me.mod_all, me.mod_campus);
  return jsonb_build_object(
    'embeds', t.embeds,
    'replies', (select coalesce(jsonb_object_agg(r.id::text, r.embeds), '{}'::jsonb) from talk.talk_reply r
                 where r.thread_id = t.id and r.embeds <> '[]'::jsonb and (v_until is null or r.created_at <= v_until)),
    'atts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'reply', a.reply_id, 'kind', a.kind, 'name', a.name, 'url', a.url, 'mime', a.mime,
               'bytes', a.bytes, 'duration', a.duration_s, 'waveform', a.waveform, 'removed', a.removed_at is not null,
               'can_remove', a.removed_at is null and (a.by_uid = auth.uid() or v_mod)) order by a.id), '[]'::jsonb)
             from talk.talk_attachment a left join talk.talk_reply r on r.id = a.reply_id
            where a.thread_id = t.id and (a.removed_at is null or v_mod) and (v_until is null or coalesce(r.created_at, t.created_at) <= v_until)));
end $$;

-- Files tab: attachments and document previews posted in a space.
create or replace function public.talk_space_files(p_room bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; st record; r talk.talk_room;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into r from talk.talk_room x where x.id = p_room and x.space_id = me.space_id;
  select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
  if r.id is null or st.state is null then raise exception 'This space is for its own members'; end if;
  return coalesce((select jsonb_agg(z order by (z ->> 'at') desc) from (
    select jsonb_build_object('thread', t.id, 'kind', a.kind, 'name', a.name, 'url', a.url, 'mime', a.mime, 'bytes', a.bytes,
             'by', app.talk_author(coalesce(rp.author_staff, t.author_staff), case when rp.id is not null then rp.author_student else t.author_student end), 'at', a.created_at) z
      from talk.talk_attachment a join talk.talk_thread t on t.id = a.thread_id left join talk.talk_reply rp on rp.id = a.reply_id
     where a.removed_at is null and not t.hidden and t.deleted_at is null and (rp.id is null or (not rp.hidden and rp.deleted_at is null))
       and (case when r.kind = 'campus' then t.room_id is null and t.author_school = r.school_id else t.room_id = r.id end)
       and (st.until_at is null or a.created_at <= st.until_at)
    union all
    select jsonb_build_object('thread', t.id, 'kind', e ->> 'kind', 'name', coalesce(e ->> 'title', e ->> 'url'), 'url', e ->> 'url', 'site', e ->> 'site',
             'by', app.talk_author(t.author_staff, t.author_student), 'at', t.created_at)
      from talk.talk_thread t cross join lateral jsonb_array_elements(t.embeds) e
     where not t.hidden and t.deleted_at is null and e ->> 'kind' in ('doc', 'sheet', 'slides', 'office', 'pdf', 'image')
       and (case when r.kind = 'campus' then t.room_id is null and t.author_school = r.school_id else t.room_id = r.id end)
       and (st.until_at is null or t.created_at <= st.until_at)
    union all
    select jsonb_build_object('thread', t.id, 'kind', e ->> 'kind', 'name', coalesce(e ->> 'title', e ->> 'url'), 'url', e ->> 'url', 'site', e ->> 'site',
             'by', app.talk_author(rp.author_staff, rp.author_student), 'at', rp.created_at)
      from talk.talk_reply rp join talk.talk_thread t on t.id = rp.thread_id cross join lateral jsonb_array_elements(rp.embeds) e
     where not t.hidden and t.deleted_at is null and not rp.hidden and rp.deleted_at is null and e ->> 'kind' in ('doc', 'sheet', 'slides', 'office', 'pdf', 'image')
       and (case when r.kind = 'campus' then t.room_id is null and t.author_school = r.school_id else t.room_id = r.id end)
       and (st.until_at is null or rp.created_at <= st.until_at)
     limit 300) q), '[]'::jsonb);
end $$;

create or replace function public.talk_attachment_remove(p_id bigint, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; a talk.talk_attachment;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into a from talk.talk_attachment x where x.id = p_id and x.space_id = me.space_id;
  if a.id is null then raise exception 'Unknown attachment'; end if;
  perform app.talk_gate(a.thread_id, a.reply_id, false);
  if not (a.by_uid = auth.uid() or app.talk_mod_of(a.thread_id, me.mod_all, me.mod_campus)) then raise exception 'Only its writer or a moderator can remove it'; end if;
  if a.by_uid is distinct from auth.uid() and char_length(coalesce(btrim(p_reason), '')) < 3 then raise exception 'Give the reason (the writer sees it)'; end if;
  update talk.talk_attachment set removed_at = now(), removed_reason = left(btrim(p_reason), 300) where id = a.id and removed_at is null;
  return true;
end $$;

-- What the composer may offer: links always; photos, files and voice only when storage is on.
create or replace function public.talk_media_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; v_store text;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select s.attach_storage into v_store from talk.talk_space s where s.id = me.space_id;
  return jsonb_build_object('storage', v_store, 'links', true);
end $$;

-- Link previews: anyone in TALK reads the cache; only the server writes it.
create or replace function public.talk_embed_get(p_urls text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  return coalesce((select jsonb_object_agg(e.url, e.data || jsonb_build_object('ok', e.ok)) from talk.talk_embed e
                    where e.url = any(p_urls[1:3]) and e.fetched_at > now() - interval '30 days'), '{}'::jsonb);
end $$;

create or replace function public.talk_embed_put(p_url text, p_ok boolean, p_data jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into talk.talk_embed (url, ok, data) values (left(p_url, 500), p_ok, coalesce(app.talk_clean_embeds(jsonb_build_array(p_data || jsonb_build_object('url', p_url))) -> 0, '{}'::jsonb))
  on conflict (url) do update set ok = excluded.ok, data = excluded.data, fetched_at = now();
$$;

do $$ declare f text; begin
  foreach f in array array['app.talk_clean_embeds(jsonb)', 'app.talk_save_attachments(bigint, bigint, bigint, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.talk_ask(bigint, bigint, text, text, text[], bigint[], jsonb, jsonb)', 'public.talk_reply_x(bigint, text, jsonb, jsonb)',
    'public.talk_thread_extras(bigint)', 'public.talk_space_files(bigint)', 'public.talk_attachment_remove(bigint, text)', 'public.talk_media_status()',
    'public.talk_embed_get(text[])'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  revoke all on function public.talk_embed_put(text, boolean, jsonb) from public, anon, authenticated;
  grant execute on function public.talk_embed_put(text, boolean, jsonb) to service_role;
end $$;

commit;

notify pgrst, 'reload schema';
