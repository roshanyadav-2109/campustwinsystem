-- =============================================================================
-- 0265: CampusTwin Support Officers (company side).
--   * The platform owner adds support officers (company staff) and assigns each
--     to institutions (a school, or a university = all its campuses).
--   * An officer has NO access to an institution's data until the institution
--     grants it (Settings → Support access): 2 h / 24 h / 7 days, read-only by
--     default or "can make changes", revocable, expiring on its own.
--   * The officer can ask for access from the console; the institution's
--     grantors are notified.
--   * Every grant, revoke, request, support page view and support change goes
--     into the institution's access log (0250 access_event), actor
--     "CampusTwin Support: <name>".
-- Officer accounts and assignments are managed by the console (service role);
-- signed-in institution users only reach this through the RPCs below.
-- =============================================================================

create table if not exists public.support_officer (
  id         bigint generated always as identity primary key,
  email      text not null unique check (email = lower(btrim(email)) and email like '%@%'),
  full_name  text not null check (char_length(btrim(full_name)) between 1 and 120),
  phone      text check (phone is null or char_length(phone) <= 30),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.support_assignment (
  id            bigint generated always as identity primary key,
  officer_id    bigint not null references public.support_officer(id) on delete cascade,
  school_id     bigint references public.school(id) on delete cascade,
  university_id bigint references public.university(id) on delete cascade,
  created_at    timestamptz not null default now(),
  check ((school_id is null) <> (university_id is null))
);
create unique index if not exists support_assignment_school on public.support_assignment (officer_id, school_id) where school_id is not null;
create unique index if not exists support_assignment_uni on public.support_assignment (officer_id, university_id) where university_id is not null;

create table if not exists public.support_grant (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
  officer_id      bigint not null references public.support_officer(id) on delete cascade,
  can_write       boolean not null default false,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  granted_by      uuid,
  granted_by_name text,
  revoked_at      timestamptz,
  revoked_by_name text,
  check (expires_at > created_at)
);
create index if not exists support_grant_live on public.support_grant (school_id, officer_id, expires_at desc) where revoked_at is null;

create table if not exists public.support_request (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  officer_id bigint not null references public.support_officer(id) on delete cascade,
  note       text check (note is null or char_length(note) <= 500),
  status     text not null default 'open' check (status in ('open', 'granted', 'closed')),
  created_at timestamptz not null default now()
);
create index if not exists support_request_open on public.support_request (school_id, status, created_at desc);

do $$ declare t text; begin
  foreach t in array array['support_officer', 'support_assignment', 'support_grant', 'support_request'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('support_request', 'CampusTwin support asks for access', false, '{}', 920)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Who at the institution may grant support access: the Head (Management); if
-- there is none, the ERP Coordinator (when that role exists); if there is none
-- either, the principal or office.
-- ---------------------------------------------------------------------------
create or replace function app.can_grant_support() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v boolean := false; v_has boolean := false;
begin
  if coalesce(app.is_management(), false) then return true; end if;
  if coalesce(app.has_management(), false) then return false; end if;
  if to_regprocedure('app.is_erp_coordinator()') is not null then
    execute 'select coalesce(app.is_erp_coordinator(), false)' into v;
    if v then return true; end if;
    if to_regprocedure('app.has_erp_coordinator()') is not null then
      execute 'select coalesce(app.has_erp_coordinator(), false)' into v_has;
      if v_has then return false; end if;
    end if;
  end if;
  return coalesce(app.is_admin_scope() or app.is_head(), false);
end $$;
grant execute on function app.can_grant_support() to authenticated, service_role;

-- officers assigned to a school (directly, or through its university)
create or replace function app.support_officers_for(p_school bigint) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select a.officer_id from public.support_assignment a join public.support_officer o on o.id = a.officer_id and o.active
   where a.school_id = p_school
      or a.university_id = (select s.university_id from public.school s where s.id = p_school);
$$;

-- one row in the institution's access log, written for support activity
create or replace function app.support_log(p_school bigint, p_kind text, p_action text, p_entity text, p_label text, p_detail jsonb, p_officer bigint, p_actor_name text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  select 'CampusTwin Support: ' || o.full_name into v_name from public.support_officer o where o.id = p_officer;
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, action, entity, label, detail)
  values (p_school, (select s.university_id from public.school s where s.id = p_school),
          case when p_actor_name is null then null else auth.uid() end,
          coalesce(p_actor_name, v_name, 'CampusTwin Support'), case when p_actor_name is null then 'support' else app.my_staff_role()::text end,
          p_kind, p_action, p_entity, left(p_label, 300), p_detail);
end $$;
revoke all on function app.support_log(bigint, text, text, text, text, jsonb, bigint, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Institution side (signed-in, this institution only)
-- ---------------------------------------------------------------------------
create or replace function public.support_access_info() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or not (coalesce(app.can_grant_support(), false) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then
    raise exception 'Only the head of the institution, the principal or the office can see support access.';
  end if;
  return jsonb_build_object(
    'can_grant', coalesce(app.can_grant_support(), false),
    'officers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', o.full_name, 'email', o.email, 'phone', o.phone,
        'grant', (select jsonb_build_object('id', g.id, 'expires_at', g.expires_at, 'can_write', g.can_write, 'granted_by', g.granted_by_name)
                    from public.support_grant g where g.school_id = v_school and g.officer_id = o.id and g.revoked_at is null and g.expires_at > now()
                   order by g.expires_at desc limit 1),
        'request', (select jsonb_build_object('id', r.id, 'note', r.note, 'at', r.created_at)
                      from public.support_request r where r.school_id = v_school and r.officer_id = o.id and r.status = 'open'
                     order by r.created_at desc limit 1)
      ) order by o.full_name)
      from public.support_officer o where o.id in (select app.support_officers_for(v_school))), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(h order by (h->>'at') desc) from (
        select jsonb_build_object('officer', o.full_name, 'at', g.created_at, 'expires_at', g.expires_at, 'can_write', g.can_write,
                                  'granted_by', g.granted_by_name, 'revoked_at', g.revoked_at, 'revoked_by', g.revoked_by_name) h
          from public.support_grant g join public.support_officer o on o.id = g.officer_id
         where g.school_id = v_school order by g.created_at desc limit 20) x), '[]'::jsonb)
  );
end $$;
revoke all on function public.support_access_info() from public, anon;
grant execute on function public.support_access_info() to authenticated;

create or replace function public.support_grant_access(p_officer bigint, p_hours int, p_write boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint; v_me text; v_off text;
begin
  if not coalesce(app.can_grant_support(), false) then raise exception 'Only the head of the institution can give CampusTwin support access.'; end if;
  if p_hours not in (2, 24, 168) then raise exception 'Choose 2 hours, 24 hours or 7 days.'; end if;
  if p_officer not in (select app.support_officers_for(v_school)) then raise exception 'This support officer is not assigned to your institution.'; end if;
  select coalesce(p.full_name, 'Staff') into v_me from public.profile p where p.id = auth.uid();
  select full_name into v_off from public.support_officer where id = p_officer;
  -- one live grant per officer: replace any earlier one
  update public.support_grant set revoked_at = now(), revoked_by_name = coalesce(v_me, 'Staff') || ' (replaced)'
   where school_id = v_school and officer_id = p_officer and revoked_at is null and expires_at > now();
  insert into public.support_grant (school_id, officer_id, can_write, expires_at, granted_by, granted_by_name)
  values (v_school, p_officer, coalesce(p_write, false), now() + make_interval(hours => p_hours), auth.uid(), v_me) returning id into v_id;
  update public.support_request set status = 'granted' where school_id = v_school and officer_id = p_officer and status = 'open';
  perform app.support_log(v_school, 'change', 'added', 'support_access',
    'Gave CampusTwin support (' || v_off || ') ' || case p_hours when 2 then '2 hours' when 24 then '24 hours' else '7 days' end
      || case when p_write then ', can make changes' else ', read-only' end,
    jsonb_build_object('grant', v_id, 'officer', p_officer, 'hours', p_hours, 'can_write', coalesce(p_write, false)), p_officer, coalesce(v_me, 'Staff'));
  return v_id;
end $$;
revoke all on function public.support_grant_access(bigint, int, boolean) from public, anon;
grant execute on function public.support_grant_access(bigint, int, boolean) to authenticated;

create or replace function public.support_revoke(p_grant bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); g record; v_me text;
begin
  if not coalesce(app.can_grant_support(), false) then raise exception 'Only the head of the institution can end CampusTwin support access.'; end if;
  select * into g from public.support_grant where id = p_grant and school_id = v_school;
  if not found then raise exception 'This access was not found.'; end if;
  select coalesce(p.full_name, 'Staff') into v_me from public.profile p where p.id = auth.uid();
  update public.support_grant set revoked_at = now(), revoked_by_name = v_me where id = p_grant and revoked_at is null;
  perform app.support_log(v_school, 'change', 'removed', 'support_access', 'Ended CampusTwin support access',
    jsonb_build_object('grant', p_grant, 'officer', g.officer_id), g.officer_id, coalesce(v_me, 'Staff'));
end $$;
revoke all on function public.support_revoke(bigint) from public, anon;
grant execute on function public.support_revoke(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Console side (service role only: the console checks who the officer is)
-- ---------------------------------------------------------------------------
-- the officer's live grant at a school, or nothing (assignment is required too)
create or replace function public.support_access_for(p_email text, p_school bigint)
returns table (officer_id bigint, officer_name text, grant_id bigint, can_write boolean, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.full_name, g.id, g.can_write, g.expires_at
    from public.support_officer o
    join public.support_grant g on g.officer_id = o.id and g.school_id = p_school and g.revoked_at is null and g.expires_at > now()
   where o.email = lower(btrim(p_email)) and o.active
     and o.id in (select app.support_officers_for(p_school))
   order by g.expires_at desc limit 1;
$$;

-- every school an officer is assigned to, with its live grant (for "My institutions")
create or replace function public.support_my_institutions(p_email text)
returns table (school_id bigint, school_name text, slug text, university_name text, grant_id bigint, can_write boolean, expires_at timestamptz, requested_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with me as (select id from public.support_officer where email = lower(btrim(p_email)) and active),
  schools as (
    select distinct s.id, s.name, s.slug, u.name uname
      from public.support_assignment a join me on me.id = a.officer_id
      join public.school s on s.id = a.school_id or (a.university_id is not null and s.university_id = a.university_id)
      left join public.university u on u.id = s.university_id)
  select sc.id, sc.name, sc.slug, sc.uname,
         g.id, g.can_write, g.expires_at,
         (select max(r.created_at) from public.support_request r, me where r.school_id = sc.id and r.officer_id = me.id and r.status = 'open')
    from schools sc
    left join lateral (select g.* from public.support_grant g, me where g.school_id = sc.id and g.officer_id = me.id and g.revoked_at is null and g.expires_at > now()
                       order by g.expires_at desc limit 1) g on true
   order by sc.uname nulls first, sc.name;
$$;

-- the officer asks for access; the institution's grantors are told
create or replace function public.support_request_access(p_email text, p_school bigint, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o record; v_id bigint; s record; v_mgmt boolean;
begin
  select * into o from public.support_officer where email = lower(btrim(p_email)) and active;
  if not found or o.id not in (select app.support_officers_for(p_school)) then raise exception 'You are not assigned to this institution.'; end if;
  if exists (select 1 from public.support_request where school_id = p_school and officer_id = o.id and status = 'open' and created_at > now() - interval '1 hour') then
    raise exception 'You already asked in the last hour. Wait for the institution to answer.';
  end if;
  insert into public.support_request (school_id, officer_id, note) values (p_school, o.id, nullif(left(btrim(coalesce(p_note, '')), 500), '')) returning id into v_id;
  perform app.support_log(p_school, 'change', 'requested', 'support_access', 'Asked for access' || coalesce(': ' || nullif(btrim(p_note), ''), ''),
    jsonb_build_object('request', v_id), o.id);
  v_mgmt := exists (select 1 from public.staff st where st.school_id = p_school and st.role = 'management' and st.left_on is null);
  for s in select st.id from public.staff st
            where st.school_id = p_school and st.left_on is null
              and (case when v_mgmt then st.role = 'management' else st.role in ('principal', 'office') end) loop
    perform public.notify_safe(p_school, 'support_request', 'support_request:' || v_id, null, s.id, null,
      jsonb_build_object('officer', o.full_name),
      'CampusTwin support asks for access',
      o.full_name || ' from CampusTwin support asks to look at your institution''s data'
        || coalesce(' (' || nullif(btrim(p_note), '') || ')', '') || '. Allow or ignore it in Settings → Support access.',
      '/dashboard/settings/support');
  end loop;
  return v_id;
end $$;

-- one support page view or change, from the console
create or replace function public.support_log_activity(p_email text, p_school bigint, p_kind text, p_label text, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  if p_kind not in ('view', 'change', 'export') then return; end if;
  select * into o from public.support_officer where email = lower(btrim(p_email)) and active;
  if not found then return; end if;
  -- a view of the same page by the same officer is counted once in 10 minutes
  if p_kind = 'view' and exists (select 1 from public.access_event e where e.school_id = p_school and e.actor_role = 'support' and e.kind = 'view'
       and e.label = left(p_label, 300) and e.actor_name = 'CampusTwin Support: ' || o.full_name and e.at > now() - interval '10 minutes') then return; end if;
  perform app.support_log(p_school, p_kind, case when p_kind = 'change' then 'changed' else null end, 'support', p_label, p_detail, o.id);
end $$;

revoke all on function public.support_access_for(text, bigint) from public, anon, authenticated;
revoke all on function public.support_my_institutions(text) from public, anon, authenticated;
revoke all on function public.support_request_access(text, bigint, text) from public, anon, authenticated;
revoke all on function public.support_log_activity(text, bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.support_access_for(text, bigint), public.support_my_institutions(text),
  public.support_request_access(text, bigint, text), public.support_log_activity(text, bigint, text, text, jsonb) to service_role;
