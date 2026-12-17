-- Eternity Admissions (1050): calling. Each counsellor's own line (the phone or softphone a cloud-telephony provider rings first, and the
-- provider's agent id); click-to-call through the institution's IVR / cloud telephony connector (Exotel, Knowlarity, Ozonetel, MyOperator,
-- Twilio Voice: connectors of channel 'calls', 1049, keys in the vault); call events from that provider land on the enquiry's timeline
-- through the existing telephony feed (1047 adm.call_event), which the connector owns. A click-to-call is a one-time ticket for one call:
-- the counsellor asks (role and enquiry checked here), the server places the call with the keys and records it. The demo never calls.
-- Needs 1049. Idempotent. Self-test: scripts/test-1050.sql.
begin;

create table if not exists adm.agent_line (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  phone      text not null check (phone ~ '^[0-9]{8,15}$'),
  agent_ref  text check (agent_ref is null or agent_ref ~ '^[A-Za-z0-9_.@+-]{1,80}$'),   -- Ozonetel agent id, MyOperator user id, Knowlarity agent number
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists adm_agent_line_user on adm.agent_line (user_id);
create index if not exists adm_agent_line_phone on adm.agent_line (org_id, phone);

create table if not exists adm.call_ticket (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  connector_id bigint not null references adm.connector(id) on delete cascade,
  lead_id      bigint not null references adm.lead(id) on delete cascade,
  user_id      uuid not null,
  ticket_hash  text not null unique,
  until        timestamptz not null,
  used_at      timestamptz,
  result       text check (result is null or char_length(result) <= 300),
  created_at   timestamptz not null default now()
);
create index if not exists adm_call_ticket_lead on adm.call_ticket (lead_id);
create index if not exists adm_call_ticket_conn on adm.call_ticket (connector_id);
create index if not exists adm_call_ticket_org on adm.call_ticket (org_id, created_at desc);
select adm.attach_write_guard('adm.agent_line');
drop trigger if exists audit_change on adm.call_ticket;

-- A counsellor sets their own line; a head sets anyone's. Blank phone removes it.
create or replace function adm.set_agent_line(p_org uuid, p_user uuid, p_phone text, p_agent_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := coalesce(p_user, auth.uid()); v_phone text := adm._norm_phone(p_phone);
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads have calling lines'; end if;
  if v_user <> auth.uid() and not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets another person''s line'; end if;
  if not exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = v_user) and v_user <> auth.uid() then raise exception 'This person is not in the admissions team'; end if;
  if v_phone is null then delete from adm.agent_line where org_id = p_org and user_id = v_user; return; end if;
  if v_phone !~ '^[0-9]{8,15}$' then raise exception 'Enter a valid phone number'; end if;
  insert into adm.agent_line (org_id, user_id, phone, agent_ref) values (p_org, v_user, v_phone, nullif(btrim(p_agent_ref), ''))
  on conflict (org_id, user_id) do update set phone = excluded.phone, agent_ref = excluded.agent_ref, updated_at = now();
end $$;

create or replace function adm.agent_lines(p_org uuid) returns table (user_id uuid, name text, email text, phone text, agent_ref text)
language sql stable security definer set search_path = '' as $$
  select l.user_id, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email), u.email, l.phone, l.agent_ref
    from adm.agent_line l join auth.users u on u.id = l.user_id
   where l.org_id = p_org and (adm.has_role(p_org, 'head') or l.user_id = auth.uid())
   order by 2
$$;

-- What the enquiry page needs: is click-to-call possible for me here (an active calls connector and my line), and through what.
create or replace function adm.call_ready(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when adm.has_role(p_org, 'counsellor') then jsonb_build_object(
    'provider', (select c.label from adm.connector c where c.org_id = p_org and c.channel = 'calls' and c.is_active),
    'my_line', (select l.phone from adm.agent_line l where l.org_id = p_org and l.user_id = auth.uid())) end
$$;

-- the calls connector owns a telephony feed (made when first asked), so its events use the 1047 path
create or replace function adm._conn_feed(c adm.connector) returns adm.feed
language plpgsql security definer set search_path = '' as $$
declare fd adm.feed;
begin
  select * into fd from adm.feed where id = c.feed_id;
  if fd.id is null then
    insert into adm.feed (org_id, name, kind, auto_accept, is_active)
    values (c.org_id, left(c.label || ' calls ' || c.id, 80), 'telephony', true, true)
    on conflict (org_id, name) do update set kind = 'telephony' returning * into fd;
    update adm.connector set feed_id = fd.id where id = c.id;
  end if;
  return fd;
end $$;

-- Call events from the provider (/api/connectors/calls/<status_key>, read into 1047's shape by the Worker). agent_phone is matched to
-- a counsellor's line. Only an active connector takes events.
create or replace function adm.connector_call(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c adm.connector; fd adm.feed; v_email text; v_agent text := adm._norm_phone(p ->> 'agent_phone');
begin
  select * into c from adm.connector where status_key = btrim(coalesce(p_key, '')) and channel = 'calls';
  if c.id is null or not c.is_active then raise exception 'Unknown or closed feed'; end if;
  fd := adm._conn_feed(c);
  if not fd.is_active then update adm.feed set is_active = true where id = fd.id; end if;
  if v_agent is not null and nullif(p ->> 'agent_email', '') is null then
    select u.email into v_email from adm.agent_line l join auth.users u on u.id = l.user_id where l.org_id = c.org_id and l.phone = v_agent limit 1;
  end if;
  return adm.call_event(fd.intake_key, (p - 'agent_phone') || case when v_email is not null then jsonb_build_object('agent_email', v_email) else '{}'::jsonb end);
end $$;

-- Click-to-call (counsellor): a ticket for one call, valid 2 minutes.
create or replace function adm.call_ticket_start(p_org uuid, p_lead bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare c adm.connector; l adm.lead; v text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  select * into c from adm.connector where org_id = p_org and channel = 'calls' and is_active;
  if c.id is null then raise exception 'No calling provider is switched on (Settings, Connectors)'; end if;
  if not exists (select 1 from adm.agent_line where org_id = p_org and user_id = auth.uid()) then raise exception 'Set your calling line first (My devices, Calling line)'; end if;
  select * into l from adm.lead where id = p_lead;
  if l.phone is null then raise exception 'This enquiry has no phone number'; end if;
  if (select count(*) from adm.call_ticket t where t.user_id = auth.uid() and t.created_at > now() - interval '1 minute') >= 6 then raise exception 'Too many calls in a minute: wait a moment'; end if;
  insert into adm.call_ticket (org_id, connector_id, lead_id, user_id, ticket_hash, until)
  values (p_org, c.id, p_lead, auth.uid(), encode(extensions.digest(v, 'sha256'), 'hex'), now() + interval '2 minutes');
  return v;
end $$;

-- service only: what the server needs to place that one call (the ticket is used up)
create or replace function adm.call_ticket_load(p_ticket text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t adm.call_ticket; c adm.connector; l adm.lead; a adm.agent_line;
begin
  select * into t from adm.call_ticket where ticket_hash = encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex') and until > now() and used_at is null for update;
  if t.id is null then return null; end if;
  update adm.call_ticket set used_at = now() where id = t.id;
  select * into c from adm.connector where id = t.connector_id and is_active;
  if c.id is null then return null; end if;
  select * into l from adm.lead where id = t.lead_id;
  select * into a from adm.agent_line where org_id = t.org_id and user_id = t.user_id;
  return jsonb_build_object('ticket_id', t.id, 'provider', c.provider, 'config', c.config, 'secret', adm._conn_secret(c)::text, 'to', l.phone,
                            'agent_phone', a.phone, 'agent_ref', a.agent_ref, 'callback', c.status_key, 'demo', adm._is_demo(), 'lead_no', l.lead_no);
end $$;

-- service only: the provider's answer to placing the call, on the ticket and the enquiry's timeline
create or replace function adm.call_ticket_done(p_ticket_id bigint, p_ok boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare t adm.call_ticket; c adm.connector;
begin
  update adm.call_ticket set result = left(coalesce(p_note, case when p_ok then 'placed' else 'failed' end), 300) where id = p_ticket_id returning * into t;
  if t.id is null then return; end if;
  select * into c from adm.connector where id = t.connector_id;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
  values (t.org_id, t.lead_id, t.user_id, coalesce((select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) from auth.users u where u.id = t.user_id), 'Counsellor'), 'system',
          left(case when p_ok then 'Call placed through ' || coalesce(c.label, 'the calling provider') || ': your phone rings first'
                    else 'Call not placed (' || coalesce(c.label, 'calling provider') || '): ' || coalesce(p_note, 'refused') end, 1000),
          jsonb_build_object('call_ticket', t.id));
end $$;

alter table adm.agent_line enable row level security;
alter table adm.call_ticket enable row level security;
drop policy if exists agent_line_read on adm.agent_line;
create policy agent_line_read on adm.agent_line for select to authenticated using (adm.has_role(org_id, 'head') or user_id = auth.uid());
revoke all on adm.agent_line, adm.call_ticket from public, anon, authenticated;
grant select on adm.agent_line to authenticated;
grant all on adm.agent_line, adm.call_ticket to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._conn_feed(adm.connector), adm.connector_call(text, jsonb), adm.call_ticket_load(text), adm.call_ticket_done(bigint, boolean, text) from authenticated;
grant execute on function adm.connector_call(text, jsonb), adm.call_ticket_load(text), adm.call_ticket_done(bigint, boolean, text) to service_role;
grant execute on function adm.set_agent_line(uuid, uuid, text, text), adm.agent_lines(uuid), adm.call_ready(uuid), adm.call_ticket_start(uuid, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
