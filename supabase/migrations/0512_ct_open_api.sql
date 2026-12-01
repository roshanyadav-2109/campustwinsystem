-- 0512 (CT-E 3/3): CampusTwin open API (read-only) and signed webhooks, on the pattern of Finance 0344 / Desk 0356 / Placement 0412.
--   public.ct_api_key / ct_api_key_use     keys stored only as SHA-256 (shown once), scopes, optional IP allow-list, expiry,
--                                          per-key rate limit (calls a minute). Made and revoked by the head or the ERP coordinator.
--   public.ct_api_call(...)                the ONE call each /api/v1 request makes (service role only): key, address, scope and rate
--                                          checks, the read, and an access-log line. Filters by the key's school_id (never by session).
--     /whoami  /students  /classes  /attendance  /results  /fees
--     Never returned: date of birth, gender, email, phone, photo, Aadhaar / APAAR / any ID number, health, discipline, guardians,
--     payment modes or references (no card or bank data). Results: released only (assessment.is_published; semester results not
--     withheld; course results only of a published, not withheld semester).
--   public.ct_webhook_endpoint / ct_webhook_delivery   HTTPS endpoints (secret in Vault, shown once), signed
--     X-Eternity-Signature: v1=HMAC-SHA256(timestamp + "." + body), retries with back-off, switched off after 10 failures in a row.
--     Events: student.admitted (new student), attendance.marked (one daily summary per institution, 20:00 IST),
--     result.published (one per released assessment / per semester publication, statement-level), fee.paid (not refunds, not tests).
--     Event triggers never fail the real write. pg_cron: dispatch every minute, daily attendance summary, 30-day purge.
--   Every key and endpoint change is in the change log (log_change); every API read is in the access log.
-- Needs pg_net, pg_cron, supabase_vault (as 0412). Idempotent.

-- ============================================================ tables
create table if not exists public.ct_api_key (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  key_hash   text not null unique,
  key_hint   text not null,
  scopes     text[] not null check (cardinality(scopes) between 1 and 10),
  ip_allow   cidr[],
  expires_at timestamptz,
  revoked_at timestamptz,
  rate_limit integer not null default 120 check (rate_limit between 10 and 1200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists ct_api_key_school on public.ct_api_key (school_id);
create table if not exists public.ct_api_key_use (
  key_id       bigint primary key references public.ct_api_key (id) on delete cascade,
  school_id    bigint not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);
create table if not exists public.ct_webhook_endpoint (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school (id) on delete cascade,
  url             text not null check (char_length(url) <= 500),
  description     text check (description is null or char_length(description) <= 120),
  events          text[] not null check (cardinality(events) between 1 and 10),
  secret_id       uuid,
  secret_hint     text not null default '',
  active          boolean not null default true,
  fail_streak     integer not null default 0,
  disabled_reason text,
  disabled_at     timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists ct_webhook_endpoint_school on public.ct_webhook_endpoint (school_id) where active;
create table if not exists public.ct_webhook_delivery (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school (id) on delete cascade,
  endpoint_id     bigint not null references public.ct_webhook_endpoint (id) on delete cascade,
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
create index if not exists ct_webhook_delivery_due on public.ct_webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists ct_webhook_delivery_school on public.ct_webhook_delivery (school_id, id desc);
create index if not exists ct_webhook_delivery_endpoint on public.ct_webhook_delivery (endpoint_id);

do $$ declare t text; begin
  foreach t in array array['ct_api_key', 'ct_api_key_use', 'ct_webhook_endpoint', 'ct_webhook_delivery'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists developer_read on public.%I', t);
    execute format('create policy developer_read on public.%I for select to authenticated using ((select app.is_head()) or (select app.is_erp_coordinator()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select (id, school_id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, rate_limit, created_by, created_at) on public.ct_api_key to authenticated;
grant select on public.ct_api_key_use to authenticated;
grant select (id, school_id, url, description, events, secret_hint, active, fail_streak, disabled_reason, disabled_at, created_at) on public.ct_webhook_endpoint to authenticated;
grant select (id, school_id, endpoint_id, event_id, event, status, attempts, next_attempt_at, http_status, last_error, created_at, delivered_at) on public.ct_webhook_delivery to authenticated;
drop trigger if exists trg_log_change on public.ct_api_key;
create trigger trg_log_change after insert or update or delete on public.ct_api_key for each row execute function public.log_change('API key');
drop trigger if exists trg_log_change on public.ct_webhook_endpoint;
create trigger trg_log_change after insert or update or delete on public.ct_webhook_endpoint for each row execute function public.log_change('Webhook address');
-- ct_api_key_use and ct_webhook_delivery are system-written counters and queues: no row-by-row change log

-- ============================================================ helpers
create or replace function public.ct_api_scopes() returns text[] language sql immutable set search_path = '' as $$
  select array['students:read', 'classes:read', 'attendance:read', 'results:read', 'fees:read']
$$;
create or replace function public.ct_webhook_events() returns text[] language sql immutable set search_path = '' as $$
  select array['student.admitted', 'attendance.marked', 'result.published', 'fee.paid']
$$;
grant execute on function public.ct_api_scopes(), public.ct_webhook_events() to authenticated, service_role;

create or replace function public._ct_webhook_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 500
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s#]*)?$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '^[0-9.]+$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)'
$$;
create or replace function public._ct_api_err(p_status integer, p_code text, p_msg text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status', p_status, 'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_msg)))
$$;
create or replace function public._ct_api_page(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then (p_rows -> (p_lim - 1)) ->> 'id' end)
$$;
revoke all on function public._ct_webhook_url_ok(text), public._ct_api_err(integer, text, text), public._ct_api_page(jsonb, integer) from public, anon, authenticated;

-- who manages keys and webhooks: the head of the institution or the ERP coordinator
create or replace function public._ct_dev_school(p_what text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint := public.current_school_id();
begin
  if v is null or not coalesce(app.is_head() or app.is_erp_coordinator(), false) then
    raise exception 'Only the head or the ERP coordinator can %', p_what using errcode = '42501'; end if;
  if app.is_demo() then raise exception 'Demo logins cannot %', p_what using errcode = '42501'; end if;
  return v;
end $$;
revoke all on function public._ct_dev_school(text) from public, anon, authenticated;

-- ============================================================ keys
create or replace function public.ct_api_key_create(p_name text, p_scopes text[], p_ip_allow text[] default null, p_expires timestamptz default null, p_rate integer default 120)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('create API keys'); v_key text := 'ctk_' || encode(extensions.gen_random_bytes(24), 'hex'); v_id bigint; v_ips cidr[]; v_sc text[];
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the key a name (up to 80 characters)'; end if;
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (public.ct_api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 120) not between 10 and 1200 then raise exception 'The rate limit is 10 to 1200 calls a minute'; end if;
  if (select count(*) from public.ct_api_key k where k.school_id = v_school and k.revoked_at is null) >= 20 then raise exception 'At most 20 active keys; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into public.ct_api_key (school_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, rate_limit)
  values (v_school, btrim(p_name), encode(extensions.digest(convert_to(v_key, 'UTF8'), 'sha256'), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, coalesce(p_rate, 120))
  returning id into v_id;
  insert into public.ct_api_key_use (key_id, school_id) values (v_id, v_school);
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function public.ct_api_key_revoke(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('revoke API keys');
begin
  update public.ct_api_key set revoked_at = now() where school_id = v_school and id = p_id and revoked_at is null;
  if not found then raise exception 'Key not found or already revoked'; end if;
end $$;

-- ============================================================ webhooks
create or replace function public.ct_webhook_add(p_url text, p_events text[], p_desc text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('manage webhooks'); v_sec text := 'whsec_' || encode(extensions.gen_random_bytes(24), 'hex'); v_id bigint; v_ev text[]; v_sid uuid;
begin
  if not public._ct_webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (public.ct_webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from public.ct_webhook_endpoint w where w.school_id = v_school) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'ctwh:' || v_school || ':' || gen_random_uuid(), 'CampusTwin webhook signing secret');
  insert into public.ct_webhook_endpoint (school_id, url, description, events, secret_id, secret_hint)
  values (v_school, btrim(p_url), left(nullif(btrim(p_desc), ''), 120), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function public.ct_webhook_update(p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('manage webhooks'); v_ev text[]; v_url text;
begin
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (public.ct_webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update public.ct_webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.school_id = v_school and w.id = p_id returning w.url into v_url;
  if v_url is null then raise exception 'Webhook address not found'; end if;
end $$;

create or replace function public.ct_webhook_rotate(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('manage webhooks'); v_sec text := 'whsec_' || encode(extensions.gen_random_bytes(24), 'hex'); v_sid uuid; v_url text;
begin
  select w.secret_id, w.url into v_sid, v_url from public.ct_webhook_endpoint w where w.school_id = v_school and w.id = p_id;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update public.ct_webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  return v_sec;
end $$;

create or replace function public.ct_webhook_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('manage webhooks'); v_url text; v_sid uuid;
begin
  delete from public.ct_webhook_endpoint where school_id = v_school and id = p_id returning url, secret_id into v_url, v_sid;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'ctwh:' || v_school || ':%'; end if;
end $$;

create or replace function public.ct_webhook_emit(p_school bigint, p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid();
begin
  insert into public.ct_webhook_delivery (school_id, endpoint_id, event_id, event, payload)
  select p_school, w.id, v_ev, p_event, jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'institution', (select s.slug from public.school s where s.id = p_school), 'data', p_data)
    from public.ct_webhook_endpoint w where w.school_id = p_school and w.active and p_event = any (w.events);
end $$;
create or replace function public._ct_webhook_wanted(p_school bigint, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ct_webhook_endpoint w where w.school_id = p_school and w.active and p_event = any (w.events))
$$;

-- Settles answers of sent requests, then sends what is due (as plc.webhook_dispatch). p_school null = every institution (cron).
create or replace function public.ct_webhook_dispatch(p_school bigint default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare dl record; v_ts bigint := extract(epoch from now())::bigint; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  if not exists (select 1 from public.ct_webhook_delivery d where d.status in ('pending', 'sending') and (p_school is null or d.school_id = p_school)) then return 0; end if;
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg, coalesce(r.status_code between 200 and 299, false) as ok
      from public.ct_webhook_delivery d left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_school is null or d.school_id = p_school) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update public.ct_webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end, http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update public.ct_webhook_endpoint w set fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x where w.id = x.endpoint_id;
  with off as (
    update public.ct_webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_school is null or w.school_id = p_school) returning w.id)
  update public.ct_webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);
  for dl in
    select q.id, q.event, q.event_id, q.payload, w.url, w.secret_id
      from public.ct_webhook_delivery q join public.ct_webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_school is null or q.school_id = p_school)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then update public.ct_webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id; continue; end if;
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || dl.payload::text, v_sec, 'sha256'), 'hex');   -- pg_net sends exactly payload::text
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'CampusTwin-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update public.ct_webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- The signature a receiver must compute (for the developer page's "how to check" and for the tests). Service role only.
create or replace function public.ct_webhook_sign(p_secret text, p_ts bigint, p_body text) returns text
language sql immutable set search_path = '' as $$
  select 'v1=' || encode(extensions.hmac(p_ts::text || '.' || p_body, p_secret, 'sha256'), 'hex')
$$;

create or replace function public.ct_webhook_test(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('manage webhooks'); v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  insert into public.ct_webhook_delivery (school_id, endpoint_id, event_id, event, payload)
  select v_school, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(),
         'institution', (select s.slug from public.school s where s.id = v_school), 'data', jsonb_build_object('message', 'This is a test event from CampusTwin.'))
    from public.ct_webhook_endpoint w where w.school_id = v_school and w.id = p_id returning id into v_d;
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform public.ct_webhook_dispatch(v_school);
  return v_d;
end $$;

create or replace function public.ct_webhook_redeliver(p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public._ct_dev_school('manage webhooks');
begin
  update public.ct_webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where school_id = v_school and id = p_delivery and status = 'dead' and exists (select 1 from public.ct_webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform public.ct_webhook_dispatch(v_school);
end $$;

-- ------------------------------------------------------------ event triggers (never fail the real write)
create or replace function public._ct_wh_student() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if public._ct_webhook_wanted(new.school_id, 'student.admitted') then
      perform public.ct_webhook_emit(new.school_id, 'student.admitted', jsonb_build_object('student', jsonb_build_object(
        'id', new.id, 'admission_no', new.admission_no, 'full_name', new.full_name, 'status', new.status, 'admitted_at', new.created_at)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists wh_ct_student on public.student;
create trigger wh_ct_student after insert on public.student for each row execute function public._ct_wh_student();

create or replace function public._ct_wh_fee_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if not new.is_refund and not coalesce(new.is_test, false) and public._ct_webhook_wanted(new.school_id, 'fee.paid') then
      perform public.ct_webhook_emit(new.school_id, 'fee.paid', jsonb_build_object('payment', jsonb_build_object(
        'id', new.id, 'invoice_id', new.invoice_id, 'student_id', new.student_id,
        'admission_no', (select s.admission_no from public.student s where s.id = new.student_id),
        'amount', new.amount, 'paid_on', new.paid_on, 'receipt_no', new.receipt_no)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists wh_ct_fee_payment on public.fee_payment;
create trigger wh_ct_fee_payment after insert on public.fee_payment for each row execute function public._ct_wh_fee_payment();

-- marks released: one event per assessment (statement-level, so a whole class's release is one event)
create or replace function public._ct_wh_assessment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.id, n.school_id, n.name, n.max_marks, n.section_id, n.subject_id, n.academic_year_id, n.published_at
               from new_rows n join old_rows o on o.id = n.id where n.is_published and not o.is_published loop
      if public._ct_webhook_wanted(r.school_id, 'result.published') then
        perform public.ct_webhook_emit(r.school_id, 'result.published', jsonb_build_object('kind', 'assessment', 'assessment', jsonb_build_object(
          'id', r.id, 'name', r.name, 'max_marks', r.max_marks, 'section_id', r.section_id, 'subject_id', r.subject_id,
          'subject_code', (select s.code from public.subject s where s.id = r.subject_id), 'academic_year_id', r.academic_year_id, 'released_at', r.published_at,
          'students', (select count(*) from public.mark m where m.assessment_id = r.id))));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists wh_ct_assessment on public.assessment;
create trigger wh_ct_assessment after update on public.assessment referencing old table as old_rows new table as new_rows
  for each statement execute function public._ct_wh_assessment();

-- semester results published: one event per semester per statement (students counted, not listed)
create or replace function public._ct_wh_semester_result() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.school_id, n.semester_id, count(*) filter (where n.withheld_reason is null) shown, count(*) filter (where n.withheld_reason is not null) withheld
               from new_rows n group by 1, 2 loop
      if public._ct_webhook_wanted(r.school_id, 'result.published') then
        perform public.ct_webhook_emit(r.school_id, 'result.published', jsonb_build_object('kind', 'semester', 'semester', jsonb_build_object(
          'id', r.semester_id, 'students', r.shown, 'withheld', r.withheld)));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists wh_ct_semester_result on public.semester_result;
create trigger wh_ct_semester_result after insert on public.semester_result referencing new table as new_rows
  for each statement execute function public._ct_wh_semester_result();

-- daily attendance summary (20:00 IST): per institution with an endpoint, one event with the day's counts per class-section
create or replace function public.ct_webhook_attendance_daily(p_day date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_day date := coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date); r record; v_n int := 0;
begin
  for r in select distinct w.school_id from public.ct_webhook_endpoint w where w.active and 'attendance.marked' = any (w.events) loop
    begin
      perform public.ct_webhook_emit(r.school_id, 'attendance.marked', jsonb_build_object('date', v_day, 'sections', coalesce((
        select jsonb_agg(jsonb_build_object('section_id', x.section_id, 'class', x.cls, 'students_marked', x.n, 'present', x.p, 'absent', x.a, 'late', x.l, 'leave', x.lv) order by x.cls)
          from (select a.section_id, c.name || '-' || sec.name cls, count(distinct a.student_id) n,
                       count(distinct a.student_id) filter (where a.status = 'present') p, count(distinct a.student_id) filter (where a.status = 'absent') a,
                       count(distinct a.student_id) filter (where a.status = 'late') l, count(distinct a.student_id) filter (where a.status = 'leave') lv
                  from public.attendance_record a join public.section sec on sec.id = a.section_id join public.class c on c.id = sec.class_id
                 where a.school_id = r.school_id and a.on_date = v_day group by a.section_id, c.name, sec.name) x), '[]'::jsonb)));
      v_n := v_n + 1;
    exception when others then raise warning 'attendance summary failed for %: %', r.school_id, sqlerrm; end;
  end loop;
  return v_n;
end $$;

revoke all on function public.ct_api_key_create(text, text[], text[], timestamptz, integer), public.ct_api_key_revoke(bigint),
  public.ct_webhook_add(text, text[], text), public.ct_webhook_update(bigint, text[], boolean), public.ct_webhook_rotate(bigint),
  public.ct_webhook_remove(bigint), public.ct_webhook_test(bigint), public.ct_webhook_redeliver(bigint) from public, anon;
grant execute on function public.ct_api_key_create(text, text[], text[], timestamptz, integer), public.ct_api_key_revoke(bigint),
  public.ct_webhook_add(text, text[], text), public.ct_webhook_update(bigint, text[], boolean), public.ct_webhook_rotate(bigint),
  public.ct_webhook_remove(bigint), public.ct_webhook_test(bigint), public.ct_webhook_redeliver(bigint) to authenticated;
revoke all on function public.ct_webhook_emit(bigint, text, jsonb), public._ct_webhook_wanted(bigint, text), public.ct_webhook_dispatch(bigint),
  public.ct_webhook_sign(text, bigint, text), public.ct_webhook_attendance_daily(date), public._ct_wh_student(), public._ct_wh_fee_payment(),
  public._ct_wh_assessment(), public._ct_wh_semester_result() from public, anon, authenticated;
grant execute on function public.ct_webhook_dispatch(bigint), public.ct_webhook_sign(text, bigint, text), public.ct_webhook_attendance_daily(date) to service_role;

-- ============================================================ the ONE call each /api/v1 request makes (service role only)
create or replace function public.ct_api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.ct_api_key; u public.ct_api_key_use; v_res jsonb; v_rows jsonb; v_lim integer; v_cur bigint := 0; v_id bigint; v_scope text;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], ''); v_year bigint; v_sec bigint; v_from date; v_to date; v_he boolean;
  v_kind text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_token is null or p_token !~ '^ctk_[0-9a-f]{48}$' then return public._ct_api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from public.ct_api_key where key_hash = encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return public._ct_api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if public.sc_status_off(k.school_id) then return public._ct_api_err(403, 'suspended', 'This institution is not active'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return public._ct_api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  insert into public.ct_api_key_use (key_id, school_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.school_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = public.ct_api_key_use.total + 1,
    win_count = case when public.ct_api_key_use.win_start is null or public.ct_api_key_use.win_start < now() - interval '1 minute' then 1 else public.ct_api_key_use.win_count + 1 end,
    win_start = case when public.ct_api_key_use.win_start is null or public.ct_api_key_use.win_start < now() - interval '1 minute' then now() else public.ct_api_key_use.win_start end
  returning * into u;
  if u.win_count > k.rate_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', k.rate_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || k.rate_limit || ' a minute for this key')));
  end if;
  if p_method <> 'GET' then return public._ct_api_err(405, 'method_not_allowed', 'This API is read-only') || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0)); end if;

  v_he := public.is_higher_ed(k.school_id);
  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    if nullif(p_q ->> 'cursor', '') is not null then
      if p_q ->> 'cursor' !~ '^[0-9]{1,18}$' then raise exception 'cursor'; end if;
      v_cur := (p_q ->> 'cursor')::bigint;
    end if;
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
    v_sec := nullif(p_q ->> 'section_id', '')::bigint;
    v_year := coalesce(nullif(p_q ->> 'academic_year_id', '')::bigint, (select y.id from public.academic_year y where y.school_id = k.school_id and y.is_current limit 1));
    v_to := coalesce(nullif(p_q ->> 'to', '')::date, (now() at time zone 'Asia/Kolkata')::date);
    v_from := coalesce(nullif(p_q ->> 'from', '')::date, v_to - 29);
    if v_from > v_to or v_to - v_from > 92 then raise exception 'range'; end if;
    v_kind := coalesce(nullif(lower(p_q ->> 'kind'), ''), case when v_he then 'semester' else 'marks' end);
    if v_kind not in ('marks', 'semester', 'courses') then raise exception 'kind'; end if;
  exception when others then
    return public._ct_api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, section_id, academic_year_id, from, to (at most 92 days apart) or kind)')
           || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
  end;

  v_scope := case
    when cardinality(p_path) = 0 or cardinality(p_path) > 2 then null
    when v_p1 = 'whoami' and cardinality(p_path) = 1 then ''
    when v_p1 = 'students' then 'students:read'
    when v_p1 = 'classes' and cardinality(p_path) = 1 then 'classes:read'
    when v_p1 = 'attendance' and cardinality(p_path) = 1 then 'attendance:read'
    when v_p1 = 'results' and cardinality(p_path) = 1 then 'results:read'
    when v_p1 = 'fees' and cardinality(p_path) = 1 then 'fees:read'
    else null end;
  if v_scope is null then return public._ct_api_err(404, 'not_found', 'No such endpoint'); end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then return public._ct_api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access'); end if;
  if v_p2 <> '' and v_id is null then return public._ct_api_err(404, 'not_found', 'Not found'); end if;

  begin
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'institution', (select jsonb_build_object('name', s.name, 'slug', s.slug, 'type', s.institution_type) from public.school s where s.id = k.school_id)));

    elsif v_p1 = 'students' then
      -- whitelisted fields only: no DOB, gender, email, phone, photo, ID numbers, health, discipline or guardians
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select s.id, s.admission_no, s.full_name, s.status, en.section_id, c.name as class, sec.name as section, en.roll_no,
               (select p.code from public.programme p where p.id = c.programme_id) programme, c.year_no, s.left_on, s.updated_at
          from public.student s
          left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = v_year
          left join public.section sec on sec.id = en.section_id left join public.class c on c.id = sec.class_id
         where s.school_id = k.school_id and (v_id is null or s.id = v_id) and s.id > v_cur
           and (v_sec is null or en.section_id = v_sec) and (nullif(p_q ->> 'status', '') is null or s.status = p_q ->> 'status')
           and (nullif(p_q ->> 'admission_no', '') is null or upper(s.admission_no) = upper(p_q ->> 'admission_no'))
         order by s.id limit v_lim + 1) r;

    elsif v_p1 = 'classes' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.level, r.id), '[]') into v_rows from (
        select c.id, c.name, c.level, c.year_no, (select p.code from public.programme p where p.id = c.programme_id) programme,
               coalesce((select jsonb_agg(jsonb_build_object('id', sec.id, 'name', sec.name,
                          'students', (select count(*) from public.student_enrollment en where en.section_id = sec.id and en.academic_year_id = v_year and en.status = 'active')) order by sec.name)
                           from public.section sec where sec.class_id = c.id), '[]') sections
          from public.class c where c.school_id = k.school_id and c.id > v_cur order by c.id limit v_lim + 1) r;

    elsif v_p1 = 'attendance' then
      -- per student over a date range (at most 92 days): counts of marked records by status
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select s.id, s.admission_no, en.section_id, v_from as "from", v_to as "to",
               count(a.id) marked, count(a.id) filter (where a.status = 'present') present, count(a.id) filter (where a.status = 'absent') absent,
               count(a.id) filter (where a.status = 'late') late, count(a.id) filter (where a.status = 'leave') leave,
               round(100.0 * count(a.id) filter (where a.status in ('present', 'late')) / nullif(count(a.id) filter (where a.status <> 'holiday'), 0), 1) percent
          from (select s0.id, s0.admission_no from public.student s0
                 where s0.school_id = k.school_id and s0.id > v_cur and s0.status = 'active'
                   and (v_sec is null or exists (select 1 from public.student_enrollment e0 where e0.student_id = s0.id and e0.section_id = v_sec and e0.academic_year_id = v_year))
                   and (nullif(p_q ->> 'student_id', '') is null or s0.id = (p_q ->> 'student_id')::bigint)
                 order by s0.id limit v_lim + 1) s
          left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = v_year
          left join public.attendance_record a on a.student_id = s.id and a.on_date between v_from and v_to and a.school_id = k.school_id
         group by s.id, s.admission_no, en.section_id) r;

    elsif v_p1 = 'results' then
      if v_kind = 'marks' then
        -- released marks only (the principal has released the assessment)
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select m.id, m.student_id, s.admission_no, a.id assessment_id, a.name assessment, sub.code subject_code, sub.name subject,
                 a.section_id, a.academic_year_id, a.max_marks, m.marks_obtained, m.grade, m.is_absent, a.published_at released_at
            from public.mark m join public.assessment a on a.id = m.assessment_id and a.is_published
            join public.student s on s.id = m.student_id join public.subject sub on sub.id = a.subject_id
           where m.school_id = k.school_id and a.school_id = k.school_id and m.id > v_cur
             and (v_sec is null or a.section_id = v_sec) and (nullif(p_q ->> 'academic_year_id', '') is null or a.academic_year_id = v_year)
             and (nullif(p_q ->> 'student_id', '') is null or m.student_id = (p_q ->> 'student_id')::bigint)
           order by m.id limit v_lim + 1) r;
      elsif v_kind = 'semester' then
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select sr.id, sr.student_id, s.admission_no, sr.semester_id, sr.semester_no, sr.credits_registered, sr.credits_earned, sr.sgpa, sr.cgpa, sr.backlogs, sr.published_at
            from public.semester_result sr join public.student s on s.id = sr.student_id
           where sr.school_id = k.school_id and sr.withheld_reason is null and sr.id > v_cur
             and (nullif(p_q ->> 'student_id', '') is null or sr.student_id = (p_q ->> 'student_id')::bigint)
             and (nullif(p_q ->> 'semester_id', '') is null or sr.semester_id = (p_q ->> 'semester_id')::bigint)
           order by sr.id limit v_lim + 1) r;
      else
        -- course grades of semesters published (not withheld) for that student
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select cr.id, cr.student_id, s.admission_no, cr.semester_id, c.code course_code, c.name course, cr.attempt, cr.kind, cr.credits, cr.grade, cr.point, cr.passed
            from public.course_result cr join public.student s on s.id = cr.student_id join public.course c on c.id = cr.course_id
           where cr.school_id = k.school_id and cr.id > v_cur
             and exists (select 1 from public.semester_result sr where sr.semester_id = cr.semester_id and sr.student_id = cr.student_id and sr.withheld_reason is null)
             and (nullif(p_q ->> 'student_id', '') is null or cr.student_id = (p_q ->> 'student_id')::bigint)
             and (nullif(p_q ->> 'semester_id', '') is null or cr.semester_id = (p_q ->> 'semester_id')::bigint)
           order by cr.id limit v_lim + 1) r;
      end if;

    elsif v_p1 = 'fees' then
      -- invoices only: amounts, paid, status. No payment modes, references, card or bank data.
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select f.id, f.student_id, s.admission_no, f.academic_year_id, f.section_id, f.title, f.amount, f.paid_amount, greatest(f.amount - f.paid_amount, 0) balance,
               f.due_date, f.status
          from public.fee_invoice f join public.student s on s.id = f.student_id
         where f.school_id = k.school_id and f.academic_year_id = v_year and f.status <> 'cancelled' and f.id > v_cur
           and (v_sec is null or f.section_id = v_sec) and (nullif(p_q ->> 'status', '') is null or f.status = p_q ->> 'status')
           and (nullif(p_q ->> 'student_id', '') is null or f.student_id = (p_q ->> 'student_id')::bigint)
         order by f.id limit v_lim + 1) r;
    end if;

    if v_rows is not null then
      if v_id is not null then
        v_res := case when jsonb_array_length(v_rows) = 0 then public._ct_api_err(404, 'not_found', 'Not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows -> 0)) end;
      else
        v_res := jsonb_build_object('status', 200, 'body', public._ct_api_page(v_rows, v_lim));
      end if;
    end if;
    if v_p1 <> 'whoami' then
      insert into public.access_event (school_id, university_id, actor_name, actor_role, kind, action, entity, entity_id, label, ip, ua)
      values (k.school_id, (select s.university_id from public.school s where s.id = k.school_id), 'API key: ' || k.name, 'api', 'view', 'read through the API',
              'api_' || v_p1, v_id::text, left(initcap(v_p1) || ' read through the API (' || k.name || ')', 160),
              case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    end if;
  exception when others then
    raise warning 'ct_api_call failed: %', sqlerrm;
    return public._ct_api_err(500, 'server_error', 'Something went wrong; try again') || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
  end;
  return v_res || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
end $$;
revoke all on function public.ct_api_call(text, text, text, text[], jsonb) from public, anon, authenticated;
grant execute on function public.ct_api_call(text, text, text, text[], jsonb) to service_role;

-- ============================================================ cron
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('ct-webhook-dispatch', 'ct-webhook-attendance', 'ct-webhook-purge');
  perform cron.schedule('ct-webhook-dispatch', '* * * * *', 'select public.ct_webhook_dispatch(null)');
  perform cron.schedule('ct-webhook-attendance', '30 14 * * *', 'select public.ct_webhook_attendance_daily()');
  perform cron.schedule('ct-webhook-purge', '55 21 * * *', $c$delete from public.ct_webhook_delivery where created_at < now() - interval '30 days' and status in ('delivered', 'dead')$c$);
end $$;

notify pgrst, 'reload schema';
