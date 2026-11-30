-- 0310: calendar feeds (iCalendar subscription links) and Google Workspace / Microsoft 365 directory sync, for Eternity HR.
--
-- SOURCES
--   iCalendar format: RFC 5545 https://www.rfc-editor.org/rfc/rfc5545 (lines folded at 75 octets, CRLF, TEXT escaping),
--     refresh hints RFC 7986 https://www.rfc-editor.org/rfc/rfc7986
--   Google Admin SDK users.list: https://developers.google.com/workspace/admin/directory/v1/guides/manage-users
--     (read-only scope https://www.googleapis.com/auth/admin.directory.user.readonly, scope list:
--      https://developers.google.com/identity/protocols/oauth2/scopes)
--   Microsoft Graph list users: https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0
--     (User.Read.All, admin consent)
--
-- 1. Feeds: a private link (random token, only its SHA-256 is stored; shown once; regenerate = old link dies; revoke any time).
--    Kinds: me (my leave, holidays, shifts), team (a manager's team leave, or everyone for HR), holidays (one holiday calendar).
--    hr.feed_data(token) is for the public route only (service role): one call, small result, nothing about pay.
--    Leave type names appear only if the organisation switches that on (default: just "On leave").
-- 2. Directory sync: the connection secret (refresh token) lives in Vault. A run is first a PREVIEW (stored, nothing changed),
--    then APPLY with chosen fields. People who are suspended or gone from the directory are marked "check"; nobody is ever
--    deleted or set to left by this.

-- ============================================================ 1. calendar feeds
create table if not exists hr.calendar_setting (
  org_id          uuid primary key references core.organisation(id) on delete cascade,
  show_leave_type boolean not null default false,
  updated_at      timestamptz not null default now()
);

create table if not exists hr.calendar_feed (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('me', 'team', 'holidays')),
  employee_id  bigint,
  calendar_id  bigint,
  scope_all    boolean not null default false,
  token_hash   text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, calendar_id) references hr.holiday_calendar (org_id, id) on delete cascade
);
create index if not exists calendar_feed_user on hr.calendar_feed (org_id, user_id) where revoked_at is null;

alter table hr.calendar_setting enable row level security;
alter table hr.calendar_feed enable row level security;
drop policy if exists calendar_setting_read on hr.calendar_setting;
create policy calendar_setting_read on hr.calendar_setting for select to authenticated using (org_id in (select hr.my_orgs()));
drop policy if exists calendar_feed_own on hr.calendar_feed;
create policy calendar_feed_own on hr.calendar_feed for select to authenticated
  using (user_id = auth.uid() and org_id in (select hr.my_orgs()));
revoke all on hr.calendar_setting, hr.calendar_feed from public, anon;
grant select on hr.calendar_setting, hr.calendar_feed to authenticated;
grant all on hr.calendar_setting, hr.calendar_feed to service_role;
select hr.attach_write_guard('hr.calendar_setting');
select hr.attach_audit('hr.calendar_setting');
select hr.attach_write_guard('hr.calendar_feed');   -- no audit trigger: last_used_at changes on every fetch; create and revoke are logged by hand

create or replace function hr._feed_hash(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p, ''), 'utf8')), 'hex')
$$;

create or replace function hr.calendar_setting_set(p_org uuid, p_show boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(hr.is_hr_admin(p_org), false) then raise exception 'Only HR can change this.' using errcode = '42501'; end if;
  insert into hr.calendar_setting (org_id, show_leave_type) values (p_org, coalesce(p_show, false))
    on conflict (org_id) do update set show_leave_type = excluded.show_leave_type, updated_at = now();
  perform hr.log_event(p_org, 'change', 'updated', 'calendar_setting', p_org::text,
    case when p_show then 'Calendar feeds now show leave type names' else 'Calendar feeds now hide leave type names' end);
end $$;

-- Makes (or replaces) the signed-in person's link. Returns the token once; only its hash is kept.
create or replace function hr.feed_create(p_org uuid, p_kind text, p_calendar bigint default null, p_all boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_emp bigint; v_tok text; v_id bigint; v_all boolean := coalesce(p_all, false);
begin
  if auth.uid() is null or p_org is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  v_emp := hr.my_employee(p_org);
  if p_kind = 'me' then
    if v_emp is null then raise exception 'You are not on the employee list of this organisation.' using errcode = '42501'; end if;
    v_all := false; p_calendar := null;
  elsif p_kind = 'team' then
    p_calendar := null;
    if v_all then
      if not coalesce(hr.is_hr_admin(p_org), false) then raise exception 'Only HR can subscribe to everyone''s leave.' using errcode = '42501'; end if;
    elsif v_emp is null or not coalesce(hr.has_role(p_org, 'approver'), false) then
      raise exception 'Only a manager can subscribe to a team calendar.' using errcode = '42501';
    end if;
  elsif p_kind = 'holidays' then
    v_all := false;
    if v_emp is null and not coalesce(hr.is_hr_admin(p_org), false) then raise exception 'Not allowed.' using errcode = '42501'; end if;
    if p_calendar is null or not exists (select 1 from hr.holiday_calendar c where c.org_id = p_org and c.id = p_calendar) then
      raise exception 'Choose a holiday calendar of this organisation.';
    end if;
  else
    raise exception 'Unknown calendar kind.';
  end if;
  -- regenerate: the old link of the same kind stops working
  update hr.calendar_feed set revoked_at = now()
   where org_id = p_org and user_id = auth.uid() and kind = p_kind and revoked_at is null
     and calendar_id is not distinct from p_calendar and scope_all = v_all;
  if (select count(*) from hr.calendar_feed where org_id = p_org and user_id = auth.uid() and revoked_at is null) >= 10 then
    raise exception 'You already have 10 active calendar links. Revoke one first.';
  end if;
  v_tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into hr.calendar_feed (org_id, user_id, kind, employee_id, calendar_id, scope_all, token_hash)
    values (p_org, auth.uid(), p_kind, case when p_kind in ('me', 'team') then v_emp end, p_calendar, v_all, hr._feed_hash(v_tok))
    returning id into v_id;
  perform hr.log_event(p_org, 'change', 'created', 'calendar_feed', v_id::text, 'Calendar link made (' || p_kind || ')');
  return jsonb_build_object('id', v_id, 'token', v_tok);
end $$;

create or replace function hr.feed_revoke(p_feed bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.calendar_feed;
begin
  select * into f from hr.calendar_feed where id = p_feed and user_id = auth.uid() and revoked_at is null;
  if not found then return; end if;
  update hr.calendar_feed set revoked_at = now() where id = f.id;
  perform hr.log_event(f.org_id, 'change', 'revoked', 'calendar_feed', f.id::text, 'Calendar link revoked (' || f.kind || ')');
end $$;

-- The public route's one call. Not callable by anyone but the service role. null = unknown, revoked or no longer allowed.
create or replace function hr.feed_data(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f hr.calendar_feed; v_show boolean; v_brand text; v_name text; v_ev jsonb;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select * into f from hr.calendar_feed where token_hash = hr._feed_hash(p_token) and revoked_at is null;
  if not found then return null; end if;
  if not exists (select 1 from core.subscription s where s.org_id = f.org_id and s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due')) then return null; end if;
  if exists (select 1 from core.membership m where m.org_id = f.org_id and m.user_id = f.user_id and m.status = 'suspended') then return null; end if;
  select coalesce((select show_leave_type from hr.calendar_setting where org_id = f.org_id), false) into v_show;
  select coalesce(nullif(btrim(g.brand_name), ''), 'Eternity HR') into v_brand from (select 1) x left join hr.settings g on g.org_id = f.org_id;
  v_brand := coalesce(v_brand, 'Eternity HR');
  begin
    if f.last_used_at is null or f.last_used_at < now() - interval '1 hour' then
      update hr.calendar_feed set last_used_at = now() where id = f.id;
    end if;
  exception when others then null;   -- a read-only organisation still serves its calendar
  end;

  if f.kind = 'me' then
    if not exists (select 1 from hr.employee e where e.org_id = f.org_id and e.id = f.employee_id and e.user_id = f.user_id and e.status <> 'left') then return null; end if;
    v_name := v_brand || ' - my leave, holidays and shifts';
    select coalesce(jsonb_agg(x.j order by x.s), '[]') into v_ev from (
      select r.from_date::text s, jsonb_build_object('uid', 'leave-' || r.id || '@eternity-hr', 'stamp', coalesce(r.decided_at, r.created_at),
               'allday', true, 'start', r.from_date, 'end', r.to_date + 1,
               'summary', case when v_show then t.name else 'On leave' end || case when r.status = 'pending' then ' (waiting for approval)' else '' end,
               'desc', case when r.half_day then 'Half day' end) j
        from hr.leave_request r join hr.leave_type t on t.id = r.leave_type_id
       where r.org_id = f.org_id and r.employee_id = f.employee_id and r.status in ('approved', 'pending')
         and r.to_date >= v_today - 90 and r.from_date <= v_today + 365
      union all
      select p.day::text, case when p.plan = 'holiday'
          then jsonb_build_object('uid', 'hol-' || p.day || '-' || f.employee_id || '@eternity-hr', 'stamp', f.created_at, 'allday', true,
                 'start', p.day, 'end', p.day + 1, 'summary', 'Holiday: ' || p.holiday_name)
          else jsonb_build_object('uid', 'shift-' || p.day || '-' || f.employee_id || '@eternity-hr', 'stamp', f.created_at, 'allday', false,
                 'start', to_char(p.day + p.start_time, 'YYYY-MM-DD"T"HH24:MI:SS'),
                 'end', to_char(case when p.end_time > p.start_time then p.day + p.end_time else p.day + 1 + p.end_time end, 'YYYY-MM-DD"T"HH24:MI:SS'),
                 'summary', coalesce(s.name, 'Shift')) end
        from hr.day_plan(f.org_id, v_today - 7, v_today + 180, f.employee_id) p
        left join hr.shift s on s.id = p.shift_id
       where (p.plan = 'holiday' and p.holiday_name is not null)
          or (p.plan = 'work' and p.start_time is not null and p.end_time is not null and p.day <= v_today + 60)
    ) x;
  elsif f.kind = 'team' then
    if f.scope_all then
      if not (exists (select 1 from hr.role_grant g where g.org_id = f.org_id and g.user_id = f.user_id and g.role in ('hr_head', 'hr_exec'))
              or exists (select 1 from hr.team t where t.org_id = f.org_id and t.user_id = f.user_id)) then return null; end if;
      v_name := v_brand || ' - everyone''s leave';
    else
      if not exists (select 1 from hr.employee e where e.org_id = f.org_id and e.id = f.employee_id and e.user_id = f.user_id and e.status <> 'left') then return null; end if;
      v_name := v_brand || ' - team leave';
    end if;
    select coalesce(jsonb_agg(x.j order by x.s), '[]') into v_ev from (
      select r.from_date::text s, jsonb_build_object('uid', 'leave-' || r.id || '@eternity-hr', 'stamp', coalesce(r.decided_at, r.created_at),
               'allday', true, 'start', r.from_date, 'end', r.to_date + 1,
               'summary', e.full_name || ' - ' || case when v_show then t.name else 'on leave' end,
               'desc', case when r.half_day then 'Half day' end) j
        from hr.leave_request r
        join hr.employee e on e.id = r.employee_id and e.org_id = r.org_id
        join hr.leave_type t on t.id = r.leave_type_id
       where r.org_id = f.org_id and r.status = 'approved'
         and r.to_date >= v_today - 30 and r.from_date <= v_today + 180
         and e.status <> 'left'
         and (f.scope_all or r.employee_id in (
               with recursive tm(id, d) as (
                 (select e1.id, 1 from hr.employee e1 where e1.org_id = f.org_id and e1.status <> 'left' and e1.manager_id = f.employee_id
                  union
                  select w.employee_id, 1 from hr.employee_work w where w.org_id = f.org_id and w.leave_approver_id = f.employee_id)
                 union
                 select e2.id, tm.d + 1 from hr.employee e2 join tm on e2.manager_id = tm.id where e2.org_id = f.org_id and e2.status <> 'left' and tm.d < 6)
               select id from tm))
       order by r.from_date limit 3000
    ) x;
  else
    if not exists (select 1 from hr.holiday_calendar c where c.org_id = f.org_id and c.id = f.calendar_id) then return null; end if;
    select v_brand || ' - holidays (' || c.name || ')' into v_name from hr.holiday_calendar c where c.id = f.calendar_id;
    select coalesce(jsonb_agg(x.j order by x.s), '[]') into v_ev from (
      select h.day::text s, jsonb_build_object('uid', 'hol-' || h.id || '@eternity-hr', 'stamp', f.created_at, 'allday', true,
               'start', h.day, 'end', h.day + 1, 'summary', h.name) j
        from hr.holiday h where h.org_id = f.org_id and h.calendar_id = f.calendar_id and h.day between v_today - 365 and v_today + 400
    ) x;
  end if;
  return jsonb_build_object('name', v_name, 'kind', f.kind, 'events', v_ev);
end $$;

-- ============================================================ 2. directory sync
create table if not exists hr.directory_conn (
  org_id       uuid primary key references core.organisation(id) on delete cascade,
  provider     text not null check (provider in ('google', 'microsoft')),
  secret_id    uuid,
  account      text check (account is null or char_length(account) <= 200),
  connected_by uuid default auth.uid(),
  connected_at timestamptz not null default now(),
  last_run_at  timestamptz
);
create table if not exists hr.directory_run (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  provider   text not null check (provider in ('google', 'microsoft')),
  status     text not null default 'preview' check (status in ('preview', 'applied', 'discarded')),
  complete   boolean not null default true,
  summary    jsonb not null default '{}',
  rows       jsonb not null default '[]',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  applied_fields text[]
);
create index if not exists directory_run_org on hr.directory_run (org_id, created_at desc);
create table if not exists hr.directory_link (
  org_id       uuid not null references core.organisation(id) on delete cascade,
  employee_id  bigint not null,
  provider     text not null check (provider in ('google', 'microsoft')),
  ext_id       text not null,
  last_seen_at timestamptz not null default now(),
  needs_check  boolean not null default false,
  check_reason text check (check_reason is null or char_length(check_reason) <= 200),
  primary key (org_id, employee_id),
  unique (org_id, provider, ext_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
alter table hr.directory_conn enable row level security;
alter table hr.directory_run enable row level security;
alter table hr.directory_link enable row level security;
drop policy if exists directory_conn_read on hr.directory_conn;
create policy directory_conn_read on hr.directory_conn for select to authenticated using (hr.is_hr_admin(org_id));
drop policy if exists directory_run_read on hr.directory_run;
create policy directory_run_read on hr.directory_run for select to authenticated using (hr.is_hr_admin(org_id));
drop policy if exists directory_link_read on hr.directory_link;
create policy directory_link_read on hr.directory_link for select to authenticated using (hr.is_hr_admin(org_id));
revoke all on hr.directory_conn, hr.directory_run, hr.directory_link from public, anon;
grant select on hr.directory_conn, hr.directory_run, hr.directory_link to authenticated;
grant all on hr.directory_conn, hr.directory_run, hr.directory_link to service_role;
select hr.attach_write_guard('hr.directory_conn');
select hr.attach_audit('hr.directory_conn');
select hr.attach_write_guard('hr.directory_run');
select hr.attach_write_guard('hr.directory_link');
select hr.attach_audit('hr.directory_link');

create or replace function hr._dir_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head'), false)
$$;

-- Saves the connection; the token goes into Vault and is never readable by the app's users except through hr.directory_secret.
create or replace function hr.directory_connect(p_org uuid, p_provider text, p_account text, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not hr._dir_admin(p_org) then raise exception 'Only the owner or HR Head can connect a directory.' using errcode = '42501'; end if;
  if p_provider not in ('google', 'microsoft') or coalesce(p_secret, '') = '' then raise exception 'Bad connection details.'; end if;
  select secret_id into v_id from hr.directory_conn where org_id = p_org;
  if v_id is null then
    v_id := vault.create_secret(p_secret, 'hrdir:' || p_org || ':' || gen_random_uuid(), 'Eternity HR directory sync token');
  else
    perform vault.update_secret(v_id, p_secret);
  end if;
  insert into hr.directory_conn (org_id, provider, secret_id, account) values (p_org, p_provider, v_id, left(p_account, 200))
    on conflict (org_id) do update set provider = excluded.provider, secret_id = excluded.secret_id, account = excluded.account,
      connected_by = auth.uid(), connected_at = now();
  perform hr.log_event(p_org, 'change', 'connected', 'directory', p_provider, 'Directory connected (' || p_provider || ')');
end $$;

create or replace function hr.directory_secret(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if not hr._dir_admin(p_org) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select ds.decrypted_secret into v from hr.directory_conn c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'hrdir:' || p_org || ':%'
   where c.org_id = p_org;
  return v;
end $$;

create or replace function hr.directory_disconnect(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not hr._dir_admin(p_org) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select secret_id into v_id from hr.directory_conn where org_id = p_org;
  delete from hr.directory_conn where org_id = p_org;
  if v_id is not null then delete from vault.secrets where id = v_id and name like 'hrdir:' || p_org || ':%'; end if;
  perform hr.log_event(p_org, 'change', 'disconnected', 'directory', null, 'Directory disconnected');
end $$;

-- p_users: [{ext_id, email, name, department, title, manager_email, active}]  (already mapped by the app; see lib/directory.ts)
-- p_complete: the list is the whole directory, so linked people who are missing from it are marked "check".
create or replace function hr.directory_preview(p_org uuid, p_provider text, p_users jsonb, p_complete boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb; v_sum jsonb; v_id bigint;
begin
  if not hr._dir_admin(p_org) then raise exception 'Only the owner or HR Head can sync the directory.' using errcode = '42501'; end if;
  if p_provider not in ('google', 'microsoft') or not exists (select 1 from hr.directory_conn c where c.org_id = p_org and c.provider = p_provider) then
    raise exception 'Connect the directory first.';
  end if;
  if jsonb_typeof(p_users) <> 'array' or jsonb_array_length(p_users) > 5000 then raise exception 'Send between 0 and 5000 people.'; end if;

  with u0 as (
    select nullif(btrim(x.ext_id), '') ext_id, lower(btrim(x.email)) email, nullif(btrim(x.name), '') name,
           nullif(btrim(x.department), '') department, nullif(btrim(x.title), '') title,
           nullif(lower(btrim(x.manager_email)), '') manager_email, coalesce(x.active, true) active
      from jsonb_to_recordset(p_users) x(ext_id text, email text, name text, department text, title text, manager_email text, active boolean)
  ), u as (
    select distinct on (email) * from u0 where ext_id is not null and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' order by email, active desc
  ), m as (
    select u.*, coalesce(l.employee_id, (select e.id from hr.employee e where e.org_id = p_org and lower(e.email) = u.email order by (e.status = 'left'), e.id limit 1)) emp_id
      from u left join hr.directory_link l on l.org_id = p_org and l.provider = p_provider and l.ext_id = u.ext_id
  ), d as (
    select m.*, e.code, e.status est, e.full_name ename, lower(e.email) eemail, e.manager_id emgr,
           (select dp.name from hr.department dp where dp.id = e.department_id) edept,
           (select dg.name from hr.designation dg where dg.id = e.designation_id) etitle,
           (select m2.id from hr.employee m2 where m2.org_id = p_org and lower(m2.email) = m.manager_email and m2.status <> 'left' order by m2.id limit 1) mgr_id
      from m left join hr.employee e on e.org_id = p_org and e.id = m.emp_id
  ), c as (
    select d.*,
      (select coalesce(jsonb_object_agg(k, v), '{}') from (values
        ('name', case when d.emp_id is not null and d.name is not null and d.name is distinct from d.ename then jsonb_build_object('from', d.ename, 'to', d.name) end),
        ('email', case when d.emp_id is not null and d.email is distinct from d.eemail then jsonb_build_object('from', d.eemail, 'to', d.email) end),
        ('department', case when d.emp_id is not null and d.department is not null and d.department is distinct from d.edept then jsonb_build_object('from', d.edept, 'to', d.department) end),
        ('title', case when d.emp_id is not null and d.title is not null and d.title is distinct from d.etitle then jsonb_build_object('from', d.etitle, 'to', d.title) end),
        ('manager', case when d.emp_id is not null and d.mgr_id is not null and d.mgr_id <> d.emp_id and d.mgr_id is distinct from d.emgr
                         then jsonb_build_object('from', d.emgr, 'to', d.mgr_id, 'email', d.manager_email) end)
      ) t(k, v) where v is not null) changes
    from d
  ), r as (
    select jsonb_build_object('ext_id', ext_id, 'email', email, 'name', name, 'department', department, 'title', title, 'manager_email', manager_email,
             'employee_id', emp_id, 'code', code, 'changes', changes,
             'action', case when emp_id is null then case when active then 'new' else 'skip' end
                            when not active and est <> 'left' then 'check'
                            when changes <> '{}' then 'update' else 'same' end,
             'reason', case when emp_id is not null and not active and est <> 'left' then 'Suspended or disabled in the directory' end) j
      from c
    union all
    -- linked people no longer in the directory at all
    select jsonb_build_object('ext_id', l.ext_id, 'email', lower(e.email), 'name', e.full_name, 'employee_id', e.id, 'code', e.code, 'changes', '{}'::jsonb,
             'action', 'check', 'reason', 'Not in the directory any more')
      from hr.directory_link l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
     where p_complete and l.org_id = p_org and l.provider = p_provider and e.status <> 'left'
       and not exists (select 1 from u where u.ext_id = l.ext_id)
  )
  select coalesce(jsonb_agg(j), '[]'),
         jsonb_build_object('new', count(*) filter (where j ->> 'action' = 'new'), 'update', count(*) filter (where j ->> 'action' = 'update'),
                            'same', count(*) filter (where j ->> 'action' = 'same'), 'check', count(*) filter (where j ->> 'action' = 'check'),
                            'skip', count(*) filter (where j ->> 'action' = 'skip'), 'sent', jsonb_array_length(p_users))
    into v_rows, v_sum from r;

  update hr.directory_run set status = 'discarded' where org_id = p_org and status = 'preview';
  insert into hr.directory_run (org_id, provider, complete, summary, rows) values (p_org, p_provider, coalesce(p_complete, true), v_sum, v_rows) returning id into v_id;
  update hr.directory_conn set last_run_at = now() where org_id = p_org;
  perform hr.log_event(p_org, 'view', 'previewed', 'directory', v_id::text, 'Directory preview made', null, v_sum);
  return jsonb_build_object('run', v_id, 'summary', v_sum);
end $$;

-- Applies a stored preview. p_fields: any of name, email, department, title, manager. p_add_new: also add the new people.
-- Never deletes anyone and never sets anyone to left; people to check are only marked.
create or replace function hr.directory_apply(p_run bigint, p_fields text[], p_add_new boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  run hr.directory_run; x record; v_f text[] := coalesce(p_fields, '{}'); v_emp bigint; v_dept bigint; v_desig bigint; v_mgr bigint;
  n_upd int := 0; n_new int := 0; n_chk int := 0; v_cycle boolean;
begin
  select * into run from hr.directory_run where id = p_run;
  if not found or not hr._dir_admin(run.org_id) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if run.status <> 'preview' then raise exception 'This preview was already used or replaced. Make a new one.'; end if;
  if run.created_at < now() - interval '2 days' then raise exception 'This preview is too old. Make a new one.'; end if;
  if not v_f <@ array['name', 'email', 'department', 'title', 'manager'] then raise exception 'Unknown field.'; end if;

  for x in select j from jsonb_array_elements(run.rows) j loop
    v_emp := nullif(x.j ->> 'employee_id', '')::bigint;
    if x.j ->> 'action' = 'new' then
      if coalesce(p_add_new, false) then
        insert into hr.employee (org_id, code, full_name, email, status, employment_type)
          values (run.org_id, 'DIR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), left(coalesce(x.j ->> 'name', split_part(x.j ->> 'email', '@', 1)), 150), x.j ->> 'email', 'active', 'permanent')
          returning id into v_emp;
        n_new := n_new + 1;
        x.j := jsonb_set(x.j, '{changes}', (select coalesce(jsonb_object_agg(k, jsonb_build_object('to', case k when 'department' then x.j -> 'department' when 'title' then x.j -> 'title' end)), '{}')
                                              from unnest(array['department', 'title']) k where x.j ->> k is not null));
      else
        continue;
      end if;
    end if;
    if v_emp is null or not exists (select 1 from hr.employee e where e.org_id = run.org_id and e.id = v_emp) then continue; end if;

    if x.j ->> 'action' in ('update', 'new') then
      if 'name' = any (v_f) and x.j -> 'changes' ? 'name' then
        update hr.employee set full_name = left(x.j -> 'changes' -> 'name' ->> 'to', 150), updated_at = now() where id = v_emp and org_id = run.org_id; end if;
      if 'email' = any (v_f) and x.j -> 'changes' ? 'email' then
        update hr.employee set email = x.j -> 'changes' -> 'email' ->> 'to', updated_at = now() where id = v_emp and org_id = run.org_id; end if;
      if 'department' = any (v_f) and x.j -> 'changes' ? 'department' then
        v_dept := (select id from hr.department where org_id = run.org_id and lower(name) = lower(x.j -> 'changes' -> 'department' ->> 'to') order by id limit 1);
        if v_dept is null then
          insert into hr.department (org_id, name) values (run.org_id, left(x.j -> 'changes' -> 'department' ->> 'to', 80)) returning id into v_dept;
        end if;
        update hr.employee set department_id = v_dept, updated_at = now() where id = v_emp and org_id = run.org_id;
      end if;
      if 'title' = any (v_f) and x.j -> 'changes' ? 'title' then
        v_desig := (select id from hr.designation where org_id = run.org_id and lower(name) = lower(x.j -> 'changes' -> 'title' ->> 'to') order by id limit 1);
        if v_desig is null then
          insert into hr.designation (org_id, name) values (run.org_id, left(x.j -> 'changes' -> 'title' ->> 'to', 80)) returning id into v_desig;
        end if;
        update hr.employee set designation_id = v_desig, updated_at = now() where id = v_emp and org_id = run.org_id;
      end if;
      if 'manager' = any (v_f) and nullif(x.j ->> 'manager_email', '') is not null then
        v_mgr := (select id from hr.employee where org_id = run.org_id and lower(email) = x.j ->> 'manager_email' and status <> 'left' order by id limit 1);
        if v_mgr is not null and v_mgr <> v_emp then
          -- never create a loop: the new manager must not already report (directly or not) to this person
          with recursive up(id, d) as (select v_mgr, 1 union all select e.manager_id, up.d + 1 from hr.employee e join up on e.id = up.id where e.manager_id is not null and up.d < 30)
          select exists (select 1 from up where id = v_emp) into v_cycle;
          if not v_cycle then update hr.employee set manager_id = v_mgr, updated_at = now() where id = v_emp and org_id = run.org_id; end if;
        end if;
      end if;
      n_upd := n_upd + 1;
    end if;

    insert into hr.directory_link (org_id, employee_id, provider, ext_id, last_seen_at, needs_check, check_reason)
      values (run.org_id, v_emp, run.provider, x.j ->> 'ext_id', now(), x.j ->> 'action' = 'check', x.j ->> 'reason')
      on conflict (org_id, employee_id) do update set provider = excluded.provider, ext_id = excluded.ext_id, last_seen_at = now(),
        needs_check = excluded.needs_check, check_reason = excluded.check_reason;
    if x.j ->> 'action' = 'check' then n_chk := n_chk + 1; end if;
  end loop;

  update hr.directory_run set status = 'applied', applied_at = now(), applied_fields = v_f where id = run.id;
  perform hr.log_event(run.org_id, 'change', 'applied', 'directory', run.id::text, 'Directory sync applied', null,
    jsonb_build_object('updated', n_upd, 'added', n_new, 'marked_check', n_chk, 'fields', to_jsonb(v_f), 'add_new', coalesce(p_add_new, false)));
  return jsonb_build_object('updated', n_upd, 'added', n_new, 'marked_check', n_chk);
end $$;

create or replace function hr.directory_clear_check(p_org uuid, p_employee bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._dir_admin(p_org) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  update hr.directory_link set needs_check = false, check_reason = null where org_id = p_org and employee_id = p_employee;
end $$;

-- ============================================================ grants
do $g$
declare f text;
begin
  foreach f in array array[
    'hr.calendar_setting_set(uuid,boolean)', 'hr.feed_create(uuid,text,bigint,boolean)', 'hr.feed_revoke(bigint)',
    'hr.directory_connect(uuid,text,text,text)', 'hr.directory_secret(uuid)', 'hr.directory_disconnect(uuid)',
    'hr.directory_preview(uuid,text,jsonb,boolean)', 'hr.directory_apply(bigint,text[],boolean)', 'hr.directory_clear_check(uuid,bigint)',
    'hr._dir_admin(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  revoke all on function hr.feed_data(text) from public, anon, authenticated;
  grant execute on function hr.feed_data(text) to service_role;
  revoke all on function hr._feed_hash(text) from public, anon, authenticated;
  grant execute on function hr._feed_hash(text) to service_role;
end $g$;

notify pgrst, 'reload schema';
