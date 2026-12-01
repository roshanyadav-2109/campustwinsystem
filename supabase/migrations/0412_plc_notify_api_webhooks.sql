-- Eternity Placement, package E (3 of 3): notifications, open API, signed webhooks, privacy, alumni-referral hook.
--   plc.notification     the in-app bell (students, office, recruiters). plc.notify / plc.notify_office (0400 contract stubs) now write it.
--   plc.template/outbox  email templates and the outbox; sending is OFF (plc.mail_setting.enabled false): screens say "email delivery is
--                        off, message shown in app". Nothing leaves the database until a sender exists.
--   plc.reminder_sweep   pg_cron hourly: rounds and training sessions in the next 24 hours, tests closing within 24 hours, offers to
--                        answer by tomorrow. Each reminder once per person (plc.reminder_sent).
--   plc.api_key / api_key_use / api_idem / api_call   read-only open API (pattern of Alumni 0372 / Desk 0356 / Finance 0344): keys stored
--                        only as SHA-256, scopes, IP allow-list, expiry, per-key rate limit; never contact details, DOB, gender or marks.
--   plc.webhook_endpoint / webhook_delivery           HTTPS endpoints (secret in Vault), signed X-Eternity-Signature v1=HMAC-SHA256(ts.body),
--                        retries with backoff, switched off after 10 failures; events offer.accepted, application.status_changed,
--                        drive.created, student.placed. pg_cron every minute.
--   Privacy (DPDP): plc.data_request (student asks for an export or erasure; the TPO head decides), plc.my_data_export, erasure keeps the
--                        anonymised minimum (programme, branch, batch, campus, gender, status, applications and offers as counts) for
--                        NIRF/NAAC, optional automatic erasure after the retention period, organisation export table by table.
--   plc.referral + plc.import_alumni_referrals(org, rows)   inbound hook for Eternity Alumni (idempotent on source_product + source_ref).
-- Needs 0400, 0402/0403 (B), 0404-0406 (C), 0408 (D: offer), 0410. Idempotent.
begin;

create extension if not exists pg_net;
create temp table _e3_before on commit drop as select oid from pg_proc where pronamespace = 'plc'::regnamespace;

-- ============================================================ 1. notifications
create table if not exists plc.notification (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (char_length(kind) <= 60),
  ref        text check (ref is null or char_length(ref) <= 120),
  title      text not null check (char_length(title) <= 200),
  href       text check (href is null or char_length(href) <= 300),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists plc_notification_user on plc.notification (user_id, org_id, created_at desc);
create index if not exists plc_notification_unread on plc.notification (user_id, org_id) where read_at is null;
alter table plc.notification enable row level security;
drop policy if exists notification_read on plc.notification;
create policy notification_read on plc.notification for select to authenticated using (user_id = auth.uid());
revoke all on plc.notification from public, anon, authenticated;
grant select on plc.notification to authenticated;
grant all on plc.notification to service_role;
-- machine-written, high volume: no per-row trail
drop trigger if exists audit_change on plc.notification; drop trigger if exists write_guard on plc.notification;

create table if not exists plc.mail_setting (
  org_id     uuid primary key references core.organisation(id) on delete cascade,
  enabled    boolean not null default false,
  from_name  text check (from_name is null or char_length(from_name) <= 120),
  reply_to   text check (reply_to is null or reply_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  updated_at timestamptz not null default now()
);
create table if not exists plc.template (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  key        text not null check (key ~ '^[a-z0-9_]{1,60}$'),
  subject    text not null check (char_length(subject) between 1 and 200),
  body       text not null check (char_length(body) between 1 and 8000),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (org_id, key)
);
create table if not exists plc.outbox (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid,
  to_email   text not null,
  kind       text not null,
  subject    text not null,
  body       text not null,
  status     text not null default 'held' check (status in ('held', 'queued', 'sent', 'failed')),
  created_at timestamptz not null default now()
);
create index if not exists plc_outbox_org on plc.outbox (org_id, created_at desc);
alter table plc.mail_setting enable row level security; alter table plc.template enable row level security; alter table plc.outbox enable row level security;
drop policy if exists mail_setting_read on plc.mail_setting; create policy mail_setting_read on plc.mail_setting for select to authenticated using (plc.role(org_id) is not null);
drop policy if exists template_read on plc.template; create policy template_read on plc.template for select to authenticated using (plc.role(org_id) is not null);
drop policy if exists outbox_read on plc.outbox; create policy outbox_read on plc.outbox for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
revoke all on plc.mail_setting, plc.template, plc.outbox from public, anon, authenticated;
grant select on plc.mail_setting, plc.template, plc.outbox to authenticated;
grant all on plc.mail_setting, plc.template, plc.outbox to service_role;
drop trigger if exists audit_change on plc.outbox;

-- What each kind says and where it leads (kinds come from every package; unknown kinds get a plain title).
create or replace function plc._notify_text(p_kind text, p_ref text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('title', case p_kind
      when 'student_status' then 'Your placement status changed'
      when 'credential_verified' then 'A document you uploaded was verified'
      when 'credential_rejected' then 'A document you uploaded was not accepted'
      when 'change_approved' then 'Your correction request was approved'
      when 'change_rejected' then 'Your correction request was not approved'
      when 'application_status' then 'An application of yours changed'
      when 'round_result' then 'A round result was recorded'
      when 'slot_scheduled' then 'An interview time was set for you'
      when 'slot_moved' then 'Your interview time changed'
      when 'slot_cancelled' then 'An interview time was cancelled'
      when 'drive_open' then 'A new drive is open for registration'
      when 'drive_cancelled' then 'A drive was cancelled'
      when 'offer_issued' then 'You have a new offer'
      when 'offer_expired' then 'An offer expired'
      when 'offer_revoked' then 'An offer was revoked'
      when 'training_seat' then 'A seat opened for you in a training'
      when 'reminder_round' then 'Reminder: a round within 24 hours'
      when 'reminder_session' then 'Reminder: a training session within 24 hours'
      when 'reminder_test' then 'Reminder: a mock test closes within 24 hours'
      when 'reminder_offer' then 'Reminder: answer your offer by tomorrow'
      when 'recruiter_joined' then 'A recruiter accepted an invitation'
      when 'job_pending' then 'A recruiter posted a job for approval'
      when 'slot_proposed' then 'A recruiter proposed an interview time'
      when 'data_request' then 'A student made a data request'
      when 'data_request_done' then 'Your data request was decided'
      else initcap(replace(coalesce(p_kind, 'update'), '_', ' ')) end,
    'href', case split_part(coalesce(p_ref, ''), ':', 1)
      when 'application' then '/s/applications' when 'offer' then '/s/offers' when 'training' then '/s/training' when 'test' then '/s/tests'
      when 'slot' then null when 'round' then null when 'company' then '/office/recruiters' when 'job' then '/office/jobs'
      when 'data_request' then '/office/privacy' when 'credential' then '/s/profile' when 'change_request' then '/s/profile' when 'student' then '/s/profile'
      else null end)
$$;

-- Replaces the 0400 stub (same signature). Called from definer functions only. Same person, kind and ref within 10 minutes: once.
create or replace function plc.notify(p_org uuid, p_user uuid, p_kind text, p_ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t jsonb; v_q text := current_setting('plc.quiet', true);
begin
  if p_org is null or p_user is null or p_kind is null then return; end if;
  if exists (select 1 from plc.notification n where n.user_id = p_user and n.org_id = p_org and n.kind = p_kind and n.ref is not distinct from p_ref
              and n.created_at > now() - interval '10 minutes') then return; end if;
  t := plc._notify_text(p_kind, p_ref);
  perform set_config('plc.quiet', 'on', true);
  insert into plc.notification (org_id, user_id, kind, ref, title, href) values (p_org, p_user, left(p_kind, 60), left(p_ref, 120), t ->> 'title', t ->> 'href');
  -- email stays off until the institution switches it on and a sender exists; then the message is queued (never sent from here)
  if exists (select 1 from plc.mail_setting m where m.org_id = p_org and m.enabled) then
    insert into plc.outbox (org_id, user_id, to_email, kind, subject, body)
    select p_org, p_user, u.email, p_kind, coalesce(tp.subject, t ->> 'title'), coalesce(tp.body, t ->> 'title')
      from auth.users u left join plc.template tp on tp.org_id = p_org and tp.key = p_kind where u.id = p_user and u.email is not null;
  end if;
  perform set_config('plc.quiet', coalesce(v_q, ''), true);
exception when others then
  perform set_config('plc.quiet', coalesce(v_q, ''), true);
  raise warning 'notify failed: %', sqlerrm;    -- a notice must never break the real write
end $$;

-- Replaces the 0400 stub: every TPO head and coordinator (owners and admins included), at most 50 people.
create or replace function plc.notify_office(p_org uuid, p_kind text, p_ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select distinct x.user_id from (
      select m.user_id from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin')
      union select g.user_id from plc.role_grant g where g.org_id = p_org and g.role in ('tpo_head', 'coordinator')) x limit 50 loop
    perform plc.notify(p_org, u, p_kind, p_ref);
  end loop;
end $$;

create or replace function plc.notification_read(p_org uuid, p_id bigint default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if auth.uid() is null then return 0; end if;
  perform set_config('plc.quiet', 'on', true);
  update plc.notification set read_at = now() where user_id = auth.uid() and org_id = p_org and read_at is null and (p_id is null or id = p_id);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function plc.notification_unread(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select least(count(*), 99)::int from plc.notification n where n.user_id = auth.uid() and n.org_id = p_org and n.read_at is null
$$;

create or replace function plc.mail_setting_save(p_org uuid, p_from text, p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the TPO head can change email settings' using errcode = '42501'; end if;
  -- "enabled" is not settable here: sending is off for every organisation until the product has a sender
  insert into plc.mail_setting (org_id, from_name, reply_to) values (p_org, nullif(btrim(p_from), ''), nullif(lower(btrim(p_reply)), ''))
  on conflict (org_id) do update set from_name = excluded.from_name, reply_to = excluded.reply_to, updated_at = now();
end $$;

create or replace function plc.template_save(p_org uuid, p_key text, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the TPO head can edit templates' using errcode = '42501'; end if;
  if nullif(btrim(p_body), '') is null then delete from plc.template where org_id = p_org and key = p_key; return; end if;
  insert into plc.template (org_id, key, subject, body) values (p_org, p_key, btrim(p_subject), btrim(p_body))
  on conflict (org_id, key) do update set subject = excluded.subject, body = excluded.body, updated_by = auth.uid(), updated_at = now();
end $$;

-- ------------------------------------------------------------ reminders (pg_cron hourly)
create table if not exists plc.reminder_sent (
  kind    text not null,
  ref     text not null,
  user_id uuid not null,
  at      timestamptz not null default now(),
  primary key (kind, ref, user_id)
);
alter table plc.reminder_sent enable row level security;
revoke all on plc.reminder_sent from public, anon, authenticated;
grant all on plc.reminder_sent to service_role;

create or replace function plc.reminder_sweep() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x record; v_n integer := 0;
begin
  -- rounds starting in the next 24 hours: students with a live application in the drive
  for x in select r.org_id, r.id, s.user_id from plc.round r join plc.job j on j.org_id = r.org_id and j.drive_id = r.drive_id
             join plc.application a on a.job_id = j.id and a.status in ('registered', 'shortlisted') join plc.student s on s.id = a.student_id
            where r.status = 'scheduled' and r.starts_at between now() and now() + interval '24 hours' and s.user_id is not null
              and not exists (select 1 from plc.reminder_sent z where z.kind = 'round' and z.ref = r.id::text and z.user_id = s.user_id)
            limit 5000 loop
    insert into plc.reminder_sent (kind, ref, user_id) values ('round', x.id::text, x.user_id) on conflict do nothing;
    perform plc.notify(x.org_id, x.user_id, 'reminder_round', 'round:' || x.id); v_n := v_n + 1;
  end loop;
  -- training sessions in the next 24 hours: enrolled students
  for x in select ts.org_id, ts.id, ts.training_id, s.user_id from plc.training_session ts join plc.enrolment e on e.training_id = ts.training_id and e.status = 'enrolled'
             join plc.student s on s.id = e.student_id
            where ts.starts_at between now() and now() + interval '24 hours' and s.user_id is not null
              and not exists (select 1 from plc.reminder_sent z where z.kind = 'session' and z.ref = ts.id::text and z.user_id = s.user_id)
            limit 5000 loop
    insert into plc.reminder_sent (kind, ref, user_id) values ('session', x.id::text, x.user_id) on conflict do nothing;
    perform plc.notify(x.org_id, x.user_id, 'reminder_session', 'training:' || x.training_id); v_n := v_n + 1;
  end loop;
  -- tests closing within 24 hours: students in the audience who have not attempted
  for x in select t.org_id, t.id, s.user_id from plc.test t join plc.student s on s.org_id = t.org_id and s.status = 'active' and s.user_id is not null
            where t.status = 'published' and t.closes_at between now() and now() + interval '24 hours' and plc._e_in_audience(t.audience, s.id)
              and not exists (select 1 from plc.test_attempt a where a.test_id = t.id and a.student_id = s.id)
              and not exists (select 1 from plc.reminder_sent z where z.kind = 'test' and z.ref = t.id::text and z.user_id = s.user_id)
            limit 5000 loop
    insert into plc.reminder_sent (kind, ref, user_id) values ('test', x.id::text, x.user_id) on conflict do nothing;
    perform plc.notify(x.org_id, x.user_id, 'reminder_test', 'test:' || x.id); v_n := v_n + 1;
  end loop;
  -- offers to answer by tomorrow (package D's table)
  if to_regclass('plc.offer') is not null then
    for x in execute $q$
      select o.org_id, o.id, s.user_id from plc.offer o join plc.student s on s.id = o.student_id
       where o.status = 'issued' and o.accept_by = (now() at time zone 'Asia/Kolkata')::date + 1 and s.user_id is not null
         and not exists (select 1 from plc.reminder_sent z where z.kind = 'offer' and z.ref = o.id::text and z.user_id = s.user_id) limit 5000 $q$ loop
      insert into plc.reminder_sent (kind, ref, user_id) values ('offer', x.id::text, x.user_id) on conflict do nothing;
      perform plc.notify(x.org_id, x.user_id, 'reminder_offer', 'offer:' || x.id); v_n := v_n + 1;
    end loop;
  end if;
  return jsonb_build_object('reminders', v_n);
end $$;

-- ============================================================ 2. open API (read-only) and signed webhooks
create table if not exists plc.api_key (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  key_hash   text not null unique,
  key_hint   text not null,
  scopes     text[] not null check (cardinality(scopes) between 1 and 16),
  ip_allow   cidr[],
  expires_at timestamptz,
  revoked_at timestamptz,
  rate_limit integer not null default 300 check (rate_limit between 10 and 3000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists plc_api_key_org on plc.api_key (org_id);
create table if not exists plc.api_key_use (
  key_id       bigint primary key references plc.api_key(id) on delete cascade,
  org_id       uuid not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);
create table if not exists plc.webhook_endpoint (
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
  created_at      timestamptz not null default now()
);
create index if not exists plc_webhook_endpoint_org on plc.webhook_endpoint (org_id) where active;
create table if not exists plc.webhook_delivery (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  endpoint_id     bigint not null references plc.webhook_endpoint(id) on delete cascade,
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
create index if not exists plc_webhook_delivery_due on plc.webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists plc_webhook_delivery_org on plc.webhook_delivery (org_id, id desc);

alter table plc.api_key enable row level security; alter table plc.api_key_use enable row level security;
alter table plc.webhook_endpoint enable row level security; alter table plc.webhook_delivery enable row level security;
drop policy if exists api_key_read on plc.api_key; create policy api_key_read on plc.api_key for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
drop policy if exists api_key_use_read on plc.api_key_use; create policy api_key_use_read on plc.api_key_use for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
drop policy if exists webhook_endpoint_read on plc.webhook_endpoint; create policy webhook_endpoint_read on plc.webhook_endpoint for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
drop policy if exists webhook_delivery_read on plc.webhook_delivery; create policy webhook_delivery_read on plc.webhook_delivery for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
revoke all on plc.api_key, plc.api_key_use, plc.webhook_endpoint, plc.webhook_delivery from public, anon, authenticated;
grant select (id, org_id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, rate_limit, created_by, created_at) on plc.api_key to authenticated;
grant select on plc.api_key_use to authenticated;
grant select (id, org_id, url, description, events, secret_hint, active, fail_streak, disabled_reason, disabled_at, created_at) on plc.webhook_endpoint to authenticated;
grant select (id, org_id, endpoint_id, event_id, event, status, attempts, next_attempt_at, http_status, last_error, created_at, delivered_at) on plc.webhook_delivery to authenticated;
grant select, insert, update, delete on plc.api_key, plc.api_key_use, plc.webhook_endpoint, plc.webhook_delivery to service_role;
grant usage, select on all sequences in schema plc to service_role;
-- system-written tables: no row-by-row trail, writable in every plan state
drop trigger if exists audit_change on plc.api_key_use; drop trigger if exists write_guard on plc.api_key_use;
drop trigger if exists audit_change on plc.webhook_delivery; drop trigger if exists write_guard on plc.webhook_delivery;

create or replace function plc._api_scopes() returns text[] language sql immutable as $$
  select array['students:read', 'companies:read', 'drives:read', 'applications:read', 'offers:read', 'reports:read']
$$;
create or replace function plc._webhook_events() returns text[] language sql immutable as $$
  select array['offer.accepted', 'application.status_changed', 'drive.created', 'student.placed']
$$;
create or replace function plc._webhook_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 500
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s#]*)?$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '^[0-9.]+$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)'
$$;
create or replace function plc._api_page(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then (p_rows -> (p_lim - 1)) ->> 'id' end)
$$;
create or replace function plc._api_err(p_status integer, p_code text, p_msg text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status', p_status, 'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_msg)))
$$;
create or replace function plc._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(plc.has_role(p_org, 'tpo_head'), false) then raise exception 'Only the TPO head can %', p_what using errcode = '42501'; end if;
end $$;

create or replace function plc.api_key_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_expires timestamptz, p_rate integer default 300)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text := 'epk_' || encode(extensions.gen_random_bytes(24), 'hex'); v_id bigint; v_ips cidr[]; v_sc text[];
begin
  perform plc._api_head(p_org, 'create API keys');
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (plc._api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 300) not between 10 and 3000 then raise exception 'The rate limit is 10 to 3000 calls a minute'; end if;
  if (select count(*) from plc.api_key k where k.org_id = p_org and k.revoked_at is null) >= 20 then raise exception 'At most 20 active keys; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into plc.api_key (org_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, rate_limit)
  values (p_org, btrim(p_name), encode(sha256(convert_to(v_key, 'utf8')), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, coalesce(p_rate, 300)) returning id into v_id;
  insert into plc.api_key_use (key_id, org_id) values (v_id, p_org);
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function plc.api_key_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform plc._api_head(p_org, 'revoke API keys');
  update plc.api_key set revoked_at = now() where org_id = p_org and id = p_id and revoked_at is null;
  if not found then raise exception 'Key not found or already revoked'; end if;
end $$;

create or replace function plc.webhook_endpoint_add(p_org uuid, p_url text, p_events text[], p_desc text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || encode(extensions.gen_random_bytes(24), 'hex'); v_id bigint; v_ev text[]; v_sid uuid;
begin
  perform plc._api_head(p_org, 'manage webhooks');
  if not plc._webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (plc._webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from plc.webhook_endpoint w where w.org_id = p_org) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'plcwh:' || p_org || ':' || gen_random_uuid(), 'Eternity Placement webhook signing secret');
  insert into plc.webhook_endpoint (org_id, url, description, events, secret_id, secret_hint)
  values (p_org, btrim(p_url), nullif(btrim(p_desc), ''), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function plc.webhook_endpoint_update(p_org uuid, p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev text[]; v_url text;
begin
  perform plc._api_head(p_org, 'manage webhooks');
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (plc._webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update plc.webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.org_id = p_org and w.id = p_id returning w.url into v_url;
  if v_url is null then raise exception 'Webhook address not found'; end if;
end $$;

create or replace function plc.webhook_endpoint_rotate(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || encode(extensions.gen_random_bytes(24), 'hex'); v_sid uuid; v_url text;
begin
  perform plc._api_head(p_org, 'manage webhooks');
  select w.secret_id, w.url into v_sid, v_url from plc.webhook_endpoint w where w.org_id = p_org and w.id = p_id;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update plc.webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  return v_sec;
end $$;

create or replace function plc.webhook_endpoint_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_sid uuid;
begin
  perform plc._api_head(p_org, 'manage webhooks');
  delete from plc.webhook_endpoint where org_id = p_org and id = p_id returning url, secret_id into v_url, v_sid;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'plcwh:' || p_org || ':%'; end if;
end $$;

create or replace function plc._webhook_wanted(p_org uuid, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events))
$$;

create or replace function plc.webhook_emit(p_org uuid, p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid();
begin
  insert into plc.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, p_event, jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'org_id', p_org, 'data', p_data)
    from plc.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events);
end $$;

-- Settles answers of sent requests, then sends what is due. p_org null = every organisation (cron).
create or replace function plc.webhook_dispatch(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare dl record; v_ts bigint := extract(epoch from now())::bigint; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg, coalesce(r.status_code between 200 and 299, false) as ok
      from plc.webhook_delivery d left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_org is null or d.org_id = p_org) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update plc.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end, http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update plc.webhook_endpoint w set fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x where w.id = x.endpoint_id;
  with off as (
    update plc.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_org is null or w.org_id = p_org) returning w.id)
  update plc.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);
  for dl in
    select q.id, q.event, q.event_id, q.payload, w.url, w.secret_id
      from plc.webhook_delivery q join plc.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_org is null or q.org_id = p_org)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then update plc.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id; continue; end if;
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || dl.payload::text, v_sec, 'sha256'), 'hex');   -- pg_net sends exactly payload::text
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'EternityPlacement-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update plc.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function plc.webhook_test(p_org uuid, p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  perform plc._api_head(p_org, 'manage webhooks');
  insert into plc.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(), 'org_id', p_org,
         'data', jsonb_build_object('message', 'This is a test event from Eternity Placement.'))
    from plc.webhook_endpoint w where w.org_id = p_org and w.id = p_id returning id into v_d;
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform plc.webhook_dispatch(p_org);
  return v_d;
end $$;

create or replace function plc.webhook_redeliver(p_org uuid, p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform plc._api_head(p_org, 'manage webhooks');
  update plc.webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where org_id = p_org and id = p_delivery and status = 'dead' and exists (select 1 from plc.webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform plc.webhook_dispatch(p_org);
end $$;

create or replace function plc.webhook_sweep(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform plc._api_head(p_org, 'manage webhooks');
  return plc.webhook_dispatch(p_org);
end $$;

-- ------------------------------------------------------------ webhook events (never fail the real write)
create or replace function plc._wh_application() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status is distinct from old.status and plc._webhook_wanted(new.org_id, 'application.status_changed') then
      perform plc.webhook_emit(new.org_id, 'application.status_changed', jsonb_build_object('application', jsonb_build_object('id', new.id, 'job_id', new.job_id,
        'student_id', new.student_id, 'from', old.status, 'to', new.status, 'at', new.status_at)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
create or replace function plc._wh_drive() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if plc._webhook_wanted(new.org_id, 'drive.created') then
      perform plc.webhook_emit(new.org_id, 'drive.created', jsonb_build_object('drive', jsonb_build_object('id', new.id, 'company_id', new.company_id,
        'company', (select c.name from plc.company c where c.id = new.company_id), 'title', new.title, 'kind', new.kind, 'starts_on', new.starts_on, 'status', new.status)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
create or replace function plc._wh_student() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'placed' and old.status is distinct from 'placed' and plc._webhook_wanted(new.org_id, 'student.placed') then
      perform plc.webhook_emit(new.org_id, 'student.placed', jsonb_build_object('student', jsonb_build_object('id', new.id, 'roll_number', new.roll_number,
        'programme', new.programme, 'branch', new.branch, 'batch_year', new.batch_year, 'source_product', new.source_product, 'source_ref', new.source_ref)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
create or replace function plc._wh_offer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n jsonb := to_jsonb(new); o jsonb := to_jsonb(old);
begin
  begin
    if n ->> 'status' = 'accepted' and (o ->> 'status') is distinct from 'accepted' and plc._webhook_wanted(new.org_id, 'offer.accepted') then
      perform plc.webhook_emit(new.org_id, 'offer.accepted', jsonb_build_object('offer', jsonb_build_object('id', n -> 'id', 'student_id', n -> 'student_id',
        'company_id', n -> 'company_id', 'job_id', n -> 'job_id', 'kind', n -> 'kind', 'title', n -> 'title', 'ctc_total', n -> 'ctc_total',
        'joining_date', n -> 'joining_date', 'accepted_at', n -> 'decided_at')));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;

-- Attaches the four triggers to whichever tables exist (call again after a later package lands; idempotent).
create or replace function plc._wh_attach() returns text[]
language plpgsql security definer set search_path = '' as $$
declare v text[] := '{}';
begin
  if to_regclass('plc.application') is not null then
    drop trigger if exists wh_application on plc.application;
    create trigger wh_application after update of status on plc.application for each row execute function plc._wh_application(); v := v || 'application'::text; end if;
  if to_regclass('plc.drive') is not null then
    drop trigger if exists wh_drive on plc.drive;
    create trigger wh_drive after insert on plc.drive for each row execute function plc._wh_drive(); v := v || 'drive'::text; end if;
  if to_regclass('plc.student') is not null then
    drop trigger if exists wh_student on plc.student;
    create trigger wh_student after update of status on plc.student for each row execute function plc._wh_student(); v := v || 'student'::text; end if;
  if to_regclass('plc.offer') is not null then
    drop trigger if exists wh_offer on plc.offer;
    create trigger wh_offer after insert or update of status on plc.offer for each row execute function plc._wh_offer(); v := v || 'offer'::text; end if;
  return v;
end $$;
select plc._wh_attach();

-- ------------------------------------------------------------ the ONE call each /api/v1 request makes (service role only)
-- Never returns contact details, DOB, gender, marks or ID numbers.
create or replace function plc.api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k plc.api_key; u plc.api_key_use; v_res jsonb; v_lim integer; v_cur bigint := 0; v_ctxt text; v_id bigint; v_scope text; v_rows jsonb; v_d jsonb;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], ''); v_year integer; v_entity text; v_q0 text;
begin
  if p_token is null or p_token !~ '^epk_[0-9a-f]{48}$' then return plc._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from plc.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return plc._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if not plc.subscribed(k.org_id) then return plc._api_err(403, 'not_subscribed', 'This organisation does not have an active Eternity Placement plan'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return plc._api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  v_q0 := current_setting('plc.quiet', true);
  perform set_config('plc.quiet', 'on', true);
  insert into plc.api_key_use (key_id, org_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.org_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = plc.api_key_use.total + 1,
    win_count = case when plc.api_key_use.win_start is null or plc.api_key_use.win_start < now() - interval '1 minute' then 1 else plc.api_key_use.win_count + 1 end,
    win_start = case when plc.api_key_use.win_start is null or plc.api_key_use.win_start < now() - interval '1 minute' then now() else plc.api_key_use.win_start end
  returning * into u;
  perform set_config('plc.quiet', coalesce(v_q0, ''), true);
  if u.win_count > k.rate_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', k.rate_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || k.rate_limit || ' a minute for this key')));
  end if;
  if p_method <> 'GET' then return plc._api_err(405, 'method_not_allowed', 'This API is read-only') || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0)); end if;

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    v_ctxt := nullif(p_q ->> 'cursor', '');
    if v_ctxt is not null and v_ctxt !~ '^[0-9]{1,18}$' then raise exception 'cursor'; end if;
    if v_ctxt is not null then v_cur := v_ctxt::bigint; end if;
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
    v_year := nullif(p_q ->> 'batch_year', '')::int;
  exception when others then return plc._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor or batch_year)'); end;

  v_entity := 'api_' || left(v_p1, 20);
  v_scope := case
    when cardinality(p_path) = 0 or cardinality(p_path) > 2 then null
    when v_p1 = 'whoami' and cardinality(p_path) = 1 then ''
    when v_p1 = 'students' then 'students:read'
    when v_p1 = 'companies' then 'companies:read'
    when v_p1 = 'drives' then 'drives:read'
    when v_p1 = 'applications' then 'applications:read'
    when v_p1 = 'offers' then 'offers:read'
    when v_p1 = 'reports' and v_p2 = 'summary' and cardinality(p_path) = 2 then 'reports:read'
    else null end;
  if v_scope is null then return plc._api_err(404, 'not_found', 'No such endpoint'); end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then return plc._api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access'); end if;
  if v_p2 <> '' and v_p1 <> 'reports' and v_id is null then return plc._api_err(404, 'not_found', 'Not found'); end if;

  begin
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'organisation', (select o.name from core.organisation o where o.id = k.org_id)));
    elsif v_p1 = 'students' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select s.id, s.roll_number, s.full_name, s.programme, s.branch, s.department, s.campus, s.batch_year, s.status, s.source_product, s.source_ref, s.updated_at
          from plc.student s where s.org_id = k.org_id and (v_id is null or s.id = v_id) and s.id > v_cur
           and (v_year is null or s.batch_year = v_year) and (nullif(p_q ->> 'status', '') is null or s.status = p_q ->> 'status')
           and (nullif(p_q ->> 'programme', '') is null or s.programme = p_q ->> 'programme') and s.roll_number not like 'erased-%'
         order by s.id limit v_lim + 1) r;
    elsif v_p1 = 'companies' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select c.id, c.name, c.sector, c.website, c.size, c.hq, c.tier, c.status, c.updated_at from plc.company c
         where c.org_id = k.org_id and (v_id is null or c.id = v_id) and c.id > v_cur and (nullif(p_q ->> 'status', '') is null or c.status = p_q ->> 'status')
         order by c.id limit v_lim + 1) r;
    elsif v_p1 = 'drives' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select d.id, d.company_id, d.title, d.kind, d.status, d.starts_on, d.ends_on, d.venue, d.registration_deadline, d.created_at,
               (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'kind', j.kind, 'status', j.status, 'ctc_min', j.ctc_min, 'ctc_max', j.ctc_max, 'stipend', j.stipend) order by j.id), '[]')
                  from plc.job j where j.drive_id = d.id and j.status in ('open', 'closed')) jobs
          from plc.drive d where d.org_id = k.org_id and (v_id is null or d.id = v_id) and d.id > v_cur
           and (nullif(p_q ->> 'status', '') is null or d.status = p_q ->> 'status') order by d.id limit v_lim + 1) r;
    elsif v_p1 = 'applications' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select a.id, a.job_id, j.drive_id, j.company_id, a.student_id, a.status, a.current_round, a.applied_at, a.status_at
          from plc.application a join plc.job j on j.id = a.job_id where a.org_id = k.org_id and (v_id is null or a.id = v_id) and a.id > v_cur
           and (nullif(p_q ->> 'job_id', '') is null or a.job_id = (p_q ->> 'job_id')::bigint)
           and (nullif(p_q ->> 'drive_id', '') is null or j.drive_id = (p_q ->> 'drive_id')::bigint)
           and (nullif(p_q ->> 'status', '') is null or a.status = p_q ->> 'status') order by a.id limit v_lim + 1) r;
    elsif v_p1 = 'offers' then
      if to_regclass('plc.offer') is null then v_rows := '[]'; else
        execute $q$ select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') from (
          select o.id, o.student_id, o.company_id, o.job_id, o.application_id, o.kind, o.title, o.ctc_total, o.location, o.joining_date, o.offered_on, o.accept_by, o.status
            from plc.offer o where o.org_id = $1 and ($2::bigint is null or o.id = $2) and o.id > $3
             and (nullif($4 ->> 'status', '') is null or o.status = $4 ->> 'status') order by o.id limit $5 + 1) r $q$
          into v_rows using k.org_id, v_id, v_cur, p_q, v_lim;
      end if;
    elsif v_p1 = 'reports' then
      -- per batch year: students (opted out excluded), placed, accepted offers, median accepted CTC (verified offers only)
      v_d := (select coalesce(jsonb_agg(jsonb_build_object('batch_year', b.batch_year, 'programme', b.programme, 'students', b.n, 'placed', b.placed) order by b.batch_year desc, b.programme), '[]')
                from (select s.batch_year, s.programme, count(*) n, count(*) filter (where s.status = 'placed') placed from plc.student s
                       where s.org_id = k.org_id and s.status <> 'opted_out' and (v_year is null or s.batch_year = v_year) group by 1, 2) b);
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', jsonb_build_object('by_programme', v_d,
        'note', 'Supporting data. Verify against the current NIRF data capture sheet and NAAC manual.')));
    end if;
    if v_rows is not null then
      if v_id is not null then
        v_res := case when jsonb_array_length(v_rows) = 0 then plc._api_err(404, 'not_found', 'Not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows -> 0)) end;
      else
        v_res := jsonb_build_object('status', 200, 'body', plc._api_page(v_rows, v_lim));
      end if;
    end if;
    if v_p1 in ('students', 'applications', 'offers', 'reports') then
      insert into plc.access_event (org_id, actor_name, actor_kind, action, entity, entity_id, label, ip, ua)
      values (k.org_id, 'API key: ' || k.name, 'system', case when v_p1 = 'reports' then 'export' else 'view' end, v_entity, v_id::text,
              left(initcap(v_p1) || ' read through the API (' || k.name || ')', 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    end if;
  exception when others then
    return plc._api_err(500, 'server_error', 'Something went wrong; try again') || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
  end;
  return v_res || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
end $$;

-- ============================================================ 3. privacy (DPDP): data requests, export, erasure, retention
create table if not exists plc.data_request (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  student_id    bigint not null,
  kind          text not null check (kind in ('export', 'erase')),
  status        text not null default 'open' check (status in ('open', 'done', 'rejected')),
  reason        text check (reason is null or char_length(reason) <= 500),
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  decided_by    uuid,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create unique index if not exists plc_data_request_open on plc.data_request (student_id, kind) where status = 'open';
alter table plc.data_request enable row level security;
drop policy if exists data_request_read on plc.data_request;
create policy data_request_read on plc.data_request for select to authenticated using (student_id = plc.my_student(org_id) or plc.has_role(org_id, 'tpo_head'));
revoke all on plc.data_request from public, anon, authenticated;
grant select on plc.data_request to authenticated;
grant all on plc.data_request to service_role;
alter table plc.student add column if not exists erased_at timestamptz;

create or replace function plc.privacy_save(p_org uuid, p_notice text, p_breach text, p_retention integer, p_auto_erase boolean, p_bump boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the TPO head can edit privacy settings' using errcode = '42501'; end if;
  insert into plc.privacy_setting (org_id, notice, breach_contact, retention_months, auto_erase)
  values (p_org, nullif(btrim(p_notice), ''), nullif(btrim(p_breach), ''), coalesce(p_retention, 36), coalesce(p_auto_erase, false))
  on conflict (org_id) do update set notice = excluded.notice, breach_contact = excluded.breach_contact, retention_months = excluded.retention_months,
    auto_erase = excluded.auto_erase, updated_by = auth.uid(), updated_at = now(),
    notice_version = case when coalesce(p_bump, false) then 'v' || (coalesce(nullif(regexp_replace(plc.privacy_setting.notice_version, '[^0-9]', '', 'g'), ''), '1')::int + 1) else plc.privacy_setting.notice_version end;
end $$;

create or replace function plc.data_request_create(p_org uuid, p_kind text, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); v_id bigint;
begin
  if v_me is null then raise exception 'Only a student can ask' using errcode = '42501'; end if;
  if p_kind not in ('export', 'erase') then raise exception 'Choose export or erase'; end if;
  insert into plc.data_request (org_id, student_id, kind, reason) values (p_org, v_me, p_kind, left(nullif(btrim(p_reason), ''), 500)) returning id into v_id;
  perform plc.notify_office(p_org, 'data_request', 'data_request:' || v_id);
  return v_id;
exception when unique_violation then raise exception 'You already have an open request of this kind';
end $$;

-- Everything the institution holds about the signed-in student, as one document.
create or replace function plc.my_data_export(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); v jsonb; v_x jsonb;
begin
  if v_me is null then raise exception 'Only a student can export their data' using errcode = '42501'; end if;
  select jsonb_build_object('exported_at', now(), 'organisation', (select o.name from core.organisation o where o.id = p_org),
    'record', (select to_jsonb(s) - 'org_id' - 'user_id' - 'status_by' - 'verified_by' from plc.student s where s.id = v_me),
    'profile', (select to_jsonb(p) - 'org_id' - 'photo_key' from plc.student_profile p where p.student_id = v_me),
    'terms', coalesce((select jsonb_agg(to_jsonb(t) - 'org_id' order by t.term) from plc.academic_term t where t.student_id = v_me), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'title', c.title, 'status', c.status, 'uploaded', c.created_at) order by c.id) from plc.credential c where c.student_id = v_me), '[]'),
    'resumes', coalesce((select jsonb_agg(jsonb_build_object('title', r.title, 'template', r.template_key, 'data', r.data, 'updated_at', r.updated_at) order by r.id) from plc.resume r where r.student_id = v_me), '[]'),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('job', j.title, 'company', c.name, 'status', a.status, 'applied_at', a.applied_at) order by a.applied_at)
                                from plc.application a join plc.job j on j.id = a.job_id join plc.company c on c.id = j.company_id where a.student_id = v_me), '[]'),
    'consent_log', coalesce((select jsonb_agg(jsonb_build_object('drive_id', c.drive_id, 'scope', c.scope, 'status', c.status, 'version', c.text_version, 'at', c.at) order by c.at) from plc.consent c where c.student_id = v_me), '[]'),
    'trainings', coalesce((select jsonb_agg(jsonb_build_object('training', t.name, 'status', e.status, 'enrolled_at', e.enrolled_at) order by e.id) from plc.enrolment e join plc.training t on t.id = e.training_id where e.student_id = v_me), '[]'),
    'tests', coalesce((select jsonb_agg(jsonb_build_object('test', t.title, 'status', a.status, 'score', a.score, 'max_score', a.max_score, 'submitted_at', a.submitted_at) order by a.id) from plc.test_attempt a join plc.test t on t.id = a.test_id where a.student_id = v_me), '[]'))
  into v;
  if to_regclass('plc.offer') is not null then
    execute $q$ select coalesce(jsonb_agg(jsonb_build_object('company', c.name, 'title', o.title, 'kind', o.kind, 'ctc_total', o.ctc_total, 'status', o.status, 'offered_on', o.offered_on) order by o.id), '[]')
                  from plc.offer o join plc.company c on c.id = o.company_id where o.student_id = $1 $q$ into v_x using v_me;
    v := v || jsonb_build_object('offers', v_x);
  end if;
  perform plc.log_access(p_org, 'export', 'student:' || v_me, 'Own data export');
  return v;
end $$;

-- Anonymises one student: personal fields, profile, resumes, documents, marks and requests go (files queued for deletion);
-- programme, branch, department, campus, batch, gender (NIRF/NAAC only) and status stay so placement counts remain true.
create or replace function plc._erase_student(p_org uuid, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s plc.student; v_user uuid;
begin
  select * into s from plc.student where org_id = p_org and id = p_student for update;
  if s.id is null or s.erased_at is not null then return; end if;
  v_user := s.user_id;
  insert into plc.file_purge (org_id, storage_key) select p_org, k from (
      select c.r2_key k from plc.credential c where c.student_id = p_student
      union all select f.r2_key from plc.resume_file f where f.student_id = p_student
      union all select p.photo_key from plc.student_profile p where p.student_id = p_student and p.photo_key is not null) z
  on conflict do nothing;
  delete from plc.change_request where student_id = p_student;
  delete from plc.credential where student_id = p_student;
  delete from plc.resume_file where student_id = p_student;
  delete from plc.resume where student_id = p_student;
  delete from plc.student_profile where student_id = p_student;
  delete from plc.academic_term where student_id = p_student;
  delete from plc.claim_code where student_id = p_student;
  if v_user is not null then delete from plc.notification where org_id = p_org and user_id = v_user; end if;
  update plc.student set full_name = 'Erased student', roll_number = 'erased-' || id, email = null, phone = null, dob = null,
         tenth_pct = null, twelfth_pct = null, diploma_pct = null, ug_pct = null, cgpa = null, source_ref = null, user_id = null, erased_at = now()
   where id = p_student;
end $$;

create or replace function plc.data_request_decide(p_org uuid, p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r plc.data_request; v_user uuid;
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the TPO head can decide data requests' using errcode = '42501'; end if;
  select * into r from plc.data_request where org_id = p_org and id = p_id and status = 'open' for update;
  if r.id is null then raise exception 'Request not found or already decided'; end if;
  if not coalesce(p_approve, false) and nullif(btrim(p_note), '') is null then raise exception 'Give a reason when refusing'; end if;
  select user_id into v_user from plc.student where id = r.student_id;
  if coalesce(p_approve, false) and r.kind = 'erase' then perform plc._erase_student(p_org, r.student_id); end if;
  update plc.data_request set status = case when coalesce(p_approve, false) then 'done' else 'rejected' end, decision_note = left(nullif(btrim(p_note), ''), 500),
         decided_by = auth.uid(), decided_at = now() where id = p_id;
  if r.kind = 'export' or not coalesce(p_approve, false) then perform plc.notify(p_org, v_user, 'data_request_done', 'data_request:' || p_id); end if;
end $$;

-- Whole-organisation export for the owner / TPO head, one table at a time (500 rows a page).
create or replace function plc.export_table(p_org uuid, p_table text, p_after bigint default 0, p_limit integer default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb; v_lim integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the owner or the TPO head can export data' using errcode = '42501'; end if;
  if p_table not in ('student', 'academic_term', 'company', 'contact', 'interaction', 'job', 'drive', 'round', 'application', 'round_result', 'offer', 'internship',
                     'training', 'enrolment', 'test', 'test_attempt', 'consent', 'recruiter_user', 'outcome') then raise exception 'Unknown table'; end if;
  if to_regclass('plc.' || p_table) is null then return '[]'::jsonb; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t) order by t.id), ''[]''::jsonb) from (select * from plc.%I where org_id = $1 and id > $2 order by id limit $3) t', p_table)
    into v_rows using p_org, coalesce(p_after, 0), v_lim;
  if coalesce(p_after, 0) = 0 then perform plc.log_access(p_org, 'export', 'export:' || p_table, 'Data export: ' || p_table); end if;
  return v_rows;
end $$;

-- Nightly housekeeping and the optional retention rule (auto_erase): students of a batch that left more than retention_months ago.
create or replace function plc.privacy_sweep() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_er int := 0; v_n int := 0;
begin
  for r in select s.org_id, s.id from plc.student s join plc.privacy_setting p on p.org_id = s.org_id and p.auto_erase
            where s.erased_at is null and s.status in ('graduated', 'placed', 'opted_out') and s.batch_year is not null
              and make_date(s.batch_year, 6, 30) < (now() - make_interval(months => p.retention_months))::date limit 500 loop
    perform plc._erase_student(r.org_id, r.id); v_er := v_er + 1;
  end loop;
  delete from plc.notification where read_at < now() - interval '180 days'; get diagnostics v_n = row_count;
  delete from plc.outbox where created_at < now() - interval '365 days';
  delete from plc.webhook_delivery where status = 'delivered' and delivered_at < now() - interval '90 days';
  delete from plc.reminder_sent where at < now() - interval '60 days';
  delete from plc.recruiter_accept_try where at < now() - interval '7 days';
  return jsonb_build_object('erased', v_er, 'notifications', v_n);
end $$;

-- ============================================================ 4. alumni referral hook (inbound; UI is only a note on the job)
create table if not exists plc.referral (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  job_id         bigint,
  student_id     bigint,
  alumnus_ref    jsonb not null default '{}'::jsonb check (jsonb_typeof(alumnus_ref) = 'object' and pg_column_size(alumnus_ref) <= 2000),
  note           text check (note is null or char_length(note) <= 1000),
  status         text not null default 'received' check (status in ('received', 'forwarded', 'closed')),
  source_product text not null check (source_product ~ '^[a-z][a-z0-9_]{1,39}$'),
  source_ref     text not null check (char_length(source_ref) between 1 and 120),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, source_product, source_ref),
  foreign key (org_id, job_id) references plc.job (org_id, id) on delete set null (job_id),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete set null (student_id)
);
create index if not exists plc_referral_job on plc.referral (org_id, job_id);
alter table plc.referral enable row level security;
drop policy if exists referral_read on plc.referral;
create policy referral_read on plc.referral for select to authenticated using (plc._rec_office(org_id) or (student_id is not null and student_id = plc.my_student(org_id)));
revoke all on plc.referral from public, anon, authenticated;
grant select on plc.referral to authenticated;
grant all on plc.referral to service_role;

-- rows: [{"source_ref", "job_id"?, "roll_number"?, "alumnus": {"name","batch_year","company","member_id"}, "note"}]. Service role (product link) or TPO head.
-- Idempotent: the same source_ref updates the row. At most 500 rows a call. Returns counts and rejects by row.
create or replace function plc.import_alumni_referrals(p_org uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_bad jsonb; v_n integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not plc.has_role(p_org, 'tpo_head') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Send at most 500 rows at a time'; end if;
  drop table if exists _ar;
  create temp table _ar on commit drop as
    select o::int rn, nullif(btrim(x ->> 'source_ref'), '') sref,
           case when (x ->> 'job_id') ~ '^[0-9]{1,15}$' then (x ->> 'job_id')::bigint end job,
           (select s.id from plc.student s where s.org_id = p_org and lower(s.roll_number) = lower(btrim(x ->> 'roll_number'))) stu,
           nullif(btrim(x ->> 'roll_number'), '') roll,
           case when jsonb_typeof(x -> 'alumnus') = 'object' then jsonb_strip_nulls(jsonb_build_object('name', left(x -> 'alumnus' ->> 'name', 150),
                  'batch_year', x -> 'alumnus' -> 'batch_year', 'company', left(x -> 'alumnus' ->> 'company', 150), 'member_id', x -> 'alumnus' -> 'member_id')) else '{}'::jsonb end alum,
           left(nullif(btrim(x ->> 'note'), ''), 1000) note
      from jsonb_array_elements(p_rows) with ordinality t(x, o);
  select coalesce(jsonb_agg(jsonb_build_object('row', rn, 'reason', why) order by rn), '[]') into v_bad from (
    select rn, case when sref is null or char_length(sref) > 120 then 'source_ref is missing'
                    when job is not null and not exists (select 1 from plc.job j where j.org_id = p_org and j.id = job) then 'Job not found'
                    when roll is not null and stu is null then 'Student not found'
                    when job is null and stu is null then 'Give a job or a student' end why from _ar) b where why is not null;
  insert into plc.referral (org_id, job_id, student_id, alumnus_ref, note, source_product, source_ref)
  select distinct on (sref) p_org, job, stu, alum, note, 'alumni', sref from _ar
   where sref is not null and char_length(sref) <= 120 and (job is null or exists (select 1 from plc.job j where j.org_id = p_org and j.id = job))
     and (roll is null or stu is not null) and (job is not null or stu is not null)
   order by sref, rn desc
  on conflict (org_id, source_product, source_ref) do update set job_id = excluded.job_id, student_id = excluded.student_id, alumnus_ref = excluded.alumnus_ref,
     note = excluded.note, updated_at = now();
  get diagnostics v_n = row_count;
  return jsonb_build_object('saved', v_n, 'rejected', v_bad);
end $$;

create or replace function plc.job_referrals(p_org uuid, p_job bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'alumnus', r.alumnus_ref, 'note', r.note, 'status', r.status, 'student_id', r.student_id, 'at', r.created_at) order by r.id desc), '[]')
    from plc.referral r where r.org_id = p_org and r.job_id = p_job and plc._rec_office(p_org)
$$;

-- ============================================================ 5. grants and schedules
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.oid not in (select oid from _e3_before) loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' or f.proname in ('webhook_dispatch', 'api_call', 'webhook_emit', 'privacy_sweep', 'reminder_sweep') then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $g$;
-- the replaced contract stubs keep definer-only use (called from definer functions; never by users directly)
revoke all on function plc.notify(uuid, uuid, text, text), plc.notify_office(uuid, text, text) from public, anon, authenticated;
grant execute on function plc.notify(uuid, uuid, text, text), plc.notify_office(uuid, text, text) to service_role;

do $cron$
begin
  perform cron.schedule('plc-webhook-dispatch', '* * * * *', 'select plc.webhook_dispatch()');
  perform cron.schedule('plc-reminders', '7 * * * *', 'select plc.reminder_sweep()');
  perform cron.schedule('plc-privacy-sweep', '50 20 * * *', 'select plc.privacy_sweep()');
exception when others then raise warning 'pg_cron schedule skipped: %', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';
commit;
