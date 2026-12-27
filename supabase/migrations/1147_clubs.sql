-- 1147: clubs (Digii and Ready Education comparison). All editions, only additions.
-- A club has one or more teachers in charge, members by academic year (asked for, accepted or refused with a reason), office
-- bearers, meetings with attendance, posts to members, and calendar events tied to it. The office, the head and (in colleges)
-- the Dean of Students add clubs, name their teachers and close them. Students ask to join; in schools parents see their own
-- child's clubs. A member's or office bearer's place in a club stands in the student's portfolio (0484) under Activities.
-- No money anywhere. Members see each other's name and class only.

create table if not exists acad.club (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  about text check (about is null or char_length(about) <= 3000),
  meets text check (meets is null or char_length(meets) <= 120),
  join_open boolean not null default false,
  seats int check (seats is null or seats between 1 and 5000),
  for_classes bigint[] not null default '{}',       -- schools: which classes may join (empty: all)
  for_programmes bigint[] not null default '{}',    -- colleges: which programmes
  for_years smallint[] not null default '{}',       -- colleges: which years of study
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by bigint references public.staff(id) on delete set null
);
create unique index if not exists club_name_key on acad.club (school_id, lower(name)) where closed_at is null;
create index if not exists club_school_idx on acad.club (school_id);
create index if not exists club_created_by_idx on acad.club (created_by);
create index if not exists club_closed_by_idx on acad.club (closed_by);

create table if not exists acad.club_teacher (
  club_id bigint not null references acad.club(id) on delete cascade,
  staff_id bigint not null references public.staff(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade,
  primary key (club_id, staff_id)
);
create index if not exists club_teacher_staff_idx on acad.club_teacher (staff_id);
create index if not exists club_teacher_school_idx on acad.club_teacher (school_id);

create table if not exists acad.club_member (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  club_id bigint not null references acad.club(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  state text not null check (state in ('asked', 'member', 'refused', 'left', 'removed')),
  reason text check (reason is null or char_length(reason) <= 300),
  title text check (title is null or char_length(title) between 1 and 60),   -- office bearer
  asked_at timestamptz not null default now(),
  decided_by bigint references public.staff(id) on delete set null,
  joined_at timestamptz,
  ended_at timestamptz,
  portfolio_item_id bigint references acad.portfolio_item(id) on delete set null,
  portfolio_made boolean not null default false,   -- once made, an entry the student removed is not made again
  unique (club_id, student_id, academic_year_id)
);
create index if not exists club_member_club_idx on acad.club_member (club_id, academic_year_id, state);
create index if not exists club_member_student_idx on acad.club_member (student_id, academic_year_id);
create index if not exists club_member_school_idx on acad.club_member (school_id, academic_year_id, state);
create index if not exists club_member_year_idx on acad.club_member (academic_year_id);
create index if not exists club_member_item_idx on acad.club_member (portfolio_item_id);
create index if not exists club_member_decided_idx on acad.club_member (decided_by);

create table if not exists acad.club_meeting (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  club_id bigint not null references acad.club(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  on_date date not null,
  starts_at time,
  place text check (place is null or char_length(place) <= 120),
  topic text not null check (char_length(topic) between 1 and 160),
  taken_at timestamptz,
  taken_by bigint references public.staff(id) on delete set null,
  made_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists club_meeting_club_idx on acad.club_meeting (club_id, academic_year_id, on_date);
create index if not exists club_meeting_school_idx on acad.club_meeting (school_id);
create index if not exists club_meeting_year_idx on acad.club_meeting (academic_year_id);
create index if not exists club_meeting_taken_idx on acad.club_meeting (taken_by);

create table if not exists acad.club_attendance (
  meeting_id bigint not null references acad.club_meeting(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade,
  present boolean not null,
  primary key (meeting_id, student_id)
);
create index if not exists club_attendance_student_idx on acad.club_attendance (student_id);
create index if not exists club_attendance_school_idx on acad.club_attendance (school_id);

create table if not exists acad.club_post (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  club_id bigint not null references acad.club(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 3000),
  by_staff bigint references public.staff(id) on delete set null,
  by_student bigint references public.student(id) on delete set null,
  posted_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid
);
create index if not exists club_post_club_idx on acad.club_post (club_id, posted_at desc);
create index if not exists club_post_school_idx on acad.club_post (school_id);
create index if not exists club_post_staff_idx on acad.club_post (by_staff);
create index if not exists club_post_student_idx on acad.club_post (by_student);

create table if not exists acad.club_proposal (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  purpose text not null check (char_length(purpose) between 1 and 1000),
  teacher_id bigint references public.staff(id) on delete set null,
  state text not null default 'asked' check (state in ('asked', 'accepted', 'refused')),
  reason text check (reason is null or char_length(reason) <= 300),
  club_id bigint references acad.club(id) on delete set null,
  decided_by bigint references public.staff(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists club_proposal_school_idx on acad.club_proposal (school_id, state);
create index if not exists club_proposal_student_idx on acad.club_proposal (student_id);
create index if not exists club_proposal_teacher_idx on acad.club_proposal (teacher_id);
create index if not exists club_proposal_club_idx on acad.club_proposal (club_id);
create index if not exists club_proposal_decided_idx on acad.club_proposal (decided_by);

-- a club's event is an ordinary calendar event, tied to the club beside it
create table if not exists acad.club_event (
  event_id bigint primary key references public.event(id) on delete cascade,
  club_id bigint not null references acad.club(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade
);
create index if not exists club_event_club_idx on acad.club_event (club_id);
create index if not exists club_event_school_idx on acad.club_event (school_id);

-- read and written only through the functions below
do $$ declare t text; begin
  foreach t in array array['club', 'club_teacher', 'club_member', 'club_meeting', 'club_attendance', 'club_post', 'club_proposal', 'club_event'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists device_block on acad.%I', t);
    execute format('create policy device_block on acad.%I as restrictive for all using ((select app.not_device())) with check ((select app.not_device()))', t);
  end loop;
end $$;
drop trigger if exists trg_log_change on acad.club;
create trigger trg_log_change after insert or update or delete on acad.club for each row execute function public.log_change('Club');
drop trigger if exists trg_log_change on acad.club_member;
create trigger trg_log_change after insert or update of state, title, reason or delete on acad.club_member for each row execute function public.log_change('Club member');
drop trigger if exists trg_log_change on acad.club_proposal;
create trigger trg_log_change after insert or update or delete on acad.club_proposal for each row execute function public.log_change('Club proposal');

insert into comms.notification_event_type (key, label, urgent, channels, sort) values ('club', 'Clubs', false, '{email}', 76) on conflict (key) do nothing;

-- ---------------------------------------------------------------- who
create or replace function app._club_staff() returns bigint
language sql stable security definer set search_path = '' as $$
  select s.id from public.staff s where app.not_device() and s.id = app.my_staff_id() and s.school_id = public.current_school_id() and s.left_on is null
$$;
/* adds, names teachers, closes: the office and the head; in colleges the Dean of Students too */
create or replace function app._club_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select app._club_staff() is not null and not coalesce(app.is_management(), false)
     and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false)
       or (public.is_higher_ed(public.current_school_id()) and coalesce(app.has_access('student_affairs'), false)))
$$;
/* sees every club: the same, and Management (which changes nothing) */
create or replace function app._club_all() returns boolean
language sql stable security definer set search_path = '' as $$
  select app._club_manager() or (app._club_staff() is not null and coalesce(app.is_management(), false))
$$;
create or replace function app._club_runs(p_club bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from acad.club_teacher t join acad.club c on c.id = t.club_id
    where t.club_id = p_club and c.school_id = public.current_school_id() and t.staff_id = app._club_staff())
$$;
/* the signed-in student */
create or replace function app._club_me() returns bigint
language sql stable security definer set search_path = '' as $$
  select m.student_id from public.current_membership() m where app.not_device() and m.role = 'student' and m.student_id is not null and m.school_id = public.current_school_id() limit 1
$$;
/* a parent's children: schools only (as with the portfolio) */
create or replace function app._club_kids() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select g.student_id from public.current_membership() m join public.guardian_student g on g.guardian_id = m.guardian_id
   where app.not_device() and m.role = 'guardian' and m.school_id = public.current_school_id() and not public.is_higher_ed(m.school_id)
$$;
/* the club takes students like this one: their class, programme and year of study now */
create or replace function app._club_fits(p_club bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from acad.club c
     join public.student s on s.id = p_student and s.school_id = c.school_id and s.status = 'active'
     join public.student_enrollment e on e.student_id = s.id and e.status = 'active' and e.academic_year_id = app.current_year_id()
     join public.section sec on sec.id = e.section_id join public.class k on k.id = sec.class_id
   where c.id = p_club and c.school_id = public.current_school_id()
     and (c.for_classes = '{}' or k.id = any(c.for_classes))
     and (c.for_programmes = '{}' or k.programme_id = any(c.for_programmes))
     and (c.for_years = '{}' or k.year_no = any(c.for_years)))
$$;
/* office bearers plan meetings and post, in colleges and universities only */
create or replace function app._club_bearer(p_club bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_higher_ed(public.current_school_id()) and exists (select 1 from acad.club_member m join acad.club c on c.id = m.club_id
    where m.club_id = p_club and c.closed_at is null and c.school_id = public.current_school_id() and m.student_id = app._club_me()
      and m.academic_year_id = app.current_year_id() and m.state = 'member' and m.title is not null)
$$;
/* class and section of a student in a year, the only thing shown beside a name */
create or replace function app._club_class(p_student bigint, p_year bigint) returns text
language sql stable security definer set search_path = '' as $$
  select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
   where e.student_id = p_student order by (e.academic_year_id = p_year) desc, e.academic_year_id desc, (e.status = 'active') desc limit 1
$$;
/* the academic year before the current one */
create or replace function app._club_last_year() returns bigint
language sql stable security definer set search_path = '' as $$
  select p.id from public.academic_year p join public.academic_year c on c.school_id = p.school_id and c.id = app.current_year_id()
   where p.school_id = public.current_school_id() and p.start_date < c.start_date order by p.start_date desc limit 1
$$;
revoke all on function app._club_staff(), app._club_manager(), app._club_all(), app._club_runs(bigint), app._club_me(), app._club_kids(),
  app._club_fits(bigint, bigint), app._club_bearer(bigint), app._club_class(bigint, bigint), app._club_last_year() from public, anon, authenticated;

-- a student (and in schools their parents) is told; never anyone else
create or replace function app._club_tell(p_club bigint, p_student bigint, p_dedupe text, p_title text, p_body text, p_parents boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; g record;
begin
  select school_id into v_school from acad.club where id = p_club;
  perform public.notify_safe(v_school, 'club', p_dedupe, null, null, p_student, '{}'::jsonb, p_title, p_body, '/dashboard/clubs?club=' || p_club);
  if p_parents and not public.is_higher_ed(v_school) then
    for g in select guardian_id from public.guardian_student where student_id = p_student and school_id = v_school loop
      perform public.notify_safe(v_school, 'club', p_dedupe, g.guardian_id, null, null, '{}'::jsonb, p_title, p_body, '/dashboard/clubs?club=' || p_club);
    end loop;
  end if;
end $$;

-- the portfolio entry of each member this year: made once, kept up to date while the student has not changed it
create or replace function app._club_portfolio(p_club bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_year bigint := app.current_year_id(); v_teacher bigint; v_quiet text := coalesce(current_setting('audit.quiet', true), '');
begin
  select * into c from acad.club where id = p_club;
  select staff_id into v_teacher from acad.club_teacher where club_id = p_club order by staff_id limit 1;
  perform set_config('audit.quiet', 'on', true);
  with want as (
    select m.id, m.student_id, coalesce(m.title, 'Member') as title,
           least((m.joined_at at time zone 'Asia/Kolkata')::date, coalesce((m.ended_at at time zone 'Asia/Kolkata')::date, y.end_date)) as started,
           coalesce((m.ended_at at time zone 'Asia/Kolkata')::date, y.end_date) as ended, y.name as year_name,
           (select count(*) from acad.club_attendance a join acad.club_meeting t on t.id = a.meeting_id where t.club_id = m.club_id and t.academic_year_id = m.academic_year_id and a.student_id = m.student_id) as held,
           (select count(*) from acad.club_attendance a join acad.club_meeting t on t.id = a.meeting_id where t.club_id = m.club_id and t.academic_year_id = m.academic_year_id and a.student_id = m.student_id and a.present) as came
      from acad.club_member m join public.academic_year y on y.id = m.academic_year_id
     where m.club_id = p_club and m.academic_year_id = v_year and m.joined_at is not null and m.state in ('member', 'left', 'removed')),
  w as (select *, case when held > 0 then 'Attended ' || came || ' of ' || held || ' meetings, ' || year_name || '.' else 'Club year ' || year_name || '.' end as about from want),
  made as (
    insert into acad.portfolio_item (school_id, student_id, section, title, organisation, started_on, ended_on, description, verified_by, verified_at, verify_note)
    select c.school_id, w.student_id, 'activity', w.title, c.name, w.started, w.ended, w.about, v_teacher, now(), 'Added from Clubs'
      from w join acad.club_member m on m.id = w.id where not m.portfolio_made and m.state = 'member'
    returning id, student_id),
  linked as (
    update acad.club_member m set portfolio_item_id = made.id, portfolio_made = true from made
     where m.club_id = p_club and m.academic_year_id = v_year and m.student_id = made.student_id returning 1)
  update acad.portfolio_item i set title = w.title, organisation = c.name, ended_on = w.ended, description = w.about, updated_at = now()
    from w join acad.club_member m on m.id = w.id
   where i.id = m.portfolio_item_id and i.verified_at is not null   -- the student's own change stands
     and (i.title, i.organisation, i.ended_on, i.description) is distinct from (w.title, c.name, w.ended, w.about);
  perform set_config('audit.quiet', v_quiet, true);
end $$;
revoke all on function app._club_tell(bigint, bigint, text, text, text, boolean), app._club_portfolio(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------- reading
create or replace function public.club_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as materialized (
    select public.current_school_id() as school, app.current_year_id() as year, app._club_staff() as staff, app._club_me() as student,
           app._club_all() as sees_all, app._club_manager() as manager, public.is_higher_ed(public.current_school_id()) as he, app._club_last_year() as last_year),
  kids as materialized (select s.id, s.full_name from public.student s where s.id in (select app._club_kids())),
  cnt as materialized (
    select m.club_id, count(*) filter (where m.state = 'member')::int as members, count(*) filter (where m.state = 'asked')::int as asked
      from acad.club_member m, me where m.school_id = me.school and m.academic_year_id = me.year group by m.club_id),
  mine as materialized (select m.club_id, m.state, m.title from acad.club_member m, me where m.student_id = me.student and m.academic_year_id = me.year),
  stay as materialized (
    select m.club_id from acad.club_member m, me where m.student_id = me.student and m.academic_year_id = me.last_year and m.state = 'member'
       and not exists (select 1 from mine x where x.club_id = m.club_id)),
  theirs as materialized (
    select m.club_id, jsonb_agg(jsonb_build_object('name', k.full_name, 'title', m.title) order by k.full_name) as kids
      from acad.club_member m join kids k on k.id = m.student_id, me where m.academic_year_id = me.year and m.state = 'member' group by m.club_id),
  teach as materialized (
    select t.club_id, jsonb_agg(s.full_name order by s.full_name) as names, bool_or(t.staff_id = me.staff) as runs
      from acad.club_teacher t join public.staff s on s.id = t.staff_id cross join me where t.school_id = me.school group by t.club_id),
  list as (
    select c.id, c.name, c.meets, coalesce(teach.names, '[]'::jsonb) as teachers, coalesce(cnt.members, 0) as members, c.closed_at is not null as closed,
           coalesce(teach.runs, false) as runs, case when coalesce(teach.runs, false) then coalesce(cnt.asked, 0) end as waiting,
           mine.state, mine.title, stay.club_id is not null and app._club_fits(c.id, me.student) as stay, theirs.kids,
           case when me.student is not null then c.join_open and mine.state is distinct from 'member' and app._club_fits(c.id, me.student) end as open
      from acad.club c cross join me
      left join cnt on cnt.club_id = c.id left join teach on teach.club_id = c.id
      left join mine on mine.club_id = c.id left join stay on stay.club_id = c.id left join theirs on theirs.club_id = c.id
     where c.school_id = me.school
       and case
         when me.staff is not null then c.closed_at is null or me.sees_all or coalesce(teach.runs, false)
         when me.student is not null then c.closed_at is null and (mine.state in ('member', 'asked', 'refused') or app._club_fits(c.id, me.student))
         else c.closed_at is null and theirs.club_id is not null end)
  select jsonb_build_object(
    'can_add', me.manager, 'higher_ed', me.he, 'staff', me.staff is not null, 'student', me.student is not null,
    'can_propose', me.he and me.student is not null,
    'clubs', coalesce((select jsonb_agg(to_jsonb(list) order by (list.runs or coalesce(list.state, '') = 'member' or list.kids is not null) desc, list.closed, lower(list.name)) from list), '[]'::jsonb),
    'proposals', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'purpose', p.purpose, 'state', p.state, 'reason', p.reason, 'teacher_id', p.teacher_id,
                        'teacher', t.full_name, 'student', case when me.manager then s.full_name end, 'cls', case when me.manager then app._club_class(s.id, me.year) end) order by p.created_at desc)
                  from acad.club_proposal p join public.student s on s.id = p.student_id left join public.staff t on t.id = p.teacher_id
                 where p.school_id = me.school and me.he and ((me.manager and p.state = 'asked') or p.student_id = me.student)), '[]'::jsonb),
    'teachers', case when me.manager or (me.he and me.student is not null) then
                  coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from public.staff s
                             where s.school_id = me.school and s.left_on is null and s.role in ('subject_teacher', 'class_teacher', 'principal')), '[]'::jsonb) end)
  from me where me.school is not null and (me.staff is not null or me.student is not null or exists (select 1 from kids))
$$;

create or replace function public.club_open(p_club bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c acad.club; v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_staff bigint := app._club_staff();
  v_me bigint := app._club_me(); v_runs boolean; v_all boolean; v_mgr boolean; v_he boolean; v_kids bigint[]; m acad.club_member; v_as text; v_inside boolean; v_full boolean; v_stay boolean := false;
  v_members int; v_viewers bigint[];
begin
  select * into c from acad.club where id = p_club and school_id = v_school;
  if c.id is null then return null; end if;
  v_runs := app._club_runs(p_club); v_all := app._club_all(); v_mgr := app._club_manager(); v_he := public.is_higher_ed(v_school);
  v_kids := array(select x.student_id from acad.club_member x where x.club_id = p_club and x.academic_year_id = v_year and x.state = 'member' and x.student_id in (select app._club_kids()));
  if v_me is not null then select * into m from acad.club_member where club_id = p_club and student_id = v_me and academic_year_id = v_year; end if;
  if v_runs then v_as := 'runs';
  elsif v_all then v_as := 'manager';
  elsif v_staff is not null then v_as := 'staff';
  elsif v_me is not null and c.closed_at is null and m.state = 'member' then v_as := 'member';
  elsif v_me is not null and c.closed_at is null and (m.id is not null or app._club_fits(p_club, v_me)) then v_as := 'student';
  elsif cardinality(v_kids) > 0 and c.closed_at is null then v_as := 'parent';
  else return null;
  end if;
  v_full := v_as in ('runs', 'manager');
  v_inside := v_full or v_as = 'member';
  select count(*) into v_members from acad.club_member where club_id = p_club and academic_year_id = v_year and state = 'member';
  if v_me is not null and m.id is null and c.closed_at is null then
    v_stay := exists (select 1 from acad.club_member x where x.club_id = p_club and x.student_id = v_me and x.academic_year_id = app._club_last_year() and x.state = 'member') and app._club_fits(p_club, v_me);
  end if;
  v_viewers := case when v_as = 'parent' then v_kids when v_as in ('member', 'student') then array[v_me] end;
  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'about', c.about, 'meets', c.meets, 'closed', c.closed_at is not null, 'as', v_as, 'higher_ed', v_he,
    'join_open', c.join_open, 'seats', c.seats, 'members_count', v_members,
    'can_manage', v_mgr, 'can_write', (v_runs or app._club_bearer(p_club)) and c.closed_at is null,
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from acad.club_teacher t join public.staff s on s.id = t.staff_id where t.club_id = p_club), '[]'::jsonb),
    'staff', case when v_mgr then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from public.staff s
                 where s.school_id = v_school and s.left_on is null and s.role in ('subject_teacher', 'class_teacher', 'principal')), '[]'::jsonb) end,
    'for_classes', to_jsonb(c.for_classes), 'for_programmes', to_jsonb(c.for_programmes), 'for_years', to_jsonb(c.for_years),
    'who', jsonb_build_object(
      'classes', coalesce((select jsonb_agg(k.name order by k.level) from public.class k where k.id = any(c.for_classes) and k.school_id = v_school), '[]'::jsonb),
      'programmes', coalesce((select jsonb_agg(p.name order by p.name) from public.programme p where p.id = any(c.for_programmes) and p.school_id = v_school), '[]'::jsonb),
      'years', to_jsonb(c.for_years)),
    'choices', case when v_runs then jsonb_build_object(
      'classes', case when not v_he then coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.level) from public.class k where k.school_id = v_school), '[]'::jsonb) else '[]'::jsonb end,
      'programmes', case when v_he then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from public.programme p where p.school_id = v_school), '[]'::jsonb) else '[]'::jsonb end,
      'years', case when v_he then coalesce((select jsonb_agg(distinct k.year_no order by k.year_no) from public.class k where k.school_id = v_school and k.year_no is not null), '[]'::jsonb) else '[]'::jsonb end) end,
    'my', case when v_me is not null then jsonb_build_object('state', m.state, 'reason', m.reason, 'title', m.title, 'stay', v_stay,
      'can_ask', c.closed_at is null and c.join_open and coalesce(m.state, 'none') in ('none', 'refused', 'left') and not v_stay and app._club_fits(p_club, v_me),
      'full', c.seats is not null and v_members >= c.seats) end,
    'kids', case when v_as = 'parent' then coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'title', x.title) order by s.full_name) from acad.club_member x join public.student s on s.id = x.student_id
                  where x.club_id = p_club and x.academic_year_id = v_year and x.student_id = any(v_kids)), '[]'::jsonb) end,
    'members', case when v_inside then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', s.full_name, 'cls', app._club_class(s.id, v_year), 'title', x.title) order by x.title is null, x.title, s.full_name)
                 from acad.club_member x join public.student s on s.id = x.student_id where x.club_id = p_club and x.academic_year_id = v_year and x.state = 'member'), '[]'::jsonb) end,
    'requests', case when v_full then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', s.full_name, 'cls', app._club_class(s.id, v_year), 'asked', x.asked_at) order by x.asked_at)
                 from acad.club_member x join public.student s on s.id = x.student_id where x.club_id = p_club and x.academic_year_id = v_year and x.state = 'asked'), '[]'::jsonb) end,
    'not_stayed', case when v_full then (select count(*) from acad.club_member x join public.student s on s.id = x.student_id and s.status = 'active'
                 where x.club_id = p_club and x.academic_year_id = app._club_last_year() and x.state = 'member'
                   and not exists (select 1 from acad.club_member y where y.club_id = p_club and y.student_id = x.student_id and y.academic_year_id = v_year)) end,
    'meetings', case when v_as in ('runs', 'manager', 'member', 'parent') then coalesce((
        select jsonb_agg(jsonb_build_object('id', t.id, 'date', t.on_date, 'time', to_char(t.starts_at, 'HH24:MI'), 'place', t.place, 'topic', t.topic, 'taken', t.taken_at is not null,
            'present', case when v_full then (select count(*) from acad.club_attendance a where a.meeting_id = t.id and a.present) end,
            'total', case when v_full then (select count(*) from acad.club_attendance a where a.meeting_id = t.id) end,
            'came', case when v_viewers is not null then coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'present', a.present) order by s.full_name)
                      from acad.club_attendance a join public.student s on s.id = a.student_id where a.meeting_id = t.id and a.student_id = any(v_viewers)), '[]'::jsonb) end)
          order by t.on_date desc, t.starts_at desc nulls last, t.id desc)
          from acad.club_meeting t where t.club_id = p_club and t.academic_year_id = v_year), '[]'::jsonb) end,
    'posts', case when v_inside then coalesce((
        select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'at', q.posted_at, 'by', coalesce(st.full_name, su.full_name),
            'can_remove', coalesce(v_runs or q.by_staff = v_staff or (q.by_student = v_me and app._club_bearer(p_club)), false)) order by q.posted_at desc)
          from (select * from acad.club_post where club_id = p_club and removed_at is null order by posted_at desc limit 100) q
          left join public.staff st on st.id = q.by_staff left join public.student su on su.id = q.by_student), '[]'::jsonb) end,
    -- an event kept to a class or section is shown only to those it is for
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'date', e.start_date) order by e.start_date desc)
        from acad.club_event l join public.event e on e.id = l.event_id
       where l.club_id = p_club and (v_full or (e.class_id is null and e.section_id is null)
          or exists (select 1 from unnest(v_viewers) w where app._ev_fits(e.id, w)))), '[]'::jsonb),
    'pick_events', case when v_full and c.closed_at is null then coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'date', q.start_date) order by q.start_date)
        from (select e.id, e.title, e.start_date from public.event e where e.school_id = v_school and e.academic_year_id = v_year and e.event_type <> 'holiday'
                 and coalesce(e.end_date, e.start_date) >= app._ev_today() - 30 and not exists (select 1 from acad.club_event l where l.event_id = e.id)
               order by e.start_date limit 100) q), '[]'::jsonb) end,
    'years', case when v_full then coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name) order by y.start_date desc) from public.academic_year y
        where y.school_id = v_school and (y.id = v_year or exists (select 1 from acad.club_member x where x.club_id = p_club and x.academic_year_id = y.id))), '[]'::jsonb) end);
end $$;

-- ---------------------------------------------------------------- the office, the head, the Dean of Students
create or replace function app._club_name(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if char_length(v) < 2 then raise exception 'Give the club a name'; end if;
  if char_length(v) > 80 then raise exception 'The name is too long'; end if;
  return v;
end $$;
revoke all on function app._club_name(text) from public, anon, authenticated;

create or replace function app._club_set_teachers(p_club bigint, p_teachers bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_new bigint;
begin
  select * into c from acad.club where id = p_club;
  if coalesce(cardinality(p_teachers), 0) = 0 then raise exception 'Name a teacher in charge'; end if;
  if exists (select 1 from unnest(p_teachers) x where not exists (select 1 from public.staff s where s.id = x and s.school_id = c.school_id and s.left_on is null)) then
    raise exception 'Choose someone who works here'; end if;
  delete from acad.club_teacher where club_id = p_club and not staff_id = any(p_teachers);
  for v_new in insert into acad.club_teacher (club_id, staff_id, school_id) select distinct p_club, x, c.school_id from unnest(p_teachers) x on conflict do nothing returning staff_id loop
    if v_new is distinct from app.my_staff_id() then
      perform public.notify_safe(c.school_id, 'club', 'club-teacher:' || p_club || ':' || v_new, null, v_new, null, '{}'::jsonb, 'You are in charge of ' || c.name, 'Open Clubs in CampusTwin to set it up.', '/dashboard/clubs?club=' || p_club);
    end if;
  end loop;
end $$;
revoke all on function app._club_set_teachers(bigint, bigint[]) from public, anon, authenticated;

create or replace function public.club_add(p_name text, p_about text, p_teachers bigint[]) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_name text := app._club_name(p_name); v_about text := nullif(btrim(coalesce(p_about, '')), ''); v_id bigint;
begin
  if not app._club_manager() then raise exception 'Only the office or the head adds a club'; end if;
  if char_length(v_about) > 3000 then raise exception 'The description is too long'; end if;
  if exists (select 1 from acad.club where school_id = v_school and closed_at is null and lower(name) = lower(v_name)) then raise exception 'A club with this name is already there'; end if;
  insert into acad.club (school_id, name, about, created_by) values (v_school, v_name, v_about, app.my_staff_id()) returning id into v_id;
  perform app._club_set_teachers(v_id, p_teachers);
  return v_id;
end $$;

create or replace function public.club_teachers_save(p_club bigint, p_teachers bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club;
begin
  if not app._club_manager() then raise exception 'Only the office or the head names the teacher in charge'; end if;
  select * into c from acad.club where id = p_club and school_id = public.current_school_id() for update;
  if c.id is null or c.closed_at is not null then raise exception 'This club is not open'; end if;
  perform app._club_set_teachers(p_club, p_teachers);
  perform app.grad_audit(c.school_id, 'changed', 'Club', p_club, c.name || ': teacher in charge', array['teacher']);
end $$;

create or replace function public.club_close(p_club bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club;
begin
  if not app._club_manager() then raise exception 'Only the office or the head closes a club'; end if;
  select * into c from acad.club where id = p_club and school_id = public.current_school_id() for update;
  if c.id is null then raise exception 'Unknown club'; end if;
  if c.closed_at is not null then return; end if;
  update acad.club set closed_at = now(), closed_by = app.my_staff_id(), join_open = false where id = p_club;
  update acad.club_member set state = 'refused', reason = 'The club was closed', decided_by = app.my_staff_id() where club_id = p_club and state = 'asked';
end $$;

-- ---------------------------------------------------------------- the teacher in charge
create or replace function app._club_mine_to_run(p_club bigint) returns acad.club
language plpgsql security definer set search_path = '' as $$
declare c acad.club;
begin
  if not app._club_runs(p_club) then raise exception 'Only the teacher in charge does this'; end if;
  select * into c from acad.club where id = p_club for update;   -- one at a time, so the last seat goes once
  if c.closed_at is not null then raise exception 'This club is closed'; end if;
  return c;
end $$;
revoke all on function app._club_mine_to_run(bigint) from public, anon, authenticated;

create or replace function public.club_save(p_club bigint, p_name text, p_about text, p_meets text, p_open boolean, p_seats int, p_classes bigint[], p_programmes bigint[], p_years int[]) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_name text := app._club_name(p_name); v_about text := nullif(btrim(coalesce(p_about, '')), ''); v_meets text := nullif(btrim(coalesce(p_meets, '')), ''); n int;
begin
  c := app._club_mine_to_run(p_club);
  if char_length(v_about) > 3000 then raise exception 'The description is too long'; end if;
  if char_length(v_meets) > 120 then raise exception 'When it meets: keep it short'; end if;
  if exists (select 1 from acad.club where school_id = c.school_id and closed_at is null and id <> p_club and lower(name) = lower(v_name)) then raise exception 'A club with this name is already there'; end if;
  if p_seats is not null and p_seats not between 1 and 5000 then raise exception 'Seats: a number from 1, or empty for no limit'; end if;
  select count(*) into n from acad.club_member where club_id = p_club and academic_year_id = app.current_year_id() and state = 'member';
  if p_seats is not null and p_seats < n then raise exception 'There are already % members', n; end if;
  if exists (select 1 from unnest(coalesce(p_classes, '{}')) x where not exists (select 1 from public.class k where k.id = x and k.school_id = c.school_id))
     or exists (select 1 from unnest(coalesce(p_programmes, '{}')) x where not exists (select 1 from public.programme k where k.id = x and k.school_id = c.school_id))
     or exists (select 1 from unnest(coalesce(p_years, '{}')) x where x not between 1 and 6) then raise exception 'Choose who may join from the list'; end if;
  update acad.club set name = v_name, about = v_about, meets = v_meets, join_open = coalesce(p_open, false), seats = p_seats,
    for_classes = coalesce(p_classes, '{}'), for_programmes = coalesce(p_programmes, '{}'), for_years = coalesce(p_years, '{}')::smallint[] where id = p_club;
  if v_name is distinct from c.name then perform app._club_portfolio(p_club); end if;
end $$;

create or replace function public.club_decide(p_club bigint, p_members bigint[], p_accept boolean, p_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_year bigint := app.current_year_id(); v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); n int; have int; r record;
begin
  c := app._club_mine_to_run(p_club);
  if not coalesce(p_accept, false) and v_reason is null then raise exception 'Give a reason'; end if;
  if char_length(v_reason) > 300 then raise exception 'Keep the reason short'; end if;
  select count(*) into n from acad.club_member where club_id = p_club and academic_year_id = v_year and state = 'asked' and id = any(p_members);
  if n = 0 or n <> cardinality(p_members) then raise exception 'That request is not waiting any more'; end if;
  select count(*) into have from acad.club_member where club_id = p_club and academic_year_id = v_year and state = 'member';
  if p_accept and c.seats is not null and have + n > c.seats then raise exception 'Only % seats are free', greatest(c.seats - have, 0); end if;
  update acad.club_member set state = case when p_accept then 'member' else 'refused' end, reason = case when p_accept then null else v_reason end,
    joined_at = case when p_accept then now() end, ended_at = null, title = null, decided_by = app.my_staff_id() where id = any(p_members);
  if p_accept then perform app._club_portfolio(p_club); end if;
  for r in select id, student_id from acad.club_member where id = any(p_members) loop
    perform app._club_tell(p_club, r.student_id, 'club-decide:' || r.id || ':' || extract(epoch from now())::bigint,
      case when p_accept then 'Joined ' || c.name else 'Not accepted: ' || c.name end, case when p_accept then 'The request to join was accepted.' else v_reason end);
  end loop;
  return n;
end $$;

create or replace function public.club_remove(p_member bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare m acad.club_member; c acad.club; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into m from acad.club_member where id = p_member and school_id = public.current_school_id();
  c := app._club_mine_to_run(m.club_id);
  if v_reason is null then raise exception 'Give a reason'; end if;
  if char_length(v_reason) > 300 then raise exception 'Keep the reason short'; end if;
  if m.state <> 'member' or m.academic_year_id <> app.current_year_id() then raise exception 'This student is not a member'; end if;
  update acad.club_member set state = 'removed', reason = v_reason, title = null, ended_at = now(), decided_by = app.my_staff_id() where id = p_member;
  perform app._club_portfolio(m.club_id);
  perform app._club_tell(m.club_id, m.student_id, 'club-remove:' || p_member, 'Removed from ' || c.name, v_reason);
end $$;

create or replace function public.club_title(p_member bigint, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
declare m acad.club_member; c acad.club; v_title text := nullif(btrim(coalesce(p_title, '')), '');
begin
  select * into m from acad.club_member where id = p_member and school_id = public.current_school_id();
  c := app._club_mine_to_run(m.club_id);
  if char_length(v_title) > 60 then raise exception 'Keep the title short'; end if;
  if m.state <> 'member' or m.academic_year_id <> app.current_year_id() then raise exception 'This student is not a member'; end if;
  if v_title is not distinct from m.title then return; end if;
  update acad.club_member set title = v_title where id = p_member;
  perform app._club_portfolio(m.club_id);
  if v_title is not null then perform app._club_tell(m.club_id, m.student_id, 'club-title:' || p_member || ':' || md5(v_title), v_title || ' of ' || c.name, 'You were named an office bearer of the club.'); end if;
end $$;

-- ---------------------------------------------------------------- meetings, attendance, posts, events
create or replace function app._club_writer(p_club bigint) returns acad.club
language plpgsql security definer set search_path = '' as $$
declare c acad.club;
begin
  if not (app._club_runs(p_club) or app._club_bearer(p_club)) then raise exception 'Only the teacher in charge or an office bearer does this'; end if;
  select * into c from acad.club where id = p_club;
  if c.closed_at is not null then raise exception 'This club is closed'; end if;
  return c;
end $$;
revoke all on function app._club_writer(bigint) from public, anon, authenticated;

create or replace function public.club_meeting_save(p_club bigint, p_meeting bigint, p_date date, p_starts time, p_place text, p_topic text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c acad.club; t acad.club_meeting; v_topic text := btrim(coalesce(p_topic, '')); v_place text := nullif(btrim(coalesce(p_place, '')), ''); y public.academic_year; v_id bigint; r record;
begin
  c := app._club_writer(p_club);
  select * into y from public.academic_year where id = app.current_year_id();
  if v_topic = '' then raise exception 'Say what the meeting is about'; end if;
  if char_length(v_topic) > 160 or char_length(v_place) > 120 then raise exception 'Keep it short'; end if;
  if p_date is null or p_date < y.start_date or p_date > y.end_date then raise exception 'Choose a date in this academic year'; end if;
  if p_meeting is not null then
    select * into t from acad.club_meeting where id = p_meeting and club_id = p_club and academic_year_id = y.id for update;
    if t.id is null or t.taken_at is not null then raise exception 'This meeting cannot be changed'; end if;
    update acad.club_meeting set on_date = p_date, starts_at = p_starts, place = v_place, topic = v_topic where id = p_meeting;
    v_id := p_meeting;
  else
    if (select count(*) from acad.club_meeting where club_id = p_club and academic_year_id = y.id) >= 300 then raise exception 'Too many meetings this year'; end if;
    insert into acad.club_meeting (school_id, club_id, academic_year_id, on_date, starts_at, place, topic, made_by)
    values (c.school_id, p_club, y.id, p_date, p_starts, v_place, v_topic, auth.uid()) returning id into v_id;
  end if;
  if p_date >= app._ev_today() and (p_meeting is null or (t.on_date, t.starts_at, t.place) is distinct from (p_date, p_starts, v_place)) then
    for r in select student_id from acad.club_member where club_id = p_club and academic_year_id = y.id and state = 'member' loop
      perform app._club_tell(p_club, r.student_id, 'club-meet:' || v_id || ':' || p_date || ':' || coalesce(p_starts::text, ''), c.name || ' meets on ' || to_char(p_date, 'DD Mon'),
        concat_ws(', ', v_topic, to_char(p_starts, 'FMHH12:MI am'), v_place));
    end loop;
  end if;
  return v_id;
end $$;

create or replace function public.club_meeting_remove(p_meeting bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t acad.club_meeting;
begin
  select * into t from acad.club_meeting where id = p_meeting and school_id = public.current_school_id() for update;
  perform app._club_writer(t.club_id);
  if t.taken_at is not null then raise exception 'Attendance is taken, so the meeting stays on record'; end if;
  delete from acad.club_meeting where id = p_meeting;
end $$;

/* who to mark: the members now, and anyone already marked for this meeting */
create or replace function public.club_register(p_meeting bigint) returns table (id bigint, name text, class_label text, present boolean)
language plpgsql stable security definer set search_path = '' as $$
declare t acad.club_meeting;
begin
  select * into t from acad.club_meeting x where x.id = p_meeting and x.school_id = public.current_school_id();
  if t.id is null or not (app._club_runs(t.club_id) or app._club_all()) then raise exception 'Only the teacher in charge sees the register'; end if;
  return query
    select s.id, s.full_name, app._club_class(s.id, t.academic_year_id), a.present
      from (select m.student_id as sid from acad.club_member m where t.taken_at is null and m.club_id = t.club_id and m.academic_year_id = t.academic_year_id and m.state = 'member'
            union select m.student_id from acad.club_member m where m.club_id = t.club_id and m.academic_year_id = t.academic_year_id and m.state = 'member' and m.joined_at::date <= t.on_date
            union select x.student_id from acad.club_attendance x where x.meeting_id = p_meeting) q
      join public.student s on s.id = q.sid left join acad.club_attendance a on a.meeting_id = p_meeting and a.student_id = s.id
     order by 3 nulls last, 2, 1;
end $$;

create or replace function public.club_attendance_save(p_meeting bigint, p_present bigint[], p_absent bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare t acad.club_meeting; c acad.club; n int;
begin
  select * into t from acad.club_meeting where id = p_meeting and school_id = public.current_school_id();
  c := app._club_mine_to_run(t.club_id);
  if t.on_date > app._ev_today() then raise exception 'The meeting has not happened yet'; end if;
  if t.academic_year_id <> app.current_year_id() then raise exception 'That academic year is over'; end if;
  if exists (select 1 from unnest(coalesce(p_present, '{}') || coalesce(p_absent, '{}')) x
              where not exists (select 1 from acad.club_member m where m.club_id = t.club_id and m.academic_year_id = t.academic_year_id and m.student_id = x and m.joined_at is not null)) then
    raise exception 'Someone in the list is not a member'; end if;
  if coalesce(cardinality(p_present), 0) + coalesce(cardinality(p_absent), 0) = 0 then raise exception 'Mark at least one member'; end if;
  insert into acad.club_attendance (meeting_id, student_id, school_id, present)
  select distinct on (q.sid) p_meeting, q.sid, c.school_id, q.here from (
    select x as sid, true as here from unnest(coalesce(p_present, '{}')) x union all select x, false from unnest(coalesce(p_absent, '{}')) x) q
   order by q.sid, q.here desc
  on conflict (meeting_id, student_id) do update set present = excluded.present;
  get diagnostics n = row_count;
  update acad.club_meeting set taken_at = now(), taken_by = app.my_staff_id() where id = p_meeting;
  perform app._club_portfolio(t.club_id);
  perform app.grad_audit(c.school_id, 'changed', 'Club attendance', p_meeting, c.name || ', ' || to_char(t.on_date, 'DD Mon YYYY'), array['attendance']);
  return n;
end $$;

/* from the teacher in charge, the office or the head; in colleges also from office bearers. No replies. */
create or replace function public.club_post_add(p_club bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_body text := btrim(coalesce(p_body, '')); v_id bigint; v_staff bigint := app._club_staff(); v_stu bigint; r record;
begin
  select * into c from acad.club where id = p_club and school_id = public.current_school_id();
  if c.id is null or not (app._club_runs(p_club) or app._club_manager() or app._club_bearer(p_club)) then raise exception 'You cannot post to this club'; end if;
  if c.closed_at is not null then raise exception 'This club is closed'; end if;
  if v_staff is null then v_stu := app._club_me(); end if;
  if v_body = '' then raise exception 'Write the message'; end if;
  if char_length(v_body) > 3000 then raise exception 'The message is too long'; end if;
  if (select count(*) from acad.club_post where club_id = p_club and posted_at > now() - interval '1 hour') >= 20 then raise exception 'Too many posts in an hour. Try again later'; end if;
  insert into acad.club_post (school_id, club_id, body, by_staff, by_student) values (c.school_id, p_club, v_body, v_staff, v_stu) returning id into v_id;
  for r in select student_id from acad.club_member where club_id = p_club and academic_year_id = app.current_year_id() and state = 'member' and student_id is distinct from v_stu loop
    perform app._club_tell(p_club, r.student_id, 'club-post:' || v_id, 'New in ' || c.name, left(v_body, 140), false);
  end loop;
  return v_id;
end $$;

create or replace function public.club_post_remove(p_post bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare q acad.club_post; v_staff bigint := app._club_staff();
begin
  select * into q from acad.club_post where id = p_post and school_id = public.current_school_id();
  if q.id is null or not coalesce(app._club_runs(q.club_id) or q.by_staff = v_staff or (q.by_student = app._club_me() and app._club_bearer(q.club_id)), false) then
    raise exception 'Only the teacher in charge removes this post'; end if;
  update acad.club_post set removed_at = now(), removed_by = auth.uid() where id = p_post and removed_at is null;
  if found then perform app.grad_audit(q.school_id, 'removed', 'Club post', p_post, (select name from acad.club where id = q.club_id), array['post']); end if;
end $$;

/* ties an event already in the calendar to the club; it changes nothing in the event and opens nothing to anyone */
create or replace function public.club_event_link(p_club bigint, p_event bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club; e public.event;
begin
  select * into c from acad.club where id = p_club and school_id = public.current_school_id();
  if c.id is null or not (app._club_runs(p_club) or app._club_manager()) then raise exception 'Only the teacher in charge or the office does this'; end if;
  if c.closed_at is not null then raise exception 'This club is closed'; end if;
  if p_on then
    select * into e from public.event where id = p_event and school_id = c.school_id;
    if e.id is null or e.event_type = 'holiday' then raise exception 'Choose an event from the calendar'; end if;
    insert into acad.club_event (event_id, club_id, school_id) values (p_event, p_club, c.school_id) on conflict (event_id) do nothing;
    if not exists (select 1 from acad.club_event where event_id = p_event and club_id = p_club) then raise exception 'This event already belongs to another club'; end if;
  else
    delete from acad.club_event where event_id = p_event and club_id = p_club;
  end if;
end $$;

-- ---------------------------------------------------------------- students
create or replace function public.club_ask(p_club bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_me bigint := app._club_me(); v_year bigint := app.current_year_id(); m acad.club_member; v_name text; r record;
begin
  if v_me is null then raise exception 'Only a student asks to join'; end if;
  select * into c from acad.club where id = p_club and school_id = public.current_school_id() for update;
  if c.id is null or c.closed_at is not null then raise exception 'This club is not open'; end if;
  select * into m from acad.club_member where club_id = p_club and student_id = v_me and academic_year_id = v_year;
  if m.state in ('member', 'asked') then return; end if;
  if m.state = 'removed' then raise exception 'You were removed from this club this year'; end if;
  if not c.join_open then raise exception 'This club is not taking requests now'; end if;
  if not app._club_fits(p_club, v_me) then raise exception 'This club is not open to your class'; end if;
  if c.seats is not null and (select count(*) from acad.club_member where club_id = p_club and academic_year_id = v_year and state = 'member') >= c.seats then raise exception 'All the seats are taken'; end if;
  insert into acad.club_member (school_id, club_id, student_id, academic_year_id, state) values (c.school_id, p_club, v_me, v_year, 'asked')
  on conflict (club_id, student_id, academic_year_id) do update set state = 'asked', reason = null, title = null, asked_at = now(), ended_at = null;
  select full_name into v_name from public.student where id = v_me;
  for r in select staff_id from acad.club_teacher where club_id = p_club loop
    perform public.notify_safe(c.school_id, 'club', 'club-ask:' || p_club || ':' || v_me || ':' || app._ev_today(), null, r.staff_id, null, '{}'::jsonb, v_name || ' asks to join ' || c.name, 'Accept or refuse it in Clubs.', '/dashboard/clubs?club=' || p_club);
  end loop;
end $$;

/* leaves the club, or takes back a request */
create or replace function public.club_leave(p_club bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := app._club_me(); m acad.club_member;
begin
  select * into m from acad.club_member where club_id = p_club and student_id = v_me and academic_year_id = app.current_year_id() and school_id = public.current_school_id() for update;
  if m.id is null or m.state not in ('member', 'asked') then raise exception 'You are not in this club'; end if;
  if m.state = 'asked' then
    if m.joined_at is null then delete from acad.club_member where id = m.id;
    else update acad.club_member set state = 'left' where id = m.id; end if;   -- was a member earlier this year: the record stays
    return;
  end if;
  update acad.club_member set state = 'left', title = null, ended_at = now() where id = m.id;
  perform app._club_portfolio(p_club);
end $$;

/* a new year: last year's member says they stay. Nothing is carried over by itself. */
create or replace function public.club_stay(p_club bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_me bigint := app._club_me(); v_year bigint := app.current_year_id();
begin
  select * into c from acad.club where id = p_club and school_id = public.current_school_id() for update;
  if v_me is null or c.id is null or c.closed_at is not null then raise exception 'This club is not open'; end if;
  if exists (select 1 from acad.club_member where club_id = p_club and student_id = v_me and academic_year_id = v_year) then return; end if;
  if not exists (select 1 from acad.club_member where club_id = p_club and student_id = v_me and academic_year_id = app._club_last_year() and state = 'member') then raise exception 'You were not a member last year'; end if;
  if not app._club_fits(p_club, v_me) then raise exception 'This club is not open to your class'; end if;
  if c.seats is not null and (select count(*) from acad.club_member where club_id = p_club and academic_year_id = v_year and state = 'member') >= c.seats then raise exception 'All the seats are taken'; end if;
  insert into acad.club_member (school_id, club_id, student_id, academic_year_id, state, joined_at) values (c.school_id, p_club, v_me, v_year, 'member', now());
  perform app._club_portfolio(p_club);
end $$;

-- ---------------------------------------------------------------- a new club proposed by a student (colleges and universities)
create or replace function public.club_propose(p_name text, p_purpose text, p_teacher bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app._club_me(); v_name text := app._club_name(p_name); v_purpose text := btrim(coalesce(p_purpose, '')); v_id bigint;
begin
  if v_me is null or not public.is_higher_ed(v_school) then raise exception 'Only college students propose a club'; end if;
  if v_purpose = '' then raise exception 'Say what the club is for'; end if;
  if char_length(v_purpose) > 1000 then raise exception 'Keep it under 1000 letters'; end if;
  if p_teacher is null or not exists (select 1 from public.staff s where s.id = p_teacher and s.school_id = v_school and s.left_on is null) then raise exception 'Choose a teacher'; end if;
  if (select count(*) from acad.club_proposal where student_id = v_me and state = 'asked') >= 3 then raise exception 'You already have three proposals waiting'; end if;
  insert into acad.club_proposal (school_id, student_id, name, purpose, teacher_id) values (v_school, v_me, v_name, v_purpose, p_teacher) returning id into v_id;
  return v_id;
end $$;

create or replace function public.club_proposal_decide(p_proposal bigint, p_accept boolean, p_reason text default null, p_teacher bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p acad.club_proposal; v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); v_club bigint;
begin
  if not app._club_manager() then raise exception 'Only the office or the head decides a proposal'; end if;
  select * into p from acad.club_proposal where id = p_proposal and school_id = public.current_school_id() for update;
  if p.id is null or p.state <> 'asked' then raise exception 'This proposal is already decided'; end if;
  if not coalesce(p_accept, false) and v_reason is null then raise exception 'Give a reason'; end if;
  if char_length(v_reason) > 300 then raise exception 'Keep the reason short'; end if;
  if p_accept then v_club := public.club_add(p.name, p.purpose, array[coalesce(p_teacher, p.teacher_id)]); end if;
  update acad.club_proposal set state = case when p_accept then 'accepted' else 'refused' end, reason = case when p_accept then null else v_reason end, club_id = v_club,
    decided_by = app.my_staff_id(), decided_at = now() where id = p_proposal;
  perform public.notify_safe(p.school_id, 'club', 'club-proposal:' || p.id, null, null, p.student_id, '{}'::jsonb,
    case when p_accept then p.name || ' is now a club' else 'Club not accepted: ' || p.name end, case when p_accept then 'Your proposal was accepted.' else v_reason end, '/dashboard/clubs');
  return v_club;
end $$;

-- ---------------------------------------------------------------- the year's report of one club
create or replace function public.club_report(p_club bigint, p_year bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c acad.club; y public.academic_year;
begin
  select * into c from acad.club where id = p_club and school_id = public.current_school_id();
  if c.id is null or not (app._club_runs(p_club) or app._club_all()) then raise exception 'Only the teacher in charge or the office sees the report'; end if;
  select * into y from public.academic_year where id = p_year and school_id = c.school_id;
  if y.id is null then raise exception 'Unknown year'; end if;
  return jsonb_build_object('name', c.name, 'year', y.name,
    'teachers', coalesce((select jsonb_agg(s.full_name order by s.full_name) from acad.club_teacher t join public.staff s on s.id = t.staff_id where t.club_id = p_club), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'cls', app._club_class(s.id, y.id), 'title', m.title, 'state', m.state,
          'came', coalesce(a.came, 0), 'held', coalesce(a.held, 0)) order by m.title is null, m.title, s.full_name)
        from acad.club_member m join public.student s on s.id = m.student_id
        left join (select x.student_id, count(*) as held, count(*) filter (where x.present) as came from acad.club_attendance x join acad.club_meeting t on t.id = x.meeting_id
                    where t.club_id = p_club and t.academic_year_id = y.id group by x.student_id) a on a.student_id = m.student_id
       where m.club_id = p_club and m.academic_year_id = y.id and m.joined_at is not null and m.state <> 'asked'), '[]'::jsonb),
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('date', t.on_date, 'topic', t.topic,
          'present', (select count(*) from acad.club_attendance x where x.meeting_id = t.id and x.present),
          'total', (select count(*) from acad.club_attendance x where x.meeting_id = t.id)) order by t.on_date, t.id)
        from acad.club_meeting t where t.club_id = p_club and t.academic_year_id = y.id and t.taken_at is not null), '[]'::jsonb),
    'average', (select round(100.0 * count(*) filter (where x.present) / nullif(count(*), 0)) from acad.club_attendance x join acad.club_meeting t on t.id = x.meeting_id
                 where t.club_id = p_club and t.academic_year_id = y.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('date', e.start_date, 'title', e.title) order by e.start_date)
        from acad.club_event l join public.event e on e.id = l.event_id where l.club_id = p_club and (e.academic_year_id = y.id or e.start_date between y.start_date and y.end_date)), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- at the start of a year, last year's members are asked once
create or replace function public.club_ask_to_stay_daily() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select c.id as club, c.name, c.school_id, m.student_id, y.id as year
      from public.academic_year y
      join lateral (select p.id from public.academic_year p where p.school_id = y.school_id and p.start_date < y.start_date order by p.start_date desc limit 1) prev on true
      join acad.club_member m on m.school_id = y.school_id and m.academic_year_id = prev.id and m.state = 'member'
      join acad.club c on c.id = m.club_id and c.closed_at is null
      join public.student s on s.id = m.student_id and s.status = 'active'
     where y.is_current and y.start_date <= app._ev_today() and y.start_date > app._ev_today() - 60
       and exists (select 1 from public.student_enrollment e where e.student_id = m.student_id and e.academic_year_id = y.id and e.status = 'active')
       and not exists (select 1 from acad.club_member z where z.club_id = m.club_id and z.student_id = m.student_id and z.academic_year_id = y.id)
  loop
    if public.notify_safe(r.school_id, 'club', 'club-stay:' || r.club || ':' || r.student_id || ':' || r.year, null, null, r.student_id, '{}'::jsonb,
        'Stay in ' || r.name || '?', 'A new year has started. Open Clubs to stay on.', '/dashboard/clubs?club=' || r.club) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.club_ask_to_stay_daily() from public, anon, authenticated;
grant execute on function public.club_ask_to_stay_daily() to service_role;
select cron.schedule('club-ask-to-stay-daily', '40 3 * * *', 'select public.club_ask_to_stay_daily()');

do $$ declare f text; begin
  foreach f in array array['club_list()', 'club_open(bigint)', 'club_add(text, text, bigint[])', 'club_teachers_save(bigint, bigint[])', 'club_close(bigint)',
    'club_save(bigint, text, text, text, boolean, int, bigint[], bigint[], int[])', 'club_decide(bigint, bigint[], boolean, text)', 'club_remove(bigint, text)', 'club_title(bigint, text)',
    'club_meeting_save(bigint, bigint, date, time, text, text)', 'club_meeting_remove(bigint)', 'club_register(bigint)', 'club_attendance_save(bigint, bigint[], bigint[])',
    'club_post_add(bigint, text)', 'club_post_remove(bigint)', 'club_event_link(bigint, bigint, boolean)', 'club_ask(bigint)', 'club_leave(bigint)', 'club_stay(bigint)',
    'club_propose(text, text, bigint)', 'club_proposal_decide(bigint, boolean, text, bigint)', 'club_report(bigint, bigint)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
