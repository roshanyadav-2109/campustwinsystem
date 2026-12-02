-- 0660 Conditions check, area 05 (HR and staff): a staff member who has left loses CampusTwin access.
-- Before: HR (through the link) or the CampusTwin Teachers screen set public.staff.left_on, but the person kept the
-- staff membership, so public.current_membership(), app.my_staff_id() and every staff check still worked.
-- Now: the day after left_on (the last day worked) the staff membership is ended. If the person also has a parent or
-- student membership, their profile moves to it; otherwise they are left with no staff membership (app.my_staff_id()
-- is null) and the CampusTwin session (src/lib/session.ts) signs them out. Clearing or moving left_on into the future
-- (rejoined, separation withdrawn) gives the membership back. Every end and restore is recorded.
-- Runs: at once when left_on is set to a past day (trigger), and nightly at 00:10 IST for leaving days that pass.
begin;

create table if not exists public.staff_access_ended (
  staff_id bigint primary key references public.staff(id) on delete cascade,
  user_id uuid not null,
  school_id bigint not null,
  ended_at timestamptz not null default now(),
  profile_moved_to text            -- 'guardian' / 'student' when the profile moved to another membership, else null
);
alter table public.staff_access_ended enable row level security;
revoke all on public.staff_access_ended from public, anon, authenticated;

-- End (or restore) the CampusTwin staff access of one staff member, following left_on. Internal: triggers and cron only.
create or replace function public.staff_access_follow(p_staff bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare s public.staff; t date := (now() at time zone 'Asia/Kolkata')::date; p record; m record; e public.staff_access_ended; v_n int := 0;
begin
  select * into s from public.staff where id = p_staff;
  if not found then return 'missing'; end if;
  if s.left_on is not null and s.left_on < t then
    -- profiles signed in as this staff member move to another membership of the same person, if any
    for p in select pr.* from public.profile pr where pr.staff_id = s.id loop
      select pm.* into m from public.person_membership pm
       where pm.user_id = p.id and not (pm.role = 'staff' and pm.staff_id = s.id)
         and not exists (select 1 from public.staff x where pm.role = 'staff' and x.id = pm.staff_id and x.left_on is not null and x.left_on < t)
       order by case pm.role when 'staff' then 1 when 'guardian' then 2 else 3 end, pm.id limit 1;
      insert into public.staff_access_ended (staff_id, user_id, school_id, profile_moved_to)
      values (s.id, p.id, s.school_id, m.role)
      on conflict (staff_id) do update set user_id = excluded.user_id, ended_at = now(), profile_moved_to = excluded.profile_moved_to;
      if m.id is not null then
        update public.profile set role = m.role::public.profile_role, school_id = m.school_id, staff_id = m.staff_id,
               guardian_id = m.guardian_id, student_id = m.student_id, active_campus_id = null
         where id = p.id;
      end if;
    end loop;
    -- a membership without a profile pointing at it (person usually signs in elsewhere) is recorded too
    insert into public.staff_access_ended (staff_id, user_id, school_id)
    select s.id, pm.user_id, pm.school_id from public.person_membership pm where pm.role = 'staff' and pm.staff_id = s.id
    order by pm.id limit 1
    on conflict (staff_id) do nothing;
    delete from public.person_membership where role = 'staff' and staff_id = s.id;
    get diagnostics v_n = row_count;
    return case when v_n > 0 then 'ended' else 'none' end;
  end if;
  -- not (or no longer) left: give back what was ended
  select * into e from public.staff_access_ended where staff_id = s.id;
  if found then
    insert into public.person_membership (user_id, school_id, role, staff_id)
    values (e.user_id, s.school_id, 'staff', s.id)
    on conflict (user_id, school_id, role) do update set staff_id = excluded.staff_id;
    delete from public.staff_access_ended where staff_id = s.id;
    return 'restored';
  end if;
  return 'none';
end $$;
revoke all on function public.staff_access_follow(bigint) from public, anon, authenticated;

-- left_on changed (HR link or the Teachers screen): follow it at once
create or replace function public.staff_access_follow_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.staff_access_follow(new.id);
  return null;
end $$;
revoke all on function public.staff_access_follow_trg() from public, anon, authenticated;
drop trigger if exists zz_staff_access_follow on public.staff;
create trigger zz_staff_access_follow after update of left_on on public.staff
  for each row when (old.left_on is distinct from new.left_on) execute function public.staff_access_follow_trg();

-- nightly: leaving days that have just passed (left_on set ahead of time), set-based pick, one call each
create or replace function public.staff_access_end_due() returns integer
language plpgsql security definer set search_path = '' as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; r record; n int := 0;
begin
  for r in select distinct pm.staff_id from public.person_membership pm join public.staff s on s.id = pm.staff_id
            where pm.role = 'staff' and s.left_on is not null and s.left_on < t limit 2000 loop
    perform public.staff_access_follow(r.staff_id); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.staff_access_end_due() from public, anon, authenticated;

do $c$ begin
  perform cron.unschedule('ct-staff-access-end') where exists (select 1 from cron.job where jobname = 'ct-staff-access-end');
  perform cron.schedule('ct-staff-access-end', '10 18 * * *', 'select public.staff_access_end_due()');
end $c$;

commit;
