-- Eternity Admissions (1049): messaging connectors. The institution (admissions head, or its IT coordinator) connects its OWN email, SMS
-- and WhatsApp providers; from then on the outbox (1047) is really sent through them by the sender (the Admissions Worker, every few minutes
-- and right after a message is made): adm.sender_claim hands out due messages with the provider's keys for that one call, adm.sender_settle
-- records the answer (sent, retried with back-off, or failed with the provider's reason), adm.sender_status takes delivery / read / failure
-- notices from the provider and STOP replies (opt-out).
--   Providers. Email: SMTP, Amazon SES, Resend, SendGrid. SMS: MSG91, Twilio, Gupshup, Kaleyra (India: DLT sender id, entity id, and the
--   DLT template id on every SMS template). WhatsApp Business: Meta Cloud API, Gupshup, Interakt, AiSensy, Twilio.
--   Keys. Public settings (sender id, from address, region) are kept on the row; every secret field only in ONE vault secret per connector
--   holding a JSON object, named 'admconn:<org>:<id>:<uuid>' (the Finance gateway pattern, 0864). hints keep the last 4 characters. Nobody
--   reads a secret back: the screens are write-only and show the hint; only the service role decrypts, for one send or one test.
--   Rules. Opted-out (DPDP) and no-consent enquiries are never sent (checked again at sending time); promotional SMS only 10:00-21:00 India
--   time (TRAI); a rate per minute and an optional daily cap per connector; three tries with back-off, then "failed" with the reason.
--   The DEMO never sends: its database marks every message "demo: not sent" (adm._is_demo), claims nothing, and its build refuses to send.
-- Needs 1047. Idempotent. Self-test: scripts/test-1049.sql.
begin;

-- ============================================================ 1. connectors
create table if not exists adm.connector (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  channel         text not null check (channel in ('email', 'sms', 'whatsapp', 'calls')),
  provider        text not null check (provider in ('smtp', 'ses', 'resend', 'sendgrid', 'msg91', 'twilio', 'gupshup', 'kaleyra',
                                                    'meta_wa', 'gupshup_wa', 'interakt', 'aisensy', 'twilio_wa',
                                                    'exotel', 'knowlarity', 'ozonetel', 'myoperator', 'twilio_voice')),
  label           text not null check (char_length(btrim(label)) between 2 and 80),
  config          jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 4000),
  secret_id       uuid,
  hints           jsonb not null default '{}'::jsonb,
  is_active       boolean not null default false,
  rate_per_min    integer not null default 60 check (rate_per_min between 1 and 6000),
  daily_cap       integer check (daily_cap is null or daily_cap between 1 and 10000000),
  status_key      text not null default encode(extensions.gen_random_bytes(18), 'hex') unique,
  feed_id         bigint references adm.feed(id) on delete set null,
  tested_at       timestamptz,
  tested_ok       boolean,
  test_note       text check (test_note is null or char_length(test_note) <= 300),
  ticket_hash     text,
  ticket_until    timestamptz,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists adm_connector_one_active on adm.connector (org_id, channel) where is_active;
create index if not exists adm_connector_org on adm.connector (org_id);
create index if not exists adm_connector_feed on adm.connector (feed_id) where feed_id is not null;

-- the outbox learns sending
alter table adm.outbox add column if not exists connector_id bigint references adm.connector(id) on delete set null;
alter table adm.outbox add column if not exists attempts integer not null default 0;
alter table adm.outbox add column if not exists next_try_at timestamptz;
alter table adm.outbox add column if not exists claimed_at timestamptz;
alter table adm.outbox add column if not exists provider_ref text check (provider_ref is null or char_length(provider_ref) <= 120);
alter table adm.outbox add column if not exists delivered_at timestamptz;
alter table adm.outbox add column if not exists read_at timestamptz;
alter table adm.outbox add column if not exists template_ref text check (template_ref is null or char_length(template_ref) <= 512);
alter table adm.outbox add column if not exists promo boolean not null default false;
alter table adm.outbox drop constraint if exists outbox_status_check;
alter table adm.outbox add constraint outbox_status_check check (status in ('demo_not_sent', 'waiting_sender', 'queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'cancelled'));
create index if not exists adm_outbox_due on adm.outbox (org_id, channel, id) where status = 'queued';
create index if not exists adm_outbox_ref on adm.outbox (connector_id, provider_ref) where provider_ref is not null;
create index if not exists adm_outbox_sending on adm.outbox (claimed_at) where status = 'sending';
create index if not exists adm_outbox_connector on adm.outbox (connector_id);

-- templates: SMS category (DLT: service or promotional) and wider WhatsApp template names (Gupshup uses ids with dashes, Twilio HX...)
alter table adm.template add column if not exists category text not null default 'service' check (category in ('service', 'promo'));
alter table adm.template drop constraint if exists template_wa_name_check;
alter table adm.template add constraint template_wa_name_check check (wa_name is null or wa_name ~ '^[A-Za-z0-9_-]{1,512}$');

select adm.audit_attach('adm.connector'), adm.attach_write_guard('adm.connector');

-- ============================================================ 2. fields per provider
-- {channel, public: [...], secret: [...], need: [...]}  need = fields that must be filled before the connector can be switched on
create or replace function adm._conn_fields(p_provider text) returns jsonb language sql immutable as $$
  select case p_provider
    when 'smtp'       then '{"channel":"email","public":["host","port","username","from_email","from_name"],"secret":["password"],"need":["host","port","username","from_email","password"]}'
    when 'ses'        then '{"channel":"email","public":["region","from_email","from_name"],"secret":["access_key_id","secret_access_key"],"need":["region","from_email","access_key_id","secret_access_key"]}'
    when 'resend'     then '{"channel":"email","public":["from_email","from_name"],"secret":["api_key"],"need":["from_email","api_key"]}'
    when 'sendgrid'   then '{"channel":"email","public":["from_email","from_name"],"secret":["api_key"],"need":["from_email","api_key"]}'
    when 'msg91'      then '{"channel":"sms","public":["sender_id","pe_id","route"],"secret":["authkey"],"need":["sender_id","pe_id","authkey"]}'
    when 'twilio'     then '{"channel":"sms","public":["account_sid","from"],"secret":["auth_token"],"need":["account_sid","from","auth_token"]}'
    when 'gupshup'    then '{"channel":"sms","public":["userid","sender_id","pe_id"],"secret":["password"],"need":["userid","sender_id","pe_id","password"]}'
    when 'kaleyra'    then '{"channel":"sms","public":["sid","sender_id","pe_id"],"secret":["api_key"],"need":["sid","sender_id","api_key"]}'
    when 'meta_wa'    then '{"channel":"whatsapp","public":["phone_number_id","waba_id","language"],"secret":["token","app_secret"],"need":["phone_number_id","token"]}'
    when 'gupshup_wa' then '{"channel":"whatsapp","public":["source_number","app_name","language"],"secret":["api_key"],"need":["source_number","app_name","api_key"]}'
    when 'interakt'   then '{"channel":"whatsapp","public":["language"],"secret":["api_key"],"need":["api_key"]}'
    when 'aisensy'    then '{"channel":"whatsapp","public":["user_name_field"],"secret":["api_key"],"need":["api_key"]}'
    when 'twilio_wa'  then '{"channel":"whatsapp","public":["account_sid","from"],"secret":["auth_token"],"need":["account_sid","from","auth_token"]}'
    when 'exotel'       then '{"channel":"calls","public":["account_sid","subdomain","caller_id","api_key"],"secret":["api_token"],"need":[]}'
    when 'knowlarity'   then '{"channel":"calls","public":["k_number","caller_id"],"secret":["api_key","auth_token"],"need":[]}'
    when 'ozonetel'     then '{"channel":"calls","public":["username","campaign"],"secret":["api_key"],"need":[]}'
    when 'myoperator'   then '{"channel":"calls","public":["company_id","public_ivr_id"],"secret":["api_key","secret_token"],"need":[]}'
    when 'twilio_voice' then '{"channel":"calls","public":["account_sid","from"],"secret":["auth_token"],"need":[]}'
  end::jsonb
$$;

-- who connects providers: an admissions head, or the account's IT coordinator (0970: settings, not data)
create or replace function adm._conn_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select adm.has_role(p_org, 'head') or (auth.uid() is not null and adm.subscribed(p_org) and coalesce(core.is_it_coordinator_org(p_org), false))
$$;

create or replace function adm._conn_secret(c adm.connector) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select ds.decrypted_secret::jsonb from vault.decrypted_secrets ds where ds.id = c.secret_id), '{}'::jsonb)
$$;

-- p: {id?, provider, label, config{...public}, secret{...secret: blank keeps what is saved}, rate_per_min, daily_cap}
create or replace function adm.connector_save(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; c adm.connector; f jsonb; k text; v text; v_cfg jsonb := '{}'::jsonb; v_sec jsonb; h jsonb;
        v_prov text := btrim(coalesce(p ->> 'provider', ''));
begin
  if not adm._conn_admin(p_org) then raise exception 'Only an admissions head or the IT coordinator connects providers'; end if;
  if v_id is not null then
    select * into c from adm.connector where id = v_id and org_id = p_org for update;
    if c.id is null then raise exception 'Unknown connector'; end if;
    v_prov := c.provider;
  end if;
  f := adm._conn_fields(v_prov);
  if f is null then raise exception 'Choose a provider'; end if;
  if jsonb_typeof(coalesce(p -> 'config', '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p -> 'secret', '{}'::jsonb)) <> 'object' then raise exception 'Bad settings'; end if;
  -- public fields: only the provider's own, short, one line
  for k, v in select e.key, btrim(e.value) from jsonb_each_text(coalesce(p -> 'config', '{}'::jsonb)) e loop
    if not ((f -> 'public') ? k) then raise exception 'Unknown field %', k; end if;
    if v = '' then continue; end if;
    if char_length(v) > 300 or v ~ '[\r\n\t]' then raise exception 'The % looks wrong', replace(k, '_', ' '); end if;
    v_cfg := v_cfg || jsonb_build_object(k, v);
  end loop;
  -- checks a provider will refuse anyway, said here in words
  if v_cfg ? 'from_email' and v_cfg ->> 'from_email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The from address is not an email address'; end if;
  if v_prov = 'smtp' and v_cfg ? 'port' and v_cfg ->> 'port' not in ('465', '587', '2525') then raise exception 'SMTP port must be 465 (TLS), 587 or 2525 (STARTTLS)'; end if;
  if v_prov = 'smtp' and v_cfg ? 'host' and v_cfg ->> 'host' !~ '^[A-Za-z0-9.-]{3,200}\.[A-Za-z]{2,}$' then raise exception 'The SMTP server name looks wrong'; end if;
  if v_prov = 'ses' and v_cfg ? 'region' and v_cfg ->> 'region' !~ '^[a-z]{2}-[a-z]+-[0-9]$' then raise exception 'The SES region looks wrong (for example ap-south-1)'; end if;
  if v_prov in ('msg91', 'gupshup', 'kaleyra') and v_cfg ? 'sender_id' and v_cfg ->> 'sender_id' !~ '^[A-Za-z0-9]{6}$' then raise exception 'The DLT sender id (header) has 6 letters or digits'; end if;
  if v_cfg ? 'pe_id' and v_cfg ->> 'pe_id' !~ '^[0-9]{10,25}$' then raise exception 'The DLT entity id (PE ID) is 10 to 25 digits'; end if;
  if v_prov in ('twilio', 'twilio_wa', 'twilio_voice') and v_cfg ? 'account_sid' and v_cfg ->> 'account_sid' !~ '^AC[0-9a-f]{32}$' then raise exception 'The Twilio account SID starts with AC'; end if;
  if v_prov = 'meta_wa' and v_cfg ? 'phone_number_id' and v_cfg ->> 'phone_number_id' !~ '^[0-9]{5,25}$' then raise exception 'The WhatsApp phone number id is digits only'; end if;
  if v_prov = 'exotel' and v_cfg ? 'subdomain' and v_cfg ->> 'subdomain' !~ '^api(\.in)?\.exotel\.com$' then raise exception 'The Exotel API address is api.exotel.com or api.in.exotel.com'; end if;
  -- secret fields: write-only
  for k, v in select e.key, e.value from jsonb_each_text(coalesce(p -> 'secret', '{}'::jsonb)) e loop
    if not ((f -> 'secret') ? k) then raise exception 'Unknown field %', k; end if;
    if v is not null and v <> '' and (char_length(v) > 600 or v ~ '[\r\n]') then raise exception 'A secret looks wrong: paste it exactly as the provider shows it'; end if;
  end loop;
  if v_id is null then
    insert into adm.connector (org_id, channel, provider, label, config, rate_per_min, daily_cap, created_by)
    values (p_org, f ->> 'channel', v_prov, coalesce(nullif(btrim(p ->> 'label'), ''), initcap(replace(v_prov, '_', ' '))), v_cfg,
            coalesce(nullif(p ->> 'rate_per_min', '')::int, 60), nullif(p ->> 'daily_cap', '')::int, auth.uid())
    returning * into c;
  else
    update adm.connector set label = coalesce(nullif(btrim(p ->> 'label'), ''), label), config = v_cfg,
           rate_per_min = coalesce(nullif(p ->> 'rate_per_min', '')::int, rate_per_min), daily_cap = nullif(p ->> 'daily_cap', '')::int,
           tested_at = null, tested_ok = null, test_note = null, updated_at = now()
     where id = c.id returning * into c;
  end if;
  -- merge the typed secrets into the saved ones (blank keeps)
  v_sec := adm._conn_secret(c); h := c.hints;
  for k, v in select e.key, e.value from jsonb_each_text(coalesce(p -> 'secret', '{}'::jsonb)) e where e.value is not null and btrim(e.value) <> '' loop
    v_sec := v_sec || jsonb_build_object(k, btrim(v));
    h := h || jsonb_build_object(k, '...' || right(btrim(v), 4));
  end loop;
  if v_sec <> '{}'::jsonb then
    if c.secret_id is null then
      c.secret_id := vault.create_secret(v_sec::text, 'admconn:' || p_org || ':' || c.id || ':' || gen_random_uuid(), 'Eternity Admissions: provider keys');
    else
      perform vault.update_secret(c.secret_id, v_sec::text);
    end if;
    update adm.connector set secret_id = c.secret_id, hints = h where id = c.id;
  end if;
  -- an active connector that lost a needed field is switched off
  if c.is_active and exists (select 1 from jsonb_array_elements_text(f -> 'need') n where not (v_cfg ? n) and not (h ? n)) then
    update adm.connector set is_active = false where id = c.id;
  end if;
  perform adm._log(p_org, 'change', case when v_id is null then 'added' else 'changed' end, 'connector', c.id::text, c.label, null, null, null,
                   jsonb_build_object('provider', v_prov, 'secrets_changed', (select coalesce(jsonb_agg(e.key), '[]'::jsonb) from jsonb_each_text(coalesce(p -> 'secret', '{}'::jsonb)) e where btrim(coalesce(e.value, '')) <> '')));
  return c.id;
end $$;

-- Switch on (one per channel: the others of that channel go off) or off. Switching on releases recent waiting messages of that channel.
create or replace function adm.connector_activate(p_org uuid, p_id bigint, p_on boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare c adm.connector; f jsonb; n int := 0;
begin
  if not adm._conn_admin(p_org) then raise exception 'Only an admissions head or the IT coordinator connects providers'; end if;
  select * into c from adm.connector where id = p_id and org_id = p_org for update;
  if c.id is null then raise exception 'Unknown connector'; end if;
  f := adm._conn_fields(c.provider);
  if p_on then
    if exists (select 1 from jsonb_array_elements_text(f -> 'need') x where not (c.config ? x) and not (c.hints ? x)) then
      raise exception 'Fill in every needed field first (%)', (select string_agg(replace(x, '_', ' '), ', ') from jsonb_array_elements_text(f -> 'need') x where not (c.config ? x) and not (c.hints ? x));
    end if;
    update adm.connector set is_active = false where org_id = p_org and channel = c.channel and id <> c.id and is_active;
    update adm.connector set is_active = true, updated_at = now() where id = c.id;
    if c.channel <> 'calls' and not adm._is_demo() then
      update adm.outbox set status = 'queued', next_try_at = now(), error = null
       where org_id = p_org and channel = c.channel and status = 'waiting_sender' and created_at > now() - interval '72 hours';
      get diagnostics n = row_count;
    end if;
  else
    update adm.connector set is_active = false, updated_at = now() where id = c.id;
    update adm.outbox set status = 'waiting_sender' where org_id = p_org and channel = c.channel and status = 'queued';
  end if;
  perform adm._log(p_org, 'change', case when p_on then 'switched on' else 'switched off' end, 'connector', c.id::text, c.label, null, null, null, jsonb_build_object('released', n));
  return n;
end $$;

create or replace function adm.connector_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c adm.connector;
begin
  if not adm._conn_admin(p_org) then raise exception 'Only an admissions head or the IT coordinator connects providers'; end if;
  select * into c from adm.connector where id = p_id and org_id = p_org for update;
  if c.id is null then raise exception 'Unknown connector'; end if;
  if c.is_active then update adm.outbox set status = 'waiting_sender' where org_id = p_org and channel = c.channel and status = 'queued'; end if;
  delete from adm.connector where id = c.id;
  if c.secret_id is not null then delete from vault.secrets where id = c.secret_id; end if;
  perform adm._log(p_org, 'change', 'removed', 'connector', c.id::text, c.label);
end $$;

-- The connectors of one institution as the screens show them (no secrets: hints only).
create or replace function adm.connectors(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when adm._conn_admin(p_org) then coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'channel', c.channel, 'provider', c.provider, 'label', c.label, 'config', c.config, 'hints', c.hints, 'is_active', c.is_active,
      'rate_per_min', c.rate_per_min, 'daily_cap', c.daily_cap, 'tested_at', c.tested_at, 'tested_ok', c.tested_ok, 'test_note', c.test_note,
      'status_key', c.status_key, 'feed_id', c.feed_id,
      'sent_7d', (select count(*) from adm.outbox o where o.connector_id = c.id and o.status in ('sent', 'delivered', 'read') and o.created_at > now() - interval '7 days'),
      'failed_7d', (select count(*) from adm.outbox o where o.connector_id = c.id and o.status = 'failed' and o.created_at > now() - interval '7 days'))
    order by c.channel, c.is_active desc, c.id), '[]'::jsonb) end
    from adm.connector c where c.org_id = p_org
$$;

-- What each channel would do with a message right now (the screens and the outbox note): demo | ready | none
create or replace function adm.sender_ready(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('demo', adm._is_demo(),
    'email', exists (select 1 from adm.connector c where c.org_id = p_org and c.channel = 'email' and c.is_active),
    'sms', exists (select 1 from adm.connector c where c.org_id = p_org and c.channel = 'sms' and c.is_active),
    'whatsapp', exists (select 1 from adm.connector c where c.org_id = p_org and c.channel = 'whatsapp' and c.is_active),
    'calls', exists (select 1 from adm.connector c where c.org_id = p_org and c.channel = 'calls' and c.is_active))
   where adm.has_role(p_org, 'viewer') or adm._conn_admin(p_org)
$$;

-- ============================================================ 3. the test send (a one-time ticket: the screen asks, the server sends)
create or replace function adm.connector_ticket(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not adm._conn_admin(p_org) then raise exception 'Only an admissions head or the IT coordinator connects providers'; end if;
  update adm.connector set ticket_hash = encode(extensions.digest(v, 'sha256'), 'hex'), ticket_until = now() + interval '2 minutes' where id = p_id and org_id = p_org;
  if not found then raise exception 'Unknown connector'; end if;
  return v;
end $$;

-- service only: the connector with its keys, for one test (the ticket is used up)
create or replace function adm.connector_load(p_ticket text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c adm.connector;
begin
  select * into c from adm.connector where ticket_hash = encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex') and ticket_until > now() for update;
  if c.id is null then return null; end if;
  update adm.connector set ticket_hash = null, ticket_until = null where id = c.id;
  return jsonb_build_object('id', c.id, 'org_id', c.org_id, 'channel', c.channel, 'provider', c.provider, 'config', c.config,
                            'secret', adm._conn_secret(c)::text, 'demo', adm._is_demo());
end $$;

create or replace function adm.connector_tested(p_id bigint, p_ok boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare c adm.connector;
begin
  update adm.connector set tested_at = now(), tested_ok = p_ok, test_note = left(p_note, 300) where id = p_id returning * into c;
  if c.id is not null then perform adm._log(c.org_id, 'change', case when p_ok then 'test sent' else 'test failed' end, 'connector', c.id::text, c.label, null, null, null, jsonb_build_object('note', left(p_note, 300))); end if;
end $$;

-- ============================================================ 4. the outbox: queued when a provider is on
create or replace function adm._sender_state_ch(p_org uuid, p_channel text) returns text
language sql stable security definer set search_path = '' as $$
  select case when adm._is_demo() then 'demo_not_sent'
              when exists (select 1 from adm.connector c where c.org_id = p_org and c.channel = p_channel and c.is_active) then 'queued'
              else 'waiting_sender' end
$$;

create or replace function adm._queue(p_org uuid, p_lead bigint, p_app bigint, p_tpl adm.template, p_why text, p_batch uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l adm.lead; a adm.application; v_to text; v_id bigint; v_state text := adm._sender_state_ch(p_org, p_tpl.channel);
begin
  select * into a from adm.application where id = p_app;
  select * into l from adm.lead where id = coalesce(p_lead, a.lead_id);
  if l.id is not null and l.opted_out_at is not null then return null; end if;
  if l.id is not null and l.consent_at is null then return null; end if;
  v_to := case p_tpl.channel when 'email' then coalesce(l.email, (select email from adm.applicant where id = a.applicant_id)) else coalesce(l.phone, a.phone) end;
  if v_to is null then return null; end if;
  insert into adm.outbox (org_id, lead_id, application_id, channel, to_addr, subject, body, template_id, batch_id, why, status, by_id, next_try_at, template_ref, promo)
  values (p_org, l.id, a.id, p_tpl.channel, v_to, adm._fill(p_tpl.subject, l, a), adm._fill(p_tpl.body, l, a), p_tpl.id, p_batch, p_why, v_state, auth.uid(),
          case when v_state = 'queued' then now() end, case p_tpl.channel when 'sms' then p_tpl.dlt_id when 'whatsapp' then p_tpl.wa_name end,
          coalesce(p_tpl.category, 'service') = 'promo')
  returning id into v_id;
  if l.id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, l.id, auth.uid(), coalesce(adm._actor_name(), 'Automation'), 'message',
            left(initcap(p_tpl.channel) || ' queued: ' || coalesce(adm._fill(p_tpl.subject, l, a), p_tpl.name)
                 || case v_state when 'demo_not_sent' then ' (demo: not sent)' when 'queued' then '' else ' (sends once a provider is connected)' end, 1000),
            jsonb_build_object('outbox_id', v_id, 'template_id', p_tpl.id));
  end if;
  return v_id;
end $$;

-- the bulk answer names the state per channel now
create or replace function adm.send_bulk(p_org uuid, p_template bigint, f jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t adm.template; v_batch uuid := gen_random_uuid(); v_id bigint; n int := 0; k int := 0; l bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sends bulk messages'; end if;
  select * into t from adm.template where id = p_template and org_id = p_org and is_active;
  if t.id is null then raise exception 'Choose a template'; end if;
  if (select count(*) from adm._audience(p_org, f)) > 20000 then raise exception 'Narrow the filter: at most 20,000 at a time'; end if;
  perform set_config('adm.quiet', 'on', true);
  for l in select * from adm._audience(p_org, f) loop
    v_id := adm._queue(p_org, l, null, t, 'bulk', v_batch);
    if v_id is null then k := k + 1; else n := n + 1; end if;
  end loop;
  perform set_config('adm.quiet', 'off', true);
  perform adm._log(p_org, 'batch', 'queued', 'outbox', v_batch::text, t.name, null, null, null, jsonb_build_object('queued', n, 'skipped', k, 'filter', f));
  return jsonb_build_object('batch', v_batch, 'queued', n, 'skipped', k, 'status', adm._sender_state_ch(p_org, t.channel));
end $$;

-- p: {..., category} (templates learn the SMS category)
create or replace function adm.save_template(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes message templates'; end if;
  if p ->> 'channel' = 'email' and char_length(btrim(coalesce(p ->> 'subject', ''))) < 2 then raise exception 'An email needs a subject'; end if;
  if p ->> 'channel' = 'sms' and char_length(coalesce(p ->> 'body', '')) > 480 then raise exception 'An SMS can be at most 480 letters'; end if;
  if nullif(p ->> 'event', '') is not null then
    update adm.template set event = null where org_id = p_org and event = p ->> 'event' and channel = p ->> 'channel' and id is distinct from v_id;
  end if;
  if v_id is null then
    insert into adm.template (org_id, channel, name, subject, body, dlt_id, wa_name, event, is_active, category)
    values (p_org, p ->> 'channel', btrim(p ->> 'name'), nullif(btrim(p ->> 'subject'), ''), p ->> 'body', nullif(btrim(p ->> 'dlt_id'), ''), nullif(btrim(p ->> 'wa_name'), ''),
            nullif(p ->> 'event', ''), coalesce((p ->> 'is_active')::boolean, true), coalesce(nullif(p ->> 'category', ''), 'service'))
    returning id into v_id;
  else
    update adm.template set channel = p ->> 'channel', name = btrim(p ->> 'name'), subject = nullif(btrim(p ->> 'subject'), ''), body = p ->> 'body',
           dlt_id = nullif(btrim(p ->> 'dlt_id'), ''), wa_name = nullif(btrim(p ->> 'wa_name'), ''), event = nullif(p ->> 'event', ''),
           is_active = coalesce((p ->> 'is_active')::boolean, true), category = coalesce(nullif(p ->> 'category', ''), category) where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown template'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A template with this name already exists';
end $$;

-- opt-out also stops what is already queued
create or replace function adm.opt_out(p_org uuid, p_lead bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  update adm.lead set opted_out_at = now(), opted_out_by = left(coalesce(adm._actor_name(), 'office') || coalesce(': ' || nullif(btrim(p_note), ''), ''), 200) where id = p_lead and opted_out_at is null;
  update adm.outbox set status = 'cancelled', error = 'Withdrew consent' where lead_id = p_lead and status in ('waiting_sender', 'queued');
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note) values (p_org, p_lead, auth.uid(), adm._actor_name(), 'system', left('Withdrew consent to be contacted' || coalesce(': ' || nullif(btrim(p_note), ''), ''), 1000));
end $$;

-- "Send what is waiting": messages made before a provider was connected (head).
create or replace function adm.sender_release(p_org uuid, p_channel text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sends waiting messages'; end if;
  if adm._sender_state_ch(p_org, p_channel) <> 'queued' then raise exception 'Connect and switch on a provider for this channel first'; end if;
  update adm.outbox set status = 'queued', next_try_at = now(), error = null where org_id = p_org and channel = p_channel and status = 'waiting_sender';
  get diagnostics n = row_count;
  perform adm._log(p_org, 'batch', 'released', 'outbox', p_channel, p_channel, null, null, null, jsonb_build_object('released', n));
  return n;
end $$;

-- A failed message again (head): one more round of tries.
create or replace function adm.sender_retry(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head retries messages'; end if;
  update adm.outbox o set status = adm._sender_state_ch(p_org, o.channel), attempts = 0, next_try_at = now(), error = null
   where o.id = p_id and o.org_id = p_org and o.status = 'failed'
     and not exists (select 1 from adm.lead l where l.id = o.lead_id and l.opted_out_at is not null);
  if not found then raise exception 'Only a failed message can be tried again'; end if;
end $$;

drop function if exists adm.outbox_list(uuid, uuid);
create or replace function adm.outbox_list(p_org uuid, p_batch uuid default null, p_status text default null)
returns table (id bigint, lead_id bigint, lead_no text, full_name text, channel text, to_addr text, subject text, status text, why text, created_at timestamptz,
               error text, sent_at timestamptz, delivered_at timestamptz, read_at timestamptz, attempts integer, provider text)
language sql stable security definer set search_path = '' as $$
  select o.id, l.id, l.lead_no, l.full_name, o.channel, o.to_addr, o.subject, o.status, o.why, o.created_at, o.error, o.sent_at, o.delivered_at, o.read_at, o.attempts,
         (select c.label from adm.connector c where c.id = o.connector_id)
    from adm.outbox o left join adm.lead l on l.id = o.lead_id
   where o.org_id = p_org and adm.has_role(p_org, 'head') and (p_batch is null or o.batch_id = p_batch) and (p_status is null or o.status = p_status)
   order by o.id desc limit 1000
$$;

create or replace function adm.sender_stats(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when adm.has_role(p_org, 'head') then coalesce(jsonb_object_agg(x.status, x.n), '{}'::jsonb) end
    from (select o.status, count(*) n from adm.outbox o where o.org_id = p_org and o.created_at > now() - interval '30 days' group by o.status) x
$$;

-- ============================================================ 5. the sender (service role only: the Admissions Worker)
-- Hands out due messages, at most p_limit, each connector within its rate per minute and daily cap; promotional SMS only 10:00-21:00 India
-- time; opted-out enquiries are cancelled here too. A message stuck "sending" for 10 minutes (a sender that died) is handed out again.
create or replace function adm.sender_claim(p_limit integer default 50)
returns table (id bigint, attempt integer, org_id uuid, channel text, provider text, to_addr text, subject text, body text, template_ref text, config jsonb, secret text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c adm.connector; v_room int; v_left int := least(greatest(coalesce(p_limit, 50), 1), 200); v_hour int := extract(hour from now() at time zone 'Asia/Kolkata');
begin
  if adm._is_demo() then return; end if;   -- the demo never sends
  perform set_config('adm.merge', 'on', true);
  update adm.outbox o set status = 'queued', next_try_at = now() where o.status = 'sending' and o.claimed_at < now() - interval '10 minutes';
  update adm.outbox o set status = 'cancelled', error = 'Withdrew consent'
   where o.status = 'queued' and exists (select 1 from adm.lead l where l.id = o.lead_id and (l.opted_out_at is not null or l.consent_at is null));
  for c in select x.* from adm.connector x where x.is_active and x.channel <> 'calls' and adm.writable(x.org_id) and adm.subscribed(x.org_id)
             and exists (select 1 from adm.outbox o where o.org_id = x.org_id and o.channel = x.channel and o.status = 'queued' and coalesce(o.next_try_at, o.created_at) <= now())
           order by random() loop
    exit when v_left <= 0;
    v_room := c.rate_per_min - (select count(*) from adm.outbox o where o.connector_id = c.id and o.claimed_at > now() - interval '1 minute');
    if c.daily_cap is not null then
      v_room := least(v_room, c.daily_cap - (select count(*) from adm.outbox o where o.connector_id = c.id and o.claimed_at > now() - interval '24 hours'));
    end if;
    v_room := least(v_room, v_left);
    continue when v_room <= 0;
    return query
    with due as (
      select o.id from adm.outbox o
       where o.org_id = c.org_id and o.channel = c.channel and o.status = 'queued' and coalesce(o.next_try_at, o.created_at) <= now()
         and (not o.promo or c.channel <> 'sms' or v_hour between 10 and 20)
       order by o.id limit v_room for update skip locked),
    up as (
      update adm.outbox o set status = 'sending', claimed_at = now(), attempts = o.attempts + 1, connector_id = c.id
        from due where o.id = due.id
      returning o.id, o.attempts, o.org_id, o.channel, o.to_addr, o.subject, o.body, o.template_ref)
    select up.id, up.attempts, up.org_id, up.channel, c.provider, up.to_addr, up.subject, up.body, up.template_ref, c.config, adm._conn_secret(c)::text from up;
    get diagnostics v_room = row_count;
    v_left := v_left - v_room;
  end loop;
  perform set_config('adm.merge', 'off', true);
end $$;

-- The provider's answer for one try. p_retry: the failure may pass on a later try (time-out, 5xx, rate limit).
create or replace function adm.sender_settle(p_id bigint, p_attempt integer, p_ok boolean, p_ref text, p_error text, p_retry boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare o adm.outbox;
begin
  select * into o from adm.outbox where id = p_id for update;
  if o.id is null or o.status <> 'sending' or o.attempts <> p_attempt then return; end if;   -- an old try: ignored
  perform set_config('adm.merge', 'on', true);
  if p_ok then
    update adm.outbox set status = 'sent', sent_at = now(), provider_ref = left(nullif(btrim(p_ref), ''), 120), error = null where id = o.id;
  elsif p_retry and o.attempts < 3 then
    update adm.outbox set status = 'queued', next_try_at = now() + make_interval(mins => 5 * o.attempts * o.attempts), error = left(p_error, 300) where id = o.id;
  else
    update adm.outbox set status = 'failed', error = left(coalesce(nullif(btrim(p_error), ''), 'The provider refused it'), 300) where id = o.id;
    if o.lead_id is not null then
      insert into adm.activity (org_id, lead_id, by_name, kind, note, detail)
      values (o.org_id, o.lead_id, 'Sender', 'system', left(initcap(o.channel) || ' not sent: ' || coalesce(nullif(btrim(p_error), ''), 'the provider refused it'), 1000), jsonb_build_object('outbox_id', o.id));
    end if;
  end if;
  perform set_config('adm.merge', 'off', true);
end $$;

-- Delivery notices from a provider (/api/connectors/status/<status_key>). p: [{ref, status: sent|delivered|read|failed, reason}] and
-- [{stop_phone}] / [{stop_email}] for STOP replies and unsubscribes (DPDP: the person withdrew consent).
create or replace function adm.sender_status(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c adm.connector; e jsonb; n int := 0; s int := 0; v_phone text; v_mail text; k bigint;
begin
  select * into c from adm.connector where status_key = btrim(coalesce(p_key, ''));
  if c.id is null then raise exception 'Unknown connector'; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Send a list'; end if;
  perform set_config('adm.merge', 'on', true);
  for e in select x from jsonb_array_elements(p) x limit 500 loop
    if nullif(e ->> 'ref', '') is not null then
      update adm.outbox o set
          status = case when e ->> 'status' = 'read' then 'read'
                        when e ->> 'status' = 'delivered' and o.status <> 'read' then 'delivered'
                        when e ->> 'status' = 'failed' then 'failed' else o.status end,
          delivered_at = case when e ->> 'status' in ('delivered', 'read') then coalesce(o.delivered_at, now()) else o.delivered_at end,
          read_at = case when e ->> 'status' = 'read' then coalesce(o.read_at, now()) else o.read_at end,
          error = case when e ->> 'status' = 'failed' then left(coalesce(nullif(e ->> 'reason', ''), 'Not delivered'), 300) else o.error end
       where o.connector_id = c.id and o.provider_ref = left(e ->> 'ref', 120) and o.status in ('sent', 'delivered', 'read', 'sending');
      get diagnostics k = row_count; n := n + k;
    end if;
    v_phone := adm._norm_phone(e ->> 'stop_phone'); v_mail := lower(btrim(e ->> 'stop_email'));
    if v_phone ~ '^[0-9]{8,15}$' or v_mail ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      for k in select l.id from adm.lead l where l.org_id = c.org_id and l.opted_out_at is null
                 and ((v_phone is not null and (l.phone = v_phone or l.alt_phone = v_phone)) or (v_mail is not null and l.email = v_mail)) loop
        update adm.lead set opted_out_at = now(), opted_out_by = left('Replied STOP (' || c.label || ')', 200) where id = k;
        update adm.outbox set status = 'cancelled', error = 'Withdrew consent' where lead_id = k and status in ('waiting_sender', 'queued');
        insert into adm.activity (org_id, lead_id, by_name, kind, note) values (c.org_id, k, c.label, 'system', 'Withdrew consent to be contacted (replied STOP)');
        s := s + 1;
      end loop;
    end if;
  end loop;
  perform set_config('adm.merge', 'off', true);
  return jsonb_build_object('updated', n, 'opted_out', s);
end $$;

-- ============================================================ 6. row security and grants
alter table adm.connector enable row level security;
drop policy if exists connector_read on adm.connector;
create policy connector_read on adm.connector for select to authenticated using (adm._conn_admin(org_id));
revoke all on adm.connector from public, anon, authenticated;
grant select (id, org_id, channel, provider, label, config, hints, is_active, rate_per_min, daily_cap, feed_id, tested_at, tested_ok, test_note, created_at, updated_at)
  on adm.connector to authenticated;
grant all on adm.connector to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._conn_fields(text), adm._conn_admin(uuid), adm._conn_secret(adm.connector), adm.connector_load(text), adm.connector_tested(bigint, boolean, text),
  adm._sender_state_ch(uuid, text), adm._queue(uuid, bigint, bigint, adm.template, text, uuid), adm.sender_claim(integer),
  adm.sender_settle(bigint, integer, boolean, text, text, boolean), adm.sender_status(text, jsonb) from authenticated;
grant execute on function adm.connector_load(text), adm.connector_tested(bigint, boolean, text), adm.sender_claim(integer),
  adm.sender_settle(bigint, integer, boolean, text, text, boolean), adm.sender_status(text, jsonb) to service_role;
grant execute on function adm.connector_save(uuid, jsonb), adm.connector_activate(uuid, bigint, boolean), adm.connector_remove(uuid, bigint), adm.connectors(uuid),
  adm.sender_ready(uuid), adm.connector_ticket(uuid, bigint), adm.send_bulk(uuid, bigint, jsonb), adm.save_template(uuid, jsonb), adm.opt_out(uuid, bigint, text),
  adm.sender_release(uuid, text), adm.sender_retry(uuid, bigint), adm.outbox_list(uuid, uuid, text), adm.sender_stats(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
