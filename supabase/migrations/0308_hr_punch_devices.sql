-- 0308: attendance machines that send punches straight to Eternity HR (no file upload; file import stays as the fallback).
--   hr.punch_device       one row per machine: serial, model, place, time zone, a secret (stored only as a hash), last seen
--   hr.punch_raw          every punch as the machine sent it (deduped by machine + user code + time); employee_id null = code not mapped yet
--   hr.punch_recompute_queue  employees whose days need working out again (done in small steps, not inside the push)
--   hr.device_ingest      the one call the push endpoints make (service role only): finds the machine, rate limits, inserts set-based,
--                         makes hr.punch rows (source 'device') for known codes, queues the recompute, runs a few queued ones
-- Employee match is the 0276 rule: employee_work.device_code first, then the employee number (case ignored).
-- Attendance is worked out by the LIVE hr.recompute_attendance (0286), untouched here.
begin;

create table if not exists hr.punch_device (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  vendor       text not null check (vendor in ('zkteco', 'cosec', 'hikvision', 'biostar', 'realtime', 'mantra', 'other')),
  serial       text check (serial is null or char_length(btrim(serial)) between 3 and 60),
  model        text check (model is null or char_length(model) <= 60),
  location     text check (location is null or char_length(location) <= 80),
  tz           text not null default 'Asia/Kolkata',
  token_hash   text not null unique,
  token_hint   text not null,
  active       boolean not null default true,
  last_seen_at timestamptz,
  last_push_at timestamptz,
  last_ip      text,
  last_rows    integer not null default 0,
  total_rows   bigint not null default 0,
  win_start    timestamptz,
  win_count    integer not null default 0,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (org_id, id),
  check (vendor <> 'zkteco' or serial is not null)
);
create unique index if not exists punch_device_serial on hr.punch_device (lower(serial)) where serial is not null;

create table if not exists hr.punch_raw (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  device_id   bigint not null,
  user_code   text not null check (char_length(user_code) between 1 and 40),
  punched_at  timestamptz not null,
  employee_id bigint,
  received_at timestamptz not null default now(),
  unique (device_id, user_code, punched_at),
  foreign key (org_id, device_id) references hr.punch_device (org_id, id) on delete cascade
);
create index if not exists punch_raw_unmapped on hr.punch_raw (org_id, lower(user_code)) where employee_id is null;

create table if not exists hr.punch_recompute_queue (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  from_day    date not null,
  to_day      date not null,
  primary key (org_id, employee_id)
);

alter table hr.punch_device enable row level security;
alter table hr.punch_raw enable row level security;
alter table hr.punch_recompute_queue enable row level security;
drop policy if exists punch_device_read on hr.punch_device;
create policy punch_device_read on hr.punch_device for select to authenticated using (hr.is_admin(org_id));
drop policy if exists punch_raw_read on hr.punch_raw;
create policy punch_raw_read on hr.punch_raw for select to authenticated using (hr.is_admin(org_id));
revoke all on hr.punch_device, hr.punch_raw, hr.punch_recompute_queue from public, anon, authenticated;
grant select (id, org_id, name, vendor, serial, model, location, tz, token_hint, active, last_seen_at, last_push_at, last_ip, last_rows, total_rows, created_at)
  on hr.punch_device to authenticated;
grant select on hr.punch_raw to authenticated;
grant select, insert, update, delete on hr.punch_device, hr.punch_raw, hr.punch_recompute_queue to service_role;
grant usage, select on all sequences in schema hr to service_role;
select hr.attach_write_guard('hr.punch_device'), hr.attach_audit('hr.punch_device');

-- ---------------------------------------------------------------- queue runner (internal)
create or replace function hr.punch_queue_run(p_org uuid, p_n integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select q.employee_id, q.from_day, q.to_day from hr.punch_recompute_queue q
           where q.org_id = p_org order by q.from_day limit greatest(p_n, 1) for update skip locked loop
    delete from hr.punch_recompute_queue where org_id = p_org and employee_id = r.employee_id;
    perform hr.recompute_attendance(p_org, greatest(r.from_day, r.to_day - 90), r.to_day, r.employee_id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function hr.punch_queue_run(uuid, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------- add / remove / secret
create or replace function hr.punch_device_add(p_org uuid, p_name text, p_vendor text, p_serial text, p_model text, p_location text, p_tz text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ser text := nullif(btrim(p_serial), '');
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can add attendance machines'; end if;
  if coalesce(p_tz, '') = '' or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = p_tz) then raise exception 'Unknown time zone'; end if;
  if p_vendor = 'zkteco' and v_ser is null then raise exception 'Enter the serial number printed on the machine'; end if;
  if v_ser is not null and exists (select 1 from hr.punch_device d where lower(d.serial) = lower(v_ser)) then
    raise exception 'This serial number is already registered'; end if;
  insert into hr.punch_device (org_id, name, vendor, serial, model, location, tz, token_hash, token_hint)
  values (p_org, btrim(p_name), p_vendor, v_ser, nullif(btrim(p_model), ''), nullif(btrim(p_location), ''), p_tz,
          encode(sha256(convert_to(v_tok, 'utf8')), 'hex'), right(v_tok, 4)) returning id into v_id;
  perform hr.log_event(p_org, 'change', 'added', 'punch_device', v_id::text, btrim(p_name), null, jsonb_build_object('vendor', p_vendor, 'serial', v_ser));
  return jsonb_build_object('id', v_id, 'token', v_tok);
end $$;

create or replace function hr.punch_device_rotate(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_name text;
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can change attendance machines'; end if;
  update hr.punch_device set token_hash = encode(sha256(convert_to(v_tok, 'utf8')), 'hex'), token_hint = right(v_tok, 4)
   where org_id = p_org and id = p_id returning name into v_name;
  if v_name is null then raise exception 'Machine not found'; end if;
  perform hr.log_event(p_org, 'change', 'secret_renewed', 'punch_device', p_id::text, v_name, null, null);
  return v_tok;
end $$;

create or replace function hr.punch_device_set_active(p_org uuid, p_id bigint, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can change attendance machines'; end if;
  update hr.punch_device set active = p_active where org_id = p_org and id = p_id returning name into v_name;
  if v_name is null then raise exception 'Machine not found'; end if;
  perform hr.log_event(p_org, 'change', case when p_active then 'switched_on' else 'switched_off' end, 'punch_device', p_id::text, v_name, null, null);
end $$;

create or replace function hr.punch_device_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can remove attendance machines'; end if;
  delete from hr.punch_device where org_id = p_org and id = p_id returning name into v_name;
  if v_name is null then raise exception 'Machine not found'; end if;
  perform hr.log_event(p_org, 'change', 'removed', 'punch_device', p_id::text, v_name, null, null);
end $$;

-- ---------------------------------------------------------------- unknown codes
create or replace function hr.punch_unknown_codes(p_org uuid)
returns table (code text, punches bigint, first_at timestamptz, last_at timestamptz, device text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can see this'; end if;
  return query
    select min(r.user_code), count(*), min(r.punched_at), max(r.punched_at), min(d.name)
    from hr.punch_raw r join hr.punch_device d on d.org_id = r.org_id and d.id = r.device_id
    where r.org_id = p_org and r.employee_id is null
    group by lower(r.user_code) order by max(r.punched_at) desc limit 200;
end $$;

-- Links a machine user code to an employee (their device code) and turns the waiting punches into attendance.
create or replace function hr.punch_map_code(p_org uuid, p_code text, p_employee bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_code text := btrim(p_code); v_n integer; v_emp text;
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can map machine codes'; end if;
  select e.code into v_emp from hr.employee e where e.org_id = p_org and e.id = p_employee;
  if v_emp is null then raise exception 'Employee not found'; end if;
  if char_length(v_code) not between 1 and 40 then raise exception 'Enter the machine user code'; end if;
  if exists (select 1 from hr.employee_work w where w.org_id = p_org and lower(w.device_code) = lower(v_code) and w.employee_id <> p_employee) then
    raise exception 'That code already belongs to another employee'; end if;
  insert into hr.employee_work (org_id, employee_id, device_code) values (p_org, p_employee, v_code)
  on conflict (org_id, employee_id) do update set device_code = excluded.device_code;
  update hr.punch_raw set employee_id = p_employee where org_id = p_org and employee_id is null and lower(user_code) = lower(v_code);
  get diagnostics v_n = row_count;
  insert into hr.punch (org_id, employee_id, punched_at, source)
  select p_org, p_employee, r.punched_at, 'device' from hr.punch_raw r where r.org_id = p_org and r.employee_id = p_employee and lower(r.user_code) = lower(v_code)
  on conflict do nothing;
  insert into hr.punch_recompute_queue (org_id, employee_id, from_day, to_day)
  select p_org, p_employee, min((r.punched_at at time zone 'Asia/Kolkata')::date), max((r.punched_at at time zone 'Asia/Kolkata')::date)
  from hr.punch_raw r where r.org_id = p_org and r.employee_id = p_employee and lower(r.user_code) = lower(v_code) having count(*) > 0
  on conflict (org_id, employee_id) do update set from_day = least(hr.punch_recompute_queue.from_day, excluded.from_day), to_day = greatest(hr.punch_recompute_queue.to_day, excluded.to_day);
  perform hr.punch_queue_run(p_org, 5);
  perform hr.log_event(p_org, 'change', 'code_mapped', 'punch_device', null, v_emp || ' = ' || v_code, null, jsonb_build_object('punches', v_n));
  return v_n;
end $$;

-- ---------------------------------------------------------------- the push call (service role only)
-- p_rows: [{"u": "<user code>", "t": "YYYY-MM-DD HH:MM[:SS]" (machine clock, read in the machine time zone) or ISO with offset}]
-- Returns {status: ok|unknown|rate|bad, rows, unknown}. No rows = a heartbeat (still marks the machine seen and runs queued days).
create or replace function hr.device_ingest(p_serial text, p_token text, p_rows jsonb, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d hr.punch_device; v_new integer := 0; v_unk integer := 0; v_q bigint;
begin
  if p_token is not null and p_token ~ '^[0-9a-f]{64}$' then
    select * into d from hr.punch_device where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex') and active;
  elsif p_serial is not null and char_length(p_serial) between 3 and 60 then
    select * into d from hr.punch_device where lower(serial) = lower(p_serial) and active;
  end if;
  if d.id is null then return jsonb_build_object('status', 'unknown'); end if;
  update hr.punch_device x set last_seen_at = now(), last_ip = left(p_ip, 45),
    win_count = case when x.win_start is null or x.win_start < now() - interval '1 minute' then 1 else x.win_count + 1 end,
    win_start = case when x.win_start is null or x.win_start < now() - interval '1 minute' then now() else x.win_start end
  where x.id = d.id returning * into d;
  if d.win_count > 240 then return jsonb_build_object('status', 'rate'); end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    perform hr.punch_queue_run(d.org_id, 10);
    return jsonb_build_object('status', 'ok', 'rows', 0, 'unknown', 0);
  end if;
  if jsonb_array_length(p_rows) > 1000 then return jsonb_build_object('status', 'bad'); end if;
  begin
    with src as (
      select distinct btrim(x.u) as u,
             date_trunc('second', case when x.t ~ '(Z|[+-][0-9][0-9]:?[0-9][0-9])$' then x.t::timestamptz else (x.t::timestamp at time zone d.tz) end) as at
      from jsonb_to_recordset(p_rows) as x(u text, t text)
      where x.u is not null and btrim(x.u) <> '' and char_length(btrim(x.u)) <= 40
        and x.t ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}'),
    ok as (select * from src where at between now() - interval '400 days' and now() + interval '1 day'),
    new_raw as (
      insert into hr.punch_raw (org_id, device_id, user_code, punched_at, employee_id)
      select d.org_id, d.id, o.u, o.at, coalesce(w.employee_id, e.id)
      from ok o
      left join hr.employee_work w on w.org_id = d.org_id and lower(w.device_code) = lower(o.u)
      left join hr.employee e on e.org_id = d.org_id and lower(e.code) = lower(o.u)
      on conflict (device_id, user_code, punched_at) do nothing
      returning employee_id, punched_at),
    ins_punch as (
      insert into hr.punch (org_id, employee_id, punched_at, source)
      select d.org_id, n.employee_id, n.punched_at, 'device' from new_raw n where n.employee_id is not null
      on conflict do nothing returning employee_id, punched_at),
    q as (
      insert into hr.punch_recompute_queue (org_id, employee_id, from_day, to_day)
      select d.org_id, i.employee_id, min((i.punched_at at time zone 'Asia/Kolkata')::date), max((i.punched_at at time zone 'Asia/Kolkata')::date)
      from ins_punch i group by i.employee_id
      on conflict (org_id, employee_id) do update set from_day = least(hr.punch_recompute_queue.from_day, excluded.from_day),
                                                      to_day = greatest(hr.punch_recompute_queue.to_day, excluded.to_day)
      returning 1)
    select (select count(*) from new_raw), (select count(*) from new_raw where employee_id is null), (select count(*) from q)
    into v_new, v_unk, v_q;
  exception when others then
    return jsonb_build_object('status', 'bad');
  end;
  perform hr.punch_queue_run(d.org_id, 10);
  update hr.punch_device set last_push_at = now(), last_rows = v_new, total_rows = total_rows + v_new where id = d.id;
  return jsonb_build_object('status', 'ok', 'rows', v_new, 'unknown', v_unk);
end $$;
revoke all on function hr.device_ingest(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function hr.device_ingest(text, text, jsonb, text) to service_role;
revoke all on function hr.punch_device_add(uuid, text, text, text, text, text, text), hr.punch_device_rotate(uuid, bigint),
  hr.punch_device_set_active(uuid, bigint, boolean), hr.punch_device_remove(uuid, bigint), hr.punch_unknown_codes(uuid),
  hr.punch_map_code(uuid, text, bigint) from public, anon;
grant execute on function hr.punch_device_add(uuid, text, text, text, text, text, text), hr.punch_device_rotate(uuid, bigint),
  hr.punch_device_set_active(uuid, bigint, boolean), hr.punch_device_remove(uuid, bigint), hr.punch_unknown_codes(uuid),
  hr.punch_map_code(uuid, text, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
