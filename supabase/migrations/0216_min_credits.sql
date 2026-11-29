-- A minimum of credits a semester per programme: a slip is approved only with at least that many credits; the board
-- shows it.
begin;
alter table public.programme add column if not exists min_credits_per_semester numeric(4,1) check (min_credits_per_semester is null or min_credits_per_semester >= 0);

create or replace function public.approve_semester_registrations(p_semester bigint, p_students bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform 1 from public.semester_registration where semester_id = p_semester and student_id = any(p_students) order by student_id for update;
  with ok as (
    update public.semester_registration r set status = 'approved', approved_by = app.my_staff_id(), approved_at = now()
    where r.semester_id = p_semester and r.student_id = any(p_students) and r.status = 'registered' and r.school_id = public.current_school_id()
      and r.office_hold is null and app.approves_registration(r.section_id)
      and coalesce((select g.min_credits_per_semester from public.programme g where g.id = r.programme_id), 0)
          <= (select coalesce(sum(co.credits), 0) from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id join public.course co on co.id = pc.course_id
              where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped')
      and not exists (select 1 from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
                      and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                                      where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped' and y.elective_group = pc.elective_group and y.programme_id = pc.programme_id))
    returning r.student_id),
  cr as (update public.course_registration c set status = 'approved' from ok where c.semester_id = p_semester and c.student_id = ok.student_id and c.status = 'registered' returning 1)
  select count(*) into n from ok;
  return n;
end $$;
drop function if exists public.semester_registration_board(bigint, bigint, text);
create function public.semester_registration_board(p_semester bigint, p_section bigint, p_status text default null)
returns table (student_id bigint, student_name text, admission_no text, roll_no int, section_id bigint, section text, status text, holds text[], office_hold text, late boolean,
               credits numeric, courses int, groups_open int, registered_at timestamptz, approved_at timestamptz, late_fine numeric, min_credits numeric)
language sql stable security definer set search_path = '' as $$
  with me as (select app.runs_registration() runs, app.approves_registration(p_section) appr),
  s as (select academic_year_id from public.semester where id = p_semester and school_id = public.current_school_id())
  select r.student_id, st.full_name, st.admission_no, e.roll_no::int, r.section_id, c.name || '-' || sec.name, r.status,
    case when r.status in ('open', 'held') then public.semester_reg_blockers(r.student_id, p_semester) else r.holds end, r.office_hold, r.late,
    (select coalesce(sum(co.credits), 0) from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id join public.course co on co.id = pc.course_id
      where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped'),
    (select count(*)::int from public.course_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped'),
    (select count(distinct pc.elective_group)::int from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
       and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                       where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped' and y.elective_group = pc.elective_group and y.programme_id = pc.programme_id)),
    r.registered_at, r.approved_at, r.late_fine, (select g.min_credits_per_semester from public.programme g where g.id = r.programme_id)
  from public.semester_registration r cross join me cross join s join public.student st on st.id = r.student_id
  left join public.section sec on sec.id = r.section_id left join public.class c on c.id = sec.class_id
  left join public.student_enrollment e on e.student_id = r.student_id and e.section_id = r.section_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  where r.semester_id = p_semester and r.school_id = public.current_school_id() and r.section_id = p_section and (me.runs or me.appr)
    and (p_status is null or r.status = p_status)
  order by e.roll_no nulls last, st.full_name
  limit 1000;
$$;
revoke all on function public.semester_registration_board(bigint, bigint, text) from public, anon;
grant execute on function public.semester_registration_board(bigint, bigint, text) to authenticated;

commit;
notify pgrst, 'reload schema';
