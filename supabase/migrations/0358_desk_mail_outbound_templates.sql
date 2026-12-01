-- Eternity Desk, package F (2 of 3): outbound email, built OFF, with an outbox and editable templates.
--
-- Nothing is ever sent unless an institution connects a provider (Resend, Amazon SES, or an HTTPS relay), verifies its
-- sending domain and switches it on. Until then every mail Desk would send is still written to desk.mail_outbox with the
-- status 'not_sent' and the reason "Sender is off": the requester sees "reply sent in portal" on the tracker, the agent sees
-- "email not sent: sender off", and Desk never claims a mail was delivered.
--   * Provider keys live in Vault (hr payout pattern); the table keeps only the last 4 characters of each key.
--   * The outbox holds the template key and the variables; the app renders the branded message when it sends (the
--     Eternity house layout lives in apps/desk/src/lib/email-layout.ts).
--   * Hard bounces and complaints add the address to the suppression list; nothing is sent to it again.
--   * Templates: one row per organisation and key, copied from the built-in defaults by desk.install_templates(org).
--     Plain text with a closed list of {{variables}}; the layout (header, reference block, timeline, button, the
--     "Powered by Eternity" footer) is fixed and cannot be removed.
-- Needs 0346, 0357. Idempotent. No rows are seeded: defaults are returned by desk.mail_default_templates().

begin;

-- ------------------------------------------------------------ provider
create table if not exists desk.mail_provider (
  org_id          uuid primary key references core.organisation(id) on delete cascade,
  kind            text not null check (kind in ('resend', 'ses', 'http')),
  from_name       text not null check (char_length(btrim(from_name)) between 1 and 100),
  from_address    text not null check (from_address = lower(from_address) and from_address ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(from_address) <= 200),
  reply_domain    text not null default 'mail.campustwin.org' check (reply_domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  config          jsonb not null default '{}'::jsonb,          -- not secret: region, relay address
  hints           jsonb not null default '{}'::jsonb,          -- field -> last 4 characters of each stored key
  enabled         boolean not null default false,
  domain_verified boolean not null default false,              -- the admin confirms SPF, DKIM and DMARC are published
  daily_cap       integer not null default 500 check (daily_cap between 1 and 50000),
  tested_at       timestamptz,
  tested_ok       boolean,
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  check (not enabled or domain_verified)
);

create or replace function desk._mail_secret_name(p_org uuid, p_field text) returns text
language sql immutable set search_path = '' as $$ select 'desk-mail:' || p_org::text || ':' || p_field $$;

create or replace function desk.mail_provider_get(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s desk.mail_provider;
begin
  if auth.uid() is null or not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can see email sending settings'; end if;
  select * into s from desk.mail_provider where org_id = p_org;
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'kind', s.kind, 'from_name', s.from_name, 'from_address', s.from_address, 'reply_domain', s.reply_domain,
    'config', s.config, 'hints', s.hints, 'enabled', s.enabled, 'domain_verified', s.domain_verified, 'daily_cap', s.daily_cap, 'tested_at', s.tested_at, 'tested_ok', s.tested_ok);
end $$;

-- p_secrets: {field: value}; a blank value keeps the stored one. Enabling needs domain_verified.
create or replace function desk.mail_provider_save(p_org uuid, p_kind text, p_from_name text, p_from_address text, p_config jsonb, p_secrets jsonb,
                                                   p_domain_verified boolean, p_enabled boolean, p_daily_cap integer default 500) returns void
language plpgsql security definer set search_path = '' as $$
declare s desk.mail_provider; k text; v text; v_id uuid; v_hints jsonb;
begin
  if auth.uid() is null or not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can change email sending'; end if;
  if p_kind not in ('resend', 'ses', 'http') then raise exception 'Unknown provider'; end if;
  if jsonb_typeof(coalesce(p_config, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_secrets, '{}'::jsonb)) <> 'object' then raise exception 'Bad settings'; end if;
  if p_enabled and not p_domain_verified then raise exception 'Confirm that the sending domain records are published before switching sending on'; end if;
  select * into s from desk.mail_provider where org_id = p_org;
  if s.org_id is not null and s.kind <> p_kind then
    delete from vault.secrets where name like desk._mail_secret_name(p_org, '') || '%';
    v_hints := '{}'::jsonb;
  else v_hints := coalesce(s.hints, '{}'::jsonb); end if;
  for k, v in select * from jsonb_each_text(coalesce(p_secrets, '{}'::jsonb)) loop
    if k !~ '^[a-z_]{1,30}$' then raise exception 'Bad field name'; end if;
    v := btrim(v);
    continue when v = '';
    if char_length(v) > 600 then raise exception 'A key is too long'; end if;
    select id into v_id from vault.secrets where name = desk._mail_secret_name(p_org, k);
    if v_id is null then perform vault.create_secret(v, desk._mail_secret_name(p_org, k), 'Eternity Desk mail key');
    else perform vault.update_secret(v_id, v); end if;
    v_hints := v_hints || jsonb_build_object(k, right(v, 4));
  end loop;
  if exists (select 1 from jsonb_each(coalesce(p_config, '{}'::jsonb)) c where c.key !~ '^[a-z_]{1,30}$' or jsonb_typeof(c.value) <> 'string' or char_length(c.value #>> '{}') > 200) then
    raise exception 'Bad settings';
  end if;
  insert into desk.mail_provider (org_id, kind, from_name, from_address, config, hints, enabled, domain_verified, daily_cap, tested_at, tested_ok, updated_by, updated_at)
  values (p_org, p_kind, btrim(p_from_name), lower(btrim(p_from_address)), coalesce(p_config, '{}'::jsonb), v_hints, p_enabled, p_domain_verified, p_daily_cap, null, null, auth.uid(), now())
  on conflict (org_id) do update set kind = excluded.kind, from_name = excluded.from_name, from_address = excluded.from_address, config = excluded.config, hints = excluded.hints,
    enabled = excluded.enabled, domain_verified = excluded.domain_verified, daily_cap = excluded.daily_cap,
    tested_at = case when desk.mail_provider.kind = excluded.kind and desk.mail_provider.config = excluded.config then desk.mail_provider.tested_at end,
    tested_ok = case when desk.mail_provider.kind = excluded.kind and desk.mail_provider.config = excluded.config then desk.mail_provider.tested_ok end,
    updated_by = auth.uid(), updated_at = now();
end $$;

create or replace function desk.mail_provider_disconnect(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can change email sending'; end if;
  delete from vault.secrets where name like desk._mail_secret_name(p_org, '') || '%';
  delete from desk.mail_provider where org_id = p_org;
end $$;

create or replace function desk.mail_provider_note_test(p_org uuid, p_ok boolean) returns void
language sql security definer set search_path = '' as $$
  update desk.mail_provider set tested_at = now(), tested_ok = p_ok where org_id = p_org and desk.has_role(p_org, 'desk_admin')
$$;

-- service only: keys decrypted for the server that sends
create or replace function desk.mail_provider_creds(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s desk.mail_provider; v_sec jsonb;
begin
  select * into s from desk.mail_provider where org_id = p_org;
  if not found then return null; end if;
  select coalesce(jsonb_object_agg(substr(ds.name, length(desk._mail_secret_name(p_org, '')) + 1), ds.decrypted_secret), '{}'::jsonb) into v_sec
    from vault.decrypted_secrets ds where ds.name like desk._mail_secret_name(p_org, '') || '%';
  return jsonb_build_object('kind', s.kind, 'from_name', s.from_name, 'from_address', s.from_address, 'reply_domain', s.reply_domain,
    'config', s.config, 'secrets', v_sec, 'enabled', s.enabled and s.domain_verified, 'daily_cap', s.daily_cap);
end $$;

-- ------------------------------------------------------------ suppression
create table if not exists desk.mail_suppression (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  email      text not null check (email = lower(email)),
  reason     text not null check (reason in ('hard_bounce', 'complaint', 'manual')),
  created_at timestamptz not null default now(),
  unique (org_id, email)
);

-- ------------------------------------------------------------ templates
create or replace function desk.mail_default_templates()
returns table (key text, label text, audience text, subject text, heading text, body text, button_label text, show_timeline boolean)
language sql immutable set search_path = '' as $$
  select * from (values
    ('ack', 'Acknowledgement', 'requester', '[{{ref}}] We have received your request', 'We have received your request',
      E'Hello {{requester_name}},\n\nThank you for contacting {{institution}}. Your request is registered with the reference {{ref}}.\n\nThe right team will look at it and reply by {{expected_by}}. You do not need to do anything now.\n\nTo add information, reply to this email or use the button below.', 'Track your request', true),
    ('agent_reply', 'Reply from the team', 'requester', '[{{ref}}] Re: {{subject}}', '{{agent_name}} replied to your request',
      E'Hello {{requester_name}},\n\n{{message}}\n\nTo answer, reply to this email. Your reply is added to the same request.', 'Track your request', false),
    ('status_in_progress', 'Request is being handled', 'requester', '[{{ref}}] Your request is being handled', 'Your request is being handled',
      E'Hello {{requester_name}},\n\nA member of the team has started work on your request {{ref}}. We will write again when there is an update.', 'Track your request', true),
    ('status_waiting', 'Waiting on you', 'requester', '[{{ref}}] We need something from you', 'We need something from you',
      E'Hello {{requester_name}},\n\nTo continue with your request {{ref}} we need a reply from you. Please answer this email or open your request and add the information.\n\nWe may not be able to go further until we hear from you.', 'Reply to us', true),
    ('status_resolved', 'Request resolved', 'requester', '[{{ref}}] Your request has been resolved', 'Your request has been resolved',
      E'Hello {{requester_name}},\n\nWe have marked your request {{ref}} as resolved.\n\nIf this did not solve it, you can reopen it within {{reopen_days}} days with the button below, or by replying to this email.', 'Reopen my request', true),
    ('csat_request', 'Satisfaction survey', 'requester', '[{{ref}}] How did we do?', 'How did we do?',
      E'Hello {{requester_name}},\n\nYour request {{ref}} was resolved. It takes ten seconds to tell us how it went, and it helps {{institution}} improve.', 'Rate your experience', false),
    ('escalation_internal', 'Escalation to staff', 'staff', '[{{ref}}] Needs attention: {{subject}}', 'A request needs attention',
      E'Request {{ref}} ({{subject}}) has reached an escalation point and needs the team''s attention.\n\nOpen it in Eternity Desk to act.', null, false),
    ('statutory_notice', 'Formal case notice', 'requester', '[{{ref}}] A notice about your request', 'A notice about your request',
      E'Hello {{requester_name}},\n\n{{institution}} has recorded a step in your formal request {{ref}}. This message deliberately contains no details of the case. Open the link to read the notice.\n\nInformation about this case is shared only with the people responsible for handling it.', 'Open the notice', true),
    ('committee_notice', 'Notice to committee members', 'staff', '[{{ref}}] A case needs your attention', 'A case needs your attention',
      E'You are named on case {{ref}}. Details are shown only to named members after signing in to Eternity Desk. Please keep this matter confidential and do not forward this email.', null, false),
    ('decision_notice', 'Decision notice', 'requester', '[{{ref}}] A decision on your request', 'A decision has been recorded',
      E'Hello {{requester_name}},\n\nA decision has been recorded on your request {{ref}}. The decision and its reasons are available at the link below.', 'Read the decision', true),
    ('appeal_notice', 'Appeal notice', 'requester', '[{{ref}}] About your appeal', 'About your appeal',
      E'Hello {{requester_name}},\n\nThere is an update on the appeal against your request {{ref}}. Open the link below to see it.', 'Open the update', true),
    ('rejected_unknown_sender', 'Could not accept your email', 'requester', 'We could not accept your email', 'We could not accept your email',
      E'Hello,\n\nYour email to {{institution}} could not be added to a request. Please write to {{support_email}} or use the request form on the institution''s website.', null, false)
  ) as t(key, label, audience, subject, heading, body, button_label, show_timeline)
$$;

create table if not exists desk.mail_template (
  org_id        uuid not null references core.organisation(id) on delete cascade,
  key           text not null check (key ~ '^[a-z_]{2,40}$'),
  subject       text not null check (char_length(btrim(subject)) between 1 and 200),
  heading       text not null check (char_length(btrim(heading)) between 1 and 150),
  body          text not null check (char_length(btrim(body)) between 1 and 4000),
  button_label  text check (button_label is null or char_length(button_label) between 1 and 40),
  show_timeline boolean not null default false,
  enabled       boolean not null default true,
  updated_by    uuid,
  updated_at    timestamptz not null default now(),
  primary key (org_id, key)
);

-- only the closed variable list may appear
create or replace function desk._mail_vars_ok(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select not exists (
    select 1 from regexp_matches(coalesce(p_text, ''), '\{\{\s*([a-z_]+)\s*\}\}', 'g') m
    where m[1] <> all (array['ref','subject','requester_name','institution','agent_name','message','expected_by','track_url','reopen_url','csat_url','address','support_email','reopen_days']))
  and coalesce(p_text, '') !~ '\{\{[^}]*[^a-z_\s}][^}]*\}\}'
$$;

-- copies the defaults for the organisation (missing keys only); p_reset restores one key to its default
create or replace function desk.install_templates(p_org uuid, p_reset text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null or not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can set up email templates'; end if;
  if p_reset is not null then delete from desk.mail_template where org_id = p_org and key = p_reset; end if;
  insert into desk.mail_template (org_id, key, subject, heading, body, button_label, show_timeline, updated_by)
  select p_org, d.key, d.subject, d.heading, d.body, d.button_label, d.show_timeline, auth.uid() from desk.mail_default_templates() d
  on conflict (org_id, key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function desk.mail_template_save(p_org uuid, p_key text, p_subject text, p_heading text, p_body text, p_button text, p_timeline boolean, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can edit email templates'; end if;
  if not exists (select 1 from desk.mail_default_templates() d where d.key = p_key) then raise exception 'Unknown template'; end if;
  if not (desk._mail_vars_ok(p_subject) and desk._mail_vars_ok(p_heading) and desk._mail_vars_ok(p_body) and desk._mail_vars_ok(p_button)) then
    raise exception 'A template can use only the listed {{variables}}';
  end if;
  if p_subject ~ '[\r\n]' then raise exception 'The subject must be one line'; end if;
  insert into desk.mail_template (org_id, key, subject, heading, body, button_label, show_timeline, enabled, updated_by, updated_at)
  values (p_org, p_key, btrim(p_subject), btrim(p_heading), btrim(p_body), nullif(btrim(coalesce(p_button, '')), ''), coalesce(p_timeline, false), coalesce(p_enabled, true), auth.uid(), now())
  on conflict (org_id, key) do update set subject = excluded.subject, heading = excluded.heading, body = excluded.body, button_label = excluded.button_label,
    show_timeline = excluded.show_timeline, enabled = excluded.enabled, updated_by = auth.uid(), updated_at = now();
end $$;

-- the template to use: the organisation's row, else the built-in default. Service only.
create or replace function desk.mail_template_for(p_org uuid, p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select to_jsonb(t) - 'org_id' - 'updated_by' - 'updated_at' from desk.mail_template t where t.org_id = p_org and t.key = p_key),
    (select jsonb_build_object('key', d.key, 'subject', d.subject, 'heading', d.heading, 'body', d.body, 'button_label', d.button_label, 'show_timeline', d.show_timeline, 'enabled', true)
       from desk.mail_default_templates() d where d.key = p_key))
$$;

-- ------------------------------------------------------------ outbox
create table if not exists desk.mail_outbox (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  ticket_id       bigint,
  template_key    text not null,
  email           text not null check (email = lower(email)),
  payload         jsonb not null default '{}'::jsonb,   -- the variables (never the message body of a confidential ticket)
  subject         text,                                  -- filled when rendered
  html_body       text,
  text_body       text,
  confidential    boolean not null default false,
  dedupe_key      text,
  status          text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'suppressed', 'not_sent')),
  attempts        integer not null default 0,
  last_error      text,
  send_after      timestamptz not null default now(),
  claimed_at      timestamptz,
  sent_at         timestamptz,
  provider_id     text,
  message_id      text,
  created_at      timestamptz not null default now()
);
create unique index if not exists mail_outbox_dedupe on desk.mail_outbox (org_id, dedupe_key) where dedupe_key is not null;
create index if not exists mail_outbox_due on desk.mail_outbox (send_after) where status = 'queued';
create index if not exists mail_outbox_ticket on desk.mail_outbox (ticket_id, created_at desc) where ticket_id is not null;
create index if not exists mail_outbox_sent on desk.mail_outbox (org_id, sent_at) where status = 'sent';

-- Write one outbox row. Internal (triggers and other packages call it; users cannot).
-- Returns null when nothing is written: the address belongs to a machine, or the template is switched off.
create or replace function desk.mail_enqueue(p_org uuid, p_ticket bigint, p_key text, p_to text, p_payload jsonb, p_confidential boolean default false,
                                             p_delay interval default '0', p_dedupe text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_to text := lower(btrim(coalesce(p_to, ''))); pr desk.mail_provider; t jsonb; v_status text := 'queued'; v_err text; v_id bigint; v_aud text;
begin
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return null; end if;
  select d.audience into v_aud from desk.mail_default_templates() d where d.key = p_key;
  if v_aud is null then return null; end if;
  t := desk.mail_template_for(p_org, p_key);
  if t is null or not coalesce((t ->> 'enabled')::boolean, true) then return null; end if;
  -- never answer a machine
  if v_aud = 'requester' and exists (select 1 from desk.requester r where r.org_id = p_org and r.email = v_to and r.automatic) then return null; end if;
  select * into pr from desk.mail_provider where org_id = p_org;
  if pr.org_id is null or not pr.enabled or not pr.domain_verified then v_status := 'not_sent'; v_err := 'Sender is off';
  elsif exists (select 1 from desk.mail_suppression s where s.org_id = p_org and s.email = v_to) then v_status := 'suppressed'; v_err := 'Address is on the suppression list';
  end if;
  insert into desk.mail_outbox (org_id, ticket_id, template_key, email, payload, confidential, dedupe_key, status, last_error, send_after)
  values (p_org, p_ticket, p_key, v_to, coalesce(p_payload, '{}'::jsonb), coalesce(p_confidential, false), p_dedupe, v_status, v_err, now() + coalesce(p_delay, '0'))
  on conflict (org_id, dedupe_key) where dedupe_key is not null do nothing
  returning id into v_id;
  return v_id;
end $$;

-- Claim a small batch (service only). Respects each organisation's daily cap; a claim older than 10 minutes is taken again.
create or replace function desk.mail_outbox_claim(p_limit integer default 10) returns setof desk.mail_outbox
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    select o.id from desk.mail_outbox o
     where (o.status = 'queued' and o.send_after <= now() or o.status = 'sending' and o.claimed_at < now() - interval '10 minutes')
       and o.attempts < 5
       and (select count(*) from desk.mail_outbox x where x.org_id = o.org_id and x.status = 'sent' and x.sent_at > now() - interval '24 hours')
           < coalesce((select p.daily_cap from desk.mail_provider p where p.org_id = o.org_id), 0)
     order by o.send_after limit least(greatest(p_limit, 1), 50) for update skip locked)
  update desk.mail_outbox o set status = 'sending', attempts = o.attempts + 1, claimed_at = now()
    from due where o.id = due.id returning o.*;
end $$;

-- Record the result (service only). Retry with back-off; a hard bounce suppresses the address.
create or replace function desk.mail_outbox_done(p_id bigint, p_ok boolean, p_provider_id text, p_error text, p_retry boolean, p_hard boolean,
                                                 p_message_id text, p_subject text, p_html text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare o desk.mail_outbox;
begin
  select * into o from desk.mail_outbox where id = p_id;
  if not found then return; end if;
  if p_ok then
    update desk.mail_outbox set status = 'sent', sent_at = now(), provider_id = left(p_provider_id, 200), message_id = left(p_message_id, 300), last_error = null,
           subject = left(p_subject, 300), html_body = p_html, text_body = p_text where id = p_id;
    insert into desk.mail_message (org_id, direction, ticket_id, message_id, email, subject, body, disposition, confidential)
    values (o.org_id, 'out', o.ticket_id, left(p_message_id, 300), o.email, coalesce(left(p_subject, 300), ''), coalesce(left(p_text, 100000), ''), 'sent', o.confidential);
  elsif p_hard then
    update desk.mail_outbox set status = 'suppressed', last_error = left(p_error, 300) where id = p_id;
    insert into desk.mail_suppression (org_id, email, reason) values (o.org_id, o.email, 'hard_bounce') on conflict do nothing;
  elsif p_retry and o.attempts < 5 then
    update desk.mail_outbox set status = 'queued', last_error = left(p_error, 300), send_after = now() + make_interval(mins => o.attempts * o.attempts * 2) where id = p_id;
  else
    update desk.mail_outbox set status = 'failed', last_error = left(p_error, 300) where id = p_id;
  end if;
end $$;

-- Everything the app needs to render one outbox row (service only).
create or replace function desk.mail_outbox_context(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o desk.mail_outbox; st desk.settings; tk jsonb; v_status text; v_org text;
begin
  select * into o from desk.mail_outbox where id = p_id;
  if not found then return null; end if;
  select * into st from desk.settings where org_id = o.org_id;
  select to_jsonb(t) ->> 'status' into v_status from desk.ticket t where t.id = o.ticket_id;
  select name into v_org from core.organisation where id = o.org_id;
  return jsonb_build_object('outbox', to_jsonb(o) - 'html_body' - 'text_body', 'template', desk.mail_template_for(o.org_id, o.template_key),
    'branding', jsonb_build_object('name', coalesce(st.brand_name, st.display_name, v_org), 'colour', st.colour, 'logo_version', st.logo_version, 'has_logo', st.logo_data is not null, 'public_code', st.public_code),
    'ticket_status', v_status,
    'ticket_public_token', (select to_jsonb(t) ->> 'public_token' from desk.ticket t where t.id = o.ticket_id),
    'sender', desk.mail_provider_creds(o.org_id));
end $$;

-- ------------------------------------------------------------ row security
alter table desk.mail_provider    enable row level security;
alter table desk.mail_suppression enable row level security;
alter table desk.mail_template    enable row level security;
alter table desk.mail_outbox      enable row level security;

-- the provider row is reached only through the functions above (they hide the keys); no direct table access for users
drop policy if exists mail_suppression_read on desk.mail_suppression;
create policy mail_suppression_read on desk.mail_suppression for select to authenticated using (desk.has_role(org_id, 'desk_admin'));
drop policy if exists mail_suppression_write on desk.mail_suppression;
create policy mail_suppression_write on desk.mail_suppression for delete to authenticated using (desk.has_role(org_id, 'desk_admin'));
drop policy if exists mail_template_read on desk.mail_template;
create policy mail_template_read on desk.mail_template for select to authenticated using (desk.has_role(org_id, 'desk_admin'));
-- the outbox shows an agent "email not sent" for the tickets they can see; confidential tickets follow can_see_ticket
drop policy if exists mail_outbox_read on desk.mail_outbox;
create policy mail_outbox_read on desk.mail_outbox for select to authenticated using (
  case when ticket_id is not null then desk._mail_ticket_visible(ticket_id) else desk.has_role(org_id, 'desk_admin') end);

revoke all on desk.mail_provider, desk.mail_suppression, desk.mail_template, desk.mail_outbox from anon, authenticated;
grant select on desk.mail_template, desk.mail_outbox to authenticated;
grant select, delete on desk.mail_suppression to authenticated;
grant all on desk.mail_provider, desk.mail_suppression, desk.mail_template, desk.mail_outbox to service_role;
grant usage, select on all sequences in schema desk to authenticated, service_role;

revoke execute on function desk._mail_secret_name(uuid, text), desk._mail_vars_ok(text), desk.mail_provider_creds(uuid), desk.mail_template_for(uuid, text),
  desk.mail_enqueue(uuid, bigint, text, text, jsonb, boolean, interval, text), desk.mail_outbox_claim(integer),
  desk.mail_outbox_done(bigint, boolean, text, text, boolean, boolean, text, text, text, text), desk.mail_outbox_context(bigint) from public, anon, authenticated;
grant execute on function desk.mail_provider_creds(uuid), desk.mail_template_for(uuid, text), desk.mail_enqueue(uuid, bigint, text, text, jsonb, boolean, interval, text),
  desk.mail_outbox_claim(integer), desk.mail_outbox_done(bigint, boolean, text, text, boolean, boolean, text, text, text, text), desk.mail_outbox_context(bigint) to service_role;
revoke execute on function desk.mail_provider_get(uuid), desk.mail_provider_save(uuid, text, text, text, jsonb, jsonb, boolean, boolean, integer), desk.mail_provider_disconnect(uuid),
  desk.mail_provider_note_test(uuid, boolean), desk.mail_default_templates(), desk.install_templates(uuid, text),
  desk.mail_template_save(uuid, text, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function desk.mail_provider_get(uuid), desk.mail_provider_save(uuid, text, text, text, jsonb, jsonb, boolean, boolean, integer), desk.mail_provider_disconnect(uuid),
  desk.mail_provider_note_test(uuid, boolean), desk.mail_default_templates(), desk.install_templates(uuid, text),
  desk.mail_template_save(uuid, text, text, text, text, text, boolean, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
