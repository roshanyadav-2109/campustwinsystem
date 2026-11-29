-- Exam registration.
--   1. A supplementary exam can be for every semester at once: the exam cell lists the course papers of the exam period,
--      and every student whose latest result in a listed course is a fail can apply for it (or the exam cell registers
--      them all). The candidate's attempt belongs to the semester of the failed course, as before.
--   2. The exam cell can copy, into a supplementary exam, the papers of a regular exam for the courses that have
--      backlogs, at the same date and time (backlog candidates sit with the regular batch).
--   3. A regular exam can ask students to register (with an optional exam fee): only registered students get hall
--      tickets and seats. Off by default.
--   4. A student's (or parent's) view of the exam period: every open exam, its papers, and which are theirs
--      (their own papers, backlogs they can apply for, and what they applied for).
begin;
alter table public.exam_session add column if not exists needs_registration boolean not null default false;
alter table public.exam_session add column if not exists exam_fee numeric(10,2) check (exam_fee is null or exam_fee >= 0);

create table if not exists public.exam_registration (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  session_id  bigint not null references public.exam_session(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  invoice_id  bigint references public.fee_invoice(id) on delete set null,
  registered_by uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (session_id, student_id)
);
create index if not exists idx_exam_reg_student on public.exam_registration (student_id);
alter table public.exam_registration enable row level security;
drop policy if exists tenant_isolation on public.exam_registration;
create policy tenant_isolation on public.exam_registration as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists exam_reg_read on public.exam_registration;
create policy exam_reg_read on public.exam_registration for select to authenticated
  using ((select app.is_exams()) or (select app.is_admin_scope()) or app.owns_student(student_id) or public.staff_sees_student(student_id));
revoke all on public.exam_registration from anon, authenticated;
grant select on public.exam_registration to authenticated;
grant all on public.exam_registration to service_role;

-- the course papers of a session (course id per paper)
create or replace function app.session_courses(p_session bigint) returns table (course_id bigint)
language sql stable security definer set search_path = '' as $$
  select distinct sb.course_id from public.exam_paper p join public.subject sb on sb.id = p.subject_id
  where p.session_id = p_session and sb.course_id is not null and p.class_id is null;
$$;
revoke all on function app.session_courses(bigint) from public, anon, authenticated;

create or replace function public.register_backlogs(p_session bigint, p_student bigint default null, p_course bigint default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.exam_session; n int; v_self boolean; v_new bigint[];
begin
  select * into s from public.exam_session where id = p_session and school_id = v_school;
  if s.id is null or s.kind not in ('supplementary', 'improvement') or (s.for_semester_id is null and s.kind <> 'supplementary') then raise exception 'Choose a supplementary or improvement exam for a semester'; end if;
  if s.kind = 'improvement' and (p_student is null or p_course is null) then raise exception 'Improvement is applied for one course at a time'; end if;
  v_self := not app.is_exams();
  if v_self then
    if p_student is null or p_course is null or not app.owns_student(p_student) then raise exception 'Only the exam cell can register others'; end if;
    if not s.self_registration or (s.registration_closes is not null and s.registration_closes < (now() at time zone 'Asia/Kolkata')::date) then raise exception 'Applications for this exam are closed'; end if;
  end if;
  if s.for_semester_id is null and not exists (select 1 from app.session_courses(p_session)) then raise exception 'List the course papers of this exam first (Exam timetable, By course)'; end if;
  with ins as (
    insert into public.supp_registration (school_id, session_id, student_id, course_id, semester_id, attempt, cia, cia_max, ese_max)
    select v_school, p_session, l.student_id, l.course_id, l.semester_id,
      (select max(a.attempt) from public.course_result a where a.student_id = l.student_id and a.course_id = l.course_id) + 1, l.cia, l.cia_max, s.paper_max
    from (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.semester_id, cr.attempt, cr.cia, cr.cia_max, cr.passed
          from public.course_result cr where (s.for_semester_id is null or cr.semester_id = s.for_semester_id) and cr.school_id = v_school
            and (p_student is null or cr.student_id = p_student) and (p_course is null or cr.course_id = p_course)
            and cr.counts
          order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
    where ((s.kind = 'supplementary' and not l.passed)
        or (s.kind = 'improvement' and l.passed and l.attempt = 1 and not exists (select 1 from public.course_result ix where ix.student_id = l.student_id and ix.course_id = l.course_id and ix.kind = 'improvement')))
      and not exists (select 1 from public.supp_registration x where x.student_id = l.student_id and x.course_id = l.course_id and x.status = 'registered')
      -- for every semester: only the courses listed in this exam, for students still on the rolls
      and (s.for_semester_id is not null or (l.course_id in (select sc.course_id from app.session_courses(p_session) sc)
           and exists (select 1 from public.student_enrollment e where e.student_id = l.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active')))
    on conflict (session_id, student_id, course_id) do nothing
    returning id)
  select coalesce(array_agg(id), '{}'), count(*) into v_new, n from ins;
  -- the fee: one invoice per student for the new registrations (a second statement, so the new rows can be linked)
  if coalesce(s.fee_per_course, 0) > 0 and n > 0 then
    with per as (select student_id, count(*) c, min(id) first_id from public.supp_registration where id = any(v_new) group by student_id),
    inv as (
      insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
      select v_school, per.student_id, public.section_in_semester(per.student_id, (select id from public.semester where school_id = v_school and is_current)),
             s.academic_year_id,
             left(case when s.kind = 'improvement' then 'Improvement exam fee: ' else 'Supplementary exam fee: ' end || s.name || ' (' || per.c || ' course' || case when per.c > 1 then 's' else '' end || ') #' || s.id || '-' || per.first_id, 80),
             s.fee_per_course * per.c, coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14), 'due'
      from per
      returning id, student_id)
    update public.supp_registration sr set invoice_id = inv.id from inv where sr.student_id = inv.student_id and sr.id = any(v_new);
  end if;
  return n;
end $$;
revoke all on function public.register_backlogs(bigint, bigint, bigint) from public, anon;
grant execute on function public.register_backlogs(bigint, bigint, bigint) to authenticated;


drop function if exists public.open_supplementary(bigint);
create function public.open_supplementary(p_student bigint)
returns table (session_id bigint, session_name text, for_semester_id bigint, fee_per_course numeric, registration_closes date, kind text, all_semesters boolean, course_ids bigint[])
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.for_semester_id, s.fee_per_course, s.registration_closes, s.kind, s.for_semester_id is null,
    case when s.for_semester_id is null then (select coalesce(array_agg(sc.course_id), '{}') from app.session_courses(s.id) sc) end
  from public.exam_session s
  where s.school_id = public.current_school_id() and s.kind in ('supplementary', 'improvement') and s.self_registration
    and (s.registration_closes is null or s.registration_closes >= (now() at time zone 'Asia/Kolkata')::date)
    and (app.owns_student(p_student) or public.staff_sees_student(p_student))
  order by s.created_at desc;
$$;
revoke all on function public.open_supplementary(bigint) from public, anon;
grant execute on function public.open_supplementary(bigint) to authenticated;

-- open backlogs an exam can still take (exam cell)
create or replace function public.session_open_backlogs(p_session bigint) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.exam_session s
  cross join lateral (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
                      from public.course_result cr where cr.school_id = s.school_id and cr.counts and (s.for_semester_id is null or cr.semester_id = s.for_semester_id)
                      order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
  where s.id = p_session and s.school_id = public.current_school_id() and app.is_exams() and not l.passed
    and not exists (select 1 from public.supp_registration x where x.student_id = l.student_id and x.course_id = l.course_id and x.status = 'registered')
    and (s.for_semester_id is not null or (l.course_id in (select sc.course_id from app.session_courses(s.id) sc)
         and exists (select 1 from public.student_enrollment e where e.student_id = l.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active')));
$$;
revoke all on function public.session_open_backlogs(bigint) from public, anon;
grant execute on function public.session_open_backlogs(bigint) to authenticated;

-- copy into a supplementary exam the papers of a regular exam, for the courses that have backlogs (same date and time)
create or replace function public.copy_backlog_papers(p_supp bigint, p_regular bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.exam_session; r public.exam_session; n int;
begin
  if not app.is_exams() then raise exception 'Only the exam cell can set papers'; end if;
  select * into s from public.exam_session where id = p_supp and school_id = v_school;
  select * into r from public.exam_session where id = p_regular and school_id = v_school;
  if s.id is null or s.kind <> 'supplementary' then raise exception 'Choose the supplementary exam'; end if;
  if r.id is null or r.kind <> 'regular' then raise exception 'Choose the regular exam to copy from'; end if;
  with failing as (
    select distinct l.course_id from (
      select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
      from public.course_result cr where cr.school_id = v_school and cr.counts and (s.for_semester_id is null or cr.semester_id = s.for_semester_id)
      order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
    where not l.passed),
  src as (
    select distinct on (sb.course_id) p.subject_id, p.exam_date, p.starts_at, p.ends_at, p.max_marks, p.component
    from public.exam_paper p join public.subject sb on sb.id = p.subject_id
    where p.session_id = p_regular and p.class_id is not null and sb.course_id in (select course_id from failing)
      and not exists (select 1 from public.exam_paper x join public.subject xs on xs.id = x.subject_id where x.session_id = p_supp and xs.course_id = sb.course_id)
    order by sb.course_id, p.exam_date, p.starts_at),
  ins as (
    insert into public.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks, component, note)
    select v_school, p_supp, null, src.subject_id, src.exam_date, src.starts_at, src.ends_at, s.paper_max, coalesce(src.component, 'Theory'), 'With ' || left(r.name, 60)
    from src
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;
revoke all on function public.copy_backlog_papers(bigint, bigint) from public, anon;
grant execute on function public.copy_backlog_papers(bigint, bigint) to authenticated;

-- ---------- registering for a regular exam ----------
-- the students an exam is for: on the rolls this year, in a class with a paper of the exam
create or replace function app.exam_eligible(p_session bigint) returns table (student_id bigint, section_id bigint)
language sql stable security definer set search_path = '' as $$
  select e.student_id, e.section_id from public.exam_session s
  join public.student_enrollment e on e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id
  where s.id = p_session and exists (select 1 from public.exam_paper p where p.session_id = s.id and p.class_id = sec.class_id);
$$;
revoke all on function app.exam_eligible(bigint) from public, anon, authenticated;

create or replace function public.register_for_exam(p_session bigint, p_student bigint default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.exam_session; n int; v_new bigint[]; v_exams boolean := app.is_exams();
begin
  select * into s from public.exam_session where id = p_session and school_id = v_school;
  if s.id is null or s.kind <> 'regular' or not s.needs_registration then raise exception 'This exam does not take registrations'; end if;
  if p_student is null and not v_exams then raise exception 'Only the exam cell can register everyone'; end if;
  if p_student is not null and not (v_exams or coalesce(app.is_office(), false) or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  if not (v_exams or coalesce(app.is_office(), false)) and s.registration_closes is not null and s.registration_closes < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Registration for this exam closed on %', to_char(s.registration_closes, 'DD/MM/YYYY');
  end if;
  if p_student is not null and not exists (select 1 from app.exam_eligible(p_session) x where x.student_id = p_student) then
    raise exception 'This exam has no papers for this student''s class';
  end if;
  with ins as (
    insert into public.exam_registration (school_id, session_id, student_id)
    select v_school, p_session, x.student_id from app.exam_eligible(p_session) x where p_student is null or x.student_id = p_student
    on conflict (session_id, student_id) do nothing returning id)
  select coalesce(array_agg(id), '{}'), count(*) into v_new, n from ins;
  if coalesce(s.exam_fee, 0) > 0 and n > 0 then
    with inv as (
      insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
      select v_school, er.student_id, (select x.section_id from app.exam_eligible(p_session) x where x.student_id = er.student_id limit 1), s.academic_year_id,
             left('Exam fee: ' || s.name || ' #' || s.id || '-' || er.id, 80), s.exam_fee,
             coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14), 'due'
      from public.exam_registration er where er.id = any(v_new)
      returning id, student_id)
    update public.exam_registration er set invoice_id = inv.id from inv where er.session_id = p_session and er.student_id = inv.student_id and er.id = any(v_new);
  end if;
  return n;
end $$;
revoke all on function public.register_for_exam(bigint, bigint) from public, anon;
grant execute on function public.register_for_exam(bigint, bigint) to authenticated;

-- taking a registration back (exam cell; the unpaid fee is cancelled)
create or replace function public.cancel_exam_registration(p_session bigint, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare er public.exam_registration;
begin
  if not app.is_exams() then raise exception 'Only the exam cell can cancel a registration'; end if;
  select * into er from public.exam_registration where session_id = p_session and student_id = p_student and school_id = public.current_school_id();
  if er.id is null then return; end if;
  if exists (select 1 from public.exam_seat x where x.session_id = p_session and x.student_id = p_student and x.present is not null) then
    raise exception 'The student has sat a paper of this exam';
  end if;
  update public.fee_invoice set status = 'cancelled' where id = er.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
  delete from public.exam_registration where id = er.id;
end $$;
revoke all on function public.cancel_exam_registration(bigint, bigint) from public, anon;
grant execute on function public.cancel_exam_registration(bigint, bigint) to authenticated;

-- per class: who the exam is for, who registered, whose fee is unpaid (exam cell)
create or replace function public.exam_registration_summary(p_session bigint)
returns table (class_id bigint, class_name text, eligible int, registered int, fee_unpaid int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, count(*)::int, count(er.id)::int,
    count(*) filter (where i.id is not null and i.status in ('due', 'part'))::int
  from app.exam_eligible(p_session) x
  join public.section sec on sec.id = x.section_id join public.class c on c.id = sec.class_id
  left join public.exam_registration er on er.session_id = p_session and er.student_id = x.student_id
  left join public.fee_invoice i on i.id = er.invoice_id
  where app.is_exams() or coalesce(app.is_admin_scope(), false)
  group by c.id, c.name, c.level
  order by c.level, c.name;
$$;
revoke all on function public.exam_registration_summary(bigint) from public, anon;
grant execute on function public.exam_registration_summary(bigint) to authenticated;

-- the exam period for one student: every open exam's papers, and which are theirs
create or replace function public.my_exam_offers(p_student bigint)
returns table (session_id bigint, session_name text, kind text, closes date, fee numeric, needs_registration boolean, registered boolean,
               course_id bigint, course_code text, course_name text, exam_date date, starts_at time, ends_at time, mine text)
language sql stable security definer set search_path = '' as $$
  with me as (select p_student sid where app.owns_student(p_student) or public.staff_sees_student(p_student)),
  open_s as (
    select s.* from public.exam_session s, me
    where s.school_id = public.current_school_id() and s.academic_year_id = (select y.id from public.academic_year y where y.school_id = s.school_id and y.is_current limit 1)
      and ((s.kind in ('supplementary', 'improvement') and s.self_registration) or (s.kind = 'regular' and s.needs_registration))
      and (s.registration_closes is null or s.registration_closes >= (now() at time zone 'Asia/Kolkata')::date
           or exists (select 1 from public.supp_registration x where x.session_id = s.id and x.student_id = p_student and x.status = 'registered')
           or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = p_student))),
  latest as (
    select distinct on (cr.course_id) cr.course_id, cr.semester_id, cr.passed
    from public.course_result cr, me where cr.student_id = p_student and cr.counts order by cr.course_id, cr.attempt desc, cr.published_at desc),
  cls as (select sec.class_id from public.student_enrollment e join public.section sec on sec.id = e.section_id
          where e.student_id = p_student and e.status = 'active' and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = public.current_school_id() and y.is_current limit 1))
  -- course papers of supplementary and improvement exams
  select s.id, s.name, s.kind, s.registration_closes, s.fee_per_course, false, false, c.id, c.code, c.name, p.exam_date, p.starts_at, p.ends_at,
    case when exists (select 1 from public.supp_registration x where x.session_id = s.id and x.student_id = p_student and x.course_id = c.id) then 'applied'
         when s.kind = 'supplementary' and exists (select 1 from latest l where l.course_id = c.id and not l.passed and (s.for_semester_id is null or l.semester_id = s.for_semester_id)) then 'backlog'
         when s.kind = 'improvement' and exists (select 1 from latest l where l.course_id = c.id and l.passed and l.semester_id = s.for_semester_id) then 'improve' end
  from open_s s join public.exam_paper p on p.session_id = s.id and p.class_id is null join public.subject sb on sb.id = p.subject_id join public.course c on c.id = sb.course_id
  where s.kind in ('supplementary', 'improvement')
  union all
  -- the student's own papers of a regular exam that takes registrations
  select s.id, s.name, s.kind, s.registration_closes, s.exam_fee, true,
    exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = p_student),
    sb.course_id, coalesce(c.code, sb.code), coalesce(c.name, sb.name), p.exam_date, p.starts_at, p.ends_at, 'regular'
  from open_s s join public.exam_paper p on p.session_id = s.id and p.class_id in (select class_id from cls)
  join public.subject sb on sb.id = p.subject_id left join public.course c on c.id = sb.course_id
  where s.kind = 'regular'
  order by 1, 12, 13;
$$;
revoke all on function public.my_exam_offers(bigint) from public, anon;
grant execute on function public.my_exam_offers(bigint) to authenticated;

create or replace function public.prepare_admit_cards(p_session bigint, p_section bigint, p_student bigint default null)
returns table (student_id bigint, student_name text, admission_no text, roll_no int, class_label text, photo_path text,
               withheld boolean, reason text, verify_token text, subject_ids bigint[])
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_s public.exam_session; v_first date; v_he boolean; v_sem public.semester; v_min numeric;
begin
  select * into v_s from public.exam_session where id = p_session and school_id = v_school;
  if v_s.id is null then raise exception 'Unknown exam'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown section'; end if;
  if p_student is not null then
    if not (app.is_admin_scope() or app.is_exams() or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
    if not (app.is_admin_scope() or app.is_exams()) and v_s.published_at is null then raise exception 'This exam is not published yet'; end if;
  elsif not (app.is_admin_scope() or app.is_exams() or app.ct_of_section(p_section, v_s.academic_year_id)) then
    raise exception 'Only the office or the class teacher can print admit cards';
  end if;
  v_he := public.is_higher_ed(v_school);
  -- the exam's own semester (term 1 = odd, 2 = even of the exam's year); the current one if there is none
  select * into v_sem from public.semester where school_id = v_school and academic_year_id = v_s.academic_year_id
     and kind = case v_s.term when 1 then 'odd' when 2 then 'even' else kind end order by is_current desc, starts_on desc limit 1;
  if v_sem.id is null then select * into v_sem from public.semester where school_id = v_school and is_current; end if;
  select attendance_minimum into v_min from public.school where id = v_school;
  select min(p.exam_date) into v_first from public.exam_paper p join public.section sec on sec.class_id = p.class_id where p.session_id = p_session and sec.id = p_section;
  insert into public.exam_admit_card (school_id, session_id, student_id)
  select v_school, p_session, e.student_id from public.student_enrollment e
   where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student)
     and (v_s.kind not in ('supplementary', 'improvement') or exists (select 1 from public.supp_registration sr where sr.session_id = p_session and sr.student_id = e.student_id))
  on conflict do nothing;
  return query
  with base as (
    select st.id sid, st.full_name, st.admission_no, e.roll_no::int roll, c.name || '-' || sec.name cls, st.photo_path, ac.verify_token tok,
      case when v_s.kind in ('supplementary', 'improvement') then (
             -- the supplementary fee must be paid (or extended) before the hall ticket, whatever its due date
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from public.fee_invoice i
             where i.id in (select sr.invoice_id from public.supp_registration sr where sr.session_id = p_session and sr.student_id = st.id)
               and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date))
           when v_s.needs_registration and exists (select 1 from public.fee_invoice i join public.exam_registration er on er.invoice_id = i.id
                where er.session_id = p_session and er.student_id = st.id and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date)) then (
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from public.fee_invoice i join public.exam_registration er on er.invoice_id = i.id
             where er.session_id = p_session and er.student_id = st.id and i.status in ('due', 'part'))
             + case when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end
           when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end bal,
      (v_s.kind <> 'regular' or not v_s.needs_registration or exists (select 1 from public.exam_registration er where er.session_id = p_session and er.student_id = st.id)) reg,
      case when v_s.kind in ('supplementary', 'improvement') then (
        select array_agg(distinct sb.id) from public.supp_registration sr join public.subject sb on sb.course_id = sr.course_id and sb.school_id = v_school
        where sr.session_id = p_session and sr.student_id = st.id)
           when v_he and v_sem.id is not null then (
        select array_agg(distinct sb.id) from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
        join public.subject sb on sb.course_id = pc.course_id and sb.school_id = v_school
        where r.semester_id = v_sem.id and r.student_id = st.id and r.status <> 'dropped') end subj,
      case when v_he and v_sem.id is not null and v_s.kind not in ('supplementary', 'improvement') then public.attendance_shortage(st.id, v_sem.id) end short
    from public.student_enrollment e
    join public.student st on st.id = e.student_id
    join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    join public.exam_admit_card ac on ac.session_id = p_session and ac.student_id = st.id
    where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student)
      and (v_s.kind not in ('supplementary', 'improvement') or exists (select 1 from public.supp_registration sr where sr.session_id = p_session and sr.student_id = st.id)))
  select b.sid, b.full_name, b.admission_no, b.roll, b.cls, b.photo_path,
    not b.reg or b.bal > 0 or b.short is not null,
    case when not b.reg then 'Not registered for this exam'
         when b.short is not null then 'Attendance short in ' || b.short
         when b.bal > 0 then (case when app.is_office() or app.owns_student(b.sid) then 'Fees overdue: Rs ' || to_char(b.bal, 'FM99,99,99,990.00') else 'Held back by the office' end) end,
    case when not b.reg or b.bal > 0 or b.short is not null then null else b.tok end,
    b.subj
  from base b
  order by b.roll nulls last, b.full_name;
end $$;

create or replace function public.slot_candidates(p_session bigint, p_date date, p_start time)
returns table (student_id bigint, sort_key text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.exam_session where id = p_session and school_id = public.current_school_id()),
  papers as (select p.* from public.exam_paper p, s where p.session_id = s.id and p.exam_date = p_date and p.starts_at = p_start),
  cur as (select m.* from public.semester m, s where m.school_id = s.school_id and m.academic_year_id = s.academic_year_id
            and m.kind = case s.term when 1 then 'odd' when 2 then 'even' else m.kind end order by m.is_current desc limit 1)
  -- class papers: students of those classes (in colleges, only those registered for the course)
  select distinct e.student_id, c.name || '-' || sec.name || '-' || lpad(coalesce(e.roll_no, 0)::text, 4, '0')
  from papers p join s on true join public.section sec on sec.class_id = p.class_id join public.class c on c.id = sec.class_id
  join public.student_enrollment e on e.section_id = sec.id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  where p.class_id is not null
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = e.student_id))
    and (not public.is_higher_ed(s.school_id) or not exists (select 1 from cur)
         or exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p.subject_id
                    where r.student_id = e.student_id and r.semester_id = (select id from cur) and pc.course_id = sb.course_id and r.status <> 'dropped'))
  union
  -- course papers of supplementary and improvement exams: their registered candidates
  select distinct r.student_id, 'zz-' || st.admission_no
  from papers p join public.subject sb on sb.id = p.subject_id join public.supp_registration r on r.session_id = p.session_id and r.course_id = sb.course_id
  join public.student st on st.id = r.student_id
  where p.class_id is null;
$$;
revoke all on function public.slot_candidates(bigint, date, time) from public, anon, authenticated;

commit;
notify pgrst, 'reload schema';
