-- 0312: open API (/api/v1) and webhooks for Eternity HR.
--   hr.api_key / api_key_use   keys per organisation (stored only as a SHA-256 hash), scopes, optional IP allow-list, expiry, last used, rate window
--   hr.api_idem                answers kept 24 h for the Idempotency-Key header on writes
--   hr.api_call                the ONE call each API request makes (service role only): checks key, IP, scope, rate limit, does the work, logs it
--   hr.webhook_endpoint        customer HTTPS endpoints with chosen events; signing secret kept in Vault
--   hr.webhook_delivery        outbox + delivery log in one table (retries with backoff, dead after 8 tries)
--   hr.webhook_dispatch        sends due deliveries with pg_net (enabled here) and settles the answers; run every minute by pg_cron, and by "Run now" on the page
-- Signature: X-Eternity-Signature: v1=hex(HMAC_SHA256(secret, timestamp + "." + raw body)), X-Eternity-Timestamp (unix seconds), each retry signed afresh.
-- Never exposed: PAN, bank, Aadhaar, date of birth, personal email, leave reasons, salary (payroll scope only, only while the key's creator can still see pay).
begin;

create extension if not exists pg_net;

-- the punch source list gains 'api' (live list: web, qr, device, import)
alter table hr.punch drop constraint if exists punch_source_check;
alter table hr.punch add constraint punch_source_check check (source = any (array['web', 'qr', 'device', 'import', 'api']));

-- ------------------------------------------------------------------ tables
create table if not exists hr.api_key (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  key_hash   text not null unique,
  key_hint   text not null,
  scopes     text[] not null check (cardinality(scopes) between 1 and 12),
  ip_allow   cidr[],
  expires_at timestamptz,
  revoked_at timestamptz,
  pay_ok     boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists api_key_org on hr.api_key (org_id);

create table if not exists hr.api_key_use (
  key_id       bigint primary key references hr.api_key(id) on delete cascade,
  org_id       uuid not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);

create table if not exists hr.api_idem (
  key_id     bigint not null references hr.api_key(id) on delete cascade,
  idem       text not null check (char_length(idem) between 1 and 80),
  req_hash   text not null,
  status     integer not null,
  body       jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem)
);
create index if not exists api_idem_old on hr.api_idem (created_at);

create table if not exists hr.webhook_endpoint (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  url             text not null check (char_length(url) <= 500),
  description     text check (description is null or char_length(description) <= 120),
  events          text[] not null check (cardinality(events) between 1 and 20),
  secret_id       uuid,
  secret_hint     text not null default '',
  active          boolean not null default true,
  fail_streak     integer not null default 0,
  disabled_reason text,
  disabled_at     timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, id)
);
create index if not exists webhook_endpoint_org on hr.webhook_endpoint (org_id) where active;

create table if not exists hr.webhook_delivery (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  endpoint_id     bigint not null references hr.webhook_endpoint(id) on delete cascade,
  event_id        uuid not null,
  event           text not null,
  payload         jsonb not null,
  status          text not null default 'pending' check (status in ('pending', 'sending', 'delivered', 'dead')),
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  request_id      bigint,
  sent_at         timestamptz,
  http_status     integer,
  last_error      text,
  created_at      timestamptz not null default now(),
  delivered_at    timestamptz
);
create index if not exists webhook_delivery_due on hr.webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists webhook_delivery_org on hr.webhook_delivery (org_id, id desc);

alter table hr.api_key enable row level security;
alter table hr.api_key_use enable row level security;
alter table hr.api_idem enable row level security;
alter table hr.webhook_endpoint enable row level security;
alter table hr.webhook_delivery enable row level security;
drop policy if exists api_key_read on hr.api_key;
create policy api_key_read on hr.api_key for select to authenticated using (hr.has_role(org_id, 'owner') or hr.has_role(org_id, 'hr_head'));
drop policy if exists api_key_use_read on hr.api_key_use;
create policy api_key_use_read on hr.api_key_use for select to authenticated using (hr.has_role(org_id, 'owner') or hr.has_role(org_id, 'hr_head'));
drop policy if exists webhook_endpoint_read on hr.webhook_endpoint;
create policy webhook_endpoint_read on hr.webhook_endpoint for select to authenticated using (hr.has_role(org_id, 'owner') or hr.has_role(org_id, 'hr_head'));
drop policy if exists webhook_delivery_read on hr.webhook_delivery;
create policy webhook_delivery_read on hr.webhook_delivery for select to authenticated using (hr.has_role(org_id, 'owner') or hr.has_role(org_id, 'hr_head'));

revoke all on hr.api_key, hr.api_key_use, hr.api_idem, hr.webhook_endpoint, hr.webhook_delivery from public, anon, authenticated;
grant select (id, org_id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, pay_ok, created_by, created_at) on hr.api_key to authenticated;
grant select on hr.api_key_use to authenticated;
grant select (id, org_id, url, description, events, secret_hint, active, fail_streak, disabled_reason, disabled_at, created_at) on hr.webhook_endpoint to authenticated;
grant select (id, org_id, endpoint_id, event_id, event, status, attempts, next_attempt_at, http_status, last_error, created_at, delivered_at) on hr.webhook_delivery to authenticated;
grant select, insert, update, delete on hr.api_key, hr.api_key_use, hr.api_idem, hr.webhook_endpoint, hr.webhook_delivery to service_role;
grant usage, select on all sequences in schema hr to service_role;
select hr.attach_write_guard('hr.api_key'), hr.attach_audit('hr.api_key'),
       hr.attach_write_guard('hr.webhook_endpoint'), hr.attach_audit('hr.webhook_endpoint');

-- ------------------------------------------------------------------ helpers
create or replace function hr._api_scopes() returns text[] language sql immutable as $$
  select array['employees:read', 'employees:write', 'attendance:read', 'attendance:write', 'leave:read', 'leave:write',
               'payroll:read', 'departments:read', 'holidays:read']
$$;
create or replace function hr._webhook_events() returns text[] language sql immutable as $$
  select array['employee.created', 'employee.updated', 'employee.left', 'leave.requested', 'leave.approved', 'leave.rejected',
               'attendance.recorded', 'payroll.approved', 'payroll.paid', 'candidate.hired']
$$;

-- Does this person (a key's or endpoint's creator) still hold a role that may see pay, and still belong to the organisation?
create or replace function hr._api_pay_ok(p_org uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_user is not null
    and exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_user and m.status = 'active')
    and (exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = p_user and g.role in ('payroll', 'hr_head', 'accounts'))
         or exists (select 1 from hr.team t where t.org_id = p_org and t.user_id = p_user)), false)
$$;

-- Only public HTTPS addresses with a host name (no IP numbers, localhost, internal names, user names or odd ports).
create or replace function hr._webhook_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 500
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s#]*)?$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '^[0-9.]+$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)'
$$;

-- Cuts one extra row off a list (fetched limit + 1) and names the cursor.
create or replace function hr._api_page(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then (p_rows -> (p_lim - 1)) ->> 'id' end)
$$;

create or replace function hr._api_err(p_status integer, p_code text, p_msg text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status', p_status, 'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_msg)))
$$;

-- ------------------------------------------------------------------ keys: create / revoke
create or replace function hr.api_key_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_expires timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text := 'ehr_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ips cidr[]; v_sc text[]; v_pay boolean;
begin
  if not (coalesce(hr.has_role(p_org, 'owner'), false) or coalesce(hr.has_role(p_org, 'hr_head'), false)) then
    raise exception 'Only the owner or an HR Head can create API keys'; end if;
  v_key := left(v_key, 52);                                   -- ehr_ + 48 hex
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (hr._api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  v_pay := coalesce(hr.can_see_pay(p_org, null), false);
  if 'payroll:read' = any (v_sc) and not v_pay then raise exception 'Only someone who can see pay (HR Head, Payroll, Accounts) can create a key with payroll access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if (select count(*) from hr.api_key k where k.org_id = p_org and k.revoked_at is null) >= 20 then raise exception 'At most 20 active keys; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into hr.api_key (org_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, pay_ok)
  values (p_org, btrim(p_name), encode(sha256(convert_to(v_key, 'utf8')), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, v_pay) returning id into v_id;
  insert into hr.api_key_use (key_id, org_id) values (v_id, p_org);
  perform hr.log_event(p_org, 'change', 'api_key_created', 'api_key', v_id::text, btrim(p_name), null, jsonb_build_object('scopes', v_sc));
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function hr.api_key_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not (coalesce(hr.has_role(p_org, 'owner'), false) or coalesce(hr.has_role(p_org, 'hr_head'), false)) then raise exception 'Only the owner or an HR Head can revoke API keys'; end if;
  update hr.api_key set revoked_at = now() where org_id = p_org and id = p_id and revoked_at is null returning name into v_name;
  if v_name is null then raise exception 'Key not found or already revoked'; end if;
  perform hr.log_event(p_org, 'change', 'api_key_revoked', 'api_key', p_id::text, v_name, null, null);
end $$;

-- ------------------------------------------------------------------ webhooks: endpoints
create or replace function hr._webhook_head(p_org uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(hr.has_role(p_org, 'owner'), false) or coalesce(hr.has_role(p_org, 'hr_head'), false)) then
    raise exception 'Only the owner or an HR Head can manage webhooks'; end if;
end $$;

create or replace function hr.webhook_endpoint_add(p_org uuid, p_url text, p_events text[], p_desc text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ev text[]; v_sid uuid;
begin
  perform hr._webhook_head(p_org);
  if not hr._webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (hr._webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from hr.webhook_endpoint w where w.org_id = p_org) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'hrwh:' || p_org || ':' || gen_random_uuid(), 'Eternity HR webhook signing secret');
  insert into hr.webhook_endpoint (org_id, url, description, events, secret_id, secret_hint)
  values (p_org, btrim(p_url), nullif(btrim(p_desc), ''), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  perform hr.log_event(p_org, 'change', 'webhook_added', 'webhook_endpoint', v_id::text, btrim(p_url), null, jsonb_build_object('events', v_ev));
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function hr.webhook_endpoint_update(p_org uuid, p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev text[]; v_url text;
begin
  perform hr._webhook_head(p_org);
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (hr._webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update hr.webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.org_id = p_org and w.id = p_id returning w.url into v_url;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform hr.log_event(p_org, 'change', 'webhook_changed', 'webhook_endpoint', p_id::text, v_url, null, null);
end $$;

create or replace function hr.webhook_endpoint_rotate(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_sid uuid; v_url text;
begin
  perform hr._webhook_head(p_org);
  select w.secret_id, w.url into v_sid, v_url from hr.webhook_endpoint w where w.org_id = p_org and w.id = p_id;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update hr.webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  perform hr.log_event(p_org, 'change', 'webhook_secret_renewed', 'webhook_endpoint', p_id::text, v_url, null, null);
  return v_sec;
end $$;

create or replace function hr.webhook_endpoint_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_sid uuid;
begin
  perform hr._webhook_head(p_org);
  delete from hr.webhook_endpoint where org_id = p_org and id = p_id returning url, secret_id into v_url, v_sid;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'hrwh:' || p_org || ':%'; end if;
  perform hr.log_event(p_org, 'change', 'webhook_removed', 'webhook_endpoint', p_id::text, v_url, null, null);
end $$;

-- ------------------------------------------------------------------ events: queue
-- One delivery row per matching, active endpoint. p_pay is merged only for endpoints whose creator may still see pay.
create or replace function hr.webhook_emit(p_org uuid, p_event text, p_data jsonb, p_pay jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid();
begin
  insert into hr.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, p_event,
         jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'org_id', p_org,
                            'data', case when p_pay is not null and hr._api_pay_ok(p_org, w.created_by) then p_data || p_pay else p_data end)
    from hr.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events);
end $$;

create or replace function hr._webhook_wanted(p_org uuid, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events))
$$;

create or replace function hr.webhook_test(p_org uuid, p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  perform hr._webhook_head(p_org);
  insert into hr.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(), 'org_id', p_org,
         'data', jsonb_build_object('message', 'This is a test event from Eternity HR.'))
    from hr.webhook_endpoint w where w.org_id = p_org and w.id = p_id returning id into v_d;
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform hr.webhook_dispatch(p_org);
  return v_d;
end $$;

-- Sends a failed or dead delivery again.
create or replace function hr.webhook_redeliver(p_org uuid, p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._webhook_head(p_org);
  update hr.webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where org_id = p_org and id = p_delivery and status = 'dead'
     and exists (select 1 from hr.webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform hr.webhook_dispatch(p_org);
end $$;

-- ------------------------------------------------------------------ triggers that queue events (never fail the real write)
create or replace function hr.wh_trg_employee() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ch text[];
begin
  begin
    if tg_op = 'INSERT' then
      if hr._webhook_wanted(new.org_id, 'employee.created') then
        perform hr.webhook_emit(new.org_id, 'employee.created', jsonb_build_object('employee', jsonb_build_object(
          'id', new.id, 'code', new.code, 'full_name', new.full_name, 'email', new.email, 'department_id', new.department_id, 'status', new.status)));
      end if;
    elsif new.status = 'left' and old.status is distinct from 'left' then
      if hr._webhook_wanted(new.org_id, 'employee.left') then
        perform hr.webhook_emit(new.org_id, 'employee.left', jsonb_build_object('employee', jsonb_build_object(
          'id', new.id, 'code', new.code, 'full_name', new.full_name, 'date_of_leaving', new.date_of_leaving)));
      end if;
    elsif hr._webhook_wanted(new.org_id, 'employee.updated') then
      select array_agg(k order by k) into v_ch from (
        select 'full_name' k where new.full_name is distinct from old.full_name
        union all select 'email' where new.email is distinct from old.email
        union all select 'phone' where new.phone is distinct from old.phone
        union all select 'department_id' where new.department_id is distinct from old.department_id
        union all select 'designation_id' where new.designation_id is distinct from old.designation_id
        union all select 'manager_id' where new.manager_id is distinct from old.manager_id
        union all select 'employment_type' where new.employment_type is distinct from old.employment_type
        union all select 'location_id' where new.location_id is distinct from old.location_id
        union all select 'grade' where new.grade is distinct from old.grade
        union all select 'status' where new.status is distinct from old.status) c;
      if v_ch is not null then
        perform hr.webhook_emit(new.org_id, 'employee.updated', jsonb_build_object('changed', to_jsonb(v_ch), 'employee', jsonb_build_object(
          'id', new.id, 'code', new.code, 'full_name', new.full_name, 'email', new.email, 'department_id', new.department_id, 'status', new.status)));
      end if;
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on hr.employee;
create trigger zz_webhook after insert or update on hr.employee for each row execute function hr.wh_trg_employee();

create or replace function hr.wh_trg_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ev text;
begin
  begin
    v_ev := case when tg_op = 'INSERT' then 'leave.requested'
                 when new.status is distinct from old.status and new.status = 'approved' then 'leave.approved'
                 when new.status is distinct from old.status and new.status = 'rejected' then 'leave.rejected' end;
    if v_ev is not null and hr._webhook_wanted(new.org_id, v_ev) then
      perform hr.webhook_emit(new.org_id, v_ev, jsonb_build_object('leave_request', jsonb_build_object(
        'id', new.id, 'employee_id', new.employee_id, 'leave_type_id', new.leave_type_id, 'from_date', new.from_date, 'to_date', new.to_date,
        'half_day', new.half_day, 'days', new.days, 'status', new.status)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on hr.leave_request;
create trigger zz_webhook after insert or update of status on hr.leave_request for each row execute function hr.wh_trg_leave();

create or replace function hr.wh_trg_payroll() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ev text;
begin
  begin
    v_ev := case when new.status = 'approved' then 'payroll.approved' when new.status = 'paid' then 'payroll.paid' end;
    if v_ev is not null and new.status is distinct from old.status and hr._webhook_wanted(new.org_id, v_ev) then
      perform hr.webhook_emit(new.org_id, v_ev,
        jsonb_build_object('payroll_run', jsonb_build_object('id', new.id, 'month', new.month, 'status', new.status, 'employee_count', new.employee_count)),
        jsonb_build_object('totals', jsonb_build_object('gross', new.total_gross, 'deduction', new.total_deduction, 'net', new.total_net)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on hr.payroll_run;
create trigger zz_webhook after update of status on hr.payroll_run for each row execute function hr.wh_trg_payroll();

create or replace function hr.wh_trg_hired() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.stage = 'hired' and old.stage is distinct from 'hired' and hr._webhook_wanted(new.org_id, 'candidate.hired') then
      perform hr.webhook_emit(new.org_id, 'candidate.hired', jsonb_build_object('application', jsonb_build_object(
        'id', new.id, 'opening_id', new.opening_id, 'applicant_id', new.applicant_id, 'employee_id', new.hired_employee_id)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on hr.application;
create trigger zz_webhook after update of stage on hr.application for each row execute function hr.wh_trg_hired();

-- One event per organisation per insert statement (a machine pushing 500 punches is one event, not 500).
create or replace function hr.wh_trg_punch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.org_id, count(*) c, count(distinct n.employee_id) e, min(n.punched_at) a, max(n.punched_at) b, min(n.source) s
               from new_rows n group by n.org_id loop
      if hr._webhook_wanted(r.org_id, 'attendance.recorded') then
        perform hr.webhook_emit(r.org_id, 'attendance.recorded', jsonb_build_object('punches', r.c, 'employees', r.e, 'first_at', r.a, 'last_at', r.b, 'source', r.s));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on hr.punch;
create trigger zz_webhook after insert on hr.punch referencing new table as new_rows for each statement execute function hr.wh_trg_punch();

-- ------------------------------------------------------------------ delivery (pg_net + pg_cron)
-- Settles answers of sent requests, then sends due ones. p_org null = every organisation (cron).
create or replace function hr.webhook_dispatch(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare dl record; v_ts bigint := extract(epoch from now())::bigint; v_body text; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  -- 1. settle: a 2xx answer delivers; anything else (or no answer within 10 minutes) retries with growing delay, dead after 8 tries
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg,
           (r.status_code between 200 and 299) as ok
      from hr.webhook_delivery d
      left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_org is null or d.org_id = p_org) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update hr.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end,
      http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update hr.webhook_endpoint w set
    fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x
  where w.id = x.endpoint_id;
  -- an address that keeps failing is switched off; what was waiting for it is marked failed (can be sent again after switching on)
  with off as (
    update hr.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_org is null or w.org_id = p_org) returning w.id)
  update hr.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);

  -- 2. send what is due
  for dl in
    select q.id, q.event, q.event_id, q.payload, q.attempts, w.url, w.secret_id
      from hr.webhook_delivery q join hr.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_org is null or q.org_id = p_org)
     order by q.next_attempt_at limit 100 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then
      update hr.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id;
      continue;
    end if;
    v_body := dl.payload::text;                       -- pg_net sends exactly this text
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || v_body, v_sec, 'sha256'), 'hex');
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'EternityHR-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update hr.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function hr.webhook_dispatch(uuid) from public, anon, authenticated;
grant execute on function hr.webhook_dispatch(uuid) to service_role;

-- "Run now" on the Developer page.
create or replace function hr.webhook_sweep(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._webhook_head(p_org);
  return hr.webhook_dispatch(p_org);
end $$;

-- ------------------------------------------------------------------ the API call
create or replace function hr.api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k hr.api_key; u hr.api_key_use; v_res jsonb; v_lim integer; v_cur bigint; v_since timestamptz; v_id bigint;
  v_act text; v_entity text; v_write boolean := p_method in ('POST', 'PATCH'); v_scope text; v_rows jsonb; v_rh text; v_kind text := 'view';
  v_from date; v_to date; v_emp bigint; v_acc integer; v_rej jsonb; v_status integer := 200;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], ''); v_p3 text := lower(coalesce(p_path[3], ''));
  v_limit constant integer := 300; v_run hr.payroll_run; v_year integer; v_prev text; v_tmp bigint; v_cnt integer;
begin
  if p_token is null or p_token !~ '^ehr_[0-9a-f]{48}$' then return hr._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from hr.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return hr._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if not hr.subscribed(k.org_id) then return hr._api_err(403, 'not_subscribed', 'This organisation does not have an active Eternity HR plan'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return hr._api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  insert into hr.api_key_use (key_id, org_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.org_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = hr.api_key_use.total + 1,
    win_count = case when hr.api_key_use.win_start is null or hr.api_key_use.win_start < now() - interval '1 minute' then 1 else hr.api_key_use.win_count + 1 end,
    win_start = case when hr.api_key_use.win_start is null or hr.api_key_use.win_start < now() - interval '1 minute' then now() else hr.api_key_use.win_start end
  returning * into u;
  if u.win_count > v_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', v_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || v_limit || ' a minute per key')));
  end if;

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    v_cur := coalesce(nullif(p_q ->> 'cursor', '')::bigint, 0);
    v_since := nullif(p_q ->> 'updated_since', '')::timestamptz;
    v_from := nullif(p_q ->> 'from', '')::date; v_to := nullif(p_q ->> 'to', '')::date;
    v_emp := nullif(p_q ->> 'employee_id', '')::bigint;
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
  exception when others then return hr._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, updated_since, from, to, employee_id)'); end;

  -- ---- route to scope
  v_entity := 'api:' || v_p1 || case when v_p2 <> '' and v_id is null then '/' || left(v_p2, 30) else '' end;
  v_scope := case
    when v_p1 = 'whoami' and p_method = 'GET' then ''
    when v_p1 = 'employees' and p_method = 'GET' then 'employees:read'
    when v_p1 = 'employees' and v_write then 'employees:write'
    when v_p1 = 'departments' and p_method = 'GET' then 'departments:read'
    when v_p1 = 'holidays' and p_method = 'GET' then 'holidays:read'
    when v_p1 in ('leave-types', 'leave-requests') and p_method = 'GET' then 'leave:read'
    when v_p1 = 'leave-requests' and p_method = 'POST' then 'leave:write'
    when v_p1 = 'attendance' and v_p2 = 'punches' and p_method = 'POST' then 'attendance:write'
    when v_p1 = 'attendance' and p_method = 'GET' then 'attendance:read'
    when v_p1 = 'payroll' and p_method = 'GET' then 'payroll:read'
    else null end;
  if v_scope is null then return hr._api_err(404, 'not_found', 'No such endpoint'); end if;

  v_act := case when v_write then 'api_write' else 'api_read' end;
  if v_scope = 'payroll:read' then v_kind := 'salary_view'; end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then
    insert into hr.access_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua)
    values (k.org_id, 'API key: ' || k.name, 'refused', 'api_refused', v_entity, null, left(k.name || ' needs ' || v_scope, 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    return hr._api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access');
  end if;
  if v_scope = 'payroll:read' and not hr._api_pay_ok(k.org_id, k.created_by) then
    insert into hr.access_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua)
    values (k.org_id, 'API key: ' || k.name, 'refused', 'api_refused', v_entity, null, left(k.name || ' payroll refused: creator cannot see pay now', 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    return hr._api_err(403, 'pay_not_allowed', 'The person who created this key can no longer see pay, so payroll data is closed');
  end if;

  -- ---- idempotency for writes
  if v_write and p_idem is not null then
    if char_length(p_idem) > 80 then return hr._api_err(400, 'bad_idempotency_key', 'Idempotency-Key is at most 80 characters'); end if;
    v_rh := encode(sha256(convert_to(p_method || ' ' || array_to_string(p_path, '/') || ' ' || coalesce(p_body::text, ''), 'utf8')), 'hex');
    select jsonb_build_object('status', i.status, 'body', i.body, 'replay', true), i.req_hash into v_res, v_prev from hr.api_idem i where i.key_id = k.id and i.idem = p_idem;
    if v_res is not null then
      if v_prev is distinct from v_rh then return hr._api_err(422, 'idempotency_conflict', 'This Idempotency-Key was already used with a different request'); end if;
      return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
    end if;
  end if;

  begin
    -- ================================================================== reads
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at),
        'organisation', (select o.name from core.organisation o where o.id = k.org_id)));

    elsif v_p1 = 'employees' and p_method = 'GET' then
      if v_id is not null then
        select to_jsonb(r) into v_res from (
          select e.id, e.code, e.full_name, e.email, e.phone, e.department_id, d.name as department, e.designation_id, e.manager_id, e.employment_type, e.status,
                 e.gender, e.location_id, e.grade, e.staff_category, e.date_of_joining, e.date_of_leaving, e.probation_end, e.confirmation_date, e.created_at, e.updated_at
            from hr.employee e left join hr.department d on d.id = e.department_id where e.org_id = k.org_id and e.id = v_id) r;
        if v_res is null then v_res := hr._api_err(404, 'not_found', 'Employee not found'); else v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_res)); end if;
      else
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select e.id, e.code, e.full_name, e.email, e.phone, e.department_id, d.name as department, e.designation_id, e.manager_id, e.employment_type, e.status,
                 e.gender, e.location_id, e.grade, e.staff_category, e.date_of_joining, e.date_of_leaving, e.probation_end, e.confirmation_date, e.created_at, e.updated_at
            from hr.employee e left join hr.department d on d.id = e.department_id
           where e.org_id = k.org_id and e.id > v_cur and (v_since is null or e.updated_at >= v_since)
             and (p_q ->> 'status' is null or e.status = p_q ->> 'status')
             and (p_q ->> 'department_id' is null or e.department_id = (p_q ->> 'department_id')::bigint)
           order by e.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));
      end if;

    elsif v_p1 = 'departments' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select d.id, d.name, d.created_at from hr.department d where d.org_id = k.org_id and d.id > v_cur order by d.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));

    elsif v_p1 = 'holidays' then
      v_year := coalesce(nullif(p_q ->> 'year', '')::int, extract(year from current_date)::int);
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select h.id, h.day, h.name, h.calendar_id from hr.holiday h
         where h.org_id = k.org_id and h.id > v_cur and extract(year from h.day) = v_year
           and (p_q ->> 'calendar_id' is null or h.calendar_id = (p_q ->> 'calendar_id')::bigint)
         order by h.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));

    elsif v_p1 = 'leave-types' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select t.id, t.code, t.name, t.annual_quota, t.is_paid, t.half_day_allowed, t.active from hr.leave_type t where t.org_id = k.org_id and t.id > v_cur order by t.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));

    elsif v_p1 = 'leave-requests' and p_method = 'GET' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select l.id, l.employee_id, l.leave_type_id, t.name as leave_type, l.from_date, l.to_date, l.half_day, l.days, l.status, l.decided_at, l.created_at
          from hr.leave_request l join hr.leave_type t on t.id = l.leave_type_id
         where l.org_id = k.org_id and l.id > v_cur and (v_emp is null or l.employee_id = v_emp)
           and (p_q ->> 'status' is null or l.status = p_q ->> 'status')
           and (v_from is null or l.to_date >= v_from) and (v_to is null or l.from_date <= v_to)
           and (v_since is null or greatest(l.created_at, coalesce(l.decided_at, l.created_at)) >= v_since)
         order by l.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));

    elsif v_p1 = 'attendance' and p_method = 'GET' then
      v_to := coalesce(v_to, current_date); v_from := coalesce(v_from, v_to - 30);
      if v_to < v_from or v_to - v_from > 92 then raise exception '%', (hr._api_err(400, 'bad_range', 'from and to must be at most 93 days apart'))::text using errcode = 'P0009'; end if;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select a.id, a.employee_id, a.day, a.check_in, a.check_out, a.status, a.worked_minutes, a.late_minutes, a.early_exit_minutes, a.source, a.updated_at
          from hr.attendance a
         where a.org_id = k.org_id and a.id > v_cur and a.day between v_from and v_to and (v_emp is null or a.employee_id = v_emp)
           and (v_since is null or a.updated_at >= v_since)
         order by a.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));

    elsif v_p1 = 'payroll' and v_p2 = 'runs' and p_path[3] is null then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select p.id, p.month, p.status, p.employee_count, p.total_gross, p.total_deduction, p.total_net, p.employer_cost_amount, p.approved_at, p.paid_at
          from hr.payroll_run p where p.org_id = k.org_id and p.id > v_cur and p.status <> 'draft' and (p_q ->> 'status' is null or p.status = p_q ->> 'status')
         order by p.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));
      v_entity := 'api:payroll/runs';

    elsif v_p1 = 'payroll' and v_p2 = 'runs' and v_p3 ~ '^[0-9]{1,15}$' and lower(coalesce(p_path[4], '')) = 'payslips' then
      select * into v_run from hr.payroll_run p where p.org_id = k.org_id and p.id = v_p3::bigint;
      if v_run.id is null then raise exception '%', (hr._api_err(404, 'not_found', 'Payroll run not found'))::text using errcode = 'P0009'; end if;
      if v_run.status not in ('approved', 'paid') then raise exception '%', (hr._api_err(409, 'run_not_final', 'Payslips are available once the run is approved'))::text using errcode = 'P0009'; end if;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select s.id, s.employee_id, e.code as employee_code, s.month, s.paid_days, s.lop_days, s.gross_pay, s.total_deduction, s.net_pay, s.employer_cost_amount
          from hr.payslip s join hr.employee e on e.id = s.employee_id
         where s.org_id = k.org_id and s.run_id = v_run.id and s.id > v_cur order by s.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', hr._api_page(v_rows, v_lim));
      v_entity := 'api:payroll/payslips'; v_cnt := least(jsonb_array_length(v_rows), v_lim);

    -- ================================================================== writes
    elsif v_p1 = 'employees' and p_method = 'POST' and v_id is null then
      if jsonb_typeof(p_body) <> 'object' then raise exception '%', (hr._api_err(400, 'bad_body', 'Send a JSON object'))::text using errcode = 'P0009'; end if;
      if coalesce(btrim(p_body ->> 'code'), '') = '' or coalesce(btrim(p_body ->> 'full_name'), '') = '' then raise exception '%', (hr._api_err(422, 'invalid', 'code and full_name are required'))::text using errcode = 'P0009'; end if;
      if p_body ? 'department_id' and not exists (select 1 from hr.department d where d.org_id = k.org_id and d.id = (p_body ->> 'department_id')::bigint) then raise exception '%', (hr._api_err(422, 'invalid', 'department_id is not one of your departments'))::text using errcode = 'P0009'; end if;
      if p_body ? 'manager_id' and not exists (select 1 from hr.employee m where m.org_id = k.org_id and m.id = (p_body ->> 'manager_id')::bigint) then raise exception '%', (hr._api_err(422, 'invalid', 'manager_id is not one of your employees'))::text using errcode = 'P0009'; end if;
      insert into hr.employee (org_id, code, full_name, email, phone, department_id, manager_id, employment_type, date_of_joining, gender, location_id, grade)
      values (k.org_id, btrim(p_body ->> 'code'), btrim(p_body ->> 'full_name'), nullif(btrim(p_body ->> 'email'), ''), nullif(btrim(p_body ->> 'phone'), ''),
              (p_body ->> 'department_id')::bigint, (p_body ->> 'manager_id')::bigint, coalesce(nullif(p_body ->> 'employment_type', ''), 'permanent'),
              (p_body ->> 'date_of_joining')::date, nullif(p_body ->> 'gender', ''), (p_body ->> 'location_id')::bigint, nullif(btrim(p_body ->> 'grade'), ''))
      returning id into v_tmp;
      v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_tmp)));
      v_entity := 'api:employees'; v_cnt := 1;

    elsif v_p1 = 'employees' and p_method = 'PATCH' and v_id is not null then
      if jsonb_typeof(p_body) <> 'object' then raise exception '%', (hr._api_err(400, 'bad_body', 'Send a JSON object'))::text using errcode = 'P0009'; end if;
      if p_body ? 'department_id' and p_body ->> 'department_id' is not null and not exists (select 1 from hr.department d where d.org_id = k.org_id and d.id = (p_body ->> 'department_id')::bigint) then raise exception '%', (hr._api_err(422, 'invalid', 'department_id is not one of your departments'))::text using errcode = 'P0009'; end if;
      if p_body ? 'manager_id' and p_body ->> 'manager_id' is not null and not exists (select 1 from hr.employee m where m.org_id = k.org_id and m.id = (p_body ->> 'manager_id')::bigint) then raise exception '%', (hr._api_err(422, 'invalid', 'manager_id is not one of your employees'))::text using errcode = 'P0009'; end if;
      update hr.employee e set
        full_name = case when p_body ? 'full_name' and btrim(coalesce(p_body ->> 'full_name', '')) <> '' then btrim(p_body ->> 'full_name') else e.full_name end,
        email = case when p_body ? 'email' then nullif(btrim(p_body ->> 'email'), '') else e.email end,
        phone = case when p_body ? 'phone' then nullif(btrim(p_body ->> 'phone'), '') else e.phone end,
        department_id = case when p_body ? 'department_id' then (p_body ->> 'department_id')::bigint else e.department_id end,
        manager_id = case when p_body ? 'manager_id' then (p_body ->> 'manager_id')::bigint else e.manager_id end,
        employment_type = case when p_body ? 'employment_type' and p_body ->> 'employment_type' is not null then p_body ->> 'employment_type' else e.employment_type end,
        location_id = case when p_body ? 'location_id' then (p_body ->> 'location_id')::bigint else e.location_id end,
        grade = case when p_body ? 'grade' then nullif(btrim(p_body ->> 'grade'), '') else e.grade end
       where e.org_id = k.org_id and e.id = v_id returning e.id into v_tmp;
      if v_tmp is null then v_res := hr._api_err(404, 'not_found', 'Employee not found');
      else v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', jsonb_build_object('id', v_tmp))); end if;
      v_entity := 'api:employees'; v_cnt := 1;

    elsif v_p1 = 'leave-requests' and p_method = 'POST' then
      if jsonb_typeof(p_body) <> 'object' then raise exception '%', (hr._api_err(400, 'bad_body', 'Send a JSON object'))::text using errcode = 'P0009'; end if;
      v_tmp := coalesce((p_body ->> 'employee_id')::bigint, (select e.id from hr.employee e where e.org_id = k.org_id and lower(e.code) = lower(p_body ->> 'employee_code')));
      if v_tmp is null or not exists (select 1 from hr.employee e where e.org_id = k.org_id and e.id = v_tmp and e.status <> 'left') then raise exception '%', (hr._api_err(422, 'invalid', 'Unknown employee (send employee_id or employee_code)'))::text using errcode = 'P0009'; end if;
      insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, half_day, reason)
      values (k.org_id, v_tmp,
              coalesce((select t.id from hr.leave_type t where t.org_id = k.org_id and t.id = (p_body ->> 'leave_type_id')::bigint),
                       (select t.id from hr.leave_type t where t.org_id = k.org_id and lower(t.code) = lower(p_body ->> 'leave_type_code'))),
              (p_body ->> 'from_date')::date, coalesce((p_body ->> 'to_date')::date, (p_body ->> 'from_date')::date), coalesce((p_body ->> 'half_day')::boolean, false),
              coalesce(nullif(btrim(p_body ->> 'reason'), ''), 'Applied through the API'))
      returning id into v_tmp;
      v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_tmp, 'status', 'pending')));
      v_entity := 'api:leave-requests'; v_cnt := 1;

    elsif v_p1 = 'attendance' and v_p2 = 'punches' and p_method = 'POST' then
      if jsonb_typeof(p_body -> 'punches') <> 'array' or jsonb_array_length(p_body -> 'punches') not between 1 and 500 then raise exception '%', (hr._api_err(400, 'bad_body', 'Send {"punches": [ ... ]} with 1 to 500 items'))::text using errcode = 'P0009'; end if;
      with src as (
        select t.ord, e.id as emp,
               case when x.at ~ '(Z|[+-][0-9][0-9]:?[0-9][0-9])$' then x.at::timestamptz else x.at::timestamp at time zone 'Asia/Kolkata' end as at
          from jsonb_array_elements(p_body -> 'punches') with ordinality t(j, ord)
          cross join lateral (select t.j ->> 'at' as at, t.j ->> 'employee_code' as code, t.j ->> 'employee_id' as eid) x
          left join hr.employee e on e.org_id = k.org_id and e.status <> 'left'
                and ((x.eid ~ '^[0-9]{1,15}$' and e.id = x.eid::bigint) or (x.eid is null and lower(e.code) = lower(x.code)))
         where x.at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}'),
      ok as (select distinct on (emp, date_trunc('second', at)) emp, date_trunc('second', at) at from src
              where emp is not null and at between now() - interval '400 days' and now() + interval '1 day'),
      ins as (insert into hr.punch (org_id, employee_id, punched_at, source) select k.org_id, emp, at, 'api' from ok on conflict do nothing returning employee_id, punched_at),
      q as (insert into hr.punch_recompute_queue (org_id, employee_id, from_day, to_day)
              select k.org_id, i.employee_id, min((i.punched_at at time zone 'Asia/Kolkata')::date), max((i.punched_at at time zone 'Asia/Kolkata')::date) from ins i group by i.employee_id
              on conflict (org_id, employee_id) do update set from_day = least(hr.punch_recompute_queue.from_day, excluded.from_day), to_day = greatest(hr.punch_recompute_queue.to_day, excluded.to_day)
              returning 1)
      select (select count(*) from ins), (select count(*) from q) into v_acc, v_cnt;
      v_rej := (select coalesce(jsonb_agg(t.ord - 1), '[]') from jsonb_array_elements(p_body -> 'punches') with ordinality t(j, ord)
                 where not exists (select 1 from hr.employee e where e.org_id = k.org_id and e.status <> 'left'
                                    and ((t.j ->> 'employee_id' ~ '^[0-9]{1,15}$' and e.id = (t.j ->> 'employee_id')::bigint) or ((t.j ->> 'employee_id') is null and lower(e.code) = lower(t.j ->> 'employee_code'))))
                    or (t.j ->> 'at') is null or (t.j ->> 'at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}');
      perform hr.punch_queue_run(k.org_id, 10);
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', jsonb_build_object('received', jsonb_array_length(p_body -> 'punches'), 'accepted', v_acc, 'rejected_indexes', v_rej)));
      v_entity := 'api:attendance/punches'; v_cnt := v_acc;
    else
      raise exception '%', (hr._api_err(404, 'not_found', 'No such endpoint'))::text using errcode = 'P0009';
    end if;
  exception
    when sqlstate 'P0009' then v_res := sqlerrm::jsonb;
    when sqlstate 'P0001' then
      v_res := hr._api_err(case when sqlerrm like '%read-only%' then 403 else 422 end, case when sqlerrm like '%read-only%' then 'read_only' else 'invalid' end, left(sqlerrm, 300));
    when unique_violation then v_res := hr._api_err(409, 'conflict', 'A record with the same unique value already exists');
    when foreign_key_violation or check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range or string_data_right_truncation then
      v_res := hr._api_err(422, 'invalid', 'A value is not valid: ' || left(sqlerrm, 200));
  end;

  -- ---- log (one line per call; payroll reads are salary views) and keep the answer for the Idempotency-Key
  v_status := (v_res ->> 'status')::int;
  insert into hr.access_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua, detail)
  values (k.org_id, 'API key: ' || k.name, case when v_status >= 400 then 'refused' else v_kind end, case when v_status >= 400 then 'api_failed' else v_act end, v_entity, v_id::text,
          left(k.name || ' ' || p_method || ' /' || array_to_string(p_path, '/'), 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api',
          case when v_cnt is not null then jsonb_build_object('rows', v_cnt, 'status', v_status) else jsonb_build_object('status', v_status) end);
  if v_write and p_idem is not null and v_status < 500 and v_status <> 429 then
    insert into hr.api_idem (key_id, idem, req_hash, status, body) values (k.id, p_idem, v_rh, v_status, v_res -> 'body') on conflict do nothing;
  end if;
  return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
end $$;

revoke all on function hr.api_call(text, text, text, text[], jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function hr.api_call(text, text, text, text[], jsonb, jsonb, text) to service_role;
revoke all on function hr.api_key_create(uuid, text, text[], text[], timestamptz), hr.api_key_revoke(uuid, bigint),
  hr.webhook_endpoint_add(uuid, text, text[], text), hr.webhook_endpoint_update(uuid, bigint, text[], boolean), hr.webhook_endpoint_rotate(uuid, bigint),
  hr.webhook_endpoint_remove(uuid, bigint), hr.webhook_test(uuid, bigint), hr.webhook_redeliver(uuid, bigint), hr.webhook_sweep(uuid) from public, anon;
grant execute on function hr.api_key_create(uuid, text, text[], text[], timestamptz), hr.api_key_revoke(uuid, bigint),
  hr.webhook_endpoint_add(uuid, text, text[], text), hr.webhook_endpoint_update(uuid, bigint, text[], boolean), hr.webhook_endpoint_rotate(uuid, bigint),
  hr.webhook_endpoint_remove(uuid, bigint), hr.webhook_test(uuid, bigint), hr.webhook_redeliver(uuid, bigint), hr.webhook_sweep(uuid) to authenticated, service_role;
revoke all on function hr._api_pay_ok(uuid, uuid), hr.webhook_emit(uuid, text, jsonb, jsonb), hr._webhook_wanted(uuid, text), hr._webhook_head(uuid),
  hr.wh_trg_employee(), hr.wh_trg_leave(), hr.wh_trg_payroll(), hr.wh_trg_hired(), hr.wh_trg_punch() from public, anon, authenticated;

-- ------------------------------------------------------------------ schedules
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('hr-webhook-dispatch', 'hr-webhook-purge');
  perform cron.schedule('hr-webhook-dispatch', '* * * * *', 'select hr.webhook_dispatch(null)');
  perform cron.schedule('hr-webhook-purge', '20 21 * * *',
    $q$delete from hr.webhook_delivery where created_at < now() - interval '30 days' and status in ('delivered', 'dead'); delete from hr.api_idem where created_at < now() - interval '24 hours'$q$);
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
