-- =============================================================================
-- 0248: the staff attendance register belongs to the Eternity HR product.
-- CampusTwin no longer keeps it. Rows are kept (to move to HR later) but closed
-- to every app user. Substitutions now know a teacher is away from approved
-- leave only (rebased on 0113's staff_away).
-- =============================================================================
create or replace function public.staff_away(p_staff bigint, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.id = p_staff and s.school_id = public.current_school_id())
     and exists (select 1 from public.staff_leave l where l.staff_id = p_staff and l.status = 'approved'
                  and p_date between l.from_date and l.to_date and coalesce(l.days, 1) >= 1);
$$;
revoke all on function public.staff_away(bigint, date) from public, anon, authenticated;

drop policy if exists sa_read  on public.staff_attendance;
drop policy if exists sa_write on public.staff_attendance;
revoke all on public.staff_attendance from anon, authenticated;
revoke all on function public.staff_attendance_register(date) from public, anon, authenticated;
revoke all on function public.staff_attendance_month(date) from public, anon, authenticated;
comment on table public.staff_attendance is 'Closed in CampusTwin (0248). Staff attendance belongs to the Eternity HR product.';
