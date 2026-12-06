-- 0814 TALK settings and rankings.
-- * talk.talk_pref: what TALK tells a person about (replies, mentions, new topics in their spaces, solutions), quiet
--   hours (from–to, days), a pause, and "Show me in rankings". talk_pref_get / talk_pref_save.
-- * app.talk_notify_ok: every TALK notice (new reply, mention) now follows the person's settings. Mentions by staff
--   come through quiet hours (as the Settings screen says); a pause holds everything.
-- * public.talk_rankings: helpful points, never post counts. Accepted answer 10 · answer someone else liked 3 · question
--   others liked or followed 2 · reply 1, at most 5 a day · hidden, deleted or reported posts 0. Students and staff
--   separately; top 10 and your own row; the change in place against the period before. People who switched off
--   "Show me in rankings" come back as Hidden with no name or id; you always see yourself.
-- talk_post_reply and app.talk_record_mentions: LIVE bodies (after 0813) with only the 0814 lines added.
begin;

create table if not exists talk.talk_pref (
  uid               uuid primary key,
  n_replies         boolean not null default true,
  n_mentions        boolean not null default true,
  n_new_in_spaces   boolean not null default false,
  n_solutions       boolean not null default true,
  quiet_on          boolean not null default false,
  quiet_from        time not null default '22:00',
  quiet_to          time not null default '07:00',
  quiet_days        smallint[] not null default '{1,2,3,4,5}',
  paused_until      timestamptz,
  show_in_rankings  boolean not null default true,
  updated_at        timestamptz not null default now(),
  check (quiet_days <@ array[1,2,3,4,5,6,7]::smallint[])
);
alter table talk.talk_pref enable row level security;
revoke all on talk.talk_pref from public, anon, authenticated;

-- May TALK tell this person about this now? kind: reply · mention · new · solution. p_through: comes through quiet hours.
create or replace function app.talk_notify_ok(p_uid uuid, p_kind text, p_through boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare p talk.talk_pref; v_now timestamp := now() at time zone 'Asia/Kolkata'; v_t time; v_day int;
begin
  if p_uid is null then return true; end if;   -- no sign-in yet: CampusTwin's own rules apply
  select * into p from talk.talk_pref x where x.uid = p_uid;
  if p.uid is null then return p_kind <> 'new'; end if;
  if p.paused_until is not null and p.paused_until > now() then return false; end if;
  if (p_kind = 'reply' and not p.n_replies) or (p_kind = 'mention' and not p.n_mentions) or (p_kind = 'new' and not p.n_new_in_spaces)
     or (p_kind = 'solution' and not p.n_solutions) then return false; end if;
  if p.quiet_on and not p_through then
    v_t := v_now::time; v_day := extract(isodow from v_now)::int;
    -- a night window (22:00–07:00) belongs to the day it starts on
    if p.quiet_from <= p.quiet_to then
      if v_t >= p.quiet_from and v_t < p.quiet_to and v_day = any(p.quiet_days) then return false; end if;
    else
      if v_t >= p.quiet_from and v_day = any(p.quiet_days) then return false; end if;
      if v_t < p.quiet_to and (case when v_day = 1 then 7 else v_day - 1 end) = any(p.quiet_days) then return false; end if;
    end if;
  end if;
  return true;
end $$;

create or replace function public.talk_pref_get() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; p talk.talk_pref; v_uid uuid := auth.uid();
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into p from talk.talk_pref x where x.uid = v_uid;
  if p.uid is null then p := row(v_uid, true, true, false, true, false, '22:00', '07:00', '{1,2,3,4,5}', null, true, now())::talk.talk_pref; end if;
  return jsonb_build_object('replies', p.n_replies, 'mentions', p.n_mentions, 'new_in_spaces', p.n_new_in_spaces, 'solutions', p.n_solutions,
    'quiet_on', p.quiet_on, 'quiet_from', to_char(p.quiet_from, 'HH24:MI'), 'quiet_to', to_char(p.quiet_to, 'HH24:MI'), 'quiet_days', to_jsonb(p.quiet_days),
    'paused_until', case when p.paused_until > now() then p.paused_until end, 'show_in_rankings', p.show_in_rankings,
    'spaces', (select coalesce(jsonb_agg(r.name order by r.kind, r.name), '[]'::jsonb)
                 from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, false, null) f join talk.talk_room r on r.id = f.room_id
                where f.state = 'current' and r.kind <> 'campus'));
end $$;

-- Save settings (a missing key keeps its value). paused_until: a time, or null to resume now.
create or replace function public.talk_pref_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; v_uid uuid := auth.uid(); v_days smallint[]; v_pause timestamptz;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p ? 'quiet_days' then
    select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') into v_days from jsonb_array_elements_text(p -> 'quiet_days') x;
    if not v_days <@ array[1,2,3,4,5,6,7]::smallint[] then raise exception 'Days are 1 (Monday) to 7 (Sunday)'; end if;
  end if;
  if p ? 'paused_until' and jsonb_typeof(p -> 'paused_until') = 'string' then
    v_pause := (p ->> 'paused_until')::timestamptz;
    if v_pause > now() + interval '31 days' then raise exception 'Pause for at most a month'; end if;
  end if;
  insert into talk.talk_pref (uid) values (v_uid) on conflict (uid) do nothing;
  update talk.talk_pref x set
    n_replies = coalesce((p ->> 'replies')::boolean, x.n_replies),
    n_mentions = coalesce((p ->> 'mentions')::boolean, x.n_mentions),
    n_new_in_spaces = coalesce((p ->> 'new_in_spaces')::boolean, x.n_new_in_spaces),
    n_solutions = coalesce((p ->> 'solutions')::boolean, x.n_solutions),
    quiet_on = coalesce((p ->> 'quiet_on')::boolean, x.quiet_on),
    quiet_from = coalesce((p ->> 'quiet_from')::time, x.quiet_from),
    quiet_to = coalesce((p ->> 'quiet_to')::time, x.quiet_to),
    quiet_days = coalesce(v_days, x.quiet_days),
    paused_until = case when p ? 'paused_until' then v_pause else x.paused_until end,
    show_in_rankings = coalesce((p ->> 'show_in_rankings')::boolean, x.show_in_rankings),
    updated_at = now()
  where x.uid = v_uid;
  return public.talk_pref_get();
end $$;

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
    if not app.talk_notify_ok(w.uid, 'reply', false) then continue; end if;   -- 0814: their settings
    perform public.notify_safe(w.school_id, 'talk_reply', 'talk_reply:' || v_id || ':' || w.uid, null, w.staff_id, w.student_id,
      jsonb_build_object('title', t.title, 'name', v_name, 'space', v_space), 'New reply in {space}', '{name} replied to "{title}".', '/dashboard/talk/' || t.id);
  end loop;
  return v_id;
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
      -- 0814: their settings; mentions by staff come through quiet hours
      if app.talk_notify_ok((select p.id from public.profile p where (x.staff_id is not null and p.staff_id = x.staff_id) or (x.student_id is not null and p.student_id = x.student_id) limit 1),
                            'mention', v_me_staff is not null) then
      perform public.notify_safe(v_school, 'talk_mention', 'talk_mention:' || p_thread || ':' || coalesce(p_reply, 0) || ':' || coalesce(x.staff_id, 0) || ':' || coalesce(x.student_id, 0),
        null, x.staff_id, x.student_id, jsonb_build_object('title', p_title, 'name', p_by, 'space', v_space),
        '{name} mentioned you in {space}', '{name} mentioned you in "{title}".', '/dashboard/talk/' || p_thread);
      end if;
    end if;
  end loop;
  -- a mention taken out on an edit is forgotten
  delete from talk.talk_mention tm where tm.thread_id = p_thread and tm.reply_id is not distinct from p_reply
    and not exists (select 1 from app.talk_mentions_of(p_space, p_body) m where m.staff_id is not distinct from tm.staff_id and m.student_id is not distinct from tm.student_id);
end $function$;

-- Helpful points per person in a scope and a time window (set-based).
-- p_room null: the whole TALK the caller can read (p_rooms = their spaces); a campus space: that campus's forum threads.
create or replace function app.talk_points(p_space bigint, p_room bigint, p_rooms bigint[], p_from timestamptz, p_to timestamptz)
returns table (staff_id bigint, student_id bigint, points integer)
language sql stable security definer set search_path = '' as $$
  with rm as (select r.* from talk.talk_room r where r.id = p_room),
  th as (
    select t.* from talk.talk_thread t
     where t.space_id = p_space and not t.hidden and t.deleted_at is null
       and not exists (select 1 from talk.talk_flag f where f.thread_id = t.id and f.reply_id is null and f.resolved_at is null)
       and case when p_room is null then t.room_id is null or t.room_id = any(p_rooms)
                when (select kind from rm) = 'campus' then t.room_id is null and (
                       exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = (select school_id from rm))
                       or (t.author_school = (select school_id from rm) and not exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id is not null)))
                else t.room_id = p_room end),
  rp as (
    select r.*, th.accepted_reply_id = r.id acc from talk.talk_reply r join th on th.id = r.thread_id
     where not r.hidden and r.deleted_at is null and r.created_at >= p_from and r.created_at <= p_to
       and not exists (select 1 from talk.talk_flag f where f.reply_id = r.id and f.resolved_at is null)),
  ev as (
    select r.author_staff s, r.author_student u, 10 pts from rp r where r.acc
    union all
    select r.author_staff, r.author_student, 3 from rp r where exists (select 1 from talk.talk_vote v where v.reply_id = r.id and v.uid <> r.author_uid)
    union all
    select t.author_staff, t.author_student, 2 from th t
     where t.created_at >= p_from and t.created_at <= p_to
       and (exists (select 1 from talk.talk_vote v where v.thread_id = t.id and v.reply_id is null and v.uid <> t.author_uid)
            or exists (select 1 from talk.talk_watch w where w.thread_id = t.id and w.uid <> t.author_uid))
    union all
    select d.s, d.u, least(d.n, 5) from (
      select r.author_staff s, r.author_student u, count(*)::int n from rp r
       group by r.author_staff, r.author_student, (r.created_at at time zone 'Asia/Kolkata')::date) d)
  select e.s, e.u, sum(e.pts)::int from ev e where e.s is not null or e.u is not null group by e.s, e.u;
$$;

create or replace function public.talk_rankings(p_room bigint, p_who text, p_range text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; st record; v_rooms bigint[]; v_from timestamptz; v_to timestamptz := now(); v_len interval; v_staff boolean := p_who = 'staff';
  v_rows jsonb; v_me jsonb; v_total int; v_sem date;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_who not in ('students', 'staff') then raise exception 'Choose students or staff'; end if;
  select coalesce(array_agg(f.room_id) filter (where f.state <> 'earlier'), '{}') into v_rooms
    from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f;
  if p_room is not null then
    select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
    if st.state is null then raise exception 'This space is for its own members'; end if;
  end if;
  select sm.starts_on into v_sem from public.semester sm where sm.school_id = me.campus_id and sm.is_current order by sm.starts_on desc limit 1;
  v_len := case p_range when 'week' then interval '7 days' when 'month' then interval '30 days'
                        else greatest(now() - coalesce(v_sem::timestamptz, now() - interval '120 days'), interval '7 days') end;
  v_from := v_to - v_len;
  with cur as (select * from app.talk_points(me.space_id, p_room, v_rooms, v_from, v_to) p where (p.staff_id is not null) = v_staff and p.points > 0),
  prev as (select p.staff_id, p.student_id, rank() over (order by p.points desc) rk
             from app.talk_points(me.space_id, p_room, v_rooms, v_from - v_len, v_from) p where (p.staff_id is not null) = v_staff and p.points > 0),
  ranked as (
    select c.*, rank() over (order by c.points desc) rk, row_number() over (order by c.points desc, app.talk_author(c.staff_id, c.student_id)) rn,
      (select pv.rk from prev pv where pv.staff_id is not distinct from c.staff_id and pv.student_id is not distinct from c.student_id) prk,
      (c.staff_id is not null and c.staff_id = me.staff_id) or (c.student_id is not null and c.student_id = me.student_id) mine,
      coalesce((select pf.show_in_rankings from public.profile pr join talk.talk_pref pf on pf.uid = pr.id
                 where (c.staff_id is not null and pr.staff_id = c.staff_id) or (c.student_id is not null and pr.student_id = c.student_id) limit 1), true) shown
    from cur c),
  out as (
    select r.*, case when r.mine or r.shown then app.talk_author(r.staff_id, r.student_id) end nm,
      case when not (r.mine or r.shown) then null when r.staff_id is not null then 'Staff'
           else (select cl.name from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
                   join public.section se on se.id = e.section_id join public.class cl on cl.id = se.class_id where e.student_id = r.student_id limit 1) end det
    from ranked r)
  select (select coalesce(jsonb_agg(jsonb_build_object('rank', o.rk, 'name', coalesce(o.nm, 'Hidden'), 'hidden', o.nm is null, 'detail', o.det,
              'points', o.points, 'move', case when o.prk is not null then o.prk - o.rk end, 'me', o.mine) order by o.rn), '[]'::jsonb)
            from out o where o.rn <= 10),
         (select jsonb_build_object('rank', o.rk, 'name', o.nm, 'detail', o.det, 'points', o.points, 'move', case when o.prk is not null then o.prk - o.rk end,
              'to_next', (select min(a.points) from out a where a.points > o.points) - o.points + 1, 'next_rank', o.rk - 1)
            from out o where o.mine limit 1),
         (select count(*)::int from out)
    into v_rows, v_me, v_total;
  return jsonb_build_object('rows', v_rows, 'me', v_me, 'total', v_total, 'from', v_from, 'to', v_to);
end $$;

do $$ declare f text; begin
  foreach f in array array['app.talk_notify_ok(uuid, text, boolean)', 'app.talk_points(bigint, bigint, bigint[], timestamptz, timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.talk_pref_get()', 'public.talk_pref_save(jsonb)', 'public.talk_rankings(bigint, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
