-- Eternity Desk, package F (3 of 3): ticket events write outbox rows.
--
-- Triggers turn ticket events into desk.mail_outbox rows (desk.mail_enqueue decides: queued when a sender is on and verified,
-- otherwise 'not_sent' with the reason "Sender is off"). They never block the ticket change: any failure here is swallowed.
--   * ticket created with a requester email      -> 'ack' (reference, expected date, tracker link)
--   * public agent reply                         -> 'agent_reply' (internal notes never mail)
--   * status -> waiting / resolved               -> 'status_waiting' / 'status_resolved' (+ 'csat_request' one day later)
--   * status -> in progress by hand (no public reply yet) -> 'status_in_progress'
-- Confidential tickets: every mail uses 'statutory_notice', which carries only the reference and a link; no case content.
-- Anonymous tickets and machines (desk.requester.automatic) get nothing.
-- Other packages (SLA escalation, committees, decisions, appeals) send through desk.mail_enqueue(...) with the keys
-- escalation_internal, committee_notice, decision_notice, appeal_notice, statutory_notice.
-- Needs 0346, 0357, 0358. Idempotent.

begin;

create or replace function desk._mail_ticket_vars(t jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('ref', coalesce(t ->> 'ref', '#' || (t ->> 'number')), 'subject', t ->> 'subject', 'requester_name', t ->> 'requester_name',
    'token', t ->> 'public_token', 'expected_by', coalesce(t ->> 'respond_due', t ->> 'respond_by'), 'status', t ->> 'status')
$$;

create or replace function desk._mail_on_ticket_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); s desk.mail_settings;
begin
  begin
    if new.requester_email is null or coalesce(j ->> 'anonymous', 'false') = 'true' or new.source = 'import' then return null; end if;
    select * into s from desk.mail_settings where org_id = new.org_id;
    if s.org_id is not null and not s.send_ack then return null; end if;
    perform desk.mail_enqueue(new.org_id, new.id, case when coalesce((j ->> 'confidential')::boolean, false) then 'statutory_notice' else 'ack' end, new.requester_email,
      desk._mail_ticket_vars(j), coalesce((j ->> 'confidential')::boolean, false), '0', 'ack:' || new.id);
  exception when others then
    raise warning 'desk mail hook (ticket insert) failed: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists mail_on_ticket_insert on desk.ticket;
create trigger mail_on_ticket_insert after insert on desk.ticket for each row execute function desk._mail_on_ticket_insert();

create or replace function desk._mail_on_message_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; j jsonb; v_conf boolean;
begin
  begin
    if new.author_kind <> 'agent' or new.internal then return null; end if;
    select * into t from desk.ticket where id = new.ticket_id;
    if not found or t.requester_email is null then return null; end if;
    j := to_jsonb(t);
    if coalesce(j ->> 'anonymous', 'false') = 'true' then return null; end if;
    v_conf := coalesce((j ->> 'confidential')::boolean, false);
    perform desk.mail_enqueue(t.org_id, t.id, case when v_conf then 'statutory_notice' else 'agent_reply' end, t.requester_email,
      desk._mail_ticket_vars(j) || case when v_conf then '{}'::jsonb else jsonb_build_object('message', new.body, 'agent_name', new.author_name) end,
      v_conf, '0', 'reply:' || new.id);
  exception when others then
    raise warning 'desk mail hook (message insert) failed: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists mail_on_message_insert on desk.message;
create trigger mail_on_message_insert after insert on desk.message for each row execute function desk._mail_on_message_insert();

create or replace function desk._mail_on_ticket_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); v_conf boolean := coalesce((to_jsonb(new) ->> 'confidential')::boolean, false); v_vars jsonb; v_days integer; v_key text;
begin
  begin
    if new.status is not distinct from old.status or new.requester_email is null or coalesce(j ->> 'anonymous', 'false') = 'true' then return null; end if;
    v_vars := desk._mail_ticket_vars(j);
    select coalesce(s.reopen_days, 7) into v_days from (select 1) x left join desk.settings s on s.org_id = new.org_id;
    if new.status in ('waiting', 'waiting_on_requester') then
      v_key := case when v_conf then 'statutory_notice' else 'status_waiting' end;
      perform desk.mail_enqueue(new.org_id, new.id, v_key, new.requester_email, v_vars, v_conf, '0', 'wait:' || new.id || ':' || extract(epoch from now())::bigint / 3600);
    elsif new.status = 'resolved' then
      v_key := case when v_conf then 'statutory_notice' else 'status_resolved' end;
      perform desk.mail_enqueue(new.org_id, new.id, v_key, new.requester_email, v_vars || jsonb_build_object('reopen_days', v_days::text), v_conf, '0',
        'res:' || new.id || ':' || coalesce(extract(epoch from new.resolved_at)::bigint, 0));
      if not v_conf then
        perform desk.mail_enqueue(new.org_id, new.id, 'csat_request', new.requester_email, v_vars, false, interval '1 day',
          'csat:' || new.id || ':' || coalesce(extract(epoch from new.resolved_at)::bigint, 0));
      end if;
    elsif new.status = 'in_progress' and old.status = 'open'
          and new.first_response_at is null then   -- by hand: a public reply sets first_response_at in the same update
      v_key := case when v_conf then 'statutory_notice' else 'status_in_progress' end;
      perform desk.mail_enqueue(new.org_id, new.id, v_key, new.requester_email, v_vars, v_conf, '0', 'prog:' || new.id);
    end if;
  exception when others then
    raise warning 'desk mail hook (status) failed: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists mail_on_ticket_status on desk.ticket;
create trigger mail_on_ticket_status after update of status on desk.ticket for each row execute function desk._mail_on_ticket_status();

-- A reopened or answered ticket cancels a pending satisfaction survey (the requester is back in the conversation).
create or replace function desk._mail_on_reopen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status in ('resolved', 'closed') and new.status not in ('resolved', 'closed') then
    update desk.mail_outbox set status = 'suppressed', last_error = 'Request was reopened' where ticket_id = new.id and template_key = 'csat_request' and status = 'queued';
  end if;
  return null;
end $$;
drop trigger if exists mail_on_reopen on desk.ticket;
create trigger mail_on_reopen after update of status on desk.ticket for each row execute function desk._mail_on_reopen();

revoke execute on function desk._mail_ticket_vars(jsonb), desk._mail_on_ticket_insert(), desk._mail_on_message_insert(), desk._mail_on_ticket_status(), desk._mail_on_reopen()
  from public, anon, authenticated;
grant execute on function desk._mail_ticket_vars(jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
