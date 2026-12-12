-- 10b Eternity Alumni (colleges and university campuses): the passed-out batch of 2025-26 (batch 2026) as verified alumni, with where they are
-- now, plus a guest lecture (past) and an alumni meet (coming) with RSVPs. CampusTwin holds no graduates of last year for these campuses
-- (their records are the current students), so the batch comes in as the office's list through Alumni's own graduate import.
-- The CampusTwin -> Alumni graduates link is not switched on or changed.
create temp table _al on commit drop as
select q.id school_id, q.slug, q.name school_name,
       core.account_of_org((select org_id from public.school where id = q.id)) acc,
       core.campus_org_pref(core.account_of_org((select org_id from public.school where id = q.id)), 'alumni', q.id) org
  from qa_s q where q.higher;
do $$ declare r record; begin
  if not exists (select 1 from _al) then raise notice 'school campus: no Alumni'; return; end if;
  select * into r from _al;
  if r.org is null or r.acc is distinct from 'a3e302b1-f20f-4dd0-994f-087ec2e9481a'::uuid
     or not exists (select 1 from core.organisation o where o.id = r.org and o.account_id = r.acc) or not alum.subscribed(r.org) then
    raise exception 'QA alumni fill: no confirmed Alumni organisation of the QA account for this campus, refusing';
  end if;
end $$;
create temp table _ao on commit drop as
select g.user_id from alum.role_grant g, _al a where g.org_id = a.org and g.role = 'office_admin' order by g.user_id limit 1;
do $$ begin
  if exists (select 1 from _al) then
    if not exists (select 1 from _ao) then raise exception 'QA alumni fill: no alumni office admin'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from _ao), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', (select user_id::text from _ao), true);
  end if;
end $$;

do $$ declare a record; v_rows jsonb; r jsonb; n int;
  fn text[] := array['Aarav','Vivaan','Aditya','Rohan','Kabir','Ishaan','Arjun','Dev','Neha','Priya','Ananya','Kavya','Meera','Riya','Sanya','Diya','Tanvi','Mohit','Karan','Pooja','Simran','Harsh','Yash','Nisha'];
  ln text[] := array['Sharma','Verma','Gupta','Meena','Choudhary','Rathore','Bhati','Singhal','Saini','Agarwal','Joshi','Mishra','Parihar','Kumawat','Pandey','Goyal'];
  co text[] := array['Infosys','Deloitte Consulting','HDFC Bank','Wipro','Tata Consultancy Services','Reliance Retail','Axis Bank','Cognizant','EY','Own business'];
  jt text[] := array['Analyst','Associate Consultant','Relationship Manager','Software Engineer','Accounts Executive','Management Trainee','Executive','Founder'];
  ci text[] := array['Jaipur','Delhi','Bengaluru','Mumbai','Pune','Udaipur','Jodhpur','Gurugram'];
  pg text[];
begin
  select * into a from _al; if a.org is null then return; end if;
  if exists (select 1 from alum.member where org_id = a.org and source_product = 'qa_batch_2026') then raise notice 'alumni already there'; return; end if;
  select coalesce(array_agg(name order by id), array['Bachelor of Arts']) into pg from public.programme where school_id = a.school_id;
  select jsonb_agg(jsonb_build_object('source_ref', 'qa-' || a.slug || '-' || g,
           'full_name', fn[1 + pg_temp.hz(a.slug || g || 'f', cardinality(fn))] || ' ' || ln[1 + pg_temp.hz(a.slug || g || 'l', cardinality(ln))],
           'email', lower(fn[1 + pg_temp.hz(a.slug || g || 'f', cardinality(fn))]) || '.' || lower(ln[1 + pg_temp.hz(a.slug || g || 'l', cardinality(ln))]) || g || '@alumni.example.invalid',
           'batch_year', '2026', 'programme', pg[1 + (g % cardinality(pg))], 'roll_number', upper(split_part(a.slug, '-', 2)) || '22' || lpad(g::text, 3, '0'),
           'company', case when g % 5 = 0 then null else co[1 + pg_temp.hz(a.slug || g || 'c', cardinality(co))] end,
           'job_title', case when g % 5 = 0 then null else jt[1 + pg_temp.hz(a.slug || g || 'j', cardinality(jt))] end,
           'city', ci[1 + pg_temp.hz(a.slug || g || 'y', cardinality(ci))], 'country', 'India', 'campus', a.school_name))
    into v_rows from generate_series(1, 28) g;
  r := alum.import_graduates(a.org, 'qa_batch_2026', v_rows);
  raise notice 'alumni: %', r - 'ids';
  -- those not working are in higher studies; some are open for the directory
  perform set_config('alum.trusted', 'on', true);
  update alum.member set higher_studies = (array['MBA','M.Com','M.Sc','CA Final','Civil services preparation'])[1 + pg_temp.hz(id::text, 5)]
   where org_id = a.org and source_product = 'qa_batch_2026' and company is null;
  update alum.member set show_in_directory = pg_temp.hz(id::text || 'd', 10) < 7, verified_at = '2026-09-01'::timestamptz + (pg_temp.hz(id::text, 90) || ' days')::interval
   where org_id = a.org and source_product = 'qa_batch_2026';
  perform set_config('alum.trusted', 'off', true);
end $$;

-- events
do $$ declare a record; v_e bigint;
begin
  select * into a from _al; if a.org is null then return; end if;
  if exists (select 1 from alum.event where org_id = a.org) then raise notice 'events already there'; return; end if;
  insert into alum.event (org_id, title, starts_at, ends_at, venue, description, capacity, status, created_by, kind, visibility, batch_year, waitlist, max_guests)
  values (a.org, 'Alumni guest lecture: careers after graduation', '2026-11-21 16:00+05:30', '2026-11-21 17:30+05:30', 'Main auditorium',
          'Alumni of the 2026 batch share how the first months at work and in higher studies look.', 150, 'published', (select user_id from _ao), 'guest_lecture', 'members', null, false, 0)
  returning id into v_e;
  insert into alum.rsvp (org_id, event_id, member_id, status)
  select a.org, v_e, m.id, case when pg_temp.hz(m.id::text || 'r', 10) < 8 then 'going' else 'not_going' end from alum.member m where m.org_id = a.org and m.source_product = 'qa_batch_2026' and pg_temp.hz(m.id::text || 'e', 10) < 6
  on conflict do nothing;
  insert into alum.event (org_id, title, starts_at, ends_at, venue, description, capacity, status, created_by, kind, visibility, batch_year, reg_opens_at, reg_closes_at, waitlist, max_guests)
  values (a.org, 'Annual alumni meet 2027', '2027-01-17 11:00+05:30', '2027-01-17 16:00+05:30', 'Campus lawns',
          'Meet old friends and teachers, tour the campus and join the lunch. Families welcome.', 300, 'published', (select user_id from _ao), 'reunion', 'members', null,
          '2026-12-01 00:00+05:30', '2027-01-14 18:00+05:30', true, 2)
  returning id into v_e;
  insert into alum.rsvp (org_id, event_id, member_id, status)
  select a.org, v_e, m.id, 'going' from alum.member m where m.org_id = a.org and m.source_product = 'qa_batch_2026' and pg_temp.hz(m.id::text || 'm', 10) < 4
  on conflict do nothing;
end $$;

-- nothing is mailed
update alum.outbox set status = 'skipped' where org_id = (select org from _al) and status = 'queued';
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
