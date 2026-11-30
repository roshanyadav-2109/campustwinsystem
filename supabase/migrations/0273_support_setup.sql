-- =============================================================================
-- 0273: CampusTwin Support does setup and data onboarding (owner, 30 Nov 2026).
-- "Customer success from our side can allot roles and help in data onboarding."
--
-- While an institution has granted a support officer "can make changes" access
-- (0265 support_grant: can_write, not revoked, not expired) AND the officer is
-- still assigned to it and active, the officer may open the institution's own
-- website (name.campustwin.org) with their company sign-in and work as the
-- institution's ERP Coordinator there: positions (except Head and Founder /
-- Management), allotments, school ticks, classes, programmes, courses, the year,
-- timetable slots, storage and auto-delete, and adding / importing student,
-- parent and staff records.
--
-- How: the officer has no record at the institution. The database recognises
-- the request by the signed-in email (the JWT) plus the institution the website
-- asks for (the x-campustwin-school header, as in 0078):
--   * app.support_grant_id()   the live write grant behind this request, else null
--   * current_school_id()      falls back to that grant's institution only when
--                              the login has no profile at all (so it never
--                              changes anything for an ordinary person)
--   * app.is_erp_coordinator() also true for that officer at that institution
-- Read-only grants keep working in the company console only, as before.
-- Access ends by itself the moment the grant expires or is revoked: every
-- request is checked afresh, nothing is copied or left behind.
--
-- Never for support (unchanged rules already refuse them; this file closes the
-- two gaps that "no staff record" opened): fees and payments, payment keys,
-- marks, medical records, salaries, sign-in methods, Head / Founder positions,
-- choosing the ERP coordinator, and granting support access (no self-granting).
-- Every change is logged as "CampusTwin Support: <name>", role 'support'.
-- Each function below is rebased on its live definition.
-- =============================================================================

-- ---- the live write grant behind this request --------------------------------
create or replace function app.support_grant_id() returns bigint
language sql stable security definer set search_path = '' as $$
  select g.id
    from public.support_grant g
    join public.support_officer o on o.id = g.officer_id and o.active
    join public.school s on s.id = g.school_id
   where o.email = lower(btrim(coalesce(auth.jwt() ->> 'email', '')))
     and s.slug = nullif(current_setting('request.headers', true)::json ->> 'x-campustwin-school', '')
     and g.can_write and g.revoked_at is null and g.expires_at > now()
     and g.officer_id in (select app.support_officers_for(g.school_id))
   order by g.expires_at desc
   limit 1;
$$;
revoke all on function app.support_grant_id() from public, anon;
grant execute on function app.support_grant_id() to authenticated, service_role;

create or replace function app.support_school_id() returns bigint
language sql stable security definer set search_path = '' as $$
  select g.school_id from public.support_grant g where g.id = app.support_grant_id();
$$;
revoke all on function app.support_school_id() from public, anon;
grant execute on function app.support_school_id() to authenticated, service_role;

-- the officer is working at the institution this request is about (and nowhere else)
create or replace function app.is_support_writer() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s is not null and s = public.current_school_id() from (select app.support_school_id() s) x), false);
$$;
revoke all on function app.is_support_writer() from public, anon;
grant execute on function app.is_support_writer() to authenticated, service_role;

-- the name the access log shows for the officer
create or replace function app.support_actor_name() returns text
language sql stable security definer set search_path = '' as $$
  select 'CampusTwin Support: ' || o.full_name
    from public.support_grant g join public.support_officer o on o.id = g.officer_id
   where g.id = app.support_grant_id();
$$;
revoke all on function app.support_actor_name() from public, anon;
grant execute on function app.support_actor_name() to authenticated, service_role;

-- for the website: who is working here and until when (null for everyone else)
create or replace function public.my_support_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('school_id', g.school_id, 'officer', o.full_name, 'expires_at', g.expires_at,
                            'granted_by', coalesce(g.granted_by_name, 'the institution'))
    from public.support_grant g join public.support_officer o on o.id = g.officer_id
   where g.id = app.support_grant_id()
     and not exists (select 1 from public.profile p where p.id = auth.uid());
$$;
revoke all on function public.my_support_access() from public, anon;
grant execute on function public.my_support_access() to authenticated;

-- ---- the institution of this request (rebased on 0078) -----------------------
-- Unchanged for anyone with a profile; a login with no profile falls back to a
-- live support write grant for the institution the website asks for.
create or replace function public.current_school_id() returns bigint
language sql stable security definer set search_path = 'public' as $$
  select coalesce(
    (select case
       -- university central admins: their own campus switch, unchanged
       when p.university_id is not null then coalesce(p.active_campus_id, p.school_id)
       else coalesce((select m.school_id from public.current_membership() m), coalesce(p.active_campus_id, p.school_id))
     end
     from public.profile p where p.id = auth.uid()),
    (select app.support_school_id() where not exists (select 1 from public.profile p2 where p2.id = auth.uid())));
$$;

-- ---- the officer works as the ERP coordinator (rebased on 0263) ---------------
create or replace function app.is_erp_coordinator() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (exists (select 1 from public.staff s
              where s.id = app.my_staff_id() and s.school_id = public.current_school_id()
                and s.erp_coordinator and s.left_on is null) and app.is_school_edition())
    or app.has_access('erp_coordinator')
    or app.is_support_writer(), false);
$$;

-- ---- support never grants support access (rebased on 0265) --------------------
create or replace function app.can_grant_support() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v boolean := false; v_has boolean := false;
begin
  -- CampusTwin Support working here: never (no self-granting)
  if coalesce(app.is_support_writer(), false) then return false; end if;
  if coalesce(app.is_management(), false) then return true; end if;
  if coalesce(app.has_management(), false) then return false; end if;
  if to_regprocedure('app.is_erp_coordinator()') is not null then
    execute 'select coalesce(app.is_erp_coordinator(), false)' into v;
    if v then return true; end if;
    if to_regprocedure('app.has_erp_coordinator()') is not null then
      execute 'select coalesce(app.has_erp_coordinator(), false)' into v_has;
      if v_has then return false; end if;
    end if;
  end if;
  return coalesce(app.is_admin_scope() or app.is_head(), false);
end $$;

-- ---- the staff guard also covers support (it has no staff record) ------------
do $$
declare d text := pg_get_functiondef('app.erp_staff_guard()'::regprocedure);
begin
  if position('if app.my_staff_id() is null or' in d) = 0 then raise exception '0273: erp_staff_guard has changed; rebase by hand'; end if;
  execute replace(d, 'if app.my_staff_id() is null or',
                     'if (app.my_staff_id() is null and not coalesce(app.is_support_writer(), false)) or');
end $$;

-- ---- the access log names the officer (rebased on 0250) -----------------------
do $$
declare d text := pg_get_functiondef('public.log_change()'::regprocedure);
        o text := 'if v_actor is not null then select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = v_actor; end if;';
begin
  if position(o in d) = 0 then raise exception '0273: log_change has changed; rebase by hand'; end if;
  execute replace(d, o, o || '
  if v_actor is not null and v_name is null then v_name := app.support_actor_name(); if v_name is not null then v_role := ''support''; end if; end if;');
end $$;

do $$
declare d text := pg_get_functiondef('public.log_access(text,text,text,text,jsonb)'::regprocedure);
        o text := 'select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = v_actor;';
begin
  if position(o in d) = 0 then raise exception '0273: log_access has changed; rebase by hand'; end if;
  execute replace(d, o, o || '
  if v_name is null then v_name := app.support_actor_name(); if v_name is not null then v_role := ''support''; end if; end if;');
end $$;

notify pgrst, 'reload schema';
