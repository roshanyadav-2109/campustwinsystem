-- Self-test for 1053 (Eternity Admissions automatic follow-ups: trigger, send, wait, if/then, task, stop rules, daily limit, office hours).
-- Rolled back by migrate.sh.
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
  uown uuid := gen_random_uuid(); ucs uuid := gen_random_uuid(); o uuid; j bigint; tpl bigint; tpl2 bigint; l1 bigint; l2 bigint; r bigint; n int; v_hour int;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (uown, 'admissions@qa1053.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}'),
    (ucs, 'counsellor@qa1053.example.org', 'authenticated', 'authenticated', '{"full_name":"Neha"}');
  o := adm.signup_organisation('QA 1053 College', 'college', 'admissions@qa1053.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1053.example.org');
  perform pg_temp.as_user(uown);
  perform adm.grant_role(o, 'counsellor@qa1053.example.org', 'counsellor', '{}');
  tpl := adm.save_template(o, '{"channel":"email","name":"Welcome","subject":"Welcome {{first_name}}","body":"Thanks for your enquiry"}');
  tpl2 := adm.save_template(o, '{"channel":"email","name":"Nudge","subject":"Still interested?","body":"Reply to us"}');

  -- A. a journey: send, wait 24 h, if replied go to 5 else 4, send nudge, task, (5) stop
  j := adm.save_journey(o, '{"name":"New enquiry welcome","trigger":"new_enquiry","stop_on":["applied","opted_out","lost"],"day_cap":2,"office_hours":false}');
  if not pg_temp.refused(format('select adm.set_journey_status(%L, %s, true)', o, j), 'Add steps first') then raise exception 'FAIL A1'; end if;
  perform adm.save_journey_step(o, j, jsonb_build_object('kind', 'send', 'template_id', tpl));
  perform adm.save_journey_step(o, j, '{"kind":"wait","wait_hours":24}');
  perform adm.save_journey_step(o, j, '{"kind":"branch","cond":{"field":"replied"},"then_pos":5,"else_pos":4}');
  perform adm.save_journey_step(o, j, jsonb_build_object('kind', 'send', 'template_id', tpl2));
  perform adm.save_journey_step(o, j, '{"kind":"task","task_title":"Call them"}');
  if not pg_temp.refused(format('select adm.save_journey_step(%L, %s, %L)', o, j, '{"kind":"send"}'), 'Choose the message') then raise exception 'FAIL A2'; end if;
  perform adm.set_journey_status(o, j, true);

  -- B. a new enquiry starts it; the first message goes, then it waits
  l1 := (adm.add_lead(o, jsonb_build_object('full_name', 'Riya Sharma', 'email', 'riya@example.com', 'consent', true, 'owner_id', ucs)) ->> 'id')::bigint;
  l2 := (adm.add_lead(o, jsonb_build_object('full_name', 'Aman Rao', 'email', 'aman@example.com', 'consent', true, 'owner_id', ucs)) ->> 'id')::bigint;
  if (select count(*) from adm.journey_run where journey_id = j) <> 2 then raise exception 'FAIL B1'; end if;
  perform pg_temp.as_user(null);
  n := adm.run_journeys();
  if (select count(*) from adm.outbox where lead_id = l1 and subject = 'Welcome Riya') <> 1 then raise exception 'FAIL B2'; end if;
  if (select pos from adm.journey_run where lead_id = l1) <> 2 or not (select waiting from adm.journey_run where lead_id = l1) then raise exception 'FAIL B3'; end if;
  if adm.run_journeys() <> 0 then raise exception 'FAIL B4: ran while waiting'; end if;

  -- C. after the wait: l1 applied in between (stops); l2 did not reply (nudge then task)
  update adm.lead set stage = 'applied' where id = l1;
  update adm.journey_run set next_at = now() - interval '1 minute' where journey_id = j;
  n := adm.run_journeys();
  if (select status from adm.journey_run where lead_id = l1) <> 'stopped' or (select stop_reason from adm.journey_run where lead_id = l1) <> 'Applied' then raise exception 'FAIL C1'; end if;
  if (select count(*) from adm.outbox where lead_id = l2 and subject = 'Still interested?') <> 1 then raise exception 'FAIL C2'; end if;
  if not exists (select 1 from adm.task where lead_id = l2 and title = 'Call them' and owner_id = ucs) then raise exception 'FAIL C3'; end if;
  if (select status from adm.journey_run where lead_id = l2) <> 'done' then raise exception 'FAIL C4'; end if;

  -- D. the daily limit holds messages; office hours move sends to 09:00
  perform pg_temp.as_user(uown);
  update adm.journey set day_cap = 1 where id = j;
  delete from adm.journey_run where lead_id = l2;
  insert into adm.journey_run (org_id, journey_id, lead_id) values (o, j, l2) returning id into r;
  perform pg_temp.as_user(null);
  perform adm.run_journeys();
  if not exists (select 1 from adm.journey_log where run_id = r and outcome = 'Held: daily message limit reached') then raise exception 'FAIL D1'; end if;
  update adm.journey set day_cap = 5, office_hours = true where id = j;
  update adm.journey_run set next_at = now() where id = r;
  perform adm.run_journeys();
  v_hour := extract(hour from now() at time zone 'Asia/Kolkata');
  if (v_hour < 9 or v_hour >= 20) and extract(hour from (select next_at from adm.journey_run where id = r) at time zone 'Asia/Kolkata') <> 9 then raise exception 'FAIL D2: sent outside office hours'; end if;

  -- E. stats and the enquiry's history; pausing holds runs
  perform pg_temp.as_user(uown);
  if (select reached from adm.journey_stats(o, j) where pos = 1) < 2 then raise exception 'FAIL E1'; end if;
  if jsonb_array_length(adm.lead_journeys(o, l1)) <> 1 then raise exception 'FAIL E2'; end if;
  perform adm.set_journey_status(o, j, false);
  if exists (select 1 from adm.journey_run where journey_id = j and status = 'running') then raise exception 'FAIL E3'; end if;
  raise notice 'test-1053: all passed';
end $$;
