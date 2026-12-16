-- 1011 The "name this computer" step is for office / position / shared logins only (tester item 32, 13 Dec 2026).
-- Personal logins skip it in every product: a student, a parent, a teacher, and a teacher who also holds an academic post
-- (Head of Department, Dean, programme coordinator, faculty, advisor). Everything else keeps it: office staff, principal,
-- registrar and the other office positions, transport / medical / IT coordinator, a university's central administrator, the
-- main admin, a co-admin, and anyone with a Desk, Finance, HR or Placement role (the position accounts, accounts@, cashier@...).
-- core.device_register now says so ("needs_name"); the products' sign-in checks let a login through when it is false.

create or replace function core.device_needs_name(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_p record; v_staff bigint[];
begin
  if p_user is null then return true; end if;
  if exists (select 1 from desk.role_grant g where g.user_id = p_user)
     or exists (select 1 from fin.role_grant g where g.user_id = p_user)
     or exists (select 1 from hr.role_grant g where g.user_id = p_user)
     or exists (select 1 from plc.role_grant g where g.user_id = p_user)
     or exists (select 1 from core.account_co_admin g where g.user_id = p_user)
     or exists (select 1 from core.membership m where m.user_id = p_user and m.role = 'owner' and m.status = 'active') then return true; end if;
  select pr.role, pr.staff_id, pr.university_id into v_p from public.profile pr where pr.id = p_user;
  if not found then return true; end if;                 -- not a school person (support, console, alumni...): an office-type login
  if v_p.university_id is not null then return true; end if;
  if v_p.role in ('student', 'guardian') then return false; end if;
  if v_p.role <> 'staff' then return true; end if;
  select coalesce(array_agg(distinct x), '{}') into v_staff
    from (select v_p.staff_id x union select pm.staff_id from public.person_membership pm where pm.user_id = p_user and pm.role = 'staff') s where x is not null;
  if cardinality(v_staff) = 0 then return true; end if;
  -- anyone who is not a teacher, or who carries a transport / medical / IT coordinator duty
  if exists (select 1 from public.staff s where s.id = any (v_staff)
              and (s.role not in ('subject_teacher', 'class_teacher') or s.transport_head or s.medical_officer or s.erp_coordinator)) then return true; end if;
  -- a position that is not an academic post
  if exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id
              where sp.staff_id = any (v_staff) and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
                and t.access_type not in ('faculty', 'dept_head', 'dean', 'programme_coord', 'advisor')) then return true; end if;
  return false;
end $$;
revoke all on function core.device_needs_name(uuid) from public, anon, authenticated;
grant execute on function core.device_needs_name(uuid) to service_role;

create or replace function core.device_register(p_user uuid, p_key_hash text, p_session uuid, p_ip text, p_ua text, p_browser text, p_os text, p_city text, p_region text)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  return jsonb_build_object('device_id', v_id, 'name', v_name, 'is_new', v_new, 'prompted', v_prompted,
                            'needs_name', case when v_name is null then core.device_needs_name(p_user) else false end);
end $$;
