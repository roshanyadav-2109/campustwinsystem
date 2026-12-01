-- 0387 (Fable M6, Low): HR attendance machines and a documentation note.
--  M6  A machine is still found by its serial (ADMS has no key), so: (1) an optional per-machine list of allowed addresses
--      (hr.punch_device.allowed_ips; empty = any); a push from another address is answered as "unknown". (2) A push from an
--      address never seen for that machine is remembered (hr.punch_device_ip) and, when the machine had other addresses before,
--      flagged on the machine (ip_flag, ip_flag_at) for the HR admin to see. (3) The app limits unknown serials per address.
--  Low The alumni election ballot and voted rows are written in one transaction, so a database administrator could join them by
--      transaction id. Accepted and documented on the table (the ballot holds no voter id; administrators are trusted staff).

alter table hr.punch_device add column if not exists allowed_ips text[];
alter table hr.punch_device add column if not exists ip_flag text;
alter table hr.punch_device add column if not exists ip_flag_at timestamptz;
create table if not exists hr.punch_device_ip (
  device_id bigint not null references hr.punch_device (id) on delete cascade,
  org_id uuid not null,
  ip text not null,
  first_seen_at timestamptz not null default now(),
  primary key (device_id, ip));
alter table hr.punch_device_ip enable row level security;
revoke all on hr.punch_device_ip from public, anon, authenticated;
grant select, insert, update, delete on hr.punch_device_ip to service_role;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); d2 text;
begin
  d2 := replace(d, p_find, p_repl);
  if d2 = d then raise exception 'patch did not apply to %', p_sig; end if;
  execute d2;
end $$;

select pg_temp._patch('hr.device_ingest(text,text,jsonb,text)', 'declare d hr.punch_device; v_new integer := 0;', 'declare d hr.punch_device; v_newip integer := 0; v_new integer := 0;');
select pg_temp._patch('hr.device_ingest(text,text,jsonb,text)', E'if d.id is null then return jsonb_build_object(''status'', ''unknown''); end if;\n',
  E'if d.id is null then return jsonb_build_object(''status'', ''unknown''); end if;\n'
  || E'  if d.allowed_ips is not null and cardinality(d.allowed_ips) > 0 and (p_ip is null or not (p_ip = any (d.allowed_ips))) then\n'
  || E'    return jsonb_build_object(''status'', ''unknown'');   -- not from this machine''s allowed address\n'
  || E'  end if;\n'
  || E'  if p_ip is not null and p_ip <> '''' then\n'
  || E'    insert into hr.punch_device_ip (device_id, org_id, ip) values (d.id, d.org_id, left(p_ip, 45)) on conflict do nothing;\n'
  || E'    get diagnostics v_newip = row_count;\n'
  || E'    if v_newip = 1 and exists (select 1 from hr.punch_device_ip i where i.device_id = d.id and i.ip <> left(p_ip, 45)) then\n'
  || E'      update hr.punch_device set ip_flag = ''Punches arrived from a new address: '' || left(p_ip, 45), ip_flag_at = now() where id = d.id;\n'
  || E'    end if;\n'
  || E'  end if;\n');

create or replace function hr.punch_device_ips(p_org uuid, p_id bigint, p_ips text[], p_clear_flag boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_ips text[];
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can change attendance machines'; end if;
  select coalesce(array_agg(distinct btrim(x)), '{}') into v_ips from unnest(coalesce(p_ips, '{}')) x
   where btrim(x) ~ '^[0-9a-fA-F:.]{3,45}$';
  if cardinality(v_ips) > 20 then raise exception 'At most 20 addresses'; end if;
  update hr.punch_device set allowed_ips = nullif(v_ips, '{}'), ip_flag = case when p_clear_flag then null else ip_flag end,
                             ip_flag_at = case when p_clear_flag then null else ip_flag_at end
   where org_id = p_org and id = p_id returning name into v_name;
  if v_name is null then raise exception 'Machine not found'; end if;
  perform hr.log_event(p_org, 'change', 'allowed_addresses', 'punch_device', p_id::text, v_name, null, jsonb_build_object('count', cardinality(v_ips)));
end $$;
revoke all on function hr.punch_device_ips(uuid, bigint, text[], boolean) from public, anon;
grant execute on function hr.punch_device_ips(uuid, bigint, text[], boolean) to authenticated, service_role;

comment on table alum.election_ballot is 'Secret ballot: holds no voter id. The ballot and the voter''s "voted" row are written in one transaction, so a database administrator could join them by transaction id (xmin). Accepted: administrators are trusted staff and the app never exposes it.';
