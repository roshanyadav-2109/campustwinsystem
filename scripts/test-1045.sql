-- Self-test for 1045 (Eternity Admissions selection: slots, scores, merit rules, seat matrix, rounds, CAP). Run rolled back by migrate.sh.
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
  uown uuid := gen_random_uuid(); upan uuid := gen_random_uuid(); uout uuid := gen_random_uuid();
  o uuid; code text; pb bigint; fid bigint; cyc bigint; apps bigint[] := '{}'; ap bigint; a bigint; i int; sl bigint; sl2 bigint; rd bigint; rd2 bigint; r jsonb; n int; tok text;
  cats text[] := array['obc','general','sc','general','ews','general','obc','st','general','general','general','obc'];
  pcts numeric[] := array[98, 97, 96, 95, 94, 93, 92, 91, 90, 89, 88, 60];
begin
  insert into auth.users (id, email, aud, role) values
    (uown, 'admissions@qa1045.example.org', 'authenticated', 'authenticated'),
    (upan, 'panel@qa1045.example.org', 'authenticated', 'authenticated'),
    (uout, 'other@qa1045.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1045 College', 'college', 'admissions@qa1045.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1045.example.org');
  select public_code into code from adm.settings where org_id = o;
  cyc := adm._current_cycle(o);
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BCOM","name":"B.Com","intake":10}');
  perform adm.grant_role(o, 'panel@qa1045.example.org', 'viewer', '{}');
  fid := adm.save_form(o, jsonb_build_object('name', 'UG', 'is_open', true));
  -- twelve verified applications (direct rows: the portal is tested in 1042); the 8th has a disability; the 12th is below the minimum
  for i in 1 .. 12 loop
    insert into adm.applicant (org_id, email) values (o, 'cand' || i || '@example.com') returning id into ap;
    insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, dob, category, pwd, last_exam_pct, programme1_id, submitted_at, phone)
    values (o, cyc, fid, ap, 'A27-' || lpad(i::text, 5, '0'), case when i = 11 then 'submitted' else 'verified' end, 'Candidate ' || i, date '2008-01-01' + i,
            cats[i], i = 9, pcts[i], pb, now() - (i || ' hours')::interval, '98765000' || lpad(i::text, 2, '0'))
    returning id into a;
    apps := apps || a;
  end loop;

  -- A. slots: places, programme, panel scoring, absence
  sl := adm.save_slot(o, jsonb_build_object('kind', 'interview', 'programme_id', pb, 'title', 'Interview day 1', 'starts_at', now() + interval '3 days', 'capacity', 2,
          'panel', jsonb_build_array(upan), 'criteria', '[{"key":"comm","label":"Communication","max":50},{"key":"subj","label":"Subject","max":50}]'::jsonb));
  perform adm.book_slot(o, apps[1], sl); perform adm.book_slot(o, apps[2], sl);
  if not pg_temp.refused(format('select adm.book_slot(%L, %s, %s)', o, apps[3], sl), 'full') then raise exception 'FAIL A1'; end if;
  sl2 := adm.save_slot(o, jsonb_build_object('kind', 'interview', 'title', 'Interview day 2', 'starts_at', now() + interval '4 days', 'capacity', 5));
  perform adm.book_slot(o, apps[2], sl2);   -- moving frees the first slot
  perform adm.book_slot(o, apps[3], sl);
  if (select count(*) from adm.booking where application_id = apps[2] and status = 'booked') <> 1 then raise exception 'FAIL A2: one booking per kind'; end if;
  perform pg_temp.as_user(uout);
  if not pg_temp.refused(format('select adm.save_score(%L, %s, %L)', o, apps[1], '{"kind":"interview","marks":{"comm":40,"subj":40}}'), 'Only the panel') then raise exception 'FAIL A3'; end if;
  perform pg_temp.as_user(upan);
  if not pg_temp.refused(format('select adm.save_score(%L, %s, %L)', o, apps[1], '{"kind":"interview","marks":{"comm":60,"subj":40}}'), 'between 0 and') then raise exception 'FAIL A4'; end if;
  if adm.save_score(o, apps[1], '{"kind":"interview","marks":{"comm":45,"subj":45}}') <> 90 then raise exception 'FAIL A5'; end if;
  perform adm.mark_attendance(o, (select id from adm.booking where application_id = apps[3] and status = 'booked'), false);
  if not pg_temp.refused(format('select adm.save_score(%L, %s, %L)', o, apps[3], '{"kind":"interview","marks":{"comm":45,"subj":45}}'), 'absent') then raise exception 'FAIL A6'; end if;
  if (adm.selection_of(o, apps[1]) -> 'marks' ->> 'interview')::numeric <> 90 then raise exception 'FAIL A7'; end if;
  if (select count(*) from adm.slot_roster(o, sl)) <> 2 then raise exception 'FAIL A8'; end if;

  -- B. seat matrix and merit rule
  perform pg_temp.as_user(uown);
  if not pg_temp.refused(format('select adm.new_round(%L, %s)', o, pb), 'merit rule') then raise exception 'FAIL B1'; end if;
  perform adm.save_merit_rule(o, pb, '{"w_last_exam":100,"min_last_exam":70,"min_by_category":{"sc":40},"needs_fee":false,"tie_breaks":["older"]}');
  if not pg_temp.refused(format('select adm.new_round(%L, %s)', o, pb), 'seats') then raise exception 'FAIL B2'; end if;
  n := adm.seat_preset(o, pb, 'institute', 10, true);
  -- intake 10: open 6, OBC 2, SC 1, ST 0, EWS 1; PwD 1 and TFWS 1 supernumerary
  if (select sum(seats) from adm.seat where programme_id = pb and not supernumerary) <> 10 or (select seats from adm.seat where programme_id = pb and category = 'open' and quota = 'institute') <> 6
     then raise exception 'FAIL B3: %', (select jsonb_agg(to_jsonb(s)) from adm.seat s where s.programme_id = pb); end if;

  -- C. a round: ranks, open seats by merit for every category, reserved seats, supernumerary, not eligible
  rd := adm.new_round(o, pb);
  -- the 11th is not checked yet (not eligible), the 12th has 60% (< 70)
  if (select count(*) from adm.merit_entry where round_id = rd and result = 'not_eligible') <> 2 then raise exception 'FAIL C1: %', (select jsonb_agg(to_jsonb(e)) from adm.round_list(o, rd) e); end if;
  -- ranks 1..10 by marks; the top six take the open seats whatever their category
  if (select seat_category from adm.merit_entry where round_id = rd and application_id = apps[1]) <> 'open' then raise exception 'FAIL C2: OBC topper gets an open seat'; end if;
  if (select count(*) from adm.merit_entry where round_id = rd and seat_category = 'open') <> 6 then raise exception 'FAIL C3'; end if;
  -- the 7th (OBC) takes an OBC seat, the 8th (ST: no ST seats) waits, the 9th (general, PwD) gets the supernumerary PwD seat
  if (select seat_category from adm.merit_entry where round_id = rd and application_id = apps[7]) <> 'obc' then raise exception 'FAIL C4'; end if;
  if (select result from adm.merit_entry where round_id = rd and application_id = apps[8]) <> 'waitlist' then raise exception 'FAIL C5'; end if;
  if (select seat_category from adm.merit_entry where round_id = rd and application_id = apps[9]) <> 'pwd' then raise exception 'FAIL C6: %', (select jsonb_agg(to_jsonb(e)) from adm.round_list(o, rd) e); end if;
  if (select rank from adm.merit_entry where round_id = rd and application_id = apps[1]) <> 1 then raise exception 'FAIL C7'; end if;
  r := adm.publish_round(o, rd);
  if (r -> 'open' ->> 'allotted')::int <> 6 then raise exception 'FAIL C8 cutoffs %', r; end if;
  if not pg_temp.refused(format('select adm.compute_round(%L, %s)', o, rd), 'published') then raise exception 'FAIL C9'; end if;
  if (select vacant from adm.seat_position(o, pb) where category = 'open' and quota = 'institute') <> 0 then raise exception 'FAIL C10'; end if;
  -- the applicant sees the published result
  perform pg_temp.as_user(null);
  perform adm.portal_code_request(code, 'cand1@example.com');
  update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':cand1@example.com:123456', 'sha256'), 'hex') where org_id = o and email = 'cand1@example.com';
  tok := adm.portal_sign_in(code, 'cand1@example.com', '123456');
  r := adm.portal_selection(code, tok, apps[1]);
  if (r -> 'merit' -> 0 ->> 'result') <> 'allotted' or jsonb_array_length(r -> 'bookings') <> 1 then raise exception 'FAIL C11 %', r; end if;
  if jsonb_array_length(r -> 'open_slots') <> 0 then raise exception 'FAIL C12: an interview already taken is not offered again'; end if;

  -- D. a second round gives only what is left, to those not holding a seat
  perform pg_temp.as_user(uown);
  rd2 := adm.new_round(o, pb);
  if exists (select 1 from adm.merit_entry where round_id = rd2 and application_id = apps[1]) then raise exception 'FAIL D1: seat holders are not ranked again'; end if;
  -- left: OBC 1, SC 1, EWS 1; the two still waiting are ST and general: nobody fits
  if (select count(*) from adm.merit_entry where round_id = rd2 and result = 'allotted') <> 0 or (select count(*) from adm.merit_entry where round_id = rd2 and rank is not null) <> 2 then raise exception 'FAIL D2 %', (select jsonb_agg(to_jsonb(e)) from adm.round_list(o, rd2) e); end if;
  perform adm.delete_round(o, rd2);

  -- E. CAP allotments: matched by email; unknown -> a new enquiry; reporting holds a seat only while one is left
  insert into adm.seat (org_id, cycle_id, programme_id, quota, category, seats) values (o, cyc, pb, 'state', 'open', 1);
  r := adm.import_cap(o, pb, 'CAP round 1', '[{"cap_ref":"MH001","full_name":"Candidate 10","email":"cand10@example.com","seat_category":"open"},
                                               {"cap_ref":"MH002","full_name":"New Student","phone":"9811112222","seat_category":"open"},
                                               {"cap_ref":"","full_name":"x"}]'::jsonb, 'cap.csv');
  if (r ->> 'added')::int <> 2 or (r ->> 'matched')::int <> 1 or jsonb_array_length(r -> 'errors') <> 1 then raise exception 'FAIL E1 %', r; end if;
  if (select lead_id from adm.cap_allotment where cap_ref = 'MH002' and org_id = o) is null then raise exception 'FAIL E2'; end if;
  perform adm.set_cap_status(o, (select id from adm.cap_allotment where cap_ref = 'MH001' and org_id = o), 'reported');
  if not pg_temp.refused(format('select adm.set_cap_status(%L, %s, %L)', o, (select id from adm.cap_allotment where cap_ref = 'MH002' and org_id = o), 'reported'), 'No open seat') then raise exception 'FAIL E3'; end if;
  if (select taken from adm.seat_position(o, pb) where quota = 'state') <> 1 then raise exception 'FAIL E4'; end if;
  -- the reported CAP student is not ranked in an institute round
  rd2 := adm.new_round(o, pb);
  if exists (select 1 from adm.merit_entry where round_id = rd2 and application_id = apps[10]) then raise exception 'FAIL E5'; end if;
  perform pg_temp.as_user(upan);
  if not pg_temp.refused(format('select adm.publish_round(%L, %s)', o, rd2), 'Only an admissions head') then raise exception 'FAIL E6'; end if;
  raise notice 'test-1045: all passed';
end $$;
