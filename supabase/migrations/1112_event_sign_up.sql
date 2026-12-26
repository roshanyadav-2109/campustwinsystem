-- 1112: campus events with sign-up, a mark of who came, feedback and a report (Digii comparison, rows 108 and 109). All editions.
-- The calendar (public.event) stays the one list of events and is not changed: an event may now also have a sign-up beside it
-- (place, time, seats, who may join, last date, who runs it). Students sign up; in schools the parent can sign the child up, and
-- parents can come themselves when the event is for them. The person who runs it marks who came; those who came can say how it
-- was; and the report for the file (NAAC) is made from that. Forms (0210) go to whole classes and cannot be kept to the people
-- who came, so the feedback is kept here.

create table if not exists acad.event_sign_up (
  event_id bigint primary key references public.event(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade,
  place text check (place is null or char_length(place) <= 160),
  starts_at time,
  ends_at time,
  seats int check (seats is null or seats between 1 and 100000),
  join_by date,
  for_students boolean not null default true,
  for_parents boolean not null default false,
  is_open boolean not null default true,
  organiser_id bigint references public.staff(id) on delete set null,
  guests text check (guests is null or char_length(guests) <= 1000),
  summary text check (summary is null or char_length(summary) <= 6000),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (for_students or for_parents)
);
create index if not exists event_sign_up_school_idx on acad.event_sign_up (school_id);
create index if not exists event_sign_up_organiser_idx on acad.event_sign_up (organiser_id);
create table if not exists acad.event_guest (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  event_id bigint not null references acad.event_sign_up(event_id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  guardian_id bigint references public.guardian(id) on delete cascade,   -- filled: this parent comes; empty: the student comes
  joined_at timestamptz not null default now(),
  came boolean,
  marked_by bigint references public.staff(id) on delete set null,
  marked_at timestamptz,
  rating smallint check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  said_at timestamptz
);
create unique index if not exists event_guest_student_key on acad.event_guest (event_id, student_id) where guardian_id is null;
create unique index if not exists event_guest_parent_key on acad.event_guest (event_id, guardian_id) where guardian_id is not null;
create index if not exists event_guest_person_idx on acad.event_guest (student_id);
create index if not exists event_guest_school_idx on acad.event_guest (school_id);
create index if not exists event_guest_guardian_idx on acad.event_guest (guardian_id) where guardian_id is not null;
-- read and written only through the functions below
alter table acad.event_sign_up enable row level security;
alter table acad.event_guest enable row level security;
revoke all on acad.event_sign_up, acad.event_guest from public, anon, authenticated;
grant all on acad.event_sign_up, acad.event_guest to service_role;
drop policy if exists tenant_isolation on acad.event_sign_up;
create policy tenant_isolation on acad.event_sign_up as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on acad.event_guest;
create policy tenant_isolation on acad.event_guest as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));

insert into comms.notification_event_type (key, label, urgent, channels, sort) values ('campus_event', 'Events I signed up for', false, '{email}', 75) on conflict (key) do nothing;

/* those who keep the calendar today */
create or replace function app._ev_keeper() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and app.my_staff_id() is not null and not coalesce(app.is_management(), false)
     and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_erp_coordinator(), false) or coalesce(app.is_main_admin_here(), false))
$$;
/* runs this event: the keepers and the person named for it */
create or replace function app._ev_runs(p_event bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and exists (select 1 from acad.event_sign_up u where u.event_id = p_event and u.school_id = public.current_school_id()
    and (app._ev_keeper() or (u.organiser_id is not null and u.organiser_id = app.my_staff_id())))
$$;
/* the event is for this student: the whole institution, their class or their section, this year */
create or replace function app._ev_fits(p_event bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event e join public.student s on s.id = p_student and s.school_id = e.school_id and s.status = 'active'
    where e.id = p_event and ((e.class_id is null and e.section_id is null)
      or exists (select 1 from public.student_enrollment en join public.section sec on sec.id = en.section_id
                  where en.student_id = s.id and en.status = 'active' and en.academic_year_id = e.academic_year_id and (en.section_id = e.section_id or (e.section_id is null and sec.class_id = e.class_id)))))
$$;
/* the children (or self) the signed-in person signs up: a student for themself, a parent for a child in schools only */
create or replace function app._ev_mine() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select m.student_id from public.current_membership() m where m.role = 'student' and m.student_id is not null
  union select g.student_id from public.current_membership() m join public.guardian_student g on g.guardian_id = m.guardian_id
   where m.role = 'guardian' and not coalesce(public.is_higher_ed(public.current_school_id()), false)
$$;
create or replace function app._ev_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
revoke all on function app._ev_keeper(), app._ev_runs(bigint), app._ev_fits(bigint, bigint), app._ev_mine(), app._ev_today() from public, anon, authenticated;

create or replace function public.event_sign_up_save(p_event bigint, p_place text, p_starts time, p_ends time, p_seats int, p_join_by date, p_students boolean, p_parents boolean, p_open boolean, p_organiser bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); e public.event; n int; v_place text := nullif(btrim(coalesce(p_place, '')), ''); u acad.event_sign_up;
begin
  if not app._ev_keeper() then raise exception 'Only the head or the office set up a sign-up'; end if;
  select * into e from public.event where id = p_event and school_id = v_school;
  if e.id is null then raise exception 'Unknown event'; end if;
  if e.event_type = 'holiday' then raise exception 'A holiday has no sign-up'; end if;
  if not coalesce(p_students, false) and not coalesce(p_parents, false) then raise exception 'Choose who may join'; end if;
  if coalesce(p_parents, false) and public.is_higher_ed(v_school) then raise exception 'Only students sign up in colleges'; end if;
  if char_length(v_place) > 160 then raise exception 'The place is too long'; end if;
  if p_seats is not null and p_seats not between 1 and 100000 then raise exception 'Seats: a number from 1, or empty for no limit'; end if;
  if p_join_by is not null and p_join_by > coalesce(e.end_date, e.start_date) then raise exception 'The last date to sign up is after the event'; end if;
  if p_starts is not null and p_ends is not null and p_ends <= p_starts and coalesce(e.end_date, e.start_date) = e.start_date then raise exception 'The event ends before it starts'; end if;
  if p_organiser is not null and not exists (select 1 from public.staff s where s.id = p_organiser and s.school_id = v_school and s.left_on is null) then raise exception 'Choose someone who works here'; end if;
  select * into u from acad.event_sign_up where event_id = p_event for update;
  select count(*) into n from acad.event_guest where event_id = p_event;
  if p_seats is not null and p_seats < n then raise exception '% people have already signed up', n; end if;
  if u.event_id is not null and ((u.for_students and not p_students and exists (select 1 from acad.event_guest where event_id = p_event and guardian_id is null))
      or (u.for_parents and not coalesce(p_parents, false) and exists (select 1 from acad.event_guest where event_id = p_event and guardian_id is not null))) then raise exception 'Some of them have already signed up'; end if;
  insert into acad.event_sign_up (event_id, school_id, place, starts_at, ends_at, seats, join_by, for_students, for_parents, is_open, organiser_id, created_by)
  values (p_event, v_school, v_place, p_starts, p_ends, p_seats, p_join_by, coalesce(p_students, false), coalesce(p_parents, false), coalesce(p_open, true), p_organiser, app.my_staff_id())
  on conflict (event_id) do update set place = excluded.place, starts_at = excluded.starts_at, ends_at = excluded.ends_at, seats = excluded.seats, join_by = excluded.join_by,
    for_students = excluded.for_students, for_parents = excluded.for_parents, is_open = excluded.is_open, organiser_id = excluded.organiser_id;
  perform app.grad_audit(v_school, case when u.event_id is null then 'added' else 'changed' end, 'Event sign-up', p_event, e.title, array['sign-up']);
  if p_organiser is not null and p_organiser is distinct from u.organiser_id and p_organiser is distinct from app.my_staff_id() then
    perform public.notify_safe(v_school, 'campus_event', 'event-run:' || p_event || ':' || p_organiser, null, p_organiser, null, '{}'::jsonb, 'You run ' || e.title, 'You mark who came and write its report in the calendar.', '/dashboard/calendar?event=' || p_event);
  end if;
end $$;

/* every event with a sign-up that the signed-in person can see in their calendar */
create or replace function public.event_sign_ups() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as materialized (select app._ev_keeper() as keeper, app.my_staff_id() as staff, app.my_guardian_id() as guardian, app.is_management() as mgmt),
  mine as materialized (select s.id, s.full_name from public.student s where s.id in (select app._ev_mine())),
  ev as materialized (
    select u.*, e.title, e.start_date, coalesce(e.end_date, e.start_date) as last_day,
           (me.keeper or (u.organiser_id is not null and u.organiser_id = me.staff)) as runs,
           (select count(*)::int from acad.event_guest g where g.event_id = u.event_id) as taken
      from acad.event_sign_up u join public.event e on e.id = u.event_id cross join me
     where u.school_id = public.current_school_id() and app.not_device()
       and (me.keeper or u.organiser_id = me.staff or me.mgmt or (e.class_id is null and e.section_id is null)
         or (e.class_id is not null and app.sees_class(e.class_id)) or (e.section_id is not null and app.sees_section(e.section_id))))
  select coalesce(jsonb_object_agg(ev.event_id::text, jsonb_build_object(
    'place', ev.place, 'starts', to_char(ev.starts_at, 'HH24:MI'), 'ends', to_char(ev.ends_at, 'HH24:MI'), 'seats', ev.seats, 'taken', case when ev.seats is not null or ev.runs then ev.taken end, 'join_by', ev.join_by,
    'students', ev.for_students, 'parents', ev.for_parents, 'open', ev.is_open and app._ev_today() <= coalesce(ev.join_by, ev.start_date), 'is_open', ev.is_open, 'over', ev.last_day < app._ev_today(), 'begun', ev.start_date <= app._ev_today(),
    'organiser', (select st.full_name from public.staff st where st.id = ev.organiser_id), 'organiser_id', case when ev.runs then ev.organiser_id end, 'runs', ev.runs, 'keeper', (select keeper from me),
    'people', coalesce((select jsonb_agg(jsonb_build_object('student_id', m.id, 'name', m.full_name, 'reg', g.id, 'came', g.came, 'said', g.said_at is not null) order by m.full_name)
                from mine m left join acad.event_guest g on g.event_id = ev.event_id and g.student_id = m.id and g.guardian_id is null
               where ev.for_students and (g.id is not null or app._ev_fits(ev.event_id, m.id))), '[]'::jsonb),
    'parent', case when ev.for_parents and (select guardian from me) is not null and exists (select 1 from mine m where app._ev_fits(ev.event_id, m.id))
                then coalesce((select jsonb_build_object('reg', g.id, 'came', g.came, 'said', g.said_at is not null) from acad.event_guest g where g.event_id = ev.event_id and g.guardian_id = (select guardian from me)), '{"reg": null}'::jsonb) end)), '{}'::jsonb)
  from ev
$$;

/* p_parent: the parent comes themself (schools); otherwise the student comes */
create or replace function public.event_join(p_event bigint, p_student bigint, p_parent boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); u acad.event_sign_up; e public.event; v_guardian bigint := app.my_guardian_id(); v_id bigint; v_who bigint;
begin
  if not coalesce(app.not_device(), false) then raise exception 'Sign in to join'; end if;
  select * into u from acad.event_sign_up where event_id = p_event and school_id = v_school for update;   -- one at a time, so the last seat goes once
  if u.event_id is null then raise exception 'This event has no sign-up'; end if;
  select * into e from public.event where id = p_event;
  if coalesce(p_parent, false) then
    if not u.for_parents or v_guardian is null then raise exception 'This event is not open to parents'; end if;
    select x into v_who from app._ev_mine() x where app._ev_fits(p_event, x) order by (x = p_student) desc nulls last, x limit 1;
    if v_who is null then raise exception 'This event is not for your child''s class'; end if;
  else
    if not u.for_students then raise exception 'This event is not open to students'; end if;
    select x into v_who from app._ev_mine() x where x = p_student;
    if v_who is null then raise exception 'You can sign up only yourself or your own child'; end if;
    if not app._ev_fits(p_event, v_who) then raise exception 'This event is not for this class'; end if;
  end if;
  if not u.is_open or app._ev_today() > coalesce(u.join_by, e.start_date) then raise exception 'Sign-up is closed'; end if;
  select g.id into v_id from acad.event_guest g where g.event_id = p_event and case when coalesce(p_parent, false) then g.guardian_id = v_guardian else g.student_id = v_who and g.guardian_id is null end;
  if v_id is not null then return v_id; end if;
  if u.seats is not null and (select count(*) from acad.event_guest g where g.event_id = p_event) >= u.seats then raise exception 'All the seats are taken'; end if;
  insert into acad.event_guest (school_id, event_id, student_id, guardian_id) values (v_school, p_event, v_who, case when coalesce(p_parent, false) then v_guardian end) returning id into v_id;
  return v_id;
end $$;

/* the signed-in person's own row: theirs, their child's, or as the parent who comes */
create or replace function app._ev_my_guest(p_guest bigint) returns acad.event_guest
language sql stable security definer set search_path = '' as $$
  select g.* from acad.event_guest g where g.id = p_guest and g.school_id = public.current_school_id() and app.not_device()
    and case when g.guardian_id is null then g.student_id in (select app._ev_mine()) else g.guardian_id = app.my_guardian_id() end
$$;
revoke all on function app._ev_my_guest(bigint) from public, anon, authenticated;

create or replace function public.event_leave(p_guest bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare g acad.event_guest; u acad.event_sign_up; v_day date;
begin
  g := app._ev_my_guest(p_guest);
  if g.id is null then raise exception 'You are not signed up'; end if;
  select * into u from acad.event_sign_up where event_id = g.event_id; select start_date into v_day from public.event where id = g.event_id;
  if g.came is not null or app._ev_today() > coalesce(u.join_by, v_day) then raise exception 'It is too late to cancel here. Tell the organiser'; end if;
  delete from acad.event_guest where id = p_guest;
end $$;

create or replace function public.event_say(p_guest bigint, p_rating int, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare g acad.event_guest; v_text text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  g := app._ev_my_guest(p_guest);
  if g.id is null or g.came is not true then raise exception 'Only those who came can say how it was'; end if;
  if g.said_at is not null then raise exception 'You have already answered'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Choose from 1 to 5'; end if;
  if char_length(v_text) > 1000 then raise exception 'Keep it under 1000 letters'; end if;
  update acad.event_guest set rating = p_rating, comment = v_text, said_at = now() where id = p_guest;
end $$;

create or replace function public.event_people(p_event bigint) returns table (id bigint, name text, number text, class_label text, parent text, gender text, joined_at timestamptz, came boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app._ev_runs(p_event) then raise exception 'Only the person who runs the event sees who signed up'; end if;
  return query select g.id, s.full_name, coalesce(s.university_reg_no, s.admission_no), (select c.name || '-' || sec.name from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
       where en.student_id = s.id order by (en.academic_year_id = e.academic_year_id) desc, en.academic_year_id desc, (en.status = 'active') desc limit 1), gu.full_name, s.gender::text, g.joined_at, g.came
    from acad.event_guest g join public.event e on e.id = g.event_id join public.student s on s.id = g.student_id left join public.guardian gu on gu.id = g.guardian_id
   where g.event_id = p_event order by 4 nulls last, s.full_name, g.id;
end $$;

/* p_came: true came, false did not, null not marked */
create or replace function public.event_mark(p_event bigint, p_guests bigint[], p_came boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); e public.event; n int; g record;
begin
  if not app._ev_runs(p_event) then raise exception 'Only the person who runs the event marks who came'; end if;
  select * into e from public.event where id = p_event;
  if e.start_date > app._ev_today() then raise exception 'The event has not started yet'; end if;
  if exists (select 1 from unnest(coalesce(p_guests, '{}')) x where not exists (select 1 from acad.event_guest q where q.id = x and q.event_id = p_event)) then raise exception 'Someone in the list did not sign up for this event'; end if;
  if p_came is not true and exists (select 1 from acad.event_guest q where q.id = any(p_guests) and q.said_at is not null) then raise exception 'Someone has already said how it was, so they came'; end if;
  update acad.event_guest q set came = p_came, marked_by = app.my_staff_id(), marked_at = now() where q.id = any(p_guests) and q.came is distinct from p_came;
  get diagnostics n = row_count;
  if p_came then
    for g in select q.id, q.student_id, q.guardian_id from acad.event_guest q where q.id = any(p_guests) and q.said_at is null loop
      perform public.notify_safe(v_school, 'campus_event', 'event-say:' || g.id, g.guardian_id, null, case when g.guardian_id is null then g.student_id end, '{}'::jsonb, 'How was ' || e.title || '?', 'Tell us in the calendar. Your name is not shown.', '/dashboard/calendar?event=' || p_event);
    end loop;
  end if;
  if n > 0 then perform app.grad_audit(v_school, 'changed', 'Event sign-up', p_event, e.title || ': ' || n || case when p_came then ' came' when p_came is false then ' did not come' else ' not marked' end, array['came']); end if;
  return n;
end $$;

create or replace function public.event_report_save(p_event bigint, p_guests text, p_summary text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app._ev_runs(p_event) then raise exception 'Only the person who runs the event writes its report'; end if;
  if char_length(p_guests) > 1000 or char_length(p_summary) > 6000 then raise exception 'The report is too long'; end if;
  update acad.event_sign_up set guests = nullif(btrim(coalesce(p_guests, '')), ''), summary = nullif(btrim(coalesce(p_summary, '')), '') where event_id = p_event;
  perform app.grad_audit(public.current_school_id(), 'changed', 'Event report', p_event, (select title from public.event where id = p_event), array['report']);
end $$;

create or replace function public.event_report(p_event bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app._ev_runs(p_event) then raise exception 'Only the person who runs the event sees its report'; end if;
  return (select jsonb_build_object('title', e.title, 'about', e.description, 'from', e.start_date, 'to', coalesce(e.end_date, e.start_date), 'place', u.place, 'starts', to_char(u.starts_at, 'HH24:MI'), 'ends', to_char(u.ends_at, 'HH24:MI'),
      'organiser', (select st.full_name from public.staff st where st.id = u.organiser_id), 'guests', u.guests, 'summary', u.summary, 'seats', u.seats,
      'for', case when e.section_id is not null then (select c.name || '-' || sec.name from public.section sec join public.class c on c.id = sec.class_id where sec.id = e.section_id) when e.class_id is not null then (select c.name from public.class c where c.id = e.class_id) end,
      'signed', (select count(*) from acad.event_guest g where g.event_id = p_event), 'came', (select count(*) from acad.event_guest g where g.event_id = p_event and g.came), 'parents_came', (select count(*) from acad.event_guest g where g.event_id = p_event and g.came and g.guardian_id is not null),
      'marked', (select count(*) from acad.event_guest g where g.event_id = p_event and g.came is not null),
      'answers', (select count(*) from acad.event_guest g where g.event_id = p_event and g.said_at is not null), 'rating', (select round(avg(g.rating), 1) from acad.event_guest g where g.event_id = p_event and g.said_at is not null),
      'ratings', (select jsonb_agg((select count(*) from acad.event_guest g where g.event_id = p_event and g.said_at is not null and g.rating = r) order by r desc) from generate_series(1, 5) r),
      -- words without names, in no order that gives the person away
      'comments', coalesce((select jsonb_agg(g.comment order by md5(g.comment)) from acad.event_guest g where g.event_id = p_event and g.comment is not null), '[]'::jsonb))
    from public.event e join acad.event_sign_up u on u.event_id = e.id where e.id = p_event);
end $$;

-- the evening before, everyone who signed up is reminded once (6 pm)
create or replace function public.event_remind_daily() returns int
language plpgsql security definer set search_path = '' as $$
declare g record; n int := 0;
begin
  for g in select q.id, q.student_id, q.guardian_id, q.school_id, e.id as event_id, e.title, u.place, u.starts_at from acad.event_guest q join acad.event_sign_up u on u.event_id = q.event_id join public.event e on e.id = q.event_id
            where e.start_date = app._ev_today() + 1 loop
    if public.notify_safe(g.school_id, 'campus_event', 'event-remind:' || g.id, g.guardian_id, null, case when g.guardian_id is null then g.student_id end, '{}'::jsonb, 'Tomorrow: ' || g.title,
      concat_ws(', ', to_char(g.starts_at, 'FMHH12:MI am'), g.place) , '/dashboard/calendar?event=' || g.event_id) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.event_remind_daily() from public, anon, authenticated;
grant execute on function public.event_remind_daily() to service_role;
select cron.schedule('event-remind-daily', '30 12 * * *', 'select public.event_remind_daily()');

revoke all on function public.event_sign_up_save(bigint, text, time, time, int, date, boolean, boolean, boolean, bigint), public.event_sign_ups(), public.event_join(bigint, bigint, boolean), public.event_leave(bigint), public.event_say(bigint, int, text),
  public.event_people(bigint), public.event_mark(bigint, bigint[], boolean), public.event_report_save(bigint, text, text), public.event_report(bigint) from public, anon;
grant execute on function public.event_sign_up_save(bigint, text, time, time, int, date, boolean, boolean, boolean, bigint), public.event_sign_ups(), public.event_join(bigint, bigint, boolean), public.event_leave(bigint), public.event_say(bigint, int, text),
  public.event_people(bigint), public.event_mark(bigint, bigint[], boolean), public.event_report_save(bigint, text, text), public.event_report(bigint) to authenticated;
notify pgrst, 'reload schema';
