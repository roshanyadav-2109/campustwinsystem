-- 1111: a notice to one student (Digii comparison, row 113). All editions. It has its own table, so it can never turn up in a
-- class, course or public list: only the student, the parents when they were included, the sender and the head can read it.
-- Who may send: those who may post notices today. The office and the head to any student; a teacher to students they teach or
-- are in charge of. The message a phone or an inbox gets never carries the words of the notice.

create table if not exists comms.private_notice (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  to_parents boolean not null default false,
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 4000),
  sent_by bigint references public.staff(id) on delete set null,
  sent_at timestamptz not null default now(),
  taken_back_at timestamptz
);
create index if not exists private_notice_student_idx on comms.private_notice (student_id, sent_at desc);
create index if not exists private_notice_sender_idx on comms.private_notice (sent_by, sent_at desc);
create index if not exists private_notice_school_idx on comms.private_notice (school_id, sent_at desc);
create table if not exists comms.private_notice_read (
  notice_id bigint not null references comms.private_notice(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade,
  user_id uuid not null,
  as_role text not null check (as_role in ('student', 'guardian')),
  read_at timestamptz not null default now(),
  primary key (notice_id, user_id)
);
create index if not exists private_notice_read_school_idx on comms.private_notice_read (school_id);
-- read and written only through the functions below
alter table comms.private_notice enable row level security;
alter table comms.private_notice_read enable row level security;
revoke all on comms.private_notice, comms.private_notice_read from public, anon, authenticated;
grant all on comms.private_notice, comms.private_notice_read to service_role;
drop policy if exists tenant_isolation on comms.private_notice;
create policy tenant_isolation on comms.private_notice as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on comms.private_notice_read;
create policy tenant_isolation on comms.private_notice_read as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));

insert into comms.notification_event_type (key, label, urgent, channels, sort) values ('private_notice', 'Private notice to one student', false, '{email}', 72) on conflict (key) do nothing;

/* the students the signed-in staff member may write to: all of them (office, head), else those they teach or are in charge of */
create or replace function app._pn_students() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s.id from public.student s
   where s.school_id = public.current_school_id() and s.status in ('active', 'suspended') and app.my_staff_id() is not null and not coalesce(app.is_management(), false)
     and (coalesce(app.is_admin_scope(), false)
       or exists (select 1 from public.student_enrollment e join public.teacher_allotment ta on ta.section_id = e.section_id and ta.academic_year_id = e.academic_year_id
                   where e.student_id = s.id and e.status = 'active' and e.academic_year_id = app.current_year_id() and ta.staff_id = app.my_staff_id())
       or exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id join public.semester sm on sm.id = r.semester_id and sm.is_current
                   where r.student_id = s.id and r.status not in ('dropped', 'withdrawn') and app.teaches_course(pc.course_id, r.semester_id)))
$$;
/* may parents be included here: always in schools, in colleges only where the institution keeps parents informed */
create or replace function app._pn_parents() returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce(public.is_higher_ed(s.id), false) or coalesce(s.notify_guardians, true) from public.school s where s.id = public.current_school_id()
$$;
/* how the signed-in person stands to a notice: sender, head, student, guardian, or nothing */
create or replace function app._pn_as(n comms.private_notice) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when n.school_id is distinct from public.current_school_id() or not coalesce(app.not_device(), false) then null
    when n.sent_by is not null and n.sent_by = app.my_staff_id() then 'sender'
    when app.my_staff_id() is not null and coalesce(app.is_head(), false) then 'head'
    when n.taken_back_at is not null then null
    when exists (select 1 from public.current_membership() m where m.role = 'student' and m.student_id = n.student_id) then 'student'
    when n.to_parents and exists (select 1 from public.current_membership() m join public.guardian_student g on g.guardian_id = m.guardian_id where m.role = 'guardian' and g.student_id = n.student_id) then 'guardian'
  end
$$;
revoke all on function app._pn_students(), app._pn_parents(), app._pn_as(comms.private_notice) from public, anon, authenticated;

create or replace function public.private_notice_who() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('can', coalesce(app.not_device(), false) and exists (select 1 from app._pn_students()), 'parents', coalesce(app._pn_parents(), false))
$$;

create or replace function public.private_notice_students(p_q text) returns table (id bigint, name text, number text, class_label text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, coalesce(s.university_reg_no, s.admission_no), (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      where e.student_id = s.id and e.academic_year_id = app.current_year_id() order by (e.status = 'active') desc limit 1)
  from public.student s
  where app.not_device() and char_length(btrim(coalesce(p_q, ''))) >= 2 and s.school_id = public.current_school_id()
    and (s.full_name ilike '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' or lower(s.admission_no) = lower(btrim(p_q)) or lower(s.university_reg_no) = lower(btrim(p_q)))
    and s.id in (select app._pn_students())
  order by s.full_name, s.id limit 20
$$;

create or replace function public.private_notice_send(p_student bigint, p_title text, p_body text, p_parents boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_title text := btrim(coalesce(p_title, '')); v_body text := btrim(coalesce(p_body, '')); v_id bigint; v_staff bigint := app.my_staff_id(); v_from text; g record; v_name text;
begin
  if not coalesce(app.not_device(), false) or v_staff is null then raise exception 'Only staff can send a private notice'; end if;
  if p_student is null or not exists (select 1 from app._pn_students() x where x = p_student) then raise exception 'You can write only to students you teach or are in charge of'; end if;
  if v_title = '' then raise exception 'Give the notice a title'; end if;
  if v_body = '' then raise exception 'Write the message'; end if;
  if char_length(v_title) > 160 or char_length(v_body) > 4000 then raise exception 'The notice is too long'; end if;
  if coalesce(p_parents, false) and not coalesce(app._pn_parents(), false) then raise exception 'Parents are not kept informed at this institution'; end if;
  if (select count(*) from comms.private_notice where sent_by = v_staff and sent_at > now() - interval '1 hour') >= 60 then raise exception 'Too many notices in an hour. Try again later'; end if;
  insert into comms.private_notice (school_id, student_id, to_parents, title, body, sent_by) values (v_school, p_student, coalesce(p_parents, false), v_title, v_body, v_staff) returning id into v_id;
  select full_name into v_from from public.staff where id = v_staff; select full_name into v_name from public.student where id = p_student;
  -- the record says that it was sent, never what it says
  perform app.grad_audit(v_school, 'added', 'Private notice', v_id, 'To one student' || case when p_parents then ' and parents' else '' end, array['sent']);
  perform public.notify_safe(v_school, 'private_notice', 'private-notice:' || v_id, null, null, p_student, '{}'::jsonb, 'Private notice for you', 'From ' || coalesce(v_from, 'the office') || '. Only you can read it, in CampusTwin.', '/dashboard/announcements');
  if coalesce(p_parents, false) then
    for g in select gs.guardian_id from public.guardian_student gs where gs.student_id = p_student and gs.school_id = v_school loop
      perform public.notify_safe(v_school, 'private_notice', 'private-notice:' || v_id, g.guardian_id, null, null, '{}'::jsonb, 'Private notice about ' || v_name, 'From ' || coalesce(v_from, 'the office') || '. Read it in CampusTwin.', '/dashboard/announcements');
    end loop;
  end if;
  return v_id;
end $$;

create or replace function public.private_notices() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'as', q.me, 'title', q.title, 'body', q.body, 'sent', q.sent_at, 'parents', q.to_parents, 'taken_back', q.taken_back_at is not null,
      'student', s.full_name, 'number', case when q.me in ('sender', 'head') then coalesce(s.university_reg_no, s.admission_no) end, 'from', st.full_name,
      'read', case when q.me in ('student', 'guardian') then exists (select 1 from comms.private_notice_read r where r.notice_id = q.id and r.user_id = auth.uid()) end,
      'student_read', case when q.me in ('sender', 'head') then (select min(r.read_at) from comms.private_notice_read r where r.notice_id = q.id and r.as_role = 'student') end,
      'parent_read', case when q.me in ('sender', 'head') then (select min(r.read_at) from comms.private_notice_read r where r.notice_id = q.id and r.as_role = 'guardian') end) order by q.sent_at desc, q.id desc), '[]'::jsonb)
  from (select n.*, app._pn_as(n) as me from comms.private_notice n
         where n.school_id = public.current_school_id()
           and (n.sent_by = app.my_staff_id() or (app.my_staff_id() is not null and coalesce(app.is_head(), false)) or n.student_id in (select app.my_owned_students()))
         order by n.sent_at desc limit 300) q
  join public.student s on s.id = q.student_id left join public.staff st on st.id = q.sent_by
  where q.me is not null
$$;

create or replace function public.private_notice_seen(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare n comms.private_notice; v_as text;
begin
  select * into n from comms.private_notice where id = p_id;
  v_as := app._pn_as(n);
  if v_as in ('student', 'guardian') then
    insert into comms.private_notice_read (notice_id, school_id, user_id, as_role) values (p_id, n.school_id, auth.uid(), v_as) on conflict do nothing;
  end if;
end $$;

/* sent to the wrong student: it goes away for the student and the parents, the sender and the head keep the record */
create or replace function public.private_notice_take_back(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare n comms.private_notice;
begin
  select * into n from comms.private_notice where id = p_id for update;
  if n.id is null or app._pn_as(n) is distinct from 'sender' then raise exception 'Only the sender can take a notice back'; end if;
  if n.taken_back_at is not null then return; end if;
  update comms.private_notice set taken_back_at = now() where id = p_id;
  perform app.grad_audit(n.school_id, 'changed', 'Private notice', p_id, 'Taken back', array['taken back']);
end $$;

revoke all on function public.private_notice_who(), public.private_notice_students(text), public.private_notice_send(bigint, text, text, boolean), public.private_notices(), public.private_notice_seen(bigint), public.private_notice_take_back(bigint) from public, anon;
grant execute on function public.private_notice_who(), public.private_notice_students(text), public.private_notice_send(bigint, text, text, boolean), public.private_notices(), public.private_notice_seen(bigint), public.private_notice_take_back(bigint) to authenticated;
notify pgrst, 'reload schema';
