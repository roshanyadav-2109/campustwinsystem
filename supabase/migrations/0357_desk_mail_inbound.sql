-- Eternity Desk, package F (1 of 3): the inbound email channel.
--
-- Mail reaches Desk through Cloudflare Email Routing on mail.campustwin.org into the eternity-desk-mail Worker,
-- which parses it, stores the raw message and attachments in the private bucket, and makes ONE signed call to the
-- Desk app. The app calls desk.mail_ingest(payload) with the service key. All rules live here, in SQL:
--   * the organisation comes from the ALIAS (or from the signed reply ticket), never from the payload;
--   * idempotent on (organisation, Message-ID), so retries by Cloudflare never duplicate;
--   * machines and loops are ignored (Auto-Submitted, Precedence, X-Autoreply, empty return path, mailer-daemon,
--     list mail); the sender is flagged automatic so we never send it an acknowledgement;
--   * threading is an authorisation decision: a reply joins a ticket only when it comes from that ticket's own
--     requester address. Anything else that points at a ticket (forged or forwarded) is HELD for review;
--   * SPF, DKIM and DMARC results are stored. DMARC fail, or DKIM and SPF both failing, a spoof-looking display
--     name, spam flags, a per-sender hourly cap, are HELD (never silently deleted) unless the sender is on the
--     organisation's allow list. Block list wins. Held mail is decided by agents in the mail review list;
--   * mail to a confidential alias always becomes a (confidential) ticket and is never held in a general list;
--   * unknown senders are accepted but marked unverified until an agent matches them.
-- Needs 0346 (roles, audit) and B's 0349 (ticket columns, desk.add_requester_message, reopen window in desk.settings). Idempotent.

begin;

-- ------------------------------------------------------------ ticket columns (B's 0349 already has source email, channel_ref, requester_verified)
alter table desk.ticket add column if not exists channel_ref text;
alter table desk.ticket add column if not exists requester_verified boolean not null default false;
alter table desk.ticket add column if not exists requester_id bigint;

-- ------------------------------------------------------------ settings
create table if not exists desk.mail_settings (
  org_id           uuid primary key references core.organisation(id) on delete cascade,
  hourly_cap       integer not null default 20 check (hourly_cap between 1 and 500),     -- mails per sender per hour; the rest are held
  send_ack         boolean not null default true,                                         -- acknowledgement mail (sent only when a sender is on)
  keep_raw_days    integer not null default 90 check (keep_raw_days between 7 and 365),
  last_received_at timestamptz,
  updated_at       timestamptz not null default now()
);

-- ------------------------------------------------------------ aliases: <local_part>@mail.campustwin.org
create table if not exists desk.mail_alias (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  local_part     text not null check (local_part ~ '^[a-z0-9][a-z0-9.-]{1,38}[a-z0-9]$'),
  label          text not null default '' check (char_length(label) <= 120),           -- "Registrar office"
  team_id        bigint,                                                                -- queue; FK added when B's team table exists
  type_id        bigint,
  confidential   boolean not null default false,
  enabled        boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (local_part),
  unique (org_id, id)
);

create or replace function desk.mail_alias_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.local_part in ('reply', 'postmaster', 'abuse', 'admin', 'root', 'noreply', 'no-reply', 'mailer-daemon', 'hostmaster', 'webmaster', 'security') then
    raise exception 'That address name is reserved';
  end if;
  -- an organisation's default address is its public code; no one else may take it
  if exists (select 1 from desk.settings s where s.public_code = new.local_part and s.org_id <> new.org_id) then
    raise exception 'That address name is taken';
  end if;
  if tg_op = 'UPDATE' and (new.org_id <> old.org_id) then raise exception 'An address cannot move to another organisation'; end if;
  return new;
end $$;
drop trigger if exists mail_alias_check on desk.mail_alias;
create trigger mail_alias_check before insert or update on desk.mail_alias for each row execute function desk.mail_alias_check();

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.mail_alias'::regclass and conname = 'mail_alias_team_fk') then
    alter table desk.mail_alias add constraint mail_alias_team_fk foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete set null (team_id);
    alter table desk.mail_alias add constraint mail_alias_type_fk foreign key (org_id, type_id) references desk.ticket_type (org_id, id) on delete set null (type_id);
  end if;
end $$;

-- ------------------------------------------------------------ people who write in
create table if not exists desk.requester (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  email       text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  author_name text check (author_name is null or char_length(author_name) <= 150),
  person_ref  text check (person_ref is null or char_length(person_ref) <= 120),
  verified    boolean not null default false,
  automatic   boolean not null default false,          -- a machine: never sent acknowledgements
  created_at  timestamptz not null default now(),
  unique (org_id, email),
  unique (org_id, id)
);

create table if not exists desk.mail_block (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('allow', 'block')),
  match_type text not null check (match_type in ('email', 'domain')),
  value      text not null check (value = lower(value) and char_length(value) between 3 and 254),
  reason     text check (reason is null or char_length(reason) <= 200),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (org_id, kind, match_type, value),
  check ((match_type = 'email' and value ~ '^[^@\s]+@[^@\s]+$') or (match_type = 'domain' and value ~ '^[a-z0-9.-]+\.[a-z]{2,}$'))
);

-- ------------------------------------------------------------ every mail, in and out
create table if not exists desk.mail_message (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  direction        text not null default 'in' check (direction in ('in', 'out')),
  ticket_id        bigint,
  hint_ticket_id   bigint,                                -- a ticket this mail points at but was not allowed to join (held)
  alias_id         bigint,
  message_id       text,
  in_reply_to      text,
  refs             text[] not null default '{}',
  email            text not null default '',              -- sender (in) or recipient (out)
  author_name      text,
  subject          text not null default '',
  body             text not null default '',              -- full text, capped by the Worker (100 KB)
  had_html         boolean not null default false,
  spf              text not null default 'none',
  dkim             text not null default 'none',
  dmarc            text not null default 'none',
  spam_score       numeric,
  body_hash        text,
  disposition      text not null default 'delivered' check (disposition in ('delivered', 'held', 'ignored_auto', 'blocked', 'duplicate', 'dismissed', 'sent', 'not_sent')),
  hold_reason      text,
  confidential     boolean not null default false,
  raw_key          text check (raw_key is null or raw_key ~ '^mail/raw/[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}\.eml$'),
  payload          jsonb not null default '[]'::jsonb,    -- attachments as stored by the Worker (named payload so the audit trail masks it)
  dropped          text[] not null default '{}',
  desk_message_id  bigint,
  received_at      timestamptz not null default now(),
  raw_purge_at     timestamptz,
  raw_purged_at    timestamptz
);
create unique index if not exists mail_message_msgid on desk.mail_message (org_id, message_id) where message_id is not null and direction = 'in';
create index if not exists mail_message_msgid_out on desk.mail_message (org_id, message_id) where direction = 'out';
create index if not exists mail_message_ticket on desk.mail_message (ticket_id, received_at) where ticket_id is not null;
create index if not exists mail_message_sender on desk.mail_message (org_id, email, received_at desc);
create index if not exists mail_message_hash on desk.mail_message (org_id, body_hash, received_at desc) where body_hash is not null;
create index if not exists mail_message_purge on desk.mail_message (raw_purge_at) where raw_key is not null and raw_purged_at is null;

create table if not exists desk.mail_review (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  mail_message_id bigint not null unique references desk.mail_message(id) on delete cascade,
  reason          text not null,
  status          text not null default 'pending' check (status in ('pending', 'approved', 'blocked', 'dismissed')),
  decided_by      uuid,
  decided_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists mail_review_pending on desk.mail_review (org_id, created_at) where status = 'pending';

-- ------------------------------------------------------------ helpers
-- Is this ticket visible to the signed-in person under the confidential rules (D's can_see_ticket)?
create or replace function desk._mail_ticket_visible(p_ticket bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if not found then return false; end if;
  return desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id);
end $$;

create or replace function desk._mail_domain(p_email text) returns text
language sql immutable set search_path = '' as $$ select lower(split_part(p_email, '@', 2)) $$;

-- Organisation and alias for an address local part: an alias row, else the organisation's public code.
create or replace function desk.mail_resolve(p_local text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a desk.mail_alias; v_org uuid;
begin
  select * into a from desk.mail_alias where local_part = lower(p_local) and enabled;
  if found then
    if desk.subscribed(a.org_id) and exists (select 1 from core.organisation o where o.id = a.org_id and o.status = 'active') then
      return jsonb_build_object('ok', true, 'org_id', a.org_id, 'alias_id', a.id, 'confidential', a.confidential);
    end if;
    return jsonb_build_object('ok', false);
  end if;
  select s.org_id into v_org from desk.settings s join core.organisation o on o.id = s.org_id and o.status = 'active'
   where s.public_code = lower(p_local) and desk.subscribed(s.org_id);
  if v_org is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'org_id', v_org, 'alias_id', null, 'confidential', false);
end $$;

-- A ticket this mail belongs to, by the signed reply address, then In-Reply-To / References, then the reference in the subject.
-- Only ever looks inside the one organisation. Returns null when nothing matches.
create or replace function desk._mail_find_thread(p_org uuid, p_reply_ticket bigint, p_in_reply_to text, p_refs text[], p_subject text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint; v_ref text;
begin
  if p_reply_ticket is not null then
    select id into v from desk.ticket where org_id = p_org and id = p_reply_ticket;
    if v is not null then return v; end if;
  end if;
  select m.ticket_id into v from desk.mail_message m
   where m.org_id = p_org and m.ticket_id is not null and m.message_id is not null
     and m.message_id = any (array_remove(array[p_in_reply_to] || coalesce(p_refs, '{}'), null))
   order by m.received_at desc limit 1;
  if v is not null then return v; end if;
  v_ref := (select upper(x[1]) || '-' || x[2] || '-' || x[3] from regexp_match(coalesce(p_subject, ''), '([A-Za-z]{2,6})-?([0-9]{2})-?([0-9]{7})') x);
  if v_ref is not null then
    select id into v from desk.ticket where org_id = p_org and ref = v_ref;
    if v is not null then return v; end if;
  end if;
  return null;
end $$;

-- ------------------------------------------------------------ delivery: make the ticket or add to the thread
-- p_thread: a ticket to add to (already authorised), or null to open a new ticket. Returns the ticket id.
-- Uses package B's rules: the reopen window (desk.settings.reopen_days) is enforced by B's message trigger; here we only decide,
-- before inserting, whether the reply is still inside it (otherwise a new ticket that says which one it follows).
create or replace function desk._mail_deliver(p_mail bigint, p_thread bigint, p_verified boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m desk.mail_message; a desk.mail_alias; t desk.ticket; st desk.settings; v_ticket bigint; v_req bigint;
        v_body text; v_name text; v_msg bigint; v_follow text; v_since timestamptz; v_type bigint; n integer := 0; e jsonb; v_conf boolean;
begin
  select * into m from desk.mail_message where id = p_mail;
  select * into st from desk.settings where org_id = m.org_id;
  if m.alias_id is not null then select * into a from desk.mail_alias where id = m.alias_id; end if;
  v_name := coalesce(nullif(btrim(m.author_name), ''), split_part(m.email, '@', 1));
  v_body := m.body;
  if char_length(v_body) > 7700 then v_body := left(v_body, 7700) || E'\n\n[Message shortened here. The full text is kept with the email record.]'; end if;
  if btrim(v_body) = '' then v_body := '(The email had no text. See the attachments, if any.)'; end if;

  insert into desk.requester (org_id, email, author_name, verified)
  values (m.org_id, m.email, left(v_name, 150), coalesce(p_verified, false))
  on conflict (org_id, email) do update set author_name = coalesce(desk.requester.author_name, excluded.author_name)
  returning id, verified into v_req, p_verified;

  v_ticket := p_thread;
  if v_ticket is not null then
    select * into t from desk.ticket where id = v_ticket and org_id = m.org_id;
    if t.merged_into is not null then v_ticket := t.merged_into; select * into t from desk.ticket where id = v_ticket and org_id = m.org_id; end if;
    if t.status in ('resolved', 'closed') then
      v_since := coalesce(t.closed_at, t.resolved_at, t.updated_at);
      if st.reopen_days = 0 or now() > v_since + make_interval(days => st.reopen_days) then v_follow := t.ref; v_ticket := null; end if;
    end if;
  end if;

  if v_ticket is null then
    v_type := a.type_id;
    insert into desk.ticket (org_id, number, subject, description, requester_name, requester_email, source, channel_ref, requester_verified, requester_id, type_id, team_id, confidential)
    values (m.org_id, 0, left(coalesce(nullif(btrim(m.subject), ''), '(no subject)'), 200),
            case when v_follow is not null then 'Follows request ' || v_follow || E' (closed).\n\n' || left(v_body, 7700) else v_body end,
            left(v_name, 150), m.email, 'email', left(m.message_id, 200), coalesce(p_verified, false), v_req, v_type, a.team_id, coalesce(a.confidential, false) or m.confidential)
    returning * into t;
    v_ticket := t.id;
  else
    v_msg := desk.add_requester_message(v_ticket, v_body, 'email', left(m.message_id, 200), null);
  end if;
  v_conf := t.confidential;

  -- attachments the Worker stored (kept under mail/att/..., never publicly addressable)
  if jsonb_array_length(m.payload) > 0 then
    for e in select * from jsonb_array_elements(m.payload) loop
      exit when n >= 10;
      continue when coalesce((e ->> 'size')::bigint, 0) < 1;
      insert into desk.attachment (org_id, ticket_id, message_id, r2_key, name, size, mime, sha256, uploader_kind, confidential)
      values (m.org_id, v_ticket, v_msg, e ->> 'key', left(regexp_replace(coalesce(e ->> 'name', 'file'), '[\r\n\/"]', '_', 'g'), 200), least((e ->> 'size')::bigint, 26214400)::integer,
              coalesce(e ->> 'mime', 'application/octet-stream'), case when (e ->> 'sha256') ~ '^[0-9a-f]{64}$' then e ->> 'sha256' end, 'email', v_conf)
      on conflict (r2_key) do nothing;
      n := n + 1;
    end loop;
  end if;
  if cardinality(m.dropped) > 0 then
    begin
      insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal)
      values (m.org_id, v_ticket, 'agent', 'Email intake', 'Some attachments were not kept: ' || array_to_string(m.dropped, '; '), true);
    exception when others then null; end;
  end if;

  update desk.mail_message set ticket_id = v_ticket, desk_message_id = v_msg, disposition = 'delivered', hint_ticket_id = null where id = p_mail;
  update desk.mail_review set status = 'approved', decided_by = auth.uid(), decided_at = now() where mail_message_id = p_mail and status = 'pending';
  return v_ticket;
end $$;

-- ------------------------------------------------------------ ingest: the one door for the mail Worker (service key only)
create or replace function desk.mail_ingest(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_org uuid; v_alias bigint; v_conf boolean := false; s desk.mail_settings; v_email text; v_from_name text; v_msgid text;
  v_reply bigint; v_thread bigint; t desk.ticket; v_mail bigint; v_disp text := 'delivered'; v_hold text; v_auto boolean := false;
  h jsonb := coalesce(p -> 'headers', '{}'::jsonb); au jsonb := coalesce(p -> 'auth', '{}'::jsonb);
  v_dom text; v_allow boolean; v_blocked boolean; v_n integer; v_req desk.requester; v_hint bigint; v_subject text;
  v_spam boolean; v_raw text; v_atts jsonb;
begin
  v_reply := nullif(p ->> 'reply_ticket_id', '')::bigint;
  if v_reply is not null then
    select t0.org_id into v_org from desk.ticket t0 where t0.id = v_reply;
    if v_org is null or not desk.subscribed(v_org) then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
    v_alias := null;
  else
    r := desk.mail_resolve(coalesce(p ->> 'to_local', ''));
    if not coalesce((r ->> 'ok')::boolean, false) then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
    v_org := (r ->> 'org_id')::uuid; v_alias := nullif(r ->> 'alias_id', '')::bigint; v_conf := coalesce((r ->> 'confidential')::boolean, false);
  end if;

  v_email := lower(btrim(coalesce(p ->> 'from_address', '')));
  v_from_name := left(coalesce(p ->> 'from_name', ''), 150);
  v_msgid := nullif(left(p ->> 'message_id', 300), '');
  v_subject := left(coalesce(p ->> 'subject', ''), 300);
  v_raw := nullif(p ->> 'raw_key', '');
  if v_raw is not null and v_raw !~ '^mail/raw/[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}\.eml$' then v_raw := null; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    -- no usable sender (bounces often have none): nothing to answer, keep a record
    v_email := lower(coalesce(nullif(btrim(p ->> 'envelope_from'), ''), ''));
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := ''; v_auto := true; end if;
  end if;

  if not desk.writable(v_org) then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  select * into s from desk.mail_settings where org_id = v_org;
  if s.org_id is null then insert into desk.mail_settings (org_id) values (v_org) on conflict (org_id) do nothing; select * into s from desk.mail_settings where org_id = v_org; end if;

  -- retry safety
  if v_msgid is not null and exists (select 1 from desk.mail_message where org_id = v_org and direction = 'in' and message_id = v_msgid) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  -- valid, org-checked attachment list (keys must be the Worker's own prefix)
  select coalesce(jsonb_agg(jsonb_build_object('key', e ->> 'key', 'name', left(e ->> 'name', 120), 'mime', left(e ->> 'mime', 100),
           'size', least(coalesce((e ->> 'size')::bigint, 0), 10485760), 'inline', coalesce((e ->> 'inline')::boolean, false), 'sha256', e ->> 'sha256')), '[]'::jsonb)
    into v_atts from jsonb_array_elements(case when jsonb_typeof(p -> 'attachments') = 'array' then p -> 'attachments' else '[]'::jsonb end) e
   where (e ->> 'key') ~ '^mail/att/[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}/[0-9]{1,2}-[A-Za-z0-9._-]{1,80}$';
  if jsonb_array_length(v_atts) > 10 then v_atts := (select jsonb_agg(x) from (select x from jsonb_array_elements(v_atts) x limit 10) q); end if;

  -- machines and loops
  v_dom := desk._mail_domain(v_email);
  if v_email = '' or v_email ~ '^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounce[s]?|noreply\+)' then v_auto := true; end if;
  if lower(coalesce(h ->> 'autoSubmitted', '')) not in ('', 'no') then v_auto := true; end if;
  if lower(coalesce(h ->> 'precedence', '')) in ('bulk', 'junk', 'list') then v_auto := true; end if;
  if nullif(h ->> 'xAutoreply', '') is not null or nullif(h ->> 'listId', '') is not null then v_auto := true; end if;
  if h ? 'returnPath' and h ->> 'returnPath' is not null and btrim(h ->> 'returnPath') in ('<>', '') then v_auto := true; end if;

  select exists (select 1 from desk.blocked_requester br where br.org_id = v_org and br.email = v_email) into v_blocked;
  select v_blocked or exists (select 1 from desk.mail_block b where b.org_id = v_org and b.kind = 'block' and ((b.match_type = 'email' and b.value = v_email) or (b.match_type = 'domain' and b.value = v_dom))) into v_blocked;
  select exists (select 1 from desk.mail_block b where b.org_id = v_org and b.kind = 'allow' and ((b.match_type = 'email' and b.value = v_email) or (b.match_type = 'domain' and b.value = v_dom))) into v_allow;

  select * into v_req from desk.requester where org_id = v_org and email = v_email;
  v_thread := desk._mail_find_thread(v_org, v_reply, nullif(p ->> 'in_reply_to', ''), (select coalesce(array_agg(x), '{}') from jsonb_array_elements_text(case when jsonb_typeof(p -> 'references') = 'array' then p -> 'references' else '[]'::jsonb end) x), v_subject);

  if v_auto then v_disp := 'ignored_auto';
  elsif v_blocked then v_disp := 'blocked';
  elsif exists (select 1 from desk.mail_message m where m.org_id = v_org and m.direction = 'in' and m.body_hash is not null and m.body_hash = p ->> 'body_hash'
                  and m.email = v_email and m.received_at > now() - interval '10 minutes') then v_disp := 'duplicate';
  else
    -- threading authorisation: only the ticket's own requester address may join it
    if v_thread is not null then
      select * into t from desk.ticket where id = v_thread;
      if lower(coalesce(t.requester_email, '')) is distinct from v_email then
        v_hint := v_thread; v_thread := null; v_hold := 'The mail refers to a request raised by another address';
        if t.confidential then v_conf := true; end if;
      end if;
    end if;
    if v_hold is null and not v_conf and not v_allow then
      v_spam := lower(coalesce(h ->> 'spamFlag', '')) ~ '^(yes|true|1|spam)' or coalesce((h ->> 'spamScore')::numeric, 0) >= 5;
      select count(*) into v_n from desk.mail_message m where m.org_id = v_org and m.direction = 'in' and m.email = v_email and m.received_at > now() - interval '1 hour';
      if lower(au ->> 'dmarc') = 'fail' then v_hold := 'DMARC failed: the sender may be forged';
      elsif lower(au ->> 'dkim') = 'fail' and lower(au ->> 'spf') = 'fail' then v_hold := 'DKIM and SPF both failed';
      elsif v_from_name ~ '[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}' and position(v_email in lower(v_from_name)) = 0 then v_hold := 'The display name shows a different address';
      elsif v_spam then v_hold := 'Marked as spam';
      elsif v_n >= s.hourly_cap then v_hold := 'More than ' || s.hourly_cap || ' mails from this sender in an hour';
      end if;
    end if;
    if v_hold is not null then v_disp := 'held'; end if;
  end if;

  insert into desk.mail_message (org_id, direction, alias_id, message_id, in_reply_to, refs, email, author_name, subject, body, had_html, spf, dkim, dmarc, spam_score, body_hash,
         disposition, hold_reason, confidential, hint_ticket_id, raw_key, payload, dropped, received_at, raw_purge_at)
  values (v_org, 'in', v_alias, v_msgid, nullif(left(p ->> 'in_reply_to', 300), ''),
    (select coalesce(array_agg(left(x, 300)), '{}') from (select x from jsonb_array_elements_text(case when jsonb_typeof(p -> 'references') = 'array' then p -> 'references' else '[]'::jsonb end) x limit 20) q),
    v_email, nullif(v_from_name, ''), v_subject, left(coalesce(p ->> 'body_trimmed', p ->> 'body_text', ''), 102400), coalesce((p ->> 'had_html')::boolean, false),
    left(coalesce(au ->> 'spf', 'none'), 20), left(coalesce(au ->> 'dkim', 'none'), 20), left(coalesce(au ->> 'dmarc', 'none'), 20),
    nullif(h ->> 'spamScore', '')::numeric, nullif(left(p ->> 'body_hash', 80), ''),
    v_disp, v_hold, v_conf, v_hint, v_raw, case when v_disp in ('ignored_auto', 'blocked', 'duplicate') then '[]'::jsonb else v_atts end,
    (select coalesce(array_agg(left(x, 200)), '{}') from (select x from jsonb_array_elements_text(case when jsonb_typeof(p -> 'dropped') = 'array' then p -> 'dropped' else '[]'::jsonb end) x limit 20) q),
    coalesce(nullif(p ->> 'received_at', '')::timestamptz, now()), case when v_raw is not null then now() + make_interval(days => s.keep_raw_days) end)
  returning id into v_mail;

  update desk.mail_settings set last_received_at = now() where org_id = v_org;

  if v_auto and v_email <> '' then
    insert into desk.requester (org_id, email, author_name, automatic) values (v_org, v_email, left(nullif(v_from_name, ''), 150), true)
    on conflict (org_id, email) do update set automatic = true;
  end if;

  if v_disp = 'delivered' then
    perform desk._mail_deliver(v_mail, v_thread, coalesce(v_req.verified, false));
  elsif v_disp = 'held' then
    insert into desk.mail_review (org_id, mail_message_id, reason) values (v_org, v_mail, v_hold);
  end if;
  return jsonb_build_object('ok', true, 'mail_id', v_mail, 'disposition', v_disp);
end $$;

-- ------------------------------------------------------------ agents: review held mail, match senders
create or replace function desk.mail_review_decide(p_review bigint, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare rv desk.mail_review; m desk.mail_message; v_req desk.requester;
begin
  select * into rv from desk.mail_review where id = p_review;
  if not found then raise exception 'Not found'; end if;
  select * into m from desk.mail_message where id = rv.mail_message_id;
  if auth.uid() is null or not desk.can_work(rv.org_id) then raise exception 'Not allowed'; end if;
  if m.hint_ticket_id is not null and not desk._mail_ticket_visible(m.hint_ticket_id) then raise exception 'Not allowed'; end if;
  if m.hint_ticket_id is null and m.confidential then raise exception 'Not allowed'; end if;
  if rv.status <> 'pending' then raise exception 'This mail has already been decided'; end if;
  if p_decision not in ('approve', 'block_sender', 'block_domain', 'dismiss') then raise exception 'Unknown decision'; end if;
  if p_decision = 'approve' then
    -- a mail that pointed at someone else's ticket is added to it on the agent's word; otherwise it opens a new ticket
    perform desk._mail_deliver(m.id, m.hint_ticket_id, false);
    update desk.mail_review set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = rv.id;
  elsif p_decision in ('block_sender', 'block_domain') then
    insert into desk.mail_block (org_id, kind, match_type, value, reason, created_by)
    values (rv.org_id, 'block', case when p_decision = 'block_domain' then 'domain' else 'email' end,
            case when p_decision = 'block_domain' then desk._mail_domain(m.email) else m.email end, left(p_note, 200), auth.uid())
    on conflict do nothing;
    update desk.mail_message set disposition = 'blocked' where id = m.id;
    update desk.mail_review set status = 'blocked', decided_by = auth.uid(), decided_at = now() where id = rv.id;
  else
    update desk.mail_message set disposition = 'dismissed' where id = m.id;
    update desk.mail_review set status = 'dismissed', decided_by = auth.uid(), decided_at = now() where id = rv.id;
  end if;
end $$;

-- Mark a sender as a known person (or not), optionally with the person reference from the institution's own system.
create or replace function desk.requester_verify(p_org uuid, p_email text, p_verified boolean, p_person_ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not desk.can_work(p_org) then raise exception 'Not allowed'; end if;
  insert into desk.requester (org_id, email, verified, person_ref) values (p_org, lower(btrim(p_email)), p_verified, nullif(left(btrim(p_person_ref), 120), ''))
  on conflict (org_id, email) do update set verified = excluded.verified, person_ref = coalesce(excluded.person_ref, desk.requester.person_ref);
  update desk.ticket set requester_verified = p_verified where org_id = p_org and lower(requester_email) = lower(btrim(p_email)) and source = 'email';
end $$;

-- Raw copies are kept keep_raw_days and then removed from the bucket by the app (service key): list what is due, then mark done.
create or replace function desk.mail_raw_due(p_limit integer default 200) returns table (id bigint, raw_key text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.raw_key from desk.mail_message m where m.raw_key is not null and m.raw_purged_at is null and m.raw_purge_at <= now() order by m.raw_purge_at limit least(greatest(p_limit, 1), 500)
$$;
create or replace function desk.mail_raw_done(p_ids bigint[]) returns void
language sql security definer set search_path = '' as $$
  update desk.mail_message set raw_purged_at = now() where id = any (p_ids) and raw_purged_at is null
$$;

-- ------------------------------------------------------------ row security
alter table desk.mail_settings enable row level security;
alter table desk.mail_alias    enable row level security;
alter table desk.requester     enable row level security;
alter table desk.mail_block    enable row level security;
alter table desk.mail_message  enable row level security;
alter table desk.mail_review   enable row level security;

drop policy if exists mail_settings_read on desk.mail_settings;
create policy mail_settings_read on desk.mail_settings for select to authenticated using (desk.has_role(org_id, 'viewer'));
drop policy if exists mail_settings_write on desk.mail_settings;
create policy mail_settings_write on desk.mail_settings for all to authenticated using (desk.has_role(org_id, 'desk_admin')) with check (desk.has_role(org_id, 'desk_admin'));
drop policy if exists mail_alias_read on desk.mail_alias;
create policy mail_alias_read on desk.mail_alias for select to authenticated using (desk.has_role(org_id, 'viewer'));
drop policy if exists mail_alias_write on desk.mail_alias;
create policy mail_alias_write on desk.mail_alias for all to authenticated using (desk.has_role(org_id, 'desk_admin')) with check (desk.has_role(org_id, 'desk_admin'));
drop policy if exists mail_block_read on desk.mail_block;
create policy mail_block_read on desk.mail_block for select to authenticated using (desk.can_work(org_id));
drop policy if exists mail_block_write on desk.mail_block;
create policy mail_block_write on desk.mail_block for all to authenticated using (desk.has_role(org_id, 'desk_admin')) with check (desk.has_role(org_id, 'desk_admin'));
drop policy if exists requester_read on desk.requester;
create policy requester_read on desk.requester for select to authenticated using (desk.can_work(org_id));
-- mail content follows the ticket it belongs to (or the ticket it pointed at): confidential rules apply through can_see_ticket
drop policy if exists mail_message_read on desk.mail_message;
create policy mail_message_read on desk.mail_message for select to authenticated using (
  case when coalesce(ticket_id, hint_ticket_id) is not null then desk._mail_ticket_visible(coalesce(ticket_id, hint_ticket_id))
       else not confidential and desk.can_work(org_id) end);
drop policy if exists mail_review_read on desk.mail_review;
create policy mail_review_read on desk.mail_review for select to authenticated using (
  exists (select 1 from desk.mail_message m where m.id = mail_message_id and
    case when coalesce(m.ticket_id, m.hint_ticket_id) is not null then desk._mail_ticket_visible(coalesce(m.ticket_id, m.hint_ticket_id))
         else not m.confidential and desk.can_work(m.org_id) end));

revoke all on desk.mail_settings, desk.mail_alias, desk.requester, desk.mail_block, desk.mail_message, desk.mail_review from anon, authenticated;
grant select on desk.requester, desk.mail_message, desk.mail_review to authenticated;
grant select, insert, update, delete on desk.mail_settings, desk.mail_alias, desk.mail_block to authenticated;
grant all on desk.mail_settings, desk.mail_alias, desk.requester, desk.mail_block, desk.mail_message, desk.mail_review to service_role;
grant usage, select on all sequences in schema desk to authenticated, service_role;

revoke execute on function desk.mail_alias_check(), desk._mail_ticket_visible(bigint), desk._mail_domain(text),
  desk.mail_resolve(text), desk._mail_find_thread(uuid, bigint, text, text[], text), desk._mail_deliver(bigint, bigint, boolean),
  desk.mail_ingest(jsonb), desk.mail_raw_due(integer), desk.mail_raw_done(bigint[])
  from public, anon, authenticated;
grant execute on function desk.mail_resolve(text), desk.mail_ingest(jsonb), desk.mail_raw_due(integer), desk.mail_raw_done(bigint[]) to service_role;
-- policies call these as the signed-in person
grant execute on function desk._mail_ticket_visible(bigint) to authenticated, service_role;
revoke execute on function desk.mail_review_decide(bigint, text, text), desk.requester_verify(uuid, text, boolean, text) from public, anon;
grant execute on function desk.mail_review_decide(bigint, text, text), desk.requester_verify(uuid, text, boolean, text) to authenticated;

notify pgrst, 'reload schema';
commit;
