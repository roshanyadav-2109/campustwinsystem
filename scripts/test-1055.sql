-- Self-test for 1055 (Eternity Admissions events: public registration makes or finds the enquiry, places, confirmation and reminders,
-- attendance moves a campus visit to Visited, follow-ups start on registration). Rolled back by migrate.sh.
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
  uown uuid := gen_random_uuid(); o uuid; code text; ev bigint; slug text; tc bigint; tr bigint; j bigint; l1 bigint; reg bigint; r jsonb; n int;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (uown, 'admissions@qa1055.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}');
  o := adm.signup_organisation('QA 1055 College', 'college', 'admissions@qa1055.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1055.example.org');
  code := (select public_code from adm.settings where org_id = o);
  perform pg_temp.as_user(uown);
  tc := adm.save_template(o, '{"channel":"email","name":"Event confirm","subject":"You are in: {{event}}","body":"See you on {{event_time}} at {{event_place}}"}');
  tr := adm.save_template(o, '{"channel":"email","name":"Event reminder","subject":"Tomorrow: {{event}}","body":"Starts {{event_time}}"}');
  j := adm.save_journey(o, '{"name":"After an event","trigger":"event_registered"}');
  perform adm.save_journey_step(o, j, '{"kind":"task","task_title":"Call after the visit"}');
  perform adm.set_journey_status(o, j, true);

  -- A. an event needs a link or a venue; it gets its own source
  if not pg_temp.refused(format('select adm.save_event(%L, %L)', o, jsonb_build_object('title', 'Visit', 'starts_at', now() + interval '2 days')), 'online link or the venue') then raise exception 'FAIL A1'; end if;
  ev := adm.save_event(o, jsonb_build_object('kind', 'campus_visit', 'title', 'Campus day', 'starts_at', now() + interval '20 hours', 'venue', 'Main gate', 'capacity', 2,
          'confirm_template_id', tc, 'remind_template_id', tr, 'remind_hours', '[24,1]'::jsonb));
  if (select s.name from adm.event e join adm.source s on s.id = e.source_id where e.id = ev) <> 'Event: Campus day' then raise exception 'FAIL A2'; end if;
  slug := (select e.slug from adm.event e where e.id = ev);

  -- B. public registration: a new enquiry with the event as source, confirmation with the event words, stage Visit booked, follow-up started
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.event_register(%L, %L, %L)', code, slug, '{"full_name":"Riya","phone":"9811600001"}'), 'consent') then raise exception 'FAIL B1'; end if;
  r := adm.event_register(code, slug, '{"full_name":"Riya Sharma","phone":"9811600001","email":"riya@example.com","consent":true,"utm":{"utm_campaign":"insta-visit"}}');
  l1 := (select id from adm.lead where org_id = o and phone = '9811600001');
  if l1 is null or (select source_id from adm.lead where id = l1) <> (select source_id from adm.event where id = ev) then raise exception 'FAIL B2'; end if;
  if (select subject from adm.outbox where lead_id = l1 order by id limit 1) <> 'You are in: Campus day' then raise exception 'FAIL B3 %', (select subject from adm.outbox where lead_id = l1 order by id limit 1); end if;
  if (select stage from adm.lead where id = l1) <> 'visit_booked' then raise exception 'FAIL B4'; end if;
  if not exists (select 1 from adm.journey_run where lead_id = l1 and journey_id = j) then raise exception 'FAIL B5'; end if;
  -- the same person again: no second enquiry, no second registration
  perform adm.event_register(code, slug, '{"full_name":"Riya Sharma","phone":"9811600001","consent":true}');
  if (select count(*) from adm.lead where org_id = o and phone = '9811600001') <> 1 or (select count(*) from adm.event_reg where event_id = ev) <> 1 then raise exception 'FAIL B6'; end if;
  perform adm.event_register(code, slug, '{"full_name":"Aman Rao","phone":"9811600002","consent":true}');
  if not pg_temp.refused(format('select adm.event_register(%L, %L, %L)', code, slug, '{"full_name":"Kabir","phone":"9811600003","consent":true}'), 'full') then raise exception 'FAIL B7'; end if;

  -- C. the 24-hour reminder once (the 1-hour one later)
  n := adm.event_reminders();
  if n <> 2 or (select count(*) from adm.outbox where lead_id = l1 and subject = 'Tomorrow: Campus day') <> 1 then raise exception 'FAIL C1 %', n; end if;
  if adm.event_reminders() <> 0 then raise exception 'FAIL C2: reminded twice'; end if;

  -- D. attendance moves a campus visit to Visited
  perform pg_temp.as_user(uown);
  reg := (select id from adm.event_reg where event_id = ev and lead_id = l1);
  perform adm.event_mark(o, reg, 'attended');
  if (select stage from adm.lead where id = l1) <> 'visited' then raise exception 'FAIL D1'; end if;
  if (select attended from adm.event_counts(o) where event_id = ev) <> 1 then raise exception 'FAIL D2'; end if;
  if (adm.event_public(code, slug) ->> 'open')::boolean then raise exception 'FAIL D3: full event shown as open'; end if;
  raise notice 'test-1055: all passed';
end $$;
