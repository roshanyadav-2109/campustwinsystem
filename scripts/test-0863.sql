-- Self-test for 0863 (Operations fee hooks, fee letters, opening dues, refund policy, sponsor shares as scholarships, nightly fines,
-- nightly family resync, edition limits). Rolled-back dry run; raises on failure. Builds its own data:
--   A Finance Basic COLLEGE (books off):
--   * transport (annual) and hostel (monthly) amounts arrive from Operations through the link handler; a demand run refuses until the
--     heads are chosen, then splits them over the instalments (the year adds up exactly; months counted once); missed shares are billed
--     once by fin.fee_bill_extras; a mess charge is billed once per source, cancelled, and an unknown student is refused
--   * the automatic sibling rule is refused (schools only); education loans are allowed
--   * a fee letter: one waiting request per payer, the preview totals, the number FL-YYYY-0001, frozen; CampusTwin's functions refuse a
--     person who does not own the student
--   * opening dues: added once per payer, unknown admission numbers reported
--   * the refund policy and quote (50% slab)
--   * a sponsor share as a scholarship: the student's part, too large refused, received records a fee receipt, a rejected one stops
--     counting against the award
--   * nightly fines (on by default for Basic) bill once; the nightly resync puts a wrong sibling order back
--   A SCHOOL with paid Finance books: sibling rule allowed, loans / letters / refund policy refused; extras, a mess charge and its
--   cancellation, opening dues, a sponsor receipt and fines (off until switched on) all post, and the ledger agrees with the fee books.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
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
-- one Operations event delivered to Finance (the dispatcher's work)
create function pg_temp.ops(a uuid, s bigint, k text, p jsonb) returns jsonb language plpgsql as $$
declare e core.link_event;
begin
  perform pg_temp.su();
  e.account_id := a; e.school_id := s; e.kind := k; e.payload := p; e.source_product := 'ops';
  return fin.link_ops_fee(e);
end $$;
create function pg_temp.ops_try(a uuid, s bigint, k text, p jsonb) returns text language plpgsql as $$
begin perform pg_temp.ops(a, s, k, p); return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  v_fy text := fin.fy(fin.today()); v_start date := fin.fy_start(fin.fy(fin.today()));
  s1 bigint; o uuid; acc uuid; y1 bigint; c1 bigint; sa bigint; st1 bigint; st2 bigint; g1 bigint; p1 bigint; p2 bigint;
  own uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); cash uuid := gen_random_uuid();
  h_t bigint; h_tr bigint; h_ho bigint; h_me bigint; h_fi bigint; sc bigint; b bigint; n int; j jsonb; r text; x numeric; ids bigint[];
  d1 bigint; d2 bigint; lt bigint; spn bigint; sh bigint; sh2 bigint; rc bigint; app bigint; fr bigint;
  -- books school
  s2 bigint; o2 uuid; acc2 uuid; yb bigint; cb bigint; secb bigint; sb1 bigint; sb2 bigint; pb1 bigint; pb2 bigint; hb bigint; hbt bigint; hbm bigint; hbf bigint; stb bigint;
  ownB uuid := gen_random_uuid(); acB uuid := gen_random_uuid(); caB uuid := gen_random_uuid(); v_std uuid;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0863-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, acct, cash, ownB, acB, caB]) with ordinality t(u, i);

  -- ===================================================================================== a Finance Basic college
  update core.fin_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample, institution_type) values ('Sample - QA 0863', 'sample-qa-0863', true, 'college') returning id into s1;
  update core.fin_basic_config set auto_provision = false where id;
  select org_id into o from public.school where id = s1;
  acc := core.account_of_org(o);
  if not core.fin_is_basic(o) then raise exception 'FAIL the college got no Finance Basic'; end if;
  if not exists (select 1 from core.link_setting where account_id = acc and link_key = 'ops_finance_fees' and enabled) then raise exception 'FAIL the Operations link is not on for Basic'; end if;
  if (select count(*) from core.link_handler where link_key = 'ops_finance_fees' and handler_name = 'link_ops_fee') <> 3 then raise exception 'FAIL handlers not registered'; end if;
  insert into core.membership (org_id, user_id, role, status) values (o, own, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o, acct, 'accountant'), (o, cash, 'cashier');
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values
    (s1, v_fy, v_start, (v_start + interval '1 year')::date - 1, true) returning id into y1;
  insert into public.class (school_id, name, level, stage) values (s1, 'QC BA 1', 94, 'middle') returning id into c1;
  insert into public.section (school_id, class_id, name) values (s1, c1, 'A') returning id into sa;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QC863-1', 'QC Elder', '2004-01-01', 'active') returning id into st1;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QC863-2', 'QC Younger', '2006-01-01', 'active') returning id into st2;
  insert into public.guardian (school_id, full_name, phone, email) values (s1, 'QC Parent', '9000000863', 'parent@qa-0863.test') returning id into g1;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (s1, g1, st1, true), (s1, g1, st2, true);
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values
    (s1, st1, y1, sa, 1, 'active'), (s1, st2, y1, sa, 2, 'active');
  n := pg_temp.pump(acc);
  select id into p1 from fin.payer where org_id = o and campus_student_id = st1;
  select id into p2 from fin.payer where org_id = o and campus_student_id = st2;
  if p1 is null or p2 is null then raise exception 'FAIL payers not made'; end if;

  -- editions: the college refuses the automatic sibling rule
  perform pg_temp.as_user(own);
  r := pg_temp.try(format('insert into fin.concession_rule (org_id, name, kind, pct, approval_needed, auto_rule) values (%L, ''QC Sibling'', ''sibling'', 10, false, ''sibling'')', o));
  if r not like '%for schools%' then raise exception 'FAIL sibling rule on a college: %', r; end if;
  if not (fin.fee_edition(o) ->> 'higher_ed')::boolean or (fin.fee_edition(o) ->> 'school')::boolean then raise exception 'FAIL fee_edition: %', fin.fee_edition(o); end if;

  -- heads, the year plan (two semesters) and the structure
  perform pg_temp.as_user(acct);
  insert into fin.fee_head (org_id, name, kind, is_tuition) values (o, 'QC Tuition', 'fee', true) returning id into h_t;
  insert into fin.fee_head (org_id, name, kind) values (o, 'QC Transport', 'charge') returning id into h_tr;
  insert into fin.fee_head (org_id, name, kind) values (o, 'QC Hostel', 'fee') returning id into h_ho;
  insert into fin.fee_head (org_id, name, kind) values (o, 'QC Mess', 'charge') returning id into h_me;
  insert into fin.fee_head (org_id, name, kind) values (o, 'QC Late fee', 'fine') returning id into h_fi;
  n := fin.fee_year_plan_set(o, s1, y1, jsonb_build_array(
    jsonb_build_object('no', 1, 'label', 'Odd semester', 'due_date', v_start, 'percent', 50),
    jsonb_build_object('no', 2, 'label', 'Even semester', 'due_date', (v_start + interval '6 months')::date, 'percent', 50)));
  perform fin.fee_structures_add(o, s1, y1, array[c1]);
  select id into sc from fin.fee_structure where org_id = o and campus_class_id = c1;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o, sc, h_t, 60000, true);

  -- ===================================================================================== G5 Operations hooks
  j := pg_temp.ops(acc, s1, 'ops.fee_extra', jsonb_build_object('student_id', st1, 'source', 'ops.transport:R1', 'label', 'Route 1', 'period', 'annual',
                   'amount', 12000, 'from', v_start));
  if (j ->> 'extra') is null then raise exception 'FAIL transport extra: %', j; end if;
  j := pg_temp.ops(acc, s1, 'ops.fee_extra', jsonb_build_object('student_id', st1, 'source', 'ops.hostel:H1', 'label', 'Hostel 1', 'period', 'monthly',
                   'amount', 3000, 'from', (v_start + interval '2 months')::date));
  -- the same event again changes nothing
  j := pg_temp.ops(acc, s1, 'ops.fee_extra', jsonb_build_object('student_id', st1, 'source', 'ops.hostel:H1', 'label', 'Hostel 1', 'period', 'monthly',
                   'amount', 3000, 'from', (v_start + interval '2 months')::date));
  if (select count(*) from fin.payer_extra where payer_id = p1) <> 2 then raise exception 'FAIL extras twice'; end if;
  perform pg_temp.as_user(acct);
  r := pg_temp.try(format('select fin.generate_demands(%L, %s, 1::smallint)', o, sc));
  if r not like '%fee head for transport%' and r not like '%fee head for hostel%' then raise exception 'FAIL run without the extras heads: %', r; end if;
  r := pg_temp.try(format('select fin.fee_ops_head_set(%L, ''transport'', %s)', o, h_fi));
  if r not like '%untaxed fee or other-charge head%' then raise exception 'FAIL fine head as transport head: %', r; end if;
  perform fin.fee_ops_head_set(o, 'transport', h_tr);
  perform fin.fee_ops_head_set(o, 'hostel', h_ho);
  perform fin.fee_ops_head_set(o, 'mess', h_me);
  b := fin.generate_demands(o, sc, 1::smallint);
  b := fin.generate_demands(o, sc, 2::smallint);
  select id into d1 from fin.fee_demand where payer_id = p1 and structure_id = sc and instalment_no = 1;
  select id into d2 from fin.fee_demand where payer_id = p1 and structure_id = sc and instalment_no = 2;
  -- semester 1: tuition 30,000 + transport 6,000 + hostel June to September 4 x 3,000; semester 2: + transport 6,000 + hostel 6 months
  if (select gross from fin.fee_demand where id = d1) <> 48000 or (select gross from fin.fee_demand where id = d2) <> 54000 then
    raise exception 'FAIL extras in the runs: % and %', (select gross from fin.fee_demand where id = d1), (select gross from fin.fee_demand where id = d2);
  end if;
  if (select sum(l.gross) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.payer_id = p1 and l.head_id = h_tr) <> 12000 then
    raise exception 'FAIL transport does not add up to the year';
  end if;
  if (select gross from fin.fee_demand where payer_id = p2 and structure_id = sc and instalment_no = 1) <> 30000 then raise exception 'FAIL extras on the wrong payer'; end if;
  if exists (select 1 from fin.voucher where org_id = o) then raise exception 'FAIL Basic posted'; end if;
  -- transport given later to the younger: the shares of the raised semesters are billed once
  j := pg_temp.ops(acc, s1, 'ops.fee_extra', jsonb_build_object('student_id', st2, 'source', 'ops.transport:R2', 'label', 'Route 2', 'period', 'annual',
                   'amount', 10000, 'from', v_start));
  perform pg_temp.as_user(acct);
  j := fin.fee_bill_extras(o, p2);
  if (j ->> 'billed')::int <> 2 or (j ->> 'total')::numeric <> 10000 then raise exception 'FAIL missed extras: %', j; end if;
  j := fin.fee_bill_extras(o, p2);
  if (j ->> 'billed')::int <> 0 then raise exception 'FAIL missed extras billed twice: %', j; end if;
  -- a route change ends the old route the day before
  j := pg_temp.ops(acc, s1, 'ops.fee_extra', jsonb_build_object('student_id', st2, 'source', 'ops.transport:R3', 'label', 'Route 3', 'period', 'annual',
                   'amount', 9000, 'from', (v_start + interval '8 months')::date));
  if (select to_date from fin.payer_extra where payer_id = p2 and source = 'ops.transport:R2') <> (v_start + interval '8 months')::date - 1 then raise exception 'FAIL route change'; end if;
  -- a mess bill: once per source, cancelled while unpaid
  j := pg_temp.ops(acc, s1, 'ops.fee_charge', jsonb_build_object('student_id', st1, 'kind', 'mess', 'amount', 2500, 'label', 'Mess bill', 'source', 'ops.mess_bill:-863'));
  j := pg_temp.ops(acc, s1, 'ops.fee_charge', jsonb_build_object('student_id', st1, 'kind', 'mess', 'amount', 2500, 'label', 'Mess bill', 'source', 'ops.mess_bill:-863'));
  if (select count(*) from fin.fee_demand where org_id = o and source_ref = 'ops.mess_bill:-863') <> 1 then raise exception 'FAIL mess bill twice'; end if;
  j := pg_temp.ops(acc, s1, 'ops.fee_charge_cancel', jsonb_build_object('source', 'ops.mess_bill:-863', 'reason', 'Billed by mistake'));
  if (select status from fin.fee_demand where org_id = o and source_ref = 'ops.mess_bill:-863') <> 'cancelled' then raise exception 'FAIL mess bill cancel: %', j; end if;
  r := pg_temp.ops_try(acc, s1, 'ops.fee_charge', jsonb_build_object('student_id', -1, 'kind', 'mess', 'amount', 10, 'source', 'ops.mess_bill:-1'));
  if r not like '%not a payer%' then raise exception 'FAIL unknown student: %', r; end if;

  -- ===================================================================================== G6 fee letters
  perform pg_temp.as_user(acct);
  lt := fin.fee_letter_add(o, p1, 'education_loan', 'QC State Bank');
  r := pg_temp.try(format('select fin.fee_letter_add(%L, %s, ''visa'')', o, p1));
  if r not like '%already waiting%' then raise exception 'FAIL two waiting letters: %', r; end if;
  j := fin.fee_letter_preview(o, lt);
  -- tuition 60,000 + transport 12,000 + hostel June to March 10 x 3,000
  if (j ->> 'total')::numeric <> 102000 or jsonb_array_length(j -> 'instalments') <> 2 or jsonb_array_length(j -> 'extras') <> 2
     or (j -> 'transport' ->> 'amount')::numeric <> 12000 or (j -> 'student' ->> 'admissionNo') <> 'QC863-1' then raise exception 'FAIL letter content: %', j; end if;
  r := fin.fee_letter_issue(o, lt, 'For the bank');
  if r <> 'FL-' || to_char(fin.today(), 'YYYY') || '-0001' then raise exception 'FAIL letter number %', r; end if;
  if (select content ->> 'letterNo' from fin.fee_letter_request where id = lt) <> r then raise exception 'FAIL content not frozen'; end if;
  r := pg_temp.try(format('select fin.fee_letter_decline(%L, %s, ''too late'')', o, lt));
  if r not like '%already been dealt with%' then raise exception 'FAIL issued letter declined: %', r; end if;
  r := pg_temp.try(format('select public.request_fee_letter(%s, ''visa'')', st1));
  if r not like '%only for yourself%' then raise exception 'FAIL a stranger asked for a letter: %', r; end if;
  r := pg_temp.try(format('select public.my_fee_letters(%s)', st1));
  if r not like '%could not be found%' then raise exception 'FAIL a stranger read letters: %', r; end if;
  -- the family path (what public.request_fee_letter calls once ownership is proved)
  perform pg_temp.su();
  if fin._fee_letter_add(o, p2, 'employer', 'QC Employer', null, null, null, true) is null then raise exception 'FAIL family letter'; end if;

  -- ===================================================================================== G10 opening dues
  perform pg_temp.as_user(acct);
  j := fin.fee_import_opening(o, '[{"admission_no": "QC863-2", "amount": 1500, "label": "Dues of last year"}, {"admission_no": "QC-NOPE", "amount": 10}]'::jsonb);
  if (j ->> 'added')::int <> 1 or jsonb_array_length(j -> 'not_found') <> 1 or (j ->> 'total')::numeric <> 1500 then raise exception 'FAIL opening dues: %', j; end if;
  j := fin.fee_import_opening(o, '[{"admission_no": "QC863-2", "amount": 1500}]'::jsonb);
  if (j ->> 'skipped')::int <> 1 or (j ->> 'added')::int <> 0 then raise exception 'FAIL opening dues twice: %', j; end if;

  -- ===================================================================================== G11 refund policy and quote
  r := pg_temp.try(format('select fin.fee_refund_policy_set(%L, %s, %L, current_date)', o, s1, v_fy));
  if r not like '%finance head or an approver%' then raise exception 'FAIL accountant set the refund policy: %', r; end if;
  perform pg_temp.as_user(own);
  perform fin.fee_refund_policy_set(o, s1, v_fy, fin.today() - 20);
  perform pg_temp.as_user(cash);
  rc := fin.collect_fee(o, p2, 20000, 'cash');
  rc := fin.collect_fee_loan(o, p2, 500, 'QC Bank', 'EL-863');   -- loans are allowed at a college
  perform pg_temp.as_user(acct);
  j := fin.fee_refund_quote(o, p2);
  if (j ->> 'percent')::numeric <> 50 or (j ->> 'paid')::numeric <> 20500 or (j ->> 'refund')::numeric <> 10250 then raise exception 'FAIL refund quote: %', j; end if;

  -- ===================================================================================== G12 sponsor shares are scholarships
  spn := fin.scholarship_sponsor_save(o, '{"name": "QC Trust", "kind": "trust"}'::jsonb);
  sh := fin.scholarship_sponsor_share_quick(o, p1, d2, spn, 4000, 'CL-1');
  if fin.fee_student_part(d2) <> 50000 or fin.fee_sponsor_pending(d2) <> 4000 then raise exception 'FAIL student part %', fin.fee_student_part(d2); end if;
  select application_id into app from fin.scholarship_disbursement where id = sh;
  if (select status || '/' || awarded from fin.scholarship_application where id = app) <> 'approved/4000.00' then raise exception 'FAIL sponsor award'; end if;
  r := pg_temp.try(format('select fin.scholarship_sponsor_share(%L, %s, %s, 60000)', o, app, d2));
  if r not like '%left%' and r not like '%still due%' then raise exception 'FAIL too large a share: %', r; end if;
  perform fin.scholarship_sponsor_status(o, sh, 'claimed', 'CL-1A');
  rc := fin.scholarship_sponsor_status(o, sh, 'received', null, null, 'neft', 'UTR-863');
  if rc is null or (select amount from fin.fee_receipt where id = rc) <> 4000 or (select paid from fin.fee_demand where id = d2) <> 4000
     or (select receipt_id from fin.scholarship_disbursement where id = sh) <> rc then raise exception 'FAIL sponsor received'; end if;
  sh2 := fin.scholarship_sponsor_share_quick(o, p1, d2, spn, 1000);
  if (select awarded from fin.scholarship_application where id = app) <> 5000 then raise exception 'FAIL award raised for a second share'; end if;
  r := pg_temp.try(format('select fin.scholarship_sponsor_status(%L, %s, ''rejected'')', o, sh2));
  if r not like '%Say why%' then raise exception 'FAIL rejected without reason: %', r; end if;
  perform fin.scholarship_sponsor_status(o, sh2, 'rejected', null, 'Not eligible');
  if fin.fee_sponsor_pending(d2) <> 0 then raise exception 'FAIL rejected share still pending'; end if;
  if position('sponsor_status' in pg_get_functiondef('fin.scholarship_disburse(uuid, bigint, text, numeric, bigint, bigint, text, date, text)'::regprocedure)) = 0
     or position('sponsor_status' in pg_get_functiondef('public.scholarship_my(bigint)'::regprocedure)) = 0 then raise exception 'FAIL 0846 not patched'; end if;

  -- ===================================================================================== G14 nightly fines; nightly family resync
  perform pg_temp.as_user(own);
  insert into fin.fine_rule (org_id, name, head_id, mode, amount, grace_days) values (o, 'QC Late', h_fi, 'flat', 100, 0) returning id into fr;
  select count(*) into n from fin.fee_demand d where d.org_id = o and d.kind = 'fee' and d.status = 'open' and d.due_date < fin.today()
     and exists (select 1 from fin.fee_demand_line l join fin.fee_head hh on hh.id = l.head_id where l.demand_id = d.id and l.balance > 0 and hh.kind = 'fee');
  r := pg_temp.try('select fin.assess_fines_all()');
  if r not like '%by themselves%' then raise exception 'FAIL a person ran the nightly fines: %', r; end if;
  perform pg_temp.su();
  j := fin.assess_fines_all(null, o);
  if (select count(*) from fin.fee_demand where org_id = o and kind = 'fine') <> n then raise exception 'FAIL nightly fines % of %: %', (select count(*) from fin.fee_demand where org_id = o and kind = 'fine'), n, j; end if;
  j := fin.assess_fines_all(null, o);
  if (j ->> 'runs')::int <> 0 or (select count(*) from fin.fee_demand where org_id = o and kind = 'fine') <> n then raise exception 'FAIL fines billed twice: %', j; end if;
  update fin.payer set sibling_rank = 1 where id = p2;
  j := fin.payer_resync_family_all(o);
  if (select sibling_rank from fin.payer where id = p2) <> 2 or (j ->> 'payers_changed')::int < 1 then raise exception 'FAIL nightly resync: %', j; end if;

  -- ===================================================================================== a school with paid Finance books
  select id into v_std from core.plan where product_code = 'finance' and code = 'fin_standard';
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0863 Books', 'sample-qa-0863-books', true) returning id into s2;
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
  insert into fin.concession_rule (org_id, name, kind, pct, approval_needed, auto_rule) values (o2, 'QB Sibling', 'sibling', 10, false, 'sibling');
  perform pg_temp.su();
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s2, v_fy, v_start, (v_start + interval '1 year')::date - 1, true) returning id into yb;
  insert into public.class (school_id, name, level, stage) values (s2, 'QB 2', 95, 'foundational') returning id into cb;
  insert into public.section (school_id, class_id, name) values (s2, cb, 'A') returning id into secb;
  insert into public.student (school_id, admission_no, full_name, status) values (s2, 'QB863-1', 'QB One', 'active') returning id into sb1;
  insert into public.student (school_id, admission_no, full_name, status) values (s2, 'QB863-2', 'QB Two', 'active') returning id into sb2;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (s2, sb1, yb, secb, 'active'), (s2, sb2, yb, secb, 'active');
  n := pg_temp.pump(acc2);
  select id into pb1 from fin.payer where org_id = o2 and campus_student_id = sb1;
  select id into pb2 from fin.payer where org_id = o2 and campus_student_id = sb2;
  if pb1 is null or pb2 is null then raise exception 'FAIL books school payers'; end if;
  -- editions: a school refuses loans, letters and the refund policy
  perform pg_temp.as_user(caB);
  r := pg_temp.try(format('select fin.collect_fee(%L, %s, 1000, ''loan'', null, ''EL-1'')', o2, pb1));
  if r not like '%colleges and universities%' then raise exception 'FAIL loan at a school: %', r; end if;
  perform pg_temp.as_user(acB);
  r := pg_temp.try(format('select fin.fee_letter_add(%L, %s, ''visa'')', o2, pb1));
  if r not like '%colleges and universities%' then raise exception 'FAIL letter at a school: %', r; end if;
  perform pg_temp.as_user(ownB);
  r := pg_temp.try(format('select fin.fee_refund_policy_set(%L, %s, %L, current_date)', o2, s2, v_fy));
  if r not like '%colleges and universities%' then raise exception 'FAIL refund policy at a school: %', r; end if;

  perform pg_temp.as_user(acB);
  insert into fin.fee_head (org_id, name, kind, account_id, is_tuition) values (o2, 'QB Tuition', 'fee', (select id from fin.account where org_id = o2 and code = '4100'), true) returning id into hb;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o2, 'QB Transport', 'charge', (select id from fin.account where org_id = o2 and code = '4900')) returning id into hbt;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o2, 'QB Mess', 'charge', (select id from fin.account where org_id = o2 and code = '4900')) returning id into hbm;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o2, 'QB Late fee', 'fine', (select id from fin.account where org_id = o2 and code = '4900')) returning id into hbf;
  perform fin.fee_ops_head_set(o2, 'transport', hbt);
  perform fin.fee_ops_head_set(o2, 'mess', hbm);
  n := fin.fee_year_plan_set(o2, s2, yb, jsonb_build_array(
    jsonb_build_object('no', 1, 'label', 'Half 1', 'due_date', fin.today() - 10, 'percent', 50),
    jsonb_build_object('no', 2, 'label', 'Half 2', 'due_date', fin.today() + 30, 'percent', 50)));
  perform fin.fee_structures_add(o2, s2, yb, array[cb]);
  select id into stb from fin.fee_structure where org_id = o2 and campus_class_id = cb;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o2, stb, hb, 12000, true);
  j := pg_temp.ops(acc2, s2, 'ops.fee_extra', jsonb_build_object('student_id', sb1, 'source', 'ops.transport:B1', 'label', 'Bus 1', 'period', 'annual', 'amount', 8000, 'from', v_start));
  perform pg_temp.as_user(acB);
  b := fin.generate_demands(o2, stb, 1::smallint);
  b := fin.generate_demands(o2, stb, 2::smallint);
  if (select sum(gross) from fin.fee_demand where payer_id = pb1 and structure_id = stb) <> 20000 then raise exception 'FAIL books extras'; end if;
  if exists (select 1 from fin.fee_demand where org_id = o2 and net > 0 and voucher_id is null) then raise exception 'FAIL books demands not posted'; end if;
  j := pg_temp.ops(acc2, s2, 'ops.fee_charge', jsonb_build_object('student_id', sb2, 'kind', 'mess', 'amount', 700, 'label', 'Mess bill', 'source', 'ops.mess_bill:-8631'));
  if (select voucher_id from fin.fee_demand where org_id = o2 and source_ref = 'ops.mess_bill:-8631') is null then raise exception 'FAIL books mess bill not posted: %', j; end if;
  j := pg_temp.ops(acc2, s2, 'ops.fee_charge_cancel', jsonb_build_object('source', 'ops.mess_bill:-8631'));
  if (select status from fin.fee_demand where org_id = o2 and source_ref = 'ops.mess_bill:-8631') <> 'cancelled' then raise exception 'FAIL books mess cancel'; end if;
  perform pg_temp.as_user(acB);
  j := fin.fee_import_opening(o2, '[{"admission_no": "QB863-2", "amount": 900}]'::jsonb);
  if (j ->> 'waiting')::int <> 0 or (select a.code from fin.fee_head h join fin.account a on a.id = h.account_id where h.org_id = o2 and h.name = 'Opening dues') <> '3300' then
    raise exception 'FAIL books opening dues: %', j;
  end if;
  spn := fin.scholarship_sponsor_save(o2, '{"name": "QB Company"}'::jsonb);
  select id into d1 from fin.fee_demand where payer_id = pb1 and structure_id = stb and instalment_no = 1;
  sh := fin.scholarship_sponsor_share_quick(o2, pb1, d1, spn, 2000, 'CB-1');
  rc := fin.scholarship_sponsor_status(o2, sh, 'received', null, null, 'neft', 'UTR-8631');
  if (select voucher_id from fin.fee_receipt where id = rc) is null then raise exception 'FAIL books sponsor receipt not posted'; end if;
  perform pg_temp.as_user(ownB);
  insert into fin.fine_rule (org_id, name, head_id, mode, amount, grace_days) values (o2, 'QB Late', hbf, 'flat', 50, 0);
  perform pg_temp.su();
  j := fin.assess_fines_all(null, o2);
  if (j ->> 'runs')::int <> 0 then raise exception 'FAIL fines ran for paid books without the switch: %', j; end if;
  update fin.fee_settings set fines_nightly = true where org_id = o2;
  j := fin.assess_fines_all(null, o2);
  if (j ->> 'runs')::int <> 1 or not exists (select 1 from fin.fee_demand where org_id = o2 and kind = 'fine' and voucher_id is not null) then raise exception 'FAIL books fines: %', j; end if;
  perform pg_temp.as_user(acB);
  select difference into x from fin.fee_receivable_check(o2);
  if x <> 0 then raise exception 'FAIL books receivable differs from the fee books by %', x; end if;
  if exists (select 1 from fin.gl_entry where org_id = o2 group by voucher_id having sum(debit) <> sum(credit)) then raise exception 'FAIL books unbalanced entry'; end if;
  perform pg_temp.su();
  raise notice 'test-0863 passed';
end $$;
