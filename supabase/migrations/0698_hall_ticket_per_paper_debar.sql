-- Hall tickets for colleges and universities: a student short of attendance in only SOME courses still gets a hall ticket.
-- Papers of the short (and not condoned, dropped or withdrawn) courses are marked "Debarred" on the card; the reason is shown
-- on the student's and parent's screen and to the exam department, never printed on the card. Applies when the exam's
-- shortage rule is "withhold". "allow" prints everything; "approve" keeps holding the whole card until the exam department
-- allows the student. The whole card is still withheld when EVERY paper is barred, for unpaid fees, or for a malpractice debar.
-- Seating follows the same split (a barred paper gets no seat, the other papers do). The door check shows barred papers.

alter table exam.exam_admit_card add column if not exists barred jsonb;

create table if not exists exam.exam_barred_paper (
  session_id bigint not null references exam.exam_session(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  subject_id bigint not null references public.subject(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade,
  primary key (session_id, student_id, subject_id)
);
alter table exam.exam_barred_paper enable row level security;
revoke all on exam.exam_barred_paper from anon, authenticated;
grant all on exam.exam_barred_paper to service_role;

-- who is barred from which paper, and whether the whole card goes. One place, used by the hall ticket, the short list and seating.
create or replace function app.exam_short_split(p_session bigint, p_semester bigint, p_students bigint[])
returns table(student_id bigint, subject_id bigint, subject_name text, detail text, short_label text, whole boolean)
language sql stable security definer set search_path = '' as $$
  with s as (select * from exam.exam_session where id = p_session and school_id = public.current_school_id() and kind = 'regular'
               and shortage_rule <> 'allow' and public.is_higher_ed(school_id)),
  si as (select x.*, sb.name sname from s cross join app.short_items(p_semester, p_students) x join public.subject sb on sb.id = x.subject_id
         where p_semester is not null
           and not (s.shortage_rule = 'approve' and exists (select 1 from exam.exam_shortage_allow a where a.session_id = p_session and a.student_id = x.student_id))),
  one as (select distinct on (si.student_id, si.subject_id) si.student_id, si.subject_id, si.sname, si.label,
            si.sname || coalesce(' ' || si.part, '') || ': debarred, attendance ' || si.pct::float8 || '% (minimum ' || si.needs::float8 || '%)' detail
          from si order by si.student_id, si.subject_id, si.part nulls first),
  -- the papers the student actually sits: the class papers of the courses they are registered for
  ps as (select distinct e.student_id, p.subject_id from s
         join public.student_enrollment e on e.academic_year_id = s.academic_year_id and e.status = 'active' and e.student_id = any(p_students)
         join public.section sec on sec.id = e.section_id join exam.exam_paper p on p.session_id = s.id and p.class_id = sec.class_id
         where not exists (select 1 from acad.course_registration r0 where r0.student_id = e.student_id and r0.semester_id = p_semester)
            or exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
                       join public.subject sb on sb.course_id = pc.course_id
                       where r.student_id = e.student_id and r.semester_id = p_semester and sb.id = p.subject_id and r.status not in ('dropped', 'withdrawn'))),
  tot as (select ps.student_id, count(*) n from ps group by ps.student_id),
  br as (select o.*, ps.subject_id is not null in_ps from one o left join ps on ps.student_id = o.student_id and ps.subject_id = o.subject_id),
  agg as (select b.student_id, count(*) filter (where b.in_ps) nb, coalesce(t.n, 0) np from br b left join tot t on t.student_id = b.student_id group by b.student_id, t.n)
  select b.student_id, b.subject_id, b.sname, b.detail, b.label, (s.shortage_rule <> 'withhold' or a.np = 0 or a.nb = a.np)
  from br b join agg a on a.student_id = b.student_id cross join s
  where (s.shortage_rule <> 'withhold' or a.np = 0 or a.nb = a.np) or b.in_ps;
$$;
revoke all on function app.exam_short_split(bigint, bigint, bigint[]) from public, anon, authenticated;

-- the worked-out lists read by seating
create or replace function app.refresh_short_block(p_session bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare s exam.exam_session; v_sem bigint; n int := 0; v_sp jsonb;
begin
  select * into s from exam.exam_session where id = p_session and school_id = public.current_school_id();
  if s.id is null then return 0; end if;
  delete from exam.exam_short_block where session_id = p_session;
  delete from exam.exam_barred_paper where session_id = p_session;
  if s.kind <> 'regular' or s.shortage_rule = 'allow' or not public.is_higher_ed(s.school_id) then return 0; end if;
  v_sem := app.exam_semester(p_session);
  if v_sem is null then return 0; end if;
  select coalesce(jsonb_agg(jsonb_build_object('student_id', x.student_id, 'subject_id', x.subject_id, 'whole', x.whole)), '[]') into v_sp
    from app.exam_short_split(p_session, v_sem, (select coalesce(array_agg(distinct e.student_id), '{}') from app.exam_eligible(p_session) e)) x;
  insert into exam.exam_short_block (school_id, session_id, student_id)
  select distinct s.school_id, p_session, t.student_id from jsonb_to_recordset(v_sp) t(student_id bigint, subject_id bigint, whole boolean) where t.whole on conflict do nothing;
  get diagnostics n = row_count;
  insert into exam.exam_barred_paper (school_id, session_id, student_id, subject_id)
  select s.school_id, p_session, t.student_id, t.subject_id from jsonb_to_recordset(v_sp) t(student_id bigint, subject_id bigint, whole boolean) where not t.whole on conflict do nothing;
  return n;
end $$;

-- seating: a barred paper gets no seat for that student; the other papers do
create or replace function public.slot_candidates(p_session bigint, p_date date, p_start time without time zone)
returns table(student_id bigint, sort_key text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from exam.exam_session where id = p_session and school_id = public.current_school_id()),
  papers as (select p.* from exam.exam_paper p, s where p.session_id = s.id and p.exam_date = p_date and p.starts_at = p_start),
  cur as (select m.* from public.semester m, s where m.school_id = s.school_id and m.academic_year_id = s.academic_year_id
            and m.kind = case s.term when 1 then 'odd' when 2 then 'even' else m.kind end order by m.is_current desc limit 1)
  -- class papers: students of those classes (in colleges, only those registered for the course)
  select distinct e.student_id, c.name || '-' || sec.name || '-' || lpad(coalesce(e.roll_no, 0)::text, 4, '0')
  from papers p join s on true join public.section sec on sec.class_id = p.class_id join public.class c on c.id = sec.class_id
  join public.student_enrollment e on e.section_id = sec.id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  where p.class_id is not null
    and not exists (select 1 from exam.exam_short_block b where b.session_id = s.id and b.student_id = e.student_id)
    and not exists (select 1 from exam.exam_barred_paper bp where bp.session_id = s.id and bp.student_id = e.student_id and bp.subject_id = p.subject_id)
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from exam.exam_registration x where x.session_id = s.id and x.student_id = e.student_id and x.cancelled_at is null
                and not exists (select 1 from fees.fee_invoice i where i.id = x.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(x.student_id, current_date))))
    and (not public.is_higher_ed(s.school_id) or not exists (select 1 from cur)
         or exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p.subject_id
                    where r.student_id = e.student_id and r.semester_id = (select id from cur) and pc.course_id = sb.course_id and r.status not in ('dropped', 'withdrawn')))
  union
  -- students attending the course again this semester sit its class paper
  select distinct r.student_id, c.name || '-' || sec.name || '-' || lpad(coalesce(e.roll_no, 0)::text, 4, '0')
  from papers p join s on true join public.subject sb on sb.id = p.subject_id
  join acad.course_registration r on r.semester_id = (select id from cur) and r.is_repeat and r.status in ('registered', 'approved')
  join acad.programme_course pc on pc.id = r.programme_course_id and pc.course_id = sb.course_id
  join public.class pcl on pcl.id = p.class_id and pcl.programme_id = pc.programme_id and pcl.year_no = (pc.semester_no + 1) / 2
  join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where p.class_id is not null
    and not exists (select 1 from exam.exam_short_block b where b.session_id = s.id and b.student_id = r.student_id)
    and not exists (select 1 from exam.exam_barred_paper bp where bp.session_id = s.id and bp.student_id = r.student_id and bp.subject_id = p.subject_id)
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from exam.exam_registration x where x.session_id = s.id and x.student_id = r.student_id and x.cancelled_at is null
                and not exists (select 1 from fees.fee_invoice i where i.id = x.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(x.student_id, current_date))))
  union
  -- course papers of supplementary and improvement exams: their registered candidates
  select distinct r.student_id, 'zz-' || st.admission_no
  from papers p join public.subject sb on sb.id = p.subject_id join exam.supp_registration r on r.session_id = p.session_id and r.course_id = sb.course_id
  join public.student st on st.id = r.student_id
  where p.class_id is null
    -- an unpaid supplementary fee: no seat
    and not exists (select 1 from fees.fee_invoice i where i.id = r.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(r.student_id, current_date));
$$;

-- the exam department's list: which papers are barred for which students, and why
drop function if exists public.exam_short_list(bigint);
create function public.exam_short_list(p_session bigint)
returns table(student_id bigint, student_name text, admission_no text, class_label text, short_in text, allowed boolean, reason text, barred text, whole boolean)
language sql stable security definer set search_path = '' as $$
  with s as (select * from exam.exam_session where id = p_session and school_id = public.current_school_id() and kind = 'regular'
               and app.is_exams() and public.is_higher_ed(school_id)),
  el as (select x.* from s cross join app.exam_eligible(s.id) x),
  ids as (select coalesce(array_agg(distinct el.student_id), '{}') a from el),
  sh as (select si.student_id, string_agg(si.label, ', ' order by si.label) short_in
         from s cross join app.short_items(app.exam_semester(s.id), (select a from ids)) si group by si.student_id),
  sp as (select x.student_id, string_agg(x.detail, '; ' order by x.subject_name) filter (where not x.whole) barred, bool_or(x.whole) whole
         from s cross join app.exam_short_split(s.id, app.exam_semester(s.id), (select a from ids)) x group by x.student_id)
  select sh.student_id, st.full_name, st.admission_no, c.name || '-' || sec.name, sh.short_in, a.id is not null, a.reason, sp.barred, sp.whole
  from sh join public.student st on st.id = sh.student_id
  join (select distinct on (el.student_id) el.student_id, el.section_id from el) e on e.student_id = sh.student_id
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  left join exam.exam_shortage_allow a on a.session_id = p_session and a.student_id = sh.student_id
  left join sp on sp.student_id = sh.student_id
  order by c.name, sec.name, st.full_name;
$$;
revoke all on function public.exam_short_list(bigint) from public, anon;
grant execute on function public.exam_short_list(bigint) to authenticated;

-- the hall tickets
drop function if exists public.prepare_admit_cards(bigint, bigint, bigint);
create function public.prepare_admit_cards(p_session bigint, p_section bigint, p_student bigint default null)
returns table(student_id bigint, student_name text, admission_no text, roll_no integer, class_label text, photo_path text, withheld boolean, reason text, verify_token text, subject_ids bigint[], barred jsonb)
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_s exam.exam_session; v_first date; v_he boolean; v_sem public.semester; v_ids bigint[]; v_sp jsonb := '[]';
begin
  select * into v_s from exam.exam_session where id = p_session and school_id = v_school;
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
  select min(p.exam_date) into v_first from exam.exam_paper p join public.section sec on sec.class_id = p.class_id where p.session_id = p_session and sec.id = p_section;
  insert into exam.exam_admit_card (school_id, session_id, student_id)
  select v_school, p_session, e.student_id from public.student_enrollment e
   where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student)
     and (v_s.kind not in ('supplementary', 'improvement') or exists (select 1 from exam.supp_registration sr where sr.session_id = p_session and sr.student_id = e.student_id))
  on conflict do nothing;
  select array_agg(e.student_id) into v_ids from public.student_enrollment e
   where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student);
  -- shortage: who is barred from which paper, worked out once for the whole section
  if v_he and v_sem.id is not null and v_s.kind not in ('supplementary', 'improvement') and v_ids is not null then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_sp from app.exam_short_split(p_session, v_sem.id, v_ids) x;
  end if;
  -- what the door check shows: the names of the barred papers (never the reason)
  with nb as (
    select ac.id, (select jsonb_agg(jsonb_build_object('subject_id', t.subject_id, 'subject', t.subject_name) order by t.subject_name)
                   from jsonb_to_recordset(v_sp) t(student_id bigint, subject_id bigint, subject_name text, detail text, short_label text, whole boolean)
                   where t.student_id = ac.student_id and not t.whole) j
    from exam.exam_admit_card ac where ac.session_id = p_session and ac.student_id = any(coalesce(v_ids, '{}')))
  update exam.exam_admit_card ac set barred = nb.j from nb where nb.id = ac.id and ac.barred is distinct from nb.j;
  return query
  with base as (
    select st.id sid, st.full_name, st.admission_no, e.roll_no::int roll, c.name || '-' || sec.name cls, st.photo_path, ac.verify_token tok,
      case when v_s.kind in ('supplementary', 'improvement') then (
             -- the supplementary fee must be paid (or extended) before the hall ticket, whatever its due date
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from fees.fee_invoice i
             where i.id in (select sr.invoice_id from exam.supp_registration sr where sr.session_id = p_session and sr.student_id = st.id)
               and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date))
           when v_s.needs_registration and exists (select 1 from fees.fee_invoice i join exam.exam_registration er on er.invoice_id = i.id
                where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date)) then (
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from fees.fee_invoice i join exam.exam_registration er on er.invoice_id = i.id
             where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null and i.status in ('due', 'part'))
             + case when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end
           when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end bal,
      (v_s.kind <> 'regular' or not v_s.needs_registration or exists (select 1 from exam.exam_registration er where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null)) reg,
      case when v_s.kind in ('supplementary', 'improvement') then (
        select array_agg(distinct sb.id) from exam.supp_registration sr join public.subject sb on sb.course_id = sr.course_id and sb.school_id = v_school
        where sr.session_id = p_session and sr.student_id = st.id)
           when v_he and v_sem.id is not null then (
        select array_agg(distinct sb.id) from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
        join public.subject sb on sb.course_id = pc.course_id and sb.school_id = v_school
        where r.semester_id = v_sem.id and r.student_id = st.id and r.status not in ('dropped', 'withdrawn')) end subj,
      -- the whole card is held for shortage: every paper barred, or the rule is "approve" and the student is not allowed
      (select string_agg(t.short_label, ', ' order by t.short_label)
         from jsonb_to_recordset(v_sp) t(student_id bigint, subject_id bigint, subject_name text, detail text, short_label text, whole boolean)
         where t.student_id = st.id and t.whole) short,
      (select jsonb_agg(jsonb_build_object('subject_id', t.subject_id, 'subject', t.subject_name, 'reason', t.detail) order by t.subject_name)
         from jsonb_to_recordset(v_sp) t(student_id bigint, subject_id bigint, subject_name text, detail text, short_label text, whole boolean)
         where t.student_id = st.id and not t.whole) bar
    from public.student_enrollment e
    join public.student st on st.id = e.student_id
    join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    join exam.exam_admit_card ac on ac.session_id = p_session and ac.student_id = st.id
    where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student)
      and (v_s.kind not in ('supplementary', 'improvement') or exists (select 1 from exam.supp_registration sr where sr.session_id = p_session and sr.student_id = st.id)))
  select b.sid, b.full_name, b.admission_no, b.roll, b.cls, b.photo_path,
    not b.reg or b.bal > 0 or b.short is not null,
    case when not b.reg then 'Not registered for this exam'
         when b.short is not null then 'Attendance short in ' || b.short || case when v_s.shortage_rule = 'approve' then ' (the exam department can allow it)' else '' end
         when b.bal > 0 then (case when app.is_office() or app.owns_student(b.sid) then 'Fees overdue: Rs ' || to_char(b.bal, 'FM99,99,99,990.00') else 'Held back by the office' end) end,
    case when not b.reg or b.bal > 0 or b.short is not null then null else b.tok end,
    b.subj,
    case when not b.reg or b.bal > 0 or b.short is not null then null else b.bar end
  from base b
  order by b.roll nulls last, b.full_name;
end $$;
-- same access as before: signed-in users (the function checks who may print which card)
revoke all on function public.prepare_admit_cards(bigint, bigint, bigint) from public;
revoke all on function public.prepare_admit_cards(bigint, bigint, bigint) from anon;
grant execute on function public.prepare_admit_cards(bigint, bigint, bigint) to authenticated, service_role;

-- the door check: barred papers are shown as debarred
drop function if exists public.verify_admit_card(text);
create function public.verify_admit_card(p_token text)
returns table(valid boolean, student_name text, class_label text, exam_name text, school_name text, debarred text[])
language sql stable security definer set search_path = '' as $$
  select st.status = 'active' and s.published_at is not null, st.full_name,
         (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
           where e.student_id = st.id and e.academic_year_id = s.academic_year_id limit 1),
         s.name, sc.name,
         (select array_agg(x ->> 'subject' order by x ->> 'subject') from jsonb_array_elements(coalesce(ac.barred, '[]'::jsonb)) x)
  from exam.exam_admit_card ac join exam.exam_session s on s.id = ac.session_id
  join public.student st on st.id = ac.student_id join public.school sc on sc.id = ac.school_id
  where ac.verify_token = p_token and length(p_token) between 20 and 64;
$$;
revoke all on function public.verify_admit_card(text) from public;
grant execute on function public.verify_admit_card(text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
