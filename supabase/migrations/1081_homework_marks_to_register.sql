-- 1081: assignment (homework) marks go to the marks register, as online test marks do (Digii comparison, row 28).
-- The subject's teacher or the class teacher sends them once every submission is checked; sending again updates the same marks
-- list. The locks on marks (term locked, internal marks signed off, result published) act as always.
-- Also: in a college a marks list made from an online test had no semester, so the course result left it out. It now has one.

alter table acad.homework add column if not exists marks_assessment_id bigint references exam.assessment(id) on delete set null;
alter table acad.homework add column if not exists marks_sent_at timestamptz;
create index if not exists homework_marks_assessment_idx on acad.homework (marks_assessment_id) where marks_assessment_id is not null;

/* the semester a day falls in: 1 odd, 2 even; null in a school (its terms are chosen by the person sending) or in the gap between */
create or replace function app.marks_term_on(p_school bigint, p_year bigint, p_day date) returns smallint
language sql stable security definer set search_path = '' as $$
  select case when public.is_higher_ed(p_school) then (
    select (case s.kind when 'odd' then 1 else 2 end)::smallint from public.semester s
    where s.school_id = p_school and s.academic_year_id = p_year and s.kind in ('odd', 'even')
      and ((s.starts_on <= p_day and s.ends_on >= p_day) or s.is_current)
    order by coalesce(s.starts_on <= p_day and s.ends_on >= p_day, false) desc, s.id limit 1) end;
$$;
revoke all on function app.marks_term_on(bigint, bigint, date) from public, anon, authenticated;

/* p_missing: what those who did not hand it in get: 'zero', 'absent', or 'leave' (nothing is written for them) */
create or replace function public.homework_send_marks(p_homework bigint, p_type bigint, p_term smallint, p_max numeric default null, p_name text default null, p_missing text default 'leave')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h acad.homework; v_left int; v_blank int; v_max numeric; v_aid bigint; n int := 0; v_missing int := 0;
begin
  select * into h from acad.homework where id = p_homework and school_id = public.current_school_id() for update;
  if h.id is null or not coalesce(app.not_device(), false) or app.my_staff_id() is null
     or not coalesce(app.teaches_subject(h.section_id, h.subject_id, h.academic_year_id), false) then
    raise exception 'Only the teacher of this subject or the class teacher can send these marks.';
  end if;
  if h.max_marks is null then raise exception 'This work does not carry marks.'; end if;
  if h.academic_year_id is distinct from app.current_year_id() then raise exception 'This work is from an earlier year.'; end if;
  if h.due_date >= app.school_today() then raise exception 'Send the marks after the due date.'; end if;
  if p_missing is null or p_missing not in ('zero', 'absent', 'leave') then raise exception 'Choose what those who did not hand it in get.'; end if;
  if p_term is null or p_term not in (1, 2, 3) or (p_term = 3 and public.is_higher_ed(h.school_id)) then raise exception 'Choose the term.'; end if;
  if not exists (select 1 from exam.assessment_type y where y.id = p_type and y.school_id = h.school_id) then raise exception 'Choose the kind of assessment.'; end if;
  select count(*) filter (where s.checked_at is null), count(*) filter (where s.checked_at is not null and s.marks is null) into v_left, v_blank
    from acad.homework_submission s join public.student_enrollment e on e.student_id = s.student_id and e.section_id = h.section_id
     and e.academic_year_id = h.academic_year_id and e.status = 'active'
   where s.homework_id = h.id;
  if v_left > 0 then raise exception 'Check the remaining work first: % left.', v_left; end if;
  if v_blank > 0 then raise exception 'Give marks to everyone who handed it in: % left.', v_blank; end if;
  if not exists (select 1 from acad.homework_submission s where s.homework_id = h.id) then raise exception 'Nobody has handed this in yet.'; end if;
  v_max := coalesce(p_max, h.max_marks);
  if v_max <= 0 or v_max > 1000 then raise exception 'Give the maximum marks (1 to 1000).'; end if;

  select a.id into v_aid from exam.assessment a where a.id = h.marks_assessment_id for update;
  if v_aid is null then
    insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks, created_by)
    values (h.school_id, p_type, h.subject_id, h.section_id, h.academic_year_id, p_term, left(coalesce(nullif(btrim(p_name), ''), h.title), 160), h.due_date, v_max, app.my_staff_id())
    returning id into v_aid;
  else
    update exam.assessment a set assessment_type_id = p_type, term = p_term, max_marks = v_max, name = left(coalesce(nullif(btrim(p_name), ''), a.name), 160)
     where a.id = v_aid and (a.assessment_type_id, a.term, a.max_marks, a.name) is distinct from (p_type, p_term, v_max, left(coalesce(nullif(btrim(p_name), ''), a.name), 160));
  end if;

  with studs as (
    select e.student_id, s.id as sub, s.marks from public.student_enrollment e
    left join acad.homework_submission s on s.homework_id = h.id and s.student_id = e.student_id
    where e.section_id = h.section_id and e.academic_year_id = h.academic_year_id and e.status = 'active'),
  w as (
    insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, is_absent, is_exempt, entered_by)
    select h.school_id, v_aid, x.student_id,
           case when x.sub is not null then round(x.marks / h.max_marks * v_max, 2) when p_missing = 'zero' then 0 end,
           x.sub is null and p_missing = 'absent', false, app.my_staff_id()
      from studs x where x.sub is not null or p_missing <> 'leave'
    on conflict (assessment_id, student_id) do update set marks_obtained = excluded.marks_obtained, is_absent = excluded.is_absent, entered_by = excluded.entered_by
      where not exam.mark.is_exempt and (exam.mark.marks_obtained, exam.mark.is_absent) is distinct from (excluded.marks_obtained, excluded.is_absent)
    returning 1)
  select count(*) into n from w;
  select count(*) into v_missing from public.student_enrollment e
   where e.section_id = h.section_id and e.academic_year_id = h.academic_year_id and e.status = 'active'
     and not exists (select 1 from acad.homework_submission s where s.homework_id = h.id and s.student_id = e.student_id);
  update acad.homework set marks_assessment_id = v_aid, marks_sent_at = now() where id = h.id;
  return jsonb_build_object('changed', n, 'not_handed_in', v_missing, 'assessment', v_aid);
end $$;
revoke all on function public.homework_send_marks(bigint, bigint, smallint, numeric, text, text) from public, anon;
grant execute on function public.homework_send_marks(bigint, bigint, smallint, numeric, text, text) to authenticated;

/* the form's choices: kinds of assessment, and the semester today falls in (null in a school) */
create or replace function public.homework_marks_form(p_homework bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare h acad.homework;
begin
  select * into h from acad.homework where id = p_homework and school_id = public.current_school_id();
  if h.id is null or not coalesce(app.not_device(), false) or not coalesce(app.teaches_subject(h.section_id, h.subject_id, h.academic_year_id), false) then return null; end if;
  return jsonb_build_object(
    'term', coalesce((select a.term from exam.assessment a where a.id = h.marks_assessment_id), app.marks_term_on(h.school_id, h.academic_year_id, h.due_date)),
    'type', (select a.assessment_type_id from exam.assessment a where a.id = h.marks_assessment_id),
    'max', coalesce((select a.max_marks from exam.assessment a where a.id = h.marks_assessment_id), h.max_marks),
    'sent_at', case when h.marks_assessment_id is not null then h.marks_sent_at end,
    'types', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name) order by y.id), '[]') from exam.assessment_type y where y.school_id = h.school_id));
end $$;
revoke all on function public.homework_marks_form(bigint) from public, anon;
grant execute on function public.homework_marks_form(bigint) to authenticated;

create or replace function public.test_send_marks(p_test bigint, p_type bigint DEFAULT NULL::bigint, p_max numeric DEFAULT NULL::numeric, p_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t exam.test_paper; v_left int; v_open int; v_sec bigint; v_ids bigint[] := '{}'; v_aid bigint; v_max numeric; n int := 0; v_date date; v_term smallint;
begin
  select * into t from exam.test_paper where id = p_test and school_id = public.current_school_id() for update;
  if t.id is null or not app.runs_test(t.id, t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  if t.kind = 'survey' then raise exception 'A survey has no marks'; end if;
  perform app.close_overdue(p_test);
  select count(*) into v_open from exam.test_attempt a where a.test_id = p_test and a.submitted_at is null;
  if now() < t.closes_at or v_open > 0 then raise exception 'Send the marks after the test closes'; end if;
  select coalesce(sum(a.to_mark), 0) into v_left from exam.test_attempt a where a.test_id = p_test and a.submitted_at is not null;
  if v_left > 0 then raise exception 'Mark the written answers first (% left)', v_left; end if;
  if t.exam_paper_id is not null then
    select array_agg(x.id) into v_ids from exam.assessment x where x.exam_paper_id = t.exam_paper_id and x.section_id = any(t.section_ids);
    if coalesce(cardinality(v_ids), 0) = 0 then raise exception 'The exam paper has no marks list yet (it is made with the exam timetable)'; end if;
  else
    v_max := coalesce(p_max, (select max(a.total) from exam.test_attempt a where a.test_id = p_test));
    if v_max is null or v_max <= 0 or v_max > 1000 then raise exception 'Give the maximum marks (1 to 1000)'; end if;
    v_date := (t.closes_at at time zone 'Asia/Kolkata')::date;
    v_term := app.marks_term_on(t.school_id, t.academic_year_id, v_date);
    foreach v_sec in array t.section_ids loop
      select x.id into v_aid from exam.assessment x where x.id = any(t.marks_assessment_ids) and x.section_id = v_sec;
      if v_aid is null then
        if p_type is null or not exists (select 1 from exam.assessment_type y where y.id = p_type and y.school_id = t.school_id) then raise exception 'Choose the kind of assessment'; end if;
        insert into exam.assessment (assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks, school_id, created_by)
        values (p_type, t.subject_id, v_sec, t.academic_year_id, v_term, left(coalesce(nullif(btrim(p_name), ''), t.title), 160), v_date, v_max, t.school_id, app.my_staff_id())
        returning id into v_aid;
      else
        update exam.assessment set max_marks = v_max where id = v_aid and max_marks is distinct from v_max;
        -- a list sent before 1081 has no semester: it gets one now, and starts to count
        update exam.assessment set term = v_term where id = v_aid and term is null and v_term is not null;
      end if;
      v_ids := v_ids || v_aid;
    end loop;
    update exam.test_paper set marks_assessment_ids = v_ids where id = p_test;
  end if;
  with best as (
    select distinct on (a.student_id) a.student_id, a.score, a.total from exam.test_attempt a
    where a.test_id = p_test and a.submitted_at is not null order by a.student_id, a.score desc nulls last),
  studs as (
    select e.student_id, e.section_id from public.student_enrollment e
    where e.section_id = any(t.section_ids) and e.academic_year_id = t.academic_year_id and e.status = 'active' and app.test_is_for(p_test, e.student_id)),
  w as (
    insert into exam.mark (assessment_id, student_id, marks_obtained, is_absent, is_exempt, school_id, entered_by)
    select x.id, s.student_id, case when b.student_id is null then null else round(least(coalesce(b.score, 0) / nullif(b.total, 0) * x.max_marks, x.max_marks), 2) end,
           b.student_id is null, false, t.school_id, app.my_staff_id()
    from studs s join exam.assessment x on x.id = any(v_ids) and x.section_id = s.section_id
    left join best b on b.student_id = s.student_id
    on conflict (assessment_id, student_id) do update set marks_obtained = excluded.marks_obtained, is_absent = excluded.is_absent, is_exempt = false, entered_by = excluded.entered_by
    returning 1)
  select count(*) into n from w;
  update exam.test_paper set marks_sent_at = now() where id = p_test;
  return jsonb_build_object('marks', n, 'assessments', cardinality(v_ids));
end $function$;
