-- Self-test for 0846 (scholarships in Eternity Finance, student side in CampusTwin). Rolled-back dry run; raises on failure.
-- Builds its own data (no sample data needed): three Finance organisations
--   f1  books on, linked to CampusTwin campus s1 (same institution account): campus students apply from CampusTwin and land here
--   f2  books on, standalone: students are fin.payer rows with fee demands
--   f3  Finance Basic: no accounting set up; everything but the ledger entries must still work
-- and checks the whole flow, the refusals, who sees what, that campuses without books are offered nothing, and isolation.
create function pg_temp.claims(p_uid uuid) returns text language sql as $$
  select jsonb_build_object('sub', p_uid, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text $$;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', pg_temp.claims(p_uid), true); perform set_config('request.headers', '{}', true); perform set_config('role', 'postgres', true); end $$;
-- the same, but under the table-level rules (what the browser's own connection sees)
create function pg_temp.rls(p_uid uuid) returns void language plpgsql as $$
begin perform pg_temp.act(p_uid); perform set_config('role', 'authenticated', true); end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
-- runs a statement; returns 'ok' or the error text
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  s1 bigint; s2 bigint; st1 bigint; st1b bigint; st2 bigint; a1 uuid; f1 uuid := gen_random_uuid(); f2 uuid := gen_random_uuid(); f3 uuid := gen_random_uuid(); a3 uuid;
  o1 uuid := gen_random_uuid(); ac1 uuid := gen_random_uuid(); ap1 uuid := gen_random_uuid(); vw1 uuid := gen_random_uuid(); ca1 uuid := gen_random_uuid();
  o2 uuid := gen_random_uuid(); ac2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid();
  us1 uuid := gen_random_uuid(); us1b uuid := gen_random_uuid(); us2 uuid := gen_random_uuid();
  y1 bigint; y2 bigint; inv bigint; inv_other bigint; h bigint;
  sp bigint; sch bigint; sch_draft bigint; sch_late bigint; sch_fund bigint; app1 bigint; app2 bigint; app3 bigint; g bigint; r text; n int; j jsonb; x numeric;
  bank1 bigint; conc1 bigint; recv2 bigint; inc2 bigint; hd2 bigint; stc2 bigint; p1 bigint; p2 bigint; dm bigint; sch2 bigint; app_p bigint; pty2 bigint;
  sch3 bigint; app_b bigint; p3 bigint; v_before int; b1 numeric; b2 numeric;
begin
  -- 0874 switched Basic auto-provisioning on (a new campus would get its own Basic org and route); this test builds its own
  -- Finance orgs, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0846-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[o1, ac1, ap1, vw1, ca1, o2, ac2, o3, us1, us1b, us2]) with ordinality t(u, i);

  -- ---- a campus s1 with a Finance organisation f1 in the same institution account; a second campus s2 with no Finance books
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0846 One', 'sample-qa-0846-one', true) returning id into s1;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0846 Two', 'sample-qa-0846-two', true) returning id into s2;
  a1 := core.account_of_school(s1);
  if a1 is null or a1 = core.account_of_school(s2) then raise exception 'FAIL: the two campuses must be in two accounts'; end if;
  insert into core.subscription (org_id, product_code, status)
  select sc.org_id, 'campustwin', 'active' from public.school sc where sc.id in (s1, s2)
     and not exists (select 1 from core.subscription x where x.org_id = sc.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f1, 'QA 0846 Books One', a1);
  insert into core.organisation (id, name) values (f2, 'QA 0846 Books Two'), (f3, 'QA 0846 Basic');
  insert into core.subscription (org_id, product_code, status) values (f1, 'finance', 'active'), (f2, 'finance', 'active'), (f3, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f1, o1, 'owner', 'active'), (f2, o2, 'owner', 'active'), (f3, o3, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f1, ac1, 'accountant'), (f1, ap1, 'approver'), (f1, vw1, 'viewer'), (f1, ca1, 'cashier'), (f2, ac2, 'accountant');
  perform pg_temp.act(o1); perform fin.setup(f1, '29', null); perform fin.fee_setup(f1);
  perform pg_temp.act(o2); perform fin.setup(f2, '29', null); perform fin.fee_setup(f2);
  perform pg_temp.su();
  if not fin.scholarship_books_on(f1) or not fin.scholarship_books_on(f2) or fin.scholarship_books_on(f3) then raise exception 'FAIL: books_on (f1, f2 on, Basic f3 off)'; end if;
  if fin._scholarship_org_for_school(s1) is distinct from f1 then raise exception 'FAIL: campus s1 not routed to f1: %', fin._scholarship_org_for_school(s1); end if;
  if fin._scholarship_org_for_school(s2) is not null then raise exception 'FAIL: campus s2 has no books but was routed'; end if;

  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QA 0846', current_date - 100, current_date + 250, true) returning id into y1;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s2, 'QA 0846', current_date - 100, current_date + 250, true) returning id into y2;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-846-1', 'QA Scholar One') returning id into st1;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-846-2', 'QA Scholar Two') returning id into st1b;
  insert into public.student (school_id, admission_no, full_name) values (s2, 'QA-846-3', 'QA Other School') returning id into st2;
  insert into public.profile (id, role, full_name, school_id, student_id) values (us1, 'student', 'QA Scholar One', s1, st1), (us1b, 'student', 'QA Scholar Two', s1, st1b), (us2, 'student', 'QA Other School', s2, st2);
  -- a CampusTwin fee bill of 10,000 for student one, and one of the other campus
  insert into fees.fee_head (school_id, name) values (s1, 'QA Tuition 0846') returning id into h;
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st1, y1, 'QA Term 1', 0, current_date + 30) returning id into inv;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, inv, h, 10000, 'charge');
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s2, st2, y2, 'QA Other', 500, current_date + 30) returning id into inv_other;
  select id into bank1 from fin.account where org_id = f1 and code = '1121';
  select concession_account into conc1 from fin.fee_settings where org_id = f1;

  -- ===================================================================================== f1: set-up (Finance Head only for schemes)
  perform pg_temp.act(ac1);
  r := pg_temp.try(format($q$select fin.scholarship_scheme_save(%L, '{"name":"QA X","kind":"merit","amount":10}')$q$, f1));
  if r not like '%Finance Head%' then raise exception 'FAIL accountant set up a scheme: %', r; end if;
  sp := fin.scholarship_sponsor_save(f1, jsonb_build_object('name', 'QA Trust', 'kind', 'trust'));   -- an accountant may keep sponsors
  perform pg_temp.act(o1);
  sch := fin.scholarship_scheme_save(f1, jsonb_build_object('name', 'QA Merit Award', 'kind', 'merit', 'sponsor_id', sp, 'fy', '2026-27', 'amount_kind', 'amount', 'amount', 3000,
         'seats', 1, 'fund_total', 5000, 'eligibility', 'Top of class', 'docs_required', jsonb_build_array('Mark sheet', 'Income certificate')));
  sch_draft := fin.scholarship_scheme_save(f1, jsonb_build_object('name', 'QA Draft Aid', 'kind', 'need', 'amount_kind', 'percent', 'amount', 25));
  sch_late := fin.scholarship_scheme_save(f1, jsonb_build_object('name', 'QA Late Aid', 'kind', 'sports', 'amount', 1000, 'opens_on', (current_date - 10)::text, 'closes_on', (current_date - 5)::text));
  sch_fund := fin.scholarship_scheme_save(f1, jsonb_build_object('name', 'QA Fund Aid', 'kind', 'sponsor', 'sponsor_id', sp, 'amount', 1500, 'fund_total', 1000));
  perform fin.scholarship_scheme_status(f1, sch, 'open'); perform fin.scholarship_scheme_status(f1, sch_late, 'open'); perform fin.scholarship_scheme_status(f1, sch_fund, 'open');
  r := pg_temp.try(format($q$select fin.scholarship_scheme_save(%L, '{"name":"QA Merit Award","kind":"merit","amount":10,"fy":"2026-27"}')$q$, f1));
  if r not like '%already exists%' then raise exception 'FAIL duplicate scheme name allowed: %', r; end if;
  r := pg_temp.try(format($q$select fin.scholarship_scheme_save(%L, '{"name":"QA Bad Percent","kind":"need","amount_kind":"percent","amount":150}')$q$, f1));
  if r not like '%at most 100%' then raise exception 'FAIL percent over 100: %', r; end if;
  r := pg_temp.try(format($q$select fin.scholarship_scheme_save(%L, '{"name":"QA Bad Dates","kind":"need","amount":5,"opens_on":"2026-05-10","closes_on":"2026-05-01"}')$q$, f1));
  if r not like '%dates%' then raise exception 'FAIL dates: %', r; end if;
  perform pg_temp.act(vw1);
  r := pg_temp.try(format($q$select fin.scholarship_sponsor_save(%L, '{"name":"QA Viewer Sponsor"}')$q$, f1));
  if r not like '%cannot%' then raise exception 'FAIL viewer changed a sponsor: %', r; end if;

  -- ===================================================================================== CampusTwin side: the student of a linked campus
  perform pg_temp.act(us1);
  j := public.scholarship_open(st1);
  if not (j ->> 'offered')::boolean or jsonb_array_length(j -> 'schemes') <> 2 then raise exception 'FAIL open list (merit + fund; not draft, not outside window): %', j; end if;
  r := pg_temp.try(format('select public.scholarship_open(%s)', st1b));
  if r not like '%could not be found%' then raise exception 'FAIL student read another student: %', r; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch_draft, st1));
  if r not like '%not open%' then raise exception 'FAIL applied to a draft scheme: %', r; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch_late, st1));
  if r not like '%open from%' then raise exception 'FAIL applied outside the window: %', r; end if;
  app1 := public.scholarship_apply(sch, st1, 'I topped the class', 'Mark sheet ready');
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch, st1));
  if r not like '%already exists%' then raise exception 'FAIL second application: %', r; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch, st1b));
  if r not like '%only for yourself%' then raise exception 'FAIL applied for another student: %', r; end if;
  perform pg_temp.act(us1b); app2 := public.scholarship_apply(sch, st1b);
  perform pg_temp.act(us1); app3 := public.scholarship_apply(sch_fund, st1);
  -- landed in f1, with the student's own details, tied to the campus
  perform pg_temp.su();
  if (select org_id from fin.scholarship_application where id = app1) <> f1 or (select campus_student_id from fin.scholarship_application where id = app1) <> st1
     or (select applicant_name from fin.scholarship_application where id = app1) <> 'QA Scholar One' or (select payer_id from fin.scholarship_application where id = app1) is not null
     or not (select by_family from fin.scholarship_application where id = app1) then raise exception 'FAIL application did not land in f1 correctly'; end if;
  -- the other campus (no Finance books) is offered nothing and cannot apply
  perform pg_temp.act(us2);
  j := public.scholarship_open(st2);
  if (j ->> 'offered')::boolean then raise exception 'FAIL campus without books was offered scholarships: %', j; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch, st2));
  if r not like '%not offered%' then raise exception 'FAIL applied from a campus without books: %', r; end if;
  if (public.scholarship_my(st2) ->> 'offered')::boolean then raise exception 'FAIL my() offered'; end if;

  -- ===================================================================================== f1: who sees what (table rules)
  perform pg_temp.rls(vw1); select count(*) into n from fin.scholarship_application where org_id = f1;
  if n <> 3 then raise exception 'FAIL viewer sees % applications', n; end if;
  perform pg_temp.rls(ca1); select count(*) into n from fin.scholarship_application;
  if n <> 0 then raise exception 'FAIL cashier sees % applications', n; end if;
  perform pg_temp.rls(o2); select count(*) into n from fin.scholarship_application;
  select count(*) into g from fin.scholarship_scheme where org_id = f1;
  if n <> 0 or g <> 0 then raise exception 'FAIL another organisation sees f1 (% apps, % schemes)', n, g; end if;
  perform pg_temp.rls(us1); select count(*) into n from fin.scholarship_application;
  if n <> 0 then raise exception 'FAIL a student reads Finance tables directly (% rows)', n; end if;
  perform pg_temp.rls(vw1);
  r := pg_temp.try(format('insert into fin.scholarship_sponsor (org_id, name) values (%L, ''QA direct'')', f1));
  if r not like '%permission denied%' then raise exception 'FAIL direct write allowed: %', r; end if;
  perform pg_temp.su();

  -- ===================================================================================== f1: decisions (approver or head; seats; fund)
  perform pg_temp.act(ac1);
  r := pg_temp.try(format($q$select fin.scholarship_decide(%L, %s, 'approved', null, 3000)$q$, f1, app1));
  if r not like '%Approver or the Finance Head%' then raise exception 'FAIL accountant decided: %', r; end if;
  perform pg_temp.act(ap1);
  perform fin.scholarship_decide(f1, app1, 'shortlisted', null, null, true);
  r := pg_temp.try(format($q$select fin.scholarship_decide(%L, %s, 'approved')$q$, f1, app1));
  if r not like '%amount awarded%' then raise exception 'FAIL approved without an amount: %', r; end if;
  perform fin.scholarship_decide(f1, app1, 'approved', null, 3000);
  r := pg_temp.try(format($q$select fin.scholarship_decide(%L, %s, 'approved', null, 100)$q$, f1, app2));
  if r not like '%seats%' then raise exception 'FAIL seats: %', r; end if;
  r := pg_temp.try(format($q$select fin.scholarship_decide(%L, %s, 'rejected')$q$, f1, app2));
  if r not like '%why it is rejected%' then raise exception 'FAIL rejected without a reason: %', r; end if;
  perform fin.scholarship_decide(f1, app2, 'rejected', 'Marks below the cut-off');
  r := pg_temp.try(format($q$select fin.scholarship_decide(%L, %s, 'approved', null, 100)$q$, f1, app2));
  if r not like '%already been decided%' then raise exception 'FAIL decided twice: %', r; end if;
  r := pg_temp.try(format($q$select fin.scholarship_decide(%L, %s, 'approved', null, 1500)$q$, f1, app3));
  if r not like '%fund of%' then raise exception 'FAIL fund: %', r; end if;
  perform fin.scholarship_decide(f1, app3, 'approved', null, 800);
  perform pg_temp.act(us1b);   -- the family cannot withdraw a decided application, nor another family's
  r := pg_temp.try(format('select public.scholarship_withdraw(%s)', app1));
  if r not like '%could not be found%' then raise exception 'FAIL withdrew another family''s application: %', r; end if;
  perform pg_temp.act(us1);
  j := public.scholarship_my(st1);
  if jsonb_array_length(j -> 'applications') <> 2 or (select count(*) from jsonb_array_elements(j -> 'applications') e where e ->> 'status' = 'approved' and (e ->> 'awarded')::numeric in (3000, 800)) <> 2 then
    raise exception 'FAIL my(): %', j;
  end if;
  perform pg_temp.act(us1b);
  if (select e ->> 'reason' from jsonb_array_elements(public.scholarship_my(st1b) -> 'applications') e) <> 'Marks below the cut-off' then raise exception 'FAIL rejection reason not shown to the student'; end if;

  -- ===================================================================================== f1: pay out (credit on the CampusTwin bill, then by bank with a ledger entry)
  perform pg_temp.act(ac1);
  j := fin.scholarship_open_bills(f1, app1);
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'id')::bigint <> inv or (j -> 0 ->> 'kind') <> 'campus' then raise exception 'FAIL open bills: %', j; end if;
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''fee_credit'', 5000, %s)', f1, app1, inv));
  if r not like '%left to pay out%' then raise exception 'FAIL paid out more than the award: %', r; end if;
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''fee_credit'', 100, %s)', f1, app1, inv_other));
  if r not like '%open fee bill of this student%' then raise exception 'FAIL credited another campus''s bill: %', r; end if;
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''fee_credit'', 100, %s)', f1, app2, inv));
  if r not like '%approved scholarship%' then raise exception 'FAIL paid a rejected application: %', r; end if;
  perform pg_temp.act(ca1);
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''fee_credit'', 100, %s)', f1, app1, inv));
  if r not like '%cannot pay out%' then raise exception 'FAIL cashier paid out: %', r; end if;
  perform pg_temp.act(ac1);
  j := fin.scholarship_disburse(f1, app1, 'fee_credit', 2000, inv);
  if not (j ->> 'done')::boolean then raise exception 'FAIL credit: %', j; end if;
  if not exists (select 1 from fees.fee_invoice_line where invoice_id = inv and kind = 'concession' and amount = 2000 and label = 'Scholarship: QA Merit Award') then raise exception 'FAIL concession line missing on the CampusTwin bill'; end if;
  -- by bank: reference, date and (books on) the account are needed; the books get Dr concessions / Cr bank
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''paid_out'', 1000, null, %s, null, current_date)', f1, app1, bank1));
  if r not like '%reference%' then raise exception 'FAIL paid out without a reference: %', r; end if;
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''paid_out'', 1000, null, null, ''UTR1'', current_date)', f1, app1));
  if r not like '%bank or cash account%' then raise exception 'FAIL paid out without an account while the books are on: %', r; end if;
  r := pg_temp.try(format($q$select fin.scholarship_disburse(%L, %s, 'paid_out', 1000, null, %s, 'UTR1', current_date + 3)$q$, f1, app1, bank1));
  if r not like '%not in the future%' then raise exception 'FAIL future date: %', r; end if;
  select coalesce(sum(debit - credit), 0) into b1 from fin.gl_entry where org_id = f1 and account_id = conc1;
  j := fin.scholarship_disburse(f1, app1, 'paid_out', 1000, null, bank1, 'UTR1', current_date, 'First term');
  if not (j ->> 'done')::boolean then raise exception 'FAIL bank payout: %', j; end if;
  select coalesce(sum(debit - credit), 0) into b2 from fin.gl_entry where org_id = f1 and account_id = conc1;
  if b2 - b1 <> 1000 then raise exception 'FAIL the books: concessions moved by % (want 1000)', b2 - b1; end if;
  if (select voucher_id from fin.scholarship_disbursement where id = (j ->> 'id')::bigint) is null then raise exception 'FAIL payout not tied to its voucher'; end if;
  r := pg_temp.try(format($q$select fin.scholarship_disburse(%L, %s, 'paid_out', 1, null, %s, 'UTR2', current_date)$q$, f1, app1, bank1));
  if r not like '%left to pay out%' then raise exception 'FAIL paid out after the award was used up: %', r; end if;
  perform pg_temp.act(us1);
  j := public.scholarship_my(st1);
  if (select (e ->> 'paid')::numeric from jsonb_array_elements(j -> 'applications') e where (e ->> 'id')::bigint = app1) <> 3000
     or (select jsonb_array_length(e -> 'payments') from jsonb_array_elements(j -> 'applications') e where (e ->> 'id')::bigint = app1) <> 2
     or not exists (select 1 from jsonb_array_elements(j -> 'applications') e, jsonb_array_elements(e -> 'payments') p where p ->> 'bill' = 'QA Term 1') then
    raise exception 'FAIL the student does not see the payments: %', j;
  end if;

  -- ===================================================================================== f1: staff enter an application for a campus student; people search; government portal
  perform pg_temp.act(ac1);
  j := fin.scholarship_find_people(f1, 'QA Scholar');
  if (select count(*) from jsonb_array_elements(j) e where e ->> 'source' = 'campus') <> 2 or exists (select 1 from jsonb_array_elements(j) e where (e ->> 'name') = 'QA Other School') then raise exception 'FAIL people search: %', j; end if;
  r := pg_temp.try(format($q$select fin.scholarship_enter(%L, %s, jsonb_build_object('campus_student_id', %s))$q$, f1, sch, st2));
  if r not like '%Choose the student%' then raise exception 'FAIL entered another campus''s student: %', r; end if;
  g := fin.scholarship_govt_save(f1, jsonb_build_object('campus_student_id', st1, 'portal', 'NSP', 'scheme_name', 'Post matric', 'portal_app_id', 'NSP-846-1', 'fy', '2026-27'));
  r := pg_temp.try(format($q$select fin.scholarship_govt_save(%L, jsonb_build_object('id', %s, 'portal', 'NSP', 'status', 'credited', 'sanctioned', 5000))$q$, f1, g));
  if r not like '%date%' then raise exception 'FAIL credited without a date: %', r; end if;
  r := pg_temp.try(format($q$select fin.scholarship_govt_save(%L, jsonb_build_object('campus_student_id', %s, 'portal', 'NSP', 'portal_app_id', 'NSP-846-1'))$q$, f1, st1b));
  if r not like '%already recorded%' then raise exception 'FAIL duplicate portal id: %', r; end if;
  perform fin.scholarship_govt_save(f1, jsonb_build_object('id', g, 'portal', 'NSP', 'scheme_name', 'Post matric', 'portal_app_id', 'NSP-846-1', 'fy', '2026-27',
         'status', 'sanctioned', 'sanctioned', 5000));
  if jsonb_array_length((select trail from fin.scholarship_govt where id = g)) <> 2 then raise exception 'FAIL portal trail'; end if;
  perform pg_temp.act(us1);
  j := public.scholarship_my(st1);
  if jsonb_array_length(j -> 'govt') <> 1 or j -> 'govt' -> 0 ->> 'status' <> 'sanctioned' then raise exception 'FAIL student does not see the portal status: %', j; end if;
  perform pg_temp.act(us1b);
  if jsonb_array_length(public.scholarship_my(st1b) -> 'govt') <> 0 then raise exception 'FAIL portal record seen by another student'; end if;

  -- ===================================================================================== f2: standalone, books on: payers, demands, a credit on the demand
  perform pg_temp.act(o2);
  select id into recv2 from fin.account where org_id = f2 and code = '1130';
  select id into inc2 from fin.account where org_id = f2 and code = '4100';
  insert into fin.fee_head (org_id, name, kind, account_id) values (f2, 'Tuition', 'fee', inc2) returning id into hd2;
  insert into fin.fee_structure (org_id, name, fy, class_key) values (f2, 'Class 5', '2026-27', '5') returning id into stc2;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (f2, stc2, hd2, 5000, true);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values (f2, stc2, 1, 'Term 1', current_date + 20, 100);
  perform fin.add_payers(f2, jsonb_build_array(jsonb_build_object('admission_no', 'Q1', 'name', 'QA Payer One', 'class_key', '5'), jsonb_build_object('admission_no', 'Q2', 'name', 'QA Payer Two', 'class_key', '5')));
  select id into p1 from fin.payer where org_id = f2 and admission_no = 'Q1';
  select id into p2 from fin.payer where org_id = f2 and admission_no = 'Q2';
  perform fin.generate_demands(f2, stc2, 1::smallint, current_date, null, true);
  select id into dm from fin.fee_demand where org_id = f2 and payer_id = p1;
  sch2 := fin.scholarship_scheme_save(f2, jsonb_build_object('name', 'QA Standalone Aid', 'kind', 'need', 'amount', 2000));
  perform fin.scholarship_scheme_status(f2, sch2, 'open');
  perform pg_temp.act(ac2);
  r := pg_temp.try(format($q$select fin.scholarship_enter(%L, %s, jsonb_build_object('campus_student_id', %s))$q$, f2, sch2, st1));
  if r not like '%Choose the student%' then raise exception 'FAIL f2 took a CampusTwin student of f1: %', r; end if;
  app_p := fin.scholarship_enter(f2, sch2, jsonb_build_object('payer_id', p1), 'Needs help');
  r := pg_temp.try(format($q$select fin.scholarship_enter(%L, %s, jsonb_build_object('payer_id', %s))$q$, f2, sch2, p1));
  if r not like '%already exists%' then raise exception 'FAIL payer applied twice: %', r; end if;
  perform pg_temp.act(o1);
  r := pg_temp.try(format($q$select fin.scholarship_decide(%L, %s, 'approved', null, 2000)$q$, f2, app_p));
  if r not like '%Approver or the Finance Head%' then raise exception 'FAIL f1 head decided in f2: %', r; end if;
  perform pg_temp.act(o2);
  perform fin.scholarship_decide(f2, app_p, 'approved', null, 2000);
  perform pg_temp.act(ac2);
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''fee_credit'', 2000, %s)', f2, app_p, dm + 99999));
  if r not like '%open fee demand%' then raise exception 'FAIL credited a demand that is not the payer''s: %', r; end if;
  select coalesce(sum(debit - credit), 0) into b1 from fin.gl_entry g join fin.payer pp on pp.party_id = g.party_id where g.org_id = f2 and g.account_id = recv2 and pp.id = p1;
  j := fin.scholarship_disburse(f2, app_p, 'fee_credit', 2000, dm);
  select coalesce(sum(debit - credit), 0) into b2 from fin.gl_entry g join fin.payer pp on pp.party_id = g.party_id where g.org_id = f2 and g.account_id = recv2 and pp.id = p1;
  if b1 - b2 <> 2000 then raise exception 'FAIL payer ledger moved by % (want -2000)', b2 - b1; end if;
  if (select waived from fin.fee_demand where id = dm) <> 2000 or (select net - paid from fin.fee_demand where id = dm) <> 3000 then raise exception 'FAIL the demand after the credit'; end if;
  if not exists (select 1 from fin.fee_adjustment where org_id = f2 and demand_id = dm and kind = 'waiver' and reason = 'Scholarship: QA Standalone Aid' and voucher_id is not null) then raise exception 'FAIL waiver record'; end if;
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''fee_credit'', 1, %s)', f2, app_p, dm));
  if r not like '%left to pay out%' then raise exception 'FAIL award used up: %', r; end if;
  -- f2's people never see f1's students, and a payer has no CampusTwin side
  if jsonb_array_length(fin.scholarship_find_people(f2, 'QA Scholar')) <> 0 then raise exception 'FAIL f2 search found f1 students'; end if;

  -- ===================================================================================== f3: Finance Basic (no books): everything works, no ledger entry
  perform pg_temp.act(o3);
  perform fin.add_payers(f3, jsonb_build_array(jsonb_build_object('admission_no', 'B1', 'name', 'QA Basic One')));
  select id into p3 from fin.payer where org_id = f3 and admission_no = 'B1';
  sch3 := fin.scholarship_scheme_save(f3, jsonb_build_object('name', 'QA Basic Aid', 'kind', 'merit', 'amount', 1500, 'seats', 2));
  perform fin.scholarship_scheme_status(f3, sch3, 'open');
  app_b := fin.scholarship_enter(f3, sch3, jsonb_build_object('payer_id', p3));
  perform fin.scholarship_decide(f3, app_b, 'approved', null, 1500);
  r := pg_temp.try(format('select fin.scholarship_disburse(%L, %s, ''fee_credit'', 500, 1)', f3, app_b));
  if r not like '%open fee demand%' then raise exception 'FAIL Basic credit with no demand: %', r; end if;
  select count(*) into v_before from fin.voucher where org_id = f3;
  j := fin.scholarship_disburse(f3, app_b, 'paid_out', 1500, null, null, 'UTR-B1', current_date);
  if not (j ->> 'done')::boolean then raise exception 'FAIL Basic payout: %', j; end if;
  if (select count(*) from fin.voucher where org_id = f3) <> v_before or exists (select 1 from fin.gl_entry where org_id = f3) then raise exception 'FAIL Basic made ledger entries'; end if;
  if (select voucher_id from fin.scholarship_disbursement where org_id = f3) is not null then raise exception 'FAIL Basic payout has a voucher'; end if;
  g := fin.scholarship_govt_save(f3, jsonb_build_object('payer_id', p3, 'portal', 'State portal', 'portal_app_id', 'ST-1'));
  if g is null then raise exception 'FAIL Basic government record'; end if;

  -- ===================================================================================== the trail: every change was logged by Finance's audit trail
  perform pg_temp.su();
  if not exists (select 1 from fin.audit_event where org_id = f1 and entity = 'scholarship_application') then raise exception 'FAIL audit trail has no scholarship rows'; end if;
  -- a plan that has ended makes the tables read only, as every Finance table
  update core.subscription set status = 'cancelled' where org_id = f3 and product_code = 'finance';
  perform pg_temp.act(o3);
  r := pg_temp.try(format($q$select fin.scholarship_sponsor_save(%L, '{"name":"QA Late Sponsor"}')$q$, f3));
  if r = 'ok' then raise exception 'FAIL a read-only organisation changed a sponsor'; end if;
  perform pg_temp.su();
  raise notice 'test-0846: all checks passed';
end $$;
