-- Package D: case notices through package F's outbox (desk.mail_enqueue). Sending stays off until a provider is enabled; rows are recorded as not_sent.
--   committee_notice : a stage opens that a committee member owns (to the chair and secretary)
--   appeal_notice    : an appeal stage opens (to the ombudsperson or appeal authority) and the requester is told the appeal was received
--   decision_notice  : a stage whose decision is published to the requester is completed (to the requester)
-- Confidential cases send the content-free formal notice only (reference, stage, link: no case text).
begin;

create or replace function desk._case_mail_trg() returns trigger language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; s desk.ticket_stage; r record; v_conf boolean; v_key text;
begin
  if to_regprocedure('desk.mail_enqueue(uuid,bigint,text,text,jsonb,boolean,interval,text)') is null then return null; end if;
  select * into t from desk.ticket where id = new.ticket_id;
  if t.id is null then return null; end if;
  v_conf := t.confidential;
  select * into s from desk.ticket_stage where id = new.stage_id;
  begin
    if new.kind = 'stage_started' and s.id is not null and s.owner_role in ('committee_member', 'ombudsperson', 'team_lead') then
      v_key := case when s.is_appeal then 'appeal_notice' else 'committee_notice' end;
      for r in select distinct lower(coalesce(m.email, u.email)) as email
                 from desk.committee_member m left join auth.users u on u.id = m.user_id
                where m.committee_id = t.committee_id and m.active and coalesce(m.email, u.email) is not null
                  and ((s.owner_role = 'committee_member' and m.role in ('chair', 'secretary')) or (s.owner_role = 'ombudsperson' and m.role = 'ombudsperson'))
                  and not exists (select 1 from desk.committee_recusal x where x.ticket_id = t.id and x.user_id = m.user_id) loop
        perform desk.mail_enqueue(t.org_id, t.id, v_key, r.email,
          case when v_conf then '{}'::jsonb else jsonb_build_object('message', s.step_name) end, v_conf, '0', v_key || ':' || s.id || ':' || r.email);
      end loop;
    elsif new.kind = 'requester_action' and t.requester_email is not null then
      perform desk.mail_enqueue(t.org_id, t.id, 'appeal_notice', t.requester_email,
        case when v_conf then '{}'::jsonb else jsonb_build_object('message', 'We have received your appeal.') end, v_conf, '0', 'ar:' || new.id);
    elsif new.kind = 'decision' and s.id is not null and s.publish_decision and t.requester_email is not null then
      perform desk.mail_enqueue(t.org_id, t.id, 'decision_notice', t.requester_email,
        case when v_conf then '{}'::jsonb else jsonb_build_object('message', coalesce(s.reasons, '')) end, v_conf, '0', 'dn:' || s.id);
    end if;
  exception when others then null;   -- a notice must never block a decision
  end;
  return null;
end $$;
drop trigger if exists zz_case_mail on desk.case_event;
create trigger zz_case_mail after insert on desk.case_event for each row execute function desk._case_mail_trg();
revoke all on function desk._case_mail_trg() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
