-- =============================================================================
-- 0272: the ERP coordinator allots (owner's decision, 30 Nov 2026).
-- "Allotment of anything goes through the ERP coordinator" — every position
-- and responsibility EXCEPT the Head and the Founder/Management:
--   * colleges/universities: giving, ending and handing over positions of every
--     type except 'governing' and 'head' (those stay with the head, as now);
--     creating/renaming titles and faculties;
--   * the "Registrar handles accreditation" switch;
--   * schools: teacher allotments and class teachers, the transport in-charge
--     and school nurse ticks.
-- Where there is no ERP coordinator, the people who did this before still do
-- (the same fallback pattern as owns_storage). Safeguards: nobody gives, ends
-- or takes over a position or tick for themselves; the ERP coordinator never
-- chooses the ERP coordinator (no self-granting); the Management role and the
-- 0253 last-governing guards are unchanged; every change is in the access log
-- (staff_position, staff and teacher_allotment are already logged by
-- log_change). Storage (Drive/OneDrive connection, where files go, auto-delete)
-- also moves to the ERP coordinator. Payment settings go to the finance person
-- (finance head; with none, the office), not the head and never the ERP
-- coordinator. Fees, marks, medical records and sign-in methods stay as they are.
-- Every function below is rebased on its live definition; only who-may changes.
-- =============================================================================

-- ---- who is the ERP coordinator here --------------------------------------------
create or replace function app.has_erp_coordinator() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (app.is_school_edition() and exists (select 1 from public.staff s
       where s.school_id = public.current_school_id() and s.erp_coordinator and s.left_on is null))
    or exists (select 1 from public.positions_here() p join public.position_title t on t.id = p.title_id
                where t.access_type = 'erp_coordinator'), false);
$$;
revoke all on function app.has_erp_coordinator() from public, anon;
grant execute on function app.has_erp_coordinator() to authenticated, service_role;

create or replace function app.erp_coordinator_names() returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(distinct n, ', ') from (
    select s.full_name n from public.staff s
     where app.is_school_edition() and s.school_id = public.current_school_id() and s.erp_coordinator and s.left_on is null
    union all
    select s.full_name from public.positions_here() p join public.position_title t on t.id = p.title_id
      join public.staff s on s.id = p.staff_id where t.access_type = 'erp_coordinator') x;
$$;
revoke all on function app.erp_coordinator_names() from public, anon;
grant execute on function app.erp_coordinator_names() to authenticated, service_role;

-- schools: teacher allotments, class teachers, transport in-charge, school nurse
create or replace function app.does_allotments() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_erp_coordinator(), false)
      or (not app.has_erp_coordinator() and coalesce(app.is_admin_scope(), false));
$$;
revoke all on function app.does_allotments() from public, anon;
grant execute on function app.does_allotments() to authenticated, service_role;

-- positions: may this person give / end / hand over a position of this type?
create or replace function app.may_allot_position(p_type text) returns boolean
language sql stable security definer set search_path = '' as $$
  with w as (select
    coalesce(app.is_management(), false) or (coalesce(app.is_admin_scope(), false) and not coalesce(app.is_deputy_only(), false)) as old_rule,
    coalesce(app.is_head(), false) or coalesce(app.is_management(), false) as head,
    coalesce(app.is_erp_coordinator(), false) as erp,
    app.has_erp_coordinator() as erp_here)
  select case
    -- the Head and the Founder/Management positions stay with the head
    when p_type in ('governing', 'head') then old_rule and head
    -- nobody makes the ERP coordinator but the head (or, with none yet, the office)
    when p_type = 'erp_coordinator' then old_rule and (head or not erp_here)
    -- everything else: the ERP coordinator; with none, as before
    else erp or (not erp_here and old_rule and (p_type <> all(app.top_types()) or head))
  end from w;
$$;
revoke all on function app.may_allot_position(text) from public, anon;
grant execute on function app.may_allot_position(text) to authenticated, service_role;

create or replace function app.allot_refusal(p_type text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_type in ('governing', 'head') then 'Only the head of the institution can give or end this position'
    when p_type = 'erp_coordinator' then 'Only the head of the institution chooses the ERP coordinator'
    when app.has_erp_coordinator() then 'Your ERP coordinator (' || coalesce(app.erp_coordinator_names(), '') || ') gives and ends positions here. See Who to contact'
    when p_type = any(app.top_types()) then 'Only the head of the institution can give or end this position'
    else 'Only the office or the head can give or end positions'
  end;
$$;
revoke all on function app.allot_refusal(text) from public, anon;
grant execute on function app.allot_refusal(text) to authenticated, service_role;

-- ---- positions -----------------------------------------------------------------
create or replace function public.assign_position(p_staff bigint, p_title bigint, p_unit bigint, p_department bigint, p_programme bigint, p_from date, p_to date, p_acting boolean)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_school bigint := public.current_school_id(); t public.position_title; v_id bigint; p public.staff_position;
begin
  if not public.is_higher_ed(v_school) then raise exception 'Positions are for colleges and universities'; end if;
  select * into t from public.position_title where id = p_title and school_id = v_school and active;
  if t.id is null then raise exception 'Unknown title'; end if;
  if not app.may_allot_position(t.access_type) then raise exception '%', app.allot_refusal(t.access_type); end if;
  -- nobody gives a position to themselves
  if p_staff = app.my_staff_id() then raise exception 'Someone else must assign your own positions'; end if;
  -- university-wide positions are given by the university's central administration
  if t.scope_level = 'university' and (select university_id from public.school where id = v_school) is not null and public.current_university_id() is null then
    raise exception 'University-wide positions are assigned by the university administration';
  end if;
  if not exists (select 1 from public.staff where id = p_staff and school_id = v_school) then raise exception 'Unknown staff member'; end if;
  if (t.scope_level = 'faculty') <> (p_unit is not null) or (t.scope_level = 'department') <> (p_department is not null) or (t.scope_level = 'programme') <> (p_programme is not null) then
    raise exception 'Choose the % this position is for', t.scope_level;
  end if;
  if (p_unit is not null and not exists (select 1 from public.academic_unit where id = p_unit and school_id = v_school))
     or (p_department is not null and not exists (select 1 from public.department where id = p_department and school_id = v_school))
     or (p_programme is not null and not exists (select 1 from public.programme where id = p_programme and school_id = v_school)) then
    raise exception 'Unknown place';
  end if;
  if exists (select 1 from public.staff_position x where x.staff_id = p_staff and x.title_id = p_title and coalesce(x.unit_id, 0) = coalesce(p_unit, 0)
               and coalesce(x.department_id, 0) = coalesce(p_department, 0) and coalesce(x.programme_id, 0) = coalesce(p_programme, 0)
               and (x.ends_on is null or x.ends_on >= coalesce(p_from, current_date))) then
    raise exception 'This person already holds this position';
  end if;
  insert into public.staff_position (school_id, staff_id, title_id, unit_id, department_id, programme_id, starts_on, ends_on, acting)
  values (v_school, p_staff, p_title, p_unit, p_department, p_programme, coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date), p_to, coalesce(p_acting, false))
  returning * into p;
  insert into public.position_log (school_id, by_staff, action, staff_id, detail)
  values (v_school, app.my_staff_id(), 'assigned', p_staff, case when p.acting then 'Acting ' else '' end || t.name || coalesce(', ' || public.position_place(p), '') || ' from ' || p.starts_on);
  return p.id;
end $function$;

create or replace function public.end_position(p_id bigint, p_on date)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare p public.staff_position; t public.position_title; v_on date := coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date);
begin
  select * into p from public.staff_position where id = p_id and school_id = public.current_school_id();
  if p.id is null then raise exception 'Unknown position'; end if;
  select * into t from public.position_title where id = p.title_id;
  perform public.check_university_position(t.id);
  if not app.may_allot_position(t.access_type) then raise exception '%', app.allot_refusal(t.access_type); end if;
  if p.staff_id = app.my_staff_id() then raise exception 'Someone else must end your own position'; end if;
  if t.access_type = 'head' and not exists (select 1 from public.staff s where s.school_id = p.school_id and s.role = 'principal')
     and not exists (select 1 from public.staff_position x join public.position_title xt on xt.id = x.title_id
                     where x.school_id = p.school_id and x.id <> p.id and xt.access_type = 'head' and x.starts_on <= v_on and (x.ends_on is null or x.ends_on > v_on)) then
    raise exception 'The institution would be left without a head. Assign the next head first';
  end if;
  update public.staff_position set ends_on = greatest(v_on, starts_on) where id = p_id and (ends_on is null or ends_on > v_on) returning * into p;
  if p.id is null then raise exception 'This position has already ended'; end if;
  insert into public.position_log (school_id, by_staff, action, staff_id, detail)
  values (p.school_id, app.my_staff_id(), 'ended', p.staff_id, t.name || coalesce(', ' || public.position_place(p), '') || ' on ' || p.ends_on);
end $function$;

create or replace function public.transfer_position(p_id bigint, p_to_staff bigint, p_on date, p_acting boolean default false)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare p public.staff_position; t public.position_title; v_on date := coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date); v_new bigint; v_from text; v_to text;
begin
  select * into p from public.staff_position where id = p_id and school_id = public.current_school_id() for update;
  if p.id is null then raise exception 'Unknown position'; end if;
  if p.starts_on > (now() at time zone 'Asia/Kolkata')::date or (p.ends_on is not null and p.ends_on < v_on) then raise exception 'Only a current position can be handed over'; end if;
  select * into t from public.position_title where id = p.title_id;
  perform public.check_university_position(t.id);
  -- the same people who give the position hand it over (before 0272 a same-day hand-over had no check)
  if not app.may_allot_position(t.access_type) then raise exception '%', app.allot_refusal(t.access_type); end if;
  if p_to_staff = p.staff_id then raise exception 'Choose someone else'; end if;
  if p.staff_id = app.my_staff_id() then raise exception 'Someone else must hand over your own position'; end if;
  if p_to_staff = app.my_staff_id() then raise exception 'Someone else must assign your own positions'; end if;
  select full_name into v_from from public.staff where id = p.staff_id;
  select full_name into v_to from public.staff where id = p_to_staff and school_id = p.school_id;
  if v_to is null then raise exception 'Unknown staff member'; end if;
  if v_on <= p.starts_on then
    -- handed over on (or before) the day it began: the new person simply takes the row
    update public.staff_position set staff_id = p_to_staff, acting = coalesce(p_acting, false) where id = p.id;
    v_new := p.id;
  else
    v_new := public.assign_position(p_to_staff, p.title_id, p.unit_id, p.department_id, p.programme_id, v_on, p.ends_on, p_acting);
    update public.staff_position set ends_on = v_on - 1 where id = p.id;
  end if;
  insert into public.position_log (school_id, by_staff, action, staff_id, detail) values
    (p.school_id, app.my_staff_id(), 'ended', p.staff_id, t.name || coalesce(', ' || public.position_place(p), '') || ' handed over to ' || v_to || ' on ' || v_on),
    (p.school_id, app.my_staff_id(), 'transferred', p_to_staff, t.name || coalesce(', ' || public.position_place(p), '') || ' from ' || coalesce(v_from, '') || ' on ' || v_on);
  return v_new;
end $function$;

-- the usual titles: whoever sets titles up
create or replace function public.add_usual_titles()
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if not (coalesce(app.is_erp_coordinator(), false) or (not app.has_erp_coordinator() and coalesce(app.is_admin_scope(), false))) then
    raise exception '%', case when app.has_erp_coordinator() then 'Your ERP coordinator sets up titles here. See Who to contact' else 'Only the office or the head can do this' end;
  end if;
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'For colleges and universities'; end if;
  return public.seed_position_titles(public.current_school_id());
end $function$;

-- ---- titles and faculties: the ERP coordinator (with none, the office/head) --------
drop policy if exists p_write on public.position_title;
create policy p_write on public.position_title for all
  using (((select app.is_admin_scope()) and (not (select app.has_erp_coordinator()) or (select app.is_head()))) or (select app.is_erp_coordinator()))
  with check (((select app.is_admin_scope()) and (not (select app.has_erp_coordinator()) or (select app.is_head()))) or (select app.is_erp_coordinator()));
drop policy if exists p_write on public.academic_unit;
create policy p_write on public.academic_unit for all
  using (((select app.is_admin_scope()) and not (select app.has_erp_coordinator())) or (select app.is_erp_coordinator()))
  with check (((select app.is_admin_scope()) and not (select app.has_erp_coordinator())) or (select app.is_erp_coordinator()));

create or replace function public.guard_top_titles()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if current_user = 'authenticated' then
    if not public.is_higher_ed(public.current_school_id()) then raise exception 'Titles are for colleges and universities'; end if;
    if app.is_deputy_only() and not app.is_erp_coordinator() then raise exception 'Only the office or the head can change titles'; end if;
    -- Head, Founder/Management and ERP coordinator titles: the head only
    if not app.is_head() and ((tg_op <> 'INSERT' and old.access_type in ('governing', 'head', 'erp_coordinator'))
                              or (tg_op <> 'DELETE' and new.access_type in ('governing', 'head', 'erp_coordinator'))) then
      raise exception 'Only the head of the institution can change this title';
    end if;
    -- the other senior titles: the head or the ERP coordinator
    if not app.is_head() and not app.is_erp_coordinator()
       and ((tg_op <> 'INSERT' and old.access_type = any(app.top_types())) or (tg_op <> 'DELETE' and new.access_type = any(app.top_types()))) then
      raise exception 'Only the head of the institution can change this title';
    end if;
    -- nobody changes what a title they hold can do
    if tg_op <> 'INSERT' and (tg_op = 'DELETE' or old.access_type is distinct from new.access_type or old.scope_level is distinct from new.scope_level)
       and exists (select 1 from public.staff_position x where x.title_id = old.id and x.staff_id = app.my_staff_id()
                    and (x.ends_on is null or x.ends_on >= (now() at time zone 'Asia/Kolkata')::date)) then
      raise exception 'Someone else must change a title you hold';
    end if;
    if (select university_id from public.school where id = public.current_school_id()) is not null and public.current_university_id() is null
       and ((tg_op <> 'INSERT' and old.scope_level = 'university') or (tg_op <> 'DELETE' and new.scope_level = 'university')) then
      raise exception 'University-wide titles are managed by the university administration';
    end if;
  end if;
  return coalesce(new, old);
end $function$;

-- ---- schools: allotments and ticks -----------------------------------------------
drop policy if exists allot_admin_write on public.teacher_allotment;
create policy allot_admin_write on public.teacher_allotment for all
  using ((select app.is_admin_scope()) and not (select app.has_erp_coordinator()))
  with check ((select app.is_admin_scope()) and not (select app.has_erp_coordinator()));
-- the ERP coordinator keeps 0263's erp_setup policy; office and principal still read everything (allot_read)

create or replace function public.set_transport_head(p_staff bigint, p_on boolean)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if not app.does_allotments() then
    raise exception '%', case when app.has_erp_coordinator() then 'Your ERP coordinator chooses the transport in-charge. See Who to contact.'
                              else 'Only the office or the principal can choose the transport in-charge.' end using errcode = 'P0001';
  end if;
  if p_staff = app.my_staff_id() then raise exception 'Someone else must change your own responsibilities.' using errcode = 'P0001'; end if;
  update public.staff set transport_head = coalesce(p_on, false)
   where id = p_staff and school_id = public.current_school_id();
  if not found then raise exception 'That staff member is not at this institution.' using errcode = 'P0001'; end if;
end $function$;

create or replace function public.set_medical_officer(p_staff bigint, p_on boolean)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if not app.does_allotments() then
    raise exception '%', case when app.has_erp_coordinator() then 'Your ERP coordinator chooses the school nurse. See Who to contact.'
                              else 'Only the office or the principal can choose the school nurse.' end using errcode = 'P0001';
  end if;
  if not app.is_school_edition() then
    raise exception 'Medical records are for schools.' using errcode = 'P0001';
  end if;
  if p_staff = app.my_staff_id() then raise exception 'Someone else must change your own responsibilities.' using errcode = 'P0001'; end if;
  update public.staff set medical_officer = coalesce(p_on, false)
   where id = p_staff and school_id = public.current_school_id();
  if not found then raise exception 'That staff member is not at this institution.' using errcode = 'P0001'; end if;
end $function$;

-- ---- accreditation: the ERP coordinator flips "Registrar handles accreditation" ----
create or replace function public.set_registrar_accreditation(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Accreditation is for colleges and universities'; end if;
  if not (coalesce(app.is_erp_coordinator(), false)
          or (not app.has_erp_coordinator() and (coalesce(app.is_head(), false) or coalesce(app.owns_settings(), false)))) then
    raise exception '%', case when app.has_erp_coordinator() then 'Your ERP coordinator (' || coalesce(app.erp_coordinator_names(), '') || ') decides whether the Registrar handles accreditation. See Who to contact'
                              else 'Only the head of the institution decides whether the Registrar handles accreditation' end;
  end if;
  update public.school set accreditation_by_registrar = coalesce(p_on, false) where id = public.current_school_id();
end $$;
revoke all on function public.set_registrar_accreditation(boolean) from public, anon;
grant execute on function public.set_registrar_accreditation(boolean) to authenticated;

create or replace function public.set_accreditation_settings(p_registrar boolean, p_target numeric)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_switch boolean := coalesce(app.is_erp_coordinator(), false)
          or (not app.has_erp_coordinator() and (coalesce(app.is_head(), false) or coalesce(app.owns_settings(), false)));
begin
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Accreditation is for colleges and universities'; end if;
  if not (v_switch or app.has_access('accreditation')) then
    raise exception 'Only the IQAC or the ERP coordinator can change this';
  end if;
  if p_registrar is distinct from (select s.accreditation_by_registrar from public.school s where s.id = public.current_school_id()) and not v_switch then
    raise exception '%', case when app.has_erp_coordinator() then 'Your ERP coordinator (' || coalesce(app.erp_coordinator_names(), '') || ') decides whether the Registrar handles accreditation. See Who to contact'
                              else 'Only the head of the institution decides whether the Registrar handles accreditation' end;
  end if;
  if p_target is null or p_target < 1 or p_target > 100 then raise exception 'The target is a percentage from 1 to 100'; end if;
  update public.school set accreditation_by_registrar = coalesce(p_registrar, false), obe_target_percent = p_target
   where id = public.current_school_id();
end $function$;

-- ---- storage (owner, later the same day): the ERP coordinator --------------------------
-- connecting the institution's Drive/OneDrive, invites, where files are kept and where
-- hand-ins go, and the auto-delete rules and holds. Homework file rules (kinds, sizes)
-- stay with the principal (sets_homework_files, unchanged).
create or replace function app.owns_storage() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_erp_coordinator(), false)
      or (not app.has_erp_coordinator() and (app.is_management() or (not app.has_management() and coalesce(app.is_office(), false))));
$$;
grant execute on function app.owns_storage() to authenticated, service_role;

create or replace function public.my_file_roles() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('storage', app.owns_storage(), 'homework', app.sets_homework_files(), 'management_here', app.has_management(),
    'title', (select coalesce(nullif(btrim(management_title), ''), 'Management') from public.school where id = public.current_school_id()),
    'erp_here', app.has_erp_coordinator(), 'erp_names', app.erp_coordinator_names());
$$;
revoke all on function public.my_file_roles() from public, anon;
grant execute on function public.my_file_roles() to authenticated;

-- ---- payments (owner, later the same day): the finance person ----------------------------
-- Gateway keys, the gateway application / policy pages details, online payment on/off:
-- the finance head (college/university position); with none, the office (schools: the
-- office is the finance person); with no office either, Management. Not the head (who keeps
-- the read-only payment status) and never the ERP coordinator.
create or replace function app.has_finance_head() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.positions_here() p join public.position_title t on t.id = p.title_id where t.access_type = 'finance_head');
$$;
revoke all on function app.has_finance_head() from public, anon;
grant execute on function app.has_finance_head() to authenticated, service_role;

create or replace function app.finance_names() returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(distinct s.full_name, ', ') from public.positions_here() p join public.position_title t on t.id = p.title_id
    join public.staff s on s.id = p.staff_id where t.access_type = 'finance_head';
$$;
revoke all on function app.finance_names() from public, anon;
grant execute on function app.finance_names() to authenticated, service_role;

create or replace function app.owns_payments() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_access('finance_head')
      or (not coalesce(app.is_erp_coordinator(), false) and not app.has_finance_head()
          and (coalesce(app.is_office(), false)
               or (app.is_management() and not exists (select 1 from public.staff s where s.school_id = public.current_school_id()
                                                          and s.role = 'office' and s.left_on is null))));
$$;
grant execute on function app.owns_payments() to authenticated, service_role;

create or replace function app.payments_refusal() returns text
language sql stable security definer set search_path = '' as $$
  select case when app.has_finance_head() then 'Your finance head (' || coalesce(app.finance_names(), '') || ') handles payment settings. See Who to contact'
              else 'Only the office (the finance person) can change payment settings' end;
$$;
revoke all on function app.payments_refusal() from public, anon;
grant execute on function app.payments_refusal() to authenticated, service_role;

-- the payment functions: one rule (owns_payments) and the new wording; only that line changes in each
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f'
              and p.proname in ('save_payment_profile', 'set_active_gateway', 'set_payment_gateway_secret', 'set_payment_gateway_config')
  loop
    d := pg_get_functiondef(r.oid);
    d := replace(d, 'if not coalesce(app.is_finance(), false) then raise exception ''Only the office or the finance head can change payment settings''; end if;',
                    'if not app.owns_payments() then raise exception ''%'', app.payments_refusal(); end if;');
    d := replace(d, 'if not app.owns_payments() then raise exception ''Only the head of the institution (or, until one is added, the office) can change payment settings''; end if;',
                    'if not app.owns_payments() then raise exception ''%'', app.payments_refusal(); end if;');
    if position('app.payments_refusal()' in d) = 0 then raise exception '0272: % was not rebased', r.oid::regprocedure; end if;
    execute d;
  end loop;
end $$;

create or replace function public.my_owner_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('settings', app.owns_settings(), 'payments', app.owns_payments(), 'management_here', app.has_management(),
                            'title', (select coalesce(nullif(btrim(management_title), ''), 'Management') from public.school where id = public.current_school_id()),
                            'finance_here', app.has_finance_head(), 'finance_names', app.finance_names());
$$;
revoke all on function public.my_owner_settings() from public, anon;
grant execute on function public.my_owner_settings() to authenticated;

-- ---- for the screens ----------------------------------------------------------------
create or replace function public.my_setup_roles() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'erp_here', app.has_erp_coordinator(),
    'erp_names', app.erp_coordinator_names(),
    'is_erp', coalesce(app.is_erp_coordinator(), false),
    'allotments', app.does_allotments(),
    'positions', app.may_allot_position('faculty') or app.may_allot_position('head'),
    'head_titles', app.may_allot_position('head'),
    'others', app.may_allot_position('faculty'),
    'erp_title', app.may_allot_position('erp_coordinator'),
    'titles', coalesce(app.is_erp_coordinator(), false) or (coalesce(app.is_admin_scope(), false) and (not app.has_erp_coordinator() or coalesce(app.is_head(), false))),
    'registrar_switch', coalesce(app.is_erp_coordinator(), false) or (not app.has_erp_coordinator() and (coalesce(app.is_head(), false) or coalesce(app.owns_settings(), false))),
    'registrar_does', coalesce((select s.accreditation_by_registrar from public.school s where s.id = public.current_school_id()), false));
$$;
revoke all on function public.my_setup_roles() from public, anon;
grant execute on function public.my_setup_roles() to authenticated;

-- the contact chart: say what the ERP coordinator now handles
-- (the labels sit inside the live chart functions, so only the text is swapped in each)
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and p.prokind = 'f'
              and p.proname in ('contact_role_info', 'contact_chart', 'contact_chart_rows', 'contacts_for_me')
  loop
    d := pg_get_functiondef(r.oid);
    if position('Logins and access problems' in d) > 0 or position('Logins, access problems, setup' in d) > 0 then
      d := replace(replace(d, 'Logins and access problems', 'Logins, roles and positions, allotments, setup'),
                   'Logins, access problems, setup', 'Logins, roles and positions, allotments, setup');
      execute d;
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
