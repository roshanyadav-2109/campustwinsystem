-- =============================================================================
-- 0976: the institution's IT coordinator in Eternity Desk (owner, 10 Dec 2026). "Settings and fixes, never data."
-- Builds on 0970 (core.is_it_coordinator_org, core.it_protected_user).
--
-- 1. desk.it_config(org): the signed-in person is the IT coordinator of this organisation's institution account and the
--    organisation has Desk. It is NOT a role: desk.role / desk.has_role / desk.my_orgs are unchanged, so every ticket,
--    case, grievance, contact and report rule still refuses a coordinator who has no Desk role of their own.
-- 2. Roles: grant_role / revoke_role / set_role_campuses also let the coordinator give, remove and campus-limit the
--    ordinary roles (team lead, agent, viewer). Never desk admin (the head role), never committee member or
--    ombudsperson (grievance committees stay with the desk admin and owner: committee confidentiality), never for
--    themselves or a protected login (head, main admin, owner/admin logins, other coordinators). list_roles and
--    role_campus_info answer the coordinator (names, emails, roles only).
-- 3. Shell: my_org_list includes the organisations where the person is coordinator; my_context answers them with
--    role null, no roles and it = true.
-- 4. Settings the coordinator may change (row rules "<table>_it" and the guarded functions):
--      email: addresses (mail_alias), routing rules (mail_rule), mail settings, sending provider (mail_provider_*),
--             standard addresses, templates (read + mail_template_save / install_templates)
--      configuration: request types, categories, forms and fields, teams and their people, service levels and
--             escalation rules, business hours, holidays, starter set, team-scoped switch; people pickers (agents,
--             campus_choices)
--      developer: API keys and webhooks (desk._api_head), and webhook deliveries without their payload
--             (desk.webhook_deliveries; the table itself stays closed to the coordinator: its payload is ticket data)
--      campus links: already central (0970, core._link_caller)
--    Left closed on purpose: block lists and suppressions (people's email addresses), the outbox, mail review,
--    statutory timelines, committees and grievance settings, help-page/branding settings, billing, requester API keys.
-- Self-test: scripts/test-0976.sql. Idempotent.
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. the coordinator of this Desk organisation
create or replace function desk.it_config(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and coalesce(desk.subscribed(p_org), false) and coalesce(core.is_it_coordinator_org(p_org), false)
$$;
revoke all on function desk.it_config(uuid) from public, anon;
grant execute on function desk.it_config(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ 2. roles (rebased on 0346 / 0891 definitions, live 10 Dec)
create or replace function desk.grant_role(p_org uuid, p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_it boolean := false;
begin
  if p_role not in ('desk_admin', 'team_lead', 'agent', 'committee_member', 'ombudsperson', 'viewer') then raise exception 'Unknown role'; end if;
  if not (desk.has_role(p_org, 'owner') or (desk.has_role(p_org, 'desk_admin') and p_role <> 'desk_admin')) then
    if not desk.it_config(p_org) then
      raise exception 'Only the account owner can make a desk admin; desk admins give the other roles';
    end if;
    if p_role in ('desk_admin', 'committee_member', 'ombudsperson') then
      raise exception 'The IT coordinator can''t give this role. Desk admins and committee roles are given by the account owner or a desk admin';
    end if;
    v_it := true;
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  if v_it and core.it_protected_user(p_org, v_user) then
    raise exception 'The IT coordinator can''t change the roles of the head, the main admin, owner logins, other IT coordinators or themselves';
  end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'desk') on conflict do nothing;
  insert into desk.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
end $$;

create or replace function desk.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (desk.has_role(p_org, 'owner') or (desk.has_role(p_org, 'desk_admin') and p_role <> 'desk_admin')) then
    if not desk.it_config(p_org) then
      raise exception 'Only the account owner can remove a desk admin; desk admins remove the other roles';
    end if;
    if p_role not in ('team_lead', 'agent', 'viewer') then
      raise exception 'The IT coordinator can''t remove this role. Desk admins and committee roles are changed by the account owner or a desk admin';
    end if;
    if core.it_protected_user(p_org, p_user) then
      raise exception 'The IT coordinator can''t change the roles of the head, the main admin, owner logins, other IT coordinators or themselves';
    end if;
  end if;
  if p_role = 'desk_admin'
     and not exists (select 1 from desk.role_grant g where g.org_id = p_org and g.role = 'desk_admin' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user) then
    raise exception 'Keep at least one desk admin';
  end if;
  delete from desk.role_grant where org_id = p_org and user_id = p_user and role = p_role;
  -- the old team row is the same role under its old name
  delete from desk.team where org_id = p_org and user_id = p_user and role = case p_role when 'desk_admin' then 'admin' when 'agent' then 'agent' else '-' end;
end $$;

create or replace function desk.set_role_campuses(p_org uuid, p_user uuid, p_role text, p_campuses bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[] := core.org_served_campuses(p_org, 'desk'); v bigint[];
begin
  if not (desk.has_role(p_org, 'owner') or (desk.has_role(p_org, 'desk_admin') and p_role <> 'desk_admin')) then
    if not desk.it_config(p_org) then
      raise exception 'Only the account owner can limit a desk admin; desk admins limit the other roles';
    end if;
    if p_role not in ('team_lead', 'agent', 'viewer') then
      raise exception 'The IT coordinator can''t change this role. Desk admins and committee roles are changed by the account owner or a desk admin';
    end if;
    if core.it_protected_user(p_org, p_user) then
      raise exception 'The IT coordinator can''t change the roles of the head, the main admin, owner logins, other IT coordinators or themselves';
    end if;
  end if;
  v := coalesce((select array_agg(distinct c order by c) from unnest(p_campuses) c where c is not null), '{}');
  if v_all <@ v then v := '{}'; end if;
  update desk.role_grant set campuses = v where org_id = p_org and user_id = p_user and role = p_role;
  if not found then raise exception 'Role not found'; end if;
end $$;

-- ------------------------------------------------------------ 3 + 4. small patches of live functions (anchor counted)
do $do$
declare r record; v text; n int;
begin
  for r in select * from (values
      -- who-may lines that become "desk admin or the IT coordinator"
      ('desk.list_roles(uuid)',               'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 2),
      ('desk.role_campus_info(uuid)',         'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.mail_provider_save(uuid,text,text,text,jsonb,jsonb,boolean,boolean,integer)',
                                              'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.mail_provider_get(uuid)',        'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.mail_provider_disconnect(uuid)', 'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.mail_provider_note_test(uuid,boolean)', 'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.mail_template_save(uuid,text,text,text,text,text,boolean,boolean)',
                                              'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.install_templates(uuid,text)',   'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.sla_install_defaults(uuid)',     'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.install_starter(uuid)',          'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.set_team_scoped(uuid,boolean)',  'desk.has_role(p_org, ''desk_admin'')', '(desk.has_role(p_org, ''desk_admin'') or desk.it_config(p_org))', 1),
      ('desk.mail_setup_standard(uuid)',      'if desk.role(p_org) is distinct from ''admin'' then', 'if desk.role(p_org) is distinct from ''admin'' and not desk.it_config(p_org) then', 1),
      -- people pickers on the settings pages (emails of the desk's own staff; no requesters)
      ('desk.agents(uuid)',                   'where desk.role(p_org) is not null', 'where (desk.role(p_org) is not null or desk.it_config(p_org))', 1),
      ('desk.campus_choices(uuid)',           'case when desk.role(p_org) is null then null', 'case when desk.role(p_org) is null and not desk.it_config(p_org) then null', 1)
    ) x(fn, anchor, repl, want) loop
    v := pg_get_functiondef(r.fn::regprocedure);
    if position('desk.it_config(p_org)' in v) > 0 then continue; end if;   -- already patched
    n := (length(v) - length(replace(v, r.anchor, ''))) / length(r.anchor);
    if n <> r.want then raise exception 'patch anchor for % found % times (wanted %)', r.fn, n, r.want; end if;
    execute replace(v, r.anchor, r.repl);
  end loop;
end $do$;

-- the shell: organisations where the person is the IT coordinator are listed too
create or replace function desk.my_org_list() returns table(id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, s.display_name, o.name)::text
  from (select m.id from desk.my_orgs() m(id)
        union
        select x.id from core.organisation x
         where x.status = 'active' and x.account_id in (select core.it_accounts()) and desk.subscribed(x.id)) m
  join core.organisation o on o.id = m.id left join desk.settings s on s.org_id = o.id
  order by 2
$$;

create or replace function desk.my_context(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s desk.settings; sb core.subscription; v_pl core.plan; v_it boolean := desk.it_config(p_org);
begin
  if p_org not in (select desk.my_orgs()) and not v_it then return null; end if;
  select * into s from desk.settings where org_id = p_org;
  sb := desk._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  return jsonb_build_object(
    'role', desk.role(p_org), 'roles', to_jsonb(desk.my_roles(p_org)), 'set_up', s.org_id is not null, 'public_code', s.public_code, 'it', v_it,
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.display_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0)),
    'billing', jsonb_build_object('status', sb.status, 'writable', desk.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', desk.is_platform_owner()));
end $$;

-- API keys and webhooks: owner, desk admin, or the IT coordinator
create or replace function desk._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(desk.has_role(p_org, 'owner'), false) or coalesce(desk.has_role(p_org, 'desk_admin'), false) or coalesce(desk.it_config(p_org), false)) then
    raise exception 'Only an owner or desk admin can %', p_what; end if;
end $$;

-- recent webhook deliveries without their payload (the payload carries ticket data)
create or replace function desk.webhook_deliveries(p_org uuid, p_limit int default 40)
returns table(id bigint, endpoint_id bigint, event text, status text, attempts int, http_status int, last_error text,
              created_at timestamptz, delivered_at timestamptz, next_attempt_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.id, d.endpoint_id, d.event::text, d.status::text, d.attempts::int, d.http_status::int, d.last_error::text, d.created_at, d.delivered_at, d.next_attempt_at
    from desk.webhook_delivery d
   where d.org_id = p_org
     and (desk.has_role(p_org, 'owner') or desk.has_role(p_org, 'desk_admin') or desk.it_config(p_org))
   order by d.id desc limit least(greatest(coalesce(p_limit, 40), 1), 200)
$$;
revoke all on function desk.webhook_deliveries(uuid, int) from public, anon;
grant execute on function desk.webhook_deliveries(uuid, int) to authenticated, service_role;

-- ------------------------------------------------------------ 4. row rules for the configuration tables
do $do$
declare t text;
begin
  foreach t in array array['ticket_type', 'category', 'form', 'form_field', 'team_unit', 'team_member', 'sla_policy', 'escalation_rule',
                           'business_hours', 'holiday', 'mail_settings', 'mail_alias', 'mail_rule'] loop
    execute format('drop policy if exists %I on desk.%I', t || '_it', t);
    execute format('create policy %I on desk.%I for all to authenticated using (desk.it_config(org_id)) with check (desk.it_config(org_id))', t || '_it', t);
  end loop;
  -- read only: the help desk's settings row (public code, team-scoped switch), templates, API keys and webhook addresses
  foreach t in array array['settings', 'mail_template', 'api_key', 'api_key_use', 'webhook_endpoint'] loop
    execute format('drop policy if exists %I on desk.%I', t || '_it_read', t);
    execute format('create policy %I on desk.%I for select to authenticated using (desk.it_config(org_id))', t || '_it_read', t);
  end loop;
end $do$;

revoke all on function desk._api_head(uuid, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
