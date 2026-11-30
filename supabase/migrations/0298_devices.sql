-- 0298: named devices (shared by CampusTwin, Eternity HR and every other Eternity product).
--
-- Every browser or computer that signs in gets a device record the first time: a random key in a long-lived httpOnly
-- cookie (ct_dev, on .campustwin.org), plus IP, browser, OS and city. A person can name a device ("Registrar desk"),
-- see and rename theirs, and sign one (or all the others) out. An access-log row carries the device's name and IP.
--
--   core.device          one row per (login, browser): name, browser, os, last_ip, last_city, first_seen, last_seen, revoked_at
--   core.device_session  which Supabase session belongs to which device (the row dies with the session), so a device
--                        can be signed out by deleting exactly its sessions
--   core.device_signin   sign-in history (device, time, ip, city); rows older than 90 days are purged every night
--
-- HOW TO USE FROM ANOTHER APP (HR, Finance, Desk, Alumni). The tables live in core and are reached with the service
-- role only (core is not exposed to browsers; row security is on and nobody else has a grant). The app, on the server:
--   1. Reads the cookie "ct_dev" (name it exactly so; set it httpOnly, secure, sameSite lax, domain .campustwin.org,
--      5 years, value = 32 random bytes in base64url). If it is missing, make one and set it.
--   2. key_hash = lowercase hex SHA-256 of the cookie value (UTF-8). The raw value is never sent to the database.
--   3. After sign-in (once per Supabase session; remember it, e.g. in a signed cookie bound to the session id), call
--        core.device_register(p_user, p_key_hash, p_session, p_ip, p_ua, p_browser, p_os, p_city, p_region)
--      -> {device_id, name, is_new, prompted}.  p_session is the "session_id" claim of the access token, p_ip the
--      cf-connecting-ip header, p_city / p_region the cf-ipcity / cf-region headers. If name is null and prompted is
--      false, show "New device - name this computer" (core.device_rename to save, core.device_skip to skip).
--   4. "My devices": core.device_list(p_user, p_key_hash) -> json array (this = true for the current browser),
--      core.device_rename(p_user, p_device, p_name), core.device_revoke(p_user, p_device),
--      core.device_revoke_others(p_user, p_keep_key_hash). Revoking deletes the device's auth.sessions (their access
--      token still works until it expires, at most an hour).
--   5. Admin views check the caller's role in the app and then call device_list(p_user) for the person concerned.
--   6. To put the device on your own audit rows: core.device_name(p_user, p_key_hash) -> text (null if unknown).
-- Every function is security definer, executable by service_role only.
begin;

create table if not exists core.device (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  device_key_hash text not null,
  name            text check (name is null or char_length(name) between 1 and 60),
  prompted        boolean not null default false,    -- asked to name it (named, or skipped)
  user_agent      text,
  browser         text,
  os              text,
  last_ip         inet,
  last_city       text,
  last_region     text,
  first_seen      timestamptz not null default now(),
  last_seen       timestamptz not null default now(),
  revoked_at      timestamptz,
  unique (user_id, device_key_hash)
);
create index if not exists device_user on core.device (user_id, last_seen desc);
alter table core.device enable row level security;
revoke all on core.device from anon, authenticated;
grant all on core.device to service_role;
-- a login reads only its own devices (core is not exposed; this keeps it true if it ever is)
drop policy if exists device_own on core.device;
create policy device_own on core.device for select to authenticated using (user_id = auth.uid());

create table if not exists core.device_session (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  device_id  uuid not null references core.device(id) on delete cascade
);
create index if not exists device_session_device on core.device_session (device_id);
alter table core.device_session enable row level security;
revoke all on core.device_session from anon, authenticated;
grant all on core.device_session to service_role;

create table if not exists core.device_signin (
  id        bigserial primary key,
  device_id uuid not null references core.device(id) on delete cascade,
  at        timestamptz not null default now(),
  ip        inet,
  city      text
);
create index if not exists device_signin_at on core.device_signin (at);
create index if not exists device_signin_device on core.device_signin (device_id, at desc);
alter table core.device_signin enable row level security;
revoke all on core.device_signin from anon, authenticated;
grant all on core.device_signin to service_role;
grant usage, select on sequence core.device_signin_id_seq to service_role;

-- ------------------------------------------------------------ functions (service_role)
create or replace function core.device_register(p_user uuid, p_key_hash text, p_session uuid, p_ip text, p_ua text,
                                                p_browser text, p_os text, p_city text, p_region text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ip inet; v_id uuid; v_name text; v_prompted boolean; v_new boolean; v_linked int;
begin
  if p_user is null or p_key_hash !~ '^[0-9a-f]{64}$' then raise exception 'Bad device'; end if;
  v_ip := case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end;
  insert into core.device as d (user_id, device_key_hash, user_agent, browser, os, last_ip, last_city, last_region)
  values (p_user, p_key_hash, left(p_ua, 300), left(p_browser, 60), left(p_os, 60), v_ip, left(p_city, 80), left(p_region, 80))
  on conflict (user_id, device_key_hash) do update set
    last_seen = now(), last_ip = coalesce(excluded.last_ip, d.last_ip), user_agent = coalesce(excluded.user_agent, d.user_agent),
    browser = coalesce(excluded.browser, d.browser), os = coalesce(excluded.os, d.os),
    last_city = coalesce(excluded.last_city, d.last_city), last_region = coalesce(excluded.last_region, d.last_region), revoked_at = null
  returning d.id, d.name, d.prompted, (xmax = 0) into v_id, v_name, v_prompted, v_new;
  if p_session is not null then
    insert into core.device_session (session_id, device_id) select s.id, v_id from auth.sessions s where s.id = p_session and s.user_id = p_user
    on conflict (session_id) do nothing;
    get diagnostics v_linked = row_count;
    if v_linked > 0 then insert into core.device_signin (device_id, ip, city) values (v_id, v_ip, left(p_city, 80)); end if;
  end if;
  return jsonb_build_object('device_id', v_id, 'name', v_name, 'is_new', v_new, 'prompted', v_prompted);
end $$;

create or replace function core.device_list(p_user uuid, p_this text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'name', d.name, 'browser', d.browser, 'os', d.os, 'ip', host(d.last_ip), 'city', d.last_city, 'region', d.last_region,
    'first_seen', d.first_seen, 'last_seen', d.last_seen, 'this', (p_this is not null and d.device_key_hash = p_this),
    'signed_in', (select count(*) from core.device_session s where s.device_id = d.id)) order by d.last_seen desc), '[]'::jsonb)
  from core.device d where d.user_id = p_user;
$$;

create or replace function core.device_rename(p_user uuid, p_device uuid, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_n text := btrim(coalesce(p_name, ''));
begin
  if char_length(v_n) not between 1 and 60 then return false; end if;
  update core.device set name = v_n, prompted = true where id = p_device and user_id = p_user;
  return found;
end $$;

create or replace function core.device_skip(p_user uuid, p_key_hash text) returns void
language sql security definer set search_path = '' as $$
  update core.device set prompted = true where user_id = p_user and device_key_hash = p_key_hash;
$$;

create or replace function core.device_name(p_user uuid, p_key_hash text) returns text
language sql stable security definer set search_path = '' as $$
  select d.name from core.device d where d.user_id = p_user and d.device_key_hash = p_key_hash;
$$;

-- Sign a device out: its sessions are deleted (the refresh token dies with them). Returns how many.
create or replace function core.device_revoke(p_user uuid, p_device uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not exists (select 1 from core.device where id = p_device and user_id = p_user) then return 0; end if;
  delete from auth.sessions where id in (select session_id from core.device_session where device_id = p_device) and user_id = p_user;
  get diagnostics n = row_count;
  update core.device set revoked_at = now() where id = p_device;
  return n;
end $$;

create or replace function core.device_revoke_others(p_user uuid, p_keep_key_hash text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from auth.sessions where user_id = p_user and id in (
    select s.session_id from core.device_session s join core.device d on d.id = s.device_id
     where d.user_id = p_user and d.device_key_hash <> coalesce(p_keep_key_hash, ''));
  get diagnostics n = row_count;
  update core.device set revoked_at = now() where user_id = p_user and device_key_hash <> coalesce(p_keep_key_hash, '');
  return n;
end $$;

-- sign-in history older than 90 days, and devices not seen for 180 days with nobody signed in
create or replace function core.device_purge() returns int
language plpgsql security definer set search_path = '' as $$
declare a int; b int;
begin
  delete from core.device_signin where at < now() - interval '90 days';
  get diagnostics a = row_count;
  delete from core.device d where d.last_seen < now() - interval '180 days' and not exists (select 1 from core.device_session s where s.device_id = d.id);
  get diagnostics b = row_count;
  return a + b;
end $$;

revoke all on function core.device_register(uuid, text, uuid, text, text, text, text, text, text), core.device_list(uuid, text),
  core.device_rename(uuid, uuid, text), core.device_skip(uuid, text), core.device_name(uuid, text), core.device_revoke(uuid, uuid),
  core.device_revoke_others(uuid, text), core.device_purge() from public, anon, authenticated;
grant execute on function core.device_register(uuid, text, uuid, text, text, text, text, text, text), core.device_list(uuid, text),
  core.device_rename(uuid, uuid, text), core.device_skip(uuid, text), core.device_name(uuid, text), core.device_revoke(uuid, uuid),
  core.device_revoke_others(uuid, text), core.device_purge() to service_role;

do $$ begin perform cron.unschedule('device-purge'); exception when others then null; end $$;
select cron.schedule('device-purge', '50 2 * * *', $$select core.device_purge();$$);

-- ------------------------------------------------------------ CampusTwin access log: the device's name on every entry
alter table public.access_event add column if not exists device text;

-- Rows written for a signed-in person (changes, exports, views...) take the device from the request: the app sends the
-- SHA-256 of the device cookie in the x-campustwin-device header of every data call. Sign-in rows pass it explicitly.
create or replace function app.access_event_device() returns trigger
language plpgsql security definer set search_path = '' as $$
declare h jsonb; k text; v_found boolean;
begin
  if new.device is null and new.actor_id is not null then
    begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
    k := h ->> 'x-campustwin-device';
    if k ~ '^[0-9a-f]{64}$' then
      select true, coalesce(d.name, 'Unnamed device') into v_found, new.device from core.device d where d.user_id = new.actor_id and d.device_key_hash = k;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists access_event_device on public.access_event;
create trigger access_event_device before insert on public.access_event for each row execute function app.access_event_device();

drop function if exists public.access_log_sign_in(text, uuid, text, boolean, text, text, text, text, text, text);
create or replace function public.access_log_sign_in(p_slug text, p_user uuid, p_email text, p_ok boolean, p_reason text,
                                                     p_ip text, p_ua text, p_country text, p_provider text, p_kind text default null, p_device text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_uni bigint; v_name text; v_role text; v_n int; v_ip inet; v_kind text;
begin
  v_kind := coalesce(p_kind, case when p_ok then 'sign_in' else 'sign_in_failed' end);
  if v_kind not in ('sign_in', 'sign_in_failed', 'sign_out') then return; end if;
  if p_user is not null then
    select coalesce(p.active_campus_id, p.school_id), p.full_name, p.role::text into v_school, v_name, v_role from public.profile p where p.id = p_user;
  end if;
  if v_school is null and p_slug is not null then select s.id into v_school from public.school s where s.slug = lower(p_slug); end if;
  if v_school is null then return; end if;
  select s.university_id into v_uni from public.school s where s.id = v_school;
  v_ip := case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end;
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, entity, label, email, ip, ua, country, ok, detail, device)
  values (v_school, v_uni, p_user, coalesce(v_name, nullif(lower(p_email), '')), v_role, v_kind, 'Sign-in',
          case v_kind when 'sign_in' then 'Signed in with ' || coalesce(p_provider, 'Google') when 'sign_out' then 'Signed out'
               else 'Sign-in refused: ' || coalesce(p_reason, 'failed') end,
          nullif(lower(left(p_email, 200)), ''), v_ip, app.access_ua_family(p_ua), left(p_country, 2), v_kind <> 'sign_in_failed',
          case when p_reason is not null then jsonb_build_object('reason', left(p_reason, 80)) end, left(p_device, 60));
  -- 5 failures in an hour for one email or one IP alert the heads (once)
  if v_kind = 'sign_in_failed' then
    select count(*) into v_n from public.access_event e
     where e.school_id = v_school and e.kind = 'sign_in_failed' and e.at > now() - interval '1 hour'
       and ((p_email is not null and e.email = lower(p_email)) or (v_ip is not null and e.ip = v_ip));
    if v_n = 5 then
      perform app.access_alert(v_school, 'failed_sign_in:' || coalesce(lower(p_email), host(v_ip)) || ':' || to_char(now(), 'YYYYMMDDHH24'),
        'Repeated failed sign-ins', '5 sign-ins failed in the last hour for ' || coalesce(lower(p_email), 'one device (' || host(v_ip) || ')') || '.');
    end if;
  end if;
end $$;
revoke all on function public.access_log_sign_in(text, uuid, text, boolean, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.access_log_sign_in(text, uuid, text, boolean, text, text, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
