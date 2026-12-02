-- 0750 Eternity Placement: ease of use (2 Dec 2026). No new rules and no new rights: three helpers that let the same work take fewer steps.
--   plc.record_offers_bulk : one offer per ticked application (same CTC and dates), each through plc.record_offer (all its checks apply);
--                            a row that fails is reported and the rest are still recorded.
--   plc.office_today       : "what needs me today" counts for the office home (security invoker: every count respects the person's scope).
--   plc.my_today           : the student's home: open jobs they can still apply to, offers waiting for an answer, the next round.
-- All three are SECURITY INVOKER (they only read through the person's own rights or call the existing checked functions).

create or replace function plc.record_offers_bulk(p_org uuid, p_apps bigint[], p_ctc numeric, p_offered_on date, p_accept_by date, p_joining date,
  p_location text, p_note text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_app bigint; v_ok int := 0; v_problems jsonb := '[]'::jsonb;
begin
  if p_apps is null or cardinality(p_apps) = 0 then raise exception 'Tick the applications first' using errcode = '22023'; end if;
  if cardinality(p_apps) > 200 then raise exception 'Record up to 200 offers at a time' using errcode = '22023'; end if;
  foreach v_app in array (select array_agg(distinct x) from unnest(p_apps) x) loop
    begin
      perform plc.record_offer(p_org, v_app, null, null, null, null, p_ctc, '{}'::jsonb, p_location, p_joining, p_offered_on, p_accept_by, p_note);
      v_ok := v_ok + 1;
    exception when others then
      v_problems := v_problems || jsonb_build_object('application', v_app, 'issue', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('recorded', v_ok, 'problems', v_problems);
end $$;

create or replace function plc.office_today(p_org uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v jsonb;
begin
  select jsonb_build_object(
    'corrections', (select count(*) from plc.student_review_queue(p_org, 200)),
    'resumes', (select count(*) from plc.resume_review_queue(p_org, 200)),
    'jobs_pending', (select count(*) from plc.job j where j.org_id = p_org and j.status = 'pending'),
    'answers_overdue', (select count(*) from plc.offer o where o.org_id = p_org and o.status = 'issued' and o.accept_by < v_today),
    'offers_waiting', (select count(*) from plc.offer o where o.org_id = p_org and o.status = 'issued'),
    'rounds_today', coalesce((
      select jsonb_agg(jsonb_build_object('drive', x.drive_id, 'round', x.id, 'name', x.name, 'mode', x.mode, 'starts_at', x.starts_at, 'company', x.company) order by x.starts_at)
        from (select r.id, r.drive_id, r.name, r.mode, r.starts_at, coalesce(d.title, c.name) company
                from plc.round r join plc.drive d on d.org_id = r.org_id and d.id = r.drive_id join plc.company c on c.org_id = d.org_id and c.id = d.company_id
               where r.org_id = p_org and r.status = 'scheduled' and (r.starts_at at time zone 'Asia/Kolkata')::date = v_today
               order by r.starts_at limit 10) x), '[]'::jsonb),
    'closing_soon', coalesce((
      select jsonb_agg(jsonb_build_object('drive', x.id, 'title', x.title, 'deadline', x.registration_deadline) order by x.registration_deadline)
        from (select d.id, coalesce(d.title, c.name) title, d.registration_deadline
                from plc.drive d join plc.company c on c.org_id = d.org_id and c.id = d.company_id
               where d.org_id = p_org and d.status = 'registration_open' and d.registration_deadline between now() and now() + interval '3 days'
               order by d.registration_deadline limit 10) x), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function plc.my_today(p_org uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_jobs jsonb; v_apps jsonb; v_next jsonb;
begin
  v_jobs := coalesce(plc.my_jobs(p_org), '[]'::jsonb);
  v_apps := coalesce(plc.my_applications(p_org), '[]'::jsonb);
  select jsonb_build_object('job', a->>'job', 'company', a->>'company', 'round', r->>'name', 'mode', r->>'mode',
                            'at', coalesce(r->'slot'->>'starts_at', r->>'starts_at'), 'venue', coalesce(r->>'venue', a->>'venue'))
    into v_next
    from jsonb_array_elements(v_apps) a cross join lateral jsonb_array_elements(coalesce(a->'rounds', '[]'::jsonb)) r
   where a->>'status' in ('registered', 'shortlisted') and r->>'status' = 'scheduled'
     and coalesce(r->'slot'->>'starts_at', r->>'starts_at') is not null
     and coalesce(r->'slot'->>'starts_at', r->>'starts_at')::timestamptz > now() - interval '2 hours'
   order by coalesce(r->'slot'->>'starts_at', r->>'starts_at')::timestamptz limit 1;
  return jsonb_build_object(
    'can_apply', (select count(*) from jsonb_array_elements(v_jobs) j
                   where (j->>'open')::boolean and (j->>'can_apply')::boolean and (j->>'ok')::boolean
                     and (j->>'application_id' is null or j->>'application_status' = 'withdrawn')),
    'live', (select count(*) from jsonb_array_elements(v_apps) a where a->>'status' in ('registered', 'shortlisted')),
    'offers_waiting', (select count(*) from plc.my_offers(p_org) o where o.status = 'issued'),
    'next_round', v_next);
end $$;

revoke all on function plc.record_offers_bulk(uuid, bigint[], numeric, date, date, date, text, text) from public, anon;
revoke all on function plc.office_today(uuid) from public, anon;
revoke all on function plc.my_today(uuid) from public, anon;
grant execute on function plc.record_offers_bulk(uuid, bigint[], numeric, date, date, date, text, text) to authenticated;
grant execute on function plc.office_today(uuid) to authenticated;
grant execute on function plc.my_today(uuid) to authenticated;

notify pgrst, 'reload schema';
