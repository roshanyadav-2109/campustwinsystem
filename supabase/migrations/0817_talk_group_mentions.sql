-- 0817 TALK group mentions (campus-messaging-study.md §0, "Tagging and mentions").
--   @<space>      e.g. @B.Tech-CSE-Year-2-A, @Data-Structures   staff (the class rep is not held in CampusTwin yet)
--   @everyone     everyone in one space                         that space's teachers and in-charges, and moderators
--   @all-staff    the academic staff of a campus                the principal, the office and TALK admins
--   @campus       everyone at a campus                          the principal, the office and TALK admins
-- In the text they are tokens: @[g:room:<space>] · @[g:all:<space>] · @[g:staff:<campus>] · @[g:campus:<campus>].
-- Membership follows the same live rules as the spaces, so @B.Tech-CSE-Year-2-A always means this year's students.
-- Each person is told once per post (set-based), by their own settings; @all-staff and @campus from the principal or
-- office are urgent and come through quiet hours.
-- * public.talk_mention_find(q, room): people (in that space when one is given) and the groups the caller may use.
-- * app.talk_group_mentions: checks the rights and tells the members; called by talk_ask and talk_reply_x.
-- * talk_thread_extras: also returns the labels of the group tokens in the thread.
begin;

create or replace function app.talk_handle(p_name text) returns text
language sql immutable set search_path = '' as $$
  select '@' || trim(both '-' from regexp_replace(regexp_replace(p_name, '[–—]', '-', 'g'), '[^A-Za-z0-9.]+', '-', 'g'));
$$;

-- may this person speak for the whole campus (principal, office, TALK admins)?
create or replace function app.talk_can_all(p_staff bigint, p_admin boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_admin, false) or coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)
      or exists (select 1 from public.staff s where s.id = p_staff and s.role::text = 'principal');
$$;

create or replace function app.talk_group_labels(p_text text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(tok, lbl), '{}'::jsonb) from (
    select distinct m[1] || ':' || m[2] tok,
      case m[1] when 'room' then (select app.talk_handle(r.name) from talk.talk_room r where r.id = m[2]::bigint)
                when 'all' then '@everyone' when 'staff' then '@all-staff' when 'campus' then '@campus' end lbl
      from regexp_matches(coalesce(p_text, ''), '@\[g:(room|all|staff|campus):([0-9]{1,12})\]', 'g') m) z
   where lbl is not null;
$$;

create or replace function app.talk_group_mentions(p_thread bigint, p_reply bigint, p_body text, p_title text) returns integer
language plpgsql security definer set search_path = '' as $$
declare me record; g record; t talk.talk_thread; v_uids uuid[] := '{}'; v_urgent boolean := false; v_name text; v_space text; n int := 0; v_all boolean; st record;
begin
  if coalesce(p_body, '') !~ '@\[g:' then return 0; end if;
  select * into me from app.talk_me() limit 1;
  select * into t from talk.talk_thread x where x.id = p_thread;
  v_all := app.talk_can_all(me.staff_id, me.is_admin);
  for g in select distinct m[1] kind, m[2]::bigint ref from regexp_matches(p_body, '@\[g:(room|all|staff|campus):([0-9]{1,12})\]', 'g') m loop
    n := n + 1;
    if n > 5 then raise exception 'Mention at most 5 groups in a post'; end if;
    if g.kind in ('room', 'all') then
      if not exists (select 1 from talk.talk_room r where r.id = g.ref and r.space_id = me.space_id) then raise exception 'Unknown group'; end if;
      select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = g.ref;
      if g.kind = 'room' and me.kind is distinct from 'staff' then raise exception 'Only staff can mention a whole class or course'; end if;
      if g.kind = 'all' and not (me.kind = 'staff' and st.state in ('current', 'mod')) then raise exception 'Only the teachers of this space can use @everyone'; end if;
      if g.kind = 'all' and t.room_id is distinct from g.ref then raise exception '@everyone works inside its own space'; end if;
      v_uids := v_uids || array(select pr.id from app.talk_room_people(g.ref) p join public.profile pr
                                  on (p.kind = 'staff' and pr.staff_id = p.person_id) or (p.kind = 'student' and pr.student_id = p.person_id));
    else
      if not v_all then raise exception 'Only the principal or the office can mention all staff or the whole campus'; end if;
      if g.ref not in (select app.talk_space_schools(me.space_id)) then raise exception 'Unknown campus'; end if;
      v_urgent := true;
      v_uids := v_uids || array(select pr.id from public.profile pr join public.staff s on s.id = pr.staff_id
                                 where s.school_id = g.ref and s.role::text in ('subject_teacher', 'class_teacher', 'principal') and (s.left_on is null or s.left_on > current_date));
      if g.kind = 'campus' then
        v_uids := v_uids || array(select pr.id from public.profile pr join public.student s on s.id = pr.student_id where s.school_id = g.ref and s.status = 'active');
      end if;
    end if;
  end loop;
  v_name := app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end);
  select x.name into v_space from talk.talk_space x where x.id = me.space_id;
  perform public.notify_safe(pr.school_id, 'talk_mention', 'talk_group:' || p_thread || ':' || coalesce(p_reply, 0) || ':' || pr.id, null, pr.staff_id, pr.student_id,
            jsonb_build_object('title', left(coalesce(p_title, ''), 200), 'name', v_name, 'space', v_space), '{name} mentioned your group in {space}', '{name} mentioned your group in "{title}".',
            '/dashboard/talk/' || p_thread)
    from (select distinct u from unnest(v_uids) u) q join public.profile pr on pr.id = q.u
   where q.u is distinct from auth.uid() and app.talk_notify_ok(q.u, 'mention', v_urgent or me.kind = 'staff')
   limit 5000;
  return n;
end $$;

create or replace function public.talk_mention_find(p_q text, p_room bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; v_q text := lower(btrim(coalesce(p_q, ''))); v_all boolean; v_state text;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_room is not null then
    select f.state into v_state from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
    if v_state is null then raise exception 'This space is for its own members'; end if;
  end if;
  v_all := me.kind = 'staff' and app.talk_can_all(me.staff_id, me.is_admin);
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'role', p.role, 'campus', p.campus)), '[]'::jsonb)
                 from public.talk_mention_search(p_q) p
                where p_room is null or (select r.kind from talk.talk_room r where r.id = p_room) = 'campus'
                   or exists (select 1 from app.talk_room_people(p_room) x
                               where (p.key = 'sf:' || x.person_id and x.kind = 'staff') or (p.key = 'st:' || x.person_id and x.kind = 'student'))),
    'groups', (select coalesce(jsonb_agg(g order by g ->> 'label'), '[]'::jsonb) from (
        select jsonb_build_object('token', 'all:' || p_room, 'label', '@everyone', 'detail', 'Everyone in this space') g
         where p_room is not null and me.kind = 'staff' and v_state in ('current', 'mod') and '@everyone' like '@' || v_q || '%'
        union all
        select jsonb_build_object('token', 'room:' || r.id, 'label', app.talk_handle(r.name), 'detail', case r.kind when 'class' then 'Class' else 'Course' end)
          from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f join talk.talk_room r on r.id = f.room_id
         where me.kind = 'staff' and f.state in ('current', 'mod') and r.kind <> 'campus' and lower(app.talk_handle(r.name)) like '%' || v_q || '%'
        union all
        select jsonb_build_object('token', 'staff:' || me.campus_id, 'label', '@all-staff', 'detail', 'Academic staff of the campus') where v_all and '@all-staff' like '@' || v_q || '%'
        union all
        select jsonb_build_object('token', 'campus:' || me.campus_id, 'label', '@campus', 'detail', 'Everyone at the campus') where v_all and '@campus' like '@' || v_q || '%'
        limit 8) z));
end $$;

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
  perform app.talk_group_mentions(v_id, null, p_body, p_title);   -- 0817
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
  perform app.talk_group_mentions(p_thread, v_id, p_body, (select t.title from talk.talk_thread t where t.id = p_thread));   -- 0817
  return v_id;
end $$;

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
    'groups', app.talk_group_labels(t.body || ' ' || coalesce((select string_agg(r.body, ' ') from talk.talk_reply r where r.thread_id = t.id and (v_until is null or r.created_at <= v_until)), '')),   -- 0817
    'embeds', t.embeds,
    'replies', (select coalesce(jsonb_object_agg(r.id::text, r.embeds), '{}'::jsonb) from talk.talk_reply r
                 where r.thread_id = t.id and r.embeds <> '[]'::jsonb and (v_until is null or r.created_at <= v_until)),
    'atts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'reply', a.reply_id, 'kind', a.kind, 'name', a.name, 'url', a.url, 'mime', a.mime,
               'bytes', a.bytes, 'duration', a.duration_s, 'waveform', a.waveform, 'removed', a.removed_at is not null,
               'can_remove', a.removed_at is null and (a.by_uid = auth.uid() or v_mod)) order by a.id), '[]'::jsonb)
             from talk.talk_attachment a left join talk.talk_reply r on r.id = a.reply_id
            where a.thread_id = t.id and (a.removed_at is null or v_mod) and (v_until is null or coalesce(r.created_at, t.created_at) <= v_until)));
end $$;

do $$ declare f text; begin
  foreach f in array array['app.talk_handle(text)', 'app.talk_can_all(bigint, boolean)', 'app.talk_group_labels(text)', 'app.talk_group_mentions(bigint, bigint, text, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  revoke all on function public.talk_mention_find(text, bigint) from public, anon;
  grant execute on function public.talk_mention_find(text, bigint) to authenticated;
end $$;

commit;

notify pgrst, 'reload schema';
