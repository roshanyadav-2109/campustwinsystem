-- =============================================================================
-- 0986: Eternity Operations, "registered tablet + photo tile + PIN" sign-in, for staff who have no email
-- (security guards, mess counter staff, hostel desk staff, bus conductors). Owner approved 12 Dec 2026.
--
-- HOW IT WORKS
--   1. The office (or an area head) adds a device in Operations (name, kind gate | mess | hostel_desk | transport, unit) and gets a
--      one-time 6-digit code, valid 10 minutes. On the tablet (ops.campustwin.org/device) the code is typed once; the tablet gets a long
--      random device key (the database keeps only its SHA-256). Revoke kills it at once; re-enrol gives a new code and kills the old key.
--   2. Each staff member who holds an Operations unit role may be switched on for tablet sign-in: a hidden Supabase login
--      (<uuid>@device.campustwin.invalid, random unusable password, app_metadata.device_identity = true) with NO profile and NO membership,
--      so it can never become a real CampusTwin login and never collides with a real login later. A 4-digit PIN (hashed with bcrypt,
--      trivial PINs refused, 5 wrong tries lock it until the office resets it, optional expiry) is set by the office.
--   3. On the tablet the guard taps their photo tile and the 4-digit pad. The Operations server checks (service role only:
--      ops_dev_signin), mints a short session for the hidden login and records it in ops_device_session. The database ties that
--      session to ONE device, ONE person and the device's unit and kind:
--        app.device_scope()            jsonb {device_id, name, kind, unit_id, staff_id, school_id, idle, session_id} or null
--        a device login WITHOUT an active scope (ended, idle, revoked, other device) is treated like a pending second step: every
--        identity helper answers "nobody" (app.second_step_pending), so nothing opens.
--        app.my_staff_id / public.current_school_id answer the staff member and campus of the scope for such a login.
--        app.my_ops_unit_ids only returns the device's own kind and unit (a gate tablet sees gate units, never mess, hostel ...);
--        app.ops_head_areas = none, app.ops_admin = false, app.ops_roles = unit_staff / crew only.
--      Other products and non-Operations tables: a restrictive policy device_block on every table outside the Operations schema
--      (app.device_block_apply(), re-run it after adding tables; the self-test lists any table it missed).
--   4. Idle lock: the tablet locks after N minutes (default 5) and has an End shift button; a session also ends after 12 hours.
--   5. Audit: every enrol, revoke, code, sign-in, sign-out, wrong PIN, lock and PIN reset is written to ops.ops_audit
--      (action names device.*). The IT coordinator's Issues page shows tablets not used for 30 days and people locked out.
--   6. Setting "PIN on gate tablets": required (default) or not required (tapping the photo signs in; the tablet is the trust and the
--      action is still attributed to the person). Per institution (ops_device_setting) with an optional override on each device.
--
-- All new tables: row security on, restrictive tenant rule, no direct grants (everything through security-definer functions).
-- Self-test: scripts/test-0986.sql. Idempotent. Gate tracking on visitors and gate logs: 0987.
-- =============================================================================
begin;
set local statement_timeout = '300s';

-- ---------------------------------------------------------------- tables
create table if not exists public.ops_device_setting (
  school_id    bigint primary key references public.school(id) on delete cascade,
  pin_required boolean not null default true,
  updated_by   uuid,
  updated_at   timestamptz not null default now()
);

create table if not exists public.ops_device (
  id           uuid primary key default gen_random_uuid(),
  school_id    bigint not null references public.school(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  kind         text not null check (kind in ('gate', 'mess', 'hostel_desk', 'transport')),
  unit_id      bigint,
  idle_minutes int not null default 5 check (idle_minutes between 1 and 60),
  pin_required boolean,                       -- null = follow the institution's setting
  key_hash     text unique,                   -- SHA-256 (hex) of the tablet's device key; null = not set up or revoked
  enrol_hash   text,                          -- SHA-256 (hex) of the pending 6-digit code
  enrol_expires timestamptz,
  enrolled_at  timestamptz,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  fail_n       int not null default 0,        -- wrong PINs on this tablet in the current window
  fail_since   timestamptz,
  cool_until   timestamptz,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create unique index if not exists ops_device_name on public.ops_device (school_id, lower(name)) where revoked_at is null;
create index if not exists ops_device_school on public.ops_device (school_id);
create index if not exists ops_device_enrol on public.ops_device (enrol_hash) where enrol_hash is not null;

create table if not exists public.ops_device_staff (
  staff_id       bigint primary key references public.staff(id) on delete cascade,
  school_id      bigint not null references public.school(id) on delete cascade,
  user_id        uuid not null unique references auth.users(id) on delete cascade,
  enabled        boolean not null default false,
  pin_hash       text,
  pin_set_at     timestamptz,
  pin_months     int check (pin_months is null or pin_months between 1 and 36),
  pin_expires_at timestamptz,
  failed_count   int not null default 0,
  locked_at      timestamptz,
  last_signin_at timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists ops_device_staff_school on public.ops_device_staff (school_id);

create table if not exists public.ops_device_session (
  session_id   uuid primary key,
  school_id    bigint not null references public.school(id) on delete cascade,
  device_id    uuid not null references public.ops_device(id) on delete cascade,
  staff_id     bigint not null references public.staff(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '12 hours',
  ended_at     timestamptz,
  end_reason   text
);
create index if not exists ops_device_session_device on public.ops_device_session (device_id, started_at desc);
create index if not exists ops_device_session_staff on public.ops_device_session (staff_id, started_at desc);

do $r$
declare t text;
begin
  foreach t in array array['ops_device_setting', 'ops_device', 'ops_device_staff', 'ops_device_session'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $r$;

-- ---------------------------------------------------------------- scope helpers
-- The scope of this request: only for a device login with an active session on a live device and an enabled person.
create or replace function app.device_scope() returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare j jsonb := auth.jwt(); k text; memo text; v jsonb; sid uuid;
begin
  if j is null or coalesce(j -> 'app_metadata' ->> 'device_identity', '') <> 'true' then return null; end if;
  k := app.id_key(); memo := current_setting('app.m_dev', true);
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then return nullif(substr(memo, 34), '')::jsonb; end if;
  begin sid := nullif(j ->> 'session_id', '')::uuid; exception when others then sid := null; end;
  select jsonb_build_object('device_id', d.id, 'name', d.name, 'kind', d.kind, 'unit_id', d.unit_id, 'staff_id', s.staff_id,
                            'school_id', d.school_id, 'idle', d.idle_minutes, 'session_id', s.session_id)
    into v
    from public.ops_device_session s
    join public.ops_device d on d.id = s.device_id
    join public.ops_device_staff ds on ds.staff_id = s.staff_id and ds.user_id = s.user_id
   where s.session_id = sid and s.user_id = auth.uid() and s.ended_at is null and s.expires_at > now()
     and s.last_seen_at > now() - make_interval(mins => d.idle_minutes)
     and d.revoked_at is null and d.key_hash is not null and ds.enabled;
  perform set_config('app.m_dev', k || ':' || coalesce(v::text, ''), true);
  return v;
end $f$;
revoke all on function app.device_scope() from public;
grant execute on function app.device_scope() to anon, authenticated, service_role;

create or replace function app.is_device_user() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'device_identity', '') = 'true'
$$;
create or replace function app.not_device() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'device_identity', '') <> 'true'
$$;
revoke all on function app.is_device_user(), app.not_device() from public;
grant execute on function app.is_device_user(), app.not_device() to anon, authenticated, service_role;

create or replace function app._dev_kinds(p_kind text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_kind when 'gate' then array['gate'] when 'mess' then array['mess'] when 'hostel_desk' then array['hostel', 'block']
                     when 'transport' then array['route_group'] else array[]::text[] end
$$;
create or replace function app._dev_area(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case p_kind when 'gate' then 'gate' when 'mess' then 'mess' when 'hostel_desk' then 'hostel' when 'transport' then 'transport' end
$$;
revoke all on function app._dev_kinds(text), app._dev_area(text) from public, anon, authenticated;

-- does this person work in the device's unit (head or staff, today)?
create or replace function app._dev_fits(p_device uuid, p_staff bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ops_device d
      join ops.ops_unit_staff s on s.staff_id = p_staff and s.school_id = d.school_id and s.unit_role in ('head', 'staff')
           and s.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (s.ends_on is null or s.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
      join ops.ops_unit a on a.id = s.unit_id and a.active and a.kind = any(app._dev_kinds(d.kind))
     where d.id = p_device
       and (d.unit_id is null or a.id = d.unit_id or a.parent_id = d.unit_id
            or a.id = (select x.parent_id from ops.ops_unit x where x.id = d.unit_id)))
$$;
revoke all on function app._dev_fits(uuid, bigint) from public, anon, authenticated;

-- 4 digits, not all the same, not a run (1234, 4321, 2345 ...), not two repeated pairs (1212), not a few common ones
create or replace function app._dev_pin_ok(p_pin text) returns boolean
language sql immutable set search_path = '' as $$
  select p_pin ~ '^[0-9]{4}$'
     and p_pin !~ '^(.)\1{3}$'
     and p_pin not in ('0123', '1234', '2345', '3456', '4567', '5678', '6789', '3210', '4321', '5432', '6543', '7654', '8765', '9876',
                       '0123', '1230', '2580', '0852', '1357', '2468', '1379', '1004', '2000', '1122', '6969', '1010', '2020', '2222')
     and p_pin !~ '^(..)\1$'
$$;
revoke all on function app._dev_pin_ok(text) from public, anon, authenticated;

-- one audit row (service or definer side; the actor is the hidden login, the name is the person at the tablet)
create or replace function app._dev_audit(p_school bigint, p_device uuid, p_unit bigint, p_actor uuid, p_name text, p_action text,
                                          p_label text default null, p_detail jsonb default null, p_ip text default null, p_ua text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_area text;
begin
  select app._dev_area(d.kind) into v_area from public.ops_device d where d.id = p_device;
  insert into ops.ops_audit (school_id, actor_id, actor_name, area, unit_id, action, entity, entity_id, label, detail, ip, ua)
  values (p_school, p_actor, left(coalesce(p_name, 'Tablet'), 120), v_area, p_unit, left(p_action, 60), 'device', p_device::text, left(p_label, 160),
          p_detail, left(p_ip, 64), left(p_ua, 200));
end $$;
revoke all on function app._dev_audit(bigint, uuid, bigint, uuid, text, text, text, jsonb, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- patches of the live identity functions
create or replace function pg_temp.dev_patch(p_fn regprocedure, p_from text, p_to text, p_done text) returns void
language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn); n int;
begin
  if position(p_done in v) > 0 then return; end if;
  n := (length(v) - length(replace(v, p_from, ''))) / length(p_from);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_fn, n; end if;
  execute replace(v, p_from, p_to);
end $f$;

-- the live body is copied under a new name and the old name becomes a wrapper (row rules and policies keep calling the same function)
create or replace function pg_temp.dev_wrap(p_fn regprocedure, p_name text, p_base text) returns void
language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn);
begin
  if to_regprocedure(p_base) is not null then return; end if;
  v := regexp_replace(v, 'FUNCTION ' || replace(p_name, '.', '\.') || '\(', 'FUNCTION ' || split_part(p_base, '(', 1) || '(');
  execute v;
end $f$;

-- 1. a device login without an active scope is "pending": nothing opens
select pg_temp.dev_patch('app.second_step_pending()', '    when j is null then false
',
'    when j is null then false
    when j -> ''app_metadata'' ->> ''device_identity'' = ''true'' then app.device_scope() is null
', 'device_identity');
-- 2. who and where, for a device login
select pg_temp.dev_patch('app.my_staff_id()', 'select coalesce((select cm.staff_id from public.current_membership() cm),',
  'select coalesce((select (app.device_scope() ->> ''staff_id'')::bigint), (select cm.staff_id from public.current_membership() cm),', 'device_scope');
select pg_temp.dev_patch('public.current_school_id()', 'where p2.id = auth.uid())))',
  'where p2.id = auth.uid())), (select (app.device_scope() ->> ''school_id'')::bigint))', 'device_scope');

-- 3. Operations scope: only the device's own kind and unit; never a head, never an admin
select pg_temp.dev_wrap('app.my_ops_unit_ids(text)', 'app.my_ops_unit_ids', 'app._ops_unit_ids_base(text)');
create or replace function app.my_ops_unit_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case when x.d is null then x.b else (
    select coalesce(array_agg(u.id order by u.id), '{}') from ops.ops_unit u
     where u.id = any(x.b) and u.kind = any(app._dev_kinds(x.d ->> 'kind'))
       and ((x.d ->> 'unit_id') is null or u.id = (x.d ->> 'unit_id')::bigint or u.parent_id = (x.d ->> 'unit_id')::bigint)) end
  from (select app._ops_unit_ids_base(p_min) as b, app.device_scope() as d) x
$$;

select pg_temp.dev_wrap('app.ops_head_areas(boolean)', 'app.ops_head_areas', 'app._ops_head_areas_base(boolean)');
create or replace function app.ops_head_areas(p_write boolean default false) returns text[]
language sql stable security definer set search_path = '' as $$
  select case when app.device_scope() is not null then '{}'::text[] else app._ops_head_areas_base(p_write) end
$$;

select pg_temp.dev_wrap('app.ops_roles()', 'app.ops_roles', 'app._ops_roles_base()');
create or replace function app.ops_roles() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when app.device_scope() is null then app._ops_roles_base()
              else coalesce((select array_agg(r order by r) from unnest(app._ops_roles_base()) r where r in ('unit_staff', 'crew')), '{}') end
$$;

select pg_temp.dev_wrap('app.ops_admin()', 'app.ops_admin', 'app._ops_admin_base()');
create or replace function app.ops_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.device_scope() is null and coalesce(app._ops_admin_base(), false)
$$;
revoke all on function app._ops_unit_ids_base(text), app._ops_head_areas_base(boolean), app._ops_roles_base(), app._ops_admin_base() from public, anon;
grant execute on function app._ops_unit_ids_base(text), app._ops_head_areas_base(boolean), app._ops_roles_base(), app._ops_admin_base() to authenticated, service_role;

-- 4. actions of a tablet in the Operations audit carry the person's name
select pg_temp.dev_patch('app.ops_audit_write(text,bigint,text,text,text,text,jsonb)',
  'select p.full_name into v_name from public.profile p where p.id = auth.uid();',
  'select coalesce((select p.full_name from public.profile p where p.id = auth.uid()),
                  (select s.full_name || '' (tablet)'' from public.staff s where s.id = (app.device_scope() ->> ''staff_id'')::bigint)) into v_name;', 'tablet');

-- ---------------------------------------------------------------- blocks outside Operations
-- Every table outside the Operations schema (and outside the Operations tables of the public schema) that signed-in people can reach gets
-- a restrictive rule: a device login sees nothing there. Re-run after adding tables; scripts/test-0986.sql lists any table missed.
create or replace function app.device_block_apply() returns int
language plpgsql security definer set search_path = '' as $f$
declare r record; n int := 0;
begin
  for r in
    select n2.nspname s, c.relname t from pg_class c join pg_namespace n2 on n2.oid = c.relnamespace
     where c.relkind in ('r', 'p') and c.relrowsecurity and n2.nspname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'ops', 'extensions', 'vault', 'cron', 'realtime', 'net')
       and n2.nspname not like 'pg\_%' and n2.nspname not like '\_%' and n2.nspname not like 'supabase%' and n2.nspname not like 'graphql%'
       and not (n2.nspname = 'public' and c.relname like 'ops\_%')
       and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'insert')
            or has_table_privilege('authenticated', c.oid, 'update') or has_table_privilege('authenticated', c.oid, 'delete'))
       and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'device_block')
  loop
    execute format('create policy device_block on %I.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', r.s, r.t);
    n := n + 1;
  end loop;
  return n;
end $f$;
revoke all on function app.device_block_apply() from public, anon, authenticated;

select app.device_block_apply();

-- ---------------------------------------------------------------- settings and the device list (office, area heads)
create or replace function app._dev_can_manage(p_kind text default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.device_scope() is null and app.my_staff_id() is not null
     and (coalesce(app.ops_admin(), false)
          or (p_kind is null and cardinality(app.ops_head_areas(true)) > 0)
          or (p_kind is not null and (app._dev_area(p_kind) = any(app.ops_head_areas(true))
                                      or (p_kind = 'gate' and 'front_desk' = any(app.ops_head_areas(true))))))
$$;
revoke all on function app._dev_can_manage(text) from public, anon, authenticated;

create or replace function public.ops_device_setting_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app._dev_can_manage(null) then return null; end if;
  return jsonb_build_object('pin_required', coalesce((select s.pin_required from public.ops_device_setting s where s.school_id = public.current_school_id()), true));
end $$;

create or replace function public.ops_device_setting_set(p_pin_required boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the office or the Operations head can change this'; end if;
  insert into public.ops_device_setting (school_id, pin_required, updated_by) values (v_school, p_pin_required, auth.uid())
  on conflict (school_id) do update set pin_required = excluded.pin_required, updated_by = auth.uid(), updated_at = now();
  perform app.ops_audit_write('gate', null, 'device.setting', 'device_setting', v_school::text, 'PIN on tablets: ' || case when p_pin_required then 'required' else 'not required' end, null);
end $$;

create or replace function public.ops_device_save(p_id uuid, p_name text, p_kind text, p_unit bigint, p_idle int, p_pin_required boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_name text := btrim(coalesce(p_name, '')); v_id uuid := p_id; v_kind text;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 60 then raise exception 'Give the tablet a short name'; end if;
  if p_id is null then v_kind := p_kind; else select d.kind into v_kind from public.ops_device d where d.id = p_id and d.school_id = v_school; end if;
  if v_kind is null or v_kind not in ('gate', 'mess', 'hostel_desk', 'transport') then raise exception 'Choose where it is used'; end if;
  if not app._dev_can_manage(v_kind) then raise exception 'Only the office or the head of this area can set up tablets'; end if;
  if p_unit is not null and not exists (select 1 from ops.ops_unit u where u.id = p_unit and u.school_id = v_school and u.active and u.kind = any(app._dev_kinds(v_kind))) then
    raise exception 'That place does not fit this kind of tablet';
  end if;
  if coalesce(p_idle, 5) not between 1 and 60 then raise exception 'Lock time must be 1 to 60 minutes'; end if;
  begin
    if p_id is null then
      insert into public.ops_device (school_id, name, kind, unit_id, idle_minutes, pin_required)
      values (v_school, v_name, v_kind, p_unit, coalesce(p_idle, 5), p_pin_required) returning id into v_id;
    else
      update public.ops_device set name = v_name, unit_id = p_unit, idle_minutes = coalesce(p_idle, 5), pin_required = p_pin_required
       where id = p_id and school_id = v_school;
      if not found then raise exception 'Tablet not found'; end if;
    end if;
  exception when unique_violation then raise exception 'Another tablet has this name';
  end;
  perform app.ops_audit_write(app._dev_area(v_kind), p_unit, case when p_id is null then 'device.add' else 'device.edit' end, 'device', v_id::text, v_name, null);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- a fresh 6-digit code, valid 10 minutes. Also used to re-enrol: the old key stops working at once.
create or replace function public.ops_device_code(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.ops_device; v_code text; v_hash text; i int := 0; b bytea;
begin
  select * into d from public.ops_device x where x.id = p_id and x.school_id = public.current_school_id() for update;
  if not found then raise exception 'Tablet not found'; end if;
  if not app._dev_can_manage(d.kind) then raise exception 'Only the office or the head of this area can set up tablets'; end if;
  loop
    b := extensions.gen_random_bytes(4);
    v_code := lpad(((get_byte(b, 0)::bigint * 16777216 + get_byte(b, 1) * 65536 + get_byte(b, 2) * 256 + get_byte(b, 3)) % 1000000)::text, 6, '0');
    v_hash := encode(extensions.digest(v_code, 'sha256'), 'hex');
    exit when not exists (select 1 from public.ops_device y where y.enrol_hash = v_hash and y.enrol_expires > now());
    i := i + 1; exit when i > 20;
  end loop;
  update public.ops_device set enrol_hash = v_hash, enrol_expires = now() + interval '10 minutes', key_hash = null, revoked_at = null, fail_n = 0, cool_until = null
   where id = p_id;
  update public.ops_device_session set ended_at = now(), end_reason = 'tablet set up again' where device_id = p_id and ended_at is null;
  perform app.ops_audit_write(app._dev_area(d.kind), d.unit_id, 'device.code', 'device', p_id::text, d.name, jsonb_build_object('valid_minutes', 10));
  return jsonb_build_object('ok', true, 'code', v_code, 'expires_at', now() + interval '10 minutes');
end $$;

create or replace function public.ops_device_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.ops_device;
begin
  select * into d from public.ops_device x where x.id = p_id and x.school_id = public.current_school_id() for update;
  if not found then raise exception 'Tablet not found'; end if;
  if not app._dev_can_manage(d.kind) then raise exception 'Only the office or the head of this area can stop a tablet'; end if;
  update public.ops_device set revoked_at = now(), key_hash = null, enrol_hash = null, enrol_expires = null where id = p_id;
  update public.ops_device_session set ended_at = now(), end_reason = 'tablet stopped' where device_id = p_id and ended_at is null;
  perform app.ops_audit_write(app._dev_area(d.kind), d.unit_id, 'device.revoke', 'device', p_id::text, d.name, null);
end $$;

create or replace function public.ops_device_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app._dev_can_manage(null) then return jsonb_build_object('error', 'Only the office or an area head can see tablets.'); end if;
  return jsonb_build_object('ok', true,
    'pin_required', coalesce((select s.pin_required from public.ops_device_setting s where s.school_id = v_school), true),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'name', d.name, 'kind', d.kind, 'unit_id', d.unit_id, 'unit', u.name, 'idle', d.idle_minutes, 'pin_required', d.pin_required,
        'state', case when d.revoked_at is not null then 'stopped' when d.key_hash is not null then 'active'
                      when d.enrol_expires > now() then 'waiting' else 'new' end,
        'enrol_expires', d.enrol_expires, 'enrolled_at', d.enrolled_at, 'last_used_at', d.last_used_at,
        'now', (select st.full_name from public.ops_device_session s join public.staff st on st.id = s.staff_id
                 where s.device_id = d.id and s.ended_at is null and s.expires_at > now() and s.last_seen_at > now() - make_interval(mins => d.idle_minutes)
                 order by s.started_at desc limit 1))
      order by d.revoked_at is not null, d.name)
      from public.ops_device d left join ops.ops_unit u on u.id = d.unit_id where d.school_id = v_school), '[]'::jsonb));
end $$;

-- staff who work in a unit (and anyone already switched on), for the "who may use tablets" page
create or replace function public.ops_device_staff_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not app._dev_can_manage(null) then return jsonb_build_object('error', 'Only the office or an area head can see this.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('staff_id', st.id, 'name', st.full_name, 'code', st.employee_code, 'photo', case when st.photo_path ~ '^https://' then st.photo_path end,
        'units', (select string_agg(distinct u.name, ', ') from ops.ops_unit_staff s2 join ops.ops_unit u on u.id = s2.unit_id
                   where s2.staff_id = st.id and s2.school_id = v_school and s2.unit_role in ('head', 'staff') and s2.starts_on <= v_today and (s2.ends_on is null or s2.ends_on >= v_today)),
        'enabled', coalesce(ds.enabled, false), 'has_pin', ds.pin_hash is not null, 'locked', ds.locked_at is not null,
        'expired', ds.pin_expires_at is not null and ds.pin_expires_at < now(), 'pin_months', ds.pin_months,
        'has_login', exists (select 1 from public.profile p where p.staff_id = st.id) or exists (select 1 from public.person_membership m where m.staff_id = st.id),
        'user_id', ds.user_id, 'last_signin_at', ds.last_signin_at) order by st.full_name)
      from public.staff st left join public.ops_device_staff ds on ds.staff_id = st.id
     where st.school_id = v_school and st.left_on is null
       and (ds.enabled or exists (select 1 from ops.ops_unit_staff s where s.staff_id = st.id and s.school_id = v_school and s.unit_role in ('head', 'staff')
                                    and s.starts_on <= v_today and (s.ends_on is null or s.ends_on >= v_today)))), '[]'::jsonb));
end $$;

-- the hidden login of a person (if there is one), so the server knows whether to make it
create or replace function public.ops_device_staff_user(p_staff bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app._dev_can_manage(null) then return jsonb_build_object('error', 'Not allowed'); end if;
  if not exists (select 1 from public.staff s where s.id = p_staff and s.school_id = public.current_school_id()) then return jsonb_build_object('error', 'Person not found'); end if;
  return jsonb_build_object('ok', true, 'user_id', (select ds.user_id from public.ops_device_staff ds where ds.staff_id = p_staff),
    'name', (select s.full_name from public.staff s where s.id = p_staff));
end $$;

-- switch a person on or off and set or reset the PIN. p_user: the hidden login the server made (checked here).
create or replace function public.ops_device_staff_set(p_staff bigint, p_user uuid, p_enabled boolean, p_pin text default null, p_months int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_today date := (now() at time zone 'Asia/Kolkata')::date; ds public.ops_device_staff; v_name text;
begin
  if not app._dev_can_manage(null) then raise exception 'Only the office or an area head can do this'; end if;
  select s.full_name into v_name from public.staff s where s.id = p_staff and s.school_id = v_school and s.left_on is null;
  if v_name is null then raise exception 'Person not found'; end if;
  if p_enabled and not exists (select 1 from ops.ops_unit_staff s where s.staff_id = p_staff and s.school_id = v_school and s.unit_role in ('head', 'staff')
                                  and s.starts_on <= v_today and (s.ends_on is null or s.ends_on >= v_today)) then
    raise exception 'Give this person a place first (Units, then staff)';
  end if;
  if p_enabled and exists (select 1 from public.profile p where p.staff_id = p_staff) then
    raise exception 'This person already has their own login. They use that.';
  end if;
  if p_pin is not null and not app._dev_pin_ok(p_pin) then raise exception 'Choose 4 numbers that are not easy to guess (not 1234, 1111, 0000)'; end if;
  if p_months is not null and p_months not between 1 and 36 then raise exception 'PIN change time must be 1 to 36 months'; end if;
  select * into ds from public.ops_device_staff x where x.staff_id = p_staff;
  if not found then
    if p_user is null or not exists (select 1 from auth.users u where u.id = p_user and coalesce(u.raw_app_meta_data ->> 'device_identity', '') = 'true'
                                        and u.email like '%@device.campustwin.invalid')
       or exists (select 1 from public.ops_device_staff y where y.user_id = p_user) or exists (select 1 from public.profile p where p.id = p_user) then
      raise exception 'The tablet login could not be made. Try again.';
    end if;
    insert into public.ops_device_staff (staff_id, school_id, user_id, enabled) values (p_staff, v_school, p_user, false);
  elsif ds.school_id <> v_school then raise exception 'Person not found';
  end if;
  update public.ops_device_staff set enabled = p_enabled where staff_id = p_staff;
  if p_pin is not null then
    update public.ops_device_staff set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 11)), pin_set_at = now(),
           pin_months = p_months, pin_expires_at = case when p_months is null then null else now() + make_interval(months => p_months) end,
           failed_count = 0, locked_at = null
     where staff_id = p_staff;
  elsif p_months is not null then
    update public.ops_device_staff set pin_months = p_months, pin_expires_at = case when pin_set_at is null then null else pin_set_at + make_interval(months => p_months) end where staff_id = p_staff;
  end if;
  if not p_enabled then
    update public.ops_device_session set ended_at = now(), end_reason = 'switched off' where staff_id = p_staff and ended_at is null;
  end if;
  perform app.ops_audit_write('gate', null, case when p_pin is not null then 'device.pin_set' when p_enabled then 'device.person_on' else 'device.person_off' end,
                              'staff', p_staff::text, v_name, null);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- what a tablet itself may do (service role only: the Operations server)
-- Enrol: the code and the new key (its hash). One try = one code check; the server counts wrong tries per address.
create or replace function public.ops_dev_enrol(p_code text, p_key_hash text, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.ops_device; v_hash text;
begin
  if p_code !~ '^[0-9]{6}$' or p_key_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error', 'code'); end if;
  v_hash := encode(extensions.digest(p_code, 'sha256'), 'hex');
  select * into d from public.ops_device x where x.enrol_hash = v_hash and x.enrol_expires > now() and x.revoked_at is null for update;
  if not found then return jsonb_build_object('error', 'code'); end if;
  update public.ops_device set key_hash = p_key_hash, enrol_hash = null, enrol_expires = null, enrolled_at = now(), last_used_at = now() where id = d.id;
  perform app._dev_audit(d.school_id, d.id, d.unit_id, null, 'Tablet', 'device.enrol', d.name, null, p_ip, p_ua);
  return jsonb_build_object('ok', true, 'name', d.name);
end $$;

-- What the sign-in screen shows: the tablet, and the people (photo and first name) who may use it, most recent first.
create or replace function public.ops_dev_screen(p_key_hash text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d public.ops_device; v_pin boolean;
begin
  select * into d from public.ops_device x where x.key_hash = p_key_hash and x.revoked_at is null;
  if not found then return jsonb_build_object('error', 'device'); end if;
  v_pin := coalesce(d.pin_required, (select s.pin_required from public.ops_device_setting s where s.school_id = d.school_id), true);
  return jsonb_build_object('ok', true, 'device', jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind, 'idle', d.idle_minutes, 'pin_required', v_pin),
    'school', (select jsonb_build_object('name', coalesce(s.short_name, s.name), 'logo_url', s.logo_url, 'colour', s.primary_color) from public.school s where s.id = d.school_id),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'first', split_part(btrim(st.full_name), ' ', 1),
                 'photo', case when st.photo_path ~ '^https://' then st.photo_path end,
                 'ready', (not v_pin) or (ds.pin_hash is not null and ds.locked_at is null and (ds.pin_expires_at is null or ds.pin_expires_at > now())),
                 'locked', ds.locked_at is not null, 'expired', ds.pin_expires_at is not null and ds.pin_expires_at < now(), 'no_pin', v_pin and ds.pin_hash is null)
                 order by ds.last_signin_at desc nulls last, st.full_name)
       from public.ops_device_staff ds join public.staff st on st.id = ds.staff_id
      where ds.school_id = d.school_id and ds.enabled and st.left_on is null and app._dev_fits(d.id, ds.staff_id)), '[]'::jsonb));
end $$;

-- The check before a session is made. Wrong PINs: 5 lock the person until the office resets the PIN; 10 in 10 minutes on one tablet cool it for 5 minutes.
create or replace function public.ops_dev_signin(p_key_hash text, p_staff bigint, p_pin text, p_ip text, p_ua text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.ops_device; ds public.ops_device_staff; v_pin boolean; v_name text; v_ok boolean; v_left int;
begin
  select * into d from public.ops_device x where x.key_hash = p_key_hash and x.revoked_at is null for update;
  if not found then return jsonb_build_object('error', 'device'); end if;
  if d.cool_until is not null and d.cool_until > now() then return jsonb_build_object('error', 'wait', 'seconds', ceil(extract(epoch from d.cool_until - now()))::int); end if;
  select * into ds from public.ops_device_staff x where x.staff_id = p_staff and x.school_id = d.school_id and x.enabled for update;
  if not found or not app._dev_fits(d.id, p_staff) then return jsonb_build_object('error', 'person'); end if;
  select s.full_name into v_name from public.staff s where s.id = p_staff and s.left_on is null;
  if v_name is null then return jsonb_build_object('error', 'person'); end if;
  v_pin := coalesce(d.pin_required, (select s.pin_required from public.ops_device_setting s where s.school_id = d.school_id), true);
  if v_pin then
    if ds.locked_at is not null then return jsonb_build_object('error', 'locked'); end if;
    if ds.pin_hash is null then return jsonb_build_object('error', 'no_pin'); end if;
    if ds.pin_expires_at is not null and ds.pin_expires_at < now() then return jsonb_build_object('error', 'expired'); end if;
    v_ok := p_pin ~ '^[0-9]{4}$' and ds.pin_hash = extensions.crypt(p_pin, ds.pin_hash);
    if not v_ok then
      update public.ops_device_staff set failed_count = failed_count + 1, locked_at = case when failed_count + 1 >= 5 then now() else null end where staff_id = p_staff
        returning 5 - failed_count into v_left;
      update public.ops_device set fail_n = case when fail_since is null or fail_since < now() - interval '10 minutes' then 1 else fail_n + 1 end,
             fail_since = case when fail_since is null or fail_since < now() - interval '10 minutes' then now() else fail_since end where id = d.id;
      update public.ops_device set cool_until = now() + interval '5 minutes', fail_n = 0, fail_since = null where id = d.id and fail_n >= 10;
      perform app._dev_audit(d.school_id, d.id, d.unit_id, ds.user_id, v_name || ' (tablet)', 'device.pin_fail', d.name, jsonb_build_object('staff_id', p_staff), p_ip, p_ua);
      if v_left <= 0 then
        perform app._dev_audit(d.school_id, d.id, d.unit_id, ds.user_id, v_name || ' (tablet)', 'device.locked', d.name, jsonb_build_object('staff_id', p_staff), p_ip, p_ua);
        return jsonb_build_object('error', 'locked');
      end if;
      return jsonb_build_object('error', 'pin', 'left', v_left);
    end if;
    update public.ops_device_staff set failed_count = 0 where staff_id = p_staff;
  end if;
  return jsonb_build_object('ok', true, 'user_id', ds.user_id, 'staff_id', p_staff, 'name', v_name, 'device_id', d.id, 'idle', d.idle_minutes);
end $$;

-- A session was made for the hidden login: tie it to the tablet and the person. The previous person on this tablet is signed out.
create or replace function public.ops_dev_session_open(p_device uuid, p_staff bigint, p_user uuid, p_session uuid, p_ip text default null, p_ua text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.ops_device; ds public.ops_device_staff; v_name text;
begin
  select * into d from public.ops_device x where x.id = p_device and x.key_hash is not null and x.revoked_at is null for update;
  select * into ds from public.ops_device_staff x where x.staff_id = p_staff and x.user_id = p_user and x.enabled;
  if d.id is null or ds.staff_id is null or ds.school_id <> d.school_id or not app._dev_fits(d.id, p_staff) then return jsonb_build_object('error', 'person'); end if;
  update public.ops_device_session set ended_at = now(), end_reason = 'next person' where device_id = d.id and ended_at is null;
  insert into public.ops_device_session (session_id, school_id, device_id, staff_id, user_id) values (p_session, d.school_id, d.id, p_staff, p_user);
  update public.ops_device set last_used_at = now() where id = d.id;
  update public.ops_device_staff set last_signin_at = now() where staff_id = p_staff;
  select s.full_name into v_name from public.staff s where s.id = p_staff;
  perform app._dev_audit(d.school_id, d.id, d.unit_id, p_user, v_name || ' (tablet)', 'device.signin', d.name, jsonb_build_object('staff_id', p_staff), p_ip, p_ua);
  return jsonb_build_object('ok', true, 'kind', d.kind, 'idle', d.idle_minutes, 'expires_at', now() + interval '12 hours');
end $$;

create or replace function public.ops_dev_session_end(p_session uuid, p_reason text default 'end of shift') returns void
language plpgsql security definer set search_path = '' as $$
declare s public.ops_device_session; d public.ops_device; v_name text;
begin
  update public.ops_device_session x set ended_at = now(), end_reason = left(p_reason, 60) where x.session_id = p_session and x.ended_at is null returning x.* into s;
  if s.session_id is null then return; end if;
  select * into d from public.ops_device where id = s.device_id;
  select st.full_name into v_name from public.staff st where st.id = s.staff_id;
  perform app._dev_audit(s.school_id, s.device_id, d.unit_id, s.user_id, v_name || ' (tablet)', 'device.signout', d.name, jsonb_build_object('reason', left(p_reason, 60)), null, null);
end $$;

-- Called by the tablet's own session on every page: keeps it awake, and answers who and where (null = locked or ended).
create or replace function public.ops_dev_touch() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sc jsonb := app.device_scope();
begin
  if sc is null then return null; end if;
  update public.ops_device_session set last_seen_at = now() where session_id = (sc ->> 'session_id')::uuid and last_seen_at < now() - interval '15 seconds';
  update public.ops_device set last_used_at = now() where id = (sc ->> 'device_id')::uuid and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return sc || jsonb_build_object('staff_name', (select s.full_name from public.staff s where s.id = (sc ->> 'staff_id')::bigint));
end $$;

-- End shift (button or idle lock) by the signed-in tablet session itself
create or replace function public.ops_dev_end_mine(p_reason text default 'end of shift') returns void
language plpgsql security definer set search_path = '' as $$
declare sc jsonb := app.device_scope();
begin
  if sc is null then return; end if;
  perform public.ops_dev_session_end((sc ->> 'session_id')::uuid, case when p_reason = 'idle' then 'locked when idle' else 'end of shift' end);
end $$;

revoke all on function public.ops_device_setting_get(), public.ops_device_setting_set(boolean), public.ops_device_save(uuid, text, text, bigint, int, boolean),
  public.ops_device_code(uuid), public.ops_device_revoke(uuid), public.ops_device_list(), public.ops_device_staff_list(),
  public.ops_device_staff_user(bigint), public.ops_device_staff_set(bigint, uuid, boolean, text, int),
  public.ops_dev_touch(), public.ops_dev_end_mine(text) from public, anon;
grant execute on function public.ops_device_setting_get(), public.ops_device_setting_set(boolean), public.ops_device_save(uuid, text, text, bigint, int, boolean),
  public.ops_device_code(uuid), public.ops_device_revoke(uuid), public.ops_device_list(), public.ops_device_staff_list(),
  public.ops_device_staff_user(bigint), public.ops_device_staff_set(bigint, uuid, boolean, text, int),
  public.ops_dev_touch(), public.ops_dev_end_mine(text) to authenticated, service_role;
revoke all on function public.ops_dev_enrol(text, text, text, text), public.ops_dev_screen(text), public.ops_dev_signin(text, bigint, text, text, text),
  public.ops_dev_session_open(uuid, bigint, uuid, uuid, text, text), public.ops_dev_session_end(uuid, text) from public, anon, authenticated;
grant execute on function public.ops_dev_enrol(text, text, text, text), public.ops_dev_screen(text), public.ops_dev_signin(text, bigint, text, text, text),
  public.ops_dev_session_open(uuid, bigint, uuid, uuid, text, text), public.ops_dev_session_end(uuid, text) to service_role;

-- ---------------------------------------------------------------- IT coordinator's Issues: two more rows (the old list, kept, plus these)
do $w$
begin
  if to_regprocedure('core._it_issues_base(uuid)') is null then
    alter function core.it_issues_for(uuid) rename to _it_issues_base;
  end if;
end $w$;
revoke all on function core._it_issues_base(uuid) from public, anon, authenticated;

create or replace function core.it_issues_for(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb := core._it_issues_base(p_account); v_schools bigint[] := array(select x from core.account_schools(p_account) x); n bigint; d text;
begin
  select count(*), string_agg(x.name, ', ' order by x.name) into n, d
    from (select dv.name from public.ops_device dv where dv.school_id = any(v_schools) and dv.key_hash is not null and dv.revoked_at is null
             and coalesce(dv.last_used_at, dv.enrolled_at) < now() - interval '30 days' order by dv.name limit 50) x;
  if n > 0 then v_rows := v_rows || core._it_row('devices_unused', 'ops', 'Gate and desk tablets not used for 30 days', n, left(d, 300), 'fix'); end if;
  select count(*), string_agg(x.full_name, ', ' order by x.full_name) into n, d
    from (select st.full_name from public.ops_device_staff ds join public.staff st on st.id = ds.staff_id
           where ds.school_id = any(v_schools) and ds.enabled and (ds.locked_at is not null
                 or (select count(*) from ops.ops_audit a where a.school_id = ds.school_id and a.action = 'device.pin_fail' and a.actor_id = ds.user_id and a.at > now() - interval '1 day') >= 3)
           order by st.full_name limit 50) x;
  if n > 0 then v_rows := v_rows || core._it_row('device_pin_fails', 'ops', 'Staff locked out of tablet sign-in, or wrong PIN again and again', n, left(d, 300), 'fix'); end if;
  return v_rows;
end $$;
revoke all on function core.it_issues_for(uuid) from public, anon, authenticated;
grant execute on function core.it_issues_for(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
