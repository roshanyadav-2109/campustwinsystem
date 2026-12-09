-- Self-test for 0895 (campus as a reporting dimension in Finance). Rolled-back dry run; raises on failure. Builds its own data.
-- One set of books keeps two campuses: a fee demand run for students of campus 1, campus 2 and none posts one journal per campus
-- with the campus on each; a receipt carries its student's campus; a money-link posting carries the event's campus; the reports
-- split income by campus; the backfill rebuilds every campus after they are wiped.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;

do $t$
declare
  f uuid := gen_random_uuid(); own uuid := gen_random_uuid(); ac uuid := gen_random_uuid(); ca uuid := gen_random_uuid();
  s1 bigint; s2 bigint; o1 uuid; o2 uuid; a1 uuid; a2 uuid; inc bigint; h bigint; st bigint; b bigint; p1 bigint; p2 bigint; p3 bigint;
  rc bigint; v bigint; n int; n2 int; x numeric; j jsonb; v_fy text;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0895-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, ac, ca]) with ordinality t(u, i);
  insert into public.school (name, slug, is_sample) values ('QA 895 Campus One', 'qa-895-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA 895 Campus Two', 'qa-895-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  a1 := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  insert into core.organisation (id, name, account_id) values (f, 'Sample - QA 0895 Books', a1);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, own, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f, ac, 'accountant'), (f, ca, 'cashier');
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
  update fin.payer set campus_school_id = s1, campus_student_id = -8951 where id = p1;
  update fin.payer set campus_school_id = s2, campus_student_id = -8952 where id = p2;

  -- 1. a new demand run: one journal per campus, each carrying its campus
  b := fin.generate_demands(f, st, 1::smallint);
  select count(distinct voucher_id) into n from fin.fee_demand where batch_id = b;
  if n <> 3 then raise exception 'FAIL 0895: demand run made % journals, expected 3 (one per campus)', n; end if;
  if (select vc.school_id from fin.fee_demand d join fin.voucher_campus vc on vc.voucher_id = d.voucher_id where d.payer_id = p1) is distinct from s1
     or (select vc.school_id from fin.fee_demand d join fin.voucher_campus vc on vc.voucher_id = d.voucher_id where d.payer_id = p2) is distinct from s2
     or exists (select 1 from fin.fee_demand d join fin.voucher_campus vc on vc.voucher_id = d.voucher_id where d.payer_id = p3) then
    raise exception 'FAIL 0895: demand campuses %', (select jsonb_agg(jsonb_build_array(d.payer_id, vc.school_id)) from fin.fee_demand d left join fin.voucher_campus vc on vc.voucher_id = d.voucher_id where d.batch_id = b);
  end if;

  -- 2. a receipt carries its student's campus
  perform pg_temp.as_user(ca);
  rc := fin.collect_fee(f, p1, 600, 'cash');
  if (select vc.school_id from fin.fee_receipt r join fin.voucher_campus vc on vc.voucher_id = r.voucher_id where r.id = rc) is distinct from s1 then
    raise exception 'FAIL 0895: receipt campus';
  end if;

  -- 3. a money-link posting carries the campus of its event (journal made by hand, recorded as a link would)
  perform pg_temp.as_user(own);
  insert into fin.voucher (org_id, kind, date, narration) values (f, 'journal', fin.today(), 'QA 0895 link') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values
    (f, v, 1, (select id from fin.account where org_id = f and code = '1121'), 250, 0), (f, v, 2, inc, 0, 250);
  perform set_config('fin.system', '1', true); perform fin.post_voucher(v); perform set_config('fin.system', '', true);
  if exists (select 1 from fin.voucher_campus where voucher_id = v) then raise exception 'FAIL 0895: campus guessed for a voucher with none'; end if;
  insert into core.link_fin_voucher (account_id, org_id, link_key, source_product, source_kind, source_id, part, school_id, voucher_id, kind, amount, doc_date, state)
  values (a1, f, 'campustwin_finance_fees', 'campustwin', 'fee_invoice', 'qa-895', 'inv:1', s2, v, 'journal', 250, fin.today(), 'posted');
  if (select school_id from fin.voucher_campus where voucher_id = v) is distinct from s2 then raise exception 'FAIL 0895: link campus'; end if;

  -- 4. the reports
  select income into x from fin.rpt_campus_summary(f, fin.today() - 30, fin.today()) where school_id = s1;
  if x is distinct from 1000::numeric then raise exception 'FAIL 0895: campus 1 income %', x; end if;
  select income into x from fin.rpt_campus_summary(f, fin.today() - 30, fin.today()) where school_id = s2;
  if x is distinct from 1250::numeric then raise exception 'FAIL 0895: campus 2 income %', x; end if;
  select income into x from fin.rpt_campus_summary(f, fin.today() - 30, fin.today()) where school_id is null;
  if x is distinct from 1000::numeric then raise exception 'FAIL 0895: no-campus income %', x; end if;
  select amount into x from fin.rpt_pnl_campus(f, fin.today() - 30, fin.today(), s2) where account_id = inc;
  if x is distinct from 1250::numeric then raise exception 'FAIL 0895: campus profit and loss %', x; end if;
  select amount into x from fin.rpt_pnl_campus(f, fin.today() - 30, fin.today(), 0) where account_id = inc;
  if x is distinct from 1000::numeric then raise exception 'FAIL 0895: no-campus profit and loss %', x; end if;
  select sum(credit) into x from fin.rpt_ledger_campus(f, fin.today() - 30, fin.today(), s1, inc) where row_type = 'entry';
  if x is distinct from 1000::numeric then raise exception 'FAIL 0895: campus ledger %', x; end if;
  select count(*) into n from fin.campus_options(f) where id in (s1, s2);
  if n <> 2 then raise exception 'FAIL 0895: campus options %', n; end if;
  select amount into x from fin.fee_collection(f, fin.today() - 30, fin.today(), 'campus') where bucket = 'QA 895 Campus One';
  if x is distinct from 600::numeric then raise exception 'FAIL 0895: collection by campus %', x; end if;
  perform set_config('request.jwt.claims', '{}', true);
  if exists (select 1 from fin.rpt_campus_summary(f, fin.today() - 30, fin.today())) then raise exception 'FAIL 0895: report open to strangers'; end if;

  -- 5. the backfill rebuilds what was there
  select jsonb_agg(jsonb_build_array(voucher_id, school_id) order by voucher_id) into j from fin.voucher_campus where org_id = f;
  delete from fin.voucher_campus where org_id = f;
  n := fin._voucher_campus_backfill(f);
  if n <> jsonb_array_length(j) or (select jsonb_agg(jsonb_build_array(voucher_id, school_id) order by voucher_id) from fin.voucher_campus where org_id = f) is distinct from j then
    raise exception 'FAIL 0895: backfill % rows, before % after %', n, j, (select jsonb_agg(jsonb_build_array(voucher_id, school_id) order by voucher_id) from fin.voucher_campus where org_id = f);
  end if;
  -- the ledger itself was not touched
  if exists (select 1 from fin.gl_entry where org_id = f group by voucher_id having sum(debit) <> sum(credit)) then raise exception 'FAIL 0895: unbalanced'; end if;
  raise notice 'test-0895 passed (% campus vouchers)', jsonb_array_length(j);
end $t$;
