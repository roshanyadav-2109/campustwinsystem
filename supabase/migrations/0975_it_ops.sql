-- =============================================================================
-- 0975: the IT coordinator in Eternity Operations (owner, 10 Dec 2026). "Settings and fixes, never data."
-- Operations runs on the CampusTwin campus (public.current_school_id()); builds on 0970.
--
-- 1. Who: app.ops_it() = a staff member of this campus who is its IT coordinator: CampusTwin's own marker
--    (app.is_erp_coordinator(): school tick or IT Coordinator position) or the institution's coordinator
--    (core.is_it_coordinator_org of the campus organisation). app.ops_it_only() = the coordinator with no other admin standing
--    here (not the office, the principal, management, an Operations Head).
--    Since 0314 app.ops_admin() has counted the ERP (now IT) coordinator as an Operations admin; it now also counts the
--    institution's coordinator, and app.ops_roles() names them 'erp' as before (the app shell).
-- 2. Roles (decided from the code): every role in ops.ops_role_grant is a head role (ops_head = the top role; hostel_head,
--    mess_head, transport_head, library_head, front_desk_head, facilities_head, inventory_head = the head of each area), and
--    'head' is the head role of a unit. The coordinator alone now gives none of those: only unit 'staff' and 'viewer'
--    (ops_unit_staff_set / _end), never to themselves (as before) and never to a protected login (the head, the main admin,
--    owner logins, other coordinators).
-- 3. Data the coordinator alone no longer reaches through ops_admin: student machine punches (the punch list, the day report,
--    machine_punch rows), the activity log (ops_audit rows), purchase-request decisions and purchase limits. Hostel, mess,
--    transport, library and the other areas were never open to them (app.ops_head_areas does not count the coordinator).
-- 4. Settings they keep / get: student attendance machines (ops_machine_add / save / rotate / set_active / list), machine
--    settings (ops.machine_setting), linking unknown machine codes (student name and admission number only), units, areas on /
--    off, campus links (0970).
-- 5. Shell: public.ops_nav() says it / it_only and the campus organisation (for the IT pages); public.ops_it_logins() lists the
--    campus's Operations logins for Sign-in help (names and emails only).
-- Self-test: scripts/test-0975.sql. Idempotent (patches check their anchors, like 0881/0882).
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. who
create or replace function app.ops_it() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.my_staff_id() is not null and public.current_school_id() is not null
     and (coalesce(app.is_erp_coordinator(), false)
          or coalesce(core.is_it_coordinator_org((select s.org_id from public.school s where s.id = public.current_school_id())), false))
$$;

create or replace function app.ops_it_only() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.ops_it(), false)
     and not (coalesce(app.is_office(), false) or coalesce(app.is_principal(), false) or coalesce(app.is_management(), false)
              or coalesce(app.is_admin_scope(), false) or 'ops_head' = any(app._ops_my_grants()) or coalesce(app.has_access('ops_head'), false))
$$;
revoke all on function app.ops_it(), app.ops_it_only() from public, anon;
grant execute on function app.ops_it(), app.ops_it_only() to authenticated, service_role;   -- row rules call ops_it_only

create or replace function pg_temp.it_patch(p_fn regprocedure, p_from text, p_to text, p_done text) returns void
language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn); n int;
begin
  if position(p_done in v) > 0 then return; end if;
  n := (length(v) - length(replace(v, p_from, ''))) / length(p_from);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_fn, n; end if;
  execute replace(v, p_from, p_to);
end $f$;

select pg_temp.it_patch('app.ops_admin()', 'coalesce(app.is_erp_coordinator(), false)', 'coalesce(app.ops_it(), false)', 'app.ops_it()');
select pg_temp.it_patch('app.ops_roles()', 'if coalesce(app.is_erp_coordinator(), false) then r := r || ''erp''::text; end if;',
  'if coalesce(app.ops_it(), false) then r := r || ''erp''::text; end if;', 'app.ops_it()');

-- ------------------------------------------------------------ 2. roles
select pg_temp.it_patch('public.ops_grant_set(bigint,text,date,date)',
  '  if p_staff = app.my_staff_id() then raise exception ''You cannot give yourself access.',
  '  if app.ops_it_only() then
    raise exception ''The IT coordinator gives unit staff and viewer access only. Head roles are given by the principal, the office or the Operations Head.'' using errcode = ''P0001'';
  end if;
  if p_staff = app.my_staff_id() then raise exception ''You cannot give yourself access.', 'app.ops_it_only()');
select pg_temp.it_patch('public.ops_grant_end(bigint,boolean)',
  '  if g.staff_id = app.my_staff_id() then',
  '  if app.ops_it_only() then
    raise exception ''The IT coordinator gives unit staff and viewer access only. Head roles are changed by the principal, the office or the Operations Head.'' using errcode = ''P0001'';
  end if;
  if g.staff_id = app.my_staff_id() then', 'app.ops_it_only()');

-- a login the coordinator never changes (the head, the main admin, owner logins, other coordinators): by staff record
create or replace function app._ops_it_protected_staff(p_school bigint, p_staff bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from (select pr.id from public.profile pr where pr.staff_id = p_staff
                                union select pm.user_id from public.person_membership pm where pm.staff_id = p_staff) u(id)
                  where core.it_protected_user((select s.org_id from public.school s where s.id = p_school), u.id))
      or exists (select 1 from public.staff s where s.id = p_staff and s.role in ('principal', 'management'))
$$;
revoke all on function app._ops_it_protected_staff(bigint, bigint) from public, anon, authenticated;

select pg_temp.it_patch('public.ops_unit_staff_set(bigint,bigint,text,date,date)',
  '  if p_staff = app.my_staff_id() then raise exception ''You cannot give yourself access.',
  '  if app.ops_it_only() and not app.ops_manages(app.ops_area(u.kind)) then
    if p_role = ''head'' then raise exception ''The IT coordinator gives unit staff and viewer access only. The head of the area makes a unit head.'' using errcode = ''P0001''; end if;
    if app._ops_it_protected_staff(v_school, p_staff) then
      raise exception ''The head, the main admin, owner logins and other IT coordinators are changed by the principal or the office.'' using errcode = ''P0001'';
    end if;
  end if;
  if p_staff = app.my_staff_id() then raise exception ''You cannot give yourself access.', 'app.ops_it_only()');
select pg_temp.it_patch('public.ops_unit_staff_end(bigint,boolean)',
  '  if r.staff_id = app.my_staff_id() then',
  '  if app.ops_it_only() and not app.ops_manages(app.ops_area(u.kind))
     and (r.unit_role = ''head'' or app._ops_it_protected_staff(r.school_id, r.staff_id)) then
    raise exception ''The IT coordinator changes unit staff and viewer access only, and never the head, the main admin or another IT coordinator.'' using errcode = ''P0001'';
  end if;
  if r.staff_id = app.my_staff_id() then', 'app.ops_it_only()');

-- ------------------------------------------------------------ 3. data the coordinator alone does not reach
select pg_temp.it_patch('public.ops_machine_day_report(date)',
  'if not coalesce(app.ops_admin(), false) then', 'if not coalesce(app.ops_admin(), false) or app.ops_it_only() then', 'app.ops_it_only()');
select pg_temp.it_patch('public.ops_machine_punches(date,bigint)',
  'if not (coalesce(app.ops_admin(), false) or exists', 'if not ((coalesce(app.ops_admin(), false) and not app.ops_it_only()) or exists', 'app.ops_it_only()');
select pg_temp.it_patch('public.ops_inv_pr_decide(bigint,text,text,text)',
  'or coalesce(app.ops_admin(), false)) then', 'or (coalesce(app.ops_admin(), false) and not app.ops_it_only())) then', 'app.ops_it_only()');
select pg_temp.it_patch('public.ops_purchase_rule_set(numeric,numeric)',
  'coalesce(app.ops_admin(), false) or coalesce(app.is_management(), false)',
  '(coalesce(app.ops_admin(), false) and not app.ops_it_only()) or coalesce(app.is_management(), false)', 'app.ops_it_only()');

alter policy machine_punch_read on ops.machine_punch
  using ((((select app.ops_admin()) and not (select app.ops_it_only())) or (ops_unit_id = any ((select app.my_ops_unit_ids('viewer'::text))::bigint[]))));
alter policy ops_audit_read on ops.ops_audit
  using ((((select app.ops_admin()) and not (select app.ops_it_only())) or (area = any ((select app.ops_head_areas(false))::text[]))));

-- ------------------------------------------------------------ 5. shell and sign-in help
select pg_temp.it_patch('public.ops_nav()',
  '''roles'', to_jsonb(v_roles), ''admin'', v_admin,',
  '''roles'', to_jsonb(v_roles), ''admin'', v_admin, ''it'', app.ops_it(), ''it_only'', app.ops_it_only(),
    ''org_id'', (select s.org_id from public.school s where s.id = v_school),', '''it_only''');

-- the campus's Operations logins (head roles and unit roles), names and emails only, for the coordinator and the main admin
create or replace function public.ops_it_logins() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_org uuid; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select s.org_id into v_org from public.school s where s.id = v_school;
  if v_org is null or not (coalesce(app.ops_it(), false) or coalesce(core.account_main_admin(core.account_of_org(v_org)), false)) then
    return jsonb_build_object('error', 'Only the IT coordinator or the main admin can see this.');
  end if;
  return jsonb_build_object('ok', true, 'org_id', v_org, 'rows', coalesce((
    with people as (
      select g.staff_id, g.role from ops.ops_role_grant g
       where g.school_id = v_school and g.starts_on <= v_today and (g.ends_on is null or g.ends_on >= v_today)
      union
      select us.staff_id, 'unit ' || us.unit_role from ops.ops_unit_staff us
       where us.school_id = v_school and us.starts_on <= v_today and (us.ends_on is null or us.ends_on >= v_today)),
    logins as (
      select distinct p.staff_id, coalesce(pr.id, pm.user_id) user_id from people p
        left join public.profile pr on pr.staff_id = p.staff_id
        left join public.person_membership pm on pm.staff_id = p.staff_id and pm.school_id = v_school)
    select jsonb_agg(jsonb_build_object('user_id', u.id, 'email', u.email, 'name', st.full_name,
             'roles', (select jsonb_agg(distinct p.role) from people p where p.staff_id = l.staff_id),
             'last_sign_in', u.last_sign_in_at, 'protected', core.it_protected_user(v_org, u.id)) order by st.full_name)
      from logins l join auth.users u on u.id = l.user_id join public.staff st on st.id = l.staff_id
     where st.left_on is null), '[]'::jsonb));
end $$;
revoke all on function public.ops_it_logins() from public, anon;
grant execute on function public.ops_it_logins() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
