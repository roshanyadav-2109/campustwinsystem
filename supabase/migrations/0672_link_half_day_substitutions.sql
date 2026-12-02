-- 0672 Links (campustwin_hr_staff) and CampusTwin substitutions: a half day of leave also needs substitutes.
-- Before: only a full day counted (HR leave_day.fraction >= 1, CampusTwin staff_leave.days >= 1), so a teacher on a half day
-- of approved leave left that half of their periods with no substitute.
-- Now:
--   * hr.link_away_fraction(org, employee, day): approved HR leave for that day (its fraction), an HR attendance day marked
--     absent (1) or half_day (0.5). hr.link_away keeps its meaning (any absence) for its other callers.
--   * public.staff_away_fraction(staff, day): the larger of CampusTwin approved leave (a one-day request under one day = 0.5)
--     and the HR figure for a linked staff member while the link is on.
--   * public.staff_away(staff, day): true for a half day too (so the substitutions screen and checks see them).
--   * public.substitution_needs(day): same columns; the absent teacher's name says "(half day)" so the office covers the right
--     half (neither product records which half).
-- Rebased on the LIVE definitions (staff_away 0572, substitution_needs).

begin;

create or replace function hr.link_away_fraction(p_org uuid, p_employee bigint, p_day date) returns numeric
language sql stable security definer set search_path = '' as $$
  select greatest(
    coalesce((select max(least(d.fraction, 1)) from hr.leave_day d join hr.leave_request r on r.id = d.request_id
               where d.employee_id = p_employee and d.org_id = p_org and d.day = p_day and r.status = 'approved' and d.fraction > 0), 0),
    coalesce((select max(case a.status when 'absent' then 1 when 'half_day' then 0.5 else 0 end) from hr.attendance a
               where a.employee_id = p_employee and a.org_id = p_org and a.day = p_day), 0))
$$;

create or replace function hr.link_away(p_org uuid, p_employee bigint, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.link_away_fraction(p_org, p_employee, p_day) > 0
$$;

create or replace function public.staff_away_fraction(p_staff bigint, p_date date) returns numeric
language sql stable security definer set search_path = '' as $$
  select greatest(
    coalesce((select max(case when coalesce(l.days, 1) >= 1 or l.from_date <> l.to_date then 1 else 0.5 end) from public.staff_leave l
               where l.staff_id = p_staff and l.status = 'approved' and p_date between l.from_date and l.to_date), 0),
    coalesce((select max(hr.link_away_fraction(k.hr_org, k.employee_id, p_date)) from core.link_staff k
               where k.staff_id = p_staff and not k.exited and core.link_on_school(k.school_id, 'campustwin_hr_staff')), 0))
$$;

create or replace function public.staff_away(p_staff bigint, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.id = p_staff and s.school_id = public.current_school_id())
     and public.staff_away_fraction(p_staff, p_date) > 0;
$$;

create or replace function public.substitution_needs(p_date date)
returns table(slot_id bigint, period_no smallint, period_label text, start_time time without time zone, end_time time without time zone, section_label text,
              subject text, absent_staff_id bigint, absent_name text, substitute_id bigint, substitute_name text, substitution_id bigint)
language sql stable security definer set search_path = '' as $$
  select ts.id, ts.period_no, tp.label, tp.start_time, tp.end_time, c.name || '-' || sec.name, sb.name,
         st.id, st.full_name || case when aw.f < 1 then ' (half day)' else '' end, sub.substitute_staff_id, ss.full_name, sub.id
  from acad.timetable_slot ts
  join public.academic_year y on y.id = ts.academic_year_id and y.is_current
  join public.staff st on st.id = ts.staff_id
  join public.section sec on sec.id = ts.section_id join public.class c on c.id = sec.class_id
  left join public.subject sb on sb.id = ts.subject_id
  left join acad.timetable_period tp on tp.school_id = ts.school_id and tp.period_no = ts.period_no
  left join acad.substitution sub on sub.slot_id = ts.id and sub.on_date = p_date
  left join public.staff ss on ss.id = sub.substitute_staff_id
  cross join lateral (select public.staff_away_fraction(ts.staff_id, p_date) f) aw
  where ts.school_id = public.current_school_id() and coalesce((app.is_admin_scope() or app.is_management()), false)
    and ts.day_of_week = extract(isodow from p_date) and aw.f > 0
  order by ts.period_no, c.level, sec.name;
$$;

revoke all on function hr.link_away_fraction(uuid, bigint, date), hr.link_away(uuid, bigint, date) from public, anon, authenticated, service_role;
revoke all on function public.staff_away_fraction(bigint, date), public.staff_away(bigint, date) from public, anon, authenticated;
revoke all on function public.substitution_needs(date) from public, anon;
grant execute on function public.substitution_needs(date) to authenticated;

commit;
