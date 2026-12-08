-- Self-test for 0862 (campus payers, academic-year structures, concession parity, loan mode, tuition certificate, campus reports).
-- Rolled-back dry run; raises on failure. Builds its own data (a Finance Basic school and a school with paid Finance books).
--   Basic school (books off):
--   * the payers link is on for the Basic account; admitting students, enrolling them, guardian links emit events; the handler makes
--     one payer per student with the campus ids, the link's party, sibling rank and staff ward; syncing the same students again
--     changes nothing; admission numbers are unique per campus
--   * the year plan (one per campus and year) is copied to the structures; direct instalment edits on them are refused; a billed
--     instalment keeps its share; demand runs bill by enrolment (class of that year)
--   * automatic sibling (percent) and staff-ward (amount per year on one head) concessions, a manual per-year rule; the yearly
--     amount adds up exactly over the instalments; auto concessions end and come back with the rule
--   * a mid-year joiner (one-time heads, an over instalment left out, pro-rata, grace) and the bulk-run skip
--   * copy last year forward (plan shifted, amounts raised and rounded); promotion: next year's structure bills the promoted student
--   * a leaver is marked left with the later unpaid demand cancelled; a guardian's phone change reaches the payer
--   * loan receipts (lender, loan no), tuition paid and the certificate, the class report, the principal counts and their refusal
--   Books school: the same sync, plan, per-year concession, a loan receipt and a leaver post through the ledger, which still agrees
--   with the fee books (fin.fee_receivable_check zero, every voucher balanced).
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
-- deliver this account's payer events (the dispatcher's work, without other institutions' queue)
create function pg_temp.pump(a uuid) returns integer language plpgsql as $$
declare e core.link_event; n int := 0;
begin
  perform pg_temp.su();
  for e in select * from core.link_event where account_id = a and kind = 'students.fin_sync' and status = 'pending' order by id loop
    perform fin.link_payer_sync(e);
    update core.link_event set status = 'done', done_at = now() where id = e.id;
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
declare
  v_fy text := fin.fy(fin.today()); v_start date := fin.fy_start(fin.fy(fin.today())); v_prev text; v_next text;
  s1 bigint; o uuid; acc uuid; y1 bigint; y2 bigint; y3 bigint; c5 bigint; c6 bigint; sa bigint; sb bigint; s6 bigint;
  st1 bigint; st2 bigint; st3 bigint; st4 bigint; st5 bigint; st6 bigint; g1 bigint; g2 bigint;
  p1 bigint; p2 bigint; p3 bigint; p4 bigint; p5 bigint; p6 bigint;
  own uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); cash uuid := gen_random_uuid(); appr uuid := gen_random_uuid();
  h_t bigint; h_a bigint; h_c bigint; sc5 bigint; sc6 bigint; sc5n bigint; sc6n bigint; r_sib bigint; r_sw bigint; r_merit bigint;
  b bigint; n int; j jsonb; r text; x numeric; x2 numeric; rc bigint; ids bigint[]; d1 bigint; d2 bigint;
  -- books school
  s2 bigint; o2 uuid; acc2 uuid; yb bigint; cb bigint; secb bigint; sb1 bigint; sb2 bigint; pb1 bigint; pb2 bigint; hb bigint; stb bigint; rb bigint;
  ownB uuid := gen_random_uuid(); acB uuid := gen_random_uuid(); caB uuid := gen_random_uuid(); v_std uuid;
begin
  v_prev := fin.fy(v_start - 1);
  v_next := fin.fy((v_start + interval '1 year')::date);
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0862-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, acct, cash, appr, ownB, acB, caB]) with ordinality t(u, i);

  -- ===================================================================================== Basic school, the link on
  update core.fin_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0862', 'sample-qa-0862', true) returning id into s1;
  update core.fin_basic_config set auto_provision = false where id;
  select org_id into o from public.school where id = s1;
  acc := core.account_of_org(o);
  if not core.fin_is_basic(o) then raise exception 'FAIL the school got no Finance Basic'; end if;
  if not core.link_on(acc, 'campustwin_finance_payers') then raise exception 'FAIL the payers link is not on for the Basic account'; end if;
  if not exists (select 1 from core.link_handler where event_kind = 'students.fin_sync' and handler_schema = 'fin' and handler_name = 'link_payer_sync') then
    raise exception 'FAIL handler not registered';
  end if;
  insert into core.membership (org_id, user_id, role, status) values (o, own, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o, acct, 'accountant'), (o, cash, 'cashier'), (o, appr, 'approver');

  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values
    (s1, v_prev, (v_start - interval '1 year')::date, v_start - 1, false) returning id into y1;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values
    (s1, v_fy, v_start, (v_start + interval '1 year')::date - 1, true) returning id into y2;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values
    (s1, v_next, (v_start + interval '1 year')::date, (v_start + interval '2 years')::date - 1, false) returning id into y3;
  insert into public.class (school_id, name, level, stage) values (s1, 'QA 5', 91, 'middle') returning id into c5;
  insert into public.class (school_id, name, level, stage) values (s1, 'QA 6', 92, 'middle') returning id into c6;
  insert into public.section (school_id, class_id, name) values (s1, c5, 'A') returning id into sa;
  insert into public.section (school_id, class_id, name) values (s1, c5, 'B') returning id into sb;
  insert into public.section (school_id, class_id, name) values (s1, c6, 'A') returning id into s6;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Teacher', 'teacher@qa-0862.test', 'subject_teacher');
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QA862-1', 'QA Elder', '2014-01-01', 'active') returning id into st1;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QA862-2', 'QA Younger', '2016-01-01', 'active') returning id into st2;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QA862-3', 'QA Ward', '2015-01-01', 'active') returning id into st3;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QA862-4', 'QA Six', '2013-01-01', 'active') returning id into st4;
  insert into public.guardian (school_id, full_name, phone, email) values (s1, 'QA Parent', '9000000861', 'parent@qa-0862.test') returning id into g1;
  insert into public.guardian (school_id, full_name, phone, email) values (s1, 'QA Teacher Parent', '9000000862', 'teacher@qa-0862.test') returning id into g2;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (s1, g1, st1, true), (s1, g1, st2, true), (s1, g2, st3, true);
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values
    (s1, st1, y1, s6, 1, 'promoted'), (s1, st1, y2, sa, 1, 'active'), (s1, st2, y2, sa, 2, 'active'), (s1, st3, y2, sb, 1, 'active'), (s1, st4, y2, s6, 1, 'active');

  if not exists (select 1 from core.link_event where account_id = acc and kind = 'students.fin_sync' and status = 'pending') then
    raise exception 'FAIL no payer events were emitted';
  end if;
  n := pg_temp.pump(acc);
  select id into p1 from fin.payer where org_id = o and campus_student_id = st1;
  select id into p2 from fin.payer where org_id = o and campus_student_id = st2;
  select id into p3 from fin.payer where org_id = o and campus_student_id = st3;
  select id into p4 from fin.payer where org_id = o and campus_student_id = st4;
  if p1 is null or p2 is null or p3 is null or p4 is null then raise exception 'FAIL payers not made: %', (select jsonb_agg(admission_no) from fin.payer where org_id = o); end if;
  if (select count(*) from fin.payer where org_id = o) <> 4 then raise exception 'FAIL payer count'; end if;
  if exists (select 1 from fin.payer where org_id = o and (campus_school_id <> s1 or source_product <> 'campustwin')) then raise exception 'FAIL campus ids'; end if;
  if (select class_key || '/' || section || '/' || campus_class_id || '/' || academic_year_id from fin.payer where id = p1) <> 'QA 5/A/' || c5 || '/' || y2 then
    raise exception 'FAIL current class of the elder: %', (select to_jsonb(p) from fin.payer p where id = p1);
  end if;
  if (select count(*) from fin.payer_enrolment where payer_id = p1) <> 2 then raise exception 'FAIL enrolments of the elder'; end if;
  if (select sibling_rank from fin.payer where id = p2) <> 2 or (select sibling_rank from fin.payer where id = p1) <> 1 then raise exception 'FAIL sibling ranks'; end if;
  if not (select staff_ward from fin.payer where id = p3) or (select staff_ward from fin.payer where id = p1) then raise exception 'FAIL staff ward'; end if;
  if (select guardian_name || ' ' || phone from fin.payer where id = p1) <> 'QA Parent 9000000861' then raise exception 'FAIL guardian contact'; end if;
  if (select party_id from core.link_fin_party where org_id = o and source_ref = 'student:' || st1) is distinct from (select party_id from fin.payer where id = p1) then
    raise exception 'FAIL the payer does not share the link party';
  end if;
  -- the same students again: nothing changes
  select array_agg(id) into ids from public.student where school_id = s1;
  j := fin._payer_sync(o, s1, ids);
  if (j ->> 'added')::int <> 0 or (j ->> 'updated')::int <> 0 or (select count(*) from fin.payer where org_id = o) <> 4 then raise exception 'FAIL second sync changed things: %', j; end if;
  if (select count(*) from fin.payer_enrolment where org_id = o) <> 5 then raise exception 'FAIL enrolments after the second sync'; end if;
  -- Sync now from Finance
  perform pg_temp.as_user(acct);
  j := fin.payer_sync_campus(o, s1, 0, 500);
  if not (j ->> 'done')::boolean or (j ->> 'added')::int <> 0 then raise exception 'FAIL sync now: %', j; end if;
  j := fin.fee_campus_catalog(o);
  if jsonb_array_length(j) <> 1 or jsonb_array_length(j -> 0 -> 'years') <> 3 or jsonb_array_length(j -> 0 -> 'classes') < 2 then raise exception 'FAIL catalog: %', j; end if;
  -- admission numbers per campus: a payer typed in Finance may reuse one, but only once
  perform fin.add_payers(o, jsonb_build_array(jsonb_build_object('admission_no', 'QA862-1', 'name', 'QA Typed')));
  r := pg_temp.try(format('select fin.add_payers(%L, %L::jsonb)', o, '[{"admission_no": "QA862-1", "name": "QA Typed Again"}]'));
  if r not like '%already exist%' then raise exception 'FAIL duplicate typed admission number: %', r; end if;
  r := pg_temp.try(format('select fin.payer_update(%L, %s, %L::jsonb)', o, p1, '{"name": "Renamed"}'));
  if r not like '%comes from CampusTwin%' then raise exception 'FAIL campus payer renamed in Finance: %', r; end if;
  delete from fin.payer where org_id = o and campus_student_id is null;

  -- ===================================================================================== year plan and structures
  insert into fin.fee_head (org_id, name, kind, is_tuition) values (o, 'QA Tuition', 'fee', true) returning id into h_t;
  insert into fin.fee_head (org_id, name, kind) values (o, 'QA Admission', 'fee') returning id into h_a;
  insert into fin.fee_head (org_id, name, kind) values (o, 'QA Charge', 'charge') returning id into h_c;
  n := fin.fee_year_plan_set(o, s1, y2, jsonb_build_array(
    jsonb_build_object('no', 1, 'label', 'Term 1', 'due_date', fin.today() - 100, 'percent', 40),
    jsonb_build_object('no', 2, 'label', 'Term 2', 'due_date', fin.today() - 20, 'percent', 30),
    jsonb_build_object('no', 3, 'label', 'Term 3', 'due_date', fin.today() + 60, 'percent', 30)));
  n := fin.fee_structures_add(o, s1, y2, array[c5, c6]);
  if n <> 2 then raise exception 'FAIL structures made: %', n; end if;
  if fin.fee_structures_add(o, s1, y2, array[c5]) <> 0 then raise exception 'FAIL a class got two structures'; end if;
  select id into sc5 from fin.fee_structure where org_id = o and campus_class_id = c5 and academic_year_id = y2;
  select id into sc6 from fin.fee_structure where org_id = o and campus_class_id = c6 and academic_year_id = y2;
  if (select fy from fin.fee_structure where id = sc5) <> v_fy or (select count(*) from fin.fee_instalment where structure_id = sc5) <> 3
     or (select sum(percent) from fin.fee_instalment where structure_id = sc6) <> 100 then raise exception 'FAIL plan not copied to the structures'; end if;
  r := pg_temp.try(format('insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values (%L, %s, 9, ''X'', current_date, 1)', o, sc5));
  if r not like '%follows the instalment plan%' then raise exception 'FAIL direct instalment edit on a plan structure: %', r; end if;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o, sc5, h_t, 30000, true), (o, sc5, h_a, 5000, false), (o, sc6, h_t, 36000, true);
  -- rules (finance head work: the owner)
  perform pg_temp.as_user(own);
  insert into fin.concession_rule (org_id, name, kind, pct, approval_needed, auto_rule) values (o, 'QA Sibling', 'sibling', 10, false, 'sibling') returning id into r_sib;
  insert into fin.concession_rule (org_id, name, kind, per_year, head_ids, approval_needed, auto_rule) values (o, 'QA Staff ward', 'staff_ward', 6000, array[h_t], false, 'staff_ward') returning id into r_sw;
  insert into fin.concession_rule (org_id, name, kind, per_year, head_ids, approval_needed) values (o, 'QA Merit', 'merit', 3000, array[h_t, h_t], false) returning id into r_merit;
  if (select head_ids from fin.concession_rule where id = r_merit) <> array[h_t] then raise exception 'FAIL head list not tidied'; end if;
  r := pg_temp.try(format('insert into fin.concession_rule (org_id, name, pct, flat, head_id) values (%L, ''QA Bad'', 5, 100, %s)', o, h_t));
  if r not like '%concession_rule_value_one%' then raise exception 'FAIL two values on a rule: %', r; end if;
  perform pg_temp.as_user(acct);
  if fin.assign_concession(o, p4, r_merit, 'merit') is not null then raise exception 'FAIL merit not given'; end if;
  -- demand runs: class 5 three instalments, class 6 the first
  b := fin.generate_demands(o, sc5, 1::smallint);
  b := fin.generate_demands(o, sc5, 2::smallint);
  b := fin.generate_demands(o, sc5, 3::smallint);
  b := fin.generate_demands(o, sc6, 1::smallint);
  if (select count(distinct payer_id) from fin.fee_demand where structure_id = sc5) <> 3 or exists (select 1 from fin.fee_demand where structure_id = sc5 and payer_id = p4)
     or (select count(*) from fin.fee_demand where structure_id = sc6) <> 1 then raise exception 'FAIL demands do not follow enrolment'; end if;
  if not exists (select 1 from fin.payer_concession where payer_id = p2 and rule_id = r_sib and is_auto and status = 'approved')
     or not exists (select 1 from fin.payer_concession where payer_id = p3 and rule_id = r_sw and is_auto)
     or exists (select 1 from fin.payer_concession where payer_id = p1) then raise exception 'FAIL automatic concessions given'; end if;
  if (select concession from fin.fee_demand where payer_id = p2 and structure_id = sc5 and instalment_no = 1) <> 1700 then
    raise exception 'FAIL sibling 10%% of tuition and admission: %', (select concession from fin.fee_demand where payer_id = p2 and structure_id = sc5 and instalment_no = 1);
  end if;
  if (select concession from fin.fee_demand where payer_id = p3 and structure_id = sc5 and instalment_no = 1) <> 2400
     or (select sum(concession) from fin.fee_demand where payer_id = p3 and structure_id = sc5) <> 6000
     or exists (select 1 from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.payer_id = p3 and l.head_id = h_a and l.concession > 0) then
    raise exception 'FAIL staff ward 6,000 a year on tuition: %', (select jsonb_agg(jsonb_build_array(instalment_no, concession)) from fin.fee_demand where payer_id = p3);
  end if;
  if (select concession from fin.fee_demand where payer_id = p4 and structure_id = sc6) <> 1200 then raise exception 'FAIL merit per year on class 6: %', (select jsonb_agg(jsonb_build_array(instalment_no, gross, concession)) from fin.fee_demand where payer_id = p4); end if;
  if (select sum(gross) from fin.fee_demand where payer_id = p1 and structure_id = sc5) <> 35000 then raise exception 'FAIL the year does not add up'; end if;
  if exists (select 1 from fin.fee_demand where org_id = o and voucher_id is not null) or exists (select 1 from fin.voucher where org_id = o) then raise exception 'FAIL Basic posted'; end if;
  -- the share of a billed instalment cannot change; its due date can
  r := pg_temp.try(format('select fin.fee_year_plan_set(%L, %s, %s, %L::jsonb)', o, s1, y2,
         jsonb_build_array(jsonb_build_object('no', 1, 'label', 'Term 1', 'due_date', fin.today() - 100, 'percent', 50),
                           jsonb_build_object('no', 2, 'label', 'Term 2', 'due_date', fin.today() - 20, 'percent', 20),
                           jsonb_build_object('no', 3, 'label', 'Term 3', 'due_date', fin.today() + 60, 'percent', 30))));
  if r not like '%already billed%' then raise exception 'FAIL billed share changed: %', r; end if;
  n := fin.fee_year_plan_set(o, s1, y2, jsonb_build_array(
    jsonb_build_object('no', 1, 'label', 'Term 1', 'due_date', fin.today() - 100, 'percent', 40),
    jsonb_build_object('no', 2, 'label', 'Term 2', 'due_date', fin.today() - 20, 'percent', 30),
    jsonb_build_object('no', 3, 'label', 'Term three', 'due_date', fin.today() + 60, 'percent', 30)));
  if (select label from fin.fee_instalment where structure_id = sc6 and no = 3) <> 'Term three' then raise exception 'FAIL plan change not copied'; end if;

  -- auto concessions end with the rule and come back; one the office ended never comes back
  perform pg_temp.su();
  update fin.payer set sibling_rank = 1 where id = p2;
  perform fin._fee_auto_concessions(o, array[p2]);
  if (select status from fin.payer_concession where payer_id = p2 and rule_id = r_sib) <> 'ended' then raise exception 'FAIL auto concession not ended'; end if;
  update fin.payer set sibling_rank = 2 where id = p2;
  perform fin._fee_auto_concessions(o, array[p2]);
  if (select status from fin.payer_concession where payer_id = p2 and rule_id = r_sib) <> 'approved' then raise exception 'FAIL auto concession not back'; end if;
  perform pg_temp.as_user(acct);
  perform fin.end_concession((select id from fin.payer_concession where payer_id = p2 and rule_id = r_sib));
  perform fin._fee_auto_concessions(o, array[p2]);
  if (select status from fin.payer_concession where payer_id = p2 and rule_id = r_sib) <> 'ended' then raise exception 'FAIL office-ended concession given again'; end if;

  -- ===================================================================================== joiners
  perform pg_temp.su();
  insert into public.student (school_id, admission_no, full_name, status) values (s1, 'QA862-5', 'QA Joiner', 'active') returning id into st5;
  insert into public.student (school_id, admission_no, full_name, status) values (s1, 'QA862-6', 'QA Late', 'active') returning id into st6;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (s1, st5, y2, sa, 'active'), (s1, st6, y2, sb, 'active');
  n := pg_temp.pump(acc);
  select id into p5 from fin.payer where org_id = o and campus_student_id = st5;
  select id into p6 from fin.payer where org_id = o and campus_student_id = st6;
  if p5 is null or p6 is null then raise exception 'FAIL joiners not synced'; end if;
  perform pg_temp.as_user(acct);
  j := fin.fee_bill_joiner(o, p5, fin.today() - 15, 'prorata', 15);
  if (j ->> 'billed')::int <> 3 then raise exception 'FAIL joiner billed: %', j; end if;
  if (select gross from fin.fee_demand where payer_id = p5 and instalment_no = 1) <> 5000 then raise exception 'FAIL joiner one-time heads (instalment over)'; end if;
  if (select gross from fin.fee_demand where payer_id = p5 and instalment_no = 2) <> 8437.50 or (select due_date from fin.fee_demand where payer_id = p5 and instalment_no = 2) <> fin.today() then
    raise exception 'FAIL joiner pro-rata: %', (select jsonb_agg(jsonb_build_array(instalment_no, gross, due_date)) from fin.fee_demand where payer_id = p5);
  end if;
  if (select gross from fin.fee_demand where payer_id = p5 and instalment_no = 3) <> 9000 then raise exception 'FAIL joiner later instalment'; end if;
  -- a bulk run leaves out what was over before the joining day, and bills the rest
  perform pg_temp.su();
  update fin.payer set joined_on = fin.today() - 15 where id = p6;
  perform pg_temp.as_user(acct);
  b := fin.generate_demands(o, sc5, 1::smallint);
  if exists (select 1 from fin.fee_demand where payer_id = p6) then raise exception 'FAIL bulk run billed an over instalment to a joiner'; end if;
  b := fin.generate_demands(o, sc5, 3::smallint);
  if not exists (select 1 from fin.fee_demand where payer_id = p6 and instalment_no = 3) or exists (select 1 from fin.fee_demand where payer_id = p5 and instalment_no = 3 and batch_id = b) then
    raise exception 'FAIL bulk run after a joiner';
  end if;

  -- ===================================================================================== next year: copy forward, promotion
  j := fin.fee_year_copy(o, s1, y2, y3, 10, 100);
  if (j ->> 'structures')::int <> 2 or (j ->> 'plan_instalments')::int <> 3 then raise exception 'FAIL copy forward: %', j; end if;
  select id into sc5n from fin.fee_structure where org_id = o and campus_class_id = c5 and academic_year_id = y3;
  select id into sc6n from fin.fee_structure where org_id = o and campus_class_id = c6 and academic_year_id = y3;
  if (select amount from fin.fee_structure_line where structure_id = sc5n and head_id = h_t) <> 33000 or (select amount from fin.fee_structure_line where structure_id = sc5n and head_id = h_a) <> 5500
     or (select amount from fin.fee_structure_line where structure_id = sc6n and head_id = h_t) <> 39600 then raise exception 'FAIL uplift and rounding'; end if;
  if (select fy from fin.fee_structure where id = sc6n) <> v_next
     or (select due_date from fin.fee_instalment where structure_id = sc6n and no = 1) <> fin.today() - 100 + ((v_start + interval '1 year')::date - v_start) then
    raise exception 'FAIL copied plan dates';
  end if;
  if (fin.fee_year_copy(o, s1, y2, y3, 10, 100) ->> 'structures')::int <> 0 then raise exception 'FAIL copy forward twice'; end if;
  perform pg_temp.su();
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (s1, st3, y3, s6, 'active');
  n := pg_temp.pump(acc);
  if (select count(*) from fin.payer_enrolment where payer_id = p3) <> 2 or (select campus_class_id from fin.payer where id = p3) <> c5 then
    raise exception 'FAIL promotion: next year enrolment, this year class kept';
  end if;
  perform pg_temp.as_user(acct);
  b := fin.generate_demands(o, sc6n, 1::smallint);
  if (select array_agg(payer_id) from fin.fee_demand where batch_id = b) <> array[p3] then raise exception 'FAIL next year run billed: %', (select array_agg(payer_id) from fin.fee_demand where batch_id = b); end if;

  -- ===================================================================================== leaving, contacts
  perform pg_temp.su();
  update public.guardian set phone = '9000000999' where id = g2;
  update public.student set status = 'transferred', left_on = fin.today() where id = st1;
  n := pg_temp.pump(acc);
  if (select phone from fin.payer where id = p3) <> '9000000999' then raise exception 'FAIL guardian phone not synced'; end if;
  if (select status from fin.payer where id = p1) <> 'left' then raise exception 'FAIL leaver not marked left'; end if;
  if (select status from fin.fee_demand where payer_id = p1 and structure_id = sc5 and instalment_no = 3) <> 'cancelled'
     or (select status from fin.fee_demand where payer_id = p1 and structure_id = sc5 and instalment_no = 2) <> 'open' then
    raise exception 'FAIL leaver demands: %', (select jsonb_agg(jsonb_build_array(instalment_no, status)) from fin.fee_demand where payer_id = p1);
  end if;

  -- ===================================================================================== loan, tuition, reports
  perform pg_temp.as_user(cash);
  r := pg_temp.try(format('select fin.collect_fee_loan(%L, %s, 1000, '''', ''EL-1'')', o, p2));
  if r not like '%lender%' then raise exception 'FAIL loan without lender: %', r; end if;
  r := pg_temp.try(format('select fin.collect_fee(%L, %s, 1000, ''loan'')', o, p2));
  if r not like '%loan number%' then raise exception 'FAIL loan without number: %', r; end if;
  update public.school set institution_type = 'college' where id = s1;   -- 0863: education loans are for colleges and universities only
  rc := fin.collect_fee_loan(o, p2, 1000, 'QA State Bank', 'EL-1');
  if (select mode || '|' || lender || '|' || loan_no || '|' || reference from fin.fee_receipt where id = rc) <> 'loan|QA State Bank|EL-1|EL-1'
     or (select voucher_id from fin.fee_receipt where id = rc) is not null then raise exception 'FAIL loan receipt'; end if;
  update public.school set institution_type = 'school' where id = s1;
  perform fin.collect_fee(o, p3, 14600, 'cash');
  select paid, tuition into x, x2 from fin.fee_tuition_paid(o, p3, v_fy);
  if x <> 14600 or x2 <> 9600 then raise exception 'FAIL tuition paid % of %', x2, x; end if;
  j := fin.fee_tuition_certificate(o, p3, v_fy);
  if (j ->> 'tuition')::numeric <> 9600 or jsonb_array_length(j -> 'heads') <> 1 then raise exception 'FAIL tuition certificate: %', j; end if;
  perform pg_temp.as_user(acct);
  select sum(outstanding) into x from fin.fee_campus_classes(o, s1, y2, 'class');
  select sum(l.balance) into x2 from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id and d.status <> 'cancelled'
    join fin.fee_structure s on s.id = d.structure_id where s.academic_year_id = y2 and d.org_id = o;
  if x is distinct from x2 then raise exception 'FAIL class report outstanding % vs %', x, x2; end if;
  if (select count(*) from fin.fee_campus_classes(o, s1, y2, 'class')) <> 2 or (select payers from fin.fee_campus_classes(o, s1, y2, 'class') where class_id = c6) <> 1
     or (select sum(defaulters) from fin.fee_campus_classes(o, s1, y2, 'section')) < 1 then raise exception 'FAIL class report rows'; end if;
  r := pg_temp.try(format('select * from fin.fee_defaulter_counts(%s)', s1));
  if r not like '%head or management%' then raise exception 'FAIL principal counts open to a Finance login: %', r; end if;
  perform pg_temp.su();
  if (select sum(students) from fin.fee_defaulter_counts(s1)) <> (select count(*) from fin.payer where org_id = o and status = 'active') then raise exception 'FAIL principal counts'; end if;
  -- the import columns
  select id into d1 from fin.fee_demand where payer_id = p2 order by id limit 1;
  select id into d2 from fin.fee_demand where payer_id = p3 order by id limit 1;
  update fin.fee_demand set ct_bill_id = -862 where id = d1;
  r := pg_temp.try(format('update fin.fee_demand set ct_bill_id = -862 where id = %s', d2));
  if r not like '%fee_demand_ct_bill%' then raise exception 'FAIL ct_bill_id not unique: %', r; end if;
  insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (o, s1, 'invoice', -862, d1);

  -- ===================================================================================== a school with paid Finance books
  select id into v_std from core.plan where product_code = 'finance' and code = 'fin_standard';
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0862 Books', 'sample-qa-0862-books', true) returning id into s2;
  select org_id into o2 from public.school where id = s2;
  acc2 := core.account_of_org(o2);
  insert into core.subscription (org_id, product_code, plan_id, status) values (o2, 'finance', v_std, 'active');
  insert into core.link_setting (account_id, link_key, enabled) values (acc2, 'campustwin_finance_payers', true)
  on conflict (account_id, link_key) do update set enabled = true;
  insert into core.membership (org_id, user_id, role, status) values (o2, ownB, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o2, acB, 'accountant'), (o2, caB, 'cashier');
  perform pg_temp.as_user(ownB);
  perform fin.setup(o2, '29', null);
  perform fin.fee_setup(o2);
  if not fin.books_on(o2) then raise exception 'FAIL books school has no books'; end if;
  perform pg_temp.su();
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s2, v_fy, v_start, (v_start + interval '1 year')::date - 1, true) returning id into yb;
  insert into public.class (school_id, name, level, stage) values (s2, 'QB 1', 93, 'foundational') returning id into cb;
  insert into public.section (school_id, class_id, name) values (s2, cb, 'A') returning id into secb;
  insert into public.student (school_id, admission_no, full_name, status) values (s2, 'QB862-1', 'QB One', 'active') returning id into sb1;
  insert into public.student (school_id, admission_no, full_name, status) values (s2, 'QB862-2', 'QB Two', 'active') returning id into sb2;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (s2, sb1, yb, secb, 'active'), (s2, sb2, yb, secb, 'active');
  n := pg_temp.pump(acc2);
  select id into pb1 from fin.payer where org_id = o2 and campus_student_id = sb1;
  select id into pb2 from fin.payer where org_id = o2 and campus_student_id = sb2;
  if pb1 is null or pb2 is null then raise exception 'FAIL books school payers'; end if;
  perform pg_temp.as_user(acB);
  insert into fin.fee_head (org_id, name, kind, account_id, is_tuition) values (o2, 'QB Tuition', 'fee', (select id from fin.account where org_id = o2 and code = '4100'), true) returning id into hb;
  n := fin.fee_year_plan_set(o2, s2, yb, jsonb_build_array(
    jsonb_build_object('no', 1, 'label', 'Half 1', 'due_date', fin.today() - 10, 'percent', 50),
    jsonb_build_object('no', 2, 'label', 'Half 2', 'due_date', fin.today() + 30, 'percent', 50)));
  perform fin.fee_structures_add(o2, s2, yb, array[cb]);
  select id into stb from fin.fee_structure where org_id = o2 and campus_class_id = cb;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o2, stb, hb, 12000, true);
  perform pg_temp.as_user(ownB);
  insert into fin.concession_rule (org_id, name, kind, per_year, head_ids, approval_needed) values (o2, 'QB Merit', 'merit', 2000, array[hb], false) returning id into rb;
  perform pg_temp.as_user(acB);
  perform fin.assign_concession(o2, pb1, rb, null);
  b := fin.generate_demands(o2, stb, 1::smallint);
  b := fin.generate_demands(o2, stb, 2::smallint);
  if (select sum(concession) from fin.fee_demand where payer_id = pb1) <> 2000 then raise exception 'FAIL books per-year concession'; end if;
  if exists (select 1 from fin.fee_demand where org_id = o2 and net > 0 and voucher_id is null) then raise exception 'FAIL books demands not posted'; end if;
  perform pg_temp.as_user(caB);
  update public.school set institution_type = 'college' where id = s2;   -- 0863: education loans are for colleges and universities only
  rc := fin.collect_fee_loan(o2, pb2, 3000, 'QB Bank', 'EL-9');
  update public.school set institution_type = 'school' where id = s2;
  if (select voucher_id from fin.fee_receipt where id = rc) is null then raise exception 'FAIL books loan receipt has no voucher'; end if;
  perform pg_temp.su();
  update public.student set status = 'transferred', left_on = fin.today() where id = sb1;
  n := pg_temp.pump(acc2);
  if (select status from fin.payer where id = pb1) <> 'left' or (select status from fin.fee_demand where payer_id = pb1 and instalment_no = 2) <> 'cancelled' then
    raise exception 'FAIL books leaver: %', (select left_reason from fin.payer where id = pb1);
  end if;
  perform pg_temp.as_user(acB);
  select difference into x from fin.fee_receivable_check(o2);
  if x <> 0 then raise exception 'FAIL books receivable differs from the fee books by %', x; end if;
  if exists (select 1 from fin.gl_entry where org_id = o2 group by voucher_id having sum(debit) <> sum(credit)) then raise exception 'FAIL books unbalanced entry'; end if;
  perform pg_temp.su();
  raise notice 'test-0862 passed';
end $$;
