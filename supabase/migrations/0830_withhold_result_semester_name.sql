-- 0830 Holding back or releasing a semester result failed every time: public.withhold_result read the semester's "name", a
-- column public.semester never had (it has kind odd/even and an academic year). It now names the semester as the rest of the
-- app does, e.g. "Odd semester 2026-27", in the note to the student. Found by test-higher-ed-results, failing since 0632.
begin;

CREATE OR REPLACE FUNCTION public.withhold_result(p_semester bigint, p_student bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_old text; v_new text := nullif(left(trim(coalesce(p_reason, '')), 200), ''); v_school bigint := public.current_school_id(); v_sem text;
begin
  if not (coalesce(app.is_office(), false) or app.is_exams()) then raise exception 'Only the office or the exam cell can hold back results'; end if;
  select withheld_reason into v_old from exam.semester_result where semester_id = p_semester and student_id = p_student and school_id = v_school for update;
  if not found then raise exception 'No published result for this student in that semester'; end if;
  if v_old is not distinct from v_new then return; end if;
  update exam.semester_result set withheld_reason = v_new
   where semester_id = p_semester and student_id = p_student and school_id = v_school;
  select initcap(s.kind) || ' semester ' || y.name into v_sem
    from public.semester s join public.academic_year y on y.id = s.academic_year_id where s.id = p_semester;
  perform public.notify_family(v_school, 'announcement', 'result-hold:' || p_semester || ':' || p_student || ':' || extract(epoch from now())::bigint, p_student,
    '{}'::jsonb, case when v_new is null then 'Result released' else 'Result held back' end,
    case when v_new is null then 'The result for ' || coalesce(v_sem, 'the semester') || ' is released.'
         else 'The result for ' || coalesce(v_sem, 'the semester') || ' is held back: ' || v_new end,
    '/dashboard/results');
end $function$;

commit;
