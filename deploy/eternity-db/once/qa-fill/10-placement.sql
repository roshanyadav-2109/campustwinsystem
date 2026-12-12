-- 10 Eternity Placement (colleges and university campuses): final-year students come in through CampusTwin's own placement feed
-- (public.link_placement_rows -> plc.link_take_students, the same two calls the link dispatcher makes), then companies, drives with
-- rounds, jobs, applications and a few offers / placed students. Nothing is mailed. Campus links are not switched on or changed.
create temp table _pl on commit drop as
select q.id school_id, q.higher,
       core.account_of_org((select org_id from public.school where id = q.id)) acc,
       core.campus_org_pref(core.account_of_org((select org_id from public.school where id = q.id)), 'placement', q.id) org
  from qa_s q where q.higher;
do $$ declare r record; begin
  if not exists (select 1 from _pl) then raise notice 'school campus: no Placement'; return; end if;
  select * into r from _pl;
  if r.org is null or r.acc is distinct from 'a3e302b1-f20f-4dd0-994f-087ec2e9481a'::uuid
     or not exists (select 1 from core.organisation o where o.id = r.org and o.account_id = r.acc) or not plc.subscribed(r.org) then
    raise exception 'QA placement fill: no confirmed Placement organisation of the QA account for this campus, refusing';
  end if;
end $$;
create temp table _tpo on commit drop as
select g.user_id from plc.role_grant g, _pl p where g.org_id = p.org and g.role = 'tpo_head' order by g.user_id limit 1;
do $$ begin
  if exists (select 1 from _pl) then
    if not exists (select 1 from _tpo) then raise exception 'QA placement fill: no placement head'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from _tpo), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', (select user_id::text from _tpo), true);
  end if;
end $$;

-- students from CampusTwin (final year only, as the campus's placement feed rules say)
do $$ declare p record; v_rows jsonb; ids bigint[]; r jsonb;
begin
  select * into p from _pl; if p.org is null then return; end if;
  select array_agg(id) into ids from public.student where school_id = p.school_id and status = 'active';
  v_rows := public.link_placement_rows(p.school_id, ids, core.link_settings(p.acc, 'campustwin_placement_students'));
  if jsonb_array_length(v_rows) > 0 then r := plc.link_take_students(p.org, v_rows); raise notice 'placement students: %', r; end if;
end $$;

-- companies
do $$ declare p record; c record; v_id bigint; n int := 0;
begin
  select * into p from _pl; if p.org is null then return; end if;
  for c in select * from (values
    ('Nexora Technologies', 'Information technology', 'large', 'Bengaluru', 'dream', 'active'),
    ('Kestrel Financial Services', 'Banking and finance', 'enterprise', 'Mumbai', 'regular', 'active'),
    ('Orchid Pharma Labs', 'Pharmaceuticals', 'medium', 'Ahmedabad', 'regular', 'active'),
    ('Brightline Analytics', 'Data and analytics', 'small', 'Jaipur', 'regular', 'active'),
    ('Sundaram Retail Group', 'Retail', 'large', 'Chennai', 'regular', 'invited'),
    ('Helix Robotics', 'Engineering', 'startup', 'Pune', 'super_dream', 'active'),
    ('Greenfield Agro Industries', 'Agriculture', 'medium', 'Udaipur', 'regular', 'prospect')) x(nm, sec, sz, hq, tier, st) loop
    if not exists (select 1 from plc.company where org_id = p.org and lower(name) = lower(c.nm)) then
      v_id := plc.company_save(p.org, null, jsonb_build_object('name', c.nm, 'sector', c.sec, 'size', c.sz, 'hq', c.hq, 'tier', c.tier, 'status', c.st,
                'website', 'https://www.' || lower(split_part(c.nm, ' ', 1)) || '.example.invalid', 'notes', 'Registered for campus recruitment 2026-27.'));
      insert into plc.contact (org_id, company_id, name, role, email, phone, is_primary)
      values (p.org, v_id, (array['Anita Deshmukh','Rohit Malhotra','Sneha Iyer','Karan Bhatia','Meenal Joshi','Arjun Nambiar','Pooja Rawat'])[1 + n % 7], 'Campus hiring lead',
              'hr' || (n + 1) || '@' || lower(split_part(c.nm, ' ', 1)) || '.example.invalid', '98' || lpad((10000000 + n * 1137)::text, 8, '0'), true);
      insert into plc.interaction (org_id, company_id, kind, note, happened_on, by_user)
      values (p.org, v_id, 'call', 'Discussed hiring plan for this season and the preferred dates.', date '2026-08-20' + n * 4, (select user_id from _tpo));
    end if;
    n := n + 1;
  end loop;
end $$;

-- drives, jobs, rounds
do $$ declare p record; d record; v_co bigint; v_dr bigint; v_job bigint; v_rd bigint; v_s plc.drive;
begin
  select * into p from _pl; if p.org is null then return; end if;
  if exists (select 1 from plc.drive where org_id = p.org) then raise notice 'drives already there'; return; end if;
  for d in select * from (values
    ('Nexora Technologies', 'Nexora campus drive: software and support roles', 'on_campus', date '2026-10-14', 'Auditorium', 'Associate Software Engineer', 'job', 450000, 600000, 0, 'completed'),
    ('Kestrel Financial Services', 'Kestrel banking associates drive', 'on_campus', date '2026-11-10', 'Seminar hall', 'Relationship Associate', 'job', 300000, 380000, 0, 'completed'),
    ('Brightline Analytics', 'Brightline analytics trainee drive', 'virtual', date '2026-12-09', 'Online', 'Junior Data Analyst', 'job', 350000, 450000, 0, 'in_progress'),
    ('Helix Robotics', 'Helix Robotics internship drive', 'on_campus', date '2027-01-12', 'Placement cell', 'Engineering Intern', 'internship', null, null, 20000, 'registration_open'),
    ('Orchid Pharma Labs', 'Orchid Pharma quality trainee drive', 'on_campus', date '2027-02-03', 'Placement cell', 'Quality Trainee', 'job', 280000, 340000, 0, 'planned')) x(co, ttl, kind, dt, venue, role, jk, cmin, cmax, stip, st) loop
    select id into v_co from plc.company where org_id = p.org and name = d.co;
    v_dr := plc.drive_save(p.org, null, v_co, jsonb_build_object('title', d.ttl, 'kind', d.kind, 'starts_on', d.dt, 'ends_on', d.dt, 'venue', d.venue,
              'registration_deadline', (now() + interval '3 days'), 'public_mode', 'off', 'instructions', 'Carry your college ID card and two copies of your resume.'));
    v_job := plc.job_save(p.org, null, v_co, jsonb_build_object('title', d.role, 'kind', d.jk, 'location', (select hq from plc.company where id = v_co), 'work_mode', 'onsite',
              'ctc_min', d.cmin, 'ctc_max', d.cmax, 'stipend', nullif(d.stip, 0), 'openings', 10, 'drive_id', v_dr, 'description', 'Open to final-year students as per the placement policy.'));
    perform plc.job_set_status(v_job, 'open');
    if d.st <> 'planned' then perform plc.drive_set_status(v_dr, 'registration_open', null); end if;
    if d.st in ('in_progress', 'completed') then
      -- the registration window is over for these: past deadline, then moved on
      update plc.drive set registration_deadline = d.dt - 3 where id = v_dr;
      perform plc.drive_set_status(v_dr, 'in_progress', null);
      v_rd := plc.round_save(v_dr, null, jsonb_build_object('name', 'Online aptitude test', 'kind', 'aptitude', 'mode', 'online', 'starts_at', d.dt::timestamptz + interval '10 hours', 'elimination', true));
      update plc.round set status = 'done' where id = v_rd;
      v_rd := plc.round_save(v_dr, null, jsonb_build_object('name', 'Technical and HR interview', 'kind', 'technical', 'mode', 'in_person', 'venue', d.venue, 'starts_at', d.dt::timestamptz + interval '1 day 10 hours', 'elimination', true));
      if d.st = 'completed' then update plc.round set status = 'done' where id = v_rd; end if;
      if d.st = 'completed' then perform plc.drive_set_status(v_dr, 'completed', null); end if;
    end if;
    update plc.drive set starts_on = d.dt, ends_on = d.dt where id = v_dr;
  end loop;
end $$;

-- applications and results (office-entered, as an import would do), then offers
do $$ declare p record; a record; v_st text; v_app bigint; v_off bigint; o record; n int := 0;
begin
  select * into p from _pl; if p.org is null then return; end if;
  if exists (select 1 from plc.application where org_id = p.org) then raise notice 'applications already there'; return; end if;
  for a in select j.id job_id, j.title, j.company_id, d.status dst, d.id drive_id, j.ctc_max, j.kind jk, j.location, d.starts_on
             from plc.job j join plc.drive d on d.id = j.drive_id where j.org_id = p.org and j.status = 'open' order by j.id loop
    for o in select s.id sid, row_number() over (order by pg_temp.hz(s.id::text || a.job_id, 1000)) rn from plc.student s where s.org_id = p.org and s.status = 'active' loop
      continue when o.rn > case a.dst when 'completed' then 14 when 'in_progress' then 11 else 8 end;
      v_st := case when a.dst = 'registration_open' then 'registered'
                   when o.rn <= 3 then 'offered' when o.rn <= 6 then 'shortlisted' when o.rn = 7 then 'no_show' when o.rn <= 10 then 'rejected' else 'registered' end;
      if a.dst = 'in_progress' and o.rn <= 3 then v_st := 'shortlisted'; end if;
      insert into plc.application (org_id, job_id, student_id, status, source, status_reason, status_at, applied_at, status_by)
      values (p.org, a.job_id, o.sid, case when v_st = 'offered' then 'shortlisted' else v_st end, 'office',
              case v_st when 'no_show' then 'Did not attend the test' when 'rejected' then 'Not shortlisted after the interview' end,
              (a.starts_on - 2)::timestamptz, (a.starts_on - 10)::timestamptz, (select user_id from _tpo))
      on conflict do nothing returning id into v_app;
      if v_st = 'offered' and v_app is not null and a.dst = 'completed' then
        v_off := plc.record_offer(p.org, v_app, null, null, null, null, a.ctc_max - (o.rn - 1) * 20000, jsonb_build_object('fixed', round(a.ctc_max * 0.85), 'variable', round(a.ctc_max * 0.15)),
                  a.location, a.starts_on + 60, a.starts_on + 3, current_date + 20, null);
        n := n + 1;
        if o.rn <= 2 then perform plc.decide_offer(v_off, true, 'qa-fill', 'Accepted at the placement office (seeded)'); end if;
        if o.rn = 3 and a.starts_on < date '2026-11-01' then perform plc.decide_offer(v_off, false, 'qa-fill', 'Chose to go for higher studies (seeded)'); end if;
        update plc.offer set accept_by = a.starts_on + 14 where id = v_off and status <> 'issued';
      end if;
    end loop;
  end loop;
end $$;

-- nothing is mailed
update plc.outbox set status = 'failed' where org_id = (select org from _pl) and status in ('held', 'queued');
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
