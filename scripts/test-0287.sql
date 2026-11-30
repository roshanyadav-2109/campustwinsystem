-- Eternity HR leftovers self-test (migration 0287): employee photo, plan gating, the candidate's
-- offer page, erase confirmation, internal job board, candidate status, data export.
-- Run through scripts/dry-run.py with the migration (it rolls back). Any failure raises 'FAIL ...'.
begin;

create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
grant execute on function pg_temp.denied(text) to public;

do $$
declare
  ua uuid; ub uuid; uc uuid;
  o1 uuid; o2 uuid; o3 uuid; sub1 text; sub2 text;
  ea bigint; eb bigint; ec bigint;
  p_plus uuid; p_std uuid;
  op1 bigint; op2 bigint; opx bigint; ap1 bigint; ap2 bigint; app1 bigint; app2 bigint; ofr bigint; ofr2 bigint;
  tok text; tok2 text; j jsonb; k text; n int; ref text;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into ub from auth.users where id <> ua order by created_at limit 1;
  select id into uc from auth.users where id not in (ua, ub) order by created_at limit 1;
  if uc is null then raise exception 'SETUP: need three logins on this project'; end if;
  select id into p_plus from core.plan where product_code = 'hr' and code = 'hr_plus';
  select id into p_std from core.plan where product_code = 'hr' and code = 'hr_standard';

  insert into core.organisation (name, kind) values ('Sample — HR leftovers one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR leftovers two', 'business') returning id into o2;
  insert into core.organisation (name, kind) values ('Sample — HR leftovers three', 'business') returning id into o3;
  insert into core.subscription (org_id, product_code, status, plan_id) values (o1, 'hr', 'active', p_plus), (o2, 'hr', 'active', p_std), (o3, 'hr', 'trial', p_std);
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, uc, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head');
  sub1 := 'sample-lo-' || substr(md5(random()::text), 1, 8);
  sub2 := 'sample-lo-' || substr(md5(random()::text), 1, 8);
  insert into hr.settings (org_id, brand_name, sub_address) values (o1, 'Sample Leftovers One', sub1), (o2, 'Sample Leftovers Two', sub2);
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o1, 'E1', 'Head Person', ua, '2015-06-01') returning id into ea;
  insert into hr.employee (org_id, code, full_name, user_id, email, date_of_joining) values (o1, 'E2', 'Staff Person', ub, 'staff@example.org', '2019-06-01') returning id into eb;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o1, 'E3', 'Other Colleague', 'other@example.org', '2023-06-01') returning id into ec;

  -- ============================================================ 1. photo
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  k := 'hr/' || o1 || '/' || eb || '/photo-abc-123.jpg';
  if hr.set_photo(eb, k) is not null then raise exception 'FAIL 1: first photo should replace nothing'; end if;
  if (select photo_key from hr.employee where id = eb) is distinct from k then raise exception 'FAIL 1: photo not saved'; end if;
  if hr.set_photo(eb, k || 'x') is distinct from k then raise exception 'FAIL 1: replaced key not returned'; end if;
  if pg_temp.denied(format('select hr.set_photo(%s, %L)', ec, 'hr/' || o1 || '/' || ec || '/photo-x.jpg')) is not true then raise exception 'FAIL 1: changed a colleague''s photo'; end if;
  if pg_temp.denied(format('select hr.set_photo(%s, %L)', eb, 'hr/' || o1 || '/' || ec || '/photo-x.jpg')) is not true then raise exception 'FAIL 1: accepted another person''s key'; end if;
  if pg_temp.denied(format('select hr.set_photo(%s, %L)', eb, 'hr/' || o1 || '/' || eb || '/photo-../x.jpg')) is not true then raise exception 'FAIL 1: accepted a key with ..'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  perform hr.set_photo(ec, 'hr/' || o1 || '/' || ec || '/photo-hr.png');
  if (select photo_key from hr.employee where id = ec) is null then raise exception 'FAIL 1: HR could not set a photo'; end if;
  perform hr.set_photo(ec, null);
  reset role;

  -- ============================================================ 2. plan gating
  perform set_config('request.jwt.claims', '', true);   -- no login (the first login may be Eternity's own team, which is never gated)
  if hr.module_on(o1, 'recruitment') is not true or hr.module_on(o1, 'appraisal') is not true then raise exception 'FAIL 2: top plan should have both'; end if;
  if hr.module_on(o2, 'recruitment') is not false or hr.module_on(o2, 'appraisal') is not false then raise exception 'FAIL 2: standard plan should not'; end if;
  if hr.module_on(o3, 'recruitment') is not true then raise exception 'FAIL 2: a trial has everything'; end if;
  if pg_temp.denied(format($q$insert into hr.opening (org_id, title, status) values (%L, 'X', 'draft')$q$, o2)) is not true then raise exception 'FAIL 2: opening on standard plan'; end if;
  if pg_temp.denied(format($q$insert into hr.requisition (org_id, title) values (%L, 'X')$q$, o2)) is not true then raise exception 'FAIL 2: requisition on standard plan'; end if;
  if pg_temp.denied(format($q$insert into hr.review_cycle (org_id, name, period_start, period_end) values (%L, 'C', '2026-04-01', '2027-03-31')$q$, o2)) is not true then raise exception 'FAIL 2: cycle on standard plan'; end if;
  insert into hr.opening (org_id, title, status) values (o3, 'Trial post', 'open') returning id into opx;
  insert into hr.review_cycle (org_id, name, period_start, period_end) values (o3, 'C', '2026-04-01', '2027-03-31');
  insert into hr.opening (org_id, title, status, is_public) values (o1, 'Public post', 'open', true) returning id into op1;
  insert into hr.opening (org_id, title, status, is_public) values (o1, 'Internal only post', 'open', false) returning id into op2;
  if hr._careers_org(sub1) is distinct from o1 then raise exception 'FAIL 2: careers address should work on the top plan'; end if;
  if hr._careers_org(sub2) is not null then raise exception 'FAIL 2: careers address should be off on the standard plan'; end if;

  -- ============================================================ 3. the candidate's offer page
  insert into hr.applicant (org_id, full_name, email, consent_at, consent_text) values (o1, 'Asha  Rao', 'asha@example.org', now(), 'agreed') returning id into ap1;
  insert into hr.applicant (org_id, full_name, email, consent_at, consent_text) values (o1, 'Ravi Kumar', 'ravi@example.org', now(), 'agreed') returning id into ap2;
  insert into hr.application (org_id, opening_id, applicant_id, stage) values (o1, op1, ap1, 'selected') returning id into app1;
  insert into hr.application (org_id, opening_id, applicant_id) values (o1, op1, ap2) returning id into app2;
  if (select status_ref from hr.application where id = app1) !~ '^[A-HJ-NP-Z2-9]{10}$' then raise exception 'FAIL 3: reference not made'; end if;
  insert into hr.offer (org_id, application_id, number, joining_on, subject, body, issued_on, valid_till)
  values (o1, app1, 'OFR/T/0001', hr.today() + 30, 'Offer', 'Dear Asha, welcome.', hr.today(), hr.today() + 10) returning id into ofr;

  if pg_temp.denied(format('select hr.create_offer_link(%s, 7)', ofr)) is not true then raise exception 'FAIL 3: a link was made without a login'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.create_offer_link(%s, 7)', ofr)) is not true then raise exception 'FAIL 3: an ordinary employee made a link'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  if pg_temp.denied(format('select hr.create_offer_link(%s, 0)', ofr)) is not true then raise exception 'FAIL 3: zero days accepted'; end if;
  tok := hr.create_offer_link(ofr, 7);
  if tok !~ '^[0-9a-f]{48}$' then raise exception 'FAIL 3: token shape'; end if;
  if exists (select 1 from hr.offer_link where token_hash = tok) then raise exception 'FAIL 3: raw token stored'; end if;
  if (select expires_at from hr.offer_link where offer_id = ofr and used_at is null order by id desc limit 1) > (hr.today() + 11)::timestamp at time zone 'Asia/Kolkata' then
    raise exception 'FAIL 3: link outlives the accept-by date';
  end if;
  tok2 := hr.create_offer_link(ofr, 3);
  reset role;

  if (hr.public_offer_view(sub1, tok) ->> 'ok')::boolean is not false then raise exception 'FAIL 3: replaced link still works'; end if;
  if (hr.public_offer_view(sub1, tok2) ->> 'ok')::boolean is not true then raise exception 'FAIL 3: new link does not open'; end if;
  if hr.public_offer_view(sub1, tok2) ->> 'body' not like '%welcome%' then raise exception 'FAIL 3: letter not shown'; end if;
  if (hr.public_offer_view(sub2, tok2) ->> 'ok')::boolean is not false then raise exception 'FAIL 3: link worked on another organisation''s address'; end if;
  if hr.public_offer_view(sub1, 'zzzz') <> hr.public_offer_view(sub1, repeat('0', 48)) then raise exception 'FAIL 3: wrong links answer differently'; end if;
  j := hr.public_offer_decide(sub1, tok2, 'accepted', 'Somebody Else');
  if (j ->> 'ok')::boolean is not false or (select status from hr.offer where id = ofr) <> 'issued' then raise exception 'FAIL 3: wrong name accepted'; end if;
  if (select failed_tries from hr.offer_link where token_hash = encode(extensions.digest(tok2, 'sha256'), 'hex')) <> 1 then raise exception 'FAIL 3: failed try not counted'; end if;
  j := hr.public_offer_decide(sub1, tok2, 'accepted', ' asha RAO ', '1.2.3.4');
  if (j ->> 'ok')::boolean is not true or (select status from hr.offer where id = ofr) <> 'accepted' then raise exception 'FAIL 3: acceptance with the typed name failed (%)', j; end if;
  if (hr.public_offer_decide(sub1, tok2, 'declined', 'Asha Rao') ->> 'ok')::boolean is not false then raise exception 'FAIL 3: link used twice'; end if;
  if (hr.public_offer_view(sub1, tok2) ->> 'decided') <> 'accepted' or (hr.public_offer_view(sub1, tok2) ? 'body') then raise exception 'FAIL 3: decided link should show only the result'; end if;
  if not exists (select 1 from hr.access_event where org_id = o1 and entity = 'offer' and action = 'accepted') then raise exception 'FAIL 3: acceptance not logged'; end if;
  -- expiry
  insert into hr.offer (org_id, application_id, number, joining_on, subject, body, issued_on)
  values (o1, app2, 'OFR/T/0002', hr.today() + 30, 'Offer', 'Dear Ravi', hr.today()) returning id into ofr2;
  insert into hr.offer_link (org_id, offer_id, token_hash, expires_at) values (o1, ofr2, encode(extensions.digest(repeat('a', 48), 'sha256'), 'hex'), now() - interval '1 minute');
  if (hr.public_offer_view(sub1, repeat('a', 48)) ->> 'ok')::boolean is not false then raise exception 'FAIL 3: expired link opens'; end if;
  if (hr.public_offer_decide(sub1, repeat('a', 48), 'accepted', 'Ravi Kumar') ->> 'ok')::boolean is not false then raise exception 'FAIL 3: expired link decides'; end if;
  -- a decline ends the application
  insert into hr.offer_link (org_id, offer_id, token_hash, expires_at) values (o1, ofr2, encode(extensions.digest(repeat('b', 48), 'sha256'), 'hex'), now() + interval '1 day');
  j := hr.public_offer_decide(sub1, repeat('b', 48), 'declined', 'Ravi Kumar');
  if (j ->> 'ok')::boolean is not true or (select stage from hr.application where id = app2) <> 'withdrawn' then raise exception 'FAIL 3: decline did not close the application'; end if;
  -- the lock after too many wrong names
  insert into hr.offer_link (org_id, offer_id, token_hash, expires_at, failed_tries) values (o1, ofr2, encode(extensions.digest(repeat('c', 48), 'sha256'), 'hex'), now() + interval '1 day', 8);
  if (hr.public_offer_decide(sub1, repeat('c', 48), 'accepted', 'Ravi Kumar') ->> 'ok')::boolean is not false then raise exception 'FAIL 3: locked link decides'; end if;
  -- no public access
  if has_function_privilege('anon', 'hr.public_offer_decide(text,text,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'hr.public_offer_view(text,text)', 'execute')
     or has_function_privilege('anon', 'hr.public_status(text,text,text,text)', 'execute') then raise exception 'FAIL 3: public functions are open to logins or visitors'; end if;

  -- ============================================================ 4. erase with confirmation
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.erase_applicant_confirmed(%s, %L)', ap2, 'yes')) is not true then raise exception 'FAIL 4: erased without the confirmation word'; end if;
  if not exists (select 1 from hr.applicant where id = ap2) then raise exception 'FAIL 4: erased anyway'; end if;
  perform hr.erase_applicant_confirmed(ap2, ' erase ');
  if exists (select 1 from hr.applicant where id = ap2) then raise exception 'FAIL 4: confirmed erase did nothing'; end if;
  reset role;

  -- ============================================================ 5. internal job board
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.internal_openings(o1);
  if jsonb_array_length(j) <> 2 then raise exception 'FAIL 5: an employee should see both open posts, saw %', jsonb_array_length(j); end if;
  perform hr.apply_internal(op2, 'I would like to move');
  if pg_temp.denied(format('select hr.apply_internal(%s, null)', op2)) is not true then raise exception 'FAIL 5: applied twice'; end if;
  if (select count(*) from jsonb_array_elements(hr.internal_openings(o1)) x where x ->> 'my_stage' = 'applied') <> 1 then raise exception 'FAIL 5: own application not shown'; end if;
  if pg_temp.denied(format('select hr.apply_internal(%s, null)', opx)) is not true then raise exception 'FAIL 5: applied to another organisation'; end if;
  reset role;
  if (select source from hr.applicant where org_id = o1 and lower(email) = 'staff@example.org') <> 'internal' then raise exception 'FAIL 5: source not internal'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if jsonb_array_length(hr.internal_openings(o1)) <> 0 then raise exception 'FAIL 5: an outsider sees the internal board'; end if;
  reset role;

  -- ============================================================ 6. candidate status page
  select status_ref into ref from hr.application where id = app1;
  if hr.apply_ref(app1) <> ref then raise exception 'FAIL 6: real reference not returned'; end if;
  if hr.apply_ref(null) !~ '^[A-HJ-NP-Z2-9]{10}$' then raise exception 'FAIL 6: look-alike reference malformed'; end if;
  j := hr.public_status(sub1, ' ASHA@example.org ', lower(ref), '9.9.9.9');
  if (j ->> 'found')::boolean is not true or j ->> 'post' <> 'Public post' then raise exception 'FAIL 6: status not found (%)', j; end if;
  if j::text like '%Asha%' or j::text like '%asha@%' then raise exception 'FAIL 6: status gives back personal details'; end if;
  if hr.public_status(sub1, 'nobody@example.org', ref, '9.9.9.9') <> hr.public_status(sub1, 'asha@example.org', 'AAAAAAAAAA', '9.9.9.9')
     or hr.public_status(sub1, 'nobody@example.org', ref, '9.9.9.9') <> jsonb_build_object('found', false)
     or hr.public_status('no-such-sub', 'asha@example.org', ref, '9.9.9.9') <> jsonb_build_object('found', false) then
    raise exception 'FAIL 6: answers differ between a wrong email, a wrong reference and an unknown address';
  end if;
  if hr.public_status(sub2, 'asha@example.org', ref, '9.9.9.9') <> jsonb_build_object('found', false) then raise exception 'FAIL 6: reference worked on another organisation'; end if;
  for n in 1..12 loop perform hr.public_status(sub1, 'x@example.org', 'BBBBBBBBBB', '8.8.8.8'); end loop;
  if (hr.public_status(sub1, 'asha@example.org', ref, '8.8.8.8') ->> 'limited')::boolean is not true then raise exception 'FAIL 6: no limit on tries'; end if;

  -- ============================================================ 7. data export and protection page
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.employee_data_export(eb, 'json');
  if j -> 'employee' ->> 'full_name' <> 'Staff Person' or j -> 'employee' ? 'user_id' then raise exception 'FAIL 7: own export wrong'; end if;
  if pg_temp.denied(format('select hr.employee_data_export(%s, %L)', ec, 'json')) is not true then raise exception 'FAIL 7: exported a colleague''s data'; end if;
  if pg_temp.denied(format('select hr.data_inventory(%L)', o1)) is not true then raise exception 'FAIL 7: employee read the inventory'; end if;
  if pg_temp.denied(format('select hr.set_candidate_retention(%L, 6)', o1)) is not true then raise exception 'FAIL 7: employee changed retention'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  j := hr.employee_data_export(ec, 'csv');
  if j -> 'employee' ->> 'code' <> 'E3' then raise exception 'FAIL 7: HR export wrong'; end if;
  perform hr.set_candidate_retention(o1, 6);
  if (hr.data_inventory(o1) ->> 'retention_months')::int <> 6 or (hr.data_inventory(o1) ->> 'employees_current')::int <> 3 then raise exception 'FAIL 7: inventory wrong'; end if;
  if pg_temp.denied(format('select hr.set_candidate_retention(%L, 0)', o1)) is not true then raise exception 'FAIL 7: zero months accepted'; end if;
  reset role;
  if (select count(*) from hr.access_event where org_id = o1 and kind = 'export' and entity = 'employee_data') <> 2 then raise exception 'FAIL 7: exports not logged'; end if;

  -- clean up
  delete from core.organisation where id in (o1, o2, o3);
  raise notice 'HR LEFTOVERS TESTS PASSED';
end $$;

rollback;
