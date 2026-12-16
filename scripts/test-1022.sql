-- Self-test for 1022 (customer health). Rolled back by the runner; raises on failure.
do $t$
declare
  eo text := 'qa-1022-owner@example.com'; ec text := 'qa-1022-csm@example.com'; es text := 'qa-1022-sales@example.com';
  m_cs bigint; m bigint; sc bigint; u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); st1 bigint; st2 bigint; s1 bigint; s2 bigint;
  h console.health_snapshot; r jsonb; t0 timestamptz;
begin
  if has_function_privilege('authenticated', 'core.health_list(text)', 'execute') or has_table_privilege('authenticated', 'console.health_snapshot', 'select')
     or has_function_privilege('anon', 'console.health_refresh()', 'execute') then raise exception '1022 A1 open to clients'; end if;
  if not exists (select 1 from console.role_perm where role = 'csm' and perm = 'cust.health') or exists (select 1 from console.role_perm where role in ('sales', 'billing', 'readonly') and perm = 'cust.health') then
    raise exception '1022 A2 matrix'; end if;
  insert into public.platform_owner (email) values (eo);
  insert into console.member (email, full_name) values (ec, 'QA CSM') returning id into m_cs; insert into console.member_role values (m_cs, 'csm'); perform console._sync(m_cs);
  insert into console.member (email, full_name) values (es, 'QA Sales') returning id into m; insert into console.member_role values (m, 'sales'); perform console._sync(m);

  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1022 School', 'qa-1022-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc;
  insert into auth.users (id, email, aud, role) values (u1, 'qa1022-t1@example.com', 'authenticated', 'authenticated'), (u2, 'qa1022-t2@example.com', 'authenticated', 'authenticated'),
    (u3, 'qa1022-s1@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA T1', 'qa1022-t1@example.com', 'subject_teacher') returning id into st1;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA T2', 'qa1022-t2@example.com', 'subject_teacher') returning id into st2;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA T3', 'qa1022-t3@example.com', 'subject_teacher'), (sc, 'QA T4', 'qa1022-t4@example.com', 'subject_teacher');
  insert into public.student (admission_no, full_name, school_id) values ('Q1022-1', 'QA S1', sc) returning id into s1;
  insert into public.student (admission_no, full_name, school_id) values ('Q1022-2', 'QA S2', sc) returning id into s2;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u1, 'staff', 'QA T1', sc, st1), (u2, 'staff', 'QA T2', sc, st2);
  insert into public.profile (id, role, full_name, school_id, student_id) values (u3, 'student', 'QA S1', sc, s1);
  insert into audit.sign_in_log (school_id, user_id, at) values (sc, u1, now() - interval '2 days'), (sc, u1, now() - interval '1 day'), (sc, u3, now() - interval '3 days'),
    (sc, u2, now() - interval '40 days');

  t0 := clock_timestamp();
  perform console.health_refresh();
  if clock_timestamp() - t0 > interval '5 seconds' then raise exception '1022 B0 refresh too slow: %', clock_timestamp() - t0; end if;
  select * into h from console.health_snapshot where day = current_date and unit_kind = 'school' and unit_id = sc;
  if h.id is null then raise exception '1022 B1 no snapshot'; end if;
  if (h.signals->>'staff')::int <> 4 or (h.signals->>'staff_in')::int <> 1 or (h.signals->>'families')::int <> 1 or (h.signals->>'families_in')::int <> 1 then raise exception '1022 B2 signals: %', h.signals; end if;
  if (h.parts->>'staff')::int <> 6 or (h.parts->>'families')::int <> 20 or (h.parts->>'attendance')::int <> 0 or (h.parts->>'payments')::int <> 10 or (h.parts->>'tickets')::int <> 10 then
    raise exception '1022 B3 parts: %', h.parts; end if;
  if h.score <> 46 or not h.at_risk or not ('No attendance marked in 30 days' = any (h.reasons)) or not ('No marks entered in 30 days' = any (h.reasons)) then raise exception '1022 B4 score % risk % %', h.score, h.at_risk, h.reasons; end if;

  insert into core.it_ticket (account_id, school_id, title, priority) values (core.account_of_school(sc), sc, 'QA 1022 urgent problem', 'urgent');
  perform console.health_refresh();
  select * into h from console.health_snapshot where day = current_date and unit_kind = 'school' and unit_id = sc;
  if (h.parts->>'tickets')::int <> 0 or not ('1 urgent ticket open' = any (h.reasons)) then raise exception '1022 C1 urgent ticket: % %', h.parts, h.reasons; end if;

  -- who sees it
  if (core.health_list(es)) ? 'ok' then raise exception '1022 D1 sales sees health'; end if;
  r := core.health_list(eo);
  if not exists (select 1 from jsonb_array_elements(r->'rows') x where (x->>'id')::bigint = sc and x->>'kind' = 'school' and (x->>'at_risk')::boolean) then raise exception '1022 D2 owner list'; end if;
  if exists (select 1 from jsonb_array_elements(core.health_list(ec)->'rows') x where (x->>'id')::bigint = sc) then raise exception '1022 D3 csm sees unassigned'; end if;
  if (core.health_get(ec, 'school', sc)) ? 'ok' then raise exception '1022 D4 csm opened unassigned'; end if;
  insert into public.support_assignment (officer_id, school_id) select officer_id, sc from console.member where id = m_cs;
  if not exists (select 1 from jsonb_array_elements(core.health_list(ec)->'rows') x where (x->>'id')::bigint = sc) then raise exception '1022 D5 csm does not see assigned'; end if;
  r := core.health_get(ec, 'school', sc);
  if not (r ? 'ok') or jsonb_array_length(r->'history') < 1 or (r->'latest'->>'score')::int <> h.score then raise exception '1022 D6 detail: %', r; end if;
end $t$;
