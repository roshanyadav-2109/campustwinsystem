-- 0840: current_school_id() answers at once when nobody is signed in.
--
-- Measured on the sandbox (6 Dec 2026): a bus GPS position costs 9.6 ms of database time, of which about 8 ms is
-- current_school_id(), called 6.5 times per position as the default of school_id on the rows the position trigger inserts
-- (223 columns across the suite have it as their default). With nobody signed in (triggers of service calls, scheduled jobs,
-- the jobs Worker) it always comes to null, but only after a profile lookup, the support-access lookup (support_grant_id,
-- 1.25 ms) and the second-step check.
-- Now: no user id and no e-mail in the token -> null at once. The same answer as before in every case: the profile lookup
-- needs a user id; the support lookup can only match an officer whose e-mail is '' (support_officer requires an e-mail with
-- an @). Signed-in people take exactly the old path. scripts/test-0840.sql compares the two for signed-in staff, students,
-- parents, a token without a user, and no token.
-- Undo: data/migrations/revert/0840_revert.sql on the server (the function as it was).

create or replace function public.current_school_id() returns bigint
language sql stable security definer set search_path to 'public' as $$
  select case
    when auth.uid() is null and coalesce(auth.jwt() ->> 'email', '') = '' then null::bigint
    else (
      select coalesce(
        (select case
           -- university central admins: their own campus switch, unchanged
           when p.university_id is not null then coalesce(p.active_campus_id, p.school_id)
           else coalesce((select m.school_id from public.current_membership() m), coalesce(p.active_campus_id, p.school_id))
         end
         from public.profile p where p.id = auth.uid()),
        (select app.support_school_id() where not exists (select 1 from public.profile p2 where p2.id = auth.uid())))
      where not app.second_step_pending())
  end;
$$;
