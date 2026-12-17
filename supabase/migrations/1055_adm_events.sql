-- Eternity Admissions (1055): webinars, campus visits, open days and fairs. Each event has an online link or a venue, places, its own public
-- registration page (/event/<public code>/<event code>, also linked from the applicant portal and shareable as a landing link with utm
-- tags), a confirmation and reminders before it (the institution's templates, sent through its connectors, 1049), attendance marking, and
-- every person who registers becomes (or is added to) an enquiry, with the event as the source and "registered" on the timeline. A
-- registration starts the "Someone registers for an event" automatic follow-ups (1053). A campus visit attended moves the enquiry to Visited.
-- Templates may use {{event}}, {{event_time}}, {{event_place}} besides the usual words.
-- Needs 1041, 1049, 1053. Idempotent. Self-test: scripts/test-1055.sql.
begin;

create table if not exists adm.event (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  cycle_id       bigint not null references adm.cycle(id) on delete restrict,
  kind           text not null check (kind in ('webinar', 'campus_visit', 'open_day', 'fair', 'other')),
  title          text not null check (char_length(btrim(title)) between 2 and 120),
  about          text check (about is null or char_length(about) <= 4000),
  starts_at      timestamptz not null,
  ends_at        timestamptz,
  online_link    text check (online_link is null or online_link ~ '^https://[^\s]{3,400}$'),
  venue          text check (venue is null or char_length(venue) <= 200),
  capacity       integer check (capacity is null or capacity between 1 and 100000),
  programme_id   bigint references adm.programme(id) on delete set null,
  source_id      bigint references adm.source(id) on delete set null,
  confirm_template_id  bigint references adm.template(id) on delete set null,
  remind_template_id   bigint references adm.template(id) on delete set null,
  remind_hours   integer[] not null default '{24,1}' check (remind_hours <@ array[1, 2, 3, 6, 12, 24, 48, 72, 168]),
  slug           text not null default encode(extensions.gen_random_bytes(5), 'hex'),
  is_open        boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (org_id, slug),
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists adm_event_org on adm.event (org_id, starts_at);
create index if not exists adm_event_prog on adm.event (programme_id);
create index if not exists adm_event_source on adm.event (source_id);
create index if not exists adm_event_tpl1 on adm.event (confirm_template_id);
create index if not exists adm_event_tpl2 on adm.event (remind_template_id);

create table if not exists adm.event_reg (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  event_id     bigint not null references adm.event(id) on delete cascade,
  lead_id      bigint not null references adm.lead(id) on delete cascade,
  status       text not null default 'registered' check (status in ('registered', 'attended', 'no_show', 'cancelled')),
  via          text not null default 'page' check (via in ('page', 'office', 'portal')),
  reminded     integer[] not null default '{}',
  utm          jsonb,
  created_at   timestamptz not null default now(),
  marked_at    timestamptz,
  unique (event_id, lead_id)
);
create index if not exists adm_event_reg_lead on adm.event_reg (lead_id);
create index if not exists adm_event_reg_event on adm.event_reg (event_id, status);

select adm.audit_attach('adm.event'), adm.attach_write_guard('adm.event');
drop trigger if exists audit_change on adm.event_reg;

-- p: {id?, kind, title, about, starts_at, ends_at, online_link, venue, capacity, programme_id, source_id, confirm_template_id, remind_template_id, remind_hours[], is_open}
create or replace function adm.save_event(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cycle bigint := adm._current_cycle(p_org); v_hours int[]; v_src bigint := nullif(p ->> 'source_id', '')::bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets up events'; end if;
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  if nullif(btrim(p ->> 'online_link'), '') is null and nullif(btrim(p ->> 'venue'), '') is null then raise exception 'Give the online link or the venue'; end if;
  if v_src is not null and not exists (select 1 from adm.source where id = v_src and org_id = p_org) then raise exception 'Unknown source'; end if;
  if nullif(p ->> 'confirm_template_id', '') is not null and not exists (select 1 from adm.template where id = (p ->> 'confirm_template_id')::bigint and org_id = p_org) then raise exception 'Unknown template'; end if;
  if nullif(p ->> 'remind_template_id', '') is not null and not exists (select 1 from adm.template where id = (p ->> 'remind_template_id')::bigint and org_id = p_org) then raise exception 'Unknown template'; end if;
  select coalesce(array_agg(distinct x::int), '{}') into v_hours from jsonb_array_elements_text(coalesce(p -> 'remind_hours', '[24,1]'::jsonb)) x;
  -- no source chosen: the event gets its own (kind fair for visits and fairs, landing page for webinars), so reports show it
  if v_src is null and v_id is null then
    perform adm._ensure_sources(p_org);
    insert into adm.source (org_id, kind, name, campaign, utm_campaign)
    values (p_org, case when p ->> 'kind' = 'webinar' then 'landing' else 'fair' end, left('Event: ' || btrim(p ->> 'title'), 80), left(btrim(p ->> 'title'), 120), null)
    on conflict do nothing returning id into v_src;
  end if;
  if v_id is null then
    insert into adm.event (org_id, cycle_id, kind, title, about, starts_at, ends_at, online_link, venue, capacity, programme_id, source_id, confirm_template_id, remind_template_id, remind_hours, is_open)
    values (p_org, v_cycle, coalesce(nullif(p ->> 'kind', ''), 'webinar'), btrim(p ->> 'title'), nullif(btrim(p ->> 'about'), ''), (p ->> 'starts_at')::timestamptz,
            nullif(p ->> 'ends_at', '')::timestamptz, nullif(btrim(p ->> 'online_link'), ''), nullif(btrim(p ->> 'venue'), ''), nullif(p ->> 'capacity', '')::int,
            nullif(p ->> 'programme_id', '')::bigint, v_src, nullif(p ->> 'confirm_template_id', '')::bigint, nullif(p ->> 'remind_template_id', '')::bigint, v_hours,
            coalesce((p ->> 'is_open')::boolean, true))
    returning id into v_id;
  else
    update adm.event set kind = coalesce(nullif(p ->> 'kind', ''), kind), title = btrim(p ->> 'title'), about = nullif(btrim(p ->> 'about'), ''), starts_at = (p ->> 'starts_at')::timestamptz,
           ends_at = nullif(p ->> 'ends_at', '')::timestamptz, online_link = nullif(btrim(p ->> 'online_link'), ''), venue = nullif(btrim(p ->> 'venue'), ''),
           capacity = nullif(p ->> 'capacity', '')::int, programme_id = nullif(p ->> 'programme_id', '')::bigint, source_id = coalesce(v_src, source_id),
           confirm_template_id = nullif(p ->> 'confirm_template_id', '')::bigint, remind_template_id = nullif(p ->> 'remind_template_id', '')::bigint, remind_hours = v_hours,
           is_open = coalesce((p ->> 'is_open')::boolean, true)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown event'; end if;
  end if;
  return v_id;
end $$;

-- the template with the event's own words filled in, then queued as usual (opt-out, consent, provider rules)
create or replace function adm._event_msg(e adm.event, p_lead bigint, p_tpl bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t adm.template;
begin
  select * into t from adm.template where id = p_tpl and org_id = e.org_id and is_active;
  if t.id is null then return null; end if;
  t.subject := replace(replace(replace(coalesce(t.subject, ''), '{{event}}', e.title), '{{event_time}}', to_char(e.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM')),
                       '{{event_place}}', coalesce(e.online_link, e.venue, ''));
  t.body := replace(replace(replace(t.body, '{{event}}', e.title), '{{event_time}}', to_char(e.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM')),
                    '{{event_place}}', coalesce(e.online_link, e.venue, ''));
  return adm._queue(e.org_id, p_lead, null, t, 'event', null);
end $$;

create or replace function adm._event_add(e adm.event, p_lead bigint, p_via text, p_utm jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if e.capacity is not null and (select count(*) from adm.event_reg r where r.event_id = e.id and r.status <> 'cancelled') >= e.capacity then raise exception 'This event is full'; end if;
  insert into adm.event_reg (org_id, event_id, lead_id, via, utm) values (e.org_id, e.id, p_lead, p_via, p_utm)
  on conflict (event_id, lead_id) do update set status = case when adm.event_reg.status = 'cancelled' then 'registered' else adm.event_reg.status end
  returning id into v_id;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
  values (e.org_id, p_lead, auth.uid(), coalesce(adm._actor_name(), 'Event page'), 'system',
          left('Registered for ' || e.title || ', ' || to_char(e.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI'), 1000), jsonb_build_object('event_id', e.id));
  update adm.lead set stage = 'visit_booked' where id = p_lead and e.kind in ('campus_visit', 'open_day') and stage in ('new', 'contacted', 'interested');
  if e.confirm_template_id is not null then perform adm._event_msg(e, p_lead, e.confirm_template_id); end if;
  perform adm._journey_enroll(e.org_id, 'event_registered', p_lead);
  return v_id;
end $$;

-- Public registration (service role, /event/<code>/<slug>): {full_name, phone, email, city, programme_id, consent: true, utm{}}
create or replace function adm.event_register(p_code text, p_slug text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := adm._org_by_code(p_code); e adm.event; r jsonb; v_utm jsonb;
begin
  select * into e from adm.event where org_id = v_org and slug = lower(btrim(coalesce(p_slug, '')));
  if e.id is null or not e.is_open or e.starts_at < now() - interval '30 minutes' then raise exception 'Registration for this event is closed'; end if;
  if not adm.writable(v_org) then raise exception 'Registration for this event is closed'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then raise exception 'Please tick the consent to be contacted'; end if;
  select jsonb_object_agg(k, left(v, 120)) into v_utm from jsonb_each_text(case when jsonb_typeof(p -> 'utm') = 'object' then p -> 'utm' else '{}'::jsonb end) x(k, v)
   where k in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid');
  r := adm._make_lead(v_org, jsonb_strip_nulls(jsonb_build_object('full_name', p ->> 'full_name', 'phone', p ->> 'phone', 'email', p ->> 'email', 'city', p ->> 'city',
         'programme_id', coalesce(nullif(p ->> 'programme_id', ''), e.programme_id::text), 'source_id', e.source_id, 'utm', v_utm, 'note', 'Registered for ' || e.title)),
       'web_form', left('ticked on the registration page of ' || e.title, 200), false);
  perform adm._event_add(e, (r ->> 'id')::bigint, 'page', v_utm);
  return jsonb_build_object('ok', true, 'title', e.title, 'starts_at', e.starts_at, 'online_link', e.online_link, 'venue', e.venue);
end $$;

-- The public face of one event (service role): no personal data.
create or replace function adm.event_public(p_code text, p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', e.title, 'kind', e.kind, 'about', e.about, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'venue', e.venue, 'online', e.online_link is not null,
           'open', e.is_open and e.starts_at > now() - interval '30 minutes' and (e.capacity is null or (select count(*) from adm.event_reg r where r.event_id = e.id and r.status <> 'cancelled') < e.capacity),
           'institution', coalesce(s.brand_name, s.display_name), 'consent_text', s.consent_text,
           'programmes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb) from adm.programme p where p.org_id = e.org_id and p.is_open))
    from adm.event e join adm.settings s on s.org_id = e.org_id
   where e.org_id = adm._org_by_code(p_code) and e.slug = lower(btrim(coalesce(p_slug, '')))
$$;

-- upcoming open events of an institution (portal list)
create or replace function adm.events_upcoming(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', e.slug, 'title', e.title, 'kind', e.kind, 'starts_at', e.starts_at) order by e.starts_at), '[]'::jsonb)
    from adm.event e where e.org_id = adm._org_by_code(p_code) and e.is_open and e.starts_at > now()
$$;

-- The office adds someone (an existing enquiry) to an event
create or replace function adm.event_add_lead(p_org uuid, p_event bigint, p_lead bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e adm.event;
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  select * into e from adm.event where id = p_event and org_id = p_org;
  if e.id is null then raise exception 'Unknown event'; end if;
  return adm._event_add(e, p_lead, 'office', null);
end $$;

-- attendance: attended | no_show | cancelled (counsellor or head); a campus visit attended moves the enquiry to Visited
create or replace function adm.event_mark(p_org uuid, p_reg bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare r adm.event_reg; e adm.event;
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads mark attendance'; end if;
  if p_status not in ('attended', 'no_show', 'cancelled', 'registered') then raise exception 'Unknown state'; end if;
  update adm.event_reg set status = p_status, marked_at = now() where id = p_reg and org_id = p_org returning * into r;
  if r.id is null then raise exception 'Unknown registration'; end if;
  select * into e from adm.event where id = r.event_id;
  if p_status = 'attended' then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, r.lead_id, auth.uid(), adm._actor_name(), case when e.kind in ('campus_visit', 'open_day', 'fair') then 'visit' else 'system' end, left('Attended ' || e.title, 1000), jsonb_build_object('event_id', e.id));
    update adm.lead set stage = 'visited', last_contact_at = now() where id = r.lead_id and e.kind in ('campus_visit', 'open_day') and stage in ('new', 'contacted', 'interested', 'visit_booked');
  end if;
end $$;

create or replace function adm.event_roster(p_org uuid, p_event bigint)
returns table (reg_id bigint, lead_id bigint, lead_no text, full_name text, phone text, email text, stage text, status text, via text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, l.id, l.lead_no, l.full_name, l.phone, l.email, l.stage, r.status, r.via, r.created_at
    from adm.event_reg r join adm.lead l on l.id = r.lead_id
   where r.event_id = p_event and r.org_id = p_org and (p_org in (select adm.orgs_seeing_all()) or adm._lead_ok(p_org, l.id))
   order by l.full_name
$$;

create or replace function adm.event_counts(p_org uuid) returns table (event_id bigint, registered bigint, attended bigint, applied bigint)
language sql stable security definer set search_path = '' as $$
  select r.event_id, count(*) filter (where r.status <> 'cancelled'), count(*) filter (where r.status = 'attended'),
         count(*) filter (where l.stage in ('applied', 'offered', 'admitted'))
    from adm.event_reg r join adm.lead l on l.id = r.lead_id where r.org_id = p_org and adm.has_role(p_org, 'viewer') group by r.event_id
$$;

-- reminders before the event (the job, every 15 minutes): each chosen "hours before" once per registration
create or replace function adm.event_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare x record; e adm.event; n int := 0; h int;
begin
  for x in select r.id, r.lead_id, r.reminded, r.event_id from adm.event_reg r join adm.event ev on ev.id = r.event_id
            where r.status = 'registered' and ev.remind_template_id is not null and ev.starts_at > now() and ev.starts_at < now() + interval '8 days'
              and adm.writable(ev.org_id) limit 5000 loop
    select * into e from adm.event where id = x.event_id;
    select max(hh) into h from unnest(e.remind_hours) hh where e.starts_at - make_interval(hours => hh) <= now() and not (hh = any (x.reminded));
    continue when h is null;
    perform set_config('adm.wok', e.org_id::text, true);
    perform adm._event_msg(e, x.lead_id, e.remind_template_id);
    update adm.event_reg set reminded = (select array_agg(distinct hh) from unnest(reminded || array(select hh from unnest(e.remind_hours) hh where hh >= h)) hh) where id = x.id;
    n := n + 1;
  end loop;
  return n;
end $$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('adm-event-reminders', '*/15 * * * *', 'select adm.event_reminders()');
  end if;
exception when others then raise notice 'admissions event job not scheduled: %', sqlerrm;
end $c$;

alter table adm.event enable row level security;
alter table adm.event_reg enable row level security;
drop policy if exists event_read on adm.event;
create policy event_read on adm.event for select to authenticated using (adm.has_role(org_id, 'viewer'));
revoke all on adm.event, adm.event_reg from public, anon, authenticated;
grant select on adm.event to authenticated;
grant all on adm.event, adm.event_reg to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._event_msg(adm.event, bigint, bigint), adm._event_add(adm.event, bigint, text, jsonb), adm.event_register(text, text, jsonb), adm.event_public(text, text),
  adm.events_upcoming(text), adm.event_reminders() from authenticated;
grant execute on function adm.event_register(text, text, jsonb), adm.event_public(text, text), adm.events_upcoming(text), adm.event_reminders() to service_role;
grant execute on function adm.save_event(uuid, jsonb), adm.event_add_lead(uuid, bigint, bigint), adm.event_mark(uuid, bigint, text), adm.event_roster(uuid, bigint),
  adm.event_counts(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
