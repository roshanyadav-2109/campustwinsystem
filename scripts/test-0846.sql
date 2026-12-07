-- Self-test for 0846 (scholarships and sponsorships). Builds two schools of its own (no sample data needed) and checks:
-- the whole flow (sponsor, scheme, apply, shortlist, approve, credit to a fee bill, pay out, government portal record);
-- the refusals (a student deciding, a second application, seats, fund, paying out more than the award, an unopened scheme,
-- a closed window, a bill that is not the student's); who sees what (family, other family, principal, office); and that
-- one school never sees or touches another's rows. Rolled back.
begin;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
-- runs a statement; returns 'ok' or the error text
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  s1 bigint; s2 bigint; y1 bigint; y2 bigint; st1 bigint; st1b bigint; st2 bigint; o1 bigint; o2 bigint; pr1 bigint;
  uo1 uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); up1 uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us1b uuid := gen_random_uuid(); us2 uuid := gen_random_uuid();
  sp bigint; sch bigint; sch2 bigint; sch_draft bigint; app1 bigint; app2 bigint; inv bigint; inv_other bigint; dis bigint; g bigint; r text; n int; v numeric;
begin
  -- two schools, each with a year, students, an office person; school one also a principal
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0846 One', 'sample-qa-0846-one', true) returning id into s1;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0846 Two', 'sample-qa-0846-two', true) returning id into s2;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QA 0846', current_date - 100, current_date + 250, true) returning id into y1;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s2, 'QA 0846', current_date - 100, current_date + 250, true) returning id into y2;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-846-1', 'QA Scholar One') returning id into st1;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-846-2', 'QA Scholar Two') returning id into st1b;
  insert into public.student (school_id, admission_no, full_name) values (s2, 'QA-846-3', 'QA Other School') returning id into st2;
  insert into auth.users (id, email, aud, role) values
    (uo1, 'qa-0846-o1@example.com', 'authenticated', 'authenticated'), (uo2, 'qa-0846-o2@example.com', 'authenticated', 'authenticated'),
    (up1, 'qa-0846-p1@example.com', 'authenticated', 'authenticated'), (us1, 'qa-0846-s1@example.com', 'authenticated', 'authenticated'),
    (us1b, 'qa-0846-s1b@example.com', 'authenticated', 'authenticated'), (us2, 'qa-0846-s2@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Office One', 'qa-0846-o1@example.com', 'office') returning id into o1;
  insert into public.staff (school_id, full_name, email, role) values (s2, 'QA Office Two', 'qa-0846-o2@example.com', 'office') returning id into o2;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Principal One', 'qa-0846-p1@example.com', 'principal') returning id into pr1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uo1, 'staff', 'QA Office One', s1, o1), (uo2, 'staff', 'QA Office Two', s2, o2), (up1, 'staff', 'QA Principal One', s1, pr1);
  insert into public.profile (id, role, full_name, school_id, student_id) values (us1, 'student', 'QA Scholar One', s1, st1), (us1b, 'student', 'QA Scholar Two', s1, st1b), (us2, 'student', 'QA Other School', s2, st2);
  -- two open bills of student one (10000 and 500), and a bill of the other school's student
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st1, y1, 'QA Term 1', 0, current_date + 30) returning id into inv;
  insert into fees.fee_head (school_id, name) values (s1, 'QA Tuition 0846');
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) select s1, inv, h.id, 10000, 'charge' from fees.fee_head h where h.school_id = s1 and h.name = 'QA Tuition 0846';
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s2, st2, y2, 'QA Other', 500, current_date + 30) returning id into inv_other;
  if (select amount from fees.fee_invoice where id = inv) <> 10000 then raise exception 'FAIL setup: the bill is %', (select amount from fees.fee_invoice where id = inv); end if;

  -- ---- the office sets up a sponsor and schemes
  perform pg_temp.act(uo1);
  sp := public.scholarship_sponsor_save(jsonb_build_object('name', 'QA Trust', 'kind', 'trust'));
  sch := public.scholarship_scheme_save(jsonb_build_object('name', 'QA Merit Award', 'kind', 'merit', 'sponsor_id', sp, 'academic_year_id', y1, 'amount_kind', 'amount', 'amount', 3000,
         'seats', 1, 'fund_total', 5000, 'eligibility', 'Top of class', 'docs_required', jsonb_build_array('Mark sheet', 'Income certificate')));
  sch_draft := public.scholarship_scheme_save(jsonb_build_object('name', 'QA Draft Aid', 'kind', 'need', 'amount_kind', 'percent', 'amount', 25));
  sch2 := public.scholarship_scheme_save(jsonb_build_object('name', 'QA Late Aid', 'kind', 'sports', 'amount', 1000, 'opens_on', (current_date - 10)::text, 'closes_on', (current_date - 5)::text));
  perform pg_temp.su(); perform pg_temp.act(uo1);
  perform public.scholarship_scheme_status(sch, 'open'); perform public.scholarship_scheme_status(sch2, 'open');
  r := pg_temp.try(format($q$select public.scholarship_scheme_save('{"name":"QA Merit Award","kind":"merit","amount":10,"academic_year_id":%s}')$q$, y1));
  if r not like '%already exists%' then raise exception 'FAIL duplicate scheme name allowed: %', r; end if;
  r := pg_temp.try($q$select public.scholarship_scheme_save('{"name":"QA Bad Percent","kind":"need","amount_kind":"percent","amount":150}')$q$);
  if r not like '%at most 100%' then raise exception 'FAIL percent over 100 allowed: %', r; end if;
  r := pg_temp.try($q$insert into fees.scholarship_scheme (school_id, name, kind, amount) values (1, 'Direct', 'merit', 1)$q$);
  if r not like '%permission denied%' then raise exception 'FAIL a direct write was allowed: %', r; end if;

  -- ---- a student applies; refusals
  perform pg_temp.su(); perform pg_temp.act(us1);
  select count(*) into n from fees.scholarship_scheme; if n <> 2 then raise exception 'FAIL student sees % schemes (the 2 open ones; the draft is hidden)', n; end if;
  if exists (select 1 from fees.scholarship_scheme where id = sch_draft) then raise exception 'FAIL student sees a draft scheme'; end if;
  if exists (select 1 from fees.scholarship_sponsor) then raise exception 'FAIL student reads the sponsors'; end if;
  app1 := public.scholarship_apply(sch, st1, 'I need help', 'Mark sheet ready');
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch, st1));
  if r not like '%already exists%' then raise exception 'FAIL second application allowed: %', r; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch, st1b));
  if r not like '%only for yourself%' then raise exception 'FAIL applied for another student: %', r; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch_draft, st1));
  if r not like '%not open%' then raise exception 'FAIL applied to a draft scheme: %', r; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch2, st1));
  if r not like '%open from%' then raise exception 'FAIL applied after the window: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'approved', null, 3000)$q$, app1));
  if r not like '%Only the office%' then raise exception 'FAIL a student decided: %', r; end if;
  perform pg_temp.su();
  -- the other student of school one (own login) sees none of it
  perform pg_temp.act(us1b);
  if exists (select 1 from fees.scholarship_application) then raise exception 'FAIL another family sees an application'; end if;
  app2 := public.scholarship_apply(sch, st1b, 'Also need help', null);
  perform pg_temp.su();

  -- ---- the principal reads everything, decides nothing
  perform pg_temp.act(up1);
  select count(*) into n from fees.scholarship_scheme; if n <> 3 then raise exception 'FAIL principal sees % schemes (open, open, draft)', n; end if;
  select count(*) into n from fees.scholarship_application; if n <> 2 then raise exception 'FAIL principal sees % applications', n; end if;
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'shortlisted')$q$, app1));
  if r not like '%Only the office%' then raise exception 'FAIL the principal decided: %', r; end if;
  perform pg_temp.su();

  -- ---- the office decides
  perform pg_temp.act(uo1);
  perform public.scholarship_decide(app1, 'shortlisted', null, null, true);
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'approved', null, null)$q$, app1));
  if r not like '%amount awarded%' then raise exception 'FAIL approved with no amount: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'approved', null, 6000)$q$, app1));
  if r not like '%fund%left%' then raise exception 'FAIL fund limit not enforced: %', r; end if;
  perform public.scholarship_decide(app1, 'approved', null, 3000);
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'approved', null, 100)$q$, app2));
  if r not like '%seats%taken%' then raise exception 'FAIL seat limit not enforced: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'rejected', 'x')$q$, app2));
  if r not like '%Say why%' then raise exception 'FAIL rejected without a reason: %', r; end if;
  perform public.scholarship_decide(app2, 'rejected', 'Seats are full this year');
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'approved', null, 100)$q$, app2));
  if r not like '%already been decided%' then raise exception 'FAIL decided twice: %', r; end if;
  if (select awarded from fees.scholarship_application where id = app1) <> 3000 or not (select docs_verified from fees.scholarship_application where id = app1) then raise exception 'FAIL award or documents not kept'; end if;

  -- ---- paying out
  r := pg_temp.try(format($q$select public.scholarship_disburse(%s, 'fee_credit', 2000, %s)$q$, app2, inv));
  if r not like '%Only an approved%' then raise exception 'FAIL paid a rejected application: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_disburse(%s, 'fee_credit', 2000, %s)$q$, app1, inv_other));
  if r not like '%open bill of this student%' then raise exception 'FAIL credited another student''s bill: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_disburse(%s, 'fee_credit', 4000, %s)$q$, app1, inv));
  if r not like '%left to pay out%' then raise exception 'FAIL paid more than the award: %', r; end if;
  dis := public.scholarship_disburse(app1, 'fee_credit', 2000, inv);
  select amount into v from fees.fee_invoice where id = inv;
  if v <> 8000 then raise exception 'FAIL the bill is % after a 2000 credit (want 8000)', v; end if;
  if not exists (select 1 from fees.fee_invoice_line where invoice_id = inv and kind = 'concession' and label = 'Scholarship: QA Merit Award' and amount = 2000) then raise exception 'FAIL no concession line'; end if;
  r := pg_temp.try(format($q$select public.scholarship_disburse(%s, 'paid_out', 1000, null, 'ab', current_date)$q$, app1));
  if r not like '%bank transfer reference%' then raise exception 'FAIL paid out with no reference: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_disburse(%s, 'paid_out', 1000, null, 'UTR123456', current_date + 3)$q$, app1));
  if r not like '%not in the future%' then raise exception 'FAIL future date: %', r; end if;
  perform public.scholarship_disburse(app1, 'paid_out', 1000, null, 'UTR123456', current_date, 'First instalment');
  r := pg_temp.try(format($q$select public.scholarship_disburse(%s, 'paid_out', 1, null, 'UTR999999', current_date)$q$, app1));
  if r not like '%left to pay out%' then raise exception 'FAIL paid beyond the award: %', r; end if;
  select count(*), sum(amount) into n, v from fees.scholarship_disbursement where student_id = st1; if n <> 2 or v <> 3000 then raise exception 'FAIL history: % rows, %', n, v; end if;

  -- ---- government portal
  g := public.scholarship_govt_save(jsonb_build_object('student_id', st1, 'portal', 'NSP', 'scheme_name', 'Post Matric', 'portal_app_id', 'NSP-QA-0846', 'academic_year_id', y1));
  r := pg_temp.try(format($q$select public.scholarship_govt_save('{"id":%s,"portal":"NSP","portal_app_id":"NSP-QA-0846","status":"sanctioned"}')$q$, g));
  if r not like '%amount sanctioned%' then raise exception 'FAIL sanctioned with no amount: %', r; end if;
  perform public.scholarship_govt_save(jsonb_build_object('id', g, 'portal', 'NSP', 'portal_app_id', 'NSP-QA-0846', 'status', 'verified'));
  perform public.scholarship_govt_save(jsonb_build_object('id', g, 'portal', 'NSP', 'portal_app_id', 'NSP-QA-0846', 'status', 'credited', 'sanctioned', 12000, 'credited_on', current_date::text));
  if (select jsonb_array_length(trail) from fees.scholarship_govt where id = g) <> 3 then raise exception 'FAIL the status trail has % entries', (select jsonb_array_length(trail) from fees.scholarship_govt where id = g); end if;
  r := pg_temp.try(format($q$select public.scholarship_govt_save('{"student_id":%s,"portal":"NSP","portal_app_id":"NSP-QA-0846"}')$q$, st1));
  if r not like '%already recorded%' then raise exception 'FAIL duplicate portal id: %', r; end if;
  perform pg_temp.su();

  -- ---- the family sees its own award and portal record; the other family does not
  perform pg_temp.act(us1);
  select count(*) into n from fees.scholarship_disbursement; if n <> 2 then raise exception 'FAIL the family sees % payments', n; end if;
  select count(*) into n from fees.scholarship_govt; if n <> 1 then raise exception 'FAIL the family sees % portal records', n; end if;
  select count(*) into n from fees.scholarship_application; if n <> 1 then raise exception 'FAIL the student sees % applications', n; end if;
  r := pg_temp.try(format('select public.scholarship_withdraw(%s)', app1));
  if r not like '%already been decided%' then raise exception 'FAIL withdrew a decided application: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(us1b);
  if exists (select 1 from fees.scholarship_disbursement) or exists (select 1 from fees.scholarship_govt) then raise exception 'FAIL another family sees payments'; end if;
  perform pg_temp.su();

  -- ---- the other school sees and touches nothing of school one
  perform pg_temp.act(uo2);
  if exists (select 1 from fees.scholarship_scheme) or exists (select 1 from fees.scholarship_sponsor) or exists (select 1 from fees.scholarship_application)
     or exists (select 1 from fees.scholarship_disbursement) or exists (select 1 from fees.scholarship_govt) then raise exception 'FAIL school two sees school one''s scholarship rows'; end if;
  r := pg_temp.try(format('select public.scholarship_apply(%s, %s)', sch, st2));
  if r not like '%not open%' then raise exception 'FAIL school two applied to school one''s scheme: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_decide(%s, 'rejected', 'not yours')$q$, app1));
  if r not like '%could not be found%' then raise exception 'FAIL school two decided school one''s application: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_disburse(%s, 'paid_out', 1, null, 'UTR000000', current_date)$q$, app1));
  if r not like '%approved%' then raise exception 'FAIL school two paid school one''s award: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_scheme_save('{"id":%s,"name":"Taken over","kind":"merit","amount":1}')$q$, sch));
  if r not like '%could not be found%' then raise exception 'FAIL school two edited school one''s scheme: %', r; end if;
  r := pg_temp.try(format($q$select public.scholarship_govt_save('{"student_id":%s,"portal":"NSP"}')$q$, st1));
  if r not like '%Choose the student%' then raise exception 'FAIL school two recorded a portal for school one''s student: %', r; end if;
  perform pg_temp.su();
  -- a student of school two cannot read school one either
  perform pg_temp.act(us2);
  if exists (select 1 from fees.scholarship_scheme) or exists (select 1 from fees.scholarship_application) then raise exception 'FAIL a student of school two reads school one'; end if;
  perform pg_temp.su();

  raise notice 'test-0846 OK: flow, refusals, family and school isolation';
end $$;
rollback;
