-- 0492: the sections a course is taught in this year (for rubrics and question marks), for those who may see
-- the course's outcomes: its teachers see their own sections, the IQAC / readers / office see all.
begin;
create or replace function public.obe_course_pairs(p_course bigint)
returns table (section_id bigint, subject_id bigint, label text, mine boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.course c where c.id = p_course and c.school_id = public.current_school_id()) then raise exception 'Unknown course'; end if;
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Outcomes are for colleges and universities'; end if;
  if not (app.reads_accreditation() or app.teaches_course_now(p_course) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false)) then
    raise exception 'Only the IQAC, the head or this course''s teachers can see this';
  end if;
  return query
  select x.section_id, x.subject_id, x.lbl, bool_or(x.staff_id = app.my_staff_id())
  from (select ta.section_id, ta.subject_id, ta.staff_id, cl.name || '-' || sec.name || ' · ' || sb.name lbl
          from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
          join public.section sec on sec.id = ta.section_id join public.class cl on cl.id = sec.class_id
         where sb.course_id = p_course and ta.academic_year_id = app.current_year_id() and ta.school_id = public.current_school_id()
        union
        select a.section_id, a.subject_id, null::bigint, cl.name || '-' || sec.name || ' · ' || sb.name
          from public.assessment a join public.subject sb on sb.id = a.subject_id
          join public.section sec on sec.id = a.section_id join public.class cl on cl.id = sec.class_id
         where sb.course_id = p_course and a.academic_year_id = app.current_year_id() and a.school_id = public.current_school_id()) x
  where app.obe_reads_pair(x.section_id, x.subject_id)
  group by x.section_id, x.subject_id, x.lbl
  order by x.lbl;
end $$;
revoke all on function public.obe_course_pairs(bigint) from public, anon;
grant execute on function public.obe_course_pairs(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
