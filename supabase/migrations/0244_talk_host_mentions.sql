-- TALK, finished:
--   1. Its own address: talk<short>.campustwin.org (talksnu, talkiim). Each TALK has a host label, unique across
--      CampusTwin, never a school or university slug or a reserved word; the admin can change it. The site at that
--      address works out, for the signed-in person, which of the TALK's institutions they belong to (talk_host_entry).
--   2. @mentions: a post carries @[sf:<staff id>] / @[st:<student id>] for people of the same TALK only; they are told.
--   3. Unread: a per-person "read up to" for each thread, and a "seen up to" for the whole TALK; a count of unread
--      followed threads for the menu.
--   4. Editing and deleting one's own posts: within the TALK's edit window (24 hours unless changed), never on a locked
--      thread; moderators can always edit. Earlier versions are kept for the moderators. A deleted post keeps its
--      replies and says "This post was deleted by its author".
--   Functions changed here are rebased on their 0243 definitions.
begin;

-- ---------- 1. the address ----------
alter table public.talk_space add column if not exists host_label text;
alter table public.talk_space add column if not exists edit_hours int not null default 24;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'talk_space_host_label_format') then
    alter table public.talk_space add constraint talk_space_host_label_format check (host_label is null or host_label ~ '^[a-z][a-z0-9-]{2,39}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'talk_space_edit_hours_range') then
    alter table public.talk_space add constraint talk_space_edit_hours_range check (edit_hours between 0 and 720);
  end if;
end $$;
create unique index if not exists uq_talk_space_host on public.talk_space (host_label) where host_label is not null;
alter table public.school add column if not exists talk_host text;

-- labels that can never be a TALK address
create or replace function app.talk_host_taken(p_label text, p_space bigint default null) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_label is null or p_label !~ '^[a-z][a-z0-9-]{2,39}$' then 'Use 3 to 40 lowercase letters, digits or hyphens, starting with a letter'
    when p_label ~ '-$' or p_label ~ '--' then 'Use 3 to 40 lowercase letters, digits or hyphens, starting with a letter'
    when p_label = any(array['www', 'console', 'eternity', 'api', 'cdn', 'app', 'apps', 'admin', 'mail', 'email', 'smtp', 'ftp', 'auth', 'login', 'static',
                             'assets', 'media', 'files', 'status', 'help', 'support', 'docs', 'blog', 'talk', 'dev', 'staging', 'test', 'demo', 'portal', 'pay', 'billing'])
      then 'That address is reserved'
    when exists (select 1 from public.school s where lower(s.slug) = p_label) or exists (select 1 from public.university u where lower(u.slug) = p_label)
      then 'That address is an institution''s own site'
    when exists (select 1 from public.talk_space x where x.host_label = p_label and x.id is distinct from p_space)
      then 'Another TALK already uses that address'
  end;
$$;

-- "talk" + the short name in lowercase letters and digits ("talksnu"), made unique with a number if needed
create or replace function app.talk_host_default(p_space bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare sp public.talk_space; v_short text; v_name text; v_base text; v_try text; n int := 1;
begin
  select * into sp from public.talk_space where id = p_space;
  if sp.university_id is not null then select u.short_name, u.name into v_short, v_name from public.university u where u.id = sp.university_id;
  else select s.short_name, s.name into v_short, v_name from public.school s where s.id = sp.school_id; end if;
  v_base := lower(regexp_replace(coalesce(nullif(btrim(v_short), ''), app.talk_initials(v_name), ''), '[^A-Za-z0-9]', '', 'g'));
  if char_length(v_base) < 2 then v_base := 'space' || sp.id; end if;
  v_base := left('talk' || v_base, 36);
  v_try := v_base;
  while app.talk_host_taken(v_try, p_space) is not null and n < 200 loop
    n := n + 1; v_try := v_base || n;
  end loop;
  return v_try;
end $$;

-- a new TALK gets its address straight away (the default needs the row's id, so it is filled just after the insert)
create or replace function app.talk_space_host_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.host_label is null then
    update public.talk_space set host_label = app.talk_host_default(new.id) where id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists talk_space_host_after on public.talk_space;
create trigger talk_space_host_after after insert on public.talk_space for each row execute function app.talk_space_host_after();

-- an institution's site address can never take a TALK's address
create or replace function app.slug_not_talk_host() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.slug is not null and exists (select 1 from public.talk_space x where x.host_label = lower(new.slug)) then
    raise exception 'That address is used by a TALK forum';
  end if;
  return new;
end $$;
drop trigger if exists school_slug_not_talk_host on public.school;
create trigger school_slug_not_talk_host before insert or update of slug on public.school for each row execute function app.slug_not_talk_host();
drop trigger if exists university_slug_not_talk_host on public.university;
create trigger university_slug_not_talk_host before insert or update of slug on public.university for each row execute function app.slug_not_talk_host();

-- the TALK name and address kept on each institution row, so the menu shows them with no extra trip (rebased on 0243)
create or replace function app.talk_sync(p_space bigint) returns void
language sql security definer set search_path = '' as $$
  update public.school sc set talk_name = sp.name, talk_host = sp.host_label
  from public.talk_space sp
  where sp.id = p_space and (sc.id = sp.school_id or (sp.university_id is not null and sc.university_id = sp.university_id));
$$;

-- the institutions a TALK belongs to (a college, or every campus of a university)
create or replace function app.talk_space_schools(p_space bigint) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s.id from public.talk_space sp join public.school s on s.id = sp.school_id or (sp.university_id is not null and s.university_id = sp.university_id)
  where sp.id = p_space;
$$;

do $$ declare r record; begin
  for r in select id from public.talk_space where host_label is null order by id loop
    update public.talk_space set host_label = app.talk_host_default(r.id) where id = r.id;
  end loop;
  for r in select id from public.talk_space order by id loop perform app.talk_sync(r.id); end loop;
end $$;

-- Every TALK address, for the website to recognise them (they are public names, like the institutions' own addresses).
create or replace function public.talk_hosts() returns setof text
language sql stable security definer set search_path = '' as $$
  select host_label from public.talk_space where host_label is not null;
$$;

-- What the TALK site at an address needs: the forum's name and colour (shown on its sign-in page), and for the
-- signed-in person which of its institutions they take part from. Never any posts.
create or replace function public.talk_host_entry(p_label text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare sp public.talk_space; v_uid uuid := auth.uid(); p public.profile; v_slug text; v_base jsonb;
begin
  select * into sp from public.talk_space x where x.host_label = lower(btrim(coalesce(p_label, '')));
  if sp.id is null then return jsonb_build_object('exists', false); end if;
  v_base := jsonb_build_object('exists', true, 'name', sp.name, 'color', sp.color, 'description', sp.description, 'university', sp.university_id is not null,
                               'host', sp.host_label);
  if v_uid is null then return v_base || jsonb_build_object('signed_in', false, 'member', false); end if;
  select * into p from public.profile x where x.id = v_uid;
  -- a student's or staff member's own institution among the TALK's institutions (their home campus first)
  select s.slug into v_slug from public.person_membership m join public.school s on s.id = m.school_id
   where m.user_id = v_uid and m.role::text in ('staff', 'student') and s.id in (select app.talk_space_schools(sp.id))
   order by (s.id = coalesce(p.active_campus_id, p.school_id)) desc, (m.role::text = 'staff') desc, s.id
   limit 1;
  -- a university's central admins act from the campus they have chosen
  if v_slug is null and p.university_id is not null and p.university_id = sp.university_id then
    select s.slug into v_slug from public.school s where s.university_id = sp.university_id
     order by (s.id = coalesce(p.active_campus_id, p.school_id)) desc, s.id limit 1;
  end if;
  if v_slug is null then
    return v_base || jsonb_build_object('signed_in', true, 'member', false, 'reason', 'You''re not a member of ' || sp.name || '.');
  end if;
  return v_base || jsonb_build_object('signed_in', true, 'member', true, 'school', v_slug);
end $$;

-- ---------- 2/3/4. tables ----------
alter table public.talk_thread add column if not exists edited_at timestamptz;
alter table public.talk_thread add column if not exists deleted_at timestamptz;
alter table public.talk_reply add column if not exists edited_at timestamptz;
alter table public.talk_reply add column if not exists deleted_at timestamptz;

create table if not exists public.talk_post_edit (
  id         bigint generated always as identity primary key,
  space_id   bigint not null references public.talk_space(id) on delete cascade,
  thread_id  bigint not null references public.talk_thread(id) on delete cascade,
  reply_id   bigint references public.talk_reply(id) on delete cascade,
  kind       text not null check (kind in ('edit', 'delete')),
  title      text,
  body       text not null,
  by_uid     uuid not null default auth.uid(),
  at         timestamptz not null default now()
);
create index if not exists idx_talk_post_edit_post on public.talk_post_edit (thread_id, reply_id, at);

create table if not exists public.talk_mention (
  thread_id  bigint not null references public.talk_thread(id) on delete cascade,
  reply_id   bigint references public.talk_reply(id) on delete cascade,
  staff_id   bigint references public.staff(id) on delete cascade,
  student_id bigint references public.student(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(staff_id, student_id) = 1)
);
create unique index if not exists uq_talk_mention on public.talk_mention (thread_id, coalesce(reply_id, 0), coalesce(staff_id, 0), coalesce(student_id, 0));

create table if not exists public.talk_read (
  uid       uuid not null,
  thread_id bigint not null references public.talk_thread(id) on delete cascade,
  read_at   timestamptz not null default now(),
  primary key (uid, thread_id)
);
create table if not exists public.talk_seen (
  uid      uuid not null,
  space_id bigint not null references public.talk_space(id) on delete cascade,
  seen_at  timestamptz not null default now(),
  primary key (uid, space_id)
);
create index if not exists idx_talk_watch_uid on public.talk_watch (uid);

do $$ declare t text; begin
  foreach t in array array['talk_post_edit', 'talk_mention', 'talk_read', 'talk_seen'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('talk_mention', 'TALK: someone mentioned me', false, '{}', 68)
on conflict (key) do nothing;

-- ---------- mentions ----------
-- the people a post mentions, each checked to be a current member of this TALK; anyone else refuses the post
create or replace function app.talk_mentions_of(p_space bigint, p_body text)
returns table (staff_id bigint, student_id bigint)
language plpgsql stable security definer set search_path = '' as $$
declare m text[]; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  for m in select regexp_matches(coalesce(p_body, ''), '@\[(sf|st):([0-9]{1,12})\]', 'g') loop
    if m[1] = 'sf' then
      if not exists (select 1 from public.staff s where s.id = m[2]::bigint and s.school_id in (select app.talk_space_schools(p_space))
                     and (s.left_on is null or s.left_on > v_today)) then
        raise exception 'You can only mention people in this TALK';
      end if;
      staff_id := m[2]::bigint; student_id := null; return next;
    else
      if not exists (select 1 from public.student s where s.id = m[2]::bigint and s.school_id in (select app.talk_space_schools(p_space))
                     and coalesce(s.status, 'active') = 'active') then
        raise exception 'You can only mention people in this TALK';
      end if;
      staff_id := null; student_id := m[2]::bigint; return next;
    end if;
  end loop;
end $$;

-- record the mentions of a post and tell the people newly mentioned (at most 20 per post)
create or replace function app.talk_record_mentions(p_space bigint, p_thread bigint, p_reply bigint, p_body text, p_title text, p_by text) returns void
language plpgsql security definer set search_path = '' as $$
declare x record; v_space text; v_school bigint; n int := 0; v_me_staff bigint := app.my_staff_id(); v_me_stu bigint := app.me_student();
begin
  select name into v_space from public.talk_space where id = p_space;
  for x in select distinct m.staff_id, m.student_id from app.talk_mentions_of(p_space, p_body) m loop
    n := n + 1;
    if n > 20 then raise exception 'Mention at most 20 people in a post'; end if;
    insert into public.talk_mention (thread_id, reply_id, staff_id, student_id) values (p_thread, p_reply, x.staff_id, x.student_id) on conflict do nothing;
    if found and not ((x.staff_id is not null and x.staff_id = v_me_staff) or (x.student_id is not null and x.student_id = v_me_stu)) then
      if x.staff_id is not null then select s.school_id into v_school from public.staff s where s.id = x.staff_id;
      else select s.school_id into v_school from public.student s where s.id = x.student_id; end if;
      perform public.notify_safe(v_school, 'talk_mention', 'talk_mention:' || p_thread || ':' || coalesce(p_reply, 0) || ':' || coalesce(x.staff_id, 0) || ':' || coalesce(x.student_id, 0),
        null, x.staff_id, x.student_id, jsonb_build_object('title', p_title, 'name', p_by, 'space', v_space),
        '{name} mentioned you in {space}', '{name} mentioned you in "{title}".', '/dashboard/talk/' || p_thread);
    end if;
  end loop;
  -- a mention taken out on an edit is forgotten
  delete from public.talk_mention tm where tm.thread_id = p_thread and tm.reply_id is not distinct from p_reply
    and not exists (select 1 from app.talk_mentions_of(p_space, p_body) m where m.staff_id is not distinct from tm.staff_id and m.student_id is not distinct from tm.student_id);
end $$;

-- people of this TALK to mention, by name (at most 8)
create or replace function public.talk_mention_search(p_q text)
returns table (key text, name text, role text, campus text)
language plpgsql stable security definer set search_path = '' as $$
declare me record; v_q text := btrim(coalesce(p_q, '')); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if char_length(v_q) < 2 then return; end if;
  return query
  select z.key, z.name, z.role, z.campus from (
    (select 'sf:' || s.id as key, s.full_name as name, 'Staff'::text as role, case when me.is_uni then sc.name end as campus
       from public.staff s join public.school sc on sc.id = s.school_id
      where s.school_id in (select app.talk_space_schools(me.space_id)) and (s.left_on is null or s.left_on > v_today) and s.full_name ilike v_q || '%'
      order by s.full_name limit 8)
    union all
    (select 'st:' || s.id, s.full_name, 'Student', case when me.is_uni then sc.name end
       from public.student s join public.school sc on sc.id = s.school_id
      where s.school_id in (select app.talk_space_schools(me.space_id)) and coalesce(s.status, 'active') = 'active' and s.full_name ilike v_q || '%'
      order by s.full_name limit 8)) z
  order by z.name limit 8;
end $$;

-- names for the mentions in some posts (only people of this TALK)
create or replace function app.talk_people_map(p_space bigint, p_text text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(k.key, k.name), '{}'::jsonb) from (
    select distinct on (x.m[1], x.m[2]) x.m[1] || ':' || x.m[2] as key,
      case when x.m[1] = 'sf' then (select s.full_name from public.staff s where s.id = x.m[2]::bigint and s.school_id in (select app.talk_space_schools(p_space)))
           else (select s.full_name from public.student s where s.id = x.m[2]::bigint and s.school_id in (select app.talk_space_schools(p_space))) end as name
    from regexp_matches(coalesce(p_text, ''), '@\[(sf|st):([0-9]{1,12})\]', 'g') as x(m)
  ) k where k.name is not null;
$$;

-- ---------- home (rebased on 0243): + the address, edit window; the first visit marks everything before it as seen ----------
create or replace function public.talk_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_space bigint; me record; sp public.talk_space; v_read boolean;
begin
  v_space := app.talk_ensure(public.current_school_id());
  if v_space is null then raise exception 'TALK is for colleges and universities'; end if;
  select * into me from app.talk_me() limit 1;
  select * into sp from public.talk_space x where x.id = v_space;
  v_read := coalesce(me.can_read, false);
  if v_read and auth.uid() is not null then
    insert into public.talk_seen (uid, space_id, seen_at) values (auth.uid(), v_space, now()) on conflict do nothing;
  end if;
  return jsonb_build_object(
    'space', jsonb_build_object('id', sp.id, 'name', sp.name, 'description', sp.description, 'color', sp.color, 'university', sp.university_id is not null,
      'host', sp.host_label, 'edit_hours', sp.edit_hours),
    'me', jsonb_build_object('allowed', v_read, 'reason', coalesce(me.reason, 'TALK is for the students and staff of this institution.'), 'kind', me.kind,
      'can_post', coalesce(me.can_post, false), 'moderator', coalesce(me.mod_all, false) or me.mod_campus is not null, 'admin', coalesce(me.is_admin, false),
      'campus_id', me.campus_id),
    'categories', case when v_read then (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'staff_only', c.staff_only, 'answers', c.answers,
        'threads', (select count(*) from public.talk_thread t where t.category_id = c.id and not t.hidden and (t.deleted_at is null or t.reply_count > 0))) order by c.sort, c.name), '[]'::jsonb)
      from public.talk_category c where c.space_id = v_space and not c.archived) else '[]'::jsonb end,
    'campuses', case when v_read and sp.university_id is not null then (select coalesce(jsonb_agg(jsonb_build_object('id', g.campus_id, 'tag_id', g.id, 'name', g.name,
        'mine', g.campus_id = me.campus_id) order by g.name), '[]'::jsonb) from public.talk_tag g where g.space_id = v_space and g.campus_id is not null) else '[]'::jsonb end,
    'tags', case when v_read then (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name, 'n', z.n) order by z.n desc, z.name), '[]'::jsonb) from (
        select g.id, g.name, count(*) n from public.talk_tag g join public.talk_thread_tag x on x.tag_id = g.id join public.talk_thread t on t.id = x.thread_id
        where g.space_id = v_space and g.campus_id is null and not t.hidden and t.deleted_at is null and t.created_at > now() - interval '120 days'
        group by g.id, g.name order by count(*) desc limit 20) z) else '[]'::jsonb end);
end $$;

-- ---------- the list (rebased on 0243): + unread, edited, deleted ----------
drop function if exists public.talk_threads(bigint, bigint, bigint, text, text, int, text);
create or replace function public.talk_threads(p_category bigint default null, p_tag bigint default null, p_campus bigint default null, p_sort text default 'latest',
                                               p_q text default null, p_offset int default 0, p_filter text default null)
returns table (id bigint, title text, snippet text, category_id bigint, category text, author text, author_role text, author_campus text, tags jsonb,
               pinned boolean, locked boolean, hidden boolean, reply_count int, upvotes int, accepted boolean, mine boolean, voted boolean, flags int,
               last_activity_at timestamptz, created_at timestamptz, unread boolean, edited boolean, deleted boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me record; v_uid uuid := auth.uid(); v_tsq tsquery; v_sort text := coalesce(p_sort, 'latest'); v_mod boolean; v_seen timestamptz;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  v_mod := me.mod_all or me.mod_campus is not null;
  select s.seen_at into v_seen from public.talk_seen s where s.uid = v_uid and s.space_id = me.space_id;
  v_seen := coalesce(v_seen, now());
  if coalesce(btrim(p_q), '') <> '' then v_tsq := websearch_to_tsquery('simple'::regconfig, left(p_q, 200)); end if;
  return query
  select t.id, t.title, case when t.deleted_at is not null then 'This post was deleted by its author.' else left(regexp_replace(regexp_replace(t.body, '@\[(sf|st):[0-9]+\]', '@', 'g'), '\s+', ' ', 'g'), 180) end,
    t.category_id, c.name,
    app.talk_author(t.author_staff, t.author_student), app.talk_role(t.author_staff, t.author_student),
    case when me.is_uni then (select g.name from public.talk_tag g where g.space_id = t.space_id and g.campus_id = t.author_school) end,
    app.talk_tags(t.id), t.pinned, t.locked, t.hidden, t.reply_count, t.upvotes, t.accepted_reply_id is not null, t.author_uid = v_uid,
    exists (select 1 from public.talk_vote v where v.uid = v_uid and v.thread_id = t.id),
    case when v_mod then (select count(*)::int from public.talk_flag f where f.thread_id = t.id and f.resolved_at is null) else 0 end,
    t.last_activity_at, t.created_at,
    t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), v_seen),
    t.edited_at is not null, t.deleted_at is not null
  from public.talk_thread t join public.talk_category c on c.id = t.category_id
  left join public.talk_read rd on rd.uid = v_uid and rd.thread_id = t.id
  where t.space_id = me.space_id
    and (t.deleted_at is null or t.reply_count > 0)
    and (not t.hidden or t.author_uid = v_uid or (v_mod and app.talk_mod_of(t.id, me.mod_all, me.mod_campus)))
    and (p_category is null or t.category_id = p_category)
    and (p_tag is null or exists (select 1 from public.talk_thread_tag x where x.thread_id = t.id and x.tag_id = p_tag))
    and (p_campus is null
         or exists (select 1 from public.talk_thread_tag x join public.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = p_campus)
         or (t.author_school = p_campus and not exists (select 1 from public.talk_thread_tag x join public.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id is not null)))
    and (v_tsq is null or t.search @@ v_tsq)
    and (v_sort <> 'unanswered' or (t.reply_count = 0 and not t.locked))
    and case coalesce(p_filter, '')
          when 'mine' then t.author_uid = v_uid
          when 'following' then exists (select 1 from public.talk_watch w where w.thread_id = t.id and w.uid = v_uid)
          when 'unread' then t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), v_seen)
          when 'reported' then v_mod and exists (select 1 from public.talk_flag f where f.thread_id = t.id and f.resolved_at is null) and app.talk_mod_of(t.id, me.mod_all, me.mod_campus)
          else true end
  order by case when v_tsq is not null then ts_rank(t.search, v_tsq) end desc nulls last,
    case when v_sort = 'latest' and v_tsq is null then t.pinned end desc nulls last,
    case when v_sort = 'top' then t.upvotes end desc nulls last,
    case when v_sort = 'top' then t.reply_count end desc nulls last,
    t.last_activity_at desc, t.id desc
  offset greatest(coalesce(p_offset, 0), 0) limit 25;
end $$;

-- ---------- one thread (rebased on 0243): + edited / deleted, may edit / delete, names for mentions ----------
create or replace function public.talk_thread_view(p_thread bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; t public.talk_thread; c public.talk_category; v_uid uuid := auth.uid(); v_mod boolean; v_hours int; v_text text;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into t from public.talk_thread x where x.id = p_thread and x.space_id = me.space_id;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  v_mod := app.talk_mod_of(t.id, me.mod_all, me.mod_campus);
  if t.hidden and not v_mod and t.author_uid <> v_uid then raise exception 'A moderator hid this thread'; end if;
  select * into c from public.talk_category x where x.id = t.category_id;
  select x.edit_hours into v_hours from public.talk_space x where x.id = t.space_id;
  select t.body || ' ' || coalesce(string_agg(r.body, ' '), '') into v_text from public.talk_reply r where r.thread_id = t.id and r.deleted_at is null;
  return jsonb_build_object(
    'id', t.id, 'title', t.title, 'body', case when t.deleted_at is not null then '' else t.body end, 'category_id', t.category_id, 'category', c.name, 'answers', c.answers,
    'author', app.talk_author(t.author_staff, t.author_student), 'author_role', app.talk_role(t.author_staff, t.author_student),
    'author_campus', case when me.is_uni then (select g.name from public.talk_tag g where g.space_id = t.space_id and g.campus_id = t.author_school) end,
    'mine', t.author_uid = v_uid, 'tags', app.talk_tags(t.id), 'pinned', t.pinned, 'locked', t.locked, 'hidden', t.hidden,
    'hidden_reason', case when v_mod or t.author_uid = v_uid then t.hidden_reason end,
    'upvotes', t.upvotes, 'voted', exists (select 1 from public.talk_vote v where v.uid = v_uid and v.thread_id = t.id),
    'accepted_reply_id', t.accepted_reply_id, 'created_at', t.created_at, 'last_activity_at', t.last_activity_at,
    'edited_at', t.edited_at, 'deleted', t.deleted_at is not null,
    'can_edit', t.deleted_at is null and (v_mod or (t.author_uid = v_uid and not t.locked and now() - t.created_at <= make_interval(hours => v_hours))),
    'can_delete', t.deleted_at is null and t.author_uid = v_uid,
    'has_history', v_mod and exists (select 1 from public.talk_post_edit e where e.thread_id = t.id),
    'following', exists (select 1 from public.talk_watch w where w.thread_id = t.id and w.uid = v_uid),
    'can_moderate', v_mod, 'can_accept', c.answers and (t.author_uid = v_uid or v_mod),
    'can_reply', coalesce(me.can_post, false) and not t.locked and not t.hidden and t.deleted_at is null, 'can_vote', coalesce(me.can_post, false),
    'edit_hours', v_hours,
    'people', app.talk_people_map(t.space_id, v_text),
    'flags', case when v_mod then (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'reply_id', f.reply_id, 'reason', f.reason, 'at', f.created_at) order by f.created_at), '[]'::jsonb)
                                   from public.talk_flag f where f.thread_id = t.id and f.resolved_at is null) else '[]'::jsonb end,
    'replies', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'body', case when r.deleted_at is not null then '' else r.body end, 'author', app.talk_author(r.author_staff, r.author_student),
        'author_role', app.talk_role(r.author_staff, r.author_student),
        'author_campus', case when me.is_uni then (select g.name from public.talk_tag g where g.space_id = r.space_id and g.campus_id = r.author_school) end,
        'mine', r.author_uid = v_uid, 'hidden', r.hidden, 'hidden_reason', case when v_mod or r.author_uid = v_uid then r.hidden_reason end,
        'upvotes', r.upvotes, 'voted', exists (select 1 from public.talk_vote v where v.uid = v_uid and v.reply_id = r.id),
        'accepted', r.id = t.accepted_reply_id, 'created_at', r.created_at, 'edited_at', r.edited_at, 'deleted', r.deleted_at is not null,
        'can_edit', r.deleted_at is null and (v_mod or (r.author_uid = v_uid and not t.locked and now() - r.created_at <= make_interval(hours => v_hours))),
        'can_delete', r.deleted_at is null and r.author_uid = v_uid,
        'has_history', v_mod and exists (select 1 from public.talk_post_edit e where e.reply_id = r.id))
        order by (r.id = t.accepted_reply_id) desc, r.created_at), '[]'::jsonb)
      from (select * from public.talk_reply r0 where r0.thread_id = t.id and (not r0.hidden or v_mod or r0.author_uid = v_uid) order by r0.created_at limit 300) r));
end $$;

-- ---------- writing (rebased on 0243): + mentions ----------
create or replace function public.talk_post_thread(p_category bigint, p_title text, p_body text, p_tags text[] default '{}', p_campuses bigint[] default '{}')
returns bigint language plpgsql security definer set search_path = '' as $$
declare me record; c public.talk_category; v_id bigint; v_names text[] := app.talk_tag_names(p_tags);
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into c from public.talk_category x where x.id = p_category and x.space_id = me.space_id and not x.archived;
  if c.id is null then raise exception 'Choose a category'; end if;
  if c.staff_only and me.kind <> 'staff' and not (me.mod_all or me.mod_campus is not null) then raise exception '% is for posts from staff and moderators', c.name; end if;
  if char_length(coalesce(btrim(p_title), '')) < 3 then raise exception 'Give the thread a title that says what it is about'; end if;
  if char_length(coalesce(btrim(p_body), '')) < 1 then raise exception 'Write the post'; end if;
  if (select count(*) from public.talk_thread x where x.author_uid = auth.uid() and x.created_at > now() - interval '1 day') >= 20 then
    raise exception 'That is enough new threads for today';
  end if;
  perform 1 from app.talk_mentions_of(me.space_id, p_body);   -- only people of this TALK
  insert into public.talk_thread (space_id, category_id, author_school, author_student, author_staff, title, body)
  values (me.space_id, c.id, me.campus_id, case when me.staff_id is null then me.student_id end, me.staff_id, left(btrim(p_title), 160), left(btrim(p_body), 10000))
  returning id into v_id;
  perform app.talk_set_tags(v_id, me.space_id, v_names, coalesce(p_campuses, '{}'));
  perform app.talk_follow(v_id, me.campus_id, me.staff_id, me.student_id);
  perform app.talk_record_mentions(me.space_id, v_id, null, left(btrim(p_body), 10000), left(btrim(p_title), 160),
    app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end));
  insert into public.talk_read (uid, thread_id, read_at) values (auth.uid(), v_id, now()) on conflict (uid, thread_id) do update set read_at = excluded.read_at;
  return v_id;
end $$;

create or replace function public.talk_post_reply(p_thread bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me record; t public.talk_thread; v_id bigint; v_name text; v_space text; w record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into t from public.talk_thread x where x.id = p_thread and x.space_id = me.space_id for update;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  if t.locked then raise exception 'This thread is locked'; end if;
  if t.hidden then raise exception 'A moderator hid this thread'; end if;
  if t.deleted_at is not null then raise exception 'This thread was deleted by its author'; end if;
  if char_length(coalesce(btrim(p_body), '')) < 1 then raise exception 'Write the reply'; end if;
  if (select count(*) from public.talk_reply x where x.author_uid = auth.uid() and x.created_at > now() - interval '1 day') >= 200 then
    raise exception 'That is enough replies for today';
  end if;
  perform 1 from app.talk_mentions_of(me.space_id, p_body);   -- only people of this TALK
  insert into public.talk_reply (space_id, thread_id, author_school, author_student, author_staff, body)
  values (t.space_id, t.id, me.campus_id, case when me.staff_id is null then me.student_id end, me.staff_id, left(btrim(p_body), 10000))
  returning id into v_id;
  update public.talk_thread set reply_count = reply_count + 1, last_activity_at = now() where id = t.id;
  perform app.talk_follow(t.id, me.campus_id, me.staff_id, me.student_id);
  v_name := app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end);
  perform app.talk_record_mentions(t.space_id, t.id, v_id, left(btrim(p_body), 10000), t.title, v_name);
  insert into public.talk_read (uid, thread_id, read_at) values (auth.uid(), t.id, now()) on conflict (uid, thread_id) do update set read_at = excluded.read_at;
  select x.name into v_space from public.talk_space x where x.id = t.space_id;
  for w in select * from public.talk_watch x where x.thread_id = t.id and x.uid <> auth.uid() order by x.created_at limit 300 loop
    perform public.notify_safe(w.school_id, 'talk_reply', 'talk_reply:' || v_id || ':' || w.uid, null, w.staff_id, w.student_id,
      jsonb_build_object('title', t.title, 'name', v_name, 'space', v_space), 'New reply in {space}', '{name} replied to "{title}".', '/dashboard/talk/' || t.id);
  end loop;
  return v_id;
end $$;

-- upvote (rebased on 0243): not a deleted post
create or replace function public.talk_vote(p_thread bigint, p_reply bigint default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread; v_author uuid; v_gone timestamptz; n int;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_reply is not null then
    select r.thread_id, r.author_uid, r.deleted_at into v_thread, v_author, v_gone from public.talk_reply r where r.id = p_reply and r.space_id = me.space_id;
  else
    select t.author_uid, t.deleted_at into v_author, v_gone from public.talk_thread t where t.id = p_thread and t.space_id = me.space_id;
  end if;
  if v_author is null then raise exception 'Unknown post'; end if;
  if v_gone is not null then raise exception 'This post was deleted by its author'; end if;
  if v_author = auth.uid() then raise exception 'You cannot upvote your own post'; end if;
  if p_reply is null then
    delete from public.talk_vote where uid = auth.uid() and thread_id = v_thread;
    get diagnostics n = row_count;
    if n = 0 then insert into public.talk_vote (thread_id) values (v_thread); end if;
    update public.talk_thread set upvotes = (select count(*) from public.talk_vote v where v.thread_id = v_thread) where id = v_thread;
  else
    delete from public.talk_vote where uid = auth.uid() and reply_id = p_reply;
    get diagnostics n = row_count;
    if n = 0 then insert into public.talk_vote (reply_id) values (p_reply); end if;
    update public.talk_reply set upvotes = (select count(*) from public.talk_vote v where v.reply_id = p_reply) where id = p_reply;
  end if;
  return n = 0;
end $$;

-- ---------- edit and delete ----------
-- edit a thread (title and text) or a reply (text): its writer within the edit window and not on a locked thread;
-- a moderator always. The version before is kept for the moderators.
create or replace function public.talk_edit(p_thread bigint, p_reply bigint, p_title text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; t public.talk_thread; r public.talk_reply; v_mod boolean; v_hours int; v_body text := left(btrim(coalesce(p_body, '')), 10000);
  v_title text := left(btrim(coalesce(p_title, '')), 160); v_name text;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_reply is not null then
    select * into r from public.talk_reply x where x.id = p_reply and x.space_id = me.space_id for update;
    if r.id is null then raise exception 'Unknown reply'; end if;
    select * into t from public.talk_thread x where x.id = r.thread_id;
  else
    select * into t from public.talk_thread x where x.id = p_thread and x.space_id = me.space_id for update;
  end if;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  v_mod := app.talk_mod_of(t.id, me.mod_all, me.mod_campus);
  select x.edit_hours into v_hours from public.talk_space x where x.id = t.space_id;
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
    insert into public.talk_post_edit (space_id, thread_id, reply_id, kind, body) values (t.space_id, t.id, r.id, 'edit', r.body);
    update public.talk_reply set body = v_body, edited_at = now() where id = r.id;
    perform app.talk_record_mentions(t.space_id, t.id, r.id, v_body, t.title, v_name);
  else
    if t.body = v_body and t.title = v_title then return; end if;
    insert into public.talk_post_edit (space_id, thread_id, reply_id, kind, title, body) values (t.space_id, t.id, null, 'edit', t.title, t.body);
    update public.talk_thread set title = v_title, body = v_body, edited_at = now() where id = t.id;
    perform app.talk_record_mentions(t.space_id, t.id, null, v_body, v_title, v_name);
  end if;
end $$;

-- delete one's own post: it says "This post was deleted by its author"; a thread keeps its replies; the text is kept
-- for the moderators only
create or replace function public.talk_delete(p_thread bigint, p_reply bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; t public.talk_thread; r public.talk_reply;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_reply is not null then
    select * into r from public.talk_reply x where x.id = p_reply and x.space_id = me.space_id for update;
    if r.id is null then raise exception 'Unknown reply'; end if;
    if r.author_uid <> auth.uid() then raise exception 'Only the writer can delete a post (moderators hide it instead)'; end if;
    if r.deleted_at is not null then return; end if;
    insert into public.talk_post_edit (space_id, thread_id, reply_id, kind, body) values (r.space_id, r.thread_id, r.id, 'delete', r.body);
    update public.talk_reply set body = 'This post was deleted by its author.', deleted_at = now() where id = r.id;
    update public.talk_thread set accepted_reply_id = null where id = r.thread_id and accepted_reply_id = r.id;
    delete from public.talk_mention where reply_id = r.id;
  else
    select * into t from public.talk_thread x where x.id = p_thread and x.space_id = me.space_id for update;
    if t.id is null then raise exception 'This thread is not in your TALK'; end if;
    if t.author_uid <> auth.uid() then raise exception 'Only the writer can delete a post (moderators hide it instead)'; end if;
    if t.deleted_at is not null then return; end if;
    insert into public.talk_post_edit (space_id, thread_id, reply_id, kind, title, body) values (t.space_id, t.id, null, 'delete', t.title, t.body);
    update public.talk_thread set title = 'Deleted thread', body = 'This post was deleted by its author.', deleted_at = now() where id = t.id;
    delete from public.talk_thread_tag where thread_id = t.id;
    delete from public.talk_mention where thread_id = t.id and reply_id is null;
  end if;
end $$;

-- earlier versions of a post, for its moderators
create or replace function public.talk_post_history(p_thread bigint, p_reply bigint default null)
returns table (kind text, title text, body text, by_name text, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread;
begin
  select * into me from app.talk_me() limit 1;
  if p_reply is not null then select r.thread_id into v_thread from public.talk_reply r where r.id = p_reply and r.space_id = me.space_id; end if;
  if v_thread is null or not exists (select 1 from public.talk_thread t where t.id = v_thread and t.space_id = me.space_id)
     or not coalesce(app.talk_mod_of(v_thread, me.mod_all, me.mod_campus), false) then
    raise exception 'Only TALK moderators see earlier versions';
  end if;
  return query
  select e.kind, e.title, e.body,
    coalesce((select app.talk_author(m.staff_id, m.student_id) from public.person_membership m join public.school s on s.id = m.school_id
               where m.user_id = e.by_uid and m.role::text in ('staff', 'student') and s.id in (select app.talk_space_schools(me.space_id)) order by m.role limit 1), 'Someone'),
    e.at
  from public.talk_post_edit e
  where e.thread_id = v_thread and e.reply_id is not distinct from p_reply
  order by e.at desc limit 50;
end $$;

-- ---------- unread ----------
create or replace function public.talk_mark_read(p_thread bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then return; end if;
  if not exists (select 1 from public.talk_thread t where t.id = p_thread and t.space_id = me.space_id) then return; end if;
  insert into public.talk_read (uid, thread_id, read_at) values (auth.uid(), p_thread, now())
  on conflict (uid, thread_id) do update set read_at = excluded.read_at;
end $$;

create or replace function public.talk_mark_all_read() returns void
language plpgsql security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then return; end if;
  insert into public.talk_seen (uid, space_id, seen_at) values (auth.uid(), me.space_id, now())
  on conflict (uid, space_id) do update set seen_at = excluded.seen_at;
  delete from public.talk_read r using public.talk_thread t where r.uid = auth.uid() and t.id = r.thread_id and t.space_id = me.space_id;
end $$;

-- threads the person follows with something new since they last read them (for the menu)
create or replace function public.talk_unread_count() returns int
language plpgsql stable security definer set search_path = '' as $$
declare me record; v_uid uuid := auth.uid(); v_seen timestamptz; n int;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then return 0; end if;
  select s.seen_at into v_seen from public.talk_seen s where s.uid = v_uid and s.space_id = me.space_id;
  select count(*)::int into n
  from public.talk_watch w join public.talk_thread t on t.id = w.thread_id
  left join public.talk_read rd on rd.uid = v_uid and rd.thread_id = t.id
  where w.uid = v_uid and t.space_id = me.space_id and not t.hidden
    and t.last_activity_at > greatest(coalesce(rd.read_at, '-infinity'::timestamptz), coalesce(v_seen, '-infinity'::timestamptz));
  return coalesce(n, 0);
end $$;

-- ---------- settings (rebased on 0243): + the address and the edit window ----------
create or replace function public.talk_settings() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; sp public.talk_space; v_default text;
begin
  perform app.talk_admin();
  select * into me from app.talk_me() limit 1;
  select * into sp from public.talk_space x where x.id = me.space_id;
  if sp.university_id is not null then select app.talk_default_name(u.short_name, u.name) into v_default from public.university u where u.id = sp.university_id;
  else select app.talk_default_name(s.short_name, s.name) into v_default from public.school s where s.id = sp.school_id; end if;
  return jsonb_build_object(
    'space', jsonb_build_object('id', sp.id, 'name', sp.name, 'description', sp.description, 'color', sp.color, 'students_on', sp.students_on, 'staff_on', sp.staff_on,
      'university', sp.university_id is not null, 'default_name', v_default, 'host', sp.host_label, 'edit_hours', sp.edit_hours),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'sort', c.sort, 'staff_only', c.staff_only, 'answers', c.answers, 'archived', c.archived,
        'threads', (select count(*) from public.talk_thread t where t.category_id = c.id)) order by c.archived, c.sort, c.name), '[]'::jsonb)
      from public.talk_category c where c.space_id = sp.id),
    'campuses', (select coalesce(jsonb_agg(jsonb_build_object('id', g.campus_id, 'name', g.name) order by g.name), '[]'::jsonb)
      from public.talk_tag g where g.space_id = sp.id and g.campus_id is not null),
    'moderators', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', case when m.staff_id is not null then 'staff' else 'student' end,
        'person_id', coalesce(m.staff_id, m.student_id), 'name', app.talk_author(m.staff_id, m.student_id),
        'home', (select s.name from public.school s where s.id = coalesce((select st.school_id from public.staff st where st.id = m.staff_id), (select st.school_id from public.student st where st.id = m.student_id))),
        'campus_id', m.campus_id, 'scope', case when m.campus_id is null then 'Every campus' else (select g.name from public.talk_tag g where g.space_id = sp.id and g.campus_id = m.campus_id) end)
        order by m.created_at), '[]'::jsonb)
      from public.talk_moderator m where m.space_id = sp.id));
end $$;

drop function if exists public.talk_settings_save(text, text, text, boolean, boolean);
create or replace function public.talk_settings_save(p_name text, p_description text, p_color text, p_students boolean, p_staff boolean,
                                                     p_host text default null, p_edit_hours int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me record; v_name text := btrim(coalesce(p_name, '')); v_host text := lower(btrim(coalesce(p_host, ''))); v_why text; sp public.talk_space;
begin
  perform app.talk_admin();
  select * into me from app.talk_me() limit 1;
  select * into sp from public.talk_space x where x.id = me.space_id for update;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then raise exception 'Give TALK a name of 2 to 40 characters'; end if;
  if coalesce(p_color, '') <> '' and p_color !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Choose a colour like #0F6CBD'; end if;
  if not coalesce(p_students, false) and not coalesce(p_staff, false) then raise exception 'Keep TALK open to students, staff or both'; end if;
  if p_edit_hours is not null and (p_edit_hours < 0 or p_edit_hours > 720) then raise exception 'Choose an edit window of 0 to 720 hours'; end if;
  if v_host <> '' and v_host is distinct from sp.host_label then
    v_why := app.talk_host_taken(v_host, sp.id);
    if v_why is not null then raise exception '%', v_why; end if;
  end if;
  update public.talk_space set name = v_name, description = left(btrim(coalesce(p_description, '')), 300), color = nullif(btrim(coalesce(p_color, '')), ''),
    students_on = coalesce(p_students, true), staff_on = coalesce(p_staff, true),
    host_label = case when v_host <> '' then v_host else host_label end, edit_hours = coalesce(p_edit_hours, edit_hours)
  where id = me.space_id;
  perform app.talk_sync(me.space_id);
end $$;

-- is an address free (for the settings page, as it is typed)
create or replace function public.talk_host_check(p_label text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  perform app.talk_admin();
  select * into me from app.talk_me() limit 1;
  return app.talk_host_taken(lower(btrim(coalesce(p_label, ''))), me.space_id);
end $$;

-- ---------- grants ----------
do $$ declare f text; begin
  foreach f in array array['app.talk_host_taken(text, bigint)', 'app.talk_host_default(bigint)', 'app.talk_space_host_after()', 'app.slug_not_talk_host()',
    'app.talk_space_schools(bigint)', 'app.talk_mentions_of(bigint, text)', 'app.talk_record_mentions(bigint, bigint, bigint, text, text, text)',
    'app.talk_people_map(bigint, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.talk_threads(bigint, bigint, bigint, text, text, int, text)', 'public.talk_mention_search(text)', 'public.talk_edit(bigint, bigint, text, text)',
    'public.talk_delete(bigint, bigint)', 'public.talk_post_history(bigint, bigint)', 'public.talk_mark_read(bigint)', 'public.talk_mark_all_read()',
    'public.talk_unread_count()', 'public.talk_settings_save(text, text, text, boolean, boolean, text, int)', 'public.talk_host_check(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.talk_hosts()', 'public.talk_host_entry(text)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
commit;
notify pgrst, 'reload schema';
