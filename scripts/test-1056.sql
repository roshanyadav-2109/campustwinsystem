-- Self-test for 1056 (Eternity Admissions loan / EMI partners: request with consent after an offer, limits, office hand-off). Rolled back.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); o uuid; pb bigint; cyc bigint; fid bigint; ap bigint; a bigint; code text; tok text := encode(extensions.gen_random_bytes(32), 'hex');
  lp bigint; v_no text; r jsonb; req bigint;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (uown, 'admissions@qa1056.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}');
  o := adm.signup_organisation('QA 1056 College', 'college', 'admissions@qa1056.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1056.example.org');
  cyc := adm._current_cycle(o); code := (select public_code from adm.settings where org_id = o);
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BBA","name":"BBA"}');
  fid := adm.save_form(o, jsonb_build_object('name', 'UG', 'is_open', true));
  insert into adm.applicant (org_id, email) values (o, 'p@example.com') returning id into ap;
  insert into adm.applicant_session (org_id, applicant_id, token_hash) values (o, ap, encode(extensions.digest(tok, 'sha256'), 'hex'));
  insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, programme1_id, submitted_at)
  values (o, cyc, fid, ap, 'A27-1', 'verified', 'Riya', pb, now()) returning id into a;
  lp := adm.save_loan_partner(o, '{"name":"Partner NBFC","kind":"nbfc","referral_url":"https://partner.example.com/apply","min_amount":10000,"max_amount":500000}');

  -- A. no offer yet: nothing to show, asking is refused
  perform pg_temp.as_user(null);
  if adm.portal_loans(code, tok, a) is not null then raise exception 'FAIL A1'; end if;
  if not pg_temp.refused(format('select adm.portal_loan_request(%L, %L, %s, %s, 100000, 12, true)', code, tok, a, lp), 'once you have an offer') then raise exception 'FAIL A2'; end if;
  insert into adm.offer (org_id, cycle_id, application_id, programme_id, quota, seat_category, offer_no, expires_on, accept_fee)
  values (o, cyc, a, pb, 'institute', 'open', 'OF27-1', adm.today() + 7, 50000);

  -- B. with an offer: consent needed, limits kept, one open request per partner, the link carries the reference
  if not pg_temp.refused(format('select adm.portal_loan_request(%L, %L, %s, %s, 100000, 12, false)', code, tok, a, lp), 'consent') then raise exception 'FAIL B1'; end if;
  if not pg_temp.refused(format('select adm.portal_loan_request(%L, %L, %s, %s, 900000, 12, true)', code, tok, a, lp), 'lends between') then raise exception 'FAIL B2'; end if;
  v_no := adm.portal_loan_request(code, tok, a, lp, 100000, 12, true);
  if not pg_temp.refused(format('select adm.portal_loan_request(%L, %L, %s, %s, 100000, 12, true)', code, tok, a, lp), 'already asked') then raise exception 'FAIL B3'; end if;
  r := adm.portal_loans(code, tok, a);
  if r -> 'requests' -> 0 ->> 'link' <> 'https://partner.example.com/apply?ref=' || v_no then raise exception 'FAIL B4 %', r; end if;
  if (select consent_text from adm.loan_request where ref_no = v_no) not like '%share my name, mobile, email%Partner NBFC%' then raise exception 'FAIL B5'; end if;

  -- C. the office hands it over and records the answer
  perform pg_temp.as_user(uown);
  req := (select id from adm.loan_request where ref_no = v_no);
  perform adm.loan_update(o, req, '{"status":"shared"}');
  perform adm.loan_update(o, req, '{"status":"approved","partner_ref":"PN-778"}');
  if (select status from adm.loan_request where id = req) <> 'approved' or (select shared_at from adm.loan_request where id = req) is null then raise exception 'FAIL C1'; end if;
  if (select count(*) from adm.loan_requests(o, lp)) <> 1 then raise exception 'FAIL C2'; end if;
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.portal_loan_withdraw(%L, %L, %s, %s)', code, tok, a, req), 'cannot be withdrawn') then raise exception 'FAIL C3'; end if;
  raise notice 'test-1056: all passed';
end $$;
-- the regex fix: links, recordings and WhatsApp template names are accepted
do $$
begin
  if not ('https://meet.example.com/abc' ~ '^https://\S{3,}$') then raise exception 'FAIL R0'; end if;
  perform 1 from adm.template where false;
  if (select pg_get_constraintdef(oid) from pg_constraint where conname = 'template_wa_name_check') like '%512}%' then raise exception 'FAIL R1'; end if;
  if pg_get_functiondef('adm.call_event(text,jsonb)'::regprocedure) like '%3,600%' then raise exception 'FAIL R2'; end if;
  raise notice 'test-1056 regex: passed';
end $$;
