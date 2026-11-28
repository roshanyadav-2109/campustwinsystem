-- Attendance rules per subject (colleges and universities): a minimum per subject (the institution's 75% unless set),
-- optionally a minimum per part, and whether theory and practical count together (one figure) or separately (each part
-- must reach its minimum too). The subject's teacher may set it; once the examinations department sets it, theirs stands.
-- Every shortage check (hall tickets, results, holds, relaxations) now reads the subject's rule. "On duty" is now
-- "Event or sports" in the words families see.
begin;

alter table public.subject
  add column if not exists attendance_minimum numeric(5,2) check (attendance_minimum is null or attendance_minimum between 0 and 100),
  add column if not exists part_minimum jsonb not null default '{}'::jsonb,
  add column if not exists parts_count text not null default 'together' check (parts_count in ('together', 'separately')),
  add column if not exists minimum_by_exams boolean not null default false;

-- the shortages of some students in a semester: per course, and per part where parts count separately;
-- condoned courses and dropped courses do not count. One pass for many students.
create or replace function app.short_items(p_semester bigint, p_students bigint[])
returns table (student_id bigint, subject_id bigint, part text, pct numeric, needs numeric, label text)
language sql stable security definer set search_path = '' as $$
  with s as (
    select sm.id, sm.school_id, sm.starts_on, sc.attendance_minimum smin,
           coalesce(case when sc.attendance_lock_mode in ('cutoff', 'both') then sm.attendance_cutoff end, sm.ends_on) v_end
    from public.semester sm join public.school sc on sc.id = sm.school_id where sm.id = p_semester),
  rec as (
    select a.student_id, a.subject_id, coalesce(a.component, case when sb.components = '{practical}' then 'practical' else 'theory' end) part,
           a.status in ('present', 'late') here, sb.parts_count = 'separately' and cardinality(sb.components) > 1 sep
    from s join public.attendance_record a on a.school_id = s.school_id and a.on_date between s.starts_on and s.v_end
    join public.subject sb on sb.id = a.subject_id
    where a.student_id = any(p_students) and a.period is not null and a.subject_id is not null),
  allx as (
    select r.student_id, r.subject_id, null::text part, 100.0 * count(*) filter (where r.here) / count(*) raw from rec r group by 1, 2
    union all
    select r.student_id, r.subject_id, r.part, 100.0 * count(*) filter (where r.here) / count(*) from rec r where r.sep group by 1, 2, 3)
  select x.student_id, x.subject_id, x.part, round(x.raw, 1), n.needs,
         sb.name || coalesce(' ' || x.part, '') || ' (' || round(x.raw, 1)::float8 || '%'
           || case when n.needs <> s.smin then ', needs ' || n.needs::float8 || '%' else '' end || ')'
  from allx x join public.subject sb on sb.id = x.subject_id cross join s
  cross join lateral (select coalesce(case when x.part is not null then (sb.part_minimum ->> x.part)::numeric end, sb.attendance_minimum, s.smin) needs) n
  where x.raw < n.needs
    and not exists (select 1 from public.attendance_condonation cd where cd.semester_id = s.id and cd.student_id = x.student_id and cd.subject_id = x.subject_id)
    and not exists (select 1 from public.course_registration rg join public.programme_course pc on pc.id = rg.programme_course_id
                    where rg.student_id = x.student_id and rg.semester_id = s.id and pc.course_id = sb.course_id and rg.status = 'dropped');
$$;
revoke all on function app.short_items(bigint, bigint[]) from public, anon, authenticated;

create or replace function public.attendance_shortage(p_student bigint, p_semester bigint) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(label, ', ' order by label) from app.short_items(p_semester, array[p_student]);
$$;

-- the subject's rule: its teacher, or the examinations department (whose setting then stands)
create or replace function public.set_subject_attendance(p_subject bigint, p_count text, p_minimum numeric, p_parts jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare sb public.subject; v_exams boolean := coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false); k text; v jsonb;
begin
  select * into sb from public.subject where id = p_subject and school_id = public.current_school_id();
  if sb.id is null then raise exception 'Unknown subject'; end if;
  if not public.is_higher_ed(sb.school_id) then raise exception 'For colleges and universities'; end if;
  if not v_exams then
    if not exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.subject_id = p_subject and ta.academic_year_id = app.current_year_id()) then
      raise exception 'Only the subject''s teacher or the examinations department can set this';
    end if;
    if sb.minimum_by_exams then raise exception 'The examinations department has set this subject''s rule: ask them to change it'; end if;
  end if;
  if p_count is null or p_count not in ('together', 'separately') then raise exception 'Choose together or separately'; end if;
  if p_minimum is not null and (p_minimum < 0 or p_minimum > 100) then raise exception 'The minimum is 0 to 100 percent'; end if;
  p_parts := coalesce(p_parts, '{}'::jsonb);
  if jsonb_typeof(p_parts) <> 'object' then raise exception 'Unknown part minimums'; end if;
  for k, v in select * from jsonb_each(p_parts) loop
    if not (k = any(sb.components)) then raise exception 'This subject has no % part', k; end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 100 then raise exception 'The minimum for % is 0 to 100 percent', k; end if;
  end loop;
  update public.subject set parts_count = p_count, attendance_minimum = p_minimum, part_minimum = p_parts,
    -- the examinations department's rule stands until it puts the subject back to the defaults
    minimum_by_exams = case when v_exams then not (p_count = 'together' and p_minimum is null and p_parts = '{}'::jsonb) else false end
  where id = sb.id;
end $$;
revoke all on function public.set_subject_attendance(bigint, text, numeric, jsonb) from public, anon;
grant execute on function public.set_subject_attendance(bigint, text, numeric, jsonb) to authenticated;

drop function if exists public.course_attendance(bigint, bigint);
create function public.course_attendance(p_section bigint default null, p_student bigint default null)
returns table (student_id bigint, student_name text, subject_id bigint, subject text, held int, attended int, percent numeric, short boolean, condoned boolean, needs numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; v_min numeric; v_end date; v_mine_only boolean := false;
begin
  select * into s from public.semester where school_id = v_school and is_current;
  if s.id is null then return; end if;
  if p_student is not null then
    if not (coalesce(app.is_admin_scope(), false) or app.owns_student(p_student) or app.my_staff_id() is not null) then raise exception 'Not allowed'; end if;
  elsif p_section is null and exists (select 1 from app.my_positions_now() p join public.position_title t on t.id = p.title_id where t.access_type in ('dean', 'dept_head', 'programme_coord')) then
    v_mine_only := not coalesce(app.is_admin_scope(), false); -- Deans, HoDs and coordinators see the summary of their own area (owner)
  elsif p_section is null or not (coalesce(app.is_admin_scope(), false) or coalesce(p_section in (select app.my_scope_sections()), false) or coalesce(app.ct_of_section(p_section, s.academic_year_id), false) or coalesce(app.teaches_section(p_section, s.academic_year_id), false)) then
    raise exception 'Not allowed';
  end if;
  select attendance_minimum, coalesce(case when attendance_lock_mode in ('cutoff', 'both') then s.attendance_cutoff end, s.ends_on) into v_min, v_end from public.school where id = v_school;
  return query
  select a.student_id, st.full_name, a.subject_id, sb.name,
    count(*)::int, count(*) filter (where a.status in ('present', 'late'))::int,
    round(100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*), 1),
    100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*) < coalesce(sb.attendance_minimum, v_min)
      or (sb.parts_count = 'separately' and cardinality(sb.components) > 1 and exists (
        select 1 from public.attendance_record a2 where a2.student_id = a.student_id and a2.subject_id = a.subject_id and a2.period is not null
          and a2.on_date between s.starts_on and v_end
        group by coalesce(a2.component, 'theory')
        having 100.0 * count(*) filter (where a2.status in ('present', 'late')) / count(*) < coalesce((sb.part_minimum ->> coalesce(a2.component, 'theory'))::numeric, sb.attendance_minimum, v_min))),
    exists (select 1 from public.attendance_condonation c where c.semester_id = s.id and c.student_id = a.student_id and c.subject_id = a.subject_id),
    coalesce(sb.attendance_minimum, v_min)
  from public.attendance_record a
  join public.student st on st.id = a.student_id join public.subject sb on sb.id = a.subject_id
  where a.school_id = v_school and a.period is not null and a.subject_id is not null
    and a.on_date between s.starts_on and v_end
    and (p_section is null or a.section_id = p_section) and (p_student is null or a.student_id = p_student)
    and (not v_mine_only or a.student_id in (select app.my_dept_students()))
  group by a.student_id, st.full_name, a.subject_id, sb.id, sb.name
  order by st.full_name, sb.name;
end $$;
revoke all on function public.course_attendance(bigint, bigint) from public, anon;
grant execute on function public.course_attendance(bigint, bigint) to authenticated;

drop function if exists public.course_attendance_parts(bigint, bigint);
create function public.course_attendance_parts(p_section bigint default null, p_student bigint default null)
returns table (student_id bigint, subject_id bigint, component text, held int, attended int, percent numeric, short boolean, needs numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; v_min numeric; v_end date; v_mine_only boolean := false;
begin
  select * into s from public.semester where school_id = v_school and is_current;
  if s.id is null then return; end if;
  if p_student is not null then
    if not (coalesce(app.is_admin_scope(), false) or app.owns_student(p_student) or app.my_staff_id() is not null) then raise exception 'Not allowed'; end if;
  elsif p_section is null and exists (select 1 from app.my_positions_now() p join public.position_title t on t.id = p.title_id where t.access_type in ('dean', 'dept_head', 'programme_coord')) then
    v_mine_only := not coalesce(app.is_admin_scope(), false); -- Deans, HoDs and coordinators see the summary of their own area (owner)
  elsif p_section is null or not (coalesce(app.is_admin_scope(), false) or coalesce(p_section in (select app.my_scope_sections()), false) or coalesce(app.ct_of_section(p_section, s.academic_year_id), false) or coalesce(app.teaches_section(p_section, s.academic_year_id), false)) then
    raise exception 'Not allowed';
  end if;
  select attendance_minimum, coalesce(case when attendance_lock_mode in ('cutoff', 'both') then s.attendance_cutoff end, s.ends_on) into v_min, v_end from public.school where id = v_school;
  return query
  select a.student_id, a.subject_id, coalesce(a.component, case when sb.components = '{practical}' then 'practical' else 'theory' end),
    count(*)::int, count(*) filter (where a.status in ('present', 'late'))::int,
    round(100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*), 1),
    sb.parts_count = 'separately' and 100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*)
      < coalesce((sb.part_minimum ->> coalesce(a.component, case when sb.components = '{practical}' then 'practical' else 'theory' end))::numeric, sb.attendance_minimum, v_min),
    coalesce((sb.part_minimum ->> coalesce(a.component, case when sb.components = '{practical}' then 'practical' else 'theory' end))::numeric, sb.attendance_minimum, v_min)
  from public.attendance_record a join public.subject sb on sb.id = a.subject_id
  where a.school_id = v_school and a.period is not null and a.subject_id is not null
    and a.on_date between s.starts_on and v_end
    and (p_section is null or a.section_id = p_section) and (p_student is null or a.student_id = p_student)
    and (not v_mine_only or a.student_id in (select app.my_dept_students()))
  group by a.student_id, a.subject_id, 3, sb.id
  order by 1, 2, 3;
end $$;
revoke all on function public.course_attendance_parts(bigint, bigint) from public, anon;
grant execute on function public.course_attendance_parts(bigint, bigint) to authenticated;

create or replace function public.current_holds(p_section bigint default null)
returns table (student_id bigint, student_name text, admission_no text, section_label text, kind text, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; sc public.school; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_end date; v_admin boolean;
begin
  select * into s from public.semester where school_id = v_school and is_current;
  select * into sc from public.school where id = v_school;
  if s.id is null or app.my_staff_id() is null then return; end if;
  v_admin := coalesce(app.is_admin_scope(), false);
  v_end := coalesce(case when sc.attendance_lock_mode in ('cutoff', 'both') then s.attendance_cutoff end, s.ends_on);
  return query
  with studs as (
    select e.student_id sid, st.full_name, st.admission_no, c.name || '-' || sec.name lbl
    from public.student_enrollment e join public.student st on st.id = e.student_id
    join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    where e.school_id = v_school and e.academic_year_id = s.academic_year_id and e.status = 'active'
      and (p_section is null or e.section_id = p_section)
      and (v_admin or app.ct_of_section(e.section_id, s.academic_year_id))),
  short as (
    select si.student_id sid, string_agg(si.label, ', ' order by si.label) why
    from app.short_items(s.id, array(select x.sid from studs x)) si group by si.student_id),
  dues as (
    select i.student_id sid, sum(i.amount - coalesce(i.paid_amount, 0)) bal
    from public.fee_invoice i join studs on studs.sid = i.student_id
    where v_admin and i.status in ('due', 'part') and i.due_date < v_today
      and not exists (select 1 from public.relaxation_request r where r.kind = 'fees' and r.student_id = i.student_id and r.status = 'approved' and r.until >= v_today)
    group by i.student_id having sum(i.amount - coalesce(i.paid_amount, 0)) > 0)
  select st.sid, st.full_name, st.admission_no, st.lbl, 'attendance'::text, 'Attendance short in ' || sh.why
  from studs st join short sh on sh.sid = st.sid
  union all
  select st.sid, st.full_name, st.admission_no, st.lbl, 'fees'::text, 'Fees overdue: Rs ' || to_char(d.bal, 'FM99,99,99,990.00')
  from studs st join dues d on d.sid = st.sid
  order by 4, 2, 5;
end $$;

create or replace function public.result_hold_reason(p_student bigint, p_semester bigint, p_fees boolean default true) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_manual text; v_short text; sc public.school; s public.semester; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select sr.withheld_reason into v_manual from public.semester_result sr where sr.student_id = p_student and sr.semester_id = p_semester;
  if v_manual is not null then return v_manual; end if;
  if exists (select 1 from public.exam_incident i join public.exam_session es on es.id = i.session_id join public.semester sm on sm.id = p_semester
             where i.student_id = p_student and i.status = 'open' and es.academic_year_id = sm.academic_year_id
               and (es.term = case sm.kind when 'odd' then 1 when 'even' then 2 end or es.for_semester_id = sm.id)) then
    return 'Malpractice report under inquiry';
  end if;
  if exists (select 1 from public.exam_incident i join public.exam_session es on es.id = i.session_id join public.semester sm on sm.id = p_semester
             where i.student_id = p_student and i.status = 'penalised' and i.penalty in ('cancel_all', 'debar') and es.academic_year_id = sm.academic_year_id
               and (es.term = case sm.kind when 'odd' then 1 when 'even' then 2 end or es.for_semester_id = sm.id)) then
    return 'Result withheld: malpractice penalty';
  end if;
  select * into s from public.semester where id = p_semester;
  select * into sc from public.school where id = s.school_id;
  v_short := public.attendance_shortage(p_student, p_semester);
  if v_short is not null then return 'Attendance short in ' || v_short; end if;
  if p_fees and sc.hold_results_fees and public.overdue_fees(p_student, least(v_today, s.ends_on + 1)) > 0
     and not public.fee_relaxed(p_student, v_today) then return 'Fees overdue'; end if;
  return null;
end $$;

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
           when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end bal,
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
    b.bal > 0 or b.short is not null,
    case when b.short is not null then 'Attendance short in ' || b.short
         when b.bal > 0 then (case when app.is_office() or app.owns_student(b.sid) then 'Fees overdue: Rs ' || to_char(b.bal, 'FM99,99,99,990.00') else 'Held back by the office' end) end,
    case when b.bal > 0 or b.short is not null then null else b.tok end,
    b.subj
  from base b
  order by b.roll nulls last, b.full_name;
end $$;

create or replace function public.request_relaxation(p_kind text, p_student bigint, p_subject bigint, p_section bigint, p_date date, p_until date, p_reason text, p_override boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; sc public.school; v_id bigint; v_pct numeric; v_chain text[]; v_sec bigint;
begin
  select * into sc from public.school where id = v_school;
  if not public.is_higher_ed(v_school) then raise exception 'For colleges and universities'; end if;
  if app.my_staff_id() is null then raise exception 'Only staff can ask for a relaxation'; end if;
  if p_override and not coalesce(app.is_admin_scope(), false) then raise exception 'Only the office or the principal can approve directly'; end if;
  select * into s from public.semester where school_id = v_school and is_current;
  if s.id is null then raise exception 'No current semester'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason'; end if;
  select array_agg(x) into v_chain from jsonb_array_elements_text(coalesce(sc.relax_chain -> p_kind, '["head"]'::jsonb)) x;
  if p_kind = 'unlock' then
    if not (coalesce(app.is_admin_scope(), false) or app.ct_of_section(p_section, s.academic_year_id)
            or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = p_section and ta.subject_id = p_subject and ta.academic_year_id = s.academic_year_id)) then
      raise exception 'Only the teacher of this course can ask';
    end if;
    if public.lecture_lock_reason(p_section, p_subject, p_date) is null then raise exception 'This day is not locked'; end if;
    insert into public.relaxation_request (kind, semester_id, subject_id, section_id, on_date, reason, chain)
    values ('unlock', s.id, p_subject, p_section, p_date, left(trim(p_reason), 300), v_chain) returning id into v_id;
  elsif p_kind in ('attendance', 'fees') then
    v_sec := public.section_in_semester(p_student, s.id);
    if v_sec is null or not exists (select 1 from public.student where id = p_student and school_id = v_school) then raise exception 'Unknown student'; end if;
    if p_kind = 'attendance' then
      if p_subject is null then raise exception 'Choose the course'; end if;
      if not (coalesce(app.is_admin_scope(), false) or v_sec in (select app.my_scope_sections()) or app.ct_of_section(v_sec, s.academic_year_id)
              or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = v_sec and ta.subject_id = p_subject and ta.academic_year_id = s.academic_year_id)) then
        raise exception 'Only the course teacher, the class teacher or the office can ask';
      end if;
      select round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*), 0), 1) into v_pct
        from public.attendance_record a where a.student_id = p_student and a.subject_id = p_subject and a.period is not null
         and a.on_date between s.starts_on and coalesce(case when sc.attendance_lock_mode in ('cutoff', 'both') then s.attendance_cutoff end, s.ends_on);
      if v_pct is null or not exists (select 1 from app.short_items(s.id, array[p_student]) si where si.subject_id = p_subject) then raise exception 'Attendance in this course is not short'; end if;
      if sc.condone_floor is not null and v_pct < sc.condone_floor then
        raise exception 'Attendance is % %%, below % %%: it cannot be relaxed', v_pct, sc.condone_floor;
      end if;
    else
      if not coalesce(app.is_admin_scope(), false) then raise exception 'Only the office can ask for a fee extension'; end if;
      if p_until is null or p_until < (now() at time zone 'Asia/Kolkata')::date or p_until > (now() at time zone 'Asia/Kolkata')::date + 120 then
        raise exception 'Give the date by which the fees will be paid (within 120 days)';
      end if;
    end if;
    insert into public.relaxation_request (kind, semester_id, student_id, subject_id, until, reason, chain)
    values (p_kind, s.id, p_student, case when p_kind = 'attendance' then p_subject end, case when p_kind = 'fees' then p_until end, left(trim(p_reason), 300), v_chain)
    returning id into v_id;
  else
    raise exception 'Unknown request';
  end if;
  if p_override then
    insert into public.relaxation_step (school_id, request_id, step_no, as_type, staff_id, decision, note)
    values (v_school, v_id, 1, 'override', app.my_staff_id(), 'approved', 'Approved directly');
    perform public.relax_apply(v_id);
  else
    perform public.relax_notify(v_id);
  end if;
  return v_id;
exception when unique_violation then raise exception 'This request is already waiting for approval';
end $$;

create or replace function public.leave_to_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    insert into public.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, reason)
    select a.school_id, a.section_id, a.subject_id, a.on_date, a.period, new.decided_by, array[a.student_id], '{}',
           left(case new.kind when 'medical' then 'Medical leave approved' when 'on_duty' then 'Event or sports approved: ' || new.reason else 'Leave approved' end, 300)
    from public.attendance_record a where a.student_id = new.student_id and a.on_date between new.from_date and new.to_date and a.status = 'absent' and a.period is not null and a.subject_id is not null;
    update public.attendance_record set status = (case when new.kind = 'on_duty' then 'present' else 'leave' end)::public.attendance_status
     where student_id = new.student_id and on_date between new.from_date and new.to_date and status = 'absent';
  end if;
  return new;
end $$;

commit;
notify pgrst, 'reload schema';
