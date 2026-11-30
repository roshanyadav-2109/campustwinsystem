-- Staff who are also a parent at the same institution: switch between the staff view and the parent view.
--
-- Both records are memberships of one login (0078). Until now, on the institution's own website the database always
-- acted as the staff membership (staff before parent), even when the profile said parent. Now the profile's role wins
-- at the profile's own institution, so the view the person picked is what the database acts as too, everywhere
-- (pages, background reads, anything still reading `profile`). Other institutions keep staff before parent.
-- switch_role() moves the profile to the person's other membership at the current institution; it refuses roles
-- they do not hold there. Signing in again opens the staff view, as before.
begin;

create or replace function public.current_membership() returns setof public.person_membership
language sql stable security definer set search_path = '' as $$
  with p as (select school_id, role::text as role from public.profile where id = auth.uid()),
       target as (select coalesce(public.requested_school_id(), (select school_id from p)) as school_id)
  select m.* from public.person_membership m
  where m.user_id = auth.uid() and m.school_id = (select school_id from target)
  order by case
    when m.school_id = (select school_id from p) and m.role = (select role from p) then 0
    when m.role = 'staff' then 1 when m.role = 'guardian' then 2 else 3 end
  limit 1;
$$;

create or replace function public.switch_role(p_role text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare m public.person_membership;
begin
  if p_role not in ('staff', 'guardian') then return false; end if;
  select * into m from public.person_membership x
   where x.user_id = auth.uid() and x.school_id = public.current_school_id() and x.role = p_role;
  if not found then return false; end if;
  update public.profile p set school_id = m.school_id, role = m.role::public.profile_role,
         staff_id = m.staff_id, guardian_id = m.guardian_id, student_id = m.student_id, active_campus_id = null
   where p.id = auth.uid() and p.university_id is null;
  return found;
end $$;
revoke all on function public.switch_role(text) from public, anon;
grant execute on function public.switch_role(text) to authenticated;

commit;
notify pgrst, 'reload schema';
