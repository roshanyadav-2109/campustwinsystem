-- 0994 Notice board upgrade (owner, 12 Dec 2026; CampX study item 4). Idempotent.
--   * the sender can mark a notice Urgent or Important (a chip; urgent notices are pinned on top);
--   * the sender can switch on reactions (like / got it) and comments (off by default; the sender hides or deletes comments);
--     in colleges and universities parents take no part in reactions, comments or polls (schools: parents may);
--   * a simple poll on a notice: single or multiple choice, results shown after voting or after the poll closes (the sender always sees counts);
--   * read receipts: a notice is marked read when opened; the sender (or the office) sees "read by X of Y students" and who has not read;
--   * a "Deadlines" list for the student or parent: fees, homework, exam forms and (colleges) registration windows, from data we already hold.
-- Tables are closed to every client; everything goes through the functions below. Internal helpers (app._ann_*) are closed to clients.
begin;

-- ------------------------------------------------------------ tables
create table if not exists comms.announcement_extra (
  announcement_id bigint primary key references comms.announcement(id) on delete cascade,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  label           text check (label in ('urgent', 'important')),
  allow_reactions boolean not null default false,
  allow_comments  boolean not null default false,
  has_poll        boolean not null default false,
  poll_multiple   boolean not null default false,
  poll_results    text not null default 'after_vote' check (poll_results in ('after_vote', 'after_close')),
  poll_closes_at  timestamptz,
  poll_closed_at  timestamptz
);
create index if not exists announcement_extra_school on comms.announcement_extra (school_id, label) where label is not null;

create table if not exists comms.announcement_poll_option (
  id              bigint generated always as identity primary key,
  announcement_id bigint not null references comms.announcement(id) on delete cascade,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  seq             smallint not null,
  label           text not null check (char_length(label) between 1 and 120)
);
create index if not exists announcement_poll_option_ann on comms.announcement_poll_option (announcement_id, seq);

create table if not exists comms.announcement_vote (
  option_id       bigint not null references comms.announcement_poll_option(id) on delete cascade,
  announcement_id bigint not null references comms.announcement(id) on delete cascade,
  user_id         uuid not null,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  voted_at        timestamptz not null default now(),
  primary key (option_id, user_id)
);
create index if not exists announcement_vote_ann on comms.announcement_vote (announcement_id, user_id);

create table if not exists comms.announcement_reaction (
  announcement_id bigint not null references comms.announcement(id) on delete cascade,
  user_id         uuid not null,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  kind            text not null check (kind in ('like', 'ack')),
  at              timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create table if not exists comms.announcement_comment (
  id              bigint generated always as identity primary key,
  announcement_id bigint not null references comms.announcement(id) on delete cascade,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  user_id         uuid not null,
  author_name     text not null,
  author_role     text not null,
  body            text not null check (char_length(body) between 1 and 500),
  hidden          boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists announcement_comment_ann on comms.announcement_comment (announcement_id, created_at);

create table if not exists comms.announcement_read (
  announcement_id bigint not null references comms.announcement(id) on delete cascade,
  user_id         uuid not null,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

do $c$
declare t text;
begin
  foreach t in array array['announcement_extra', 'announcement_poll_option', 'announcement_vote', 'announcement_reaction', 'announcement_comment', 'announcement_read'] loop
    execute format('alter table comms.%I enable row level security', t);
    execute format('alter table comms.%I force row level security', t);
    execute format('drop policy if exists %I on comms.%I', t || '_closed', t);
    execute format('create policy %I on comms.%I as restrictive for all to anon, authenticated using (false) with check (false)', t || '_closed', t);
    execute format('revoke all on comms.%I from public, anon, authenticated', t);
    execute format('grant all on comms.%I to service_role', t);
  end loop;
end $c$;

-- ------------------------------------------------------------ helpers (closed to clients)
-- Can the signed-in person see this notice? (the same rules as the row rules on comms.announcement)
create or replace function app._ann_see(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce(auth.uid() is not null and exists (
    select 1 from comms.announcement a
     where a.id = p_id and a.school_id = public.current_school_id()
       and (app.is_management()
         or (a.course_id is null and (a.scope = 'school'
              or (a.scope = 'class' and app.sees_class(a.class_id))
              or (a.scope = 'section' and app.sees_section(a.section_id))
              or (a.section_ids is not null and exists (select 1 from unnest(a.section_ids) s(id) where app.sees_section(s.id)))))
         or (a.course_id is not null and app.reads_course(a.course_id, a.semester_id)
              and (a.section_ids is null or app.teaches_course(a.course_id, a.semester_id) or app.my_course_batch_in(a.course_id, a.semester_id, a.section_ids))))), false);
$f$;

-- The sender of this notice, or the principal / office.
create or replace function app._ann_sender(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce(auth.uid() is not null and exists (
    select 1 from comms.announcement a
     where a.id = p_id and a.school_id = public.current_school_id()
       and (app.is_admin_scope() or (a.created_by is not null and a.created_by = app.my_staff_id()))), false);
$f$;

-- Parents of a college or university take no part (reactions, comments, polls); parents of a school do.
create or replace function app._ann_interact() returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce(auth.uid() is not null and (app.my_role() is distinct from 'guardian'::public.profile_role
                  or not public.is_higher_ed(public.current_school_id())), false);
$f$;

-- The students a notice is meant for (this year's active students).
create or replace function app._ann_audience(p_id bigint) returns setof bigint
language sql stable security definer set search_path = '' as $f$
  select s.id from comms.announcement a
    join public.student s on s.school_id = a.school_id and s.status = 'active'
   where a.id = p_id and a.school_id = public.current_school_id()
     and exists (select 1 from public.student_enrollment e where e.student_id = s.id and e.academic_year_id = app.current_year_id() and e.status = 'active')
     and case
       when a.course_id is not null then exists (
         select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
          where r.student_id = s.id and r.semester_id = a.semester_id and pc.course_id = a.course_id and r.status not in ('dropped', 'withdrawn')
            and (a.section_ids is null or coalesce(r.attend_section_id, (select e2.section_id from public.student_enrollment e2
                   where e2.student_id = r.student_id and e2.academic_year_id = app.current_year_id() order by (e2.status = 'active') desc limit 1)) = any (a.section_ids)))
       when a.scope = 'school' then true
       when a.scope = 'class' then exists (select 1 from public.student_enrollment e3 join public.section sc on sc.id = e3.section_id
                                            where e3.student_id = s.id and e3.academic_year_id = app.current_year_id() and sc.class_id = a.class_id)
       else exists (select 1 from public.student_enrollment e4
                     where e4.student_id = s.id and e4.academic_year_id = app.current_year_id() and e4.section_id = any (coalesce(a.section_ids, array[a.section_id])))
     end;
$f$;

revoke all on function app._ann_see(bigint), app._ann_sender(bigint), app._ann_interact(), app._ann_audience(bigint) from public, anon, authenticated;

-- ------------------------------------------------------------ the sender sets label, switches and poll
create or replace function public.announcement_set_extras(p_id bigint, p_label text default null, p_reactions boolean default false,
                                                          p_comments boolean default false, p_poll jsonb default null)
returns void language plpgsql security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_opts text[]; v_n int; o text; v_i int := 0; v_close timestamptz;
        v_multi boolean; v_res text; has_votes boolean;
begin
  if not app._ann_sender(p_id) then raise exception 'Only the sender can change this notice'; end if;
  if p_label is not null and p_label not in ('urgent', 'important') then raise exception 'Choose Urgent, Important or nothing'; end if;
  insert into comms.announcement_extra (announcement_id, school_id, label, allow_reactions, allow_comments)
  values (p_id, v_school, p_label, coalesce(p_reactions, false), coalesce(p_comments, false))
  on conflict (announcement_id) do update set label = excluded.label, allow_reactions = excluded.allow_reactions, allow_comments = excluded.allow_comments;
  if p_poll is not null and jsonb_typeof(p_poll) = 'object' then
    v_opts := array(select btrim(x) from jsonb_array_elements_text(coalesce(p_poll -> 'options', '[]'::jsonb)) x where btrim(x) <> '');
    v_n := coalesce(cardinality(v_opts), 0);
    if v_n < 2 or v_n > 8 then raise exception 'A poll needs 2 to 8 choices'; end if;
    foreach o in array v_opts loop
      if char_length(o) > 120 then raise exception 'Keep each choice under 120 characters'; end if;
    end loop;
    v_multi := coalesce((p_poll ->> 'multiple')::boolean, false);
    v_res := coalesce(nullif(p_poll ->> 'results', ''), 'after_vote');
    if v_res not in ('after_vote', 'after_close') then raise exception 'Results show after voting or after the poll closes'; end if;
    v_close := nullif(p_poll ->> 'closes_at', '')::timestamptz;
    select exists (select 1 from comms.announcement_vote where announcement_id = p_id) into has_votes;
    if has_votes then raise exception 'Voting has started; the poll can no longer be changed'; end if;
    delete from comms.announcement_poll_option where announcement_id = p_id;
    foreach o in array v_opts loop
      v_i := v_i + 1;
      insert into comms.announcement_poll_option (announcement_id, school_id, seq, label) values (p_id, v_school, v_i, o);
    end loop;
    update comms.announcement_extra set has_poll = true, poll_multiple = v_multi, poll_results = v_res, poll_closes_at = v_close, poll_closed_at = null
     where announcement_id = p_id;
  end if;
end $f$;

create or replace function public.announcement_poll_close(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $f$
begin
  if not app._ann_sender(p_id) then raise exception 'Only the sender can close the poll'; end if;
  update comms.announcement_extra set poll_closed_at = coalesce(poll_closed_at, now()) where announcement_id = p_id and has_poll;
end $f$;

-- ------------------------------------------------------------ one call for a page of notices
create or replace function public.announcement_extras(p_ids bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_uid uuid := auth.uid(); v_ok boolean; r jsonb := '{}'::jsonb; i bigint; x comms.announcement_extra; v_sender boolean; v_voted bigint[]; v_closed boolean;
        v_show boolean; v_can boolean := app._ann_interact(); v_read boolean; v_cmt int; v_like int; v_ack int; v_mine text; v_poll jsonb;
begin
  if v_uid is null then return r; end if;
  for i in select distinct q from unnest(coalesce(p_ids[1:100], '{}'::bigint[])) q loop
    if not app._ann_see(i) then continue; end if;
    select * into x from comms.announcement_extra where announcement_id = i;
    v_sender := app._ann_sender(i);
    select count(*) filter (where kind = 'like'), count(*) filter (where kind = 'ack'), max(kind) filter (where user_id = v_uid)
      into v_like, v_ack, v_mine from comms.announcement_reaction where announcement_id = i;
    select count(*) into v_cmt from comms.announcement_comment where announcement_id = i and not hidden;
    select exists (select 1 from comms.announcement_read where announcement_id = i and user_id = v_uid) into v_read;
    v_poll := null;
    if x.has_poll then
      v_voted := array(select option_id from comms.announcement_vote where announcement_id = i and user_id = v_uid);
      v_closed := x.poll_closed_at is not null or (x.poll_closes_at is not null and x.poll_closes_at <= now());
      v_show := v_sender or v_closed or (x.poll_results = 'after_vote' and cardinality(v_voted) > 0);
      v_poll := jsonb_build_object('multiple', x.poll_multiple, 'results', x.poll_results, 'closes_at', x.poll_closes_at, 'closed', v_closed,
        'voted', to_jsonb(v_voted), 'show', v_show,
        'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
                      'count', case when v_show then (select count(*) from comms.announcement_vote v where v.option_id = o.id) end) order by o.seq), '[]'::jsonb)
                    from comms.announcement_poll_option o where o.announcement_id = i),
        'voters', case when v_show then (select count(distinct user_id) from comms.announcement_vote where announcement_id = i) end);
    end if;
    r := r || jsonb_build_object(i::text, jsonb_build_object(
      'label', x.label, 'reactions', coalesce(x.allow_reactions, false), 'comments', coalesce(x.allow_comments, false), 'can', v_can, 'sender', v_sender,
      'like', v_like, 'ack', v_ack, 'mine', v_mine, 'comment_count', v_cmt, 'read', v_read, 'poll', v_poll));
  end loop;
  return r;
end $f$;

-- ------------------------------------------------------------ reactions
create or replace function public.announcement_react(p_id bigint, p_kind text default null) returns void
language plpgsql security definer set search_path = '' as $f$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not app._ann_see(p_id) then raise exception 'Not allowed'; end if;
  if not app._ann_interact() then raise exception 'Reactions are for students and staff'; end if;
  if p_kind is null then
    delete from comms.announcement_reaction where announcement_id = p_id and user_id = v_uid;
    return;
  end if;
  if p_kind not in ('like', 'ack') then raise exception 'Unknown reaction'; end if;
  if not exists (select 1 from comms.announcement_extra where announcement_id = p_id and allow_reactions) then raise exception 'Reactions are off for this notice'; end if;
  insert into comms.announcement_reaction (announcement_id, user_id, kind) values (p_id, v_uid, p_kind)
  on conflict (announcement_id, user_id) do update set kind = excluded.kind, at = now();
end $f$;

-- ------------------------------------------------------------ comments (moderated by the sender)
create or replace function public.announcement_comment_add(p_id bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare v_uid uuid := auth.uid(); v_name text; v_role text; v_id bigint; v_body text := btrim(coalesce(p_body, ''));
begin
  if v_uid is null or not app._ann_see(p_id) then raise exception 'Not allowed'; end if;
  if not app._ann_interact() then raise exception 'Comments are for students and staff'; end if;
  if not exists (select 1 from comms.announcement_extra where announcement_id = p_id and allow_comments) then raise exception 'Comments are off for this notice'; end if;
  if char_length(v_body) not between 1 and 500 then raise exception 'Write 1 to 500 characters'; end if;
  if (select count(*) from comms.announcement_comment where announcement_id = p_id and user_id = v_uid) >= 10 then raise exception 'You have reached the limit of 10 comments on this notice'; end if;
  select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = v_uid;
  insert into comms.announcement_comment (announcement_id, user_id, author_name, author_role, body)
  values (p_id, v_uid, coalesce(v_name, 'Member'), coalesce(v_role, 'student'), v_body) returning id into v_id;
  return v_id;
end $f$;

create or replace function public.announcement_comments(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_uid uuid := auth.uid(); v_sender boolean;
begin
  if v_uid is null or not app._ann_see(p_id) then raise exception 'Not allowed'; end if;
  v_sender := app._ann_sender(p_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.author_name, 'role', c.author_role, 'body', c.body, 'at', c.created_at,
                     'hidden', c.hidden, 'mine', c.user_id = v_uid) order by c.created_at)
                   from (select * from comms.announcement_comment where announcement_id = p_id and (v_sender or not hidden or user_id = v_uid)
                          order by created_at limit 200) c), '[]'::jsonb);
end $f$;

create or replace function public.announcement_comment_mod(p_comment bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $f$
declare v_ann bigint;
begin
  select announcement_id into v_ann from comms.announcement_comment where id = p_comment and school_id = public.current_school_id();
  if v_ann is null or not app._ann_sender(v_ann) then raise exception 'Only the sender can do this'; end if;
  if p_action = 'hide' then update comms.announcement_comment set hidden = true where id = p_comment;
  elsif p_action = 'show' then update comms.announcement_comment set hidden = false where id = p_comment;
  elsif p_action = 'delete' then delete from comms.announcement_comment where id = p_comment;
  else raise exception 'Unknown action'; end if;
end $f$;

-- ------------------------------------------------------------ polls
create or replace function public.announcement_vote(p_id bigint, p_options bigint[]) returns void
language plpgsql security definer set search_path = '' as $f$
declare v_uid uuid := auth.uid(); x comms.announcement_extra; v_pick bigint[]; v_n int;
begin
  if v_uid is null or not app._ann_see(p_id) then raise exception 'Not allowed'; end if;
  if not app._ann_interact() then raise exception 'Voting is for students and staff'; end if;
  select * into x from comms.announcement_extra where announcement_id = p_id and has_poll;
  if x.announcement_id is null then raise exception 'There is no poll on this notice'; end if;
  if x.poll_closed_at is not null or (x.poll_closes_at is not null and x.poll_closes_at <= now()) then raise exception 'This poll is closed'; end if;
  v_pick := array(select distinct q from unnest(coalesce(p_options, '{}'::bigint[])) q);
  v_n := coalesce(cardinality(v_pick), 0);
  if v_n = 0 then raise exception 'Choose an answer'; end if;
  if not x.poll_multiple and v_n > 1 then raise exception 'Choose one answer'; end if;
  if (select count(*) from comms.announcement_poll_option where announcement_id = p_id and id = any (v_pick)) <> v_n then raise exception 'That choice is not in this poll'; end if;
  if exists (select 1 from comms.announcement_vote where announcement_id = p_id and user_id = v_uid) then raise exception 'You have already voted'; end if;
  insert into comms.announcement_vote (option_id, announcement_id, user_id) select q, p_id, v_uid from unnest(v_pick) q;
end $f$;

-- ------------------------------------------------------------ read receipts
create or replace function public.announcement_mark_read(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $f$
begin
  if auth.uid() is null or not app._ann_see(p_id) then return; end if;
  insert into comms.announcement_read (announcement_id, user_id) values (p_id, auth.uid()) on conflict do nothing;
end $f$;

-- "Read by X of Y students" and who has not read (a student counts as read when the student or a parent opened it). Sender / office only.
create or replace function public.announcement_readers(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare j jsonb;
begin
  if not app._ann_sender(p_id) then raise exception 'Only the sender can see this'; end if;
  with aud as materialized (
    select a.sid, exists (
      select 1 from comms.announcement_read rd join public.profile pr on pr.id = rd.user_id
       where rd.announcement_id = p_id and (pr.student_id = a.sid or pr.guardian_id in (select gs.guardian_id from public.guardian_student gs where gs.student_id = a.sid))) as was_read
      from app._ann_audience(p_id) a(sid))
  select jsonb_build_object('total', (select count(*) from aud), 'read', (select count(*) from aud where was_read),
    'unread', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'admission_no', s.admission_no) order by s.full_name), '[]'::jsonb)
                 from (select st.id, st.full_name, st.admission_no from aud u join public.student st on st.id = u.sid where not u.was_read order by st.full_name limit 300) s))
    into j;
  return j;
end $f$;

-- ------------------------------------------------------------ deadlines for the signed-in student or parent
create or replace function public.my_deadlines(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_to date; v_studs bigint[]; v_school bigint := public.current_school_id(); r jsonb; v_sem public.semester;
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  v_to := v_today + greatest(1, least(coalesce(p_days, 30), 90));
  v_studs := array(select app.my_owned_students());
  if coalesce(cardinality(v_studs), 0) = 0 then return '[]'::jsonb; end if;
  select * into v_sem from public.semester where school_id = v_school and is_current limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'title', d.title, 'due', d.due, 'link', d.link, 'who', d.who) order by d.due, d.title), '[]'::jsonb) into r
  from (
    select * from (
      select 'fee'::text as kind, i.title as title, i.due_date as due, '/dashboard/fees'::text as link, st.full_name as who
        from fees.fee_invoice i join public.student st on st.id = i.student_id
       where i.student_id = any (v_studs) and i.school_id = v_school and i.status in ('due', 'part') and i.paid_amount < i.amount and i.due_date between v_today and v_to
      union all
      select 'homework', h.title, h.due_date, '/dashboard/homework', st.full_name
        from acad.homework h join public.student_enrollment e on e.section_id = h.section_id and e.academic_year_id = h.academic_year_id
        join public.student st on st.id = e.student_id
       where e.student_id = any (v_studs) and h.school_id = v_school and h.due_date between v_today and v_to
         and not exists (select 1 from acad.homework_submission s where s.homework_id = h.id and s.student_id = e.student_id)
      union all
      select 'exam', 'Exam form: ' || es.name, es.registration_closes, '/dashboard/exam-timetable', st.full_name
        from exam.exam_session es cross join public.student st
       where st.id = any (v_studs) and es.school_id = v_school and es.needs_registration and es.registration_closes between v_today and v_to
         and not exists (select 1 from exam.exam_registration xr where xr.session_id = es.id and xr.student_id = st.id and xr.cancelled_at is null)
      union all
      select 'window', w.title, w.due, '/dashboard/courses', null
        from (values ('Course registration closes', v_sem.registration_closes), ('Add or drop closes', v_sem.add_drop_until), ('Withdrawal closes', v_sem.withdraw_until)) w(title, due)
       where v_sem.id is not null and public.is_higher_ed(v_school) and w.due between v_today and v_to
    ) u order by u.due, u.title limit 20
  ) d;
  return r;
end $f$;

-- ------------------------------------------------------------ who may call
revoke all on function public.announcement_set_extras(bigint, text, boolean, boolean, jsonb), public.announcement_poll_close(bigint), public.announcement_extras(bigint[]),
  public.announcement_react(bigint, text), public.announcement_comment_add(bigint, text), public.announcement_comments(bigint), public.announcement_comment_mod(bigint, text),
  public.announcement_vote(bigint, bigint[]), public.announcement_mark_read(bigint), public.announcement_readers(bigint), public.my_deadlines(int) from public, anon;
grant execute on function public.announcement_set_extras(bigint, text, boolean, boolean, jsonb), public.announcement_poll_close(bigint), public.announcement_extras(bigint[]),
  public.announcement_react(bigint, text), public.announcement_comment_add(bigint, text), public.announcement_comments(bigint), public.announcement_comment_mod(bigint, text),
  public.announcement_vote(bigint, bigint[]), public.announcement_mark_read(bigint), public.announcement_readers(bigint), public.my_deadlines(int) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';
