-- 0299: Eternity HR side of named devices (needs 0298, the shared core.device tables).
--   * hr.access_event.device     the device's name on every log entry (hr.log_event reads the x-campustwin-device header the
--                                app sends: SHA-256 of the device cookie; only the actor's own device rows are looked up)
--   * hr.device_admin_check      HR Head / owner may see and sign out the devices of a person's login (logged)
--   * hr.device_new_notice       in-app notice to the login and the HR Heads / owners when a login signs in from a new device
begin;

alter table hr.access_event add column if not exists device text;

create or replace function hr.log_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text,
                                        p_label text, p_diff jsonb default null, p_detail jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_actor uuid := auth.uid(); v_name text; v_key text; v_dev text;
begin
  if p_org is null or not exists (select 1 from core.organisation o where o.id = p_org) then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  if v_actor is not null then
    select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) into v_name from auth.users u where u.id = v_actor;
    v_key := h ->> 'x-campustwin-device';
    if v_key ~ '^[0-9a-f]{64}$' then
      select coalesce(d.name, 'Unnamed device') into v_dev from core.device d where d.user_id = v_actor and d.device_key_hash = v_key;
    end if;
  end if;
  insert into hr.access_event (org_id, actor_id, actor_name, kind, action, entity, entity_id, label, diff, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, p_kind, p_action, p_entity, p_entity_id, left(p_label, 160), p_diff, p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, hr.ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

-- HR Head or owner, for one person's login. p_action null = just looking (not logged); 'device_signout' = logged.
create or replace function hr.device_admin_check(p_employee bigint, p_action text default null, p_device text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e hr.employee;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not (hr.has_role(e.org_id, 'hr_head') or hr.has_role(e.org_id, 'owner')) then
    raise exception 'You cannot do this';
  end if;
  if e.user_id is null then raise exception 'This person has no login yet.'; end if;
  if exists (select 1 from hr.employee x where x.user_id = e.user_id and x.org_id <> e.org_id)
     or exists (select 1 from core.membership m where m.user_id = e.user_id and m.org_id <> e.org_id)
     or exists (select 1 from public.person_membership p where p.user_id = e.user_id) then
    raise exception 'This login is also used outside this organisation. The person must manage it themselves.';
  end if;
  if p_action is not null then
    perform hr.log_event(e.org_id, 'change', left(p_action, 40), 'device', e.id::text, e.code || ' ' || e.full_name, null,
                         case when p_device is not null then jsonb_build_object('device', left(p_device, 60)) end);
  end if;
  return e.user_id;
end $$;
revoke all on function hr.device_admin_check(bigint, text, text) from public, anon;
grant execute on function hr.device_admin_check(bigint, text, text) to authenticated;

-- Once a device has been named. Nothing is raised for a login's very first device. In app only (no email, no WhatsApp).
create or replace function hr.device_new_notice(p_user uuid, p_device uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_who text;
begin
  if not exists (select 1 from core.device d where d.user_id = p_user and d.id <> p_device) then return; end if;
  for r in select distinct e.org_id, e.full_name from hr.employee e where e.user_id = p_user loop
    v_who := r.full_name;
    insert into hr.notification (org_id, user_id, kind, title, body, link, dedupe_key)
    values (r.org_id, p_user, 'new_device', 'New computer signed in to your login',
            'Named "' || left(p_name, 60) || '". If this was not you, sign out that device under My devices.', '/devices', 'dev:' || p_device)
    on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null do nothing;
    insert into hr.notification (org_id, user_id, kind, title, body, link, dedupe_key)
    select r.org_id, t.u, 'new_device', left(v_who, 100) || ' signed in from a new computer',
           'Named "' || left(p_name, 60) || '". See it on their record under Sign-in help.', '/notifications', 'dev:' || p_device
    from (select g.user_id as u from hr.role_grant g where g.org_id = r.org_id and g.role = 'hr_head'
          union select m.user_id from core.membership m where m.org_id = r.org_id and m.role = 'owner' and m.status = 'active') t
    where t.u <> p_user
    on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null do nothing;
  end loop;
end $$;
revoke all on function hr.device_new_notice(uuid, uuid, text) from public, anon, authenticated;
grant execute on function hr.device_new_notice(uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
