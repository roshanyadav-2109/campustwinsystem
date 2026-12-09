-- Self-test for 0900 (campus filter where it was still missing). Rolled-back dry run; raises on failure. Builds its own data.
-- Desk: one help desk serving two campuses; a desk admin limited to campus one sees the teams and team counts of campus one (and
--   teams with no campus), and only campus one's unrouted confidential cases; an unlimited admin sees everything.
-- HR: one central HR organisation serving two campuses; a payroll person limited to campus one gets run totals of campus one's
--   payslips only (run_totals and run_campus_totals); an unlimited one gets the whole run and null (= use the run's own totals).
-- Finance: one set of books keeping two campuses' fees; an accountant limited to campus one gets ageing, by head, collection and the
--   day summary of campus one's payers (no longer refused); an unlimited accountant gets every payer.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;

-- ================================================================ Desk
do $t$
declare o uuid := gen_random_uuid(); l uuid := gen_random_uuid(); x uuid := gen_random_uuid();
        s1 bigint; s2 bigint; so1 uuid; so2 uuid; a1 uuid; a2 uuid; d uuid; ta bigint; tb bigint; tc bigint;
        t1 bigint; t2 bigint; t3 bigint; t4 bigint; c1 bigint; c2 bigint; v bigint[]; n bigint; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (o, 'qa-900d-o-' || o || '@example.com', 'authenticated', 'authenticated'),
    (l, 'qa-900d-l-' || l || '@example.com', 'authenticated', 'authenticated'),
    (x, 'qa-900d-x-' || x || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 900 Desk One', 'qa-900d-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, so1;
  insert into public.school (name, slug, is_sample) values ('QA 900 Desk Two', 'qa-900d-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, so2;
  a1 := core.account_of_org(so1); a2 := core.account_of_org(so2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  d := desk.signup_organisation('QA Desk Central 900', 'school', 'qa-900d-o-' || o || '@example.com');
  perform core.account_move_org(d, a1, 'qa@example.com');
  insert into desk.settings (org_id, display_name) values (d, 'QA Desk Central 900') on conflict (org_id) do nothing;
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (a1, s1, 'desk', d, true), (a1, s2, 'desk', d, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into desk.role_grant (org_id, user_id, role, campuses) values (d, l, 'desk_admin', array[s1]), (d, x, 'desk_admin', '{}');
  insert into desk.team_unit (org_id, name, campus_id) values (d, 'QA A one', s1) returning id into ta;
  insert into desk.team_unit (org_id, name, campus_id) values (d, 'QA B two', s2) returning id into tb;
  insert into desk.team_unit (org_id, name) values (d, 'QA C shared') returning id into tc;

  insert into desk.ticket (org_id, subject, description, requester_name, campus_id, team_id) values (d, 'A1', 'd', 'R', s1, ta) returning id into t1;
  insert into desk.ticket (org_id, subject, description, requester_name, campus_id, team_id) values (d, 'B2', 'd', 'R', s2, tb) returning id into t2;
  insert into desk.ticket (org_id, subject, description, requester_name, campus_id, team_id) values (d, 'C2', 'd', 'R', s2, tc) returning id into t3;
  insert into desk.ticket (org_id, subject, description, requester_name, campus_id, team_id) values (d, 'C1', 'd', 'R', s1, tc) returning id into t4;
  insert into desk.ticket (org_id, subject, description, requester_name, campus_id, confidential) values (d, 'Case one', 'd', 'R', s1, true) returning id into c1;
  insert into desk.ticket (org_id, subject, description, requester_name, campus_id, confidential) values (d, 'Case two', 'd', 'R', s2, true) returning id into c2;
  if (select count(*) from desk.ticket where id in (t1, t2, t3, t4) and team_id is not null) <> 4 then raise exception '0900: setup: teams not kept'; end if;
  if (select count(*) from desk.ticket where id in (c1, c2) and confidential and committee_id is null) <> 2 then raise exception '0900: setup: cases not unrouted'; end if;

  -- limited admin
  perform pg_temp.as_user(l);
  if desk.campus_limit(d) is distinct from array[s1] then raise exception '0900: desk limit wrong: %', desk.campus_limit(d); end if;
  execute 'set local role authenticated';
  select array_agg(team_id order by team_id) into v from desk.team_counts(d);
  select coalesce(sum(open_count), 0) into n from desk.team_counts(d);
  execute 'reset role';
  if v is distinct from array[ta, tc] then raise exception '0900: limited admin sees teams % (want %, %)', v, ta, tc; end if;
  if n <> 2 then raise exception '0900: limited admin team counts % (want 2)', n; end if;
  select array_agg(id) into v from desk.unrouted_cases(d);
  if v is distinct from array[c1] then raise exception '0900: limited admin unrouted % (want %)', v, c1; end if;
  j := desk.hidden_case_counts(d);
  if (j ->> 'unrouted')::int <> 1 then raise exception '0900: limited admin unrouted count %', j; end if;

  -- unlimited admin
  perform pg_temp.as_user(x);
  execute 'set local role authenticated';
  select count(*) into n from desk.team_counts(d);
  if n <> 3 then raise exception '0900: unlimited admin sees % teams of 3', n; end if;
  select sum(open_count) into n from desk.team_counts(d);
  execute 'reset role';
  if n <> 4 then raise exception '0900: unlimited admin team counts % (want 4)', n; end if;
  select count(*) into n from desk.unrouted_cases(d);
  if n <> 2 then raise exception '0900: unlimited admin unrouted % of 2', n; end if;
  if (desk.hidden_case_counts(d) ->> 'unrouted')::int <> 2 then raise exception '0900: unlimited unrouted count'; end if;
  perform set_config('request.jwt.claims', '{}', true);
  raise notice '0900 desk ok';
end $t$;

-- ================================================================ HR
do $t$
declare o uuid := gen_random_uuid(); l uuid := gen_random_uuid(); x uuid := gen_random_uuid(); ac uuid := gen_random_uuid();
        s1 bigint; s2 bigint; so1 uuid; so2 uuid; a1 uuid; a2 uuid; h uuid := gen_random_uuid(); loc1 bigint; loc2 bigint;
        e1 bigint; e2 bigint; e3 bigint; rn bigint; m date := (date_trunc('month', current_date) - interval '4 month')::date;
        n bigint; g numeric; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (o, 'qa-900h-o-' || o || '@example.com', 'authenticated', 'authenticated'),
    (l, 'qa-900h-l-' || l || '@example.com', 'authenticated', 'authenticated'),
    (x, 'qa-900h-x-' || x || '@example.com', 'authenticated', 'authenticated'),
    (ac, 'qa-900h-a-' || ac || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 900 HR One', 'qa-900h-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, so1;
  insert into public.school (name, slug, is_sample) values ('QA 900 HR Two', 'qa-900h-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, so2;
  a1 := core.account_of_org(so1); a2 := core.account_of_org(so2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  insert into core.organisation (id, name, account_id) values (h, 'QA 0900 HR', a1);
  insert into core.subscription (org_id, product_code, status) values (h, 'hr', 'active');
  insert into core.membership (org_id, user_id, role, status) values (h, o, 'owner', 'active');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (a1, s1, 'hr', h, true), (a1, s2, 'hr', h, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into hr.location (org_id, name, campus_id) values (h, 'QA 900 Loc One', s1) returning id into loc1;
  insert into hr.location (org_id, name, campus_id) values (h, 'QA 900 Loc Two', s2) returning id into loc2;
  insert into hr.employee (org_id, code, full_name, location_id) values (h, 'Q901', 'QA One', loc1) returning id into e1;
  insert into hr.employee (org_id, code, full_name, location_id) values (h, 'Q902', 'QA Two', loc2) returning id into e2;
  insert into hr.employee (org_id, code, full_name, location_id) values (h, 'Q903', 'QA Three', loc2) returning id into e3;
  insert into hr.role_grant (org_id, user_id, role, campuses) values (h, l, 'payroll', array[s1]), (h, x, 'payroll', '{}'), (h, ac, 'accounts', array[s1]);

  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, m, m, (m + interval '1 month - 1 day')::date, 'calculated') returning id into rn;
  insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, period_start, period_end, snapshot, gross_pay, total_deduction, net_pay)
  values (h, rn, e1, m, 30, 30, 30, 30, m, (m + interval '1 month - 1 day')::date, '{"department": "Teaching"}', 40000, 1000, 39000),
         (h, rn, e2, m, 30, 30, 30, 30, m, (m + interval '1 month - 1 day')::date, '{"department": "Teaching"}', 30000, 0, 30000),
         (h, rn, e3, m, 30, 30, 30, 30, m, (m + interval '1 month - 1 day')::date, '{"department": "Office"}', 10000, 0, 10000);
  perform set_config('hr.payroll_calc', '', true);

  -- limited payroll person
  perform pg_temp.as_user(l);
  if hr.campus_limit(h) is distinct from array[s1] then raise exception '0900: hr limit wrong: %', hr.campus_limit(h); end if;
  select t.employees, t.gross into n, g from hr.run_totals(rn) t where t.dimension = 'total';
  if n is distinct from 1::bigint or g is distinct from 40000::numeric then raise exception '0900: limited run total % / % (want 1 / 40000)', n, g; end if;
  if exists (select 1 from hr.run_totals(rn) t where t.dimension = 'department' and t.name = 'Office') then raise exception '0900: limited run totals show another campus''s department'; end if;
  j := hr.run_campus_totals(h);
  if j is null or (j -> rn::text ->> 'employees')::int <> 1 or (j -> rn::text ->> 'gross')::numeric <> 40000 then raise exception '0900: limited run_campus_totals %', j; end if;

  -- limited accounts: the run is not approved yet, so nothing; never null (null would mean "show the whole run")
  perform pg_temp.as_user(ac);
  j := hr.run_campus_totals(h);
  if j is distinct from '{}'::jsonb then raise exception '0900: limited accounts run_campus_totals %', j; end if;

  -- unlimited payroll person
  perform pg_temp.as_user(x);
  if hr.run_campus_totals(h) is not null then raise exception '0900: unlimited person got campus totals'; end if;
  select t.employees, t.gross into n, g from hr.run_totals(rn) t where t.dimension = 'total';
  if n is distinct from 3::bigint or g is distinct from 80000::numeric then raise exception '0900: unlimited run total % / %', n, g; end if;
  perform set_config('request.jwt.claims', '{}', true);
  raise notice '0900 hr ok';
end $t$;

-- ================================================================ Finance
do $t$
declare
  f uuid := gen_random_uuid(); own uuid := gen_random_uuid(); ac uuid := gen_random_uuid(); ca uuid := gen_random_uuid();
  la uuid := gen_random_uuid(); lc uuid := gen_random_uuid();
  s1 bigint; s2 bigint; o1 uuid; o2 uuid; a1 uuid; a2 uuid; inc bigint; h bigint; st bigint; b bigint; p1 bigint; p2 bigint; p3 bigint;
  x numeric; v_fy text;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0900f-' || i || '-' || u || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, ac, ca, la, lc]) with ordinality t(u, i);
  insert into public.school (name, slug, is_sample) values ('QA 900 Fin One', 'qa-900f-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA 900 Fin Two', 'qa-900f-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  a1 := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  insert into core.organisation (id, name, account_id) values (f, 'Sample - QA 0900 Books', a1);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, own, 'owner', 'active');
  insert into core.link_fin_route (account_id, source_ref, org_id) values (a1, 'school:' || s1, f), (a1, 'school:' || s2, f)
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id;
  insert into fin.role_grant (org_id, user_id, role) values (f, ac, 'accountant'), (f, ca, 'cashier');
  insert into fin.role_grant (org_id, user_id, role, campuses) values (f, la, 'accountant', array[s1]), (f, lc, 'cashier', array[s1]);
  perform pg_temp.as_user(own);
  perform fin.setup(f, '29', null);
  perform fin.fee_setup(f);
  select id into inc from fin.account where org_id = f and code = '4100';
  v_fy := fin.fy(fin.today());

  perform pg_temp.as_user(ac);
  insert into fin.fee_head (org_id, name, kind, account_id) values (f, 'Tuition', 'fee', inc) returning id into h;
  insert into fin.fee_structure (org_id, name, fy, class_key) values (f, 'Class 5', v_fy, '5') returning id into st;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (f, st, h, 1000, true);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values (f, st, 1, 'Year', fin.today(), 100);
  perform fin.add_payers(f, jsonb_build_array(
    jsonb_build_object('admission_no', 'C1', 'name', 'QA One', 'class_key', '5'), jsonb_build_object('admission_no', 'C2', 'name', 'QA Two', 'class_key', '5'),
    jsonb_build_object('admission_no', 'C3', 'name', 'QA Three', 'class_key', '5')));
  select id into p1 from fin.payer where org_id = f and admission_no = 'C1';
  select id into p2 from fin.payer where org_id = f and admission_no = 'C2';
  select id into p3 from fin.payer where org_id = f and admission_no = 'C3';
  update fin.payer set campus_school_id = s1, campus_student_id = -9001 where id = p1;
  update fin.payer set campus_school_id = s2, campus_student_id = -9002 where id = p2;
  b := fin.generate_demands(f, st, 1::smallint);
  perform pg_temp.as_user(ca);
  perform fin.collect_fee(f, p1, 600, 'cash');
  perform fin.collect_fee(f, p2, 300, 'cash');

  -- limited accountant: their campus only, no refusal
  perform pg_temp.as_user(la);
  if fin.campus_limit(f) is distinct from array[s1] then raise exception '0900: fin limit wrong: %', fin.campus_limit(f); end if;
  select sum(total) into x from fin.fee_ageing(f, null);
  if x is distinct from 400::numeric then raise exception '0900: limited ageing % (want 400)', x; end if;
  select sum(demanded) into x from fin.fee_by_head(f, fin.today() - 30, fin.today() + 1);
  if x is distinct from 1000::numeric then raise exception '0900: limited by head % (want 1000)', x; end if;
  select sum(amount) into x from fin.fee_collection(f, fin.today() - 30, fin.today(), 'day');
  if x is distinct from 600::numeric then raise exception '0900: limited collection % (want 600)', x; end if;
  select sum(amount) into x from fin.fee_collection(f, fin.today() - 30, fin.today(), 'campus');
  if x is distinct from 600::numeric then raise exception '0900: limited collection by campus % (want 600)', x; end if;
  select sum(amount) into x from fin.fee_day_summary(f, fin.today(), ca);
  if x is distinct from 600::numeric then raise exception '0900: limited day summary % (want 600)', x; end if;

  -- limited cashier: no refusal either (own collection: none)
  perform pg_temp.as_user(lc);
  perform * from fin.fee_ageing(f, null);
  select coalesce(sum(amount), 0) into x from fin.fee_day_summary(f, fin.today(), null);
  if x <> 0 then raise exception '0900: limited cashier day summary %', x; end if;

  -- unlimited accountant: everything
  perform pg_temp.as_user(ac);
  select sum(total) into x from fin.fee_ageing(f, null);
  if x is distinct from 2100::numeric then raise exception '0900: unlimited ageing % (want 2100)', x; end if;
  select sum(amount) into x from fin.fee_collection(f, fin.today() - 30, fin.today(), 'day');
  if x is distinct from 900::numeric then raise exception '0900: unlimited collection % (want 900)', x; end if;
  select sum(demanded) into x from fin.fee_by_head(f, fin.today() - 30, fin.today() + 1);
  if x is distinct from 3000::numeric then raise exception '0900: unlimited by head % (want 3000)', x; end if;
  perform set_config('request.jwt.claims', '{}', true);
  raise notice '0900 finance ok';
end $t$;
