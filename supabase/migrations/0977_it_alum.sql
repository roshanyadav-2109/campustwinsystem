-- =============================================================================
-- 0977: the institution's IT coordinator in Eternity Alumni (owner, 10 Dec 2026). "Settings and fixes, never data."
-- Builds on 0970 (core.is_it_coordinator_org, core.it_protected_user).
--
-- 1. alum.it_config(org): the signed-in person is the IT coordinator of this organisation's institution account and the
--    organisation has Alumni. Not a role: alum.role / has_role / my_orgs / is_office / is_staff are unchanged, so alumni
--    records, donations, membership dues, events, chats and reports still refuse a coordinator with no Alumni role.
-- 2. Roles: grant_role / revoke_role also let the coordinator give and remove chapter admin, batch admin, moderator and
--    viewer. Never office admin (the head role), never finance (money: still the owner or a finance person), never for
--    themselves or a protected login. list_roles answers the coordinator (names, emails, roles, scopes).
-- 3. Shell: my_org_list includes the organisations where the person is coordinator; my_context answers with role null,
--    no roles and it = true.
-- 4. Settings: API keys and webhooks (alum._api_head) and webhook deliveries without their payload
--    (alum.webhook_deliveries); the calendar integration for event video links (meeting_connect / meeting_disconnect,
--    and which calendars are connected); the network's name and colour (alum.it_brand_save: never the PAN, 80G or FCRA
--    details on the same row).
--    Left closed on purpose: payments gateway and receipt entities (money), donations, dues, alumni records, imports.
--    Alumni has no email-sending settings of its own.
-- Self-test: scripts/test-0977.sql. Idempotent.
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. the coordinator of this Alumni organisation
create or replace function alum.it_config(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and coalesce(alum.subscribed(p_org), false) and coalesce(core.is_it_coordinator_org(p_org), false)
$$;
revoke all on function alum.it_config(uuid) from public, anon;
grant execute on function alum.it_config(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ 2. roles (rebased on the live definitions, 10 Dec)
create or replace function alum.grant_role(p_org uuid, p_email text, p_role text, p_scope jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_scope jsonb := coalesce(p_scope, '{}'::jsonb); v_it boolean := false;
begin
  if p_role not in ('office_admin', 'finance', 'chapter_admin', 'batch_admin', 'moderator', 'viewer') then raise exception 'Unknown role'; end if;
  if not (alum.has_role(p_org, 'owner') or (alum.has_role(p_org, 'office_admin') and p_role <> 'office_admin')) then
    if not alum.it_config(p_org) then
      raise exception 'Only the account owner can make an office admin; office admins give the other roles';
    end if;
    if p_role not in ('chapter_admin', 'batch_admin', 'moderator', 'viewer') then
      raise exception 'The IT coordinator can''t give this role. Office admins and the finance role are given by the account owner';
    end if;
    v_it := true;
  end if;
  if p_role = 'finance' and not (alum.has_role(p_org, 'owner') or alum.has_role(p_org, 'finance')) then
    raise exception 'Only the account owner or a finance person can give the finance role';
  end if;
  if jsonb_typeof(v_scope) <> 'object' then raise exception 'Scope must be an object'; end if;
  if p_role = 'chapter_admin' and jsonb_typeof(v_scope -> 'chapters') is distinct from 'array' then raise exception 'Choose at least one chapter'; end if;
  if p_role = 'batch_admin' and jsonb_typeof(v_scope -> 'batches') is distinct from 'array' and jsonb_typeof(v_scope -> 'programmes') is distinct from 'array' then
    raise exception 'Choose at least one batch year or programme';
  end if;
  if p_role not in ('chapter_admin', 'batch_admin') then v_scope := '{}'::jsonb; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  if v_it and core.it_protected_user(p_org, v_user) then
    raise exception 'The IT coordinator can''t change the roles of the head, the main admin, owner logins, other IT coordinators or themselves';
  end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'alumni') on conflict do nothing;
  insert into alum.role_grant (org_id, user_id, role, scope, granted_by) values (p_org, v_user, p_role, v_scope, auth.uid())
  on conflict (org_id, user_id, role) do update set scope = excluded.scope;
end $$;

create or replace function alum.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (alum.has_role(p_org, 'owner') or (alum.has_role(p_org, 'office_admin') and p_role <> 'office_admin')) then
    if not alum.it_config(p_org) then
      raise exception 'Only the account owner can remove an office admin; office admins remove the other roles';
    end if;
    if p_role not in ('chapter_admin', 'batch_admin', 'moderator', 'viewer') then
      raise exception 'The IT coordinator can''t remove this role. Office admins and the finance role are changed by the account owner';
    end if;
    if core.it_protected_user(p_org, p_user) then
      raise exception 'The IT coordinator can''t change the roles of the head, the main admin, owner logins, other IT coordinators or themselves';
    end if;
  end if;
  if p_role = 'office_admin'
     and not exists (select 1 from alum.role_grant g where g.org_id = p_org and g.role = 'office_admin' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user)
     and not exists (select 1 from alum.team t where t.org_id = p_org and t.role = 'admin' and t.user_id <> p_user) then
    raise exception 'Keep at least one office admin';
  end if;
  delete from alum.role_grant where org_id = p_org and user_id = p_user and role = p_role;
  -- the old team rows are the same roles under their old names
  delete from alum.team where org_id = p_org and user_id = p_user and role = case p_role when 'office_admin' then 'admin' when 'legacy_editor' then 'editor' else '-' end;
end $$;

-- ------------------------------------------------------------ small patches of live functions (anchor counted)
do $do$
declare r record; v text; n int;
begin
  for r in select * from (values
      ('alum.list_roles(uuid)',          'alum.has_role(p_org, ''office_admin'')', '(alum.has_role(p_org, ''office_admin'') or alum.it_config(p_org))', 3),
      ('alum.meeting_connect(uuid,text,text,text)',
                                         'alum.has_role(p_org, ''office_admin'')', '(alum.has_role(p_org, ''office_admin'') or alum.it_config(p_org))', 1),
      ('alum.meeting_disconnect(uuid,text)',
                                         'alum.has_role(p_org, ''office_admin'')', '(alum.has_role(p_org, ''office_admin'') or alum.it_config(p_org))', 1)
    ) x(fn, anchor, repl, want) loop
    v := pg_get_functiondef(r.fn::regprocedure);
    if position('alum.it_config(p_org)' in v) > 0 then continue; end if;
    n := (length(v) - length(replace(v, r.anchor, ''))) / length(r.anchor);
    if n <> r.want then raise exception 'patch anchor for % found % times (wanted %)', r.fn, n, r.want; end if;
    execute replace(v, r.anchor, r.repl);
  end loop;
end $do$;

-- ------------------------------------------------------------ 3. the shell
create or replace function alum.my_org_list() returns table(id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, s.display_name, o.name)::text
  from (select m.id from alum.my_orgs() m(id)
        union
        select x.id from core.organisation x
         where x.status = 'active' and x.account_id in (select core.it_accounts()) and alum.subscribed(x.id)) m
  join core.organisation o on o.id = m.id left join alum.settings s on s.org_id = o.id
  order by 2
$$;

create or replace function alum.my_context(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s alum.settings; sb core.subscription; v_pl core.plan; v_mstatus text; v_it boolean := alum.it_config(p_org);
begin
  if p_org not in (select alum.my_orgs()) and not v_it then return null; end if;
  select * into s from alum.settings where org_id = p_org;
  sb := alum._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  select x.status into v_mstatus from alum.member x where x.org_id = p_org and x.user_id = auth.uid() limit 1;
  return jsonb_build_object(
    'role', alum.role(p_org), 'roles', to_jsonb(alum.my_roles(p_org)), 'set_up', s.org_id is not null, 'join_code', s.join_code,
    'is_staff', alum.is_staff(p_org), 'is_office', alum.is_office(p_org), 'it', v_it,
    'member_id', alum.my_member(p_org), 'member_status', v_mstatus,
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.display_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0)),
    'billing', jsonb_build_object('status', sb.status, 'writable', alum.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', alum.is_platform_owner()));
end $$;

-- ------------------------------------------------------------ 4. settings
-- API keys and webhooks: the office admin (and owner), or the IT coordinator
create or replace function alum._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(alum.has_role(p_org, 'office_admin'), false) or coalesce(alum.it_config(p_org), false)) then
    raise exception 'Only the office can %', p_what; end if;
end $$;
revoke all on function alum._api_head(uuid, text) from public, anon, authenticated;

-- recent webhook deliveries without their payload (the payload carries alumni data)
create or replace function alum.webhook_deliveries(p_org uuid, p_limit int default 25)
returns table(id bigint, endpoint_id bigint, event text, status text, attempts int, http_status int, last_error text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.id, d.endpoint_id, d.event::text, d.status::text, d.attempts::int, d.http_status::int, d.last_error::text, d.created_at
    from alum.webhook_delivery d
   where d.org_id = p_org and (alum.has_role(p_org, 'office_admin') or alum.it_config(p_org))
   order by d.id desc limit least(greatest(coalesce(p_limit, 25), 1), 200)
$$;
revoke all on function alum.webhook_deliveries(uuid, int) from public, anon;
grant execute on function alum.webhook_deliveries(uuid, int) to authenticated, service_role;

-- the network's name and colour (never the tax details on the same row)
create or replace function alum.it_brand_save(p_org uuid, p_name text, p_colour text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not (alum.has_role(p_org, 'office_admin') or alum.it_config(p_org)) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then return jsonb_build_object('error', 'Enter the name to show (up to 120 letters).'); end if;
  if coalesce(p_colour, '') !~ '^#[0-9a-fA-F]{6}$' then return jsonb_build_object('error', 'Choose a colour.'); end if;
  update alum.settings set brand_name = btrim(p_name), colour = p_colour where org_id = p_org;
  if not found then return jsonb_build_object('error', 'The alumni network has not been set up yet.'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function alum.it_brand_save(uuid, text, text) from public, anon;
grant execute on function alum.it_brand_save(uuid, text, text) to authenticated, service_role;

-- read: API keys, their use, webhook addresses, connected calendars (provider and account, never the secret)
do $do$
declare t text;
begin
  foreach t in array array['api_key', 'api_key_use', 'webhook_endpoint', 'meeting_conn'] loop
    execute format('drop policy if exists %I on alum.%I', t || '_it_read', t);
    execute format('create policy %I on alum.%I for select to authenticated using (alum.it_config(org_id))', t || '_it_read', t);
  end loop;
end $do$;

notify pgrst, 'reload schema';
commit;
