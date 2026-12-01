-- Self-test for 0351 + 0352 (Desk SLA, escalation, CSAT, reports). Run through:
--   python scripts/dry-run.py supabase/migrations/0351_desk_sla_escalation.sql supabase/migrations/0352_desk_reports.sql scripts/test-0351.sql
-- Needs 0346 and 0349 (live, or listed first in the same dry run). Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  ua uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  bh bigint; p1 bigint; p2 bigint; p3 bigint; ty bigint; er bigint;
  t1 bigint; t2 bigint; t3 bigint; t4 bigint; tk uuid; x timestamptz; n int; j jsonb; tt desk.ticket;
begin
  insert into auth.users (id, email, aud, role) values
    (ua, 'qa-desk-c-admin@example.com', 'authenticated', 'authenticated'), (ul, 'qa-desk-c-lead@example.com', 'authenticated', 'authenticated'),
    (ug, 'qa-desk-c-agent@example.com', 'authenticated', 'authenticated'), (uv, 'qa-desk-c-view@example.com', 'authenticated', 'authenticated'),
    (uw, 'qa-desk-c-esc@example.com', 'authenticated', 'authenticated'), (ux, 'qa-desk-c-other@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — desk C'), (o2, 'Sample — desk C other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'desk_admin'), (o1, ul, 'team_lead'), (o1, ug, 'agent'), (o1, uv, 'viewer'), (o1, uw, 'agent'), (o2, ux, 'desk_admin');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample — desk C'), (o2, 'Sample — desk C other');

  -- 1. business time: Mon-Fri 09:00-17:00 India time. 2026-12-04 is a Friday.
  insert into desk.business_hours (org_id, name, weekly) values (o1, 'Weekdays',
    '{"mon":[["09:00","17:00"]],"tue":[["09:00","17:00"]],"wed":[["09:00","17:00"]],"thu":[["09:00","17:00"]],"fri":[["09:00","17:00"]]}') returning id into bh;
  x := desk.add_business_minutes('2026-12-04 16:00:00+05:30', 120, bh);
  if x <> '2026-12-07 10:00:00+05:30' then raise exception 'FAIL 1: Friday 16:00 + 2 h should be Monday 10:00, got %', x; end if;
  if desk.add_business_minutes('2026-12-04 10:00:00+05:30', 60, bh) <> '2026-12-04 11:00:00+05:30' then raise exception 'FAIL 1: within a day'; end if;
  if desk.add_business_minutes('2026-12-05 12:00:00+05:30', 30, bh) <> '2026-12-07 09:30:00+05:30' then raise exception 'FAIL 1: starting on a Saturday'; end if;
  if desk.business_minutes_between('2026-12-04 16:00:00+05:30', '2026-12-07 10:00:00+05:30', bh) <> 120 then raise exception 'FAIL 1: minutes between over a weekend'; end if;
  insert into desk.holiday (org_id, business_hours_id, day, name) values (o1, bh, '2026-12-07', 'Test holiday');
  x := desk.add_business_minutes('2026-12-04 16:00:00+05:30', 120, bh);
  if x <> '2026-12-08 10:00:00+05:30' then raise exception 'FAIL 1: holiday skipped, got %', x; end if;
  if desk.add_business_minutes('2026-12-04 16:00:00+05:30', 120, null) <> '2026-12-04 18:00:00+05:30' then raise exception 'FAIL 1: round the clock'; end if;
  delete from desk.holiday where org_id = o1;

  -- 2. clocks: policy by priority; dues copied to respond_by / resolve_by
  insert into desk.sla_policy (org_id, name, position, match_priority, respond_minutes, resolve_minutes, business_hours_id)
    values (o1, 'Normal', 10, 'normal', 60, 480, bh) returning id into p1;
  insert into desk.sla_policy (org_id, name, position, match_priority, respond_minutes, resolve_minutes)
    values (o1, 'Low 24x7', 20, 'low', 120, 1440) returning id into p2;
  insert into desk.ticket (org_id, subject, description, requester_name, priority) values (o1, 'Clock one', 'x', 'Req', 'normal') returning id into t1;
  select * into tt from desk.ticket where id = t1;
  if tt.sla_policy_id <> p1 or tt.respond_due is null or tt.respond_by <> tt.respond_due or tt.resolve_by <> tt.resolve_due then raise exception 'FAIL 2: clock not set'; end if;
  if tt.respond_due <> desk.add_business_minutes(tt.created_at, 60, bh) then raise exception 'FAIL 2: respond due wrong'; end if;
  -- a user cannot move the clock by hand
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update desk.ticket set respond_due = now() + interval '90 days' where id = t1;
  reset role;
  perform set_config('request.jwt.claims', '', true);   -- back to a system session (no signed-in person)
  if (select respond_due from desk.ticket where id = t1) <> tt.respond_due then raise exception 'FAIL 2: a user moved the clock'; end if;
  -- priority change re-matches the policy
  update desk.ticket set priority = 'low' where id = t1;
  if (select sla_policy_id from desk.ticket where id = t1) <> p2 then raise exception 'FAIL 2: policy not re-matched'; end if;
  update desk.ticket set priority = 'normal' where id = t1;
  -- no matching policy: the old per-priority hours stay
  insert into desk.ticket (org_id, subject, description, requester_name, priority) values (o1, 'Clock urgent', 'x', 'Req', 'urgent') returning id into t2;
  select * into tt from desk.ticket where id = t2;
  if tt.sla_policy_id is not null or tt.respond_due is distinct from tt.respond_by then raise exception 'FAIL 2: fallback to old hours failed'; end if;

  -- 3. pause and resume (24x7 policy so the maths is plain minutes)
  insert into desk.ticket (org_id, subject, description, requester_name, priority) values (o1, 'Pause me', 'x', 'Req', 'low') returning id into t3;
  update desk.ticket set status = 'waiting' where id = t3;
  if (select paused_at from desk.ticket where id = t3) is null then raise exception 'FAIL 3: not paused'; end if;
  update desk.ticket set paused_at = now() - interval '2 days' where id = t3;
  update desk.ticket set status = 'open' where id = t3;
  select * into tt from desk.ticket where id = t3;
  if tt.paused_at is not null or tt.paused_minutes not between 2870 and 2890 then raise exception 'FAIL 3: resume (paused_minutes %)', tt.paused_minutes; end if;
  if tt.respond_due < now() then raise exception 'FAIL 3: due not pushed out after the pause'; end if;
  update desk.ticket set status = 'on_hold' where id = t3;
  if (select paused_at from desk.ticket where id = t3) is null then raise exception 'FAIL 3: on_hold does not pause'; end if;
  update desk.ticket set status = 'open' where id = t3;

  -- 4. stamps and reopen
  update desk.ticket set first_response_at = now() where id = t3;
  if (select respond_minutes_used from desk.ticket where id = t3) is null then raise exception 'FAIL 4: respond minutes not stamped'; end if;
  update desk.ticket set status = 'resolved' where id = t3;
  if (select resolve_minutes_used from desk.ticket where id = t3) is null then raise exception 'FAIL 4: resolve minutes not stamped'; end if;
  update desk.ticket set status = 'open' where id = t3;
  if (select reopen_count from desk.ticket where id = t3) <> 1 or (select resolve_minutes_used from desk.ticket where id = t3) is not null then raise exception 'FAIL 4: reopen'; end if;
  update desk.ticket set status = 'resolved' where id = t3;

  -- 5. sweep: breach stamped once, lead told, escalation rules fire once, reassign and raise
  insert into desk.escalation_rule (org_id, policy_id, clock, trigger, to_kind, to_user, action) values (o1, p1, 'respond', 'breached', 'user', uw, 'notify') returning id into er;
  insert into desk.escalation_rule (org_id, policy_id, clock, trigger, to_kind, to_role, action) values (o1, p1, 'respond', 'breached', 'role', 'team_lead', 'raise_priority');
  insert into desk.ticket (org_id, subject, description, requester_name, priority) values (o1, 'Late one', 'x', 'Req', 'normal') returning id into t4;
  update desk.ticket set respond_due = now() - interval '1 hour', resolve_due = now() - interval '1 minute' where id = t4;
  j := desk.sweep();
  if j ? 'skipped' then raise exception 'FAIL 5: sweep skipped'; end if;
  select * into tt from desk.ticket where id = t4;
  if tt.respond_breached_at is null or tt.resolve_breached_at is null then raise exception 'FAIL 5: breach not stamped'; end if;
  if not exists (select 1 from desk.notification where user_id = ul and ticket_id = t4 and kind = 'respond_breached') then raise exception 'FAIL 5: team lead not told'; end if;
  if not exists (select 1 from desk.notification where user_id = uw and ticket_id = t4 and kind = 'escalated') then raise exception 'FAIL 5: escalation not delivered'; end if;
  if tt.priority <> 'high' then raise exception 'FAIL 5: priority not raised (%)', tt.priority; end if;
  select count(*) into n from desk.escalation_log where ticket_id = t4;
  if n <> 2 then raise exception 'FAIL 5: expected 2 escalation rows, got %', n; end if;
  perform desk.sweep();
  if (select count(*) from desk.escalation_log where ticket_id = t4) <> 2 or (select priority from desk.ticket where id = t4) <> 'high' then raise exception 'FAIL 5: rules fired twice'; end if;
  if (select count(*) from desk.notification where user_id = uw and ticket_id = t4) <> 1 then raise exception 'FAIL 5: duplicate notification'; end if;
  -- a paused ticket does not breach
  insert into desk.ticket (org_id, subject, description, requester_name, priority) values (o1, 'Paused late', 'x', 'Req', 'low') returning id into t1;
  update desk.ticket set status = 'waiting' where id = t1;
  update desk.ticket set respond_due = now() - interval '2 hours' where id = t1;
  perform desk.sweep();
  if (select respond_breached_at from desk.ticket where id = t1) is not null then raise exception 'FAIL 5: paused ticket breached'; end if;

  -- 6. notification: only the owner reads; mark read
  perform set_config('request.jwt.claims', json_build_object('sub', uw, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from desk.notification;
  if n < 1 then raise exception 'FAIL 6: own notification not visible'; end if;
  if desk.notification_read(null) < 1 then raise exception 'FAIL 6: mark read'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from desk.notification where user_id = uw;
  if n <> 0 then raise exception 'FAIL 6: read someone else''s notification'; end if;
  reset role;

  -- 7. csat
  insert into desk.ticket (org_id, subject, description, requester_name, priority, status) values (o1, 'Rate me', 'x', 'Req', 'normal', 'open') returning id into t1;
  select public_token into tk from desk.ticket where id = t1;
  begin perform desk.csat_submit(tk, 5, 'ok'); raise exception 'FAIL 7: rated an open ticket'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update desk.ticket set status = 'resolved' where id = t1;
  begin perform desk.csat_submit(tk, 9, null); raise exception 'FAIL 7: bad score accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform desk.csat_submit(tk, 2, 'slow');
  begin perform desk.csat_submit(tk, 4, null); raise exception 'FAIL 7: rated twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if not exists (select 1 from desk.notification where user_id = ul and ticket_id = t1 and kind = 'low_csat') then raise exception 'FAIL 7: low score alert missing'; end if;
  insert into desk.ticket (org_id, subject, description, requester_name, priority, confidential) values (o1, 'Secret', 'x', 'Req', 'normal', true) returning id into t2;
  update desk.ticket set status = 'resolved' where id = t2;
  begin perform desk.csat_submit((select public_token from desk.ticket where id = t2), 5, null); raise exception 'FAIL 7: confidential rated'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 8. reports: allowed roles, refused roles, confidential hidden from the list but counted
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform desk.report_summary(o1, current_date - 30, current_date + 1); reset role; raise exception 'FAIL 8: agent saw reports'; exception when others then reset role; if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform desk.report_summary(o1, current_date - 30, current_date + 1); reset role; raise exception 'FAIL 8: another organisation saw reports'; exception when others then reset role; if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := desk.report_summary(o1, current_date - 30, current_date + 1);
  if (j ->> 'received')::int < 6 then raise exception 'FAIL 8: summary received % ', j; end if;
  select count(*) into n from desk.report_volume(o1, current_date - 30, current_date + 1, 'kind');
  if n < 1 then raise exception 'FAIL 8: volume'; end if;
  perform * from desk.report_volume(o1, current_date - 30, current_date + 1, 'day');
  perform * from desk.report_volume(o1, current_date - 30, current_date + 1, 'type');
  perform * from desk.report_volume(o1, current_date - 30, current_date + 1, 'category');
  perform * from desk.report_volume(o1, current_date - 30, current_date + 1, 'team');
  perform * from desk.report_volume(o1, current_date - 30, current_date + 1, 'campus');
  perform * from desk.report_ageing(o1);
  perform * from desk.report_times(o1, current_date - 30, current_date + 1, 'type');
  perform * from desk.report_times(o1, current_date - 30, current_date + 1, 'team');
  if (select count(*) from desk.report_sla(o1, current_date - 30, current_date + 1)) <> 2 then raise exception 'FAIL 8: sla rows'; end if;
  perform * from desk.report_workload(o1);
  perform * from desk.report_csat(o1, current_date - 30, current_date + 1);
  j := desk.report_statutory(o1, current_date - 30, current_date + 1);
  if (j ->> 'received')::int < 1 or (j ->> 'confidential')::int < 1 then raise exception 'FAIL 8: statutory counts the confidential case'; end if;
  if (select count(*) from desk.report_annual(o1, date_trunc('year', current_date)::date)) <> 24 then raise exception 'FAIL 8: annual rows'; end if;
  -- late confidential ticket: counted in hidden, absent from the list
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update desk.ticket set status = 'open' where id = t2;
  update desk.ticket set resolve_due = now() - interval '1 day', resolve_breached_at = now() where id = t2;
  perform set_config('request.jwt.claims', json_build_object('sub', ul, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from desk.report_breaches(o1, current_date - 30, current_date + 1, 100) b where b.ticket_id = t2) then raise exception 'FAIL 8: confidential ticket listed'; end if;
  if desk.report_breaches_hidden(o1, current_date - 30, current_date + 1) < 1 then raise exception 'FAIL 8: hidden count'; end if;
  if not exists (select 1 from desk.report_breaches(o1, current_date - 30, current_date + 1, 100) b where b.ticket_id = t4) then raise exception 'FAIL 8: breach list missing a visible ticket'; end if;
  reset role;

  -- 9. who writes configuration; who may call internals
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from desk.sla_policy where org_id = o1;
  if n <> 2 then raise exception 'FAIL 9: agent should read policies'; end if;
  begin insert into desk.sla_policy (org_id, name, respond_minutes, resolve_minutes) values (o1, 'Sneaky', 10, 20); reset role; raise exception 'FAIL 9: agent wrote a policy';
  exception when others then reset role; if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into desk.sla_policy (org_id, name, respond_minutes, resolve_minutes) values (o1, 'Admin made', 10, 20) returning id into p3;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from desk.sla_policy where org_id = o1;
  reset role;
  if n <> 0 then raise exception 'FAIL 9: policies leak across organisations'; end if;
  if has_function_privilege('authenticated', 'desk.sweep()', 'execute') or has_function_privilege('authenticated', 'desk.csat_submit(uuid,integer,text)', 'execute')
     or has_function_privilege('authenticated', 'desk.sla_clock()', 'execute') or has_function_privilege('anon', 'desk.report_volume(uuid,date,date,text)', 'execute') then
    raise exception 'FAIL 9: internal function callable'; end if;
  -- the audit trail covers every new table
  if exists (select 1 from pg_class c where c.relnamespace = 'desk'::regnamespace and c.relname in ('business_hours', 'holiday', 'sla_policy', 'escalation_rule', 'escalation_log', 'notification', 'csat', 'sweep_run')
              and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'audit_change')) then raise exception 'FAIL 9: audit trigger missing on a new table'; end if;
  -- defaults helper builds one policy per priority from the old settings
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform desk.sla_install_defaults(o2);
  reset role;
  if (select count(*) from desk.sla_policy where org_id = o2) <> 4 then raise exception 'FAIL 9: defaults'; end if;

  raise notice 'TEST 0351/0352 PASSED';
end $$;
