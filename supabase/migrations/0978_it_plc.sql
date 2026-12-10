-- =============================================================================
-- 0978: the institution's IT coordinator in Eternity Placement (owner, 10 Dec 2026). "Settings and fixes, never data."
-- Builds on 0970 (core.is_it_coordinator_org, core.it_protected_user).
--
-- 1. plc.it_config(org): the signed-in person is the IT coordinator of this organisation's institution account and the
--    organisation has Placement. Not a role: plc.role / has_role / my_orgs are unchanged, so students, drives,
--    applications, offers, salaries, recruiters and reports still refuse a coordinator with no Placement role.
-- 2. Roles: grant_role / revoke_role also let the coordinator give and remove coordinator, faculty coordinator and viewer.
--    Never TPO head (the head role), never for themselves or a protected login. list_roles answers the coordinator.
-- 3. Shell: my_org_list includes the organisations where the person is coordinator; my_context answers with role null,
--    no roles and it = true.
-- 4. Settings: API keys and webhooks (plc._api_head) and webhook deliveries without their payload
--    (plc.webhook_deliveries); the institution settings (name, colour, campuses, departments, contact: save_settings);
--    email sender name and reply-to (mail_setting_save).
--    Left closed on purpose: recruiter visibility and student settings (who sees what of students), policies, calendar
--    feeds (they carry drive data), imports.
-- Self-test: scripts/test-0978.sql. Idempotent.
-- =============================================================================
begin;

create or replace function plc.it_config(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and coalesce(plc.subscribed(p_org), false) and coalesce(core.is_it_coordinator_org(p_org), false)
$$;
revoke all on function plc.it_config(uuid) from public, anon;
grant execute on function plc.it_config(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ 2. roles (rebased on the live definitions, 10 Dec)
create or replace function plc.grant_role(p_org uuid, p_email text, p_role text, p_scope jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_scope jsonb := coalesce(p_scope, '{}'::jsonb); k text; v_it boolean := false;
begin
  if p_role not in ('tpo_head', 'coordinator', 'faculty_coordinator', 'viewer') then raise exception 'Unknown role'; end if;
  if not (plc.has_role(p_org, 'owner') or (plc.has_role(p_org, 'tpo_head') and p_role <> 'tpo_head')) then
    if not plc.it_config(p_org) then
      raise exception 'Only the account owner can make a TPO head; TPO heads give the other roles';
    end if;
    if p_role = 'tpo_head' then raise exception 'The IT coordinator can''t make a TPO head. The account owner does'; end if;
    v_it := true;
  end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if jsonb_typeof(v_scope) <> 'object' then raise exception 'Scope must be an object'; end if;
  for k in select jsonb_object_keys(v_scope) loop
    if k not in ('programmes', 'campuses', 'companies', 'departments') or jsonb_typeof(v_scope -> k) <> 'array' then raise exception 'Unknown scope'; end if;
  end loop;
  if p_role = 'coordinator' then v_scope := v_scope - 'departments';
  elsif p_role = 'faculty_coordinator' then
    v_scope := v_scope - 'campuses' - 'companies';
    if coalesce(jsonb_array_length(v_scope -> 'departments'), 0) + coalesce(jsonb_array_length(v_scope -> 'programmes'), 0) = 0 then
      raise exception 'Choose at least one department or programme for a faculty coordinator';
    end if;
  else v_scope := '{}'::jsonb;
  end if;
  -- a login whose email is not proven is never linked by email (suite C1), except in the one institution its set-password link came from
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email))
     and (not core.login_unproven(u.raw_app_meta_data) or exists (select 1 from plc.pw_link_bind b where b.user_id = u.id and b.org_id = p_org));
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  if v_it and core.it_protected_user(p_org, v_user) then
    raise exception 'The IT coordinator can''t change the roles of the head, the main admin, owner logins, other IT coordinators or themselves';
  end if;
  if exists (select 1 from plc.student s where s.org_id = p_org and s.user_id = v_user) then raise exception 'This login is a student here; use a different login for the office'; end if;
  if exists (select 1 from plc.recruiter_user r where r.org_id = p_org and r.user_id = v_user and r.active) then raise exception 'This login is a recruiter here; use a different login for the office'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'placement') on conflict do nothing;
  insert into plc.role_grant (org_id, user_id, role, scope, granted_by) values (p_org, v_user, p_role, v_scope, auth.uid())
  on conflict (org_id, user_id, role) do update set scope = excluded.scope;
end $$;

create or replace function plc.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (plc.has_role(p_org, 'owner') or (plc.has_role(p_org, 'tpo_head') and p_role <> 'tpo_head')) then
    if not plc.it_config(p_org) then
      raise exception 'Only the account owner can remove a TPO head; TPO heads remove the other roles';
    end if;
    if p_role not in ('coordinator', 'faculty_coordinator', 'viewer') then raise exception 'The IT coordinator can''t remove a TPO head. The account owner does'; end if;
    if core.it_protected_user(p_org, p_user) then
      raise exception 'The IT coordinator can''t change the roles of the head, the main admin, owner logins, other IT coordinators or themselves';
    end if;
  end if;
  if p_role = 'tpo_head'
     and not exists (select 1 from plc.role_grant g where g.org_id = p_org and g.role = 'tpo_head' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user) then
    raise exception 'Keep at least one TPO head';
  end if;
  delete from plc.role_grant where org_id = p_org and user_id = p_user and role = p_role;
end $$;

-- ------------------------------------------------------------ small patches of live functions (anchor counted)
do $do$
declare r record; v text; n int;
begin
  for r in select * from (values
      ('plc.list_roles(uuid)',                    'plc.has_role(p_org, ''tpo_head'')', '(plc.has_role(p_org, ''tpo_head'') or plc.it_config(p_org))', 2),
      ('plc.mail_setting_save(uuid,text,text)',   'plc.has_role(p_org, ''tpo_head'')', '(plc.has_role(p_org, ''tpo_head'') or plc.it_config(p_org))', 1),
      ('plc.save_settings(uuid,jsonb)',           'plc.has_role(p_org, ''tpo_head'')', '(plc.has_role(p_org, ''tpo_head'') or plc.it_config(p_org))', 1)
    ) x(fn, anchor, repl, want) loop
    v := pg_get_functiondef(r.fn::regprocedure);
    if position('plc.it_config(p_org)' in v) > 0 then continue; end if;
    n := (length(v) - length(replace(v, r.anchor, ''))) / length(r.anchor);
    if n <> r.want then raise exception 'patch anchor for % found % times (wanted %)', r.fn, n, r.want; end if;
    execute replace(v, r.anchor, r.repl);
  end loop;
end $do$;

-- ------------------------------------------------------------ 3. the shell
create or replace function plc.my_org_list() returns table(id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(st.brand_name, st.display_name, o.name)::text
  from (select m.id from plc.my_orgs() m(id)
        union
        select x.id from core.organisation x
         where x.status = 'active' and x.account_id in (select core.it_accounts()) and plc.subscribed(x.id)) m
  join core.organisation o on o.id = m.id left join plc.settings st on st.org_id = o.id
  order by 2
$$;

create or replace function plc.my_context(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s plc.settings; sb core.subscription; v_pl core.plan; v_roles text[]; v_stu bigint; v_rec bigint; v_it boolean := plc.it_config(p_org);
begin
  if p_org is null or (p_org not in (select plc.my_orgs()) and not v_it) then return null; end if;
  select * into s from plc.settings where org_id = p_org;
  sb := plc._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  v_roles := plc.my_roles(p_org);
  v_stu := plc.my_student(p_org);
  v_rec := plc.my_recruiter(p_org);
  return jsonb_build_object(
    'role', plc.role(p_org), 'roles', to_jsonb(v_roles), 'set_up', s.org_id is not null, 'it', v_it,
    'student_id', v_stu, 'recruiter_id', v_rec,
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.display_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0),
                                'kind', s.org_kind),
    'campuses', to_jsonb(coalesce(s.campuses, '{}')), 'departments', to_jsonb(coalesce(s.departments, '{}')),
    'billing', jsonb_build_object('status', sb.status, 'writable', plc.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', plc.is_platform_owner()));
end $$;

-- ------------------------------------------------------------ 4. settings
create or replace function plc._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(plc.has_role(p_org, 'tpo_head'), false) or coalesce(plc.it_config(p_org), false)) then
    raise exception 'Only the TPO head can %', p_what using errcode = '42501'; end if;
end $$;
revoke all on function plc._api_head(uuid, text) from public, anon, authenticated;

-- recent webhook deliveries without their payload (the payload carries student and drive data)
create or replace function plc.webhook_deliveries(p_org uuid, p_limit int default 30)
returns table(id bigint, endpoint_id bigint, event text, status text, attempts int, http_status int, last_error text,
              created_at timestamptz, delivered_at timestamptz, next_attempt_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.id, d.endpoint_id, d.event, d.status, d.attempts, d.http_status, d.last_error, d.created_at, d.delivered_at, d.next_attempt_at
    from plc.webhook_delivery d
   where d.org_id = p_org and (plc.has_role(p_org, 'tpo_head') or plc.it_config(p_org))
   order by d.id desc limit least(greatest(coalesce(p_limit, 30), 1), 200)
$$;
revoke all on function plc.webhook_deliveries(uuid, int) from public, anon;
grant execute on function plc.webhook_deliveries(uuid, int) to authenticated, service_role;

-- read: API keys, their use, webhook addresses, email sender, the institution settings row
do $do$
declare t text;
begin
  foreach t in array array['api_key', 'api_key_use', 'webhook_endpoint', 'mail_setting', 'settings'] loop
    execute format('drop policy if exists %I on plc.%I', t || '_it_read', t);
    execute format('create policy %I on plc.%I for select to authenticated using (plc.it_config(org_id))', t || '_it_read', t);
  end loop;
end $do$;

notify pgrst, 'reload schema';
commit;
