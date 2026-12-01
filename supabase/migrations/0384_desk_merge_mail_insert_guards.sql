-- 0384 (Fable C2, H1, M1): Desk.
--  C2  merged_into can be changed only inside desk.merge_ticket (a signed-in client may not set it, on insert or update);
--      desk.track_get follows it only to a ticket in the same organisation when neither ticket is confidential.
--  H1  mail to confidential aliases gets the same forgery checks as other mail (DMARC/DKIM/SPF, display name, spam, hourly cap);
--      mail into a confidential case needs a passing DMARC or DKIM, or the signed reply address. Held confidential mail is
--      visible to (and decided by) the committee that handles the alias's cases, never to ordinary agents.
--  M1  a direct INSERT into desk.ticket by a signed-in client cannot forge source, verification, channel or mail fields, nor
--      backdate created_at.

-- C2 + M1: guard for clients writing the table directly (current_user is the signed-in role only outside our own functions).
create or replace function desk.a_ticket_client_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.source := 'agent';
      new.requester_verified := false;
      new.created_at := now();
      new.created_by := auth.uid();
      new.merged_into := null;
      new.channel_ref := null; new.mail_alias_id := null; new.mail_to := null; new.route_rule_id := null; new.route_note := null;
      new.source_product := null; new.source_ref := null; new.requester_person_ref := null; new.requester_id := null;
      new.reopen_count := 0; new.redacted_at := null;
    elsif new.merged_into is distinct from old.merged_into then
      raise exception 'Requests are merged only with the merge action';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists a_ticket_client_guard on desk.ticket;
create trigger a_ticket_client_guard before insert or update on desk.ticket for each row execute function desk.a_ticket_client_guard();

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); d2 text;
begin
  d2 := replace(d, p_find, p_repl);
  if d2 = d then raise exception 'patch did not apply to %', p_sig; end if;
  execute d2;
end $$;

select pg_temp._patch('desk.track_get(uuid)', 'select public_token into v_into from desk.ticket where id = t.merged_into;',
  'select m.public_token into v_into from desk.ticket m where m.id = t.merged_into and m.org_id = t.org_id and not m.confidential and not t.confidential;');

-- H1: who handles confidential mail that is held with no ticket (members of the committee behind the alias's request type)
create or replace function desk._conf_mail_ok(p_org uuid, p_alias bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    exists (select 1 from desk.mail_alias a
              join desk.ticket_type tt on tt.id = a.type_id and tt.org_id = a.org_id
              join desk.workflow w on w.id = tt.workflow_id and w.org_id = a.org_id
              join desk.committee_member m on m.committee_id = w.default_committee_id and m.user_id = auth.uid() and m.active
             where a.id = p_alias and a.org_id = p_org and m.role in ('chair', 'member', 'secretary')
               and (m.term_from is null or m.term_from <= desk.today()) and (m.term_to is null or m.term_to >= desk.today()))
    or (desk.has_role(p_org, 'desk_admin') and not exists (select 1 from desk.mail_alias a
              join desk.ticket_type tt on tt.id = a.type_id join desk.workflow w on w.id = tt.workflow_id
             where a.id = p_alias and w.default_committee_id is not null)));
$$;
revoke all on function desk._conf_mail_ok(uuid, bigint) from public, anon;
grant execute on function desk._conf_mail_ok(uuid, bigint) to authenticated, service_role;

alter policy mail_message_read on desk.mail_message using (
  case when coalesce(ticket_id, hint_ticket_id) is not null then desk._mail_ticket_visible(coalesce(ticket_id, hint_ticket_id))
       else ((not confidential) and desk.can_work(org_id)) or (confidential and desk._conf_mail_ok(org_id, alias_id)) end);
alter policy mail_review_read on desk.mail_review using (exists (select 1 from desk.mail_message m where m.id = mail_review.mail_message_id and
  case when coalesce(m.ticket_id, m.hint_ticket_id) is not null then desk._mail_ticket_visible(coalesce(m.ticket_id, m.hint_ticket_id))
       else ((not m.confidential) and desk.can_work(m.org_id)) or (m.confidential and desk._conf_mail_ok(m.org_id, m.alias_id)) end));

select pg_temp._patch('desk.mail_review_decide(bigint,text,text)', 'if auth.uid() is null or not desk.can_work(rv.org_id) then',
  'if auth.uid() is null or not (desk.can_work(rv.org_id) or desk._conf_mail_ok(rv.org_id, m.alias_id)) then');
select pg_temp._patch('desk.mail_review_decide(bigint,text,text)', 'if m.hint_ticket_id is null and m.confidential then raise exception ''Not allowed''; end if;',
  'if m.hint_ticket_id is null and m.confidential and not desk._conf_mail_ok(rv.org_id, m.alias_id) then raise exception ''Not allowed''; end if;');

-- H1: mail_ingest
select pg_temp._patch('desk.mail_ingest(jsonb)', 'if v_hold is null and not v_conf and not v_allow then', 'if v_hold is null and (v_conf or not v_allow) then');
select pg_temp._patch('desk.mail_ingest(jsonb)', E'if t.confidential then v_conf := true; end if;\n      end if;',
  E'if t.confidential then v_conf := true; end if;\n      elsif t.confidential and v_reply is null and lower(coalesce(au ->> ''dmarc'', '''')) <> ''pass'' and lower(coalesce(au ->> ''dkim'', '''')) <> ''pass'' then\n        v_hint := v_thread; v_thread := null; v_conf := true;\n        v_hold := ''Mail to a confidential case needs a passing DMARC or DKIM check'';\n      end if;');
