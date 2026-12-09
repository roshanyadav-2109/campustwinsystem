-- Eternity Alumni self-test. Acts as four real logins (an admin, an editor, a
-- verified alumnus, and the admin of another organisation) inside one
-- transaction that always ends with an exception, so nothing is kept.
-- Success: 'ALUM_TEST_PASSED'.
do $$
declare
  ua uuid; ub uuid; uc uuid; ud uuid; ec text;
  a uuid; b uuid;
  m_c bigint; m_other bigint; m_pending bigint; ev bigint; jb bigint; camp bigint; camp2 bigint; dn bigint; dn2 bigint;
  n int; t text; ok boolean;
begin
  -- its own four logins (the oldest real logins may carry roles elsewhere that change the answers)
  ua := gen_random_uuid(); ub := gen_random_uuid(); uc := gen_random_uuid(); ud := gen_random_uuid(); ec := 'qa-alum-' || left(uc::text, 8) || '@example.com';
  insert into auth.users (id, email, instance_id, aud, role) values
    (ua, 'qa-alum-' || left(ua::text, 8) || '@example.com', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ub, 'qa-alum-' || left(ub::text, 8) || '@example.com', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uc, ec, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ud, 'qa-alum-' || left(ud::text, 8) || '@example.com', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  insert into core.organisation (name, kind) values ('Alum Test One', 'college') returning id into a;
  insert into core.organisation (name, kind) values ('Alum Test Two', 'college') returning id into b;
  insert into core.subscription (org_id, product_code, status) values (a, 'alumni', 'active'), (b, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role) values (a, ua, 'owner'), (b, ud, 'owner')
    on conflict (org_id, user_id) do update set role = excluded.role;
  insert into alum.team (org_id, user_id, role) values (a, ub, 'editor');

  -- ------------------------------------------------------------ admin
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(a) <> 'admin' then raise exception 'FAIL 1: owner is not alumni admin'; end if;
  perform alum.setup(a);
  perform alum.setup(a);
  select count(*) into n from alum.settings where org_id = a;
  if n <> 1 then raise exception 'FAIL 1: settings rows %', n; end if;
  update alum.settings set reg_80g = 'AAATA1234FF20214', pan = 'AAATA1234F' where org_id = a;
  reset role;

  -- ------------------------------------------------------------ editor adds alumni
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(a) <> 'editor' then raise exception 'FAIL 2: editor role wrong'; end if;
  insert into alum.member (org_id, full_name, email, batch_year, programme, status, source)
    values (a, 'Verified Alum', upper(ec), 2015, 'B.Com', 'verified', 'import') returning id into m_c;
  select count(*) into n from alum.member where id = m_c and user_id = uc and email = lower(ec);
  if n <> 1 then raise exception 'FAIL 2: verified record not linked to its login'; end if;
  insert into alum.member (org_id, full_name, batch_year, programme, status, company) values (a, 'Listed Alum', 2016, 'BBA', 'verified', 'Infosys') returning id into m_other;
  insert into alum.member (org_id, full_name, email, batch_year, status, source) values (a, 'Pending Alum', 'pending.alum@example.com', 2020, 'pending', 'self') returning id into m_pending;
  begin
    insert into alum.member (org_id, full_name, email) values (a, 'Duplicate', 'PENDING.ALUM@example.com');
    raise exception 'FAIL 3: duplicate email accepted';
  exception when unique_violation then null;
  end;

  -- 0366: only the office admin (or a chapter admin) creates events; the legacy editor is refused
  begin
    insert into alum.event (org_id, title, starts_at, venue) values (a, 'Editor event', now() + interval '20 days', 'Main hall');
    raise exception 'FAIL 2: legacy editor created an event';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- (since the alumni packages (0366 onwards) campaigns, jobs and donations are office work too: the admin carries on from here)
  insert into alum.event (org_id, title, starts_at, venue, status) values (a, 'Annual reunion', now() + interval '20 days', 'Main hall', 'published') returning id into ev;
  insert into alum.campaign (org_id, title, goal, fund_type) values (a, 'Library fund', 500000, 'specific') returning id into camp;
  insert into alum.campaign (org_id, title, eligible_80g) values (a, 'Reunion tickets', false) returning id into camp2;
  insert into alum.job (org_id, title, company) values (a, 'Staff job', 'College') returning id into jb;

  -- donations: the 80G rules (0369: recorded only through alum.record_donation by the owner or finance role; no direct writes)
  select x.id into dn from alum.record_donation(a, camp, m_c, 'Verified Alum', null, 'abcde1234f', null, null, 5000, 'upi', null, current_date) x;
  select receipt_number into t from alum.donation where id = dn;
  if t <> '80G/' || alum.fy(current_date) || '/0001' then raise exception 'FAIL 4: receipt %', t; end if;
  select x.id into dn2 from alum.record_donation(a, camp, null, 'Cash Donor', null, 'ABCDE1234F', null, null, 5000, 'cash', null, current_date) x;
  select eligible_80g, not_eligible_why into ok, t from alum.donation where id = dn2;
  if ok or t not like 'Cash donations above%' then raise exception 'FAIL 5: cash over 2,000 got 80G (%)', t; end if;
  select x.id into dn2 from alum.record_donation(a, camp, null, 'No PAN', null, null, null, null, 1000, 'upi', null, current_date) x;
  select not_eligible_why into t from alum.donation where id = dn2;
  if t not like '%PAN%' then raise exception 'FAIL 5: missing PAN not caught (%)', t; end if;
  select x.id into dn2 from alum.record_donation(a, camp2, null, 'Ticket', null, 'ABCDE1234F', null, null, 1000, 'upi', null, current_date) x;
  select eligible_80g into ok from alum.donation where id = dn2;
  if ok then raise exception 'FAIL 5: non-80G campaign issued a receipt'; end if;
  begin
    perform alum.record_donation(a, camp, null, 'Foreign', null, null, null, 'foreign', 100, 'bank_transfer', null, current_date);
    raise exception 'FAIL 6: foreign donation accepted without FCRA';
  exception when raise_exception then
    if sqlerrm not like '%FCRA%' then raise; end if;
  end;
  begin
    update alum.donation set amount = 1 where id = dn;
    raise exception 'FAIL 7: recorded donation edited';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from alum.donation where id = dn2;
    raise exception 'FAIL 7: donation deleted';
  exception when insufficient_privilege then null;
  end;
  reset role;
  begin
    update alum.donation set amount = 1 where id = dn;
    raise exception 'FAIL 7: recorded donation edited (owner of the tables)';
  exception when raise_exception then
    if sqlerrm not like '%cannot be changed%' then raise; end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.cancel_donation(a, dn2, 'QA cancel');
  select count(*) into n from alum.donation where id = dn2 and status = 'cancelled' and cancelled_at is not null;
  if n <> 1 then raise exception 'FAIL 7: cancel did not record'; end if;
  reset role;

  -- the editor cannot change who is on the team
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into alum.team (org_id, user_id, role) values (a, ud, 'admin');
    raise exception 'FAIL 8: editor added an admin';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- ------------------------------------------------------------ verified alumnus
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.role(a) <> 'member' then raise exception 'FAIL 9: alumnus role is %', alum.role(a); end if;
  -- 0364: an alumnus reads only their own row from the table; the directory goes through alum.directory_v2 (per-field privacy)
  select count(*) into n from alum.member where org_id = a;
  if n <> 1 or not exists (select 1 from alum.member where id = m_c) then raise exception 'FAIL 9: alumnus sees % records directly (expected only their own)', n; end if;
  select count(*) into n from alum.member where id = m_pending;
  if n <> 0 then raise exception 'FAIL 9: alumnus sees a pending request'; end if;
  update alum.member set city = 'Pune', company = 'TCS' where id = m_c;
  select count(*) into n from alum.member where id = m_c and city = 'Pune';
  if n <> 1 then raise exception 'FAIL 10: alumnus could not edit own profile'; end if;
  begin
    update alum.member set batch_year = 1999 where id = m_c;
    raise exception 'FAIL 10: alumnus changed own batch';
  exception when raise_exception then
    if sqlerrm not like '%alumni office%' then raise; end if;
  end;
  update alum.member set city = 'Hacked' where id = m_other;
  select count(*) into n from alum.member where id = m_other and city = 'Hacked';
  if n <> 0 then raise exception 'FAIL 10: alumnus edited someone else'; end if;
  -- 0366: registrations replace the RSVP; an alumnus registers only themselves through alum.event_register (no direct writes)
  perform alum.event_register(ev);
  if not exists (select 1 from alum.registration where event_id = ev and member_id = m_c) then raise exception 'FAIL 11: own registration missing'; end if;
  begin
    insert into alum.rsvp (org_id, event_id, member_id, status) values (a, ev, m_other, 'going');
    raise exception 'FAIL 11: RSVP for someone else';
  exception when insufficient_privilege then null;
  end;
  insert into alum.job (org_id, title, company, member_id) values (a, 'Analyst', 'TCS', m_c);
  begin
    insert into alum.job (org_id, title, company, member_id) values (a, 'Fake', 'X', m_other);
    raise exception 'FAIL 12: job posted as someone else';
  exception when insufficient_privilege then null;
  end;
  update alum.job set title = 'Hijacked' where id = jb;
  select count(*) into n from alum.job where id = jb and title = 'Hijacked';
  if n <> 0 then raise exception 'FAIL 12: alumnus edited a staff job'; end if;
  select count(*) into n from alum.donation where org_id = a;
  if n <> 1 then raise exception 'FAIL 13: alumnus sees % donations (only their own)', n; end if;
  begin
    insert into alum.donation (org_id, campaign_id, donor_name, amount, mode, donated_on) values (a, camp, 'Self', 1, 'upi', current_date);
    raise exception 'FAIL 13: alumnus recorded a donation';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- ------------------------------------------------------------ outsiders
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.member where org_id = a;
  if n <> 0 then raise exception 'FAIL 14: other organisation sees % alumni', n; end if;
  select count(*) into n from alum.donation where org_id = a;
  if n <> 0 then raise exception 'FAIL 14: other organisation sees donations'; end if;
  reset role;
  begin
    set local role anon;
    perform 1 from alum.member limit 1;
    raise exception 'FAIL 15: anon can read alumni';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- 16. the shared Google sign-in recognises the verified alumnus
  if core.login_for_email(ec) is distinct from uc then raise exception 'FAIL 16: alumnus not recognised for sign-in'; end if;

  -- 17. removing the organisation cascades
  delete from core.organisation where id = a;
  select count(*) into n from alum.donation where org_id = a;
  if n <> 0 then raise exception 'FAIL 17: donations left behind'; end if;

  raise exception 'ALUM_TEST_PASSED';
end $$;
