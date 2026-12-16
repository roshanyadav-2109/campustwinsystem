-- Eternity Admissions, package B (1041): the enquiries CRM. Lead sources and campaigns (UTM, cost, a public key), enquiries (leads) with
-- DPDP consent proof, one timeline per enquiry (calls with outcomes, WhatsApp, visits, notes, stage changes), stages, temperature and a
-- simple score, counsellor assignment (round robin by programme / campus / source), the follow-up queue, duplicates and merge, CSV import,
-- the public enquiry form and lead webhook (service role, by the institution's public code or a source key), and a one-time copy of the old
-- CampusTwin enquiries (public.admission_enquiry, kept as they are). Needs 1040. Idempotent. Self-test: scripts/test-1041.sql.
-- No message is sent anywhere: WhatsApp / SMS / email entries are what the counsellor did, typed in.
begin;

-- ============================================================ 1. tables
create table if not exists adm.source (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  kind         text not null check (kind in ('web_form', 'landing', 'walk_in', 'phone', 'whatsapp', 'email', 'fair', 'school_visit', 'aggregator',
                                             'ad_google', 'ad_meta', 'referral', 'agent', 'import', 'legacy', 'other')),
  name         text not null check (char_length(btrim(name)) between 2 and 80),
  campaign     text check (campaign is null or char_length(campaign) <= 120),
  utm_source   text check (utm_source is null or char_length(utm_source) <= 80),
  utm_medium   text check (utm_medium is null or char_length(utm_medium) <= 80),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 120),
  cost         integer check (cost is null or cost between 0 and 100000000),      -- whole rupees spent (campaign ROI)
  starts_on    date,
  ends_on      date,
  is_active    boolean not null default true,
  intake_key   text not null default encode(gen_random_bytes(18), 'hex') unique,   -- the form / webhook key of this source
  created_at   timestamptz not null default now(),
  unique (org_id, name)
);

create table if not exists adm.counter (
  org_id uuid not null references core.organisation(id) on delete cascade,
  kind   text not null,
  label  text not null,
  last   integer not null default 0,
  primary key (org_id, kind, label)
);

create table if not exists adm.lead (
  id                bigint generated always as identity primary key,
  org_id            uuid not null references core.organisation(id) on delete cascade,
  cycle_id          bigint not null references adm.cycle(id) on delete restrict,
  lead_no           text not null,
  full_name         text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone             text check (phone is null or phone ~ '^[0-9]{8,15}$'),
  alt_phone         text check (alt_phone is null or alt_phone ~ '^[0-9]{8,15}$'),
  email             text check (email is null or (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 160)),
  city              text check (city is null or char_length(city) <= 80),
  state             text check (state is null or char_length(state) <= 60),
  dob               date,
  parent_name       text check (parent_name is null or char_length(parent_name) <= 120),
  last_exam         text check (last_exam is null or char_length(last_exam) <= 80),          -- e.g. Class 12 (CBSE), B.Sc
  last_exam_pct     numeric(5,2) check (last_exam_pct is null or last_exam_pct between 0 and 100),
  result_awaited    boolean not null default false,
  entrance_exam     text check (entrance_exam is null or char_length(entrance_exam) <= 60),   -- JEE Main, CAT, CUET ...
  entrance_score    text check (entrance_score is null or char_length(entrance_score) <= 30),
  programme_id      bigint references adm.programme(id) on delete set null,
  programme2_id     bigint references adm.programme(id) on delete set null,
  source_id         bigint references adm.source(id) on delete set null,
  utm               jsonb check (utm is null or (jsonb_typeof(utm) = 'object' and pg_column_size(utm) <= 2000)),
  referred_by       text check (referred_by is null or char_length(referred_by) <= 120),
  stage             text not null default 'new' check (stage in ('new', 'contacted', 'interested', 'visit_booked', 'visited', 'applied', 'offered', 'admitted', 'lost')),
  temperature       text check (temperature in ('hot', 'warm', 'cold')),
  score             smallint not null default 0 check (score between 0 and 100),
  owner_id          uuid references auth.users(id) on delete set null,     -- the counsellor
  assigned_at       timestamptz,
  next_follow_up_at timestamptz,
  last_contact_at   timestamptz,
  attempts          integer not null default 0,
  lost_reason       text check (lost_reason in ('not_reachable', 'not_interested', 'fees', 'joined_elsewhere', 'not_eligible', 'distance', 'duplicate', 'other')),
  lost_to           text check (lost_to is null or char_length(lost_to) <= 120),             -- "joined which college"
  -- DPDP consent proof: when, through what, which wording version, and who said so
  consent_at        timestamptz,
  consent_channel   text check (consent_channel in ('web_form', 'office_verbal', 'import', 'webhook', 'legacy')),
  consent_version   integer,
  consent_by        text check (consent_by is null or char_length(consent_by) <= 200),
  duplicate_of      bigint references adm.lead(id) on delete set null,
  merged_into       bigint references adm.lead(id) on delete set null,
  legacy_enquiry_id bigint unique,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, lead_no),
  check (phone is not null or email is not null)
);
create index if not exists adm_lead_queue on adm.lead (org_id, owner_id, next_follow_up_at) where stage not in ('admitted', 'lost') and merged_into is null;
create index if not exists adm_lead_phone on adm.lead (org_id, phone) where phone is not null;
create index if not exists adm_lead_email on adm.lead (org_id, email) where email is not null;
create index if not exists adm_lead_list on adm.lead (org_id, cycle_id, created_at desc);
create index if not exists adm_lead_stage on adm.lead (org_id, cycle_id, stage);
create index if not exists adm_lead_programme on adm.lead (programme_id);
create index if not exists adm_lead_programme2 on adm.lead (programme2_id);
create index if not exists adm_lead_source on adm.lead (source_id);
create index if not exists adm_lead_owner on adm.lead (owner_id);
create index if not exists adm_lead_dup on adm.lead (duplicate_of) where duplicate_of is not null;
create index if not exists adm_lead_merged on adm.lead (merged_into) where merged_into is not null;
create index if not exists adm_lead_cycle on adm.lead (cycle_id);

create table if not exists adm.activity (
  id                bigint generated always as identity primary key,
  org_id            uuid not null references core.organisation(id) on delete cascade,
  lead_id           bigint not null references adm.lead(id) on delete cascade,
  at                timestamptz not null default now(),
  by_id             uuid,
  by_name           text,
  kind              text not null check (kind in ('call', 'whatsapp', 'sms', 'email', 'visit', 'note', 'stage', 'assign', 'merge', 'enquiry', 'system')),
  outcome           text check (outcome in ('connected', 'no_answer', 'busy', 'switched_off', 'wrong_number', 'call_back', 'not_interested')),
  note              text check (note is null or char_length(note) <= 1000),
  next_follow_up_at timestamptz,
  detail            jsonb
);
create index if not exists adm_activity_lead on adm.activity (lead_id, at desc);
create index if not exists adm_activity_org on adm.activity (org_id, at desc);

create table if not exists adm.assign_rule (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 2 and 80),
  programme_id bigint references adm.programme(id) on delete cascade,
  campus       text check (campus is null or char_length(campus) <= 120),
  source_id    bigint references adm.source(id) on delete cascade,
  counsellors  uuid[] not null check (cardinality(counsellors) between 1 and 100),
  next_index   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists adm_assign_rule_org on adm.assign_rule (org_id);
create index if not exists adm_assign_rule_programme on adm.assign_rule (programme_id);
create index if not exists adm_assign_rule_source on adm.assign_rule (source_id);

-- the public form and webhook: every call written down (for abuse checks), never edited
create table if not exists adm.intake_log (
  id      bigint generated always as identity primary key,
  org_id  uuid not null references core.organisation(id) on delete cascade,
  at      timestamptz not null default now(),
  channel text not null check (channel in ('web_form', 'webhook')),
  result  text not null check (result in ('added', 'repeat', 'refused')),
  lead_id bigint references adm.lead(id) on delete set null,
  detail  jsonb
);
create index if not exists adm_intake_log_org on adm.intake_log (org_id, at desc);
create index if not exists adm_intake_log_lead on adm.intake_log (lead_id);

-- the trail and the write guard (the event trigger does this; again for databases without it)
select adm.audit_attach('adm.source'), adm.attach_write_guard('adm.source');
select adm.audit_attach('adm.lead'), adm.attach_write_guard('adm.lead');
select adm.audit_attach('adm.assign_rule'), adm.attach_write_guard('adm.assign_rule');
select adm.attach_write_guard('adm.counter');
-- the timeline is its own record (every entry names who and when): no second copy in the trail; the counter is bookkeeping
drop trigger if exists audit_change on adm.activity;
drop trigger if exists audit_change on adm.counter;
drop trigger if exists audit_change on adm.intake_log;
drop trigger if exists write_guard on adm.intake_log;
select adm.attach_write_guard('adm.activity');

create or replace function adm.activity_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  if tg_op = 'UPDATE' and current_setting('adm.merge', true) = 'on' then return new; end if;
  raise exception 'The timeline cannot be edited';
end $$;
drop trigger if exists activity_no_change on adm.activity;
create trigger activity_no_change before update or delete on adm.activity for each row execute function adm.activity_append_only();
drop trigger if exists intake_log_no_change on adm.intake_log;
create trigger intake_log_no_change before update or delete on adm.intake_log for each row execute function adm.access_event_append_only();

-- score (0-100): how far along, how warm, how complete. Kept by a trigger, so every writer gets it.
create or replace function adm.lead_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  new.score := least(100,
      case new.stage when 'new' then 10 when 'contacted' then 20 when 'interested' then 40 when 'visit_booked' then 55 when 'visited' then 65
                     when 'applied' then 80 when 'offered' then 90 when 'admitted' then 100 else 0 end
    + case when new.stage in ('lost', 'admitted') then 0 else
        case new.temperature when 'hot' then 15 when 'warm' then 7 else 0 end
      + case when new.programme_id is not null then 5 else 0 end
      + case when new.email is not null and new.phone is not null then 5 else 0 end
      + case when new.entrance_score is not null or new.last_exam_pct is not null then 5 else 0 end end);
  return new;
end $$;
drop trigger if exists lead_touch on adm.lead;
create trigger lead_touch before insert or update on adm.lead for each row execute function adm.lead_touch();

-- ============================================================ 2. helpers
create or replace function adm._norm_phone(p text) returns text language sql immutable as $$
  select case
    when d is null or d = '' then null
    when char_length(d) = 12 and d like '91%' then substr(d, 3)
    when char_length(d) = 11 and d like '0%' then substr(d, 2)
    else d end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') d) x
$$;

create or replace function adm._norm_email(p text) returns text language sql immutable as $$
  select nullif(lower(btrim(coalesce(p, ''))), '')
$$;

-- Organisations where the person sees every enquiry: heads, viewers, and counsellors / verifiers with no programme or campus limit.
create or replace function adm.orgs_seeing_all() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o from adm.my_orgs() o
   where adm.has_role(o, 'head') or exists (select 1 from adm.role_grant g where g.org_id = o and g.user_id = auth.uid()
           and (g.role = 'viewer' or (coalesce(jsonb_array_length(g.scope -> 'programmes'), 0) = 0 and coalesce(jsonb_array_length(g.scope -> 'campuses'), 0) = 0)))
$$;

-- Programmes inside a limited counsellor's / verifier's scope.
create or replace function adm.my_scope_programmes() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select p.id from adm.role_grant g join adm.programme p on p.org_id = g.org_id
   where g.user_id = auth.uid() and g.role in ('counsellor', 'verifier') and adm.has_role(g.org_id, 'viewer')
     and (coalesce(jsonb_array_length(g.scope -> 'programmes'), 0) = 0 or g.scope -> 'programmes' ? p.code)
     and (coalesce(jsonb_array_length(g.scope -> 'campuses'), 0) = 0 or (p.campus is not null and g.scope -> 'campuses' ? p.campus))
$$;

create or replace function adm._lead_ok(p_org uuid, p_lead bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from adm.lead l where l.id = p_lead and l.org_id = p_org
    and (l.org_id in (select adm.orgs_seeing_all()) or (l.owner_id = auth.uid() and adm.has_role(p_org, 'viewer'))
         or l.programme_id in (select adm.my_scope_programmes())))
$$;

create or replace function adm._actor_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) from auth.users u where u.id = auth.uid()
$$;

create or replace function adm._next_no(p_org uuid, p_kind text, p_label text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into adm.counter (org_id, kind, label, last) values (p_org, p_kind, p_label, 1)
  on conflict (org_id, kind, label) do update set last = adm.counter.last + 1
  returning last into n;
  return n;
end $$;

-- the short label of a cycle for numbers: "2027-28" -> "27"
create or replace function adm._cycle_label(p_cycle bigint) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(substring((select name from adm.cycle where id = p_cycle) from '^\d{2}(\d{2})'), to_char(now(), 'YY'))
$$;

create or replace function adm._current_cycle(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select id from adm.cycle where org_id = p_org and is_current
$$;

-- The standard sources every institution starts with (more are added in Sources).
create or replace function adm._ensure_sources(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into adm.source (org_id, kind, name)
  select p_org, k, n from (values ('web_form', 'Website enquiry form'), ('walk_in', 'Walk-in'), ('phone', 'Phone call'), ('whatsapp', 'WhatsApp'),
                                  ('referral', 'Referral'), ('import', 'File import')) v(k, n)
  on conflict (org_id, name) do nothing;
end $$;

-- Round robin: the first active rule that fits (programme, campus, source; the most specific first), next counsellor in turn.
-- Counsellors who no longer hold a role are skipped.
create or replace function adm._auto_owner(p_org uuid, p_programme bigint, p_source bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r adm.assign_rule; v_campus text := (select campus from adm.programme where id = p_programme); n int; i int; v uuid;
begin
  select * into r from adm.assign_rule a
   where a.org_id = p_org and a.is_active
     and (a.programme_id is null or a.programme_id = p_programme)
     and (a.campus is null or a.campus = v_campus)
     and (a.source_id is null or a.source_id = p_source)
   order by (a.programme_id is not null)::int + (a.campus is not null)::int + (a.source_id is not null)::int desc, a.id
   limit 1 for update;
  if r.id is null then return null; end if;
  n := cardinality(r.counsellors);
  for i in 0 .. n - 1 loop
    v := r.counsellors[((r.next_index + i) % n) + 1];
    if exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = v and g.role in ('counsellor', 'adm_head')) then
      update adm.assign_rule set next_index = (r.next_index + i + 1) % n where id = r.id;
      return v;
    end if;
  end loop;
  return null;
end $$;

-- ============================================================ 3. making an enquiry (one core for every channel)
-- p: full_name, phone, alt_phone, email, city, state, dob, parent_name, last_exam, last_exam_pct, result_awaited, entrance_exam,
--    entrance_score, programme_id | programme_code, programme2_id, source_id, utm{}, referred_by, temperature, owner_id, note
-- Returns {id, lead_no, repeat}. A repeat (same phone or email, same cycle, still open) adds a timeline line instead of a new enquiry.
create or replace function adm._make_lead(p_org uuid, p jsonb, p_channel text, p_consent_by text, p_force boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cycle bigint := adm._current_cycle(p_org); v_phone text := adm._norm_phone(p ->> 'phone'); v_email text := adm._norm_email(p ->> 'email');
        v_prog bigint; v_prog2 bigint; v_src bigint; v_existing adm.lead; v_id bigint; v_no text; v_owner uuid; v_ver int; v_name text := btrim(coalesce(p ->> 'full_name', ''));
begin
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  if char_length(v_name) < 2 then raise exception 'Enter the student''s name'; end if;
  if v_phone is null and v_email is null then raise exception 'Enter a phone number or an email'; end if;
  if v_phone is not null and v_phone !~ '^[0-9]{8,15}$' then raise exception 'Enter a valid phone number'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  perform adm._ensure_sources(p_org);
  v_prog := coalesce(nullif(p ->> 'programme_id', '')::bigint,
                     (select id from adm.programme where org_id = p_org and code = upper(btrim(p ->> 'programme_code'))));
  if v_prog is not null and not exists (select 1 from adm.programme where id = v_prog and org_id = p_org) then raise exception 'Unknown programme'; end if;
  v_prog2 := nullif(p ->> 'programme2_id', '')::bigint;
  if v_prog2 is not null and not exists (select 1 from adm.programme where id = v_prog2 and org_id = p_org) then v_prog2 := null; end if;
  v_src := nullif(p ->> 'source_id', '')::bigint;
  if v_src is not null and not exists (select 1 from adm.source where id = v_src and org_id = p_org) then raise exception 'Unknown source'; end if;
  if v_src is null then
    v_src := (select id from adm.source where org_id = p_org and kind = case p_channel when 'web_form' then 'web_form' when 'import' then 'import' when 'office_verbal' then 'walk_in' else 'other' end
              order by id limit 1);
  end if;

  select * into v_existing from adm.lead l
   where l.org_id = p_org and l.cycle_id = v_cycle and l.merged_into is null and l.stage not in ('lost', 'admitted')
     and ((v_phone is not null and (l.phone = v_phone or l.alt_phone = v_phone)) or (v_email is not null and l.email = v_email))
   order by l.id limit 1;
  if v_existing.id is not null and not p_force then
    if p_channel = 'office_verbal' then raise exception 'DUPLICATE:%', v_existing.lead_no; end if;
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, v_existing.id, auth.uid(), coalesce(adm._actor_name(), 'Enquiry form'), 'enquiry',
            left('Enquired again' || coalesce(' (' || (select name from adm.source where id = v_src) || ')', '') || coalesce(': ' || nullif(btrim(p ->> 'note'), ''), ''), 1000),
            jsonb_build_object('source_id', v_src, 'utm', p -> 'utm', 'programme_id', v_prog));
    -- a second programme asked for later is kept
    update adm.lead set programme2_id = coalesce(programme2_id, case when v_prog is distinct from programme_id then v_prog end)
     where id = v_existing.id;
    return jsonb_build_object('id', v_existing.id, 'lead_no', v_existing.lead_no, 'repeat', true);
  end if;

  v_no := 'E' || adm._cycle_label(v_cycle) || '-' || lpad(adm._next_no(p_org, 'lead', adm._cycle_label(v_cycle))::text, 5, '0');
  v_owner := nullif(p ->> 'owner_id', '')::uuid;
  if v_owner is not null and not exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = v_owner and g.role in ('counsellor', 'adm_head'))
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = v_owner and m.status = 'active' and m.role in ('owner', 'admin')) then
    raise exception 'Choose a counsellor of this institution';
  end if;
  v_owner := coalesce(v_owner, adm._auto_owner(p_org, v_prog, v_src));
  select consent_version into v_ver from adm.settings where org_id = p_org;
  insert into adm.lead (org_id, cycle_id, lead_no, full_name, phone, alt_phone, email, city, state, dob, parent_name, last_exam, last_exam_pct,
                        result_awaited, entrance_exam, entrance_score, programme_id, programme2_id, source_id, utm, referred_by, temperature,
                        owner_id, assigned_at, next_follow_up_at, consent_at, consent_channel, consent_version, consent_by, duplicate_of, created_by)
  values (p_org, v_cycle, v_no, v_name, v_phone, adm._norm_phone(p ->> 'alt_phone'), v_email, nullif(btrim(p ->> 'city'), ''), nullif(btrim(p ->> 'state'), ''),
          nullif(p ->> 'dob', '')::date, nullif(btrim(p ->> 'parent_name'), ''), nullif(btrim(p ->> 'last_exam'), ''), nullif(p ->> 'last_exam_pct', '')::numeric,
          coalesce((p ->> 'result_awaited')::boolean, false), nullif(btrim(p ->> 'entrance_exam'), ''), nullif(btrim(p ->> 'entrance_score'), ''),
          v_prog, v_prog2, v_src, case when jsonb_typeof(p -> 'utm') = 'object' then p -> 'utm' end, nullif(btrim(p ->> 'referred_by'), ''),
          nullif(p ->> 'temperature', ''), v_owner, case when v_owner is not null then now() end,
          coalesce(nullif(p ->> 'next_follow_up_at', '')::timestamptz, case when v_owner is not null then now() + interval '1 day' end),
          now(), p_channel, v_ver, left(p_consent_by, 200), v_existing.id, auth.uid())
  returning id into v_id;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
  values (p_org, v_id, auth.uid(), coalesce(adm._actor_name(), case p_channel when 'web_form' then 'Enquiry form' when 'webhook' then 'Lead feed' else 'System' end),
          'enquiry', left(nullif(btrim(p ->> 'note'), ''), 1000), jsonb_build_object('channel', p_channel, 'source_id', v_src));
  if v_owner is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, detail)
    values (p_org, v_id, auth.uid(), coalesce(adm._actor_name(), 'Round robin'), 'assign', jsonb_build_object('to', v_owner, 'auto', p ->> 'owner_id' is null));
  end if;
  return jsonb_build_object('id', v_id, 'lead_no', v_no, 'repeat', false);
end $$;

-- The office types an enquiry (walk-in, call). Consent: what the person said, recorded with who typed it.
-- A same-cycle open enquiry with the same phone or email is refused with 'DUPLICATE:<number>' unless p.force is true.
create or replace function adm.add_lead(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_prog bigint := nullif(p ->> 'programme_id', '')::bigint;
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads add enquiries'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then raise exception 'Ask for and tick the consent to contact before saving'; end if;
  if v_prog is not null and not adm.in_scope(p_org, (select code from adm.programme where id = v_prog and org_id = p_org), (select campus from adm.programme where id = v_prog)) then
    raise exception 'That programme is outside your scope';
  end if;
  -- a counsellor who does not choose takes the enquiry themselves (heads leave it to the rules)
  if nullif(p ->> 'owner_id', '') is null and not adm.has_role(p_org, 'head') then p := p || jsonb_build_object('owner_id', auth.uid()); end if;
  return adm._make_lead(p_org, p, 'office_verbal', 'verbal consent, typed by ' || coalesce(adm._actor_name(), 'office'), coalesce((p ->> 'force')::boolean, false));
end $$;

-- The public enquiry form (service role only: the app's /enquire/<code> page, behind the edge form limit).
-- p as _make_lead plus consent (must be true), source_key (a source's intake key, for landing pages), utm{}.
create or replace function adm.public_enquiry(p_code text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s adm.settings; v_src bigint; r jsonb;
begin
  select * into s from adm.settings where public_code = lower(btrim(coalesce(p_code, '')));
  if s.org_id is null or not adm.subscribed(s.org_id) or not adm.writable(s.org_id) then raise exception 'This enquiry form is not open'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then
    raise exception 'Please tick the consent box';
  end if;
  if nullif(p ->> 'source_key', '') is not null then
    select id into v_src from adm.source where org_id = s.org_id and intake_key = p ->> 'source_key' and is_active;
  end if;
  -- only the fields a visitor may give: never an owner, a stage or a temperature
  r := adm._make_lead(s.org_id, jsonb_strip_nulls(jsonb_build_object(
          'full_name', left(p ->> 'full_name', 120), 'phone', p ->> 'phone', 'email', p ->> 'email', 'city', left(p ->> 'city', 80),
          'state', left(p ->> 'state', 60), 'programme_id', (select id from adm.programme where org_id = s.org_id and id = nullif(p ->> 'programme_id', '')::bigint and is_open),
          'last_exam', left(p ->> 'last_exam', 80), 'last_exam_pct', case when p ->> 'last_exam_pct' ~ '^\d{1,3}(\.\d{1,2})?$' and (p ->> 'last_exam_pct')::numeric <= 100 then p ->> 'last_exam_pct' end,
          'note', left(p ->> 'note', 500), 'source_id', v_src,
          'utm', case when jsonb_typeof(p -> 'utm') = 'object' then (select jsonb_object_agg(k, left(v, 120)) from jsonb_each_text(p -> 'utm') e(k, v)
                                                                      where k in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'referrer')) end)),
        'web_form', 'ticked on the enquiry form', false);
  insert into adm.intake_log (org_id, channel, result, lead_id) values (s.org_id, 'web_form', case when (r ->> 'repeat')::boolean then 'repeat' else 'added' end, (r ->> 'id')::bigint);
  return jsonb_build_object('lead_no', r ->> 'lead_no', 'name', coalesce(s.brand_name, s.display_name));
end $$;

-- A lead feed (Google / Meta lead forms, an aggregator, a landing page builder): service role only, from the app's /api/leads route,
-- authenticated by the source's intake key. The feed must say consent was given (consent: true).
create or replace function adm.webhook_lead(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare src adm.source; r jsonb;
begin
  select * into src from adm.source where intake_key = btrim(coalesce(p_key, '')) and is_active;
  if src.id is null or not adm.subscribed(src.org_id) or not adm.writable(src.org_id) then raise exception 'Unknown or closed source'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then
    raise exception 'The lead must carry consent: true';
  end if;
  r := adm._make_lead(src.org_id, jsonb_strip_nulls(jsonb_build_object(
          'full_name', left(p ->> 'full_name', 120), 'phone', p ->> 'phone', 'email', p ->> 'email', 'city', left(p ->> 'city', 80),
          'state', left(p ->> 'state', 60), 'programme_code', left(p ->> 'programme_code', 20), 'note', left(p ->> 'note', 500), 'source_id', src.id,
          'utm', case when jsonb_typeof(p -> 'utm') = 'object' then p -> 'utm' end)),
        'webhook', 'consent sent by ' || src.name, false);
  insert into adm.intake_log (org_id, channel, result, lead_id, detail)
  values (src.org_id, 'webhook', case when (r ->> 'repeat')::boolean then 'repeat' else 'added' end, (r ->> 'id')::bigint, jsonb_build_object('source', src.id));
  return jsonb_build_object('lead_no', r ->> 'lead_no', 'repeat', (r ->> 'repeat')::boolean);
end $$;

-- File import (head): up to 2,000 rows [{full_name, phone, email, city, state, programme_code, source_name, note}]. Repeats are counted,
-- not added. Consent: the file is the proof, recorded with the file name and who imported it.
create or replace function adm.import_leads(p_org uuid, p_rows jsonb, p_file text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; x jsonb; v_added int := 0; v_repeat int := 0; v_errors jsonb := '[]'::jsonb; i int := 0; v_src bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head imports enquiries'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Import at most 2,000 rows at a time'; end if;
  perform adm._ensure_sources(p_org);
  perform set_config('adm.quiet', 'on', true);
  for x in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      v_src := case when nullif(btrim(x ->> 'source_name'), '') is not null then (select id from adm.source where org_id = p_org and lower(name) = lower(btrim(x ->> 'source_name'))) end;
      r := adm._make_lead(p_org, (x || jsonb_strip_nulls(jsonb_build_object('source_id', v_src))) - 'owner_id' - 'temperature', 'import',
                          left('imported by ' || coalesce(adm._actor_name(), 'office') || ' from ' || coalesce(nullif(btrim(p_file), ''), 'a file'), 200), false);
      if (r ->> 'repeat')::boolean then v_repeat := v_repeat + 1; else v_added := v_added + 1; end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', i, 'error', sqlerrm);
    end;
  end loop;
  perform set_config('adm.quiet', 'off', true);
  perform adm._log(p_org, 'batch', 'imported', 'lead', null, coalesce(p_file, 'file'), null, null, null,
                   jsonb_build_object('added', v_added, 'repeat', v_repeat, 'errors', jsonb_array_length(v_errors)));
  return jsonb_build_object('added', v_added, 'repeat', v_repeat, 'errors', v_errors);
end $$;

-- One-time copy of the old CampusTwin enquiries (public.admission_enquiry, 0042-0624) of this account's campuses. Head only; running it
-- again copies only what is new. The old rows are not changed.
create or replace function adm.import_legacy(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_cycle bigint := adm._current_cycle(p_org); v_src bigint; n int := 0; e record; v_id bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head copies the old enquiries'; end if;
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  insert into adm.source (org_id, kind, name) values (p_org, 'legacy', 'CampusTwin (before Admissions)') on conflict (org_id, name) do nothing;
  select id into v_src from adm.source where org_id = p_org and name = 'CampusTwin (before Admissions)';
  perform set_config('adm.quiet', 'on', true);
  for e in select q.*, c.name as class_name, s.name as campus_name
             from public.admission_enquiry q join public.school s on s.id = q.school_id join core.organisation o on o.id = s.org_id
             left join public.class c on c.id = q.class_id
            where o.account_id = v_acc and not exists (select 1 from adm.lead l where l.legacy_enquiry_id = q.id)
              and (adm._norm_phone(q.phone) ~ '^[0-9]{8,15}$' or adm._norm_email(q.email) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
            order by q.id loop
    insert into adm.lead (org_id, cycle_id, lead_no, full_name, phone, email, parent_name, source_id, stage, owner_id, consent_at, consent_channel, consent_by,
                          legacy_enquiry_id, created_at, next_follow_up_at)
    values (p_org, v_cycle, 'E' || adm._cycle_label(v_cycle) || '-' || lpad(adm._next_no(p_org, 'lead', adm._cycle_label(v_cycle))::text, 5, '0'),
            left(e.child_name, 120), case when adm._norm_phone(e.phone) ~ '^[0-9]{8,15}$' then adm._norm_phone(e.phone) end,
            case when adm._norm_email(e.email) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then adm._norm_email(e.email) end, left(e.guardian_name, 120), v_src,
            case e.status when 'new' then 'new' when 'contacted' then 'contacted' when 'visit_scheduled' then 'visit_booked' when 'applied' then 'applied'
                          when 'offered' then 'offered' when 'accepted' then 'offered' when 'waitlisted' then 'applied' when 'admitted' then 'admitted' else 'lost' end,
            null, coalesce(e.consent_at, e.created_at), 'legacy', left(coalesce(e.consent_by, 'recorded in CampusTwin before Admissions'), 200),
            e.id, e.created_at, case when e.next_follow_up is not null then e.next_follow_up::timestamptz end)
    returning id into v_id;
    update adm.lead set lost_reason = 'other' where id = v_id and stage = 'lost';
    insert into adm.activity (org_id, lead_id, at, by_name, kind, note, detail)
    values (p_org, v_id, e.created_at, 'CampusTwin', 'enquiry',
            left(concat_ws('. ', 'Copied from CampusTwin (' || e.campus_name || coalesce(', ' || e.class_name, '') || ')', nullif(e.message, '')), 1000),
            jsonb_build_object('legacy_enquiry_id', e.id, 'status', e.status, 'source', e.source));
    insert into adm.activity (org_id, lead_id, at, by_name, kind, note, next_follow_up_at)
    select p_org, v_id, f.created_at, 'CampusTwin', 'note', left(f.note, 1000), f.next_follow_up::timestamptz
      from public.admission_followup f where f.enquiry_id = e.id order by f.created_at;
    n := n + 1;
  end loop;
  perform set_config('adm.quiet', 'off', true);
  perform adm._log(p_org, 'batch', 'copied', 'lead', null, 'Old CampusTwin enquiries', null, null, null, jsonb_build_object('copied', n));
  return n;
end $$;

-- ============================================================ 4. working an enquiry
-- p: kind (call | whatsapp | sms | email | visit | note), outcome (calls), note, next_follow_up_at (timestamptz, or null = keep),
--    clear_follow_up (true = nothing planned), stage (optional move), temperature (optional)
create or replace function adm.log_activity(p_org uuid, p_lead bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l adm.lead; v_kind text := p ->> 'kind'; v_next timestamptz := nullif(p ->> 'next_follow_up_at', '')::timestamptz; v_id bigint;
        v_stage text := nullif(p ->> 'stage', '');
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  if v_kind not in ('call', 'whatsapp', 'sms', 'email', 'visit', 'note') then raise exception 'Choose what you did'; end if;
  if v_kind <> 'call' and p ->> 'outcome' is not null then p := p - 'outcome'; end if;
  if v_kind = 'call' and nullif(p ->> 'outcome', '') is null then raise exception 'Choose how the call went'; end if;
  if v_kind = 'note' and nullif(btrim(p ->> 'note'), '') is null then raise exception 'Write the note'; end if;
  if v_next is not null and v_next < now() - interval '1 day' then raise exception 'The next follow-up cannot be in the past'; end if;
  select * into l from adm.lead where id = p_lead for update;
  if l.merged_into is not null then raise exception 'This enquiry was merged into another; work on that one'; end if;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, outcome, note, next_follow_up_at)
  values (p_org, p_lead, auth.uid(), adm._actor_name(), v_kind, nullif(p ->> 'outcome', ''), nullif(btrim(p ->> 'note'), ''), v_next)
  returning id into v_id;
  update adm.lead set
    last_contact_at = case when v_kind <> 'note' then now() else last_contact_at end,
    attempts = attempts + case when v_kind = 'call' then 1 else 0 end,
    next_follow_up_at = case when coalesce((p ->> 'clear_follow_up')::boolean, false) then null else coalesce(v_next, next_follow_up_at) end,
    temperature = coalesce(nullif(p ->> 'temperature', ''), temperature),
    stage = case when stage = 'new' and v_kind <> 'note' and coalesce(p ->> 'outcome', 'connected') not in ('no_answer', 'busy', 'switched_off', 'wrong_number') then 'contacted'
                 when v_kind = 'visit' and stage in ('new', 'contacted', 'interested', 'visit_booked') then 'visited' else stage end
  where id = p_lead;
  if v_stage is not null then perform adm.set_stage(p_org, p_lead, v_stage, null, null, null); end if;
  return v_id;
end $$;

create or replace function adm.set_stage(p_org uuid, p_lead bigint, p_stage text, p_lost_reason text default null, p_lost_to text default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l adm.lead;
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  if p_stage not in ('new', 'contacted', 'interested', 'visit_booked', 'visited', 'applied', 'offered', 'admitted', 'lost') then raise exception 'Unknown stage'; end if;
  -- applied / offered / admitted come from applications, offers and Admit (packages C-E); a head may set them by hand meanwhile
  if p_stage in ('applied', 'offered', 'admitted') and not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets this stage by hand'; end if;
  if p_stage = 'lost' and coalesce(p_lost_reason, '') not in ('not_reachable', 'not_interested', 'fees', 'joined_elsewhere', 'not_eligible', 'distance', 'duplicate', 'other') then
    raise exception 'Choose why the enquiry was lost';
  end if;
  select * into l from adm.lead where id = p_lead for update;
  if l.stage = p_stage then return; end if;
  update adm.lead set stage = p_stage,
         lost_reason = case when p_stage = 'lost' then p_lost_reason end,
         lost_to = case when p_stage = 'lost' then nullif(btrim(p_lost_to), '') end,
         next_follow_up_at = case when p_stage in ('lost', 'admitted') then null else next_follow_up_at end
   where id = p_lead;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
  values (p_org, p_lead, auth.uid(), adm._actor_name(), 'stage', nullif(btrim(p_note), ''),
          jsonb_build_object('from', l.stage, 'to', p_stage, 'lost_reason', p_lost_reason, 'lost_to', nullif(btrim(p_lost_to), '')));
end $$;

-- p: any of full_name, phone, alt_phone, email, city, state, dob, parent_name, last_exam, last_exam_pct, result_awaited, entrance_exam,
--    entrance_score, programme_id, programme2_id, source_id, referred_by, temperature, next_follow_up_at
create or replace function adm.update_lead(p_org uuid, p_lead bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prog bigint;
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  if p ? 'programme_id' then
    v_prog := nullif(p ->> 'programme_id', '')::bigint;
    if v_prog is not null and not exists (select 1 from adm.programme where id = v_prog and org_id = p_org) then raise exception 'Unknown programme'; end if;
  end if;
  if p ? 'phone' and adm._norm_phone(p ->> 'phone') is not null and adm._norm_phone(p ->> 'phone') !~ '^[0-9]{8,15}$' then raise exception 'Enter a valid phone number'; end if;
  update adm.lead set
    full_name = coalesce(nullif(btrim(p ->> 'full_name'), ''), full_name),
    phone = case when p ? 'phone' then adm._norm_phone(p ->> 'phone') else phone end,
    alt_phone = case when p ? 'alt_phone' then adm._norm_phone(p ->> 'alt_phone') else alt_phone end,
    email = case when p ? 'email' then adm._norm_email(p ->> 'email') else email end,
    city = case when p ? 'city' then nullif(btrim(p ->> 'city'), '') else city end,
    state = case when p ? 'state' then nullif(btrim(p ->> 'state'), '') else state end,
    dob = case when p ? 'dob' then nullif(p ->> 'dob', '')::date else dob end,
    parent_name = case when p ? 'parent_name' then nullif(btrim(p ->> 'parent_name'), '') else parent_name end,
    last_exam = case when p ? 'last_exam' then nullif(btrim(p ->> 'last_exam'), '') else last_exam end,
    last_exam_pct = case when p ? 'last_exam_pct' then nullif(p ->> 'last_exam_pct', '')::numeric else last_exam_pct end,
    result_awaited = case when p ? 'result_awaited' then coalesce((p ->> 'result_awaited')::boolean, false) else result_awaited end,
    entrance_exam = case when p ? 'entrance_exam' then nullif(btrim(p ->> 'entrance_exam'), '') else entrance_exam end,
    entrance_score = case when p ? 'entrance_score' then nullif(btrim(p ->> 'entrance_score'), '') else entrance_score end,
    programme_id = case when p ? 'programme_id' then v_prog else programme_id end,
    programme2_id = case when p ? 'programme2_id' then (select id from adm.programme where id = nullif(p ->> 'programme2_id', '')::bigint and org_id = p_org) else programme2_id end,
    source_id = case when p ? 'source_id' then (select id from adm.source where id = nullif(p ->> 'source_id', '')::bigint and org_id = p_org) else source_id end,
    referred_by = case when p ? 'referred_by' then nullif(btrim(p ->> 'referred_by'), '') else referred_by end,
    temperature = case when p ? 'temperature' then nullif(p ->> 'temperature', '') else temperature end,
    next_follow_up_at = case when p ? 'next_follow_up_at' then nullif(p ->> 'next_follow_up_at', '')::timestamptz else next_follow_up_at end
  where id = p_lead and org_id = p_org;
end $$;

-- Assign enquiries to a counsellor (head), or take an unassigned one yourself (counsellor, in scope). p_owner null = unassign (head).
create or replace function adm.assign_leads(p_org uuid, p_leads bigint[], p_owner uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_head boolean := adm.has_role(p_org, 'head'); v_id bigint; n int := 0; v_old uuid;
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads assign enquiries'; end if;
  if not v_head and p_owner is distinct from auth.uid() then raise exception 'Counsellors can only take enquiries themselves'; end if;
  if p_owner is not null and not exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = p_owner and g.role in ('counsellor', 'adm_head'))
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_owner and m.status = 'active' and m.role in ('owner', 'admin')) then
    raise exception 'Choose a counsellor of this institution';
  end if;
  if cardinality(coalesce(p_leads, '{}')) > 500 then raise exception 'Assign at most 500 at a time'; end if;
  foreach v_id in array coalesce(p_leads, '{}') loop
    if not adm._lead_ok(p_org, v_id) then continue; end if;
    select owner_id into v_old from adm.lead where id = v_id for update;
    if not v_head and v_old is not null then continue; end if;
    if v_old is not distinct from p_owner then continue; end if;
    update adm.lead set owner_id = p_owner, assigned_at = case when p_owner is not null then now() end,
           next_follow_up_at = coalesce(next_follow_up_at, case when p_owner is not null then now() + interval '1 day' end)
     where id = v_id;
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, detail)
    values (p_org, v_id, auth.uid(), adm._actor_name(), 'assign', jsonb_build_object('from', v_old, 'to', p_owner));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Merge two enquiries of one person (head): the timeline moves to the kept one, empty fields are filled from the other, the other is
-- closed as a duplicate (kept, never deleted).
create or replace function adm.merge_leads(p_org uuid, p_keep bigint, p_drop bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare k adm.lead; d adm.lead;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head merges enquiries'; end if;
  if p_keep = p_drop then raise exception 'Choose two different enquiries'; end if;
  select * into k from adm.lead where id = p_keep and org_id = p_org for update;
  select * into d from adm.lead where id = p_drop and org_id = p_org for update;
  if k.id is null or d.id is null then raise exception 'Unknown enquiry'; end if;
  if k.merged_into is not null or d.merged_into is not null then raise exception 'One of these was already merged'; end if;
  perform set_config('adm.merge', 'on', true);
  update adm.activity set lead_id = p_keep where lead_id = p_drop;
  perform set_config('adm.merge', 'off', true);
  update adm.lead set
    phone = coalesce(phone, d.phone), alt_phone = coalesce(alt_phone, case when d.phone is distinct from k.phone then d.phone end, d.alt_phone),
    email = coalesce(email, d.email), city = coalesce(city, d.city), state = coalesce(state, d.state), dob = coalesce(dob, d.dob),
    parent_name = coalesce(parent_name, d.parent_name), last_exam = coalesce(last_exam, d.last_exam), last_exam_pct = coalesce(last_exam_pct, d.last_exam_pct),
    entrance_exam = coalesce(entrance_exam, d.entrance_exam), entrance_score = coalesce(entrance_score, d.entrance_score),
    programme_id = coalesce(programme_id, d.programme_id), programme2_id = coalesce(programme2_id, case when d.programme_id is distinct from k.programme_id then d.programme_id end),
    owner_id = coalesce(owner_id, d.owner_id)
  where id = p_keep;
  update adm.lead set merged_into = p_keep, stage = 'lost', lost_reason = 'duplicate', next_follow_up_at = null where id = p_drop;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, detail)
  values (p_org, p_keep, auth.uid(), adm._actor_name(), 'merge', jsonb_build_object('merged', d.lead_no, 'merged_id', d.id));
end $$;

-- Possible duplicates in the current cycle (same phone, alternate phone or email), for the head's Duplicates page.
create or replace function adm.duplicates(p_org uuid) returns table (a_id bigint, a_no text, a_name text, b_id bigint, b_no text, b_name text, why text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.lead_no, a.full_name, b.id, b.lead_no, b.full_name,
         case when a.phone = b.phone or a.phone = b.alt_phone or a.alt_phone = b.phone then 'Same phone' else 'Same email' end
    from adm.lead a join adm.lead b on b.org_id = a.org_id and b.cycle_id = a.cycle_id and b.id > a.id
   where a.org_id = p_org and adm.has_role(p_org, 'head') and a.cycle_id = adm._current_cycle(p_org)
     and a.merged_into is null and b.merged_into is null
     and ((a.phone is not null and (a.phone = b.phone or a.phone = b.alt_phone or a.alt_phone = b.phone)) or (a.email is not null and a.email = b.email))
   order by a.id limit 500
$$;

-- ============================================================ 5. setup writes (head)
-- p: {id?, kind, name, campaign, utm_source, utm_medium, utm_campaign, cost, starts_on, ends_on, is_active}
create or replace function adm.save_source(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes sources'; end if;
  if v_id is null then
    insert into adm.source (org_id, kind, name, campaign, utm_source, utm_medium, utm_campaign, cost, starts_on, ends_on, is_active)
    values (p_org, coalesce(nullif(p ->> 'kind', ''), 'other'), btrim(p ->> 'name'), nullif(btrim(p ->> 'campaign'), ''), nullif(btrim(p ->> 'utm_source'), ''),
            nullif(btrim(p ->> 'utm_medium'), ''), nullif(btrim(p ->> 'utm_campaign'), ''), nullif(p ->> 'cost', '')::int,
            nullif(p ->> 'starts_on', '')::date, nullif(p ->> 'ends_on', '')::date, coalesce((p ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update adm.source set kind = coalesce(nullif(p ->> 'kind', ''), kind), name = btrim(p ->> 'name'), campaign = nullif(btrim(p ->> 'campaign'), ''),
           utm_source = nullif(btrim(p ->> 'utm_source'), ''), utm_medium = nullif(btrim(p ->> 'utm_medium'), ''), utm_campaign = nullif(btrim(p ->> 'utm_campaign'), ''),
           cost = nullif(p ->> 'cost', '')::int, starts_on = nullif(p ->> 'starts_on', '')::date, ends_on = nullif(p ->> 'ends_on', '')::date,
           is_active = coalesce((p ->> 'is_active')::boolean, true)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown source'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A source with this name already exists';
end $$;

-- A new key for a source (the old landing-page link and webhook stop working).
create or replace function adm.new_source_key(p_org uuid, p_source bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := encode(gen_random_bytes(18), 'hex');
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes sources'; end if;
  update adm.source set intake_key = v where id = p_source and org_id = p_org;
  if not found then raise exception 'Unknown source'; end if;
  return v;
end $$;

-- The key itself is shown only to heads (the webhook secret).
create or replace function adm.source_keys(p_org uuid) returns table (id bigint, intake_key text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.intake_key from adm.source s where s.org_id = p_org and adm.has_role(p_org, 'head')
$$;

-- p: {id?, name, programme_id, campus, source_id, counsellors[uuid], is_active}
create or replace function adm.save_assign_rule(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_c uuid[];
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes assignment rules'; end if;
  -- in the order given (the turn order), each once
  select coalesce(array_agg(u order by i), '{}') into v_c
    from (select distinct on (x::uuid) x::uuid u, i from jsonb_array_elements_text(coalesce(p -> 'counsellors', '[]')) with ordinality t(x, i) order by x::uuid, i) d;
  if cardinality(v_c) = 0 then raise exception 'Choose at least one counsellor'; end if;
  if exists (select 1 from unnest(v_c) c where not exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = c and g.role in ('counsellor', 'adm_head'))) then
    raise exception 'Choose counsellors of this institution';
  end if;
  if nullif(p ->> 'programme_id', '') is not null and not exists (select 1 from adm.programme where id = (p ->> 'programme_id')::bigint and org_id = p_org) then raise exception 'Unknown programme'; end if;
  if nullif(p ->> 'source_id', '') is not null and not exists (select 1 from adm.source where id = (p ->> 'source_id')::bigint and org_id = p_org) then raise exception 'Unknown source'; end if;
  if v_id is null then
    insert into adm.assign_rule (org_id, name, programme_id, campus, source_id, counsellors, is_active)
    values (p_org, btrim(p ->> 'name'), nullif(p ->> 'programme_id', '')::bigint, nullif(btrim(p ->> 'campus'), ''), nullif(p ->> 'source_id', '')::bigint, v_c,
            coalesce((p ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update adm.assign_rule set name = btrim(p ->> 'name'), programme_id = nullif(p ->> 'programme_id', '')::bigint, campus = nullif(btrim(p ->> 'campus'), ''),
           source_id = nullif(p ->> 'source_id', '')::bigint, counsellors = v_c, next_index = 0, is_active = coalesce((p ->> 'is_active')::boolean, true)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown rule'; end if;
  end if;
  return v_id;
end $$;

create or replace function adm.delete_assign_rule(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes assignment rules'; end if;
  delete from adm.assign_rule where id = p_id and org_id = p_org;
end $$;

-- ============================================================ 6. the counsellor's queue and the funnel
-- The signed-in counsellor's open enquiries with something due (or new and untouched), by bucket. Heads pass p_all to see everyone's.
create or replace function adm.queue(p_org uuid, p_all boolean default false)
returns table (id bigint, lead_no text, full_name text, phone text, programme text, stage text, temperature text, score smallint,
               next_follow_up_at timestamptz, last_contact_at timestamptz, attempts integer, owner_id uuid, bucket text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.lead_no, l.full_name, l.phone, p.code, l.stage, l.temperature, l.score, l.next_follow_up_at, l.last_contact_at, l.attempts, l.owner_id,
         case when l.next_follow_up_at is null and l.last_contact_at is null then 'new'
              when l.next_follow_up_at < date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' then 'overdue'
              when l.next_follow_up_at < (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata' then 'today'
              else 'upcoming' end
    from adm.lead l left join adm.programme p on p.id = l.programme_id
   where l.org_id = p_org and adm.has_role(p_org, 'counsellor') and l.cycle_id = adm._current_cycle(p_org)
     and l.merged_into is null and l.stage not in ('lost', 'admitted')
     and ((p_all and adm.has_role(p_org, 'head')) or l.owner_id = auth.uid())
     and (l.next_follow_up_at is null and l.last_contact_at is null
          or l.next_follow_up_at < (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '8 days') at time zone 'Asia/Kolkata')
   order by case when l.next_follow_up_at is null then 1 else 0 end, l.next_follow_up_at, l.score desc, l.id
   limit 500
$$;

-- Counts for the home page and the funnel (current cycle): by stage, by source, by counsellor, by programme. Office people see the
-- enquiries they may see (row rules applied by hand: heads and unlimited roles everything, others their scope and their own).
create or replace function adm.funnel(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_cycle bigint := adm._current_cycle(p_org); v_all boolean; v_progs bigint[];
begin
  if not adm.has_role(p_org, 'viewer') then return null; end if;
  v_all := p_org in (select adm.orgs_seeing_all());
  v_progs := array(select adm.my_scope_programmes());
  return (
    with l as (
      select x.* from adm.lead x where x.org_id = p_org and x.cycle_id = v_cycle and x.merged_into is null
        and (v_all or x.owner_id = auth.uid() or x.programme_id = any (v_progs)))
    select jsonb_build_object(
      'cycle', (select name from adm.cycle where id = v_cycle),
      'total', (select count(*) from l),
      'stages', coalesce((select jsonb_object_agg(stage, n) from (select stage, count(*) n from l group by stage) s), '{}'::jsonb),
      'overdue', (select count(*) from l where stage not in ('lost', 'admitted') and next_follow_up_at < now()),
      'unassigned', (select count(*) from l where owner_id is null and stage not in ('lost', 'admitted')),
      'today', (select count(*) from l where created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
      'sources', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(s.name, 'Not set'), 'leads', n, 'applied', a, 'admitted', ad, 'cost', s.cost) order by n desc)
                    from (select source_id, count(*) n, count(*) filter (where stage in ('applied', 'offered', 'admitted')) a, count(*) filter (where stage = 'admitted') ad
                            from l group by source_id) g left join adm.source s on s.id = g.source_id), '[]'::jsonb),
      'counsellors', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.owner_id, 'name', coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email, 'Unassigned'),
                                   'leads', n, 'contacted', c, 'applied', a, 'overdue', o) order by n desc)
                    from (select owner_id, count(*) n, count(*) filter (where stage not in ('new')) c, count(*) filter (where stage in ('applied', 'offered', 'admitted')) a,
                                 count(*) filter (where stage not in ('lost', 'admitted') and next_follow_up_at < now()) o
                            from l group by owner_id) g left join auth.users u on u.id = g.owner_id), '[]'::jsonb),
      'programmes', coalesce((select jsonb_agg(jsonb_build_object('code', coalesce(p.code, '-'), 'name', coalesce(p.name, 'Not chosen'), 'leads', n, 'applied', a, 'intake', p.intake) order by n desc)
                    from (select programme_id, count(*) n, count(*) filter (where stage in ('applied', 'offered', 'admitted')) a from l group by programme_id) g
                    left join adm.programme p on p.id = g.programme_id), '[]'::jsonb),
      'lost', coalesce((select jsonb_object_agg(coalesce(lost_reason, 'other'), n) from (select lost_reason, count(*) n from l where stage = 'lost' group by lost_reason) s), '{}'::jsonb)));
end $$;

-- ============================================================ 7. existing institutions get the standard sources
do $s$ declare o uuid; begin for o in select org_id from adm.settings loop perform adm._ensure_sources(o); end loop; end $s$;

-- ============================================================ 8. row security and grants
alter table adm.source enable row level security;
alter table adm.counter enable row level security;
alter table adm.lead enable row level security;
alter table adm.activity enable row level security;
alter table adm.assign_rule enable row level security;
alter table adm.intake_log enable row level security;

drop policy if exists source_read on adm.source;
create policy source_read on adm.source for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists assign_rule_read on adm.assign_rule;
create policy assign_rule_read on adm.assign_rule for select to authenticated using (adm.has_role(org_id, 'head'));
drop policy if exists intake_log_read on adm.intake_log;
create policy intake_log_read on adm.intake_log for select to authenticated using (adm.has_role(org_id, 'head'));
-- enquiries: everyone in an organisation where they see all; else their own and their scope's programmes (sets worked out once per query)
drop policy if exists lead_read on adm.lead;
create policy lead_read on adm.lead for select to authenticated
  using (org_id in (select adm.orgs_seeing_all()) or owner_id = (select auth.uid()) and org_id in (select adm.my_orgs())
         or programme_id in (select adm.my_scope_programmes()));
drop policy if exists activity_read on adm.activity;
create policy activity_read on adm.activity for select to authenticated
  using (lead_id in (select l.id from adm.lead l where l.id = activity.lead_id));

revoke all on adm.source, adm.counter, adm.lead, adm.activity, adm.assign_rule, adm.intake_log from public, anon, authenticated;
grant select on adm.lead, adm.activity, adm.assign_rule, adm.intake_log to authenticated;
-- the key column stays hidden from people (heads read it through adm.source_keys)
grant select (id, org_id, kind, name, campaign, utm_source, utm_medium, utm_campaign, cost, starts_on, ends_on, is_active, created_at) on adm.source to authenticated;
grant all on adm.source, adm.counter, adm.lead, adm.activity, adm.assign_rule, adm.intake_log to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._norm_phone(text), adm._norm_email(text), adm._lead_ok(uuid, bigint), adm._actor_name(), adm._next_no(uuid, text, text),
  adm._cycle_label(bigint), adm._current_cycle(uuid), adm._ensure_sources(uuid), adm._auto_owner(uuid, bigint, bigint),
  adm._make_lead(uuid, jsonb, text, text, boolean), adm.public_enquiry(text, jsonb), adm.webhook_lead(text, jsonb),
  adm.lead_touch(), adm.activity_append_only() from authenticated;
grant execute on function adm.public_enquiry(text, jsonb), adm.webhook_lead(text, jsonb), adm._current_cycle(uuid), adm._ensure_sources(uuid) to service_role;
grant execute on function adm.orgs_seeing_all(), adm.my_scope_programmes(), adm.add_lead(uuid, jsonb), adm.import_leads(uuid, jsonb, text),
  adm.import_legacy(uuid), adm.log_activity(uuid, bigint, jsonb), adm.set_stage(uuid, bigint, text, text, text, text), adm.update_lead(uuid, bigint, jsonb),
  adm.assign_leads(uuid, bigint[], uuid), adm.merge_leads(uuid, bigint, bigint), adm.duplicates(uuid), adm.save_source(uuid, jsonb),
  adm.new_source_key(uuid, bigint), adm.source_keys(uuid), adm.save_assign_rule(uuid, jsonb), adm.delete_assign_rule(uuid, bigint),
  adm.queue(uuid, boolean), adm.funnel(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
