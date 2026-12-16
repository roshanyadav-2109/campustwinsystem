-- Self-test for 1020 (onboarding tracker). Rolled back by the runner; raises on failure.
--  A. closed to clients; the permissions;
--  B. a quote accepted makes an onboarding with the usual tasks; going live sets the institution, the go-live task and the owner;
--  C. by hand for an institution made another way; owner must be Onboarding; who sees what (assigned, owner, unclaimed);
--  D. tasks, blockers, sign-off, % done, done only with no open tasks.
do $t$
declare
  eo text := 'qa-1020-owner@example.com'; en text := 'qa-1020-onb@example.com'; ec text := 'qa-1020-csm@example.com'; es text := 'qa-1020-sales@example.com';
  m_on bigint; m_cs bigint; m bigint; r jsonb; v_lead bigint; v_q bigint; v_c bigint; v_o bigint; v_o2 bigint; sc bigint; sc2 bigint; v_t bigint; n int;
  inputs jsonb := '{"years": 2, "payment_plan": "yearly", "discount_pct": 0, "include_setup": true, "campuses": [{"name": "Main", "students": 800, "growth_pct": 0}]}';
begin
  -- A
  if has_function_privilege('authenticated', 'core.onboard_list(text,text)', 'execute') or has_table_privilege('authenticated', 'console.onboarding', 'select')
     or has_function_privilege('anon', 'core.onboard_save(text,bigint,jsonb)', 'execute') then raise exception '1020 A1 open to clients'; end if;
  if not exists (select 1 from console.role_perm where role = 'csm' and perm = 'onboard.view') or exists (select 1 from console.role_perm where role = 'csm' and perm = 'onboard.manage')
     or exists (select 1 from console.role_perm where role in ('sales', 'billing', 'support', 'readonly') and perm like 'onboard.%')
     or not exists (select 1 from console.role_perm where role = 'onboarding' and perm = 'onboard.manage') then raise exception '1020 A2 matrix'; end if;
  insert into public.platform_owner (email) values (eo);
  insert into console.member (email, full_name) values (en, 'QA Onboarding') returning id into m_on; insert into console.member_role values (m_on, 'onboarding'); perform console._sync(m_on);
  insert into console.member (email, full_name) values (ec, 'QA CSM') returning id into m_cs; insert into console.member_role values (m_cs, 'csm'); perform console._sync(m_cs);
  insert into console.member (email, full_name) values (es, 'QA Sales') returning id into m; insert into console.member_role values (m, 'sales'); perform console._sync(m);
  if (core.onboard_list(es, null)) ? 'ok' then raise exception '1020 A3 sales sees onboarding'; end if;

  -- B
  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA 1020 College', 'type', 'college', 'state', 'Rajasthan', 'city', 'Jaipur',
         'contact_email', 'p-qa1020@example.edu', 'contact_name', 'Dr QA', 'avg_fee', '100000'));
  v_lead := (r->>'id')::bigint;
  v_q := (core.sales_quote_save(eo, v_lead, inputs, current_date + 20)->>'id')::bigint;
  perform core.sales_quote_send(eo, v_q, null);
  r := core.sales_quote_status(eo, v_q, 'accepted', 'Dr QA|Principal|');
  v_c := (r->>'customer_id')::bigint;
  if v_c is null then raise exception '1020 B0 accept: %', r; end if;
  select id into v_o from console.onboarding where customer_id = v_c;
  if v_o is null or (select count(*) from console.onboarding_task where onboarding_id = v_o) <> 8 then raise exception '1020 B1 no onboarding with the usual tasks'; end if;
  -- unclaimed and not live: the Onboarding person sees it, Customer success does not
  if not exists (select 1 from jsonb_array_elements(core.onboard_list(en, null)->'rows') x where (x->>'id')::bigint = v_o) then raise exception '1020 B2 onboarding does not see unclaimed'; end if;
  if exists (select 1 from jsonb_array_elements(core.onboard_list(ec, null)->'rows') x where (x->>'id')::bigint = v_o) then raise exception '1020 B3 csm sees unassigned'; end if;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1020 College', 'qa-1020-' || substr(md5(random()::text), 1, 8), true, 'college') returning id into sc;
  update billing.customer set live_at = now(), live_by = en, school_id = sc where id = v_c;
  if (select school_id from console.onboarding where id = v_o) is distinct from sc or (select went_live_on from console.onboarding where id = v_o) is distinct from current_date
     or (select owner_member from console.onboarding where id = v_o) is distinct from m_on
     or (select done_at from console.onboarding_task where onboarding_id = v_o and kind = 'golive') is null then raise exception '1020 B4 go-live not carried'; end if;
  r := core.onboard_get(en, v_o);
  if not (r ? 'ok') or (r->'onboarding'->>'checklist')::int < 5 or (r->'onboarding'->>'tasks_done')::int <> 1 then raise exception '1020 B5 detail: %', r->'onboarding'; end if;

  -- C
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1020 School', 'qa-1020s-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc2;
  if (core.onboard_start(en, 's:' || sc2)) ? 'ok' then raise exception '1020 C1 onboarding started tracking (owner/admin only)'; end if;
  r := core.onboard_start(eo, 's:' || sc2);
  v_o2 := (r->>'id')::bigint;
  if v_o2 is null then raise exception '1020 C2 start: %', r; end if;
  if (core.onboard_start(eo, 's:' || sc2)) ? 'ok' then raise exception '1020 C3 tracked twice'; end if;
  if (core.onboard_save(eo, v_o2, jsonb_build_object('owner', m_cs))) ? 'ok' then raise exception '1020 C4 a CSM made the owner'; end if;
  if (core.onboard_save(ec, v_o2, jsonb_build_object('owner', m_on))) ? 'ok' then raise exception '1020 C5 csm changed it'; end if;
  r := core.onboard_save(eo, v_o2, jsonb_build_object('owner', m_on, 'target_golive', (current_date + 14)::text));
  if not (r ? 'ok') or not exists (select 1 from public.support_assignment a join console.member mm on mm.officer_id = a.officer_id where mm.id = m_on and a.school_id = sc2) then
    raise exception '1020 C6 owner not assigned the institution: %', r; end if;
  if exists (select 1 from jsonb_array_elements(core.onboard_list(ec, null)->'rows') x where (x->>'id')::bigint = v_o2) then raise exception '1020 C7 csm sees unassigned'; end if;
  insert into public.support_assignment (officer_id, school_id) select officer_id, sc2 from console.member where id = m_cs;
  if not exists (select 1 from jsonb_array_elements(core.onboard_list(ec, null)->'rows') x where (x->>'id')::bigint = v_o2) then raise exception '1020 C8 csm does not see assigned'; end if;
  if (core.onboard_get(es, v_o2)) ? 'ok' then raise exception '1020 C9 sales opened one'; end if;

  -- D
  r := core.onboard_task_save(en, v_o2, null, jsonb_build_object('kind', 'training', 'title', 'Training: exam cell', 'scheduled_at', (now() + interval '3 days')::text, 'audience', 'Exam cell staff', 'owner', m_on));
  v_t := (r->>'id')::bigint;
  if v_t is null then raise exception '1020 D1 add task: %', r; end if;
  if (core.onboard_task_save(en, v_o2, null, '{"kind": "nope", "title": "x y"}')) ? 'ok' then raise exception '1020 D2 bad kind'; end if;
  if (core.onboard_task_done(ec, v_t, true)) ? 'ok' then raise exception '1020 D3 csm ticked a task'; end if;
  if not ((core.onboard_blocker_add(ec, v_o2, v_t, 'Waiting for the student list from the office')) ? 'ok') then raise exception '1020 D4 csm raises a blocker'; end if;
  if not exists (select 1 from jsonb_array_elements(core.onboard_list(en, null)->'rows') x where (x->>'id')::bigint = v_o2 and (x->>'blockers')::int = 1) then
    raise exception '1020 D5 blocker not counted'; end if;
  if not ((core.onboard_blocker_resolve(en, (select id from console.onboarding_blocker where onboarding_id = v_o2), 'List received')) ? 'ok') then raise exception '1020 D6 resolve'; end if;
  if (core.onboard_signoff(en, v_o2, 'Mrs QA, Principal', current_date)) ? 'ok' then raise exception '1020 D7 signed off before live'; end if;
  perform core.onboard_task_done(en, (select id from console.onboarding_task where onboarding_id = v_o2 and kind = 'golive'), true);
  if (select went_live_on from console.onboarding where id = v_o2) is null then raise exception '1020 D8 go-live tick did not set live'; end if;
  if (core.onboard_signoff(en, v_o2, 'Mrs QA, Principal', current_date + 1)) ? 'ok' then raise exception '1020 D9 future sign-off'; end if;
  r := core.onboard_signoff(en, v_o2, 'Mrs QA, Principal', current_date);
  if not (r ? 'ok') or (select done_at from console.onboarding_task where onboarding_id = v_o2 and kind = 'signoff') is null then
    raise exception '1020 D10 sign-off'; end if;
  if (core.onboard_save(en, v_o2, jsonb_build_object('owner', m_on, 'status', 'done'))) ? 'ok' then raise exception '1020 D11 done with open tasks'; end if;
  for v_t in select id from console.onboarding_task where onboarding_id = v_o2 and done_at is null loop perform core.onboard_task_done(en, v_t, true); end loop;
  select (x->>'pct')::int into n from jsonb_array_elements(core.onboard_list(eo, null)->'rows') x where (x->>'id')::bigint = v_o2;
  if n is null or n >= 100 and (select (checklist->>'done')::int < (checklist->>'total')::int from console.onboarding where id = v_o2) then raise exception '1020 D12 pct %', n; end if;
  if not ((core.onboard_save(en, v_o2, jsonb_build_object('owner', m_on, 'status', 'done'))) ? 'ok') then raise exception '1020 D13 done'; end if;
  if not exists (select 1 from console.activity where area = 'onboarding' and actor_email = en and action = 'customer signed off') then raise exception '1020 D14 not logged'; end if;
end $t$;
