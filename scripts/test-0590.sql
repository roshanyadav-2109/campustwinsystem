-- Self-test for 0590 (Desk Requests inbox in other products + My requests). Rolled-back dry run; raises on failure.
do $$
declare
  u_a uuid := gen_random_uuid();   -- runs HR and Desk at institution A (HR admin, Desk admin)
  u_e uuid := gen_random_uuid();   -- an employee of A (HR only, no Desk seat, not an HR admin)
  u_x uuid := gen_random_uuid();   -- runs HR and Desk at institution X
  o_hr uuid; o_desk uuid; o_hr2 uuid; o_desk2 uuid; a uuid; a2 uuid;
  t_hr bigint; t_fin bigint; t_x bigint; ty_hr bigint; ty_conf bigint; ty_griev bigint; ty_fin bigint; ty_x bigint;
  tk_ok bigint; tk_conf bigint; tk_griev bigint; tk_fin bigint; tk_x bigint; e1 bigint;
  p jsonb; t text; r jsonb; n int; v_ref text;
begin
  insert into auth.users (id, email, aud, role) values
    (u_a, 'qa-linkd-a@example.com', 'authenticated', 'authenticated'),
    (u_e, 'qa-linkd-e@example.com', 'authenticated', 'authenticated'),
    (u_x, 'qa-linkd-x@example.com', 'authenticated', 'authenticated');
  o_hr := core.signup_organisation('QA LinkD College', 'college', null, 'qa-linkd-a@example.com');
  o_desk := desk.signup_organisation('QA LinkD College', 'college', 'qa-linkd-a@example.com');
  a := core.account_of_org(o_hr);
  perform core.account_move_org(o_desk, a, 'qa@example.com');
  o_hr2 := core.signup_organisation('QA LinkD Other', 'college', null, 'qa-linkd-x@example.com');
  o_desk2 := desk.signup_organisation('QA LinkD Other', 'college', 'qa-linkd-x@example.com');
  a2 := core.account_of_org(o_hr2);
  perform core.account_move_org(o_desk2, a2, 'qa@example.com');
  insert into desk.settings (org_id) values (o_desk), (o_desk2) on conflict do nothing;

  insert into desk.team_unit (org_id, name) values (o_desk, 'QA HR desk') returning id into t_hr;
  insert into desk.team_unit (org_id, name) values (o_desk, 'QA Finance desk') returning id into t_fin;
  insert into desk.team_unit (org_id, name) values (o_desk2, 'QA HR desk') returning id into t_x;
  insert into desk.ticket_type (org_id, name, kind, audience, default_team_id) values (o_desk, 'QA HR query', 'request', 'staff', t_hr) returning id into ty_hr;
  insert into desk.ticket_type (org_id, name, kind, audience, default_team_id, confidential) values (o_desk, 'QA POSH', 'grievance', 'anyone', t_hr, true) returning id into ty_conf;
  insert into desk.ticket_type (org_id, name, kind, audience, default_team_id) values (o_desk, 'QA Staff grievance', 'grievance', 'staff', t_hr) returning id into ty_griev;
  insert into desk.ticket_type (org_id, name, kind, audience, default_team_id) values (o_desk, 'QA Vendor query', 'request', 'staff', t_fin) returning id into ty_fin;
  insert into desk.ticket_type (org_id, name, kind, audience, default_team_id) values (o_desk2, 'QA HR query', 'request', 'staff', t_x) returning id into ty_x;
  tk_ok := (desk.import_ticket(o_desk, 'qa', 'linkd-1', jsonb_build_object('type_id', ty_hr, 'subject', 'QA salary slip', 'description', 'Please send', 'requester', jsonb_build_object('name', 'QA Person'))) ->> 'ticket_id')::bigint;
  tk_conf := (desk.import_ticket(o_desk, 'qa', 'linkd-2', jsonb_build_object('type_id', ty_conf, 'subject', 'QA secret', 'description', 'd', 'requester', jsonb_build_object('name', 'QA Person'))) ->> 'ticket_id')::bigint;
  tk_griev := (desk.import_ticket(o_desk, 'qa', 'linkd-3', jsonb_build_object('type_id', ty_griev, 'subject', 'QA grievance', 'description', 'd', 'requester', jsonb_build_object('name', 'QA Person'))) ->> 'ticket_id')::bigint;
  tk_fin := (desk.import_ticket(o_desk, 'qa', 'linkd-4', jsonb_build_object('type_id', ty_fin, 'subject', 'QA vendor', 'description', 'd', 'requester', jsonb_build_object('name', 'QA Person'))) ->> 'ticket_id')::bigint;
  tk_x := (desk.import_ticket(o_desk2, 'qa', 'linkd-5', jsonb_build_object('type_id', ty_x, 'subject', 'QA other college', 'description', 'd', 'requester', jsonb_build_object('name', 'QA Person'))) ->> 'ticket_id')::bigint;
  if (select team_id from desk.ticket where id = tk_ok) is distinct from t_hr or not (select confidential from desk.ticket where id = tk_conf) then
    raise exception 'FAIL setup: tickets not routed as expected';
  end if;
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal, via) values (o_desk, tk_ok, 'agent', 'QA Agent', 'QA internal note only', true, 'agent');
  insert into hr.employee (org_id, code, full_name, email, date_of_joining, user_id) values (o_hr, 'QE1', 'QA Employee', 'qa-linkd-e@example.com', date '2026-01-01', u_e) returning id into e1;
  insert into core.membership (org_id, user_id, role) values (o_hr, u_e, 'member') on conflict do nothing;

  -- ---------------- link off: nothing reaches HR, nothing is written
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  p := public.desk_req_list('hr', o_hr);
  if not (p ->> 'can')::boolean or (p ->> 'on')::boolean then raise exception 'FAIL off: list %', p; end if;
  if public.desk_req_get('hr', o_hr, tk_ok) is not null then raise exception 'FAIL off: get returned a ticket'; end if;
  if public.desk_req_reply('hr', o_hr, tk_ok, 'hello', null, 'qa-idem-off-1') is null then raise exception 'FAIL off: reply accepted'; end if;
  -- the Desk admin can map queues even before the link is on (preparing); others cannot
  t := public.desk_inbox_map_set(o_desk, 'hr', array[t_hr]);
  if t is not null then raise exception 'FAIL map: %', t; end if;
  if public.desk_inbox_map_set(o_desk, 'hr', array[t_x]) is null then raise exception 'FAIL map: another institution''s team accepted'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_e, 'role', 'authenticated')::text, true);
  if public.desk_inbox_map_set(o_desk, 'hr', array[t_hr, t_fin]) is null then raise exception 'FAIL map: employee changed the queues'; end if;
  p := public.desk_my_requests('hr', o_hr);
  if not (p ->> 'can')::boolean or (p ->> 'on')::boolean then raise exception 'FAIL off: my requests %', p; end if;
  begin
    perform public.desk_my_request_new('hr', o_hr, jsonb_build_object('type_id', ty_hr, 'subject', 'x'), 'qa-my-off-0001');
    raise exception 'FAIL off: request created';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from core.link_desk_action where account_id = a) then raise exception 'FAIL off: actions written'; end if;

  -- ---------------- switch on
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'desk_hr_requests', true), (a2, 'desk_hr_requests', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_x, 'role', 'authenticated')::text, true);
  if public.desk_inbox_map_set(o_desk2, 'hr', array[t_x]) is not null then raise exception 'FAIL map X'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  p := public.desk_req_list('hr', o_hr);
  if not (p ->> 'on')::boolean then raise exception 'FAIL on: %', p; end if;
  -- only the ordinary HR-queue ticket: never confidential, never a grievance, never another queue, never another institution
  if jsonb_array_length(p -> 'rows') <> 1 or (p -> 'rows' -> 0 ->> 'id')::bigint <> tk_ok then raise exception 'FAIL on: rows %', p -> 'rows'; end if;
  if (p -> 'counts' ->> 'open')::int <> 1 then raise exception 'FAIL on: counts %', p -> 'counts'; end if;
  if public.desk_req_get('hr', o_hr, tk_conf) is not null then raise exception 'FAIL conf: confidential ticket readable'; end if;
  if public.desk_req_get('hr', o_hr, tk_griev) is not null then raise exception 'FAIL conf: grievance readable'; end if;
  if public.desk_req_get('hr', o_hr, tk_fin) is not null then raise exception 'FAIL: other queue readable'; end if;
  if public.desk_req_get('hr', o_hr, tk_x) is not null then raise exception 'FAIL iso: other institution''s ticket readable'; end if;
  if public.desk_req_reply('hr', o_hr, tk_conf, 'x', null, 'qa-idem-conf-1') is null then raise exception 'FAIL conf: reply to confidential accepted'; end if;
  if public.desk_req_reply('hr', o_hr, tk_griev, 'x', null, 'qa-idem-griev-1') is null then raise exception 'FAIL conf: reply to grievance accepted'; end if;
  r := public.desk_req_get('hr', o_hr, tk_ok);
  if r is null or exists (select 1 from jsonb_array_elements(r -> 'messages') m where m ->> 'body' like '%internal note%') then raise exception 'FAIL get: % ', r; end if;

  -- reply flows once (double submit), status moves, Desk sees it as a normal agent reply
  n := (select count(*) from desk.message where ticket_id = tk_ok);
  t := public.desk_req_reply('hr', o_hr, tk_ok, 'QA reply from HR', null, 'qa-idem-0001');
  if t is not null then raise exception 'FAIL reply: %', t; end if;
  t := public.desk_req_reply('hr', o_hr, tk_ok, 'QA reply from HR', null, 'qa-idem-0001');
  if t is not null or (select count(*) from desk.message where ticket_id = tk_ok) <> n + 1 then raise exception 'FAIL reply: not exactly once'; end if;
  if not exists (select 1 from desk.message where ticket_id = tk_ok and author_kind = 'agent' and not internal and author_user_id = u_a and author_name like '%(HR)') then
    raise exception 'FAIL reply: message not written as the HR person';
  end if;
  if (select status from desk.ticket where id = tk_ok) <> 'in_progress' then raise exception 'FAIL reply: status not in progress'; end if;
  t := public.desk_req_reply('hr', o_hr, tk_ok, null, 'resolved', 'qa-idem-0002');
  if t is not null or (select status from desk.ticket where id = tk_ok) <> 'resolved' then
    raise exception 'FAIL resolve: % / %', t, (select status from desk.ticket where id = tk_ok);
  end if;
  if (select count(*) from core.link_desk_action where account_id = a) <> 2
     or not exists (select 1 from core.audit_event where action = 'link.desk_reply' and org_id = o_hr)
     or not exists (select 1 from core.audit_event where action = 'link.desk_status' and org_id = o_hr) then raise exception 'FAIL: actions not logged'; end if;
  -- the Desk tracker shows the reply to the requester
  if not exists (select 1 from jsonb_array_elements(desk.track_get((select public_token from desk.ticket where id = tk_ok)) -> 'messages') m where m ->> 'body' = 'QA reply from HR') then
    raise exception 'FAIL: reply not on the requester''s tracker';
  end if;
  -- a ticket later made confidential disappears at once
  update desk.ticket set status = 'open' where id = tk_ok;
  update desk.ticket set confidential = true where id = tk_ok;
  p := public.desk_req_list('hr', o_hr);
  if jsonb_array_length(p -> 'rows') <> 0 or (p -> 'counts' ->> 'open')::int <> 0 then raise exception 'FAIL conf: flagged ticket still listed %', p; end if;
  if public.desk_req_get('hr', o_hr, tk_ok) is not null or public.desk_req_reply('hr', o_hr, tk_ok, 'x', null, 'qa-idem-0003') is null then
    raise exception 'FAIL conf: flagged ticket still reachable';
  end if;

  -- isolation: X's admin sees only X's ticket; cannot read A through A's org id
  perform set_config('request.jwt.claims', json_build_object('sub', u_x, 'role', 'authenticated')::text, true);
  p := public.desk_req_list('hr', o_hr2);
  if jsonb_array_length(p -> 'rows') <> 1 or (p -> 'rows' -> 0 ->> 'id')::bigint <> tk_x then raise exception 'FAIL iso: X list %', p -> 'rows'; end if;
  if (public.desk_req_list('hr', o_hr) ->> 'can')::boolean then raise exception 'FAIL iso: X opened A''s inbox'; end if;

  -- roles: an employee (not an HR admin) has no inbox; the Eternity operator never answers as staff
  perform set_config('request.jwt.claims', json_build_object('sub', u_e, 'role', 'authenticated')::text, true);
  if (public.desk_req_list('hr', o_hr) ->> 'can')::boolean then raise exception 'FAIL roles: employee opened the inbox'; end if;

  -- ---------------- My requests (employee): created once, listed, readable only by them, reply reaches Desk
  p := public.desk_my_requests('hr', o_hr);
  if not (p ->> 'on')::boolean or not exists (select 1 from jsonb_array_elements(p -> 'types') x where (x ->> 'id')::bigint = ty_hr) then raise exception 'FAIL my: %', p; end if;
  r := public.desk_my_request_new('hr', o_hr, jsonb_build_object('type_id', ty_hr, 'subject', 'QA need a letter', 'description', 'For the bank'), 'qa-my-000001');
  if not (r ->> 'created')::boolean then raise exception 'FAIL my: not created %', r; end if;
  v_ref := r ->> 'ref';
  r := public.desk_my_request_new('hr', o_hr, jsonb_build_object('type_id', ty_hr, 'subject', 'QA need a letter', 'description', 'For the bank'), 'qa-my-000001');
  if (r ->> 'created')::boolean or r ->> 'ref' <> v_ref then raise exception 'FAIL my: created twice %', r; end if;
  if not exists (select 1 from desk.ticket where org_id = o_desk and ref = v_ref and source_product = 'hr' and requester_person_ref = 'hr:employee:' || e1 and requester_kind = 'staff') then
    raise exception 'FAIL my: ticket fields';
  end if;
  begin
    perform public.desk_my_request_new('hr', o_hr, jsonb_build_object('type_id', ty_x, 'subject', 'x'), 'qa-my-000002');
    raise exception 'FAIL iso: request type of another institution accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  p := public.desk_my_requests('hr', o_hr);
  if jsonb_array_length(p -> 'rows') <> 1 then raise exception 'FAIL my: list %', p -> 'rows'; end if;
  if public.desk_my_request_get('hr', o_hr, v_ref) is null then raise exception 'FAIL my: get'; end if;
  if public.desk_my_request_reply('hr', o_hr, v_ref, 'QA more details') is not null then raise exception 'FAIL my: reply'; end if;
  if not exists (select 1 from desk.message m join desk.ticket t on t.id = m.ticket_id where t.ref = v_ref and t.org_id = o_desk and m.author_kind = 'requester' and m.body = 'QA more details') then
    raise exception 'FAIL my: reply not on the ticket';
  end if;
  -- someone else cannot read it by reference
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  if public.desk_my_request_get('hr', o_hr, v_ref) is not null then raise exception 'FAIL my: another person read the request'; end if;

  -- ---------------- off again: nothing flows
  perform set_config('request.jwt.claims', '', true);
  update core.link_setting set enabled = false where account_id = a and link_key = 'desk_hr_requests';
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  if (public.desk_req_list('hr', o_hr) ->> 'on')::boolean then raise exception 'FAIL off again'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_e, 'role', 'authenticated')::text, true);
  if public.desk_my_request_get('hr', o_hr, v_ref) is not null then raise exception 'FAIL off again: my get'; end if;
  -- grants: anon cannot call
  if has_function_privilege('anon', 'public.desk_req_list(text,uuid,text,integer,integer)', 'execute') then raise exception 'FAIL grants'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0590 OK';
end $$;
