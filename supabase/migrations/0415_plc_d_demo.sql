-- Eternity Placement, package D demo hook (0415): plc.demo_extend_d adds a placement policy, offers, PPOs, internships, outcomes,
-- exam qualifications, an exception and an opt-out request to the demo organisation, through the real functions (as the demo TPO head,
-- coordinator and students), so the demo shows the policy engine and the reports with numbers. Runs inside plc.demo_rebuild (0401)
-- after demo_extend_a/b/c. Made-up data only. Idempotent (create or replace).
begin;

create or replace function plc.demo_extend_d(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_head uuid := (p_users ->> 'head')::uuid; u_stu uuid := (p_users ->> 'student')::uuid; u_placed uuid := (p_users ->> 'placed')::uuid;
  pol bigint; ids bigint[]; s_stu bigint; s_placed bigint; co bigint[]; f bigint; it bigint; i int; today date := (now() at time zone 'Asia/Kolkata')::date;
  ctcs constant numeric[] := array[450000, 520000, 600000, 650000, 720000, 800000, 900000, 1050000, 1200000, 1600000, 2200000, 480000, 560000, 700000];
begin
  select array_agg(c.id order by c.name) into co from plc.company c where c.org_id = p_org;
  if coalesce(array_length(co, 1), 0) = 0 then return; end if;
  select s.id into s_stu from plc.student s where s.org_id = p_org and s.user_id = u_stu;
  select s.id into s_placed from plc.student s where s.org_id = p_org and s.user_id = u_placed;
  select array_agg(s.id order by s.roll_number) into ids from plc.student s
   where s.org_id = p_org and s.user_id is null and s.status = 'active';

  perform plc._demo_as(u_head);
  -- 1. the policy: one offer, dream from 8 LPA, super dream from 15 LPA (final), one upgrade at 1.5x and at least 1.5 LPA more
  pol := plc.save_policy(p_org, null, 'Placement policy ' || extract(year from today)::int || '-' || lpad(((extract(year from today)::int + 1) % 100)::text, 2, '0'),
    extract(year from today)::int - case when extract(month from today) < 6 then 1 else 0 end,
    '{"max_offers":1,"offer_counts_when":"accepted","dream_min_ctc":800000,"super_dream_min_ctc":1500000,"dream_attempts":1,"upgrade_requires_higher_tier":true,
      "hike_multiple":1.5,"hike_min_gap":150000,"super_dream_final":true,"ppo_counts_as_offer":true,"ppo_max":1,"internship_counts_as_offer":false,
      "opt_out_allowed":true,"block_after_reneging":false,"reneging_note":"Accepting an offer and not joining harms the institution''s relationship with the company; speak to the placement office first."}'::jsonb);
  perform plc.activate_policy(pol, today - 60);

  -- 2. the placed demo student: an accepted, verified offer
  if s_placed is not null then
    perform plc._demo_as(u_head);
    f := plc.record_offer(p_org, null, s_placed, co[1], 'offer', 'Associate Software Engineer', 900000, '{"fixed":800000,"variable":100000}', 'Bengaluru',
      today + 120, today - 20, today + 5, 'Demo: campus drive');
    perform plc._demo_as(u_placed);
    perform plc.decide_offer(f, true, 'Chrome on Android', null);
    perform plc._demo_as(u_head);
    perform plc.offer_verify(f, true);
  end if;

  -- 3. the demo student: one offer waiting for an answer (try accepting it), and a dream offer the policy would allow as a first offer
  if s_stu is not null then
    perform plc._demo_as(u_head);
    perform plc.record_offer(p_org, null, s_stu, co[least(2, array_length(co, 1))], 'offer', 'Graduate Engineer Trainee', 650000, '{"fixed":600000,"joining_bonus":50000}',
      'Chennai', today + 150, today - 2, today + 10, 'Demo: campus drive');
  end if;

  -- 4. other students: accepted and joined offers across companies and tiers, a decline, PPOs, internships
  if coalesce(array_length(ids, 1), 0) >= 30 then
    for i in 1..14 loop
      perform plc._demo_as(u_head);
      f := plc.record_offer(p_org, null, ids[i], co[1 + (i % array_length(co, 1))], case when i in (5, 9) then 'ppo' else 'offer' end,
        case when i % 3 = 0 then 'Analyst' when i % 3 = 1 then 'Software Engineer' else 'Graduate Engineer Trainee' end, ctcs[i], '{}', 'Bengaluru',
        today + 90, today - 30 + i, today + 10, 'Demo: campus drive');
      if i = 12 then
        perform plc.decide_offer(f, false, null, 'Demo: student declined by email');
      else
        perform plc.decide_offer(f, true, null, 'Demo: acceptance letter received');
        if i % 2 = 0 then perform plc.offer_verify(f, true); end if;
        if i in (2, 4, 6) then perform plc.offer_set_status(f, 'joined', null, today - 5); end if;
      end if;
    end loop;
    -- an upgrade: student 1 (4.5 LPA regular) takes a 9 LPA dream offer within the policy
    f := plc.record_offer(p_org, null, ids[1], co[1], 'offer', 'Product Engineer', 900000, '{}', 'Pune', today + 100, today - 3, today + 7, 'Demo: dream drive');
    perform plc.decide_offer(f, true, null, 'Demo: upgrade accepted');
    -- internships (summer), one completed with feedback and a PPO waiting
    for i in 15..18 loop
      f := plc.record_offer(p_org, null, ids[i], co[1 + (i % array_length(co, 1))], 'internship', 'Summer Intern', 25000 + i * 1000, '{}', 'Hyderabad',
        today - 120, today - 140, null, 'Demo: summer internship drive');
      perform plc.decide_offer(f, true, null, 'Demo: internship letter signed');
    end loop;
    select i2.id into it from plc.internship i2 where i2.org_id = p_org and i2.student_id = ids[15];
    if it is not null then
      perform plc.save_internship(p_org, it, null, null, 'Summer Intern', 40000, today - 120, today - 60, 'Demo Mentor');
      perform plc.internship_feedback(it, '{"technical":4,"communication":5,"teamwork":4,"punctuality":5,"overall":4,"strengths":"Quick learner, clear writing","would_hire":true}');
      perform plc.internship_set_status(it, 'completed');
      perform plc.convert_ppo(it, 'Software Engineer', 1000000, '{"fixed":900000,"variable":100000}', 'Hyderabad', today + 200, today + 14);
    end if;
    -- outcomes: higher studies and an entrepreneur; exam qualifications
    perform plc.save_outcome(p_org, ids[20], 'higher_studies', null, null, 'Demo Institute of Technology', 'M.Tech', null, true);
    perform plc.save_outcome(p_org, ids[21], 'higher_studies', null, null, 'Demo School of Management', 'MBA', null, false);
    perform plc.save_outcome(p_org, ids[22], 'entrepreneur', 'Demo Labs (own start-up)', null, null, null, 'Incubated on campus', true);
    perform plc.save_exam_qualification(p_org, ids[20], 'GATE', null, extract(year from today)::int, 'GATE-DEMO-0001', true);
    perform plc.save_exam_qualification(p_org, ids[21], 'CAT', null, extract(year from today)::int, 'CAT-DEMO-0002', true);
    perform plc.save_exam_qualification(p_org, ids[23], 'NET', null, extract(year from today)::int, null, false);
    -- an exception the TPO head recorded (the opt-out request below is inserted directly: that student has no demo login)
    perform plc.grant_policy_exception(ids[3], 'extra_offer', 1, 'Demo: committee allowed one more attempt after the first company withdrew its joining date', today + 60);
  end if;
  perform plc._demo_as(null);

  -- 5. a student asks to opt out (waiting for the coordinator)
  if coalesce(array_length(ids, 1), 0) >= 30 then
    insert into plc.opt_out_request (org_id, student_id, reason, kind) values (p_org, ids[25], 'Preparing for the civil services examination', 'opt_out');
  end if;
  perform plc._demo_as(null);
end $fn$;
revoke all on function plc.demo_extend_d(uuid, jsonb) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
