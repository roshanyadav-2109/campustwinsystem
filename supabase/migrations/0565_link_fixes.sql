-- 0565 Product linking fixes (LINK-A):
--   * core.account_add_product: a CampusTwin college or university account gets its real type (Placement accepts only
--     colleges and universities; standalone CampusTwin orgs are all kind 'school' in core).
--   * public.link_switcher: a university central admin opens their current campus, not the university picker.
--   * core.link_housekeeping (nightly, after the demo rebuilds): the Finance demo's sister school is rebuilt with a new
--     id each night; demo organisations alone in an account go back to their demo owner's pinned account.
--     Example.test demo logins only.

begin;

create or replace function core.account_add_product(p_account uuid, p_product text, p_owner_email text, p_actor_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a core.institution_account; v_user auth.users; v_kind text; v_state text; v_org uuid;
begin
  select * into a from core.institution_account where id = p_account and status = 'active';
  if not found then raise exception 'Account not found'; end if;
  if p_product not in ('hr', 'finance', 'desk', 'alumni', 'placement') then
    raise exception 'CampusTwin is added from New institution; Operations comes with CampusTwin';
  end if;
  if core.account_subscribed(p_account, p_product) then raise exception 'This account already has that product'; end if;
  select u.* into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_owner_email, '')));
  if not found then raise exception 'No login for that email'; end if;
  if core.login_unproven(v_user.raw_app_meta_data) then
    raise exception 'That login has not proven its email yet (it must sign in with Google or Microsoft first)';
  end if;
  if not exists (select 1 from core.membership m join core.organisation o on o.id = m.org_id
                  where m.user_id = v_user.id and m.status = 'active' and o.account_id = p_account) then
    raise exception 'The owner must already belong to this account (a member of one of its organisations)';
  end if;
  select o.kind, o.state into v_kind, v_state from core.organisation o
   where o.account_id = p_account order by (o.kind in ('school', 'college', 'university')) desc, o.created_at limit 1;
  -- CampusTwin keeps the real type on the campus: a university, or a school row whose institution_type is college
  if exists (select 1 from public.university u join core.organisation o on o.id = u.org_id where o.account_id = p_account) then
    v_kind := 'university';
  elsif exists (select 1 from public.school s join core.organisation o on o.id = s.org_id
                 where o.account_id = p_account and s.institution_type = 'college') then
    v_kind := 'college';
  end if;
  if v_state is not null and not (v_state = any (hr.states())) then v_state := null; end if;
  v_org := case p_product
    when 'hr'        then core.signup_organisation(a.name, v_kind, v_state, v_user.email)
    when 'finance'   then fin.signup_organisation(a.name, v_kind, v_state, v_user.email)
    when 'desk'      then desk.signup_organisation(a.name, v_kind, v_user.email)
    when 'alumni'    then alum.signup_organisation(a.name, v_kind, v_user.email)
    when 'placement' then plc.signup_organisation(a.name, v_kind, v_user.email) end;
  perform core.account_move_org(v_org, p_account, p_actor_email);
  insert into core.audit_event (org_id, product_code, actor_email, action, entity, entity_id, data)
  values (v_org, p_product, p_actor_email, 'account.product_added', 'institution_account', p_account::text,
          jsonb_build_object('owner', v_user.email, 'product', p_product));
  return v_org;
end $$;

create or replace function public.link_switcher(p_product text, p_org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null or app.second_step_pending() then return '[]'::jsonb; end if;
  v_acc := core.account_of_org(core.link_org_for(p_product, p_org));
  if v_acc is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('product', x.product, 'name', p.name, 'org', x.org, 'place', x.place) order by p.sort, x.place)
    from (
      -- CampusTwin: the person's own campuses in this account (university admins: the university address)
      select 'campustwin'::text product, s.slug org, s.name place
        from public.school s join core.organisation o on o.id = s.org_id
       where o.account_id = v_acc and s.university_id is null and coalesce(s.status, 'active') <> 'deleted'
         and core.account_subscribed(v_acc, 'campustwin')
         and (exists (select 1 from public.person_membership m where m.user_id = v_uid and m.school_id = s.id)
              or exists (select 1 from public.profile pr where pr.id = v_uid and pr.school_id = s.id))
      union
      -- university central admins open their current campus (the university address only shows a campus picker)
      select 'campustwin', coalesce(c.slug, u.slug), coalesce(c.name, u.name)
        from public.university u join core.organisation o on o.id = u.org_id join public.profile pr on pr.university_id = u.id and pr.id = v_uid
        left join public.school c on c.id = coalesce(pr.active_campus_id, pr.school_id) and c.university_id = u.id
       where o.account_id = v_acc and core.account_subscribed(v_acc, 'campustwin')
      union
      select 'campustwin', s.slug, s.name
        from public.school s join core.organisation o on o.id = s.org_id
       where o.account_id = v_acc and s.university_id is not null and coalesce(s.status, 'active') <> 'deleted'
         and core.account_subscribed(v_acc, 'campustwin')
         and exists (select 1 from public.person_membership m where m.user_id = v_uid and m.school_id = s.id)
         and not exists (select 1 from public.profile pr where pr.id = v_uid and pr.university_id = s.university_id)
      union
      -- Operations: CampusTwin staff of a campus in this account (Operations itself decides what they see)
      select 'ops', s.slug, s.name
        from public.school s join core.organisation o on o.id = s.org_id
       where o.account_id = v_acc and coalesce(s.status, 'active') <> 'deleted' and core.account_subscribed(v_acc, 'ops')
         and (exists (select 1 from public.person_membership m where m.user_id = v_uid and m.school_id = s.id and m.role = 'staff' and m.staff_id is not null)
              or exists (select 1 from public.profile pr where pr.id = v_uid and pr.university_id = s.university_id and pr.staff_id is not null))
      union
      select 'hr', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and hr.subscribed(o.id)
         and (hr.is_admin(o.id) or hr.my_employee(o.id) is not null
              or exists (select 1 from hr.role_grant g where g.org_id = o.id and g.user_id = v_uid))
      union
      select 'finance', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and (fin.role(o.id) is not null or fin.has_role(o.id, 'viewer'))
      union
      select 'desk', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and (desk.role(o.id) is not null or desk.has_role(o.id, 'viewer'))
      union
      select 'alumni', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and (alum.role(o.id) is not null or alum._pending_in(o.id))
      union
      select 'placement', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and plc.subscribed(o.id)
         and (plc.has_role(o.id, 'viewer') or plc.my_student(o.id) is not null or plc.my_recruiter(o.id) is not null)
    ) x join core.product p on p.code = x.product), '[]'::jsonb);
end $$;

create or replace function core.link_housekeeping() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_events int; v_accounts int;
begin
  delete from core.link_event where id in (
    select id from core.link_event
     where (status in ('done', 'skipped') and created_at < now() - interval '30 days')
        or (status = 'dead' and created_at < now() - interval '120 days')
     limit 20000);
  get diagnostics v_events = row_count;
  -- demo rebuilds that make a NEW organisation id (the Finance demo's sister school) put it in a fresh account: a demo
  -- organisation alone in its account whose demo owner owns a pinned organisation goes back to that account.
  -- Demo logins only (example.test addresses); real customers are never grouped automatically.
  perform core.account_move_org(x.org_id, x.account_id, 'link-housekeeping (demo rebuild)')
  from (
    select distinct on (o.id) o.id as org_id, p.account_id
    from core.organisation o
    join core.membership m on m.org_id = o.id and m.role = 'owner'
    join auth.users u on u.id = m.user_id and lower(u.email) like '%-demo.example.test'
    join core.membership m2 on m2.user_id = m.user_id and m2.role = 'owner' and m2.org_id <> o.id
    join core.account_pin p on p.org = m2.org_id
    join core.institution_account a on a.id = p.account_id and a.status = 'active'
    where not exists (select 1 from core.account_pin q where q.org = o.id)
      and not exists (select 1 from core.organisation x where x.account_id = o.account_id and x.id <> o.id)
      and o.account_id <> p.account_id
    order by o.id, p.pinned_at desc) x;
  delete from core.account_pin p where not exists (select 1 from core.organisation o where o.id = p.org)
    and p.pinned_at < now() - interval '3 days';
  delete from core.institution_account a
   where a.created_at < now() - interval '1 hour'
     and not exists (select 1 from core.organisation o where o.account_id = a.id)
     and not exists (select 1 from core.account_pin p where p.account_id = a.id);
  get diagnostics v_accounts = row_count;
  return jsonb_build_object('events', v_events, 'accounts', v_accounts);
end $$;

revoke all on function core.account_add_product(uuid, text, text, text), core.link_housekeeping() from public, anon, authenticated;
grant execute on function core.account_add_product(uuid, text, text, text) to service_role;
revoke all on function public.link_switcher(text, uuid) from public, anon;
grant execute on function public.link_switcher(text, uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
