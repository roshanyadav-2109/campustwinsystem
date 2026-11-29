-- =============================================================================
-- 0250: the detailed access log.
--
-- One append-only table, public.access_event (partitioned by month), holds:
--   sign_in / sign_in_failed / sign_out  (with IP, country and browser family)
--   change      (before -> after; Aadhaar, phone, bank and money values masked)
--   export / download / view (sensitive pages only, once per 10 min) / refused
--   reveal      (management looked at a masked value)
-- Marks and course results are logged once per statement (a whole sheet is one
-- row), so bulk entry stays cheap. A nightly roll-up (access_daily) feeds the
-- insight cards; repeated failed sign-ins and bulk exports alert the heads.
--
-- Who sees it: the institution's management and principal (office only when
-- the institution allows it); a university's central admins see every campus.
-- Nobody can edit or remove entries (only the nightly retention job deletes).
-- The old audit_log keeps being written for the existing Activity card.
-- =============================================================================
begin;

-- management helper: fork P's migration defines the real one; until then nobody is "management"
do $$ begin
  if to_regprocedure('app.is_management()') is null then
    execute $f$create function app.is_management() returns boolean language sql stable as 'select false'$f$;
  end if;
end $$;

-- ------------------------------------------------------------ settings
create table if not exists public.access_log_setting (
  school_id         bigint primary key references public.school(id) on delete cascade,
  office_can_view   boolean not null default false,
  reveal_allowed    boolean not null default false,   -- management may see masked values
  keep_changes_months smallint not null default 24 check (keep_changes_months between 6 and 84),
  keep_views_months   smallint not null default 12 check (keep_views_months between 3 and 84),
  updated_at        timestamptz not null default now()
);
alter table public.access_log_setting enable row level security;
revoke all on public.access_log_setting from anon, authenticated;
grant all on public.access_log_setting to service_role;

-- ------------------------------------------------------------ the log
create sequence if not exists public.access_event_id_seq;
create table if not exists public.access_event (
  id            bigint not null default nextval('public.access_event_id_seq'),
  school_id     bigint not null,
  university_id bigint,
  at            timestamptz not null default now(),
  actor_id      uuid,
  actor_name    text,
  actor_role    text,
  kind          text not null check (kind in ('sign_in', 'sign_in_failed', 'sign_out', 'change', 'export', 'download', 'view', 'refused', 'reveal')),
  action        text,                    -- added / changed / removed for changes
  entity        text,
  entity_id     text,
  label         text,
  diff          jsonb,                   -- {field: [old, new]}, masked values shown as "•••"
  secret        jsonb,                   -- the masked fields' real values (management, when allowed)
  detail        jsonb,                   -- batch summaries, export sizes, reasons
  email         text,                    -- the email tried, for failed sign-ins
  ip            inet,
  ua            text,                    -- browser family ("Chrome on Android")
  country       text,
  ok            boolean not null default true,
  primary key (id, at)
) partition by range (at);
alter sequence public.access_event_id_seq owned by public.access_event.id;

create table if not exists public.access_event_default partition of public.access_event default;

create index if not exists access_event_school_at on public.access_event (school_id, at desc, id desc);
create index if not exists access_event_actor_at on public.access_event (school_id, actor_id, at desc);
create index if not exists access_event_kind_at on public.access_event (school_id, kind, at desc);
create index if not exists access_event_failed on public.access_event (school_id, at desc) where not ok;

-- month partitions: last month, this month and the next two
create or replace function app.access_ensure_partitions() returns void
language plpgsql security definer set search_path = '' as $$
declare m date; nm text;
begin
  for i in -1..2 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'access_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('public.' || nm) is null then
      -- rows already sitting in the default partition for that month would block it; move them first
      perform set_config('access.purge', 'on', true);
      execute format('create table public.%I (like public.access_event including defaults including constraints)', nm);
      execute format('with moved as (delete from public.access_event_default where at >= %L and at < %L returning *) insert into public.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table public.access_event attach partition public.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('access.purge', 'off', true);
    end if;
  end loop;
end $$;
select app.access_ensure_partitions();

alter table public.access_event enable row level security;
revoke all on public.access_event from anon, authenticated;
grant all on public.access_event to service_role;

-- append-only: only the retention job (which sets access.purge) may delete
create or replace function public.access_event_append_only() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('access.purge', true) = 'on' then return old; end if;
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The access log cannot be edited';
end $$;
drop trigger if exists access_event_no_change on public.access_event;
create trigger access_event_no_change before update or delete on public.access_event
  for each row execute function public.access_event_append_only();

-- ------------------------------------------------------------ helpers
-- Values that are masked in the log by default: identity numbers, phones, bank details, money.
create or replace function app.access_masked(k text) returns boolean
language sql immutable as $$
  select k !~ '_id$' and k ~* '(^|_)(aadhaar|aadhar|phone|mobile|whatsapp|account|ifsc|bank|pan|upi|amount|paise|salary|price|net|gross|basic|hra|deduction|concession|fine|balance|due|paid|refund|fee)(_|$)';
$$;

-- The caller's IP, country and browser family, from the request PostgREST is serving (best effort).
create or replace function app.access_request() returns table (ip inet, country text, ua text)
language plpgsql stable security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_ua text;
begin
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  v_ua := h ->> 'user-agent';
  ip := case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end;
  country := left(h ->> 'cf-ipcountry', 2);
  ua := app.access_ua_family(v_ua);
  return next;
end $$;

-- "Chrome on Android" from a user-agent string (in SQL, so the Worker does no parsing).
create or replace function app.access_ua_family(p text) returns text
language sql immutable as $$
  select case when p is null or p = '' then null else
    (case when p ~* 'edg/' then 'Edge' when p ~* 'opr/|opera' then 'Opera' when p ~* 'samsungbrowser' then 'Samsung Internet'
          when p ~* 'chrome|crios' then 'Chrome' when p ~* 'firefox|fxios' then 'Firefox' when p ~* 'safari' then 'Safari'
          when p ~* 'node|undici|deno|bun' then 'Server' else 'Other browser' end)
    || ' on ' ||
    (case when p ~* 'android' then 'Android' when p ~* 'iphone|ipad|ios' then 'iPhone/iPad' when p ~* 'windows' then 'Windows'
          when p ~* 'mac os|macintosh' then 'Mac' when p ~* 'linux' then 'Linux' else 'unknown device' end) end;
$$;

-- May the signed-in person read this institution's access log?
create or replace function app.access_can_view(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_school is not null and (
    app.is_central_for(p_school)
    or (p_school = public.current_school_id() and (
          app.is_management() or app.is_principal()
          or (app.is_office() and coalesce((select s.office_can_view from public.access_log_setting s where s.school_id = p_school), false)))));
$$;

-- The heads to alert: principals (and management, where fork P's role exists) of the institution.
create or replace function app.access_alert(p_school bigint, p_dedupe text, p_title text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select st.id from public.staff st where st.school_id = p_school and st.role = 'principal' loop
    perform public.notify_safe(p_school, 'access_alert', p_dedupe || ':' || r.id, null, r.id, null, '{}'::jsonb, p_title, p_body, '/dashboard/settings/access-log');
  end loop;
end $$;

insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('access_alert', 'Unusual activity in the access log', false, '{}', 920)
on conflict (key) do nothing;

-- ------------------------------------------------------------ changes (before -> after)
create or replace function public.log_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_fields text[] := '{}';
  v_diff jsonb; v_secret jsonb;
  v_actor uuid := auth.uid();
  v_name text; v_role text;
  v_school bigint; v_uni bigint;
  v_label text;
  q record;
begin
  if current_setting('audit.quiet', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_fields
      from jsonb_object_keys(n) k
     where k not in ('updated_at', 'created_at') and (n -> k) is distinct from (o -> k);
    if cardinality(v_fields) = 0 then return null; end if;
    select jsonb_object_agg(k, case when app.access_masked(k) then jsonb_build_array('•••', '•••')
                                    else jsonb_build_array(left(o ->> k, 300), left(n ->> k, 300)) end),
           jsonb_object_agg(k, jsonb_build_array(left(o ->> k, 300), left(n ->> k, 300))) filter (where app.access_masked(k))
      into v_diff, v_secret
      from unnest(v_fields) k;
  end if;
  v_school := case when tg_table_name = 'school' then (r ->> 'id')::bigint else (r ->> 'school_id')::bigint end;
  if v_school is null then return null; end if;
  if v_actor is not null then select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = v_actor; end if;
  v_label := left(coalesce(r ->> 'full_name', r ->> 'title', r ->> 'child_name', r ->> 'name', r ->> 'receipt_no',
                           r ->> 'accession_no', r ->> 'code', r ->> 'label', r ->> 'month'), 160);
  insert into public.audit_log (school_id, actor_id, actor_name, action, entity, entity_id, label, fields)
  values (v_school, v_actor, coalesce(v_name, case when v_actor is null then 'Eternity or system' else 'Unknown user' end),
          case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
          tg_argv[0], r ->> 'id', v_label, v_fields);
  select s.university_id into v_uni from public.school s where s.id = v_school;
  select * into q from app.access_request();
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, action, entity, entity_id, label, diff, secret, ip, ua, country)
  values (v_school, v_uni, v_actor, coalesce(v_name, case when v_actor is null then 'Eternity or system' else 'Unknown user' end), v_role, 'change',
          case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
          tg_argv[0], r ->> 'id', v_label, v_diff, v_secret, q.ip, q.ua, q.country);
  return null;
end $$;

do $$
declare t record;
begin
  for t in select * from (values
    ('health_visit', 'Health room visit'), ('homework_file', 'Homework file'),
    ('file_policy', 'File settings'), ('staff_position', 'Position')
  ) as x(tbl, words)
  loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
      execute format('create trigger trg_log_change after insert or update or delete on public.%I
                      for each row execute function public.log_change(%L)', t.tbl, t.words);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------ marks: one row per statement
create or replace function public.log_marks_batch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_rows int; v_school bigint; v_uni bigint; v_after boolean := false; v_label text; v_sample jsonb;
  v_actor uuid := auth.uid(); v_name text; v_role text; q record;
  v_action text := case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end;
begin
  if current_setting('audit.quiet', true) = 'on' then return null; end if;
  if tg_table_name = 'mark' then
    if tg_op = 'DELETE' then
      select count(*), min(school_id) into v_rows, v_school from old_rows;
      select exists (select 1 from public.assessment a where a.id in (select assessment_id from old_rows) and a.is_published) into v_after;
      select left(string_agg(distinct a.name, ', '), 120) into v_label from public.assessment a where a.id in (select assessment_id from old_rows);
    elsif tg_op = 'UPDATE' then
      select count(*), min(n.school_id) into v_rows, v_school from new_rows n join old_rows o on o.id = n.id
       where (n.marks_obtained, n.grade, n.is_absent, n.is_exempt) is distinct from (o.marks_obtained, o.grade, o.is_absent, o.is_exempt);
      if coalesce(v_rows, 0) = 0 then return null; end if;
      select exists (select 1 from public.assessment a where a.id in (select assessment_id from old_rows) and a.is_published) into v_after;
      select left(string_agg(distinct a.name, ', '), 120) into v_label from public.assessment a where a.id in (select assessment_id from new_rows);
      select jsonb_agg(x) into v_sample from (
        select jsonb_build_object('student', n.student_id, 'old', coalesce(o.marks_obtained::text, o.grade, case when o.is_absent then 'absent' end),
                                  'new', coalesce(n.marks_obtained::text, n.grade, case when n.is_absent then 'absent' end)) x
          from new_rows n join old_rows o on o.id = n.id
         where (n.marks_obtained, n.grade, n.is_absent, n.is_exempt) is distinct from (o.marks_obtained, o.grade, o.is_absent, o.is_exempt)
         limit 20) s;
    else
      select count(*), min(school_id) into v_rows, v_school from new_rows;
      select left(string_agg(distinct a.name, ', '), 120) into v_label from public.assessment a where a.id in (select assessment_id from new_rows);
    end if;
  else  -- course_result
    if tg_op = 'DELETE' then
      select count(*), min(school_id), bool_or(published_at is not null) into v_rows, v_school, v_after from old_rows;
    elsif tg_op = 'UPDATE' then
      select count(*), min(n.school_id), bool_or(o.published_at is not null) into v_rows, v_school, v_after
        from new_rows n join old_rows o on o.id = n.id
       where (n.cia, n.ese, n.grade, n.point, n.passed, n.grace) is distinct from (o.cia, o.ese, o.grade, o.point, o.passed, o.grace);
      if coalesce(v_rows, 0) = 0 then return null; end if;
      select jsonb_agg(x) into v_sample from (
        select jsonb_build_object('student', n.student_id, 'old', o.grade, 'new', n.grade) x
          from new_rows n join old_rows o on o.id = n.id
         where (n.cia, n.ese, n.grade, n.point, n.passed, n.grace) is distinct from (o.cia, o.ese, o.grade, o.point, o.passed, o.grace)
         limit 20) s;
    else
      select count(*), min(school_id) into v_rows, v_school from new_rows;
    end if;
    v_label := 'Course results';
  end if;
  if coalesce(v_rows, 0) = 0 or v_school is null then return null; end if;
  if v_actor is not null then select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = v_actor; end if;
  select s.university_id into v_uni from public.school s where s.id = v_school;
  select * into q from app.access_request();
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, action, entity, label, detail, ip, ua, country)
  values (v_school, v_uni, v_actor, coalesce(v_name, case when v_actor is null then 'Eternity or system' else 'Unknown user' end), v_role,
          'change', v_action, case when tg_table_name = 'mark' then 'Marks' else 'Course results' end,
          left(coalesce(v_label, '') || ' (' || v_rows || case when v_rows = 1 then ' row)' else ' rows)' end, 200),
          jsonb_build_object('rows', v_rows, 'after_publish', coalesce(v_after, false), 'sample', coalesce(v_sample, '[]'::jsonb)),
          q.ip, q.ua, q.country);
  return null;
end $$;

drop trigger if exists trg_log_marks_ins on public.mark;
drop trigger if exists trg_log_marks_upd on public.mark;
drop trigger if exists trg_log_marks_del on public.mark;
create trigger trg_log_marks_ins after insert on public.mark referencing new table as new_rows for each statement execute function public.log_marks_batch();
create trigger trg_log_marks_upd after update on public.mark referencing old table as old_rows new table as new_rows for each statement execute function public.log_marks_batch();
create trigger trg_log_marks_del after delete on public.mark referencing old table as old_rows for each statement execute function public.log_marks_batch();
drop trigger if exists trg_log_results_ins on public.course_result;
drop trigger if exists trg_log_results_upd on public.course_result;
drop trigger if exists trg_log_results_del on public.course_result;
create trigger trg_log_results_ins after insert on public.course_result referencing new table as new_rows for each statement execute function public.log_marks_batch();
create trigger trg_log_results_upd after update on public.course_result referencing old table as old_rows new table as new_rows for each statement execute function public.log_marks_batch();
create trigger trg_log_results_del after delete on public.course_result referencing old table as old_rows for each statement execute function public.log_marks_batch();

-- ------------------------------------------------------------ exports, downloads, views, refusals
create or replace function public.log_access(p_kind text, p_entity text, p_entity_id text default null, p_label text default null, p_detail jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_uni bigint;
  v_actor uuid := auth.uid(); v_name text; v_role text; q record; v_n int;
begin
  if v_actor is null or v_school is null or p_kind not in ('export', 'download', 'view', 'refused') then return; end if;
  -- a sensitive page counts once per person per 10 minutes; a refusal once a minute
  if p_kind = 'view' and exists (select 1 from public.access_event e where e.school_id = v_school and e.actor_id = v_actor and e.kind = 'view'
        and e.entity = p_entity and e.entity_id is not distinct from p_entity_id and e.at > now() - interval '10 minutes') then return; end if;
  if p_kind = 'refused' and exists (select 1 from public.access_event e where e.school_id = v_school and e.actor_id = v_actor and e.kind = 'refused'
        and e.label is not distinct from left(p_label, 200) and e.at > now() - interval '1 minute') then return; end if;
  select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = v_actor;
  select s.university_id into v_uni from public.school s where s.id = v_school;
  select * into q from app.access_request();
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, entity, entity_id, label, detail, ip, ua, country, ok)
  values (v_school, v_uni, v_actor, coalesce(v_name, 'Unknown user'), v_role, p_kind, left(p_entity, 80), left(p_entity_id, 80), left(p_label, 200),
          p_detail, q.ip, q.ua, q.country, p_kind <> 'refused');
  -- bulk exports: the 10th export by one person in a day alerts the heads
  if p_kind = 'export' then
    select count(*) into v_n from public.access_event e where e.school_id = v_school and e.actor_id = v_actor and e.kind = 'export'
       and e.at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
    if v_n = 10 then
      perform app.access_alert(v_school, 'bulk_export:' || v_actor || ':' || (now() at time zone 'Asia/Kolkata')::date,
        'Many downloads by one person', coalesce(v_name, 'Someone') || ' has downloaded 10 reports or lists today.');
    end if;
  end if;
end $$;
revoke all on function public.log_access(text, text, text, text, jsonb) from public, anon;
grant execute on function public.log_access(text, text, text, text, jsonb) to authenticated;

-- the existing export logger (UDISE) also writes to the new log
create or replace function public.log_export(p_what text, p_scope text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin_scope(), false) then return; end if;
  insert into public.audit_log (school_id, actor_id, actor_name, action, entity, entity_id, label, fields)
  values (public.current_school_id(), auth.uid(), (select full_name from public.profile where id = auth.uid()), 'export', left(p_what, 40), null, left(coalesce(p_scope, ''), 120), '{}');
  perform public.log_access('export', left(p_what, 40), null, p_scope, null);
end $$;

-- ------------------------------------------------------------ sign-ins (called by the app's sign-in callbacks)
create or replace function public.access_log_sign_in(p_slug text, p_user uuid, p_email text, p_ok boolean, p_reason text,
                                                     p_ip text, p_ua text, p_country text, p_provider text, p_kind text default null)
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
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, entity, label, email, ip, ua, country, ok, detail)
  values (v_school, v_uni, p_user, coalesce(v_name, nullif(lower(p_email), '')), v_role, v_kind, 'Sign-in',
          case v_kind when 'sign_in' then 'Signed in with ' || coalesce(p_provider, 'Google') when 'sign_out' then 'Signed out'
               else 'Sign-in refused: ' || coalesce(p_reason, 'failed') end,
          nullif(lower(left(p_email, 200)), ''), v_ip, app.access_ua_family(p_ua), left(p_country, 2), v_kind <> 'sign_in_failed',
          case when p_reason is not null then jsonb_build_object('reason', left(p_reason, 80)) end);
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
revoke all on function public.access_log_sign_in(text, uuid, text, boolean, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.access_log_sign_in(text, uuid, text, boolean, text, text, text, text, text, text) to service_role;

-- ------------------------------------------------------------ reading the log
create or replace function public.access_log_me()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'can_view', app.access_can_view(public.current_school_id()),
    'can_configure', app.is_management() or app.is_principal(),
    'can_reveal', app.is_management() and coalesce(st.reveal_allowed, false),
    'central', public.current_university_id() is not null,
    'campuses', case when public.current_university_id() is not null then
       (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', coalesce(nullif(s.short_name, ''), s.name)) order by s.name), '[]')
          from public.school s where s.id in (select public.university_school_ids())) else '[]'::jsonb end,
    'settings', jsonb_build_object('office_can_view', coalesce(st.office_can_view, false), 'reveal_allowed', coalesce(st.reveal_allowed, false),
                                   'keep_changes_months', coalesce(st.keep_changes_months, 24), 'keep_views_months', coalesce(st.keep_views_months, 12)))
  from (select 1) one left join public.access_log_setting st on st.school_id = public.current_school_id();
$$;

-- The schools a request covers: one campus, or (p_school = -1) every campus for a central admin.
create or replace function app.access_scope(p_school bigint) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case
    when p_school = -1 and public.current_university_id() is not null then array(select public.university_school_ids())
    when p_school is null then case when app.access_can_view(public.current_school_id()) then array[public.current_school_id()] else '{}'::bigint[] end
    when app.access_can_view(p_school) then array[p_school]
    else '{}'::bigint[] end;
$$;

create or replace function public.access_events(
  p_school bigint default null, p_actor uuid default null, p_role text default null, p_kind text default null,
  p_entity text default null, p_q text default null, p_from timestamptz default null, p_to timestamptz default null,
  p_before_at timestamptz default null, p_before_id bigint default null, p_limit int default 50)
returns table (id bigint, at timestamptz, school_id bigint, campus text, actor_id uuid, actor_name text, actor_role text, kind text, action text,
               entity text, entity_id text, label text, diff jsonb, detail jsonb, email text, ip text, ua text, country text, ok boolean, masked boolean)
language sql stable security definer set search_path = '' as $$
  select e.id, e.at, e.school_id, coalesce(nullif(s.short_name, ''), s.name), e.actor_id, e.actor_name, e.actor_role, e.kind, e.action,
         e.entity, e.entity_id, e.label, e.diff, e.detail, e.email, host(e.ip), e.ua, e.country, e.ok, e.secret is not null
    from public.access_event e join public.school s on s.id = e.school_id
   where e.school_id = any(app.access_scope(p_school))
     and (p_actor is null or e.actor_id = p_actor)
     and (p_role is null or e.actor_role = p_role)
     and (p_kind is null or e.kind = p_kind or (p_kind = 'sign_ins' and e.kind in ('sign_in', 'sign_in_failed', 'sign_out')))
     and (p_entity is null or e.entity = p_entity)
     and (p_q is null or e.label ilike '%' || p_q || '%' or e.actor_name ilike '%' || p_q || '%' or e.email ilike '%' || p_q || '%')
     and (p_from is null or e.at >= p_from) and (p_to is null or e.at < p_to)
     and (p_before_at is null or (e.at, e.id) < (p_before_at, p_before_id))
     and e.at > now() - interval '7 years'
   order by e.at desc, e.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 5000);
$$;

-- People and record types to filter by
create or replace function public.access_facets(p_school bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', x.actor_id, 'name', x.actor_name, 'role', x.actor_role) order by x.actor_name)
                         from (select distinct on (e.actor_id) e.actor_id, e.actor_name, e.actor_role from public.access_event e
                                where e.school_id = any(app.access_scope(p_school)) and e.actor_id is not null and e.at > now() - interval '90 days'
                                order by e.actor_id, e.at desc limit 1000) x), '[]'),
    'entities', coalesce((select jsonb_agg(distinct e.entity) from public.access_event e
                           where e.school_id = any(app.access_scope(p_school)) and e.entity is not null and e.at > now() - interval '90 days'), '[]'));
$$;

-- Management sees a masked value (when the institution allows it); the look itself is logged.
create or replace function public.access_reveal(p_id bigint, p_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_school bigint; v_name text; v_role text; q record;
begin
  select e.secret, e.school_id into v, v_school from public.access_event e where e.id = p_id and e.at = p_at;
  if v_school is null or not app.access_can_view(v_school) or not app.is_management()
     or not coalesce((select s.reveal_allowed from public.access_log_setting s where s.school_id = v_school), false) then
    raise exception 'Only management can see hidden values, and only where the institution allows it.';
  end if;
  select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = auth.uid();
  select * into q from app.access_request();
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, entity, entity_id, label, ip, ua, country)
  select v_school, s.university_id, auth.uid(), v_name, v_role, 'reveal', 'Access log', p_id::text, 'Looked at hidden values of entry ' || p_id, q.ip, q.ua, q.country
    from public.school s where s.id = v_school;
  return v;
end $$;

create or replace function public.access_log_settings_save(p_office_can_view boolean, p_reveal_allowed boolean, p_keep_changes int, p_keep_views int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (app.is_management() or app.is_principal()) then raise exception 'Only management or the principal can change who sees the access log.'; end if;
  -- only management may switch on revealing hidden values
  if p_reveal_allowed and not app.is_management()
     and not coalesce((select s.reveal_allowed from public.access_log_setting s where s.school_id = public.current_school_id()), false) then
    raise exception 'Only management can allow hidden values to be shown.';
  end if;
  insert into public.access_log_setting (school_id, office_can_view, reveal_allowed, keep_changes_months, keep_views_months, updated_at)
  values (public.current_school_id(), coalesce(p_office_can_view, false), coalesce(p_reveal_allowed, false),
          least(greatest(coalesce(p_keep_changes, 24), 6), 84), least(greatest(coalesce(p_keep_views, 12), 3), 84), now())
  on conflict (school_id) do update set office_can_view = excluded.office_can_view, reveal_allowed = excluded.reveal_allowed,
    keep_changes_months = excluded.keep_changes_months, keep_views_months = excluded.keep_views_months, updated_at = now();
end $$;

-- ------------------------------------------------------------ nightly roll-up and insights
create table if not exists public.access_daily (
  school_id  bigint not null references public.school(id) on delete cascade,
  day        date not null,
  actor_id   uuid,
  actor_name text,
  actor_role text,
  kind       text not null,
  n          int not null,
  odd_n      int not null,
  failed_n   int not null,
  sensitive_n int not null default 0,
  after_publish_n int not null default 0
);
create unique index if not exists access_daily_key on public.access_daily (school_id, day, coalesce(actor_id, '00000000-0000-0000-0000-000000000000'::uuid), kind);
create index if not exists access_daily_school_day on public.access_daily (school_id, day desc);
alter table public.access_daily enable row level security;
revoke all on public.access_daily from anon, authenticated;
grant all on public.access_daily to service_role;

-- records whose views/changes count as sensitive
create or replace function app.access_sensitive(p_entity text) returns boolean
language sql immutable as $$
  select coalesce(p_entity in ('Student profile', 'Student identity', 'Health room visit', 'Marks', 'Course results', 'Marks sheet',
                               'Fee ledger', 'Fee payment', 'Fee invoice', 'Staff member', 'Access log', 'Payment gateway'), false);
$$;

create or replace function public.access_rollup(p_day date) returns int
language plpgsql security definer set search_path = '' as $$
declare v_from timestamptz := p_day::timestamp at time zone 'Asia/Kolkata'; v_n int;
begin
  delete from public.access_daily where day = p_day;
  insert into public.access_daily (school_id, day, actor_id, actor_name, actor_role, kind, n, odd_n, failed_n, sensitive_n, after_publish_n)
  select e.school_id, p_day, e.actor_id, max(e.actor_name), max(e.actor_role), e.kind, count(*),
         count(*) filter (where extract(hour from e.at at time zone 'Asia/Kolkata') >= 22 or extract(hour from e.at at time zone 'Asia/Kolkata') < 6),
         count(*) filter (where not e.ok),
         count(*) filter (where app.access_sensitive(e.entity) and e.kind in ('view', 'export', 'download', 'reveal', 'change')),
         count(*) filter (where (e.detail ->> 'after_publish')::boolean)
    from public.access_event e
   where e.at >= v_from and e.at < v_from + interval '1 day'
   group by e.school_id, e.actor_id, e.kind;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.access_insights(p_school bigint default null, p_days int default 7)
returns jsonb language sql stable security definer set search_path = '' as $$
  with sc as (select unnest(app.access_scope(p_school)) id),
  d as (
    select a.actor_id, a.actor_name, a.actor_role, a.kind, a.n, a.odd_n, a.failed_n, a.sensitive_n, a.after_publish_n
      from public.access_daily a
     where a.school_id in (select id from sc) and a.day >= (now() at time zone 'Asia/Kolkata')::date - least(greatest(p_days, 1), 90)
       and a.day < (now() at time zone 'Asia/Kolkata')::date
    union all  -- today, live
    select e.actor_id, e.actor_name, e.actor_role, e.kind, 1,
           (extract(hour from e.at at time zone 'Asia/Kolkata') >= 22 or extract(hour from e.at at time zone 'Asia/Kolkata') < 6)::int,
           (not e.ok)::int, (app.access_sensitive(e.entity) and e.kind in ('view', 'export', 'download', 'reveal', 'change'))::int,
           coalesce((e.detail ->> 'after_publish')::boolean, false)::int
      from public.access_event e
     where e.school_id in (select id from sc) and e.at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
  )
  select jsonb_build_object(
    'days', least(greatest(p_days, 1), 90),
    'total', (select coalesce(sum(n), 0) from d),
    'sign_ins', (select coalesce(sum(n), 0) from d where kind = 'sign_in'),
    'failed', (select coalesce(sum(n), 0) from d where kind = 'sign_in_failed'),
    'exports', (select coalesce(sum(n), 0) from d where kind in ('export', 'download')),
    'refused', (select coalesce(sum(n), 0) from d where kind = 'refused'),
    'odd_hours', (select coalesce(sum(odd_n), 0) from d where kind <> 'sign_in_failed'),
    'sensitive', (select coalesce(sum(sensitive_n), 0) from d),
    'after_publish', (select coalesce(sum(after_publish_n), 0) from d),
    'most_active', (select coalesce(jsonb_agg(x), '[]') from (select actor_id, max(actor_name) name, max(actor_role) role, sum(n) n
                     from d where actor_id is not null group by actor_id order by sum(n) desc limit 5) x),
    'odd_people', (select coalesce(jsonb_agg(x), '[]') from (select actor_id, max(actor_name) name, sum(odd_n) n
                     from d where actor_id is not null and odd_n > 0 and kind <> 'sign_in_failed' group by actor_id order by sum(odd_n) desc limit 5) x),
    'exporters', (select coalesce(jsonb_agg(x), '[]') from (select actor_id, max(actor_name) name, sum(n) n
                     from d where kind in ('export', 'download') and actor_id is not null group by actor_id order by sum(n) desc limit 5) x),
    'sensitive_people', (select coalesce(jsonb_agg(x), '[]') from (select actor_id, max(actor_name) name, max(actor_role) role, sum(sensitive_n) n
                     from d where sensitive_n > 0 and actor_id is not null group by actor_id order by sum(sensitive_n) desc limit 5) x),
    'by_role', (select coalesce(jsonb_agg(x), '[]') from (select coalesce(actor_role, 'unknown') role, sum(n) n, count(distinct actor_id) people
                     from d group by coalesce(actor_role, 'unknown') order by sum(n) desc) x),
    'failed_bursts', (select coalesce(jsonb_agg(x), '[]') from (
                     select coalesce(e.email, host(e.ip)) who, count(*) n, max(e.at) last_at
                       from public.access_event e
                      where e.school_id in (select id from sc) and e.kind = 'sign_in_failed' and e.at > now() - make_interval(days => least(greatest(p_days, 1), 90))
                      group by coalesce(e.email, host(e.ip)), date_trunc('hour', e.at) having count(*) >= 5 order by max(e.at) desc limit 10) x));
$$;

-- nightly: partitions, yesterday's roll-up, retention
create or replace function public.run_access_log() returns text
language plpgsql security definer set search_path = '' as $$
declare v_rows int; v_del int := 0; r record; v_old text;
begin
  perform app.access_ensure_partitions();
  v_rows := public.access_rollup((now() at time zone 'Asia/Kolkata')::date - 1);
  perform set_config('access.purge', 'on', true);
  for r in select s.id, coalesce(st.keep_changes_months, 24) kc, coalesce(st.keep_views_months, 12) kv
             from public.school s left join public.access_log_setting st on st.school_id = s.id loop
    with gone as (
      delete from public.access_event e
       where (e.id, e.at) in (select x.id, x.at from public.access_event x
                         where x.school_id = r.id and x.at < now() - interval '3 months'
                           and ((x.kind in ('view', 'sign_in', 'sign_out', 'refused') and x.at < now() - make_interval(months => r.kv))
                             or x.at < now() - make_interval(months => r.kc))
                         limit 5000)
      returning 1)
    select v_del + count(*) into v_del from gone;
  end loop;
  -- whole months older than the longest allowed keep (7 years) are dropped
  for v_old in select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid
                where i.inhparent = 'public.access_event'::regclass and c.relname ~ '^access_event_[0-9]{4}_[0-9]{2}$'
                  and to_date(substr(c.relname, 14), 'YYYY_MM') < (now() - interval '7 years')::date loop
    execute format('drop table public.%I', v_old);
  end loop;
  delete from public.access_daily where day < (now() - interval '7 years')::date;
  return format('rolled up %s, removed %s', v_rows, v_del);
end $$;
revoke all on function public.run_access_log(), public.access_rollup(date) from public, anon, authenticated;
grant execute on function public.run_access_log(), public.access_rollup(date) to service_role;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'access-log';
  perform cron.schedule('access-log', '0 21 * * *', 'select public.run_access_log()');   -- 02:30 IST
exception when others then raise notice 'cron not scheduled: %', sqlerrm;
end $$;

revoke all on function public.access_log_me(), public.access_events(bigint, uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, bigint, int),
  public.access_facets(bigint), public.access_reveal(bigint, timestamptz), public.access_log_settings_save(boolean, boolean, int, int),
  public.access_insights(bigint, int) from public, anon;
grant execute on function public.access_log_me(), public.access_events(bigint, uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, bigint, int),
  public.access_facets(bigint), public.access_reveal(bigint, timestamptz), public.access_log_settings_save(boolean, boolean, int, int),
  public.access_insights(bigint, int) to authenticated;

commit;
