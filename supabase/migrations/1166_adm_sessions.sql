-- 1166: Admission sessions. The year selector (every report and list follows the chosen session), locking a finished session,
-- and carrying people forward from one session to the next.

alter table adm.cycle add column if not exists locked_at timestamptz, add column if not exists locked_by uuid;
alter table adm.lead add column if not exists carried_from bigint references adm.lead(id) on delete set null;
create unique index if not exists adm_lead_carried on adm.lead (carried_from, cycle_id) where carried_from is not null;

-- Which session is being looked at: the one the signed-in person chose (sent by the app as a header), else the running one.
-- It only counts when it belongs to this institution. Public pages, feeds and timers never send it, so they always use the running one.
create or replace function adm._current_cycle(p_org uuid) returns bigint language sql stable security definer set search_path to '' as $$
  select coalesce(
    (select c.id from adm.cycle c
      where c.org_id = p_org and auth.uid() is not null
        and c.id = nullif(substring(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json ->> 'x-adm-session' from '^[0-9]{1,15}$'), '')::bigint),
    (select id from adm.cycle where org_id = p_org and is_current))
$$;
create or replace function adm._running_cycle(p_org uuid) returns bigint language sql stable security definer set search_path to '' as $$
  select id from adm.cycle where org_id = p_org and is_current
$$;
revoke all on function adm._running_cycle(uuid) from public, anon, authenticated;

-- A new enquiry always belongs to the running session, whichever one is on the screen. Carried people are not "untouched new enquiries".
do $$
declare v text; w text;
begin
  v := pg_get_functiondef('adm._make_lead(uuid,jsonb,text,text,boolean)'::regprocedure);
  w := replace(v, 'v_cycle bigint := adm._current_cycle(p_org)', 'v_cycle bigint := adm._running_cycle(p_org)');
  if w = v then raise exception '1166: _make_lead has changed'; end if;
  execute w;
  v := pg_get_functiondef('adm._auto_due(adm.automation)'::regprocedure);
  w := replace(v, 'l.stage = ''new'' and l.last_contact_at is null', 'l.stage = ''new'' and l.carried_from is null and l.last_contact_at is null');
  if w = v then raise exception '1166: _auto_due has changed'; end if;
  execute w;
  v := pg_get_functiondef('adm.journey_lead_trigger()'::regprocedure);
  w := replace(v, 'if tg_op = ''INSERT'' then perform', 'if tg_op = ''INSERT'' and new.carried_from is not null then return null; -- carried from an earlier session (1166)
  elsif tg_op = ''INSERT'' then perform');
  if w = v then raise exception '1166: journey_lead_trigger has changed'; end if;
  execute w;
end $$;

-- ---------- lock ----------
-- Nobody signed in, and no applicant, changes anything in a locked session. The payment company's confirmations and our own housekeeping
-- (service role, timers) still go through, and so does a person asking not to be contacted any more.
create or replace function adm.session_lock() returns trigger language plpgsql security definer set search_path to '' as $$
declare n jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end; v_cycle bigint; v_name text;
begin
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then return case when tg_op = 'DELETE' then old else new end; end if;
  if not exists (select 1 from adm.cycle where org_id = (n ->> 'org_id')::uuid and locked_at is not null) then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'lead' and tg_op = 'UPDATE' and (n -> 'opted_out_at') is distinct from (to_jsonb(old) -> 'opted_out_at') then return new; end if;
  if tg_table_name = 'activity' and n ->> 'kind' = 'system' then return new; end if;
  v_cycle := coalesce((n ->> 'cycle_id')::bigint,
    (select a.cycle_id from adm.application a where a.id = (n ->> 'application_id')::bigint),
    (select l.cycle_id from adm.lead l where l.id = (n ->> 'lead_id')::bigint));
  select name into v_name from adm.cycle where id = v_cycle and locked_at is not null;
  if v_name is not null then raise exception 'Session % is locked. Nothing in it can be changed.', v_name using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function adm.session_lock() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['lead', 'application', 'offer', 'form', 'slot', 'seat', 'round', 'cap_allotment', 'scholarship', 'online_test', 'event', 'target',
                           'activity', 'task', 'application_doc', 'booking', 'score', 'merit_entry', 'payment', 'request', 'event_reg', 'loan_request', 'scholarship_app', 'handover'] loop
    execute format('drop trigger if exists ab_session_lock on adm.%I', t);
    execute format('create trigger ab_session_lock before insert or update or delete on adm.%I for each row execute function adm.session_lock()', t);
  end loop;
end $$;

-- ---------- the list, starting and locking ----------
create or replace function adm.sessions(p_org uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when adm.has_role(p_org, 'viewer') then coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'opens_on', c.opens_on, 'closes_on', c.closes_on,
      'running', c.is_current, 'locked', c.locked_at is not null, 'shown', c.id = adm._current_cycle(p_org)) order by c.name desc), '[]'::jsonb) end
    from adm.cycle c where c.org_id = p_org
$$;
create or replace function adm.session_counts(p_org uuid) returns table (id bigint, people int, applied int, admitted int, lost int) language sql stable security definer set search_path to '' as $$
  select c.id, count(l.id)::int, count(l.id) filter (where l.stage in ('applied', 'offered', 'admitted'))::int, count(l.id) filter (where l.stage = 'admitted')::int, count(l.id) filter (where l.stage = 'lost')::int
    from adm.cycle c left join adm.lead l on l.cycle_id = c.id and l.org_id = p_org and l.merged_into is null
   where c.org_id = p_org and adm.has_role(p_org, 'head') group by c.id
$$;

create or replace function adm.save_cycle(p_org uuid, p jsonb) returns bigint language plpgsql security definer set search_path to '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cur boolean := coalesce((p ->> 'is_current')::boolean, false); o adm.cycle;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can change admission sessions'; end if;
  if v_id is not null then
    select * into o from adm.cycle where id = v_id and org_id = p_org for update;
    if o.id is null then raise exception 'Unknown session'; end if;
    if o.locked_at is not null then raise exception 'Session % is locked. Open it again first.', o.name; end if;
  end if;
  if exists (select 1 from adm.cycle where org_id = p_org and lower(name) = lower(btrim(p ->> 'name')) and id is distinct from v_id) then raise exception 'There is already a session with this name'; end if;
  if v_cur then update adm.cycle set is_current = false where org_id = p_org and is_current and id is distinct from v_id; end if;
  if v_id is null then
    insert into adm.cycle (org_id, name, opens_on, closes_on, is_current)
    values (p_org, btrim(p ->> 'name'), nullif(p ->> 'opens_on', '')::date, nullif(p ->> 'closes_on', '')::date, v_cur) returning id into v_id;
  else
    update adm.cycle set name = btrim(p ->> 'name'), opens_on = nullif(p ->> 'opens_on', '')::date, closes_on = nullif(p ->> 'closes_on', '')::date, is_current = v_cur or o.is_current where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function adm.lock_session(p_org uuid, p_id bigint, p_lock boolean) returns void language plpgsql security definer set search_path to '' as $$
declare c adm.cycle;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can lock a session'; end if;
  select * into c from adm.cycle where id = p_id and org_id = p_org for update;
  if c.id is null then raise exception 'Unknown session'; end if;
  if p_lock and c.is_current then raise exception 'This is the running session. Start the next one first, then lock this.'; end if;
  if p_lock = (c.locked_at is not null) then return; end if;
  update adm.cycle set locked_at = case when p_lock then now() end, locked_by = case when p_lock then auth.uid() end where id = p_id;
  perform adm._log(p_org, 'change', case when p_lock then 'session_locked' else 'session_opened' end, 'cycle', p_id::text, c.name, null, null, null, null);
end $$;

-- ---------- carry forward ----------
-- p: {"leave": ["admitted","joined_elsewhere","not_interested","not_eligible","applied"], "programme_id": "", "temperature": "", "keep_owner": true}
-- People admitted here, merged, asked not to be contacted, already carried, or already in the new session (same phone or email) are never carried.
create or replace function adm._carry_pick(p_org uuid, p_from bigint, p_to bigint, p jsonb) returns setof bigint language sql stable security definer set search_path to '' as $$
  select l.id from adm.lead l
   where l.org_id = p_org and l.cycle_id = p_from and l.merged_into is null and l.opted_out_at is null and l.stage <> 'admitted'
     and not exists (select 1 from adm.application a where a.lead_id = l.id and a.student_id is not null)
     and not (l.stage = 'lost' and coalesce(l.lost_reason, 'other') in (select jsonb_array_elements_text(coalesce(p -> 'leave', '[]'::jsonb))))
     and coalesce(l.lost_reason, '') <> 'duplicate'
     and not (l.stage in ('applied', 'offered') and coalesce(p -> 'leave', '[]'::jsonb) ? 'applied')
     and (nullif(p ->> 'programme_id', '') is null or l.programme_id = (p ->> 'programme_id')::bigint)
     and (nullif(p ->> 'temperature', '') is null or l.temperature = p ->> 'temperature')
     and not exists (select 1 from adm.lead x where x.carried_from = l.id and x.cycle_id = p_to)
     and not exists (select 1 from adm.lead x where x.org_id = p_org and x.cycle_id = p_to and x.merged_into is null and l.phone is not null and x.phone = l.phone and lower(x.full_name) = lower(l.full_name))
     and not exists (select 1 from adm.lead x where x.org_id = p_org and x.cycle_id = p_to and x.merged_into is null and l.phone is null and x.email = l.email and lower(x.full_name) = lower(l.full_name))
   order by l.id
$$;
revoke all on function adm._carry_pick(uuid, bigint, bigint, jsonb) from public, anon, authenticated;

create or replace function adm.carry_count(p_org uuid, p_from bigint, p_to bigint, p jsonb) returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can carry people forward'; end if;
  return jsonb_build_object('go', (select count(*) from adm._carry_pick(p_org, p_from, p_to, p)),
    'all', (select count(*) from adm.lead where org_id = p_org and cycle_id = p_from and merged_into is null),
    'admitted', (select count(*) from adm.lead where org_id = p_org and cycle_id = p_from and merged_into is null and stage = 'admitted'),
    'elsewhere', (select count(*) from adm.lead where org_id = p_org and cycle_id = p_from and merged_into is null and stage = 'lost' and lost_reason = 'joined_elsewhere'));
end $$;

-- 500 at a time, so a big list never runs into the time limit: the app calls it again until left is 0.
create or replace function adm.carry_forward(p_org uuid, p_from bigint, p_to bigint, p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare f adm.cycle; t adm.cycle; l adm.lead; v_id bigint; n int := 0; v_label text; v_ids bigint[]; v_keep boolean := coalesce((p ->> 'keep_owner')::boolean, true); v_owner uuid;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can carry people forward'; end if;
  perform pg_advisory_xact_lock(hashtextextended('adm.carry:' || p_org::text, 0));
  select * into f from adm.cycle where id = p_from and org_id = p_org; select * into t from adm.cycle where id = p_to and org_id = p_org;
  if f.id is null or t.id is null or f.id = t.id then raise exception 'Choose two different sessions'; end if;
  if t.locked_at is not null then raise exception 'Session % is locked. Nothing in it can be changed.', t.name; end if;
  v_label := adm._cycle_label(t.id);
  v_ids := array(select x from adm._carry_pick(p_org, p_from, p_to, p) x limit 500);
  foreach v_id in array v_ids loop
    select * into l from adm.lead where id = v_id;
    -- two enquiries of the same person inside the old session: the second one is skipped once the first is in
    if exists (select 1 from adm.lead x where x.org_id = p_org and x.cycle_id = p_to and x.merged_into is null and lower(x.full_name) = lower(l.full_name) and (x.phone = l.phone or (l.phone is null and x.email = l.email))) then continue; end if;
    v_owner := case when v_keep and exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = l.owner_id and g.role in ('counsellor', 'adm_head')) then l.owner_id end;
    insert into adm.lead (org_id, cycle_id, lead_no, full_name, phone, alt_phone, email, city, state, dob, parent_name, last_exam, last_exam_pct, result_awaited, entrance_exam, entrance_score,
                          programme_id, programme2_id, source_id, referred_by, temperature, owner_id, assigned_at, consent_at, consent_channel, consent_version, consent_by, created_by, partner_id, carried_from)
    values (p_org, p_to, 'E' || v_label || '-' || lpad(adm._next_no(p_org, 'lead', v_label)::text, 5, '0'), l.full_name, l.phone, l.alt_phone, l.email, l.city, l.state, l.dob, l.parent_name, l.last_exam, l.last_exam_pct,
            l.result_awaited, l.entrance_exam, l.entrance_score, l.programme_id, l.programme2_id, l.source_id, l.referred_by, l.temperature, v_owner, case when v_owner is not null then now() end,
            l.consent_at, l.consent_channel, l.consent_version, l.consent_by, auth.uid(), l.partner_id, l.id)
    returning id into v_id;
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, v_id, auth.uid(), coalesce(adm._actor_name(), 'System'), 'enquiry', 'Carried forward from ' || f.name, jsonb_build_object('carried_from', l.id, 'lead_no', l.lead_no));
    n := n + 1;
  end loop;
  if n > 0 then perform adm._log(p_org, 'batch', 'carried_forward', 'cycle', p_to::text, f.name || ' to ' || t.name, null, null, null, jsonb_build_object('people', n)); end if;
  return jsonb_build_object('done', n, 'left', case when n = 0 then 0 else (select count(*) from adm._carry_pick(p_org, p_from, p_to, p)) end);
end $$;

do $$
declare f text;
begin
  foreach f in array array['adm.sessions(uuid)', 'adm.session_counts(uuid)', 'adm.save_cycle(uuid,jsonb)', 'adm.lock_session(uuid,bigint,boolean)', 'adm.carry_count(uuid,bigint,bigint,jsonb)', 'adm.carry_forward(uuid,bigint,bigint,jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
