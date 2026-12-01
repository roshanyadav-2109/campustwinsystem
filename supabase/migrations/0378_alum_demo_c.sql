-- Eternity Alumni, package C demo content (0378): alum.demo_extend_c(p_org, p_users) is called by the nightly demo rebuild (0373) after
-- demo_extend_a. It adds to the made-up network: batch groups with wall posts, ticket tiers and registrations on the events, a public
-- event, jobs with a pending post and a referral, mentors with pairs and sessions, businesses with offers, yearbook entries.
-- Runs as the database owner; nothing here sends email or charges anything (paid tickets stay switched off).
begin;

create or replace function alum.demo_extend_c(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_admin uuid := (p_users ->> 'admin')::uuid; u_alum uuid := (p_users ->> 'alumnus')::uuid;
  v_me bigint; ids bigint[]; ev_reunion bigint; ev_talk bigint; ev_open bigint; tk_alum bigint; ch record; n int := 0;
  b1 bigint; b2 bigint; b3 bigint; q1 bigint; pr bigint; j1 bigint;
begin
  perform alum._demo_as(null);
  select id into v_me from alum.member where org_id = p_org and user_id = u_alum;
  select coalesce(array_agg(id order by id), '{}') into ids from (select id from alum.member where org_id = p_org and status = 'verified' and kind = 'alumnus' order by id limit 60) x;
  if cardinality(ids) < 10 then return; end if;

  insert into alum.community_setting (org_id, paid_tickets, guest_registration, jobs_auto_approve, mentoring_on) values (p_org, false, true, false, true) on conflict (org_id) do nothing;

  -- batch groups, made the way the office makes them
  perform alum._demo_as(u_admin);
  perform alum.chapter_sync_batches(p_org);
  perform alum._demo_as(null);
  for ch in select id, name from alum.chapter where org_id = p_org and status = 'active' order by id limit 4 loop
    insert into alum.group_post (org_id, chapter_id, member_id, kind, body, pinned, status) values
      (p_org, ch.id, ids[1], 'announcement', 'Welcome to ' || ch.name || '. Introduce yourself and say what you are working on.', true, 'visible'),
      (p_org, ch.id, ids[2], 'post', 'Who is up for a catch-up next month? Reply here and we will fix a date.', false, 'visible'),
      (p_org, ch.id, ids[3], 'post', 'Sharing a useful read on career moves after ten years in the industry. Happy to talk about it.', false, 'visible');
    insert into alum.group_post (org_id, chapter_id, member_id, parent_id, body)
      select p_org, ch.id, ids[4], p.id, 'Count me in.' from alum.group_post p where p.chapter_id = ch.id and p.body like 'Who is up%' limit 1;
    insert into alum.chapter_member (org_id, chapter_id, member_id) select p_org, ch.id, x from unnest(ids[1:12]) x on conflict do nothing;
    n := n + 1;
  end loop;
  insert into alum.chapter_member (org_id, chapter_id, member_id, role) select p_org, c.id, v_me, 'member' from alum.chapter c where c.org_id = p_org and c.status = 'active' order by c.id limit 2 on conflict do nothing;

  -- events: tiers, registrations, a public open day, a reunion committee
  select id into ev_reunion from alum.event where org_id = p_org and title like 'Annual alumni reunion%' limit 1;
  select id into ev_talk from alum.event where org_id = p_org and title like 'Career talk%' limit 1;
  if ev_reunion is not null then
    update alum.event set kind = 'reunion', visibility = 'public', max_guests = 3, batch_year = 2014, waitlist = true, ends_at = starts_at + interval '8 hours' where id = ev_reunion;
    insert into alum.ticket_type (org_id, event_id, name, price, qty, member_only, position) values
      (p_org, ev_reunion, 'Alumni', 0, 250, true, 1), (p_org, ev_reunion, 'Guest', 0, 100, false, 2), (p_org, ev_reunion, 'Family', 500, 100, false, 3);
    select id into tk_alum from alum.ticket_type where event_id = ev_reunion and name = 'Alumni';
    insert into alum.registration (org_id, event_id, member_id, ticket_type_id, guests, status)
      select p_org, ev_reunion, x, tk_alum, (x % 3)::int, 'confirmed' from unnest(ids[1:30]) x on conflict do nothing;
    insert into alum.event_committee (org_id, event_id, member_id, role) values (p_org, ev_reunion, ids[1], 'Convenor'), (p_org, ev_reunion, ids[2], 'Treasurer'), (p_org, ev_reunion, ids[3], 'Hospitality') on conflict do nothing;
  end if;
  if ev_talk is not null then
    update alum.event set kind = 'webinar', meet_provider = 'own', ends_at = starts_at + interval '1 hour' where id = ev_talk;
    insert into alum.registration (org_id, event_id, member_id, status) select p_org, ev_talk, x, 'confirmed' from unnest(ids[5:25]) x on conflict do nothing;
  end if;
  insert into alum.event (org_id, title, starts_at, ends_at, venue, description, capacity, kind, visibility, max_guests, status)
  values (p_org, 'Campus open day for alumni families', now() + interval '33 days', now() + interval '33 days' + interval '5 hours', 'Eternity College campus, Bengaluru',
          'Bring your family, see the new labs and meet today''s students. Open to everyone; register as a guest.', 150, 'campus_visit', 'public', 4, 'published')
  returning id into ev_open;
  insert into alum.ticket_type (org_id, event_id, name, price, qty, member_only, position) values (p_org, ev_open, 'Alumni', 0, null, true, 1), (p_org, ev_open, 'Guest', 0, 100, false, 2);
  insert into alum.registration (org_id, event_id, guest_name, guest_email, ticket_type_id, status)
    select p_org, ev_open, 'Guest ' || g, 'guest' || g || '@alum-demo.example.test', (select id from alum.ticket_type where event_id = ev_open and name = 'Guest'), 'confirmed' from generate_series(1, 6) g;

  -- jobs: tag the office posts, one waiting post from the demo alumnus, a referral offer and a request
  update alum.job set industry = 'Technology', remote = 'hybrid', experience = '2 to 4 years' where org_id = p_org and company = 'Zoho';
  update alum.job set industry = 'Banking', job_type = 'internship', experience = 'Freshers' where org_id = p_org and company = 'HDFC Bank';
  insert into alum.job (org_id, title, company, location, apply_url, description, job_type, industry, remote, member_id)
  values (p_org, 'Referral: product analyst roles', 'Zoho', 'Chennai', null, 'I can refer strong candidates for product analyst openings. Send a short note about yourself.', 'referral_offer', 'Technology', 'onsite', ids[6])
  returning id into j1;
  perform alum._demo_as(u_alum);
  insert into alum.job (org_id, title, company, location, description, job_type, industry, remote, member_id)
  values (p_org, 'Junior designer', 'Studio North', 'Bengaluru', 'Looking for a junior designer. This post waits for the alumni office to approve it.', 'job', 'Design', 'onsite', v_me);
  perform alum._demo_as(null);
  insert into alum.referral_request (org_id, job_id, member_id, message, status) values (p_org, j1, ids[7], 'Final-year student, interested in analytics. Happy to share my CV.', 'pending') on conflict do nothing;
  insert into alum.saved_job (org_id, job_id, member_id) select p_org, j.id, v_me from alum.job j where j.org_id = p_org and j.moderation = 'approved' limit 2 on conflict do nothing;

  -- mentoring: six mentors, a request with suggestions, an active pair with sessions, a programme
  insert into alum.mentor_program (org_id, name, starts_on, ends_on) values (p_org, 'Career mentoring ' || extract(year from now())::int, current_date - 30, current_date + 150);
  insert into alum.mentor_profile (org_id, member_id, topics, about, availability, capacity)
  select p_org, x, case (x % 3) when 0 then array['career choices', 'interview preparation'] when 1 then array['higher studies', 'research'] else array['starting a business', 'leadership'] end,
         'Happy to share what I learnt in my first ten years of work.', 'Weekends', 2 from unnest(ids[8:13]) x on conflict do nothing;
  insert into alum.mentee_request (org_id, member_id, topic, message) values (p_org, v_me, 'career choices', 'I am deciding between product and engineering.') returning id into q1;
  insert into alum.mentor_pair (org_id, program_id, mentor_id, mentee_id, status, started_at, goals)
  select p_org, (select id from alum.mentor_program where org_id = p_org limit 1), ids[8], ids[14], 'active', now() - interval '40 days', 'Prepare for campus-to-corporate transition' returning id into pr;
  insert into alum.mentor_session (org_id, pair_id, scheduled_at, mode, minutes, status, created_by) values
    (p_org, pr, now() - interval '20 days', 'online', 45, 'done', ids[14]), (p_org, pr, now() + interval '6 days', 'online', 30, 'planned', ids[14]);

  -- business connect
  insert into alum.business (org_id, member_id, name, industry, description, city, website, contact_email, status) values
    (p_org, ids[15], 'Northwind Analytics', 'Data and analytics', 'Dashboards and data pipelines for small and mid-sized companies, run by two alumni.', 'Bengaluru', 'https://example.com/northwind', 'hello@northwind.example.test', 'approved') returning id into b1;
  insert into alum.business (org_id, member_id, name, industry, description, city, status) values
    (p_org, ids[16], 'Green Leaf Cafe', 'Food and hospitality', 'A neighbourhood cafe near the campus gate.', 'Bengaluru', 'approved') returning id into b2;
  insert into alum.business (org_id, member_id, name, industry, description, city, status) values
    (p_org, ids[17], 'Brightpath Tutors', 'Education', 'Maths and science tutoring for school students.', 'Mysuru', 'pending') returning id into b3;
  insert into alum.business_offer (org_id, business_id, kind, title, body, benefit, valid_until, status) values
    (p_org, b1, 'service', 'Hire an alumnus: a dashboard in two weeks', 'Fixed-price starter dashboards for alumni-run businesses.', null, null, 'approved'),
    (p_org, b2, 'offer', 'Alumni breakfast discount', 'Show your alumni card at the counter.', '15% off', current_date + 90, 'approved');

  -- yearbook: the demo alumnus''s batch and 2014
  insert into alum.yearbook (org_id, batch_year, title, intro) values (p_org, 2016, 'Batch of 2016', 'Our four years in a few lines.') on conflict do nothing;
  insert into alum.yearbook (org_id, batch_year, title) values (p_org, 2014, 'Batch of 2014') on conflict do nothing;
  insert into alum.yearbook_entry (org_id, yearbook_id, member_id, kind, body, status)
  select p_org, y.id, m.id, case when m.id % 2 = 0 then 'message' else 'memory' end,
         case when m.id % 2 = 0 then 'Thank you all for four unforgettable years. Stay in touch!' else 'Late-night practicals, canteen chai and the farewell day I will never forget.' end, 'approved'
  from alum.yearbook y join alum.member m on m.org_id = y.org_id and m.batch_year = y.batch_year and m.status = 'verified' and m.kind = 'alumnus'
  where y.org_id = p_org and y.batch_year in (2014, 2016) and m.id <> v_me;
  insert into alum.yearbook_entry (org_id, yearbook_id, member_id, kind, body, status)
  select p_org, y.id, v_me, 'message', 'My message to the batch of 2016. This one is waiting for the organisers to approve it.', 'pending' from alum.yearbook y where y.org_id = p_org and y.batch_year = 2016;
exception when others then
  perform alum._demo_as(null);
  raise;
end $fn$;
revoke all on function alum.demo_extend_c(uuid, jsonb) from public, anon, authenticated, service_role;

commit;
