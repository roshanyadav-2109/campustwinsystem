-- Eternity Admissions (1058): the partner (agent / education consultant) portal, and sign-in codes that really go out.
--   PARTNERS (head): name, firm, email, phone, city, commission rule (a fixed amount per admitted student, or a percent of the seat-acceptance
--     fee; earned on admission or on application), active or paused. Each partner gets its own source "Partner: <firm>" (kind agent) for
--     the reports. Partners never get an Eternity login: they sign in at /partner/<public code> with their email and a one-time code (sent
--     through the institution's email connector, 1049), or with an access link an admissions head makes for them (valid 7 days).
--   IN THE PORTAL: a partner adds students (name, mobile, email, city, programme, and that the student agreed to be contacted: the consent is
--     recorded as given through the partner) and sees ONLY their own students: stage, application status, offer and admission. A student
--     who is already an enquiry of the institution is not given to the partner (no details of that enquiry are shown). Their commission
--     statement shows what is earned per student; payouts are not handled here.
--   CODES: the applicant portal's one-time codes (1042) and partner codes are emailed through the email connector when one is on (outbox
--     'otp': the code is removed from the outbox once sent and the line is not listed); the demo still shows the code on screen.
-- Needs 1041, 1049. Idempotent. Self-test: scripts/test-1058.sql.
begin;

create table if not exists adm.partner (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 2 and 120),
  firm             text check (firm is null or char_length(firm) <= 120),
  email            text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 160),
  phone            text check (phone is null or phone ~ '^[0-9]{8,15}$'),
  city             text check (city is null or char_length(city) <= 80),
  commission_kind  text not null default 'flat' check (commission_kind in ('flat', 'percent')),
  commission_value numeric(12,2) not null default 0 check (commission_value >= 0 and (commission_kind <> 'percent' or commission_value <= 100)),
  commission_on    text not null default 'admitted' check (commission_on in ('admitted', 'applied')),
  source_id        bigint references adm.source(id) on delete set null,
  status           text not null default 'active' check (status in ('active', 'paused')),
  notes            text check (notes is null or char_length(notes) <= 1000),
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now(),
  unique (org_id, email)
);
create index if not exists adm_partner_source on adm.partner (source_id);

create table if not exists adm.partner_code (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  email      text not null,
  code_hash  text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  tries      smallint not null default 0,
  used_at    timestamptz
);
create index if not exists adm_partner_code_email on adm.partner_code (org_id, email, created_at desc);

create table if not exists adm.partner_session (
  token_hash text primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  partner_id bigint not null references adm.partner(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index if not exists adm_partner_session_partner on adm.partner_session (partner_id);
create index if not exists adm_partner_session_org on adm.partner_session (org_id);

alter table adm.lead add column if not exists partner_id bigint references adm.partner(id) on delete set null;
create index if not exists adm_lead_partner on adm.lead (partner_id) where partner_id is not null;

alter table adm.outbox drop constraint if exists outbox_why_check;
alter table adm.outbox add constraint outbox_why_check check (why in ('bulk', 'one', 'automation', 'event', 'otp'));

select adm.audit_attach('adm.partner'), adm.attach_write_guard('adm.partner');
drop trigger if exists audit_change on adm.partner_code;
drop trigger if exists write_guard on adm.partner_code;
drop trigger if exists audit_change on adm.partner_session;
drop trigger if exists write_guard on adm.partner_session;

-- ============================================================ 1. one-time codes through the email connector
-- A code email: queued when an email provider is on (and sent right after by the Worker), else not sent. Returns whether it went out.
create or replace function adm._send_code(p_org uuid, p_email text, p_code text, p_for text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_name text := (select coalesce(brand_name, display_name) from adm.settings where org_id = p_org);
begin
  if adm._is_demo() or adm._sender_state_ch(p_org, 'email') <> 'queued' then return false; end if;
  insert into adm.outbox (org_id, channel, to_addr, subject, body, why, status, next_try_at)
  values (p_org, 'email', p_email, left(p_code || ' is your ' || coalesce(v_name, 'admissions') || ' sign-in code', 200),
          'Your one-time code for the ' || p_for || ' of ' || coalesce(v_name, 'the institution') || ' is ' || p_code || '. It works for 10 minutes. If you did not ask for it, ignore this email.',
          'otp', 'queued', now());
  return true;
end $$;

-- the sender removes a code from the outbox once it has gone (or failed for good)
create or replace function adm.outbox_otp_scrub() returns trigger language plpgsql as $$
begin
  if new.why = 'otp' and new.status in ('sent', 'delivered', 'read', 'failed', 'cancelled') and new.body not like 'Sign-in code%' then
    new.body := 'Sign-in code (removed after sending)';
    new.subject := 'Sign-in code';
  end if;
  return new;
end $$;
drop trigger if exists outbox_otp_scrub on adm.outbox;
create trigger outbox_otp_scrub before update on adm.outbox for each row execute function adm.outbox_otp_scrub();

-- the applicant portal's code (1042) goes out too when an email provider is on
create or replace function adm.portal_code_request(p_code text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := adm._org_by_code(p_code); v_email text := lower(btrim(coalesce(p_email, ''))); v_otp text;
begin
  if v_org is null then raise exception 'This application portal is not open'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 160 then raise exception 'Enter a valid email'; end if;
  if (select count(*) from adm.applicant_code c where c.org_id = v_org and c.email = v_email and c.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many codes asked for this email. Try again in an hour';
  end if;
  v_otp := lpad((floor(random() * 1000000))::int::text, 6, '0');
  insert into adm.applicant_code (org_id, email, code_hash) values (v_org, v_email, encode(extensions.digest(v_org::text || ':' || v_email || ':' || v_otp, 'sha256'), 'hex'));
  if adm._is_demo() then return jsonb_build_object('sent', false, 'demo_code', v_otp); end if;
  if adm._send_code(v_org, v_email, v_otp, 'application portal') then return jsonb_build_object('sent', true); end if;
  return jsonb_build_object('sent', false, 'reason', 'no_sender');
end $$;

-- the outbox list never shows code emails
drop function if exists adm.outbox_list(uuid, uuid, text);
create or replace function adm.outbox_list(p_org uuid, p_batch uuid default null, p_status text default null)
returns table (id bigint, lead_id bigint, lead_no text, full_name text, channel text, to_addr text, subject text, status text, why text, created_at timestamptz,
               error text, sent_at timestamptz, delivered_at timestamptz, read_at timestamptz, attempts integer, provider text)
language sql stable security definer set search_path = '' as $$
  select o.id, l.id, l.lead_no, l.full_name, o.channel, o.to_addr, o.subject, o.status, o.why, o.created_at, o.error, o.sent_at, o.delivered_at, o.read_at, o.attempts,
         (select c.label from adm.connector c where c.id = o.connector_id)
    from adm.outbox o left join adm.lead l on l.id = o.lead_id
   where o.org_id = p_org and o.why <> 'otp' and adm.has_role(p_org, 'head') and (p_batch is null or o.batch_id = p_batch) and (p_status is null or o.status = p_status)
   order by o.id desc limit 1000
$$;
drop policy if exists outbox_read on adm.outbox;
create policy outbox_read on adm.outbox for select to authenticated using (why <> 'otp' and (lead_id in (select l.id from adm.lead l where l.id = outbox.lead_id) or adm.has_role(org_id, 'head')));

-- ============================================================ 2. partners (head)
-- p: {id?, name, firm, email, phone, city, commission_kind, commission_value, commission_on, status, notes}
create or replace function adm.save_partner(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_src bigint; v_label text := coalesce(nullif(btrim(p ->> 'firm'), ''), btrim(p ->> 'name'));
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head manages partners'; end if;
  if v_id is null then
    insert into adm.source (org_id, kind, name) values (p_org, 'agent', left('Partner: ' || v_label, 80)) on conflict (org_id, name) do update set kind = 'agent' returning id into v_src;
    insert into adm.partner (org_id, name, firm, email, phone, city, commission_kind, commission_value, commission_on, source_id, status, notes)
    values (p_org, btrim(p ->> 'name'), nullif(btrim(p ->> 'firm'), ''), lower(btrim(p ->> 'email')), adm._norm_phone(p ->> 'phone'), nullif(btrim(p ->> 'city'), ''),
            coalesce(nullif(p ->> 'commission_kind', ''), 'flat'), coalesce(nullif(p ->> 'commission_value', '')::numeric, 0), coalesce(nullif(p ->> 'commission_on', ''), 'admitted'),
            v_src, coalesce(nullif(p ->> 'status', ''), 'active'), nullif(btrim(p ->> 'notes'), ''))
    returning id into v_id;
  else
    update adm.partner set name = btrim(p ->> 'name'), firm = nullif(btrim(p ->> 'firm'), ''), email = lower(btrim(p ->> 'email')), phone = adm._norm_phone(p ->> 'phone'),
           city = nullif(btrim(p ->> 'city'), ''), commission_kind = coalesce(nullif(p ->> 'commission_kind', ''), commission_kind),
           commission_value = coalesce(nullif(p ->> 'commission_value', '')::numeric, commission_value), commission_on = coalesce(nullif(p ->> 'commission_on', ''), commission_on),
           status = coalesce(nullif(p ->> 'status', ''), status), notes = nullif(btrim(p ->> 'notes'), '')
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown partner'; end if;
    if (p ->> 'status') = 'paused' then delete from adm.partner_session where partner_id = v_id; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A partner with this email already exists';
end $$;

-- An access link for a partner (head): a session token shown once (7 days).
create or replace function adm.partner_access_link(p_org uuid, p_partner bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head manages partners'; end if;
  if not exists (select 1 from adm.partner where id = p_partner and org_id = p_org and status = 'active') then raise exception 'Unknown or paused partner'; end if;
  insert into adm.partner_session (token_hash, org_id, partner_id) values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_org, p_partner);
  perform adm._log(p_org, 'change', 'access link made', 'partner', p_partner::text, null);
  return v_token;
end $$;

-- ============================================================ 3. the partner portal (service role; the code and token decide)
create or replace function adm.partner_code_request(p_code text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := adm._org_by_code(p_code); v_email text := lower(btrim(coalesce(p_email, ''))); v_otp text; x adm.partner;
begin
  if v_org is null then raise exception 'This partner portal is not open'; end if;
  select * into x from adm.partner where org_id = v_org and email = v_email and status = 'active';
  -- an unknown email gets the same answer (no way to find out who is a partner)
  if (select count(*) from adm.partner_code c where c.org_id = v_org and c.email = v_email and c.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many codes asked for this email. Try again in an hour';
  end if;
  v_otp := lpad((floor(random() * 1000000))::int::text, 6, '0');
  insert into adm.partner_code (org_id, email, code_hash) values (v_org, v_email, encode(extensions.digest(v_org::text || ':p:' || v_email || ':' || v_otp, 'sha256'), 'hex'));
  if x.id is null then return jsonb_build_object('sent', true); end if;
  if adm._is_demo() then return jsonb_build_object('sent', false, 'demo_code', v_otp); end if;
  if adm._send_code(v_org, v_email, v_otp, 'partner portal') then return jsonb_build_object('sent', true); end if;
  return jsonb_build_object('sent', false, 'reason', 'no_sender');
end $$;

create or replace function adm.partner_sign_in(p_code text, p_email text, p_otp text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := adm._org_by_code(p_code); v_email text := lower(btrim(coalesce(p_email, ''))); c adm.partner_code; x adm.partner; v_token text;
begin
  if v_org is null then raise exception 'This partner portal is not open'; end if;
  select * into c from adm.partner_code where org_id = v_org and email = v_email and used_at is null and expires_at > now() order by created_at desc limit 1 for update;
  if c.id is null then raise exception 'The code has expired. Ask for a new one'; end if;
  if c.tries >= 5 then raise exception 'Too many wrong codes. Ask for a new one'; end if;
  select * into x from adm.partner where org_id = v_org and email = v_email and status = 'active';
  if x.id is null or c.code_hash <> encode(extensions.digest(v_org::text || ':p:' || v_email || ':' || btrim(coalesce(p_otp, '')), 'sha256'), 'hex') then
    update adm.partner_code set tries = tries + 1 where id = c.id;
    return null;
  end if;
  update adm.partner_code set used_at = now() where id = c.id;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into adm.partner_session (token_hash, org_id, partner_id) values (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_org, x.id);
  delete from adm.partner_session where partner_id = x.id and expires_at < now();
  return v_token;
end $$;

create or replace function adm._partner(p_code text, p_token text) returns adm.partner
language plpgsql security definer set search_path = '' as $$
declare x adm.partner;
begin
  select p.* into x from adm.partner_session s join adm.partner p on p.id = s.partner_id
   where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and s.expires_at > now() and s.org_id = adm._org_by_code(p_code) and p.status = 'active';
  if x.id is null then raise exception 'Your session has ended. Sign in again'; end if;
  update adm.partner set last_seen_at = now() where id = x.id and (last_seen_at is null or last_seen_at < now() - interval '10 minutes');
  return x;
end $$;

create or replace function adm.partner_sign_out(p_code text, p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from adm.partner_session where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

-- a partner adds a student. p: {full_name, phone, email, city, programme_id, note, consent: true}
create or replace function adm.partner_add_lead(p_code text, p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x adm.partner := adm._partner(p_code, p_token); r jsonb;
begin
  if not adm.writable(x.org_id) then raise exception 'The institution is not taking students now'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then raise exception 'Confirm that the student agreed to be contacted by the institution'; end if;
  r := adm._make_lead(x.org_id, jsonb_strip_nulls(jsonb_build_object('full_name', p ->> 'full_name', 'phone', p ->> 'phone', 'email', p ->> 'email', 'city', p ->> 'city',
         'programme_id', nullif(p ->> 'programme_id', ''), 'source_id', x.source_id, 'note', left('Added by partner ' || coalesce(x.firm, x.name) || coalesce(': ' || nullif(btrim(p ->> 'note'), ''), ''), 500),
         'utm', jsonb_build_object('utm_source', 'partner', 'utm_campaign', 'partner-' || x.id))),
       'webhook', left('agreed to be contacted, said partner ' || coalesce(x.firm, x.name) || ' (' || x.email || ')', 200), false);
  if (r ->> 'repeat')::boolean then
    return jsonb_build_object('added', false, 'message', 'This student is already in touch with the institution, so they are not added to you.');
  end if;
  update adm.lead set partner_id = x.id where id = (r ->> 'id')::bigint;
  return jsonb_build_object('added', true, 'lead_no', r ->> 'lead_no');
end $$;

-- the commission one student earns the partner (null: not yet)
create or replace function adm._partner_commission(x adm.partner, l adm.lead) returns numeric
language sql stable security definer set search_path = '' as $$
  select case
    when x.commission_on = 'applied' and exists (select 1 from adm.application a where a.lead_id = l.id and a.status not in ('draft', 'withdrawn', 'rejected'))
      then case when x.commission_kind = 'flat' then x.commission_value
                else round(x.commission_value / 100 * coalesce((select max(o.accept_fee) from adm.offer o join adm.application a on a.id = o.application_id where a.lead_id = l.id), 0), 2) end
    when x.commission_on = 'admitted' and (l.stage = 'admitted' or exists (select 1 from adm.application a where a.lead_id = l.id and a.student_id is not null))
      then case when x.commission_kind = 'flat' then x.commission_value
                else round(x.commission_value / 100 * coalesce((select max(o.accept_fee) from adm.offer o join adm.application a on a.id = o.application_id where a.lead_id = l.id and o.status in ('accepted', 'admitted')), 0), 2) end
  end
$$;

-- the partner's students with their status only (no counsellor notes, no documents, no fees)
create or replace function adm._partner_rows(x adm.partner) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('lead_no', l.lead_no, 'name', l.full_name, 'programme', p.name, 'stage', l.stage, 'added', l.created_at,
           'application', (select a.status from adm.application a where a.lead_id = l.id order by a.id desc limit 1),
           'offer', (select o.status from adm.offer o join adm.application a on a.id = o.application_id where a.lead_id = l.id order by o.id desc limit 1),
           'commission', adm._partner_commission(x, l)) order by l.created_at desc), '[]'::jsonb)
    from adm.lead l left join adm.programme p on p.id = l.programme_id where l.partner_id = x.id and l.merged_into is null
$$;

create or replace function adm.partner_me(p_code text, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x adm.partner := adm._partner(p_code, p_token); v jsonb := adm._partner_rows(x);
begin
  return jsonb_build_object('name', x.name, 'firm', x.firm, 'email', x.email, 'commission_kind', x.commission_kind, 'commission_value', x.commission_value, 'commission_on', x.commission_on,
    'students', v, 'earned', (select coalesce(sum((e ->> 'commission')::numeric), 0) from jsonb_array_elements(v) e),
    'programmes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb) from adm.programme p where p.org_id = x.org_id and p.is_open));
end $$;

-- the office: partners with their numbers, and one partner's students and statement
create or replace function adm.partner_list(p_org uuid)
returns table (id bigint, name text, firm text, email text, phone text, city text, commission_kind text, commission_value numeric, commission_on text, status text, last_seen_at timestamptz,
               students bigint, applied bigint, admitted bigint)
language sql stable security definer set search_path = '' as $$
  select x.id, x.name, x.firm, x.email, x.phone, x.city, x.commission_kind, x.commission_value, x.commission_on, x.status, x.last_seen_at,
         count(l.id), count(l.id) filter (where l.stage in ('applied', 'offered', 'admitted')), count(l.id) filter (where l.stage = 'admitted')
    from adm.partner x left join adm.lead l on l.partner_id = x.id and l.merged_into is null
   where x.org_id = p_org and adm.has_role(p_org, 'viewer') group by x.id order by x.name
$$;

create or replace function adm.partner_statement(p_org uuid, p_partner bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when adm.has_role(p_org, 'viewer') then adm._partner_rows(x) end from adm.partner x where x.id = p_partner and x.org_id = p_org
$$;

alter table adm.partner enable row level security;
alter table adm.partner_code enable row level security;
alter table adm.partner_session enable row level security;
drop policy if exists partner_read on adm.partner;
create policy partner_read on adm.partner for select to authenticated using (adm.has_role(org_id, 'viewer'));
revoke all on adm.partner, adm.partner_code, adm.partner_session from public, anon, authenticated;
grant select on adm.partner to authenticated;
grant all on adm.partner, adm.partner_code, adm.partner_session to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._send_code(uuid, text, text, text), adm.outbox_otp_scrub(), adm.portal_code_request(text, text), adm.partner_code_request(text, text),
  adm.partner_sign_in(text, text, text), adm._partner(text, text), adm.partner_sign_out(text, text), adm.partner_add_lead(text, text, jsonb),
  adm._partner_commission(adm.partner, adm.lead), adm._partner_rows(adm.partner), adm.partner_me(text, text) from authenticated;
grant execute on function adm.portal_code_request(text, text), adm.partner_code_request(text, text), adm.partner_sign_in(text, text, text), adm.partner_sign_out(text, text),
  adm.partner_add_lead(text, text, jsonb), adm.partner_me(text, text) to service_role;
grant execute on function adm.save_partner(uuid, jsonb), adm.partner_access_link(uuid, bigint), adm.partner_list(uuid), adm.partner_statement(uuid, bigint), adm.outbox_list(uuid, uuid, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
