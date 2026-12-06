-- 0815 TALK insights: one jsonb read per screen; the browser draws the charts.
-- * public.talk_insights(room, range): a space's insights for its staff and moderators (doubts waiting, time to first
--   answer, solved, questions per week, top student helpers, when students ask); room null = all spaces, moderators only.
-- * public.talk_my_insights(range): a person's own numbers only (never compared with classmates except their own rank).
-- * talk.talk_nudge + public.talk_nudge(thread): the writer of an unanswered question brings it back to the top, once.
-- range: week (7 days) · month (30 days) · semester (since the current semester began). Changes compare with the period before.
begin;

create table if not exists talk.talk_nudge (
  thread_id bigint primary key references talk.talk_thread(id) on delete cascade,
  at        timestamptz not null default now()
);
alter table talk.talk_nudge enable row level security;
revoke all on talk.talk_nudge from public, anon, authenticated;

-- the window for a range: [from, to] and its length
create or replace function app.talk_window(p_school bigint, p_range text, out w_from timestamptz, out w_len interval, out sem_start date)
language plpgsql stable security definer set search_path = '' as $$
begin
  select sm.starts_on into sem_start from public.semester sm where sm.school_id = p_school and sm.is_current order by sm.starts_on desc limit 1;
  sem_start := coalesce(sem_start, ((now() at time zone 'Asia/Kolkata') - interval '120 days')::date);
  w_len := case p_range when 'week' then interval '7 days' when 'month' then interval '30 days'
                        else greatest(now() - sem_start::timestamptz, interval '7 days') end;
  w_from := now() - w_len;
end $$;

-- hours to the first reply by someone other than the writer
create or replace function app.talk_first_reply_hours(p_thread bigint, p_author uuid, p_created timestamptz) returns numeric
language sql stable security definer set search_path = '' as $$
  select round((extract(epoch from min(r.created_at) - p_created) / 3600)::numeric, 1)
    from talk.talk_reply r where r.thread_id = p_thread and r.author_uid <> p_author and not r.hidden and r.deleted_at is null;
$$;

create or replace function public.talk_insights(p_room bigint, p_range text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; st record; r talk.talk_room; w record; v_school bigint; v_sem_w date; out jsonb;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if me.kind is distinct from 'staff' then raise exception 'Insights for a space are for its staff'; end if;
  if p_room is null then
    if not (me.mod_all or me.mod_campus is not null) then raise exception 'All spaces are for TALK moderators'; end if;
  else
    select * into r from talk.talk_room x where x.id = p_room and x.space_id = me.space_id;
    select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
    if r.id is null or st.state is null or st.state not in ('current', 'past', 'mod') then raise exception 'Insights are for the staff of this space'; end if;
  end if;
  v_school := coalesce(r.school_id, me.mod_campus, me.campus_id);
  select * into w from app.talk_window(v_school, p_range);
  v_sem_w := date_trunc('week', w.sem_start)::date;

  if p_room is not null then
  with _tk_th as materialized (
  select t.id, t.title, t.created_at, t.author_uid, t.author_student, t.author_staff, t.reply_count, t.accepted_reply_id is not null accepted, t.locked, c.name category,
         app.talk_first_reply_hours(t.id, t.author_uid, t.created_at) first_h
    from talk.talk_thread t join talk.talk_category c on c.id = t.category_id
   where t.space_id = me.space_id and not t.hidden and t.deleted_at is null
     and t.created_at >= least(w.w_from - w.w_len, v_sem_w::timestamptz, now() - interval '84 days')
     and case when p_room is null then (me.mod_all or t.author_school = me.mod_campus or exists (select 1 from talk.talk_room x where x.id = t.room_id and x.school_id = me.mod_campus))
              when r.kind = 'campus' then t.room_id is null and (t.author_school = r.school_id
                     or exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = r.school_id))
              else t.room_id = r.id end)
    select jsonb_build_object(
      'tiles', jsonb_build_object(
        'waiting', (select count(*) from _tk_th x where x.reply_count = 0 and not x.locked),
        'waiting_prev', (select count(*) from _tk_th x where x.created_at < w.w_from and (x.first_h is null or x.created_at + make_interval(secs => x.first_h * 3600) > w.w_from)),
        'median', (select percentile_cont(.5) within group (order by x.first_h) from _tk_th x where x.created_at >= w.w_from and x.first_h is not null),
        'median_prev', (select percentile_cont(.5) within group (order by x.first_h) from _tk_th x where x.created_at >= w.w_from - w.w_len and x.created_at < w.w_from and x.first_h is not null),
        'solved', (select round(100.0 * count(*) filter (where x.accepted) / nullif(count(*), 0)) from _tk_th x where x.created_at >= w.w_from),
        'solved_prev', (select round(100.0 * count(*) filter (where x.accepted) / nullif(count(*), 0)) from _tk_th x where x.created_at >= w.w_from - w.w_len and x.created_at < w.w_from),
        'asked', (select count(*) from _tk_th x where x.created_at >= w.w_from),
        'asked_prev', (select count(*) from _tk_th x where x.created_at >= w.w_from - w.w_len and x.created_at < w.w_from)),
      'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'hours', q.h) order by q.h desc), '[]'::jsonb)
                    from (select x.id, x.title, round((extract(epoch from now() - x.created_at) / 3600)::numeric) h from _tk_th x where x.reply_count = 0 and not x.locked order by x.created_at limit 6) q),
      'first_weekly', (select jsonb_agg(jsonb_build_object('week', wk, 'v', (select percentile_cont(.5) within group (order by x.first_h) from _tk_th x
                         where x.first_h is not null and x.created_at >= wk and x.created_at < wk + interval '7 days')) order by wk)
                         from generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') wk),
      'within_day', (select round(100.0 * count(*) filter (where x.first_h <= 24) / nullif(count(*), 0)) from _tk_th x where x.created_at >= w.w_from),
      'per_week', (select jsonb_agg(jsonb_build_object('week', wk, 'n', (select count(*) from _tk_th x where x.created_at >= wk and x.created_at < wk + interval '7 days')) order by wk)
                     from generate_series(v_sem_w::timestamptz, date_trunc('week', now()), interval '1 week') wk),
      'when', (select jsonb_agg(d order by dow) from (select dw dow, (select jsonb_agg((select count(*) from _tk_th x where x.author_student is not null and x.created_at >= v_sem_w
                    and extract(isodow from x.created_at at time zone 'Asia/Kolkata') = dw and extract(hour from x.created_at at time zone 'Asia/Kolkata') = hr) order by hr)
                    from generate_series(0, 23) hr) d from generate_series(1, 7) dw) z),
      'helpers', (public.talk_rankings(p_room, 'students', 'month') -> 'rows'),
      'name', r.name, 'kind', r.kind)
    into out;
  else
  with _tk_th as materialized (
  select t.id, t.title, t.created_at, t.author_uid, t.author_student, t.author_staff, t.reply_count, t.accepted_reply_id is not null accepted, t.locked, c.name category,
         app.talk_first_reply_hours(t.id, t.author_uid, t.created_at) first_h
    from talk.talk_thread t join talk.talk_category c on c.id = t.category_id
   where t.space_id = me.space_id and not t.hidden and t.deleted_at is null
     and t.created_at >= least(w.w_from - w.w_len, v_sem_w::timestamptz, now() - interval '84 days')
     and case when p_room is null then (me.mod_all or t.author_school = me.mod_campus or exists (select 1 from talk.talk_room x where x.id = t.room_id and x.school_id = me.mod_campus))
              when r.kind = 'campus' then t.room_id is null and (t.author_school = r.school_id
                     or exists (select 1 from talk.talk_thread_tag x join talk.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = r.school_id))
              else t.room_id = r.id end)
    select jsonb_build_object(
      'tiles', jsonb_build_object(
        'topics', (select count(*) from _tk_th x where x.created_at >= w.w_from),
        'topics_prev', (select count(*) from _tk_th x where x.created_at >= w.w_from - w.w_len and x.created_at < w.w_from),
        'answered48', (select round(100.0 * count(*) filter (where x.first_h <= 48) / nullif(count(*), 0)) from _tk_th x where x.created_at >= w.w_from and x.created_at < now() - interval '48 hours'),
        'answered48_prev', (select round(100.0 * count(*) filter (where x.first_h <= 48) / nullif(count(*), 0)) from _tk_th x where x.created_at >= w.w_from - w.w_len and x.created_at < w.w_from),
        'unanswered48', (select count(*) from _tk_th x where x.reply_count = 0 and not x.locked and x.created_at < now() - interval '48 hours'),
        'unanswered48_prev', (select count(*) from _tk_th x where x.created_at < w.w_from - interval '48 hours' and (x.first_h is null or x.created_at + make_interval(secs => x.first_h * 3600) > w.w_from)),
        'reports', (select count(*) from talk.talk_flag f join _tk_th x on x.id = f.thread_id where f.resolved_at is null),
        'reports_day', (select count(*) from talk.talk_flag f join _tk_th x on x.id = f.thread_id where f.resolved_at is null and f.created_at > now() - interval '1 day')),
      'per_day', (select jsonb_agg(jsonb_build_object('day', d, 'n',
                     (select count(*) from _tk_th x where (x.created_at at time zone 'Asia/Kolkata')::date = d)
                   + (select count(*) from talk.talk_reply rr join _tk_th x on x.id = rr.thread_id where not rr.hidden and rr.deleted_at is null and (rr.created_at at time zone 'Asia/Kolkata')::date = d)) order by d)
                    from generate_series(((now() at time zone 'Asia/Kolkata') - interval '29 days')::date, (now() at time zone 'Asia/Kolkata')::date, interval '1 day') d),
      'per_week', (select jsonb_agg(jsonb_build_object('week', wk, 'n',
                     (select count(*) from _tk_th x where x.created_at >= wk and x.created_at < wk + interval '7 days')
                   + (select count(*) from talk.talk_reply rr join _tk_th x on x.id = rr.thread_id where not rr.hidden and rr.deleted_at is null and rr.created_at >= wk and rr.created_at < wk + interval '7 days')) order by wk)
                     from generate_series(v_sem_w::timestamptz, date_trunc('week', now()), interval '1 week') wk),
      'busiest', (select coalesce(jsonb_agg(jsonb_build_object('name', q.category, 'n', q.n) order by q.n desc), '[]'::jsonb)
                    from (select x.category, count(*) n from _tk_th x where x.created_at >= now() - interval '30 days' group by x.category order by 2 desc limit 6) q),
      'unanswered_by', (select coalesce(jsonb_agg(jsonb_build_object('name', q.category, 'n', q.n) order by q.n desc), '[]'::jsonb)
                    from (select x.category, count(*) n from _tk_th x where x.reply_count = 0 and not x.locked and x.created_at < now() - interval '48 hours' group by x.category) q),
      'reports_list', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'category', q.category, 'at', q.at) order by q.at), '[]'::jsonb)
                    from (select x.id, x.title, x.category, min(f.created_at) at from talk.talk_flag f join _tk_th x on x.id = f.thread_id
                           where f.resolved_at is null group by x.id, x.title, x.category order by 4 limit 5) q),
      'helpers', (select coalesce(jsonb_agg(jsonb_build_object('name', q.nm, 'n', q.n) order by q.n desc), '[]'::jsonb)
                    from (select case when coalesce((select pf.show_in_rankings from public.profile pr join talk.talk_pref pf on pf.uid = pr.id
                                         where (rr.author_staff is not null and pr.staff_id = rr.author_staff) or (rr.author_student is not null and pr.student_id = rr.author_student) limit 1), true)
                                  then app.talk_author(rr.author_staff, rr.author_student) else 'Hidden' end nm, count(*) n
                            from talk.talk_reply rr join talk.talk_thread t on t.accepted_reply_id = rr.id join _tk_th x on x.id = t.id
                           where rr.created_at > now() - interval '30 days' group by 1 order by 2 desc limit 5) q))
    into out;
  end if;
  return out || jsonb_build_object('range', p_range, 'from', w.w_from, 'semester_start', v_sem_w);
end $$;

create or replace function public.talk_my_insights(p_range text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; w record; v_uid uuid := auth.uid(); v_sem_w date; v_week timestamptz := date_trunc('week', now()); out jsonb; v_ranks jsonb := '[]'::jsonb; x record; rk jsonb;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) or v_uid is null then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into w from app.talk_window(me.campus_id, p_range);
  v_sem_w := date_trunc('week', w.sem_start)::date;
  -- my rank in each of my current spaces (only where I have points)
  for x in select r.id, r.name, r.kind from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, false, null) f join talk.talk_room r on r.id = f.room_id
            where f.state = 'current' order by case r.kind when 'course' then 0 when 'class' then 1 else 2 end, r.name limit 8 loop
    rk := public.talk_rankings(x.id, case when me.kind = 'staff' then 'staff' else 'students' end, 'month');
    if rk -> 'me' is not null and rk -> 'me' <> 'null'::jsonb then
      v_ranks := v_ranks || jsonb_build_array(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'rank', rk -> 'me' -> 'rank', 'of', rk -> 'total', 'points', rk -> 'me' -> 'points'));
    end if;
  end loop;
  with mt as (select t.*, app.talk_first_reply_hours(t.id, t.author_uid, t.created_at) first_h from talk.talk_thread t
               where t.space_id = me.space_id and t.author_uid = v_uid and t.deleted_at is null),
       mr as (select r.* from talk.talk_reply r where r.space_id = me.space_id and r.author_uid = v_uid and r.deleted_at is null),
       likes as (select v.created_at from talk.talk_vote v join mt on mt.id = v.thread_id where v.reply_id is null and v.uid <> v_uid
                 union all select v.created_at from talk.talk_vote v join mr on mr.id = v.reply_id where v.uid <> v_uid),
       posts as (select created_at from mt union all select created_at from mr)
  select jsonb_build_object(
    'me', jsonb_build_object('name', app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end), 'kind', me.kind,
            'campus', (select s.name from public.school s where s.id = me.campus_id)),
    'tiles', jsonb_build_object(
      'asked', (select count(*) from mt where mt.created_at >= w.w_from), 'asked_prev', (select count(*) from mt where mt.created_at >= w.w_from - w.w_len and mt.created_at < w.w_from),
      'answers', (select count(*) from mr where mr.created_at >= w.w_from), 'answers_prev', (select count(*) from mr where mr.created_at >= w.w_from - w.w_len and mr.created_at < w.w_from),
      'solutions', (select count(*) from mr join talk.talk_thread t on t.accepted_reply_id = mr.id where mr.created_at >= w.w_from),
      'solutions_prev', (select count(*) from mr join talk.talk_thread t on t.accepted_reply_id = mr.id where mr.created_at >= w.w_from - w.w_len and mr.created_at < w.w_from),
      'likes', (select count(*) from likes where likes.created_at >= w.w_from), 'likes_prev', (select count(*) from likes where likes.created_at >= w.w_from - w.w_len and likes.created_at < w.w_from),
      'topics_all', (select count(*) from mt), 'replies_all', (select count(*) from mr),
      'solutions_all', (select count(*) from mr join talk.talk_thread t on t.accepted_reply_id = mr.id), 'likes_all', (select count(*) from likes)),
    'first_weekly', (select jsonb_agg(jsonb_build_object('week', wk, 'v', (select percentile_cont(.5) within group (order by mt.first_h) from mt
                       where mt.first_h is not null and mt.created_at >= wk and mt.created_at < wk + interval '7 days')) order by wk)
                       from generate_series(v_week - interval '11 weeks', v_week, interval '1 week') wk),
    'by_space', (select coalesce(jsonb_agg(jsonb_build_object('name', q.nm, 'kind', q.kind, 'n', q.n) order by q.n desc), '[]'::jsonb) from (
                   select coalesce(r.name, c.name) nm, coalesce(r.kind, 'category') kind, count(*) n from mt left join talk.talk_room r on r.id = mt.room_id
                     join talk.talk_category c on c.id = mt.category_id where mt.created_at >= v_sem_w group by 1, 2 order by 3 desc limit 6) q),
    'this_week', (select count(*) from posts where created_at >= v_week), 'last_week', (select count(*) from posts where created_at >= v_week - interval '7 days' and created_at < v_week),
    'weekly12', (select jsonb_agg(jsonb_build_object('week', wk, 'n', (select count(*) from posts where created_at >= wk and created_at < wk + interval '7 days')) order by wk)
                   from generate_series(v_week - interval '11 weeks', v_week, interval '1 week') wk),
    'per_week', (select jsonb_agg(jsonb_build_object('week', wk, 'n', (select count(*) from posts where created_at >= wk and created_at < wk + interval '7 days')) order by wk)
                   from generate_series(v_sem_w::timestamptz, v_week, interval '1 week') wk),
    'unanswered', (select coalesce(jsonb_agg(jsonb_build_object('id', mt.id, 'title', mt.title, 'space', coalesce(r.name, c.name),
                      'hours', round((extract(epoch from now() - mt.created_at) / 3600)::numeric), 'nudged', exists (select 1 from talk.talk_nudge n where n.thread_id = mt.id)) order by mt.created_at), '[]'::jsonb)
                    from mt left join talk.talk_room r on r.id = mt.room_id join talk.talk_category c on c.id = mt.category_id
                   where mt.reply_count = 0 and not mt.locked and not mt.hidden),
    'ranks', v_ranks, 'range', p_range, 'semester_start', v_sem_w)
  into out;
  return out;
end $$;

create or replace function public.talk_nudge(p_thread bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; t talk.talk_thread;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  perform app.talk_gate(p_thread, null, true);
  select * into t from talk.talk_thread x where x.id = p_thread and x.space_id = me.space_id for update;
  if t.id is null or t.author_uid is distinct from auth.uid() then raise exception 'Only the writer can nudge a question'; end if;
  if t.reply_count > 0 or t.locked or t.hidden or t.deleted_at is not null then raise exception 'This question already has an answer or is closed'; end if;
  insert into talk.talk_nudge (thread_id) values (t.id) on conflict do nothing;
  if not found then raise exception 'You nudged this question already'; end if;
  update talk.talk_thread set last_activity_at = now() where id = t.id;
  return true;
end $$;

do $$ declare f text; begin
  foreach f in array array['app.talk_window(bigint, text)', 'app.talk_first_reply_hours(bigint, uuid, timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.talk_insights(bigint, text)', 'public.talk_my_insights(text)', 'public.talk_nudge(bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
