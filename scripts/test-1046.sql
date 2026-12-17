-- Self-test for 1046 (Eternity Admissions offers, waiting list, requests, Admit into CampusTwin). Run rolled back by migrate.sh.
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
  uown uuid := gen_random_uuid(); uh2 uuid := gen_random_uuid(); ucs uuid := gen_random_uuid();
  o uuid; code text; pb bigint; fid bigint; cyc bigint; apps bigint[] := '{}'; ap bigint; a bigint; i int; rd bigint; r jsonb; n int; tok text;
  sc bigint; cl bigint; sec bigint; yr bigint; of1 bigint; of2 bigint; ofx bigint; rq bigint; pay bigint; v_school_org uuid;
begin
  insert into auth.users (id, email, aud, role) values
    (uown, 'admissions@qa1046.example.org', 'authenticated', 'authenticated'),
    (uh2, 'director@qa1046.example.org', 'authenticated', 'authenticated'),
    (ucs, 'counsellor@qa1046.example.org', 'authenticated', 'authenticated');
  -- a CampusTwin campus with a class, a section and a current year; the Admissions organisation in the same account
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1046 College', 'qa-1046-' || substr(md5(random()::text), 1, 8), true, 'college') returning id into sc;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, '2026-27', date '2026-06-01', date '2027-05-31', true) returning id into yr;
  insert into public.class (school_id, name, level, stage) select sc, 'B.Com I', c.level, c.stage from public.class c limit 1 returning id into cl;
  insert into public.section (school_id, class_id, name) values (sc, cl, 'A') returning id into sec;
  o := adm.signup_organisation('QA 1046 College', 'college', 'admissions@qa1046.example.org');
  update core.organisation set account_id = core.account_of_school(sc) where id = o;
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1046.example.org') on conflict do nothing;
  select public_code into code from adm.settings where org_id = o;
  cyc := adm._current_cycle(o);
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BCOM","name":"B.Com","intake":3}');
  perform adm.grant_role(o, 'director@qa1046.example.org', 'adm_head', '{}');
  perform adm.grant_role(o, 'counsellor@qa1046.example.org', 'counsellor', '{}');
  fid := adm.save_form(o, jsonb_build_object('name', 'UG', 'is_open', true));
  for i in 1 .. 5 loop
    insert into adm.applicant (org_id, email) values (o, 'q46cand' || i || '@example.com') returning id into ap;
    insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, dob, category, last_exam_pct, programme1_id, submitted_at, phone, parent_name, docs_ok, gender)
    values (o, cyc, fid, ap, 'A27-' || lpad(i::text, 5, '0'), 'verified', 'Q46 Candidate ' || i, date '2008-01-01' + i, case when i = 4 then 'obc' else 'general' end,
            95 - i, pb, now(), '98765100' || lpad(i::text, 2, '0'), 'Parent ' || i, true, 'female')
    returning id into a;
    apps := apps || a;
  end loop;
  perform adm.save_merit_rule(o, pb, '{"w_last_exam":100,"needs_fee":false}');
  perform adm.save_seat(o, jsonb_build_object('programme_id', pb, 'quota', 'institute', 'category', 'open', 'seats', 2));
  perform adm.save_seat(o, jsonb_build_object('programme_id', pb, 'quota', 'management', 'category', 'open', 'seats', 1));
  perform adm.set_programme_admit(o, pb, cl, 5000);
  rd := adm.new_round(o, pb);
  perform adm.publish_round(o, rd);

  -- A. offers from the round: seats held, no double offers, fee from the programme
  if adm.offers_from_round(o, rd) <> 2 then raise exception 'FAIL A1'; end if;
  of1 := (select id from adm.offer where application_id = apps[1]);
  if (select accept_fee from adm.offer where id = of1) <> 5000 or (select status from adm.offer where id = of1) <> 'offered' then raise exception 'FAIL A2'; end if;
  if (select vacant from adm.seat_position(o, pb) where quota = 'institute') <> 0 then raise exception 'FAIL A3'; end if;
  if not pg_temp.refused(format('select adm.make_offer(%L, %L)', o, jsonb_build_object('application_id', apps[3], 'programme_id', pb, 'quota', 'institute')), 'No open seat') then raise exception 'FAIL A4'; end if;
  if not pg_temp.refused(format('select adm.make_offer(%L, %L)', o, jsonb_build_object('application_id', apps[1], 'programme_id', pb, 'quota', 'management')), 'already has an offer') then raise exception 'FAIL A5'; end if;
  -- approval: a second head approves
  perform adm.set_offer_settings(o, '{"offer_needs_approval":true}');
  perform pg_temp.as_user(uh2);
  ofx := adm.make_offer(o, jsonb_build_object('application_id', apps[5], 'programme_id', pb, 'quota', 'management', 'accept_fee', 0));
  if (select status from adm.offer where id = ofx) <> 'waiting_approval' then raise exception 'FAIL A6'; end if;
  if not pg_temp.refused(format('select adm.approve_offer(%L, %s)', o, ofx), 'Another admissions head') then raise exception 'FAIL A7'; end if;
  perform pg_temp.as_user(uown);
  perform adm.approve_offer(o, ofx);
  if (select status from adm.offer where id = ofx) <> 'offered' then raise exception 'FAIL A8'; end if;
  perform adm.set_offer_settings(o, '{"offer_needs_approval":false}');

  -- B. the portal: a fee-free offer is accepted there; a fee offer is accepted by paying; declining moves the waiting list on
  perform pg_temp.as_user(null);
  perform adm.portal_code_request(code, 'q46cand5@example.com');
  update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':q46cand5@example.com:123456', 'sha256'), 'hex') where org_id = o and email = 'q46cand5@example.com';
  tok := adm.portal_sign_in(code, 'q46cand5@example.com', '123456');
  if jsonb_array_length(adm.portal_offers(code, tok, apps[5]) -> 'offers') <> 1 then raise exception 'FAIL B1'; end if;
  if adm.portal_offer_respond(code, tok, ofx, true) <> 'accepted' then raise exception 'FAIL B2'; end if;
  perform adm.portal_code_request(code, 'q46cand2@example.com');
  update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':q46cand2@example.com:123456', 'sha256'), 'hex') where org_id = o and email = 'q46cand2@example.com';
  tok := adm.portal_sign_in(code, 'q46cand2@example.com', '123456');
  of2 := (select id from adm.offer where application_id = apps[2]);
  if not pg_temp.refused(format('select adm.portal_offer_respond(%L, %L, %s, true)', code, tok, of2), 'Pay the seat-acceptance fee') then raise exception 'FAIL B3'; end if;
  if not pg_temp.refused(format('select adm.portal_offer_respond(%L, %L, %s, true)', code, tok, of1), 'Unknown offer') then raise exception 'FAIL B4: someone else''s offer'; end if;
  if adm.portal_offer_respond(code, tok, of2, false) <> 'declined' then raise exception 'FAIL B5'; end if;
  -- the 3rd in merit order now holds the freed seat and an offer
  if (select status from adm.offer where application_id = apps[3]) <> 'offered' or (select made_by_kind from adm.offer where application_id = apps[3]) <> 'waitlist' then raise exception 'FAIL B6'; end if;
  if (select result from adm.merit_entry where round_id = rd and application_id = apps[3]) <> 'allotted' then raise exception 'FAIL B7'; end if;
  if (select vacant from adm.seat_position(o, pb) where quota = 'institute') <> 0 then raise exception 'FAIL B8'; end if;

  -- C. the acceptance fee recorded at the office accepts the offer
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.accept_at_office(%L, %s)', o, of1), 'seat-acceptance fee first') then raise exception 'FAIL C1'; end if;
  -- a counsellor is not a verifier: the head records fees
  if not pg_temp.refused(format('select adm.record_fee(%L, %s, %L)', o, apps[1], '{"purpose":"acceptance","how":"office","reference":"Cash 991"}'), 'Only verifiers') then raise exception 'FAIL C1b'; end if;
end $$;

do $$
declare uown uuid; ucs uuid; o uuid; code text; pb bigint; of1 bigint; ofx bigint; apps bigint[]; r jsonb; rq bigint; pay bigint; sec bigint; n int; tok text;
begin
  select org_id into o from adm.settings where display_name = 'QA 1046 College';
  if o is null then raise exception 'FAIL setup: block 1 rolled back'; end if;
  select id into uown from auth.users where email = 'admissions@qa1046.example.org';
  select id into ucs from auth.users where email = 'counsellor@qa1046.example.org';
  select public_code into code from adm.settings where org_id = o;
  select id into pb from adm.programme where org_id = o;
  select array_agg(id order by app_no) into apps from adm.application where org_id = o;
  of1 := (select id from adm.offer where application_id = apps[1]);
  perform pg_temp.as_user(uown);
  perform adm.record_fee(o, apps[1], '{"purpose":"acceptance","how":"office","reference":"Cash 991"}');
  if (select status from adm.offer where id = of1) <> 'accepted' or (select admit_by from adm.offer where id = of1) is null then raise exception 'FAIL C2'; end if;

  -- D. Admit into CampusTwin through its own admit
  r := adm.admit_options(o, of1);
  if not (r ->> 'linked')::boolean or jsonb_array_length(r -> 'sections') <> 1 or jsonb_array_length(r -> 'missing') <> 0 then raise exception 'FAIL D1 %', r; end if;
  sec := (r -> 'sections' -> 0 ->> 'id')::bigint;
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.admit(%L, %L)', o, jsonb_build_object('offer_id', of1, 'section_id', sec, 'admission_no', 'Q46-001')), 'Only an admissions head') then raise exception 'FAIL D2'; end if;
  perform pg_temp.as_user(uown);
  r := adm.admit(o, jsonb_build_object('offer_id', of1, 'section_id', sec, 'admission_no', 'Q46-001', 'roll', 1));
  if (r ->> 'student_id') is null then raise exception 'FAIL D3'; end if;
  if (select email from public.student where id = (r ->> 'student_id')::bigint) <> 'q46cand1@example.com' then raise exception 'FAIL D4 student email'; end if;
  if (select admission_quota from public.student_profile where student_id = (r ->> 'student_id')::bigint) not like 'Institute quota, OPEN seat%' then raise exception 'FAIL D5'; end if;
  if (select status from public.admission_enquiry where student_id = (r ->> 'student_id')::bigint) <> 'admitted' then raise exception 'FAIL D6'; end if;
  if (select status from adm.offer where id = of1) <> 'admitted' or (select student_id from adm.application where id = apps[1]) is null then raise exception 'FAIL D7'; end if;
  if not pg_temp.refused(format('select adm.admit(%L, %L)', o, jsonb_build_object('offer_id', of1, 'section_id', sec, 'admission_no', 'Q46-002')), 'accepted offer') then raise exception 'FAIL D8'; end if;
  -- the same number again is refused by CampusTwin's admit
  ofx := (select id from adm.offer where application_id = apps[5]);
  if not pg_temp.refused(format('select adm.admit(%L, %L)', o, jsonb_build_object('offer_id', ofx, 'section_id', sec, 'admission_no', 'q46-001')), 'already used') then raise exception 'FAIL D9'; end if;
  -- CampusTwin's own admit still refuses people who are not its office
  if not pg_temp.refused(format('select public.admit_enquiry(1, 1, %L)', 'X'), 'Only the office') then raise exception 'FAIL D10'; end if;

  -- E. requests: withdraw (releases the seat), refund (to Finance's order or the office)
  perform pg_temp.as_user(null);
  perform adm.portal_code_request(code, 'q46cand3@example.com');
  update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':q46cand3@example.com:123456', 'sha256'), 'hex') where org_id = o and email = 'q46cand3@example.com';
  tok := adm.portal_sign_in(code, 'q46cand3@example.com', '123456');
  rq := adm.portal_request(code, tok, apps[3], 'withdraw', 'Joining another college');
  if not pg_temp.refused(format('select adm.portal_request(%L, %L, %s, %L, %L)', code, tok, apps[3], 'withdraw', 'again'), 'already with the office') then raise exception 'FAIL E1'; end if;
  if not pg_temp.refused(format('select adm.portal_request(%L, %L, %s, %L, %L, null)', code, tok, apps[3], 'refund', 'money back'), 'paid fee') then raise exception 'FAIL E2'; end if;
  perform pg_temp.as_user(uown);
  if not pg_temp.refused(format('select adm.decide_request(%L, %s, false)', o, rq), 'Say why') then raise exception 'FAIL E3'; end if;
  perform adm.decide_request(o, rq, true, 'Done');
  if (select status from adm.application where id = apps[3]) <> 'withdrawn' or (select status from adm.offer where application_id = apps[3] order by id desc limit 1) <> 'withdrawn' then raise exception 'FAIL E4'; end if;
  -- the 4th (OBC) moves up to the open seat
  if (select status from adm.offer where application_id = apps[4]) <> 'offered' then raise exception 'FAIL E5'; end if;
  pay := (select id from adm.payment where application_id = apps[1] and purpose = 'acceptance');
  perform pg_temp.as_user(ucs);
  rq := adm.office_request(o, apps[1], 'refund', 'Fee charged twice', pay);
  perform pg_temp.as_user(uown);
  perform adm.decide_request(o, rq, true, 'Refund at the counter', 2000);
  if (select refund_amount from adm.payment where id = pay) <> 2000 then raise exception 'FAIL E6'; end if;

  -- F. lapsing: an offer past its date lapses and the seat moves on (nobody left waiting: stays free)
  update adm.offer set expires_on = adm.today() - 1 where application_id = apps[4];
  n := adm.expire_offers();
  if n < 1 or (select status from adm.offer where application_id = apps[4]) <> 'expired' then raise exception 'FAIL F1'; end if;
  if (select vacant from adm.seat_position(o, pb) where quota = 'institute') <> 1 then raise exception 'FAIL F2 %', (select jsonb_agg(to_jsonb(x)) from adm.seat_position(o, pb) x); end if;
  -- G. original documents register
  perform adm.record_handover(o, apps[1], array['Class 12 marksheet', 'Transfer certificate'], 'received', null);
  if (select count(*) from adm.handover where application_id = apps[1]) <> 2 then raise exception 'FAIL G1'; end if;
  if (select count(*) from adm.offer_list(o, null)) < 4 then raise exception 'FAIL G2'; end if;
  raise notice 'test-1046: all passed';
end $$;
