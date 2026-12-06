-- 0828 Slippage flags (exam.slippage_flag, the nightly "declining trend" list for teachers): refresh_slippage_flags() was written
-- before there were several schools. It took one academic year marked current, whichever came first (10 schools have one),
-- so no other school's flags were ever refreshed; and it left school_id to its default, current_school_id(), which is empty
-- when the nightly job (kv-slippage-nightly, 02:00 UTC) runs it: the insert failed every night (seen 3, 4, 5 and 6 Dec 2026).
-- Now: every school's current year, each flag with its year's school. Same arguments and result (rows written).
-- Only the scheduled job (postgres) and the server key call it: nothing in the apps does, so signed-in users lose EXECUTE.
begin;

create or replace function public.refresh_slippage_flags(p_window integer default 3, p_threshold numeric default 8)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  n int;
begin
  delete from exam.slippage_flag f using public.academic_year y where y.is_current and f.academic_year_id = y.id;

  with yr as (select y.id, y.school_id from public.academic_year y where y.is_current),
  recent as (
    select t.student_id, t.subject_id, t.section_id, t.academic_year_id, t.delta,
           row_number() over (partition by t.student_id, t.subject_id, t.academic_year_id
                              order by t.assessed_on desc, t.assessment_id desc) as rn
    from exam.v_student_subject_trend t
    where t.academic_year_id in (select yr.id from yr) and t.delta is not null
  ),
  agg as (
    select student_id, subject_id, section_id, academic_year_id, round(sum(delta), 2) as trend
    from recent where rn <= p_window
    group by student_id, subject_id, section_id, academic_year_id
  )
  insert into exam.slippage_flag
    (student_id, section_id, academic_year_id, subject_id, window_size, trend_delta, reason, is_active, computed_at, school_id)
  select a.student_id, a.section_id, a.academic_year_id, a.subject_id, p_window, a.trend,
         'Declining trend across the last ' || p_window || ' assessments (' || a.trend || ' pts).', true, now(), yr.school_id
  from agg a join yr on yr.id = a.academic_year_id
  where a.trend <= -p_threshold
  on conflict (student_id, subject_id, academic_year_id)
  do update set trend_delta = excluded.trend_delta, reason = excluded.reason,
                computed_at = now(), is_active = true;

  get diagnostics n = row_count;
  return n;
end $function$;

revoke execute on function public.refresh_slippage_flags(integer, numeric) from public, anon, authenticated;
grant execute on function public.refresh_slippage_flags(integer, numeric) to service_role;

commit;
