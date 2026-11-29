-- TALK: one community forum per college or university, named after it ("TALK SNU", "TALK IIM"), alongside the course
--   boards. Schools have no TALK (they keep their notices and announcements). A standalone college has its own TALK; a
--   university with campuses has ONE TALK shared by all its campuses; each campus is a campus tag that people add to a
--   thread, and readers filter by campus. Students and staff take part (no parents). Every post shows its writer's name
--   (no anonymous posts).
--   Categories (admin-defined), free tags, search, Latest / Top / Unanswered, upvotes, an accepted answer in the
--   Help and Academics kind of categories, follow a thread (replies notify followers), report a post.
--   Moderators: principal, office and heads (VC, Dean, HoD...) for their campus, university-wide positions and
--   central admins for every campus, and people the admin names (staff or students) for one campus or all.
--   The tables are reached only through these functions; every function resolves the caller's TALK from their
--   institution, so a thread can never be read from another university or institution.
begin;

alter table public.school add column if not exists talk_name text;

create table if not exists public.talk_space (
  id            bigint generated always as identity primary key,
  school_id     bigint unique references public.school(id) on delete cascade,
  university_id bigint unique references public.university(id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 40),
  description   text not null default '' check (char_length(description) <= 300),
  color         text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  students_on   boolean not null default true,
  staff_on      boolean not null default true,
  created_at    timestamptz not null default now(),
  check (num_nonnulls(school_id, university_id) = 1)
);

create table if not exists public.talk_category (
  id         bigint generated always as identity primary key,
  space_id   bigint not null references public.talk_space(id) on delete cascade,
  name       text not null check (char_length(name) between 2 and 40),
  sort       int not null default 100,
  staff_only boolean not null default false,
  answers    boolean not null default false,
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_talk_category on public.talk_category (space_id, lower(name));

create table if not exists public.talk_tag (
  id         bigint generated always as identity primary key,
  space_id   bigint not null references public.talk_space(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 30),
  campus_id  bigint references public.school(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_talk_tag_name on public.talk_tag (space_id, lower(name));
create unique index if not exists uq_talk_tag_campus on public.talk_tag (space_id, campus_id) where campus_id is not null;

create table if not exists public.talk_thread (
  id                bigint generated always as identity primary key,
  space_id          bigint not null references public.talk_space(id) on delete cascade,
  category_id       bigint not null references public.talk_category(id),
  author_uid        uuid not null default auth.uid(),
  author_school     bigint not null references public.school(id) on delete cascade,
  author_student    bigint references public.student(id) on delete set null,
  author_staff      bigint references public.staff(id) on delete set null,
  title             text not null check (char_length(title) between 3 and 160),
  body              text not null check (char_length(body) between 1 and 10000),
  pinned            boolean not null default false,
  locked            boolean not null default false,
  hidden            boolean not null default false,
  hidden_reason     text check (hidden_reason is null or char_length(hidden_reason) <= 200),
  accepted_reply_id bigint,
  reply_count       int not null default 0,
  upvotes           int not null default 0,
  last_activity_at  timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  search            tsvector generated always as (to_tsvector('simple'::regconfig, title || ' ' || body)) stored,
  check (num_nonnulls(author_student, author_staff) <= 1)
);
create index if not exists idx_talk_thread_list on public.talk_thread (space_id, pinned desc, last_activity_at desc);
create index if not exists idx_talk_thread_category on public.talk_thread (category_id, last_activity_at desc);
create index if not exists idx_talk_thread_top on public.talk_thread (space_id, upvotes desc);
create index if not exists idx_talk_thread_search on public.talk_thread using gin (search);
create index if not exists idx_talk_thread_author on public.talk_thread (author_uid, created_at);

create table if not exists public.talk_thread_tag (
  thread_id bigint not null references public.talk_thread(id) on delete cascade,
  tag_id    bigint not null references public.talk_tag(id) on delete cascade,
  primary key (thread_id, tag_id)
);
create index if not exists idx_talk_thread_tag_tag on public.talk_thread_tag (tag_id);

create table if not exists public.talk_reply (
  id              bigint generated always as identity primary key,
  space_id        bigint not null references public.talk_space(id) on delete cascade,
  thread_id       bigint not null references public.talk_thread(id) on delete cascade,
  author_uid      uuid not null default auth.uid(),
  author_school   bigint not null references public.school(id) on delete cascade,
  author_student  bigint references public.student(id) on delete set null,
  author_staff    bigint references public.staff(id) on delete set null,
  body            text not null check (char_length(body) between 1 and 10000),
  hidden          boolean not null default false,
  hidden_reason   text check (hidden_reason is null or char_length(hidden_reason) <= 200),
  upvotes         int not null default 0,
  created_at      timestamptz not null default now(),
  check (num_nonnulls(author_student, author_staff) <= 1)
);
create index if not exists idx_talk_reply_thread on public.talk_reply (thread_id, created_at);
create index if not exists idx_talk_reply_author on public.talk_reply (author_uid, created_at);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'talk_thread_accepted_fk') then
    alter table public.talk_thread add constraint talk_thread_accepted_fk foreign key (accepted_reply_id) references public.talk_reply(id) on delete set null;
  end if;
end $$;

create table if not exists public.talk_vote (
  uid        uuid not null default auth.uid(),
  thread_id  bigint references public.talk_thread(id) on delete cascade,
  reply_id   bigint references public.talk_reply(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((thread_id is null) <> (reply_id is null))
);
create unique index if not exists uq_talk_vote_thread on public.talk_vote (uid, thread_id) where thread_id is not null;
create unique index if not exists uq_talk_vote_reply on public.talk_vote (uid, reply_id) where reply_id is not null;

create table if not exists public.talk_flag (
  id          bigint generated always as identity primary key,
  thread_id   bigint not null references public.talk_thread(id) on delete cascade,
  reply_id    bigint references public.talk_reply(id) on delete cascade,
  uid         uuid not null default auth.uid(),
  reason      text not null check (char_length(reason) between 3 and 200),
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists uq_talk_flag on public.talk_flag (uid, thread_id, coalesce(reply_id, 0));
create index if not exists idx_talk_flag_open on public.talk_flag (thread_id) where resolved_at is null;

-- who follows a thread, as a recipient at their own institution (a university's campuses are separate institutions)
create table if not exists public.talk_watch (
  thread_id   bigint not null references public.talk_thread(id) on delete cascade,
  uid         uuid not null,
  school_id   bigint not null references public.school(id) on delete cascade,
  staff_id    bigint references public.staff(id) on delete cascade,
  student_id  bigint references public.student(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (thread_id, uid),
  check (num_nonnulls(staff_id, student_id) = 1)
);

create table if not exists public.talk_moderator (
  id         bigint generated always as identity primary key,
  space_id   bigint not null references public.talk_space(id) on delete cascade,
  staff_id   bigint references public.staff(id) on delete cascade,
  student_id bigint references public.student(id) on delete cascade,
  campus_id  bigint references public.school(id) on delete cascade,   -- null: every campus
  named_by   uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (num_nonnulls(staff_id, student_id) = 1)
);
create unique index if not exists uq_talk_moderator on public.talk_moderator (space_id, coalesce(staff_id, 0), coalesce(student_id, 0));

do $$ declare t text; begin
  foreach t in array array['talk_space', 'talk_category', 'talk_tag', 'talk_thread', 'talk_thread_tag', 'talk_reply', 'talk_vote', 'talk_flag', 'talk_watch', 'talk_moderator'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('talk_reply', 'TALK: a reply on a thread I follow', false, '{}', 66),
  ('talk_flag', 'TALK: a post was reported', false, '{email}', 67)
on conflict (key) do nothing;

-- ---------- names ----------
create or replace function app.talk_initials(p_name text) returns text
language sql immutable set search_path = '' as $$
  select upper(coalesce(string_agg(left(x.w, 1), '' order by x.n), ''))
  from regexp_split_to_table(coalesce(p_name, ''), '\s+') with ordinality as x(w, n)
  where x.w ~ '^[A-Za-z0-9]' and lower(x.w) not in ('of', 'and', 'the', '&', 'for', 'in', 'at', 'de');
$$;
-- "TALK " + a compact short name (SNU, IIM), else the initials of the name (Greenfield Public School: GPS)
create or replace function app.talk_default_name(p_short text, p_name text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(left('TALK ' || case when coalesce(btrim(p_short), '') ~ '^[A-Za-z0-9.&-]{2,12}$' then upper(btrim(p_short))
                                       else nullif(app.talk_initials(p_name), '') end, 40), 'TALK');
$$;
-- a campus tag: the campus name without the university's name in front ("Westbridge North Campus": "North Campus")
create or replace function app.talk_campus_label(p_campus text, p_uni_short text, p_uni_name text) returns text
language sql immutable set search_path = '' as $$
  select left(coalesce(nullif(btrim(case
      when coalesce(p_uni_short, '') <> '' and lower(p_campus) like lower(p_uni_short) || ' %' then substr(p_campus, char_length(p_uni_short) + 2)
      when coalesce(p_uni_name, '') <> '' and lower(p_campus) like lower(p_uni_name) || ' %' then substr(p_campus, char_length(p_uni_name) + 2)
      else p_campus end), ''), p_campus), 30);
$$;

-- the TALK name kept on each institution row, so the menu shows it with no extra trip
create or replace function app.talk_sync(p_space bigint) returns void
language sql security definer set search_path = '' as $$
  update public.school sc set talk_name = sp.name
  from public.talk_space sp
  where sp.id = p_space and (sc.id = sp.school_id or (sp.university_id is not null and sc.university_id = sp.university_id));
$$;

-- the TALK of an institution, made the first time (with default categories, and a tag for each campus)
create or replace function app.talk_ensure(p_school bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s public.school; u public.university; v_space bigint; v_new boolean := false;
begin
  select * into s from public.school where id = p_school;
  if s.id is null or not (s.university_id is not null or s.institution_type = 'college') then return null; end if;   -- schools have no TALK
  if s.university_id is not null then
    select * into u from public.university where id = s.university_id;
    select x.id into v_space from public.talk_space x where x.university_id = u.id;
    if v_space is null then
      insert into public.talk_space (university_id, name, color)
      values (u.id, app.talk_default_name(u.short_name, u.name), case when u.primary_color ~ '^#[0-9A-Fa-f]{6}$' then u.primary_color end)
      on conflict (university_id) do nothing returning id into v_space;
      if v_space is null then select x.id into v_space from public.talk_space x where x.university_id = u.id; else v_new := true; end if;
    end if;
    insert into public.talk_tag (space_id, name, campus_id)
    select v_space, app.talk_campus_label(c.name, u.short_name, u.name), c.id from public.school c
    where c.university_id = u.id and not exists (select 1 from public.talk_tag g where g.space_id = v_space and g.campus_id = c.id)
    on conflict do nothing;
    -- two campuses with the same short label: the second keeps a unique one
    insert into public.talk_tag (space_id, name, campus_id)
    select v_space, left(c.name, 22) || ' #' || c.id, c.id from public.school c
    where c.university_id = u.id and not exists (select 1 from public.talk_tag g where g.space_id = v_space and g.campus_id = c.id)
    on conflict do nothing;
  else
    select x.id into v_space from public.talk_space x where x.school_id = s.id;
    if v_space is null then
      insert into public.talk_space (school_id, name, color)
      values (s.id, app.talk_default_name(s.short_name, s.name), case when s.primary_color ~ '^#[0-9A-Fa-f]{6}$' then s.primary_color end)
      on conflict (school_id) do nothing returning id into v_space;
      if v_space is null then select x.id into v_space from public.talk_space x where x.school_id = s.id; else v_new := true; end if;
    end if;
  end if;
  if v_new then
    insert into public.talk_category (space_id, name, sort, staff_only, answers)
    select v_space, x.n, x.o, x.so, x.a from (values
      ('Announcements', 10, true, false), ('General', 20, false, false), ('Academics', 30, false, true), ('Placements', 40, false, false),
      ('Hostel & campus life', 50, false, false), ('Clubs & events', 60, false, false), ('Help', 70, false, true)) x(n, o, so, a)
    on conflict do nothing;
    perform app.talk_sync(v_space);
  end if;
  return v_space;
end $$;

-- ---------- who the caller is in their TALK ----------
create or replace function app.talk_me()
returns table (space_id bigint, is_uni boolean, kind text, campus_id bigint, staff_id bigint, student_id bigint,
               can_read boolean, can_post boolean, mod_all boolean, mod_campus bigint, is_admin boolean, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.school; sp public.talk_space; v_role text; v_staff bigint; v_stu bigint;
  v_types text[]; v_all boolean := false; v_campus bigint; v_admin boolean := false; v_kind text; v_read boolean := false; v_post boolean := false;
  v_reason text; v_app_all boolean; v_app_campus bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_school is null then return; end if;
  select * into s from public.school x where x.id = v_school;
  select * into sp from public.talk_space x
   where (s.university_id is not null and x.university_id = s.university_id) or (s.university_id is null and x.school_id = s.id);
  if sp.id is null then return; end if;   -- schools have no TALK (talk_ensure never makes one)
  v_role := app.my_role()::text;
  if v_role = 'staff' then
    v_staff := app.my_staff_id();
    if v_staff is null then return; end if;
    v_kind := 'staff';
  elsif v_role = 'student' then
    select m.student_id into v_stu from public.current_membership() m where m.role = 'student' limit 1;
    v_stu := coalesce(v_stu, app.me_student());
    if v_stu is null or not exists (select 1 from public.student st where st.id = v_stu and st.school_id = v_school and coalesce(st.status, 'active') = 'active') then return; end if;
    v_kind := 'student';
  else
    return;   -- parents are not part of TALK
  end if;

  if v_kind = 'staff' then
    v_types := coalesce(app.my_access_types(), '{}');
    if coalesce(app.is_admin_scope(), false) or v_types && array['governing', 'head', 'deputy_head', 'registrar', 'student_affairs', 'dean', 'dept_head'] then
      v_campus := v_school;
    end if;
    if s.university_id is null then
      v_all := v_campus is not null;
      v_admin := coalesce(app.is_admin_scope(), false) or v_types && array['governing', 'head', 'deputy_head', 'registrar'];
    else
      -- the university's central admins, and university-wide positions, act for every campus
      if exists (select 1 from public.profile p where p.id = auth.uid() and p.university_id = s.university_id)
         and (coalesce(app.is_admin_scope(), false) or v_types && array['governing', 'head', 'deputy_head', 'registrar']) then
        v_all := true; v_admin := true;
      end if;
      if exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id join public.school ps on ps.id = p.school_id
                 where p.staff_id = v_staff and t.scope_level = 'university' and ps.university_id = s.university_id
                   and p.starts_on <= v_today and (p.ends_on is null or p.ends_on >= v_today)
                   and t.access_type in ('governing', 'head', 'deputy_head', 'registrar', 'student_affairs', 'dean')) then
        v_all := true;
        if exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id join public.school ps on ps.id = p.school_id
                   where p.staff_id = v_staff and t.scope_level = 'university' and ps.university_id = s.university_id
                     and p.starts_on <= v_today and (p.ends_on is null or p.ends_on >= v_today)
                     and t.access_type in ('governing', 'head', 'registrar')) then
          v_admin := true;
        end if;
      end if;
    end if;
  end if;

  -- moderators the admin named
  select bool_or(m.campus_id is null), min(m.campus_id) into v_app_all, v_app_campus from public.talk_moderator m
   where m.space_id = sp.id and ((v_staff is not null and m.staff_id = v_staff) or (v_stu is not null and m.student_id = v_stu));
  if coalesce(v_app_all, false) then v_all := true;
  elsif v_app_campus is not null and v_campus is null then v_campus := v_app_campus; end if;

  if v_kind = 'staff' then v_read := sp.staff_on or v_all or v_campus is not null or v_admin;
  elsif v_kind = 'student' then v_read := sp.students_on or v_all or v_campus is not null;
  end if;
  v_post := v_read;
  v_reason := case when v_read then null
    when v_kind = 'student' then 'TALK is not open to students here.'
    else 'TALK is not open to staff here.' end;
  return query select sp.id, s.university_id is not null, v_kind, v_school, v_staff, v_stu, v_read, v_post, v_all, v_campus, v_admin, v_reason;
end $$;

-- may a moderator act on this thread: everywhere, or their campus (the writer's campus, or a thread tagged with it)
create or replace function app.talk_mod_of(p_thread bigint, p_all boolean, p_campus bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_all, false) or (p_campus is not null and exists (
    select 1 from public.talk_thread t where t.id = p_thread and (t.author_school = p_campus
      or exists (select 1 from public.talk_thread_tag x join public.talk_tag g on g.id = x.tag_id where x.thread_id = t.id and g.campus_id = p_campus))));
$$;

create or replace function app.talk_author(p_staff bigint, p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(case when p_staff is not null then (select st.full_name from public.staff st where st.id = p_staff)
                       when p_student is not null then (select st.full_name from public.student st where st.id = p_student) end, 'Former member');
$$;
create or replace function app.talk_role(p_staff bigint, p_student bigint) returns text
language sql immutable set search_path = '' as $$
  select case when p_staff is not null then 'Staff' when p_student is not null then 'Student' else '' end;
$$;
create or replace function app.talk_tags(p_thread bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'campus_id', g.campus_id) order by g.campus_id is null, g.name), '[]'::jsonb)
  from public.talk_thread_tag x join public.talk_tag g on g.id = x.tag_id where x.thread_id = p_thread;
$$;
create or replace function app.talk_tag_names(p_tags text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct z.x), '{}') from (
    select lower(left(regexp_replace(btrim(y), '\s+', '-', 'g'), 30)) x from unnest(coalesce(p_tags, '{}')) y where btrim(y) <> '') z
  where z.x ~ '^[a-z0-9][a-z0-9+#._-]*$';
$$;
create or replace function app.talk_set_tags(p_thread bigint, p_space bigint, p_names text[], p_campuses bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if cardinality(coalesce(p_names, '{}')) > 5 then raise exception 'At most 5 tags'; end if;
  if exists (select 1 from unnest(coalesce(p_campuses, '{}')) pc where not exists (select 1 from public.talk_tag g where g.space_id = p_space and g.campus_id = pc)) then
    raise exception 'Choose campuses of this TALK';
  end if;
  delete from public.talk_thread_tag where thread_id = p_thread;
  insert into public.talk_tag (space_id, name) select p_space, n from unnest(coalesce(p_names, '{}')) n on conflict do nothing;
  insert into public.talk_thread_tag (thread_id, tag_id)
  select p_thread, g.id from public.talk_tag g
  where g.space_id = p_space and ((g.campus_id is null and lower(g.name) = any(coalesce(p_names, '{}'))) or g.campus_id = any(coalesce(p_campuses, '{}')))
  on conflict do nothing;
end $$;
create or replace function app.talk_follow(p_thread bigint, me_school bigint, me_staff bigint, me_student bigint) returns void
language sql security definer set search_path = '' as $$
  insert into public.talk_watch (thread_id, uid, school_id, staff_id, student_id)
  values (p_thread, auth.uid(), me_school, me_staff, case when me_staff is null then me_student end)
  on conflict (thread_id, uid) do nothing;
$$;

-- ---------- the home: TALK's name, what the caller may do, categories, campuses, popular tags ----------
create or replace function public.talk_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_space bigint; me record; sp public.talk_space; v_read boolean;
begin
  v_space := app.talk_ensure(public.current_school_id());
  if v_space is null then raise exception 'TALK is for colleges and universities'; end if;
  select * into me from app.talk_me() limit 1;
  select * into sp from public.talk_space x where x.id = v_space;
  v_read := coalesce(me.can_read, false);
  return jsonb_build_object(
    'space', jsonb_build_object('id', sp.id, 'name', sp.name, 'description', sp.description, 'color', sp.color, 'university', sp.university_id is not null),
    'me', jsonb_build_object('allowed', v_read, 'reason', coalesce(me.reason, 'TALK is for the students and staff of this institution.'), 'kind', me.kind,
      'can_post', coalesce(me.can_post, false), 'moderator', coalesce(me.mod_all, false) or me.mod_campus is not null, 'admin', coalesce(me.is_admin, false),
      'campus_id', me.campus_id),
    'categories', case when v_read then (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'staff_only', c.staff_only, 'answers', c.answers,
        'threads', (select count(*) from public.talk_thread t where t.category_id = c.id and not t.hidden)) order by c.sort, c.name), '[]'::jsonb)
      from public.talk_category c where c.space_id = v_space and not c.archived) else '[]'::jsonb end,
    'campuses', case when v_read and sp.university_id is not null then (select coalesce(jsonb_agg(jsonb_build_object('id', g.campus_id, 'tag_id', g.id, 'name', g.name,
        'mine', g.campus_id = me.campus_id) order by g.name), '[]'::jsonb) from public.talk_tag g where g.space_id = v_space and g.campus_id is not null) else '[]'::jsonb end,
    'tags', case when v_read then (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name, 'n', z.n) order by z.n desc, z.name), '[]'::jsonb) from (
        select g.id, g.name, count(*) n from public.talk_tag g join public.talk_thread_tag x on x.tag_id = g.id join public.talk_thread t on t.id = x.thread_id
        where g.space_id = v_space and g.campus_id is null and not t.hidden and t.created_at > now() - interval '120 days'
        group by g.id, g.name order by count(*) desc limit 20) z) else '[]'::jsonb end);
end $$;

-- ---------- the list, 25 at a time ----------
create or replace function public.talk_threads(p_category bigint default null, p_tag bigint default null, p_campus bigint default null, p_sort text default 'latest',
                                               p_q text default null, p_offset int default 0, p_filter text default null)
returns table (id bigint, title text, snippet text, category_id bigint, category text, author text, author_role text, author_campus text, tags jsonb,
               pinned boolean, locked boolean, hidden boolean, reply_count int, upvotes int, accepted boolean, mine boolean, voted boolean, flags int,
               last_activity_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me record; v_uid uuid := auth.uid(); v_tsq tsquery; v_sort text := coalesce(p_sort, 'latest'); v_mod boolean;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  v_mod := me.mod_all or me.mod_campus is not null;
  if coalesce(btrim(p_q), '') <> '' then v_tsq := websearch_to_tsquery('simple'::regconfig, left(p_q, 200)); end if;
  return query
  select t.id, t.title, left(regexp_replace(t.body, '\s+', ' ', 'g'), 180), t.category_id, c.name,
    app.talk_author(t.author_staff, t.author_student), app.talk_role(t.author_staff, t.author_student),
    case when me.is_uni then (select g.name from public.talk_tag g where g.space_id = t.space_id and g.campus_id = t.author_school) end,
    app.talk_tags(t.id), t.pinned, t.locked, t.hidden, t.reply_count, t.upvotes, t.accepted_reply_id is not null, t.author_uid = v_uid,
    exists (select 1 from public.talk_vote v where v.uid = v_uid and v.thread_id = t.id),
    case when v_mod then (select count(*)::int from public.talk_flag f where f.thread_id = t.id and f.resolved_at is null) else 0 end,
    t.last_activity_at, t.created_at
  from public.talk_thread t join public.talk_category c on c.id = t.category_id
  where t.space_id = me.space_id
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
          when 'reported' then v_mod and exists (select 1 from public.talk_flag f where f.thread_id = t.id and f.resolved_at is null) and app.talk_mod_of(t.id, me.mod_all, me.mod_campus)
          else true end
  order by case when v_tsq is not null then ts_rank(t.search, v_tsq) end desc nulls last,
    case when v_sort = 'latest' and v_tsq is null then t.pinned end desc nulls last,
    case when v_sort = 'top' then t.upvotes end desc nulls last,
    case when v_sort = 'top' then t.reply_count end desc nulls last,
    t.last_activity_at desc, t.id desc
  offset greatest(coalesce(p_offset, 0), 0) limit 25;
end $$;

-- ---------- one thread ----------
create or replace function public.talk_thread_view(p_thread bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record; t public.talk_thread; c public.talk_category; v_uid uuid := auth.uid(); v_mod boolean;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into t from public.talk_thread x where x.id = p_thread and x.space_id = me.space_id;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  v_mod := app.talk_mod_of(t.id, me.mod_all, me.mod_campus);
  if t.hidden and not v_mod and t.author_uid <> v_uid then raise exception 'A moderator hid this thread'; end if;
  select * into c from public.talk_category x where x.id = t.category_id;
  return jsonb_build_object(
    'id', t.id, 'title', t.title, 'body', t.body, 'category_id', t.category_id, 'category', c.name, 'answers', c.answers,
    'author', app.talk_author(t.author_staff, t.author_student), 'author_role', app.talk_role(t.author_staff, t.author_student),
    'author_campus', case when me.is_uni then (select g.name from public.talk_tag g where g.space_id = t.space_id and g.campus_id = t.author_school) end,
    'mine', t.author_uid = v_uid, 'tags', app.talk_tags(t.id), 'pinned', t.pinned, 'locked', t.locked, 'hidden', t.hidden,
    'hidden_reason', case when v_mod or t.author_uid = v_uid then t.hidden_reason end,
    'upvotes', t.upvotes, 'voted', exists (select 1 from public.talk_vote v where v.uid = v_uid and v.thread_id = t.id),
    'accepted_reply_id', t.accepted_reply_id, 'created_at', t.created_at, 'last_activity_at', t.last_activity_at,
    'following', exists (select 1 from public.talk_watch w where w.thread_id = t.id and w.uid = v_uid),
    'can_moderate', v_mod, 'can_accept', c.answers and (t.author_uid = v_uid or v_mod),
    'can_reply', coalesce(me.can_post, false) and not t.locked and not t.hidden, 'can_vote', coalesce(me.can_post, false),
    'flags', case when v_mod then (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'reply_id', f.reply_id, 'reason', f.reason, 'at', f.created_at) order by f.created_at), '[]'::jsonb)
                                   from public.talk_flag f where f.thread_id = t.id and f.resolved_at is null) else '[]'::jsonb end,
    'replies', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'body', r.body, 'author', app.talk_author(r.author_staff, r.author_student),
        'author_role', app.talk_role(r.author_staff, r.author_student),
        'author_campus', case when me.is_uni then (select g.name from public.talk_tag g where g.space_id = r.space_id and g.campus_id = r.author_school) end,
        'mine', r.author_uid = v_uid, 'hidden', r.hidden, 'hidden_reason', case when v_mod or r.author_uid = v_uid then r.hidden_reason end,
        'upvotes', r.upvotes, 'voted', exists (select 1 from public.talk_vote v where v.uid = v_uid and v.reply_id = r.id),
        'accepted', r.id = t.accepted_reply_id, 'created_at', r.created_at)
        order by (r.id = t.accepted_reply_id) desc, r.created_at), '[]'::jsonb)
      from (select * from public.talk_reply r0 where r0.thread_id = t.id and (not r0.hidden or v_mod or r0.author_uid = v_uid) order by r0.created_at limit 300) r));
end $$;

-- ---------- writing ----------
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
  insert into public.talk_thread (space_id, category_id, author_school, author_student, author_staff, title, body)
  values (me.space_id, c.id, me.campus_id, case when me.staff_id is null then me.student_id end, me.staff_id, left(btrim(p_title), 160), left(btrim(p_body), 10000))
  returning id into v_id;
  perform app.talk_set_tags(v_id, me.space_id, v_names, coalesce(p_campuses, '{}'));
  perform app.talk_follow(v_id, me.campus_id, me.staff_id, me.student_id);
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
  if char_length(coalesce(btrim(p_body), '')) < 1 then raise exception 'Write the reply'; end if;
  if (select count(*) from public.talk_reply x where x.author_uid = auth.uid() and x.created_at > now() - interval '1 day') >= 200 then
    raise exception 'That is enough replies for today';
  end if;
  insert into public.talk_reply (space_id, thread_id, author_school, author_student, author_staff, body)
  values (t.space_id, t.id, me.campus_id, case when me.staff_id is null then me.student_id end, me.staff_id, left(btrim(p_body), 10000))
  returning id into v_id;
  update public.talk_thread set reply_count = reply_count + 1, last_activity_at = now() where id = t.id;
  perform app.talk_follow(t.id, me.campus_id, me.staff_id, me.student_id);
  v_name := app.talk_author(me.staff_id, case when me.staff_id is null then me.student_id end);
  select x.name into v_space from public.talk_space x where x.id = t.space_id;
  for w in select * from public.talk_watch x where x.thread_id = t.id and x.uid <> auth.uid() order by x.created_at limit 300 loop
    perform public.notify_safe(w.school_id, 'talk_reply', 'talk_reply:' || v_id || ':' || w.uid, null, w.staff_id, w.student_id,
      jsonb_build_object('title', t.title, 'name', v_name, 'space', v_space), 'New reply in {space}', '{name} replied to "{title}".', '/dashboard/talk/' || t.id);
  end loop;
  return v_id;
end $$;

-- the writer of the thread or a moderator marks the answer (again to take it back), in a category that takes answers
create or replace function public.talk_accept(p_reply bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; r public.talk_reply; t public.talk_thread;
begin
  select * into me from app.talk_me() limit 1;
  select * into r from public.talk_reply x where x.id = p_reply and x.space_id = me.space_id;
  if r.id is null or not coalesce(me.can_read, false) then raise exception 'Unknown reply'; end if;
  select * into t from public.talk_thread x where x.id = r.thread_id for update;
  if not exists (select 1 from public.talk_category c where c.id = t.category_id and c.answers) then raise exception 'Answers are marked in the Help and Academics kind of categories'; end if;
  if not (t.author_uid = auth.uid() or app.talk_mod_of(t.id, me.mod_all, me.mod_campus)) then raise exception 'The writer of the thread or a moderator marks the answer'; end if;
  if r.hidden then raise exception 'A hidden reply cannot be the answer'; end if;
  update public.talk_thread set accepted_reply_id = case when accepted_reply_id = r.id then null else r.id end where id = t.id;
  return t.accepted_reply_id is distinct from r.id;
end $$;

-- upvote a thread or a reply (again to take it back); not one's own
create or replace function public.talk_vote(p_thread bigint, p_reply bigint default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread; v_author uuid; n int;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_post, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_reply is not null then
    select r.thread_id, r.author_uid into v_thread, v_author from public.talk_reply r where r.id = p_reply and r.space_id = me.space_id;
  else
    select t.author_uid into v_author from public.talk_thread t where t.id = p_thread and t.space_id = me.space_id;
  end if;
  if v_author is null then raise exception 'Unknown post'; end if;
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

-- moderators: pin, lock, hide (with a reason the writer sees), move to another category, change tags; reports clear with it
create or replace function public.talk_moderate(p_thread bigint, p_reply bigint, p_action text, p_reason text default null, p_category bigint default null,
                                                p_tags text[] default null, p_campuses bigint[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread; t public.talk_thread;
begin
  select * into me from app.talk_me() limit 1;
  if p_reply is not null then select r.thread_id into v_thread from public.talk_reply r where r.id = p_reply and r.space_id = me.space_id; end if;
  select * into t from public.talk_thread x where x.id = v_thread and x.space_id = me.space_id;
  if t.id is null or not coalesce(app.talk_mod_of(t.id, me.mod_all, me.mod_campus), false) then raise exception 'Only TALK moderators can do that'; end if;
  if p_action = 'hide' and char_length(coalesce(btrim(p_reason), '')) < 3 then raise exception 'Give the reason for hiding it (the writer sees it)'; end if;
  if p_reply is not null then
    if p_action not in ('hide', 'unhide', 'dismiss') then raise exception 'A reply can be hidden, shown again, or its report dismissed'; end if;
    if p_action in ('hide', 'unhide') then
      update public.talk_reply set hidden = p_action = 'hide', hidden_reason = case when p_action = 'hide' then left(btrim(p_reason), 200) end where id = p_reply;
      if p_action = 'hide' then update public.talk_thread set accepted_reply_id = null where id = v_thread and accepted_reply_id = p_reply; end if;
    end if;
    update public.talk_flag set resolved_at = now() where reply_id = p_reply and resolved_at is null;
    return;
  end if;
  case p_action
    when 'pin' then update public.talk_thread set pinned = true where id = v_thread;
    when 'unpin' then update public.talk_thread set pinned = false where id = v_thread;
    when 'lock' then update public.talk_thread set locked = true where id = v_thread;
    when 'unlock' then update public.talk_thread set locked = false where id = v_thread;
    when 'hide' then update public.talk_thread set hidden = true, hidden_reason = left(btrim(p_reason), 200) where id = v_thread;
    when 'unhide' then update public.talk_thread set hidden = false, hidden_reason = null where id = v_thread;
    when 'move' then
      if not exists (select 1 from public.talk_category c where c.id = p_category and c.space_id = t.space_id and not c.archived) then raise exception 'Choose a category of this TALK'; end if;
      update public.talk_thread set category_id = p_category where id = v_thread;
    when 'retag' then perform app.talk_set_tags(v_thread, t.space_id, app.talk_tag_names(p_tags), coalesce(p_campuses, '{}'));
    when 'dismiss' then null;
    else raise exception 'Unknown action';
  end case;
  if p_action in ('hide', 'dismiss') then update public.talk_flag set resolved_at = now() where thread_id = v_thread and reply_id is null and resolved_at is null; end if;
end $$;

-- report a post: the moderators of the writer's campus are told
create or replace function public.talk_flag(p_thread bigint, p_reply bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; v_thread bigint := p_thread; t public.talk_thread; v_space text; r record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if p_reply is not null then select x.thread_id into v_thread from public.talk_reply x where x.id = p_reply and x.space_id = me.space_id; end if;
  select * into t from public.talk_thread x where x.id = v_thread and x.space_id = me.space_id;
  if t.id is null then raise exception 'This thread is not in your TALK'; end if;
  if char_length(coalesce(btrim(p_reason), '')) < 3 then raise exception 'Say what is wrong with the post'; end if;
  insert into public.talk_flag (thread_id, reply_id, reason) values (t.id, p_reply, left(btrim(p_reason), 200)) on conflict do nothing;
  if not found then return; end if;
  select x.name into v_space from public.talk_space x where x.id = t.space_id;
  for r in
    select z.staff_id, z.school_id from (
      (select st.id staff_id, st.school_id from public.staff st where st.school_id = t.author_school and st.role in ('principal', 'office') order by st.id limit 5)
      union
      (select st.id, st.school_id from public.talk_moderator m join public.staff st on st.id = m.staff_id
        where m.space_id = t.space_id and (m.campus_id is null or m.campus_id = t.author_school) order by st.id limit 10)) z
  loop
    perform public.notify_safe(r.school_id, 'talk_flag', 'talk_flag:' || t.id || ':' || coalesce(p_reply, 0) || ':' || r.staff_id, null, r.staff_id, null,
      jsonb_build_object('title', t.title, 'space', v_space), 'A post was reported in {space}',
      'Someone reported a post in "{title}". Have a look and hide it if it breaks the rules.', '/dashboard/talk/' || t.id);
  end loop;
end $$;

create or replace function public.talk_follow(p_thread bigint, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  if not exists (select 1 from public.talk_thread x where x.id = p_thread and x.space_id = me.space_id) then raise exception 'This thread is not in your TALK'; end if;
  if p_on then perform app.talk_follow(p_thread, me.campus_id, me.staff_id, me.student_id);
  else delete from public.talk_watch where thread_id = p_thread and uid = auth.uid(); end if;
  return p_on;
end $$;

-- ---------- settings (the institution's admins; a university's central admins) ----------
create or replace function app.talk_admin() returns void
language plpgsql security definer set search_path = '' as $$
declare me record;
begin
  perform app.talk_ensure(public.current_school_id());
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.is_admin, false) then
    raise exception 'Only the institution''s admins change TALK (at a university, its central admins)';
  end if;
end $$;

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
      'university', sp.university_id is not null, 'default_name', v_default),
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

create or replace function public.talk_settings_save(p_name text, p_description text, p_color text, p_students boolean, p_staff boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me record; v_name text := btrim(coalesce(p_name, ''));
begin
  perform app.talk_admin();
  select * into me from app.talk_me() limit 1;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then raise exception 'Give TALK a name of 2 to 40 characters'; end if;
  if coalesce(p_color, '') <> '' and p_color !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Choose a colour like #0F6CBD'; end if;
  if not coalesce(p_students, false) and not coalesce(p_staff, false) then raise exception 'Keep TALK open to students, staff or both'; end if;
  update public.talk_space set name = v_name, description = left(btrim(coalesce(p_description, '')), 300), color = nullif(btrim(coalesce(p_color, '')), ''),
    students_on = coalesce(p_students, true), staff_on = coalesce(p_staff, true)
  where id = me.space_id;
  perform app.talk_sync(me.space_id);
end $$;

create or replace function public.talk_category_save(p_id bigint, p_name text, p_sort int, p_staff_only boolean, p_answers boolean, p_archived boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me record; v_id bigint; v_name text := btrim(coalesce(p_name, ''));
begin
  perform app.talk_admin();
  select * into me from app.talk_me() limit 1;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then raise exception 'Give the category a name of 2 to 40 characters'; end if;
  begin
    if p_id is null then
      if (select count(*) from public.talk_category c where c.space_id = me.space_id) >= 30 then raise exception 'At most 30 categories'; end if;
      insert into public.talk_category (space_id, name, sort, staff_only, answers, archived)
      values (me.space_id, v_name, coalesce(p_sort, 100), coalesce(p_staff_only, false), coalesce(p_answers, false), false) returning id into v_id;
    else
      update public.talk_category set name = v_name, sort = coalesce(p_sort, sort), staff_only = coalesce(p_staff_only, staff_only), answers = coalesce(p_answers, answers),
        archived = coalesce(p_archived, archived)
      where id = p_id and space_id = me.space_id returning id into v_id;
      if v_id is null then raise exception 'Unknown category'; end if;
      if coalesce(p_archived, false) and not exists (select 1 from public.talk_category c where c.space_id = me.space_id and not c.archived) then
        raise exception 'Keep at least one category open';
      end if;
    end if;
  exception when unique_violation then raise exception 'There is already a category called %', v_name;
  end;
  return v_id;
end $$;

-- people of this TALK's institution(s), to name as moderators
create or replace function public.talk_people(p_q text)
returns table (kind text, id bigint, name text, home text, detail text)
language plpgsql security definer set search_path = '' as $$
declare me record; sp public.talk_space; v_q text := btrim(coalesce(p_q, ''));
begin
  perform app.talk_admin();
  select * into me from app.talk_me() limit 1;
  select * into sp from public.talk_space x where x.id = me.space_id;
  if char_length(v_q) < 2 then return; end if;
  return query
  (select 'staff'::text, st.id, st.full_name, s.name, st.role::text from public.staff st join public.school s on s.id = st.school_id
    where (s.id = sp.school_id or (sp.university_id is not null and s.university_id = sp.university_id)) and st.full_name ilike '%' || v_q || '%'
    order by st.full_name limit 10)
  union all
  (select 'student'::text, st.id, st.full_name, s.name, st.admission_no from public.student st join public.school s on s.id = st.school_id
    where (s.id = sp.school_id or (sp.university_id is not null and s.university_id = sp.university_id)) and coalesce(st.status, 'active') = 'active'
      and (st.full_name ilike '%' || v_q || '%' or st.admission_no ilike v_q || '%')
    order by st.full_name limit 10);
end $$;

create or replace function public.talk_moderator_set(p_kind text, p_person bigint, p_campus bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me record; sp public.talk_space; v_home bigint;
begin
  perform app.talk_admin();
  select * into me from app.talk_me() limit 1;
  select * into sp from public.talk_space x where x.id = me.space_id;
  if p_kind = 'staff' then select st.school_id into v_home from public.staff st where st.id = p_person;
  elsif p_kind = 'student' then select st.school_id into v_home from public.student st where st.id = p_person;
  else raise exception 'Choose a member of staff or a student'; end if;
  if v_home is null or not exists (select 1 from public.school s where s.id = v_home and (s.id = sp.school_id or (sp.university_id is not null and s.university_id = sp.university_id))) then
    raise exception 'Choose someone from this institution';
  end if;
  if p_campus is not null and not exists (select 1 from public.talk_tag g where g.space_id = sp.id and g.campus_id = p_campus) then raise exception 'Choose a campus of this TALK'; end if;
  delete from public.talk_moderator m where m.space_id = sp.id and ((p_kind = 'staff' and m.staff_id = p_person) or (p_kind = 'student' and m.student_id = p_person));
  if p_on then
    insert into public.talk_moderator (space_id, staff_id, student_id, campus_id)
    values (sp.id, case when p_kind = 'staff' then p_person end, case when p_kind = 'student' then p_person end, case when sp.university_id is not null then p_campus end);
  end if;
end $$;

-- ---------- grants ----------
do $$ declare f text; begin
  foreach f in array array['app.talk_initials(text)', 'app.talk_default_name(text, text)', 'app.talk_campus_label(text, text, text)', 'app.talk_sync(bigint)',
    'app.talk_ensure(bigint)', 'app.talk_me()', 'app.talk_mod_of(bigint, boolean, bigint)', 'app.talk_author(bigint, bigint)', 'app.talk_role(bigint, bigint)',
    'app.talk_tags(bigint)', 'app.talk_tag_names(text[])', 'app.talk_set_tags(bigint, bigint, text[], bigint[])', 'app.talk_follow(bigint, bigint, bigint, bigint)', 'app.talk_admin()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.talk_home()', 'public.talk_threads(bigint, bigint, bigint, text, text, int, text)', 'public.talk_thread_view(bigint)',
    'public.talk_post_thread(bigint, text, text, text[], bigint[])', 'public.talk_post_reply(bigint, text)', 'public.talk_accept(bigint)', 'public.talk_vote(bigint, bigint)',
    'public.talk_moderate(bigint, bigint, text, text, bigint, text[], bigint[])', 'public.talk_flag(bigint, bigint, text)', 'public.talk_follow(bigint, boolean)',
    'public.talk_settings()', 'public.talk_settings_save(text, text, text, boolean, boolean)', 'public.talk_category_save(bigint, text, int, boolean, boolean, boolean)',
    'public.talk_people(text)', 'public.talk_moderator_set(text, bigint, bigint, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- every college and university has its TALK from today
do $$ declare s record; begin
  for s in select id from public.school where university_id is not null or institution_type = 'college' order by id loop perform app.talk_ensure(s.id); end loop;
end $$;
commit;
notify pgrst, 'reload schema';
