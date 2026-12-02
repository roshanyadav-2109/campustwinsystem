-- 0653 (conditions check, Desk): confidential alerts stay inside the case team, team-scoped visibility, auto-close,
-- legal hold, honest anonymity.
-- 1. desk.sweep: SLA breaches and escalation rules skip confidential and statutory (workflow) cases; those cases have
--    their own stage deadlines (statutory_sweep), which notify the case team only.
-- 2. desk.notify drops any alert about a confidential case for a person outside its case team (covers CSAT and
--    every other caller).
-- 3. Team-scoped visibility (setting desk.settings.team_scoped; on for new organisations, off for existing ones so
--    nobody loses tickets without the admin choosing it): agents see tickets of their own teams, tickets assigned to
--    them, and tickets with no team; desk admins, team leads, viewers and the platform owner still see all ordinary tickets.
--    (0654 turns the default off for new organisations too.)
-- 4. Resolved tickets close after settings.close_after_days (nightly); statutory cases close only through their stages.
-- 5. Legal hold on a case: the case team or a desk admin who can see it puts it on hold (with a reason, logged);
--    the retention sweep never redacts a case on hold.
-- 6. "Anonymous" on a type that does not allow it is refused with a clear message (no longer silently dropped).

-- 1 ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION desk.sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_start timestamptz := clock_timestamp(); n_resp integer := 0; n_res integer := 0; n_esc integer := 0; n_stat integer := 0;
  r record; u uuid; v_id bigint;
begin
  if not pg_try_advisory_xact_lock(hashtext('desk.sweep')) then return jsonb_build_object('skipped', true); end if;

  -- 1. breaches (first response, then resolution); paused tickets and read-only organisations are left alone
  for r in
    with b as (
      update desk.ticket set respond_breached_at = now()
       where id in (select id from desk.ticket where first_response_at is null and respond_breached_at is null and paused_at is null and not confidential and workflow_id is null
                       and respond_due < now() and status not in ('resolved', 'closed') and desk.writable(org_id) order by respond_due limit 1000)
      returning id, org_id, assignee_id, team_id)
    select * from b loop
    n_resp := n_resp + 1;
    perform desk.notify(r.org_id, r.assignee_id, r.id, 'respond_breached');
    for u in select l.user_id from desk._lead_users(r.org_id, r.team_id) l loop perform desk.notify(r.org_id, u, r.id, 'respond_breached'); end loop;
  end loop;
  for r in
    with b as (
      update desk.ticket set resolve_breached_at = now()
       where id in (select id from desk.ticket where resolved_at is null and resolve_breached_at is null and paused_at is null and not confidential and workflow_id is null
                       and resolve_due < now() and status not in ('resolved', 'closed') and desk.writable(org_id) order by resolve_due limit 1000)
      returning id, org_id, assignee_id, team_id)
    select * from b loop
    n_res := n_res + 1;
    perform desk.notify(r.org_id, r.assignee_id, r.id, 'resolve_breached');
    for u in select l.user_id from desk._lead_users(r.org_id, r.team_id) l loop perform desk.notify(r.org_id, u, r.id, 'resolve_breached'); end loop;
  end loop;

  -- 2. escalation rules, each fired once per ticket
  for r in
    select t.id as ticket_id, t.org_id, t.team_id, e.id as rule_id, e.to_kind, e.to_user, e.to_team, e.to_role, e.action
    from desk.escalation_rule e
    join desk.ticket t on t.sla_policy_id = e.policy_id and t.org_id = e.org_id
    where e.active and t.paused_at is null and t.status not in ('resolved', 'closed')
      and not t.confidential and t.workflow_id is null  -- 0653: confidential and statutory cases keep their own stage deadlines
      and ((e.clock = 'respond' and t.first_response_at is null and t.respond_due is not null and
              case e.trigger when 'breached' then t.respond_breached_at is not null
                   else extract(epoch from (now() - t.created_at)) >= (e.pct / 100.0) * greatest(1, extract(epoch from (t.respond_due - t.created_at))) end)
        or (e.clock = 'resolve' and t.resolved_at is null and t.resolve_due is not null and
              case e.trigger when 'breached' then t.resolve_breached_at is not null
                   else extract(epoch from (now() - t.created_at)) >= (e.pct / 100.0) * greatest(1, extract(epoch from (t.resolve_due - t.created_at))) end))
      and not exists (select 1 from desk.escalation_log l where l.ticket_id = t.id and l.rule_id = e.id)
      and desk.writable(t.org_id)
    order by t.id limit 500
  loop
    insert into desk.escalation_log (ticket_id, rule_id, org_id) values (r.ticket_id, r.rule_id, r.org_id) on conflict do nothing;
    if not found then continue; end if;
    n_esc := n_esc + 1;
    if r.action = 'reassign' and r.to_kind = 'user' then
      update desk.ticket set assignee_id = r.to_user where id = r.ticket_id;
    elsif r.action = 'reassign' and r.to_kind = 'team_lead' then
      select l.user_id into u from desk._lead_users(r.org_id, r.team_id) l limit 1;
      if u is not null then update desk.ticket set assignee_id = u where id = r.ticket_id; end if;
    elsif r.action = 'reassign' and r.to_kind = 'team' then
      update desk.ticket set team_id = r.to_team, assignee_id = null where id = r.ticket_id;
    elsif r.action = 'raise_priority' then
      update desk.ticket set priority = case priority when 'low' then 'normal' when 'normal' then 'high' else 'urgent' end where id = r.ticket_id;
    end if;
    if r.to_kind = 'user' then
      perform desk.notify(r.org_id, r.to_user, r.ticket_id, 'escalated');
    elsif r.to_kind = 'team_lead' then
      for u in select l.user_id from desk._lead_users(r.org_id, r.team_id) l loop perform desk.notify(r.org_id, u, r.ticket_id, 'escalated'); end loop;
    elsif r.to_kind = 'role' then
      for u in select g.user_id from desk.role_grant g where g.org_id = r.org_id and g.role = r.to_role loop perform desk.notify(r.org_id, u, r.ticket_id, 'escalated'); end loop;
    elsif r.to_kind = 'team' and to_regclass('desk.team_member') is not null then
      for u in execute format('select user_id from desk.team_member where org_id = %L and team_id = %s', r.org_id, r.to_team) loop
        perform desk.notify(r.org_id, u, r.ticket_id, 'escalated');
      end loop;
    end if;
  end loop;

  -- 3. statutory stage deadlines (package D) use the same schedule
  if to_regprocedure('desk.statutory_sweep()') is not null then
    execute 'select desk.statutory_sweep()' into n_stat;
  end if;

  insert into desk.sweep_run (ms, breached, escalated, detail)
  values ((extract(epoch from (clock_timestamp() - v_start)) * 1000)::int, n_resp + n_res, n_esc,
          jsonb_build_object('respond', n_resp, 'resolve', n_res, 'statutory', coalesce(n_stat, 0)))
  returning id into v_id;
  return jsonb_build_object('run', v_id, 'respond_breached', n_resp, 'resolve_breached', n_res, 'escalated', n_esc, 'statutory', coalesce(n_stat, 0));
end $function$;


-- 2 ---------------------------------------------------------------------------------------------------------------
create or replace function desk._user_on_case(p_user uuid, p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.case_member c where c.ticket_id = p_ticket and c.user_id = p_user and c.removed_at is null)
      or exists (select 1 from desk.ticket t join desk.committee_member m on m.committee_id = t.committee_id and m.user_id = p_user and m.active
                  where t.id = p_ticket and m.role in ('chair', 'member', 'secretary', 'ombudsperson')
                    and (m.term_from is null or m.term_from <= desk.today()) and (m.term_to is null or m.term_to >= desk.today())
                    and not exists (select 1 from desk.committee_recusal r where r.ticket_id = t.id and r.user_id = p_user));
$$;
revoke all on function desk._user_on_case(uuid, bigint) from public, anon, authenticated;

create or replace function desk.notify(p_org uuid, p_user uuid, p_ticket bigint, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_org is null then return; end if;
  -- the person must still belong to this organisation's desk
  if not exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_user and m.status = 'active')
     and not exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = p_user) then return; end if;
  -- 0653: an alert about a confidential case goes only to its case team
  if p_ticket is not null and exists (select 1 from desk.ticket t where t.id = p_ticket and t.confidential)
     and not desk._user_on_case(p_user, p_ticket) then return; end if;
  -- the same alert for the same ticket is not repeated while the first is unread
  if exists (select 1 from desk.notification n where n.user_id = p_user and n.ticket_id is not distinct from p_ticket and n.kind = p_kind and n.read_at is null) then return; end if;
  insert into desk.notification (org_id, user_id, ticket_id, kind) values (p_org, p_user, p_ticket, left(p_kind, 60));
end $$;

-- 3 ---------------------------------------------------------------------------------------------------------------
alter table desk.settings add column if not exists team_scoped boolean not null default false;
alter table desk.settings alter column team_scoped set default true;

create or replace function desk.can_see_ticket(p_org uuid, p_confidential boolean, p_team bigint, p_assignee uuid, p_ticket bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    -- ordinary: agents and above, viewers and the platform owner see ordinary tickets (A's rule);
    -- 0653: when the organisation scopes by team, a plain agent sees own-team, own and unrouted tickets only;
    -- people who hold only a committee-member and/or ombudsperson grant see the cases they are on (the ombudsperson only once an appeal exists)
    when not coalesce(p_confidential, false) then desk.role(p_org) is not null and (
         (desk.has_role(p_org, 'agent') and (
              not coalesce((select s.team_scoped from desk.settings s where s.org_id = p_org), false)
           or desk.has_role(p_org, 'team_lead')
           or p_team is null
           or p_assignee = auth.uid()
           or exists (select 1 from desk.team_member tm where tm.org_id = p_org and tm.team_id = p_team and tm.user_id = auth.uid())
           or exists (select 1 from desk.team_unit tu where tu.org_id = p_org and tu.id = p_team and tu.lead_user = auth.uid())))
      or desk.is_platform_owner()
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer')
      or desk._is_case_team(p_ticket))
    else desk.role(p_org) is not null and (
         desk._is_case_team(p_ticket)
      or (desk.is_platform_owner() and exists (select 1 from desk.break_glass b where b.ticket_id = p_ticket and b.user_id = auth.uid() and b.expires_at > now())))
  end
$$;

create or replace function desk.set_team_scoped(p_org uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can change this'; end if;
  update desk.settings set team_scoped = coalesce(p_on, false) where org_id = p_org;
end $$;
revoke all on function desk.set_team_scoped(uuid, boolean) from public, anon;
grant execute on function desk.set_team_scoped(uuid, boolean) to authenticated;

-- 4 ---------------------------------------------------------------------------------------------------------------
create or replace function desk.nightly() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from desk.sweep_run where ran_at < now() - interval '14 days';
  delete from desk.notification where read_at is not null and read_at < now() - interval '30 days';
  delete from desk.notification where created_at < now() - interval '90 days';
  -- 0653: resolved requests close after the organisation's close_after_days (0 = never); statutory cases close through their stages
  update desk.ticket t set status = 'closed'
   where t.id in (select x.id from desk.ticket x join desk.settings s on s.org_id = x.org_id
                   where x.status = 'resolved' and s.close_after_days > 0 and x.resolved_at < now() - make_interval(days => s.close_after_days)
                     and x.workflow_id is null and x.committee_id is null and x.merged_into is null and desk.writable(x.org_id)
                   order by x.resolved_at limit 2000);
  if to_regprocedure('desk.retention_sweep()') is not null then perform desk.retention_sweep(); end if;
end $$;

-- 5 ---------------------------------------------------------------------------------------------------------------
alter table desk.ticket add column if not exists legal_hold_at timestamptz;
alter table desk.ticket add column if not exists legal_hold_by uuid;
alter table desk.ticket add column if not exists legal_hold_reason text check (legal_hold_reason is null or char_length(legal_hold_reason) <= 300);

create or replace function desk._legal_hold_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.legal_hold_at := null; new.legal_hold_by := null; new.legal_hold_reason := null; return new; end if;
  if (new.legal_hold_at, new.legal_hold_by, new.legal_hold_reason) is distinct from (old.legal_hold_at, old.legal_hold_by, old.legal_hold_reason)
     and coalesce(current_setting('desk.legal_hold', true), '') <> 'on' then
    raise exception 'A legal hold changes only through the legal hold action';
  end if;
  return new;
end $$;
drop trigger if exists a0_legal_hold_guard on desk.ticket;
create trigger a0_legal_hold_guard before insert or update on desk.ticket for each row execute function desk._legal_hold_guard();

create or replace function desk.case_legal_hold(p_ticket bigint, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk._ticket_visible(t.id) then raise exception 'Request not found'; end if;
  if not (desk._is_case_team(t.id) or desk.has_role(t.org_id, 'desk_admin')) then raise exception 'Only the case team or a desk admin can set a legal hold'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'Write why (for example the court case number)'; end if;
  if t.redacted_at is not null then raise exception 'This case was already redacted'; end if;
  perform set_config('desk.legal_hold', 'on', true);
  update desk.ticket set legal_hold_at = case when p_on then now() end, legal_hold_by = case when p_on then auth.uid() end,
         legal_hold_reason = case when p_on then left(btrim(p_reason), 300) end
   where id = t.id;
  perform set_config('desk.legal_hold', '', true);
  perform desk._case_log(t.id, null, case when p_on then 'legal_hold_on' else 'legal_hold_off' end, left(btrim(p_reason), 300), '{}'::jsonb);
end $$;
revoke all on function desk.case_legal_hold(bigint, boolean, text) from public, anon;
grant execute on function desk.case_legal_hold(bigint, boolean, text) to authenticated;

CREATE OR REPLACE FUNCTION desk.retention_sweep()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int := 0; r record; v_msg boolean;
begin
  perform set_config('desk.redacting', 'on', true);
  perform set_config('desk.quiet', 'on', true);
  v_msg := exists (select 1 from pg_trigger g where g.tgrelid = 'desk.message'::regclass and g.tgname = 'message_rules' and not g.tgisinternal);
  for r in select t.id, t.org_id from desk.ticket t left join desk.case_setting s on s.org_id = t.org_id
            where (t.confidential or t.workflow_id is not null) and t.status = 'closed' and t.redacted_at is null and t.legal_hold_at is null
              and t.closed_at < now() - make_interval(years => coalesce(s.retention_years, 5)) order by t.closed_at limit 200 loop
    if v_msg then execute 'alter table desk.message disable trigger message_rules'; end if;
    update desk.message set body = '[Redacted]' where ticket_id = r.id and body <> '[Redacted]';
    if v_msg then execute 'alter table desk.message enable trigger message_rules'; end if;
    update desk.ticket_stage set reasons = '[Redacted]' where ticket_id = r.id and reasons is not null;
    update desk.case_event set reason = null, detail = detail - 'signature' where ticket_id = r.id;
    update desk.ticket set subject = '[Redacted]', description = '[Redacted]', requester_name = 'Redacted', requester_email = null, requester_phone = null,
           answers = '{}'::jsonb, requester_person_ref = null, redacted_at = now()
     where id = r.id;
    n := n + 1;
  end loop;
  perform set_config('desk.redacting', '', true);
  perform set_config('desk.quiet', '', true);
  return n;
end $function$;


-- 6 ---------------------------------------------------------------------------------------------------------------
create or replace function desk.a0_anon_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.anonymous and new.type_id is not null and new.source in ('web', 'api')
     and exists (select 1 from desk.ticket_type ty where ty.org_id = new.org_id and ty.id = new.type_id and ty.anonymous_allowed is false) then
    raise exception 'This kind of request cannot be anonymous. Choose a type that allows it, or give your name.';
  end if;
  return new;
end $$;
drop trigger if exists a0_anon_guard on desk.ticket;
create trigger a0_anon_guard before insert on desk.ticket for each row execute function desk.a0_anon_guard();

notify pgrst, 'reload schema';
