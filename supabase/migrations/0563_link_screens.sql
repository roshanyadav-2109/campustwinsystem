-- 0563 Product linking, part 4: what the screens call.
--
-- Product apps (signed-in person's JWT; authenticated has no usage on core, so these live in public):
--   public.link_panel(product, org)           the "Linked products" settings panel (admins/heads only)
--   public.link_set(product, org, key, on, settings)  switch a link on/off (audited)
--   public.link_attach(product, org, account) join this organisation to another account the same person runs
--   public.link_switcher(product, org)        products this person can open at this institution
-- For CampusTwin and Operations the org is always the signed-in person's current campus (p_org is ignored).
--
-- Console (service role, actor email passed in, every change audited in core.audit_event):
--   core.account_move_org, core.account_merge, core.account_detach_org, core.account_add_product

begin;

-- ------------------------------------------------------------ who may manage links for a product org
create or replace function core.link_is_platform_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u join public.platform_owner p on lower(p.email) = lower(u.email) where u.id = auth.uid())
$$;

create or replace function core.link_org_for(p_product text, p_org uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when p_product in ('campustwin', 'ops')
              then (select s.org_id from public.school s where s.id = public.current_school_id())
              else p_org end
$$;

-- Institution admin / ERP coordinator / head of the product only (not every user, not the Eternity operator).
create or replace function core.link_can_manage(p_product text, p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_owner boolean;
begin
  if auth.uid() is null or p_org is null or app.second_step_pending() or core.link_is_platform_owner() then return false; end if;
  if p_product in ('campustwin', 'ops') then
    return p_org = (select s.org_id from public.school s where s.id = public.current_school_id())
       and (coalesce(app.is_head(), false) or coalesce(app.is_erp_coordinator(), false));
  end if;
  v_owner := exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'));
  return case p_product
    when 'hr'        then coalesce(hr.is_admin(p_org), false)
                          and (v_owner or exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'hr_head'))
    when 'finance'   then coalesce(fin.role(p_org) = 'admin', false)
    when 'desk'      then coalesce(desk.role(p_org) = 'admin', false)
    when 'alumni'    then coalesce(alum.role(p_org) = 'admin', false)
    when 'placement' then coalesce(plc.role(p_org) = 'tpo_head', false) or (v_owner and coalesce(plc.subscribed(p_org), false))
    else false end;
end $$;

-- Accounts this person already runs (owner/admin of one of its organisations, or head / ERP coordinator of
-- their current CampusTwin campus). Only these can be offered for attaching: never matched by email.
create or replace function core.link_my_accounts() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct o.account_id from core.membership m join core.organisation o on o.id = m.org_id
   where m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin') and o.status = 'active'
  union
  select o.account_id from public.school s join core.organisation o on o.id = s.org_id
   where s.id = public.current_school_id() and auth.uid() is not null
     and (coalesce(app.is_head(), false) or coalesce(app.is_erp_coordinator(), false))
$$;

-- ------------------------------------------------------------ moving organisations between accounts (shared)
create or replace function core.account_move_org(p_org uuid, p_account uuid, p_actor_email text, p_actor_user uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_old uuid; v_name text;
begin
  select o.account_id, o.name into v_old, v_name from core.organisation o where o.id = p_org for update;
  if not found then raise exception 'Organisation not found'; end if;
  if not exists (select 1 from core.institution_account a where a.id = p_account and a.status = 'active') then
    raise exception 'Account not found';
  end if;
  if v_old = p_account then return; end if;
  -- university campuses and trust schools move with their organisation: an org is the unit
  update core.organisation set account_id = p_account where id = p_org;
  insert into core.audit_event (org_id, actor_user_id, actor_email, action, entity, entity_id, data)
  values (p_org, p_actor_user, p_actor_email, 'account.org_attached', 'institution_account', p_account::text,
          jsonb_build_object('from_account', v_old, 'to_account', p_account, 'org', v_name));
end $$;

create or replace function core.account_merge(p_keep uuid, p_drop uuid, p_actor_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_keep text; v_drop text; r record;
begin
  if p_keep = p_drop then raise exception 'Choose two different accounts'; end if;
  select name into v_keep from core.institution_account where id = p_keep and status = 'active' for update;
  if not found then raise exception 'The account to keep was not found'; end if;
  select name into v_drop from core.institution_account where id = p_drop for update;
  if not found then raise exception 'The account to merge was not found'; end if;
  -- link choices: the kept account's own choice wins; the other account's choices fill the gaps
  insert into core.link_setting (account_id, link_key, enabled, settings, updated_at, updated_by_email)
  select p_keep, s.link_key, s.enabled, s.settings, now(), p_actor_email from core.link_setting s where s.account_id = p_drop
  on conflict (account_id, link_key) do nothing;
  -- events still waiting move along (a same-key event already in the kept account wins)
  update core.link_event e set account_id = p_keep
   where e.account_id = p_drop
     and not exists (select 1 from core.link_event k where k.account_id = p_keep and k.source_product = e.source_product and k.idempotency_key = e.idempotency_key);
  for r in select o.id from core.organisation o where o.account_id = p_drop loop
    update core.organisation set account_id = p_keep where id = r.id;
  end loop;
  delete from core.institution_account where id = p_drop;   -- usually already gone with its last organisation
  insert into core.audit_event (actor_email, action, entity, entity_id, data)
  values (p_actor_email, 'account.merged', 'institution_account', p_keep::text,
          jsonb_build_object('kept', p_keep, 'kept_name', v_keep, 'merged', p_drop, 'merged_name', v_drop));
end $$;

create or replace function core.account_detach_org(p_org uuid, p_actor_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_old uuid; v_name text; v_new uuid;
begin
  select account_id, name into v_old, v_name from core.organisation where id = p_org for update;
  if not found then raise exception 'Organisation not found'; end if;
  if not exists (select 1 from core.organisation o where o.account_id = v_old and o.id <> p_org) then
    raise exception 'This organisation is already the only one in its account';
  end if;
  insert into core.institution_account (name) values (left(v_name, 200)) returning id into v_new;
  update core.organisation set account_id = v_new where id = p_org;
  insert into core.audit_event (org_id, actor_email, action, entity, entity_id, data)
  values (p_org, p_actor_email, 'account.org_detached', 'institution_account', v_new::text,
          jsonb_build_object('from_account', v_old, 'to_account', v_new, 'org', v_name));
  return v_new;
end $$;

-- Add a product to an existing account: the product's own sign-up runs (same setup as signing up alone), with
-- an owner who already belongs to this account and has a proven login, and the new organisation joins the account.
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

-- ------------------------------------------------------------ product apps
create or replace function public.link_panel(p_product text, p_org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := core.link_org_for(p_product, p_org); v_acc uuid;
begin
  if not core.link_can_manage(p_product, v_org) then return jsonb_build_object('can_manage', false); end if;
  v_acc := core.account_of_org(v_org);
  return jsonb_build_object(
    'can_manage', true,
    'org', (select jsonb_build_object('id', o.id, 'name', o.name) from core.organisation o where o.id = v_org),
    'account', (select jsonb_build_object('id', a.id, 'name', a.name,
                  'orgs', (select count(*) from core.organisation o where o.account_id = a.id))
                from core.institution_account a where a.id = v_acc),
    'products', coalesce((select jsonb_agg(x.code order by x.sort) from core.product x
                           where x.code <> 'learn' and core.account_subscribed(v_acc, x.code)), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
               'key', d.key, 'name', d.name, 'description', d.description,
               'other', case when d.product_a = p_product then d.product_b else d.product_a end,
               'other_name', (select p.name from core.product p where p.code = case when d.product_a = p_product then d.product_b else d.product_a end),
               'other_subscribed', core.account_subscribed(v_acc, case when d.product_a = p_product then d.product_b else d.product_a end),
               'enabled', coalesce(s.enabled, false),
               'on', core.link_on(v_acc, d.key),
               'settings', d.default_settings || coalesce(s.settings, '{}'::jsonb),
               'updated_at', s.updated_at, 'updated_by', s.updated_by_email) order by d.sort, d.name)
        from core.link_def d left join core.link_setting s on s.account_id = v_acc and s.link_key = d.key
       where p_product in (d.product_a, d.product_b)), '[]'::jsonb),
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
               'products', (select coalesce(jsonb_agg(distinct x.code), '[]'::jsonb) from core.product x where core.account_subscribed(a.id, x.code) and x.code <> 'learn')))
        from core.institution_account a
       where a.status = 'active' and a.id <> v_acc and a.id in (select core.link_my_accounts())), '[]'::jsonb));
end $$;

create or replace function public.link_set(p_product text, p_org uuid, p_key text, p_enabled boolean, p_settings jsonb default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := core.link_org_for(p_product, p_org); v_acc uuid; d core.link_def; v_other text; v_prev boolean; v_email text;
begin
  if not core.link_can_manage(p_product, v_org) then return 'Only the institution admin, ERP coordinator or head can change links.'; end if;
  select * into d from core.link_def where key = p_key and p_product in (product_a, product_b);
  if not found then return 'That link is not available here.'; end if;
  if p_settings is not null and jsonb_typeof(p_settings) <> 'object' then return 'Settings must be a set of named values.'; end if;
  v_acc := core.account_of_org(v_org);
  v_other := case when d.product_a = p_product then d.product_b else d.product_a end;
  if coalesce(p_enabled, false) and not core.account_subscribed(v_acc, v_other) then
    return 'Your institution does not have ' || (select p.name from core.product p where p.code = v_other) || ' yet.';
  end if;
  select enabled into v_prev from core.link_setting where account_id = v_acc and link_key = p_key;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  insert into core.link_setting (account_id, link_key, enabled, settings, updated_at, updated_by, updated_by_email)
  values (v_acc, p_key, coalesce(p_enabled, false), coalesce(p_settings, '{}'::jsonb), now(), auth.uid(), v_email)
  on conflict (account_id, link_key) do update
    set enabled = excluded.enabled,
        settings = case when p_settings is null then core.link_setting.settings else excluded.settings end,
        updated_at = now(), updated_by = excluded.updated_by, updated_by_email = excluded.updated_by_email;
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (v_org, p_product, auth.uid(), v_email,
          case when coalesce(p_enabled, false) is distinct from coalesce(v_prev, false)
               then case when p_enabled then 'link.switched_on' else 'link.switched_off' end else 'link.settings_changed' end,
          'link', p_key, jsonb_build_object('account', v_acc, 'settings', p_settings));
  return null;
end $$;

create or replace function public.link_attach(p_product text, p_org uuid, p_account uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := core.link_org_for(p_product, p_org); v_email text;
begin
  if not core.link_can_manage(p_product, v_org) then return 'Only the institution admin, ERP coordinator or head can do this.'; end if;
  if p_product not in ('campustwin', 'ops')
     and not exists (select 1 from core.membership m where m.org_id = v_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')) then
    return 'Only the account owner of this organisation can join it to another account.';
  end if;
  if p_account is null or p_account not in (select core.link_my_accounts()) then
    return 'You can only join an account you already run.';
  end if;
  if core.account_of_org(v_org) = p_account then return 'Already joined.'; end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  perform core.account_move_org(v_org, p_account, v_email, auth.uid());
  return null;
end $$;

-- Products this person can open at this institution (same account), for the product switcher.
-- Each item: product code, product name, the place to open (CampusTwin/Operations: campus address; others: org id).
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
      select 'campustwin', u.slug, u.name
        from public.university u join core.organisation o on o.id = u.org_id join public.profile pr on pr.university_id = u.id and pr.id = v_uid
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

revoke all on function core.link_is_platform_owner(), core.link_org_for(text, uuid), core.link_can_manage(text, uuid),
  core.link_my_accounts(), core.account_move_org(uuid, uuid, text, uuid), core.account_merge(uuid, uuid, text),
  core.account_detach_org(uuid, text), core.account_add_product(uuid, text, text, text) from public, anon, authenticated;
grant execute on function core.account_move_org(uuid, uuid, text, uuid), core.account_merge(uuid, uuid, text),
  core.account_detach_org(uuid, text), core.account_add_product(uuid, text, text, text) to service_role;

revoke all on function public.link_panel(text, uuid), public.link_set(text, uuid, text, boolean, jsonb),
  public.link_attach(text, uuid, uuid), public.link_switcher(text, uuid) from public, anon;
grant execute on function public.link_panel(text, uuid), public.link_set(text, uuid, text, boolean, jsonb),
  public.link_attach(text, uuid, uuid), public.link_switcher(text, uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
