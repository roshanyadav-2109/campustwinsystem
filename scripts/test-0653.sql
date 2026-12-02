-- Self-test for 0653 (Desk: confidential alerts, team scope, auto-close, legal hold, anonymity). Rolled-back dry run on the Desk demo.
do $$
declare v_org uuid := '3b454790-50e1-4091-9e4c-3c7e9a2606a9'; v_agent uuid; v_lead uuid; v_cm uuid; v_conf bigint; v_other bigint; v_res bigint; v_ok boolean; v_n int; t desk.ticket; v_type bigint;
begin
  select user_id into v_agent from desk.role_grant where org_id = v_org and role = 'agent' limit 1;
  select user_id into v_lead from desk.role_grant where org_id = v_org and role = 'team_lead' limit 1;
  select id into v_conf from desk.ticket where org_id = v_org and confidential and committee_id is not null limit 1;
  select m.user_id into v_cm from desk.ticket x join desk.committee_member m on m.committee_id = x.committee_id and m.active and m.role in ('chair', 'member', 'secretary') where x.id = v_conf
     and m.user_id is not null and (m.term_to is null or m.term_to >= desk.today()) limit 1;
  if v_conf is null or v_agent is null or v_cm is null then raise exception 'FAIL setup: demo case or people missing'; end if;

  -- 2. alerts about a confidential case only reach its case team
  delete from desk.notification where ticket_id = v_conf;
  perform desk.notify(v_org, v_lead, v_conf, 'resolve_breached');
  perform desk.notify(v_org, v_cm, v_conf, 'stage_overdue');
  if exists (select 1 from desk.notification where ticket_id = v_conf and user_id = v_lead) then raise exception 'FAIL team lead told about a confidential case'; end if;
  if not exists (select 1 from desk.notification where ticket_id = v_conf and user_id = v_cm) then raise exception 'FAIL case member not told'; end if;

  -- 1. the sweep leaves confidential cases to the stage deadlines
  update desk.ticket set respond_due = now() - interval '1 day', respond_breached_at = null, first_response_at = null, paused_at = null, status = 'open' where id = v_conf;
  perform desk.sweep();
  if (select respond_breached_at from desk.ticket where id = v_conf) is not null then raise exception 'FAIL sweep breached a confidential case'; end if;

  -- 3. team scope: off = an agent sees another team's ticket; on = not, but a team lead still does
  select id into v_other from desk.ticket x where x.org_id = v_org and not x.confidential and x.team_id is not null and x.assignee_id is distinct from v_agent
     and not exists (select 1 from desk.team_member tm where tm.team_id = x.team_id and tm.user_id = v_agent)
     and not exists (select 1 from desk.team_unit tu where tu.id = x.team_id and tu.lead_user = v_agent) limit 1;
  if v_other is null then raise exception 'FAIL setup: no ticket outside the agent''s teams'; end if;
  update desk.settings set team_scoped = false where org_id = v_org;
  perform set_config('request.jwt.claims', json_build_object('sub', v_agent, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not (select desk.can_see_ticket(x.org_id, x.confidential, x.team_id, x.assignee_id, x.id) from desk.ticket x where x.id = v_other) then raise exception 'FAIL agent blind with team scope off'; end if;
  perform set_config('request.jwt.claims', '', true);
  update desk.settings set team_scoped = true where org_id = v_org;
  perform set_config('request.jwt.claims', json_build_object('sub', v_agent, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if (select desk.can_see_ticket(x.org_id, x.confidential, x.team_id, x.assignee_id, x.id) from desk.ticket x where x.id = v_other) then raise exception 'FAIL agent sees another team with team scope on'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_lead, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not (select desk.can_see_ticket(x.org_id, x.confidential, x.team_id, x.assignee_id, x.id) from desk.ticket x where x.id = v_other) then raise exception 'FAIL team lead blind with team scope'; end if;
  perform set_config('request.jwt.claims', '', true);
  if (select column_default from information_schema.columns where table_schema = 'desk' and table_name = 'settings' and column_name = 'team_scoped') <> 'false' then raise exception 'FAIL team scope should be off by default (0654)'; end if;

  -- 4. resolved tickets close after close_after_days
  select id into v_res from desk.ticket where org_id = v_org and not confidential and workflow_id is null and committee_id is null and merged_into is null and status <> 'closed' limit 1;
  update desk.ticket set status = 'resolved' where id = v_res;
  update desk.ticket set resolved_at = now() - interval '30 days' where id = v_res;
  update desk.settings set close_after_days = 7 where org_id = v_org;
  perform desk.nightly();
  if (select status from desk.ticket where id = v_res) <> 'closed' then raise exception 'FAIL resolved ticket not closed'; end if;

  -- 5. legal hold: refused by a direct write, set by the case team, skipped by retention
  v_ok := false;
  begin update desk.ticket set legal_hold_at = now() where id = v_conf; exception when others then v_ok := sqlerrm like '%legal hold%'; end;
  if not v_ok then raise exception 'FAIL legal hold set directly'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_cm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform desk.case_legal_hold(v_conf, true, 'QA High Court WP 123');
  perform set_config('request.jwt.claims', '', true);
  if (select legal_hold_at from desk.ticket where id = v_conf) is null then raise exception 'FAIL legal hold not set'; end if;
  perform set_config('desk.case_internal', 'on', true);
  update desk.ticket set status = 'closed' where id = v_conf;
  update desk.ticket set closed_at = now() - interval '20 years' where id = v_conf;
  perform desk.retention_sweep();
  if (select redacted_at from desk.ticket where id = v_conf) is not null then raise exception 'FAIL case on legal hold redacted'; end if;

  -- 6. anonymous on a type that does not allow it is refused (web form)
  select id into v_type from desk.ticket_type where org_id = v_org and anonymous_allowed is false and active limit 1;
  v_ok := false;
  begin insert into desk.ticket (org_id, subject, description, type_id, source, anonymous, requester_name) values (v_org, 'QA anon', 'QA anon test', v_type, 'web', true, 'QA');
  exception when others then v_ok := sqlerrm like '%cannot be anonymous%'; end;
  if not v_ok then raise exception 'FAIL anonymous accepted on a named type'; end if;
  raise notice 'test-0653 OK';
end $$;
