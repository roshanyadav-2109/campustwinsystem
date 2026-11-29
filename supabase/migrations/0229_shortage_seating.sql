-- Attendance shortage and the exam, per exam (colleges and universities):
--   withhold (default, as before): a student short of attendance gets no hall ticket and no seat;
--   allow: everyone sits, short or not;
--   approve: short students sit only when the exam department allows them (with a reason).
-- Condoned or relaxed shortages count as not short, as before. Seating follows the same rule: the short list is
-- worked out once per exam (exam_short_block), when seating is planned and whenever the rule or the allowed list changes.
begin;
alter table public.exam_session add column if not exists shortage_rule text not null default 'withhold' check (shortage_rule in ('withhold', 'allow', 'approve'));

create table if not exists public.exam_shortage_allow (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  session_id  bigint not null references public.exam_session(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  reason      text not null check (char_length(reason) between 3 and 200),
  allowed_by  bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (session_id, student_id)
);
alter table public.exam_shortage_allow enable row level security;
drop policy if exists tenant_isolation on public.exam_shortage_allow;
create policy tenant_isolation on public.exam_shortage_allow as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists esa_read on public.exam_shortage_allow;
create policy esa_read on public.exam_shortage_allow for select to authenticated using ((select app.is_exams()) or (select app.is_admin_scope()));
revoke all on public.exam_shortage_allow from anon, authenticated;
grant select on public.exam_shortage_allow to authenticated;
grant all on public.exam_shortage_allow to service_role;

-- who may not sit this exam for shortage (worked out once; read by seating)
create table if not exists public.exam_short_block (
  school_id  bigint not null references public.school(id) on delete cascade,
  session_id bigint not null references public.exam_session(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  primary key (session_id, student_id)
);
alter table public.exam_short_block enable row level security;
revoke all on public.exam_short_block from anon, authenticated;
grant all on public.exam_short_block to service_role;

-- the exam's semester (term 1 = odd, 2 = even of the exam's year; else the current one)
create or replace function app.exam_semester(p_session bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.id from public.exam_session s join public.semester m on m.school_id = s.school_id and m.academic_year_id = s.academic_year_id
      and m.kind = case s.term when 1 then 'odd' when 2 then 'even' else m.kind end
     where s.id = p_session order by m.is_current desc, m.starts_on desc limit 1),
    (select m.id from public.exam_session s join public.semester m on m.school_id = s.school_id and m.is_current where s.id = p_session limit 1));
$$;
revoke all on function app.exam_semester(bigint) from public, anon, authenticated;

create or replace function app.refresh_short_block(p_session bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.exam_session; v_sem bigint; n int := 0;
begin
  select * into s from public.exam_session where id = p_session and school_id = public.current_school_id();
  if s.id is null then return 0; end if;
  delete from public.exam_short_block where session_id = p_session;
  if s.kind <> 'regular' or s.shortage_rule = 'allow' or not public.is_higher_ed(s.school_id) then return 0; end if;
  v_sem := app.exam_semester(p_session);
  if v_sem is null then return 0; end if;
  insert into public.exam_short_block (school_id, session_id, student_id)
  select distinct s.school_id, p_session, si.student_id
  from app.short_items(v_sem, (select coalesce(array_agg(distinct x.student_id), '{}') from app.exam_eligible(p_session) x)) si
  where s.shortage_rule = 'withhold'
     or not exists (select 1 from public.exam_shortage_allow a where a.session_id = p_session and a.student_id = si.student_id)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.refresh_short_block(bigint) from public, anon, authenticated;

-- the exam department: the rule, and allowing a short student
create or replace function public.set_shortage_rule(p_session bigint, p_rule text) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_exams() then raise exception 'Only the exam department can change this'; end if;
  if p_rule not in ('withhold', 'allow', 'approve') then raise exception 'Choose withhold, allow or approve'; end if;
  update public.exam_session set shortage_rule = p_rule where id = p_session and school_id = public.current_school_id() and kind = 'regular';
  if not found then raise exception 'Choose a regular exam'; end if;
  return app.refresh_short_block(p_session);
end $$;
revoke all on function public.set_shortage_rule(bigint, text) from public, anon;
grant execute on function public.set_shortage_rule(bigint, text) to authenticated;

create or replace function public.allow_short_student(p_session bigint, p_student bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.is_exams() then raise exception 'Only the exam department can allow a student'; end if;
  if not exists (select 1 from public.exam_session where id = p_session and school_id = v_school and kind = 'regular') then raise exception 'Choose a regular exam'; end if;
  if not exists (select 1 from app.exam_eligible(p_session) x where x.student_id = p_student) then raise exception 'This student does not sit this exam'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason'; end if;
  insert into public.exam_shortage_allow (school_id, session_id, student_id, reason, allowed_by)
  values (v_school, p_session, p_student, left(trim(p_reason), 200), app.my_staff_id())
  on conflict (session_id, student_id) do update set reason = excluded.reason, allowed_by = excluded.allowed_by, created_at = now();
  delete from public.exam_short_block b where b.session_id = p_session and b.student_id = p_student
    and (select shortage_rule from public.exam_session where id = p_session) = 'approve';
end $$;
revoke all on function public.allow_short_student(bigint, bigint, text) from public, anon;
grant execute on function public.allow_short_student(bigint, bigint, text) to authenticated;

create or replace function public.revoke_short_student(p_session bigint, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_exams() then raise exception 'Only the exam department can change this'; end if;
  delete from public.exam_shortage_allow where session_id = p_session and student_id = p_student and school_id = public.current_school_id();
  if found then perform app.refresh_short_block(p_session); end if;
end $$;
revoke all on function public.revoke_short_student(bigint, bigint) from public, anon;
grant execute on function public.revoke_short_student(bigint, bigint) to authenticated;

-- the short students of an exam (exam department)
create or replace function public.exam_short_list(p_session bigint)
returns table (student_id bigint, student_name text, admission_no text, class_label text, short_in text, allowed boolean, reason text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.exam_session where id = p_session and school_id = public.current_school_id() and kind = 'regular'
               and app.is_exams() and public.is_higher_ed(school_id)),
  el as (select x.* from s cross join app.exam_eligible(s.id) x),
  sh as (select si.student_id, string_agg(si.label, ', ' order by si.label) short_in
         from s cross join app.short_items(app.exam_semester(s.id), (select coalesce(array_agg(distinct student_id), '{}') from el)) si group by si.student_id)
  select sh.student_id, st.full_name, st.admission_no, c.name || '-' || sec.name, sh.short_in, a.id is not null, a.reason
  from sh join public.student st on st.id = sh.student_id
  join (select distinct on (student_id) student_id, section_id from el) e on e.student_id = sh.student_id
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  left join public.exam_shortage_allow a on a.session_id = p_session and a.student_id = sh.student_id
  order by c.name, sec.name, st.full_name;
$$;
revoke all on function public.exam_short_list(bigint) from public, anon;
grant execute on function public.exam_short_list(bigint) to authenticated;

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
                where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date)) then (
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from public.fee_invoice i join public.exam_registration er on er.invoice_id = i.id
             where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null and i.status in ('due', 'part'))
             + case when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end
           when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end bal,
      (v_s.kind <> 'regular' or not v_s.needs_registration or exists (select 1 from public.exam_registration er where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null)) reg,
      case when v_s.kind in ('supplementary', 'improvement') then (
        select array_agg(distinct sb.id) from public.supp_registration sr join public.subject sb on sb.course_id = sr.course_id and sb.school_id = v_school
        where sr.session_id = p_session and sr.student_id = st.id)
           when v_he and v_sem.id is not null then (
        select array_agg(distinct sb.id) from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
        join public.subject sb on sb.course_id = pc.course_id and sb.school_id = v_school
        where r.semester_id = v_sem.id and r.student_id = st.id and r.status not in ('dropped', 'withdrawn')) end subj,
      case when v_he and v_sem.id is not null and v_s.kind not in ('supplementary', 'improvement') and v_s.shortage_rule <> 'allow'
                and not (v_s.shortage_rule = 'approve' and exists (select 1 from public.exam_shortage_allow a where a.session_id = p_session and a.student_id = st.id))
           then public.attendance_shortage(st.id, v_sem.id) end short
    from public.student_enrollment e
    join public.student st on st.id = e.student_id
    join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    join public.exam_admit_card ac on ac.session_id = p_session and ac.student_id = st.id
    where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student)
      and (v_s.kind not in ('supplementary', 'improvement') or exists (select 1 from public.supp_registration sr where sr.session_id = p_session and sr.student_id = st.id)))
  select b.sid, b.full_name, b.admission_no, b.roll, b.cls, b.photo_path,
    not b.reg or b.bal > 0 or b.short is not null,
    case when not b.reg then 'Not registered for this exam'
         when b.short is not null then 'Attendance short in ' || b.short || case when v_s.shortage_rule = 'approve' then ' (the exam department can allow it)' else '' end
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
    and not exists (select 1 from public.exam_short_block b where b.session_id = s.id and b.student_id = e.student_id)
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = e.student_id and x.cancelled_at is null
                and not exists (select 1 from public.fee_invoice i where i.id = x.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(x.student_id, current_date))))
    and (not public.is_higher_ed(s.school_id) or not exists (select 1 from cur)
         or exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p.subject_id
                    where r.student_id = e.student_id and r.semester_id = (select id from cur) and pc.course_id = sb.course_id and r.status not in ('dropped', 'withdrawn')))
  union
  -- students attending the course again this semester sit its class paper
  select distinct r.student_id, c.name || '-' || sec.name || '-' || lpad(coalesce(e.roll_no, 0)::text, 4, '0')
  from papers p join s on true join public.subject sb on sb.id = p.subject_id
  join public.course_registration r on r.semester_id = (select id from cur) and r.is_repeat and r.status in ('registered', 'approved')
  join public.programme_course pc on pc.id = r.programme_course_id and pc.course_id = sb.course_id
  join public.class pcl on pcl.id = p.class_id and pcl.programme_id = pc.programme_id and pcl.year_no = (pc.semester_no + 1) / 2
  join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where p.class_id is not null
    and not exists (select 1 from public.exam_short_block b where b.session_id = s.id and b.student_id = r.student_id)
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = r.student_id and x.cancelled_at is null
                and not exists (select 1 from public.fee_invoice i where i.id = x.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(x.student_id, current_date))))
  union
  -- course papers of supplementary and improvement exams: their registered candidates
  select distinct r.student_id, 'zz-' || st.admission_no
  from papers p join public.subject sb on sb.id = p.subject_id join public.supp_registration r on r.session_id = p.session_id and r.course_id = sb.course_id
  join public.student st on st.id = r.student_id
  where p.class_id is null
    -- an unpaid supplementary fee: no seat
    and not exists (select 1 from public.fee_invoice i where i.id = r.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(r.student_id, current_date));
$$;
revoke all on function public.slot_candidates(bigint, date, time) from public, anon, authenticated;

create or replace function public.generate_seating(p_session bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); sl record; n int := 0; v_need int; v_cap int;
begin
  if not app.is_exams() then raise exception 'Only the exam cell can plan seating'; end if;
  if not exists (select 1 from public.exam_session where id = p_session and school_id = v_school) then raise exception 'Unknown exam'; end if;
  if exists (select 1 from public.exam_seat where session_id = p_session and (present is not null or exam_date < (now() at time zone 'Asia/Kolkata')::date)) then
    raise exception 'The exam has started (attendance is marked or a paper is over); seating can no longer be re-planned';
  end if;
  -- who is held back for shortage, worked out once for every slot
  perform app.refresh_short_block(p_session);
  delete from public.exam_duty where session_id = p_session;
  delete from public.exam_seat where session_id = p_session;
  for sl in select distinct exam_date, starts_at from public.exam_paper where session_id = p_session order by 1, 2 loop
    with c as (select x.student_id, x.sort_key, split_part(x.sort_key, '-', 1) || '-' || split_part(x.sort_key, '-', 2) grp
               from public.slot_candidates(p_session, sl.exam_date, sl.starts_at) x),
    c2 as (select c.*, row_number() over (partition by c.grp order by c.sort_key) rn from c),
    -- students with a scribe or extra time first, so they fill the rooms set aside for them
    ordered as (select c2.student_id, row_number() over (order by (exists (select 1 from public.exam_accommodation a where a.student_id = c2.student_id and (a.session_id = p_session or a.session_id is null))) desc, c2.rn, c2.grp, c2.student_id) k from c2),
    rooms as (select r.id, coalesce(sum(r.capacity) over (order by r.special desc, r.sort, r.name rows between unbounded preceding and 1 preceding), 0) lo, sum(r.capacity) over (order by r.special desc, r.sort, r.name) hi
              from public.exam_room r where r.school_id = v_school and r.active
                and not exists (select 1 from public.exam_seat o where o.room_id = r.id and o.exam_date = sl.exam_date and o.starts_at = sl.starts_at and o.session_id <> p_session)),
    ins as (insert into public.exam_seat (school_id, session_id, exam_date, starts_at, student_id, room_id, seat_no)
            select v_school, p_session, sl.exam_date, sl.starts_at, o.student_id, r.id, (o.k - r.lo)::int
            from ordered o join rooms r on o.k > r.lo and o.k <= r.hi returning 1)
    select (select count(*) from ins), (select count(*) from c), (select coalesce(max(hi), 0) from rooms) into v_cap, v_need, n;
    if v_cap < v_need then
      raise exception 'On % at % there are % candidates but the free rooms seat %', to_char(sl.exam_date, 'DD Mon'), to_char(sl.starts_at, 'HH24:MI'), v_need, n;
    end if;
  end loop;
  update public.exam_seat x set seat_label = case when r.rows_n is null or r.benches_n is null then x.seat_no::text else
      'R' || (((x.seat_no - 1) / r.per_bench) / r.benches_n + 1) || '-B' || (((x.seat_no - 1) / r.per_bench) % r.benches_n + 1)
      || case when r.per_bench > 1 then chr(65 + ((x.seat_no - 1) % r.per_bench)) else '' end end
  from public.exam_room r where r.id = x.room_id and x.session_id = p_session;
  select count(*) into n from public.exam_seat where session_id = p_session;
  return n;
end $$;

commit;
notify pgrst, 'reload schema';
