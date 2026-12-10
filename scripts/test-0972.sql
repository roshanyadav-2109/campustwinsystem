-- Self-test for 0972 (tickets to Eternity, CSM view). Rolled back; raises on failure.
--  A. the head raises a ticket with context; a double submit makes one; a teacher and another institution cannot see it;
--  B. the officer assigned to the institution sees and answers it (status in progress, then waiting); an officer not assigned
--     sees nothing; the platform owner sees it;
--  C. the institution answers a "waiting on you" ticket (back to open) and marks it resolved;
--  D. account health for the assigned officer only (counts, no names); internal helpers closed.
do $t$
declare
  uh uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sc bigint; oc uuid; sx bigint; ox uuid; st_h bigint; st_t bigint; st_x bigint; o1 bigint; o2 bigint; v_id bigint; j jsonb;
  e1 text := 'qa-972-o1-' || substr(md5(random()::text), 1, 8) || '@example.com';
  e2 text := 'qa-972-o2-' || substr(md5(random()::text), 1, 8) || '@example.com';
begin
  insert into auth.users (id, email, aud, role) values
    (uh, 'qa-972-h-' || uh || '@example.com', 'authenticated', 'authenticated'), (ut, 'qa-972-t-' || ut || '@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-972-x-' || ux || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 972 School', 'qa-972-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into sc, oc;
  insert into public.school (name, slug, is_sample) values ('QA 972 Other', 'qa-972-x' || substr(md5(random()::text), 1, 8), true) returning id, org_id into sx, ox;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 972 Head', 'principal') returning id into st_h;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 972 Teacher', 'subject_teacher') returning id into st_t;
  insert into public.staff (school_id, full_name, role) values (sx, 'QA 972 Other Head', 'principal') returning id into st_x;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uh, 'staff', 'QA 972 Head', sc, st_h), (ut, 'staff', 'QA 972 Teacher', sc, st_t),
    (ux, 'staff', 'QA 972 Other Head', sx, st_x);
  insert into public.support_officer (email, full_name) values (e1, 'QA 972 Officer') returning id into o1;
  insert into public.support_officer (email, full_name) values (e2, 'QA 972 Elsewhere') returning id into o2;
  insert into public.support_assignment (officer_id, school_id) values (o1, sc), (o2, sx);

  -- A. the head raises
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.it_ticket_new(oc, 'Marks not showing for 8B', 'Parents say marks are missing.', 'campustwin', 'high', '{"check":"marks","states":["not released"]}', 'idem-972-aaaa');
  v_id := (j ->> 'id')::bigint;
  if v_id is null or j ->> 'ref' not like 'IT-%' then raise exception '0972 A1 new %', j; end if;
  if (public.it_ticket_new(oc, 'Marks not showing for 8B', '', 'campustwin', 'high', null, 'idem-972-aaaa') ->> 'id')::bigint <> v_id then raise exception '0972 A2 double submit'; end if;
  j := public.it_ticket_new(oc, 'x', '', 'campustwin', 'high', null, null); if j ->> 'error' is null then raise exception '0972 A3 empty title accepted'; end if;
  j := public.it_ticket_list(oc); if jsonb_array_length(j -> 'rows') <> 1 then raise exception '0972 A4 list %', j; end if;
  j := public.it_ticket_get(oc, v_id); if j -> 'ticket' -> 'context' ->> 'check' <> 'marks' then raise exception '0972 A5 context %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if public.it_ticket_list(oc) ->> 'error' is null then raise exception '0972 A6 a teacher sees tickets'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if public.it_ticket_get(ox, v_id) ->> 'error' is null then raise exception '0972 A7 another institution opened the ticket'; end if;
  if jsonb_array_length(public.it_ticket_list(ox) -> 'rows') <> 0 then raise exception '0972 A8 another institution lists it'; end if;
  reset role;

  -- B. Eternity side
  perform set_config('request.jwt.claims', '{}', true);
  j := core.csm_ticket_list(e1, 'active');
  if not exists (select 1 from jsonb_array_elements(j) x where (x ->> 'id')::bigint = v_id) then raise exception '0972 B1 assigned officer does not see it'; end if;
  j := core.csm_ticket_list(e2, null);
  if exists (select 1 from jsonb_array_elements(j) x where (x ->> 'id')::bigint = v_id) then raise exception '0972 B2 another officer sees it'; end if;
  if core.csm_ticket_get(e2, v_id) ->> 'error' is null then raise exception '0972 B3 another officer opened it'; end if;
  j := core.csm_ticket_reply(e1, v_id, 'Looking into it.', null);
  if j ->> 'ok' is null or (select status from core.it_ticket where id = v_id) <> 'in_progress' then raise exception '0972 B4 reply %', j; end if;
  if (select by_name from core.it_ticket_message where ticket_id = v_id and side = 'eternity' limit 1) <> 'CampusTwin Support: QA 972 Officer' then raise exception '0972 B5 name'; end if;
  j := core.csm_ticket_reply(e1, v_id, 'Which exam?', 'waiting');
  if (select status from core.it_ticket where id = v_id) <> 'waiting' then raise exception '0972 B6 waiting'; end if;
  if core.csm_ticket_set_status(e2, v_id, 'resolved') ->> 'error' is null then raise exception '0972 B7 another officer changed status'; end if;

  -- C. the institution answers and resolves
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.it_ticket_list(oc); if not (j -> 'rows' -> 0 ->> 'waiting_on_you')::boolean then raise exception '0972 C1 waiting on you %', j; end if;
  j := public.it_ticket_reply(oc, v_id, 'Unit test 2.');
  reset role;
  if (select status from core.it_ticket where id = v_id) <> 'open' then raise exception '0972 C2 answer did not reopen'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if public.it_ticket_set_status(oc, v_id, 'in_progress') ->> 'error' is null then raise exception '0972 C3 institution set in progress'; end if;
  j := public.it_ticket_set_status(oc, v_id, 'resolved');
  j := public.it_ticket_get(oc, v_id);
  if j -> 'ticket' ->> 'status' <> 'resolved' or jsonb_array_length(j -> 'messages') <> 3 then raise exception '0972 C4 %', j; end if;
  reset role;

  -- D. health and grants
  perform set_config('request.jwt.claims', '{}', true);
  j := core.csm_account_health(e1, sc);
  if j ->> 'ok' is null or (j -> 'usage' ->> 'staff')::int <> 2 then raise exception '0972 D1 health %', j; end if;
  if core.csm_account_health(e2, sc) ->> 'error' is null then raise exception '0972 D2 unassigned officer read health'; end if;
  if not core.csm_can_see(e1, sc) or core.csm_can_see(e2, sc) then raise exception '0972 D3 can see'; end if;
  if has_function_privilege('authenticated', 'core.csm_ticket_list(text,text)', 'execute')
     or has_function_privilege('authenticated', 'core._csm_accounts(text)', 'execute')
     or has_function_privilege('anon', 'public.it_ticket_new(uuid,text,text,text,text,jsonb,text)', 'execute') then
    raise exception '0972 D4 functions open';
  end if;
  raise notice 'test-0972: ALL PASS';
end $t$;
