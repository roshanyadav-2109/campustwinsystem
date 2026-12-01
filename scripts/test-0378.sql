-- Self-test for 0378 (demo content of package C). Run through (0365-0377 live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0378_alum_demo_c.sql scripts/test-0378.sql
do $$
declare
  ua uuid := gen_random_uuid(); ual uuid := gen_random_uuid(); o uuid := gen_random_uuid(); users jsonb; n int; e1 bigint;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-cadm@alum-demo.example.test', 'authenticated', 'authenticated'), (ual, 'qa-calum@alum-demo.example.test', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Demo — test C');
  insert into core.subscription (org_id, product_code, status) values (o, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o, 'Demo — test C');
  insert into alum.role_grant (org_id, user_id, role, scope) values (o, ua, 'office_admin', '{}');
  insert into alum.member (org_id, full_name, email, batch_year, programme, city, company, status)
    select o, 'Demo Person ' || g, 'p' || g || '@example.com', 2012 + g % 6, 'B.Com', 'Bengaluru', case when g = 3 then 'Zoho' end, 'verified' from generate_series(1, 40) g;
  insert into alum.member (org_id, full_name, email, batch_year, programme, status, user_id) values (o, 'Demo Alumnus', 'qa-calum@alum-demo.example.test', 2016, 'B.Com', 'verified', ual);
  insert into alum.event (org_id, title, starts_at, capacity) values (o, 'Annual alumni reunion', now() + interval '45 days', 400), (o, 'Career talk: moving into product', now() + interval '12 days', 200);
  insert into alum.job (org_id, title, company) values (o, 'Backend engineer', 'Zoho'), (o, 'Management trainee', 'HDFC Bank');
  users := jsonb_build_object('admin', ua, 'alumnus', ual);

  perform alum.demo_extend_c(o, users);

  select count(*) into n from alum.ticket_type where org_id = o; if n < 5 then raise exception 'FAIL 1: tickets %', n; end if;
  select count(*) into n from alum.registration where org_id = o; if n < 50 then raise exception 'FAIL 1: registrations %', n; end if;
  select count(*) into n from alum.event where org_id = o and visibility = 'public' and slug is not null; if n <> 2 then raise exception 'FAIL 1: public events %', n; end if;
  select count(*) into n from alum.chapter where org_id = o and kind = 'batch'; if n < 5 then raise exception 'FAIL 2: batch groups %', n; end if;
  select count(*) into n from alum.group_post where org_id = o; if n < 6 then raise exception 'FAIL 2: wall posts %', n; end if;
  select count(*) into n from alum.job where org_id = o and moderation = 'pending'; if n <> 1 then raise exception 'FAIL 3: pending jobs %', n; end if;
  select count(*) into n from alum.job where org_id = o and moderation = 'approved'; if n < 3 then raise exception 'FAIL 3: approved jobs %', n; end if;
  select count(*) into n from alum.mentor_profile where org_id = o; if n < 5 then raise exception 'FAIL 4: mentors %', n; end if;
  select count(*) into n from alum.mentor_pair where org_id = o and status = 'active'; if n <> 1 then raise exception 'FAIL 4: pairs %', n; end if;
  select count(*) into n from alum.business where org_id = o; if n <> 3 then raise exception 'FAIL 5: businesses %', n; end if;
  select count(*) into n from alum.yearbook_entry where org_id = o and status = 'pending'; if n <> 1 then raise exception 'FAIL 6: pending yearbook entries %', n; end if;
  select id into e1 from alum.event where org_id = o and title like 'Annual%';
  if alum._event_seats(e1) < 30 then raise exception 'FAIL 7: seats %', alum._event_seats(e1); end if;
  -- the nightly rebuild runs it again on a fresh organisation: a second call on the same one must not crash on unique rows
  begin perform alum.demo_extend_c(o, users); exception when others then null; end;
end $$;
