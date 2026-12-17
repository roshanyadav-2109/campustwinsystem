-- Eternity Admissions, package D (1045): selection. Entrance tests, interviews and group discussions with slots, panels and scorecards;
-- the weighted merit rule of each programme with eligibility and tie-breaks; the seat matrix by quota and category (reserved and
-- supernumerary seats, a central-rules preset); merit rounds with seat allotment, waiting lists and cut-offs, published to applicants;
-- state counselling (CAP) allotment import with "reported at the institute"; seat position (vacancies) per programme.
-- Needs 1040-1044. Idempotent. Self-test: scripts/test-1045.sql.
--   SLOTS (head): kind test | interview | gd, a programme or all, time, venue or online link, places, panel (office people who score),
--     scorecard criteria [{key,label,max}]. Applicants book an open slot in the portal (one booking per kind), or the office books them.
--     Full slots refuse (checked under a lock). Attendance is marked by the office; absent applicants cannot be scored.
--   SCORES: each panel member fills the scorecard once (head may for anyone); the applicant's mark for a kind is the panel average, in percent.
--   MERIT RULE (head, per programme): weights of last exam %, entrance score (normalised by its maximum), test, interview, gd; the lowest
--     last-exam % overall and per category; whether only checked (verified) applications, a paid fee and approved documents count;
--     tie-breaks in order: entrance, last_exam, test, interview, older (earlier date of birth), earlier_applied.
--   SEAT MATRIX (head): programme x quota (institute, management, nri, state, tfws, other) x seat category (open, obc, sc, st, ews, pwd);
--     supernumerary seats are on top of the intake. Preset "central": OBC 27%, SC 15%, ST 7.5%, EWS 10%, the rest open, PwD 5%
--     (supernumerary here); TFWS 5% supernumerary when asked.
--   ROUNDS (head): a merit round of one programme and quota. Computing it ranks every eligible applicant who chose the programme (any
--     preference), then gives seats in rank order: an open seat first, else a seat of the applicant's own category, else a PwD seat for
--     applicants with a disability; then supernumerary seats to the best waiting applicants who fit them. Seats already held from earlier
--     published rounds and CAP applicants reported at the institute are not given again. Draft rounds can be computed again; a published
--     round is fixed, shows to applicants in the portal and records cut-offs (the last allotted score per seat category).
--   CAP / STATE COUNSELLING: the head imports the state's allotment list for a programme and round (CSV rows), matched to applications by
--     email, mobile or name with birth date; an allotted student who reports at the institute is marked reported and holds the seat.
begin;

-- ============================================================ 1. tables
create table if not exists adm.slot (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  cycle_id      bigint not null references adm.cycle(id) on delete restrict,
  kind          text not null check (kind in ('test', 'interview', 'gd')),
  programme_id  bigint references adm.programme(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 2 and 120),
  starts_at     timestamptz not null,
  ends_at       timestamptz,
  venue         text check (venue is null or char_length(venue) <= 200),
  online_link   text check (online_link is null or online_link ~ '^https://[^\s]{3,400}$'),
  capacity      integer not null check (capacity between 1 and 5000),
  panel         uuid[] not null default '{}' check (cardinality(panel) <= 20),
  criteria      jsonb not null default '[{"key":"overall","label":"Overall","max":100}]'::jsonb
                check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 15),
  is_open       boolean not null default true,      -- applicants may book it themselves
  created_at    timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists adm_slot_org on adm.slot (org_id, cycle_id, starts_at);
create index if not exists adm_slot_programme on adm.slot (programme_id);

create table if not exists adm.booking (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  slot_id        bigint not null references adm.slot(id) on delete restrict,
  application_id bigint not null references adm.application(id) on delete cascade,
  kind           text not null check (kind in ('test', 'interview', 'gd')),
  status         text not null default 'booked' check (status in ('booked', 'attended', 'absent', 'cancelled')),
  booked_by_kind text not null check (booked_by_kind in ('applicant', 'office')),
  booked_by      uuid,
  created_at     timestamptz not null default now()
);
create unique index if not exists adm_booking_one on adm.booking (application_id, kind) where status <> 'cancelled';
create index if not exists adm_booking_slot on adm.booking (slot_id, status);

create table if not exists adm.score (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null references adm.application(id) on delete cascade,
  kind           text not null check (kind in ('test', 'interview', 'gd')),
  slot_id        bigint references adm.slot(id) on delete set null,
  panelist       uuid not null,
  marks          jsonb not null check (jsonb_typeof(marks) = 'object'),
  total          numeric(7,2) not null check (total >= 0),
  max_total      numeric(7,2) not null check (max_total > 0),
  remarks        text check (remarks is null or char_length(remarks) <= 1000),
  at             timestamptz not null default now(),
  unique (application_id, kind, panelist)
);
create index if not exists adm_score_slot on adm.score (slot_id);

create table if not exists adm.merit_rule (
  org_id            uuid not null references core.organisation(id) on delete cascade,
  programme_id      bigint primary key references adm.programme(id) on delete cascade,
  w_last_exam       numeric(5,2) not null default 100 check (w_last_exam between 0 and 100),
  w_entrance        numeric(5,2) not null default 0 check (w_entrance between 0 and 100),
  w_test            numeric(5,2) not null default 0 check (w_test between 0 and 100),
  w_interview       numeric(5,2) not null default 0 check (w_interview between 0 and 100),
  w_gd              numeric(5,2) not null default 0 check (w_gd between 0 and 100),
  entrance_max      numeric(8,2) check (entrance_max is null or entrance_max > 0),
  min_last_exam     numeric(5,2) check (min_last_exam is null or min_last_exam between 0 and 100),
  min_by_category   jsonb not null default '{}'::jsonb check (jsonb_typeof(min_by_category) = 'object'),
  only_verified     boolean not null default true,
  needs_fee         boolean not null default true,
  needs_docs        boolean not null default false,
  tie_breaks        text[] not null default '{entrance,last_exam,older,earlier_applied}'
                    check (tie_breaks <@ array['entrance', 'last_exam', 'test', 'interview', 'gd', 'older', 'earlier_applied']::text[]),
  updated_at        timestamptz not null default now(),
  check (w_last_exam + w_entrance + w_test + w_interview + w_gd > 0)
);
create index if not exists adm_merit_rule_org on adm.merit_rule (org_id);

create table if not exists adm.seat (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  cycle_id      bigint not null references adm.cycle(id) on delete restrict,
  programme_id  bigint not null references adm.programme(id) on delete cascade,
  quota         text not null check (quota in ('institute', 'management', 'nri', 'state', 'tfws', 'other')),
  category      text not null check (category in ('open', 'obc', 'sc', 'st', 'ews', 'pwd')),
  seats         integer not null check (seats between 0 and 20000),
  supernumerary boolean not null default false,
  note          text check (note is null or char_length(note) <= 200),
  unique (cycle_id, programme_id, quota, category)
);
create index if not exists adm_seat_org on adm.seat (org_id, cycle_id);
create index if not exists adm_seat_programme on adm.seat (programme_id);

create table if not exists adm.round (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  cycle_id      bigint not null references adm.cycle(id) on delete restrict,
  programme_id  bigint not null references adm.programme(id) on delete cascade,
  quota         text not null default 'institute' check (quota in ('institute', 'management', 'nri', 'state', 'tfws', 'other')),
  no            integer not null check (no between 1 and 50),
  kind          text not null default 'merit' check (kind in ('merit', 'spot')),
  status        text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  note          text check (note is null or char_length(note) <= 500),
  computed_at   timestamptz,
  published_at  timestamptz,
  published_by  uuid,
  cutoffs       jsonb,
  created_at    timestamptz not null default now(),
  unique (programme_id, quota, no)
);
create index if not exists adm_round_org on adm.round (org_id, cycle_id);

create table if not exists adm.merit_entry (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  round_id       bigint not null references adm.round(id) on delete cascade,
  application_id bigint not null references adm.application(id) on delete cascade,
  rank           integer,
  category_rank  integer,
  score          numeric(7,3),
  parts          jsonb,
  result         text not null check (result in ('allotted', 'waitlist', 'not_eligible')),
  seat_id        bigint references adm.seat(id) on delete set null,
  seat_category  text,
  reason         text check (reason is null or char_length(reason) <= 200),
  released       boolean not null default false,       -- the seat was given up (declined, withdrawn, lapsed: package E)
  unique (round_id, application_id)
);
create index if not exists adm_merit_entry_app on adm.merit_entry (application_id);
create index if not exists adm_merit_entry_seat on adm.merit_entry (seat_id);

create table if not exists adm.cap_allotment (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  cycle_id       bigint not null references adm.cycle(id) on delete restrict,
  programme_id   bigint not null references adm.programme(id) on delete cascade,
  round_label    text not null check (char_length(btrim(round_label)) between 1 and 40),
  cap_ref        text not null check (char_length(btrim(cap_ref)) between 1 and 60),
  full_name      text not null check (char_length(btrim(full_name)) between 2 and 120),
  email          text,
  phone          text,
  dob            date,
  category       text,
  seat_category  text not null default 'open' check (seat_category in ('open', 'obc', 'sc', 'st', 'ews', 'pwd')),
  quota          text not null default 'state' check (quota in ('institute', 'management', 'nri', 'state', 'tfws', 'other')),
  score          text check (score is null or char_length(score) <= 30),
  application_id bigint references adm.application(id) on delete set null,
  lead_id        bigint references adm.lead(id) on delete set null,
  status         text not null default 'allotted' check (status in ('allotted', 'reported', 'not_reported', 'cancelled')),
  reported_at    timestamptz,
  file_name      text,
  imported_by    uuid,
  created_at     timestamptz not null default now(),
  unique (cycle_id, programme_id, round_label, cap_ref)
);
create index if not exists adm_cap_org on adm.cap_allotment (org_id, cycle_id, programme_id);
create index if not exists adm_cap_app on adm.cap_allotment (application_id);
create index if not exists adm_cap_lead on adm.cap_allotment (lead_id);

select adm.audit_attach('adm.slot'), adm.attach_write_guard('adm.slot');
select adm.audit_attach('adm.booking'), adm.attach_write_guard('adm.booking');
select adm.audit_attach('adm.score'), adm.attach_write_guard('adm.score');
select adm.audit_attach('adm.merit_rule'), adm.attach_write_guard('adm.merit_rule');
select adm.audit_attach('adm.seat'), adm.attach_write_guard('adm.seat');
select adm.audit_attach('adm.round'), adm.attach_write_guard('adm.round');
select adm.audit_attach('adm.cap_allotment'), adm.attach_write_guard('adm.cap_allotment');
select adm.attach_write_guard('adm.merit_entry');
drop trigger if exists audit_change on adm.merit_entry;   -- a computed list (the round's own trail says who computed and published)

-- ============================================================ 2. slots and bookings
-- p: {id?, kind, programme_id, title, starts_at, ends_at, venue, online_link, capacity, panel[uuid], criteria[{key,label,max}], is_open}
create or replace function adm.save_slot(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cycle bigint := adm._current_cycle(p_org); c jsonb; v_keys text[] := '{}'; v_panel uuid[];
        v_crit jsonb := coalesce(p -> 'criteria', '[{"key":"overall","label":"Overall","max":100}]'::jsonb);
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets up tests and interviews'; end if;
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  if jsonb_typeof(v_crit) <> 'array' or jsonb_array_length(v_crit) = 0 then raise exception 'Add at least one scorecard line'; end if;
  for c in select * from jsonb_array_elements(v_crit) loop
    if coalesce(c ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,29}$' or c ->> 'key' = any (v_keys) then raise exception 'Each scorecard line needs its own short key'; end if;
    if char_length(btrim(coalesce(c ->> 'label', ''))) < 2 then raise exception 'Name each scorecard line'; end if;
    if coalesce((c ->> 'max')::numeric, 0) <= 0 or (c ->> 'max')::numeric > 1000 then raise exception 'Each scorecard line needs a maximum mark (1 to 1000)'; end if;
    v_keys := v_keys || (c ->> 'key');
  end loop;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_panel from jsonb_array_elements_text(coalesce(p -> 'panel', '[]')) x;
  if exists (select 1 from unnest(v_panel) u where not exists (select 1 from adm.staff_people(p_org) s where s.user_id = u)) then raise exception 'Panel members must be office people of this institution'; end if;
  if nullif(p ->> 'programme_id', '') is not null and not exists (select 1 from adm.programme where id = (p ->> 'programme_id')::bigint and org_id = p_org) then raise exception 'Unknown programme'; end if;
  if v_id is null then
    insert into adm.slot (org_id, cycle_id, kind, programme_id, title, starts_at, ends_at, venue, online_link, capacity, panel, criteria, is_open)
    values (p_org, v_cycle, p ->> 'kind', nullif(p ->> 'programme_id', '')::bigint, btrim(p ->> 'title'), (p ->> 'starts_at')::timestamptz, nullif(p ->> 'ends_at', '')::timestamptz,
            nullif(btrim(p ->> 'venue'), ''), nullif(btrim(p ->> 'online_link'), ''), (p ->> 'capacity')::int, v_panel, v_crit, coalesce((p ->> 'is_open')::boolean, true))
    returning id into v_id;
  else
    if (p ->> 'capacity')::int < (select count(*) from adm.booking where slot_id = v_id and status <> 'cancelled') then raise exception 'More people are booked than these places'; end if;
    update adm.slot set kind = p ->> 'kind', programme_id = nullif(p ->> 'programme_id', '')::bigint, title = btrim(p ->> 'title'), starts_at = (p ->> 'starts_at')::timestamptz,
           ends_at = nullif(p ->> 'ends_at', '')::timestamptz, venue = nullif(btrim(p ->> 'venue'), ''), online_link = nullif(btrim(p ->> 'online_link'), ''),
           capacity = (p ->> 'capacity')::int, panel = v_panel, criteria = v_crit, is_open = coalesce((p ->> 'is_open')::boolean, true)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown slot'; end if;
  end if;
  return v_id;
end $$;

create or replace function adm.delete_slot(p_org uuid, p_slot bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets up tests and interviews'; end if;
  if exists (select 1 from adm.booking where slot_id = p_slot and status <> 'cancelled') then raise exception 'People are booked on this slot: move or cancel them first'; end if;
  delete from adm.booking where slot_id = p_slot;
  delete from adm.slot where id = p_slot and org_id = p_org;
end $$;

-- Book (or move) an application onto a slot. The one place the places are counted (under a lock per slot).
create or replace function adm._book(a adm.application, p_slot bigint, p_by_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s adm.slot; v_id bigint;
begin
  select * into s from adm.slot where id = p_slot and org_id = a.org_id for update;
  if s.id is null then raise exception 'Unknown slot'; end if;
  if s.starts_at < now() then raise exception 'This slot has already started'; end if;
  if s.programme_id is not null and s.programme_id not in (coalesce(a.programme1_id, 0), coalesce(a.programme2_id, 0), coalesce(a.programme3_id, 0)) then
    raise exception 'This slot is for another programme';
  end if;
  if a.status not in ('submitted', 'under_review', 'verified') then raise exception 'Only sent applications can be booked'; end if;
  if (select count(*) from adm.booking b where b.slot_id = s.id and b.status <> 'cancelled' and b.application_id <> a.id) >= s.capacity then raise exception 'This slot is full'; end if;
  if exists (select 1 from adm.booking b where b.application_id = a.id and b.kind = s.kind and b.status in ('attended', 'absent')) then raise exception 'This applicant has already taken the %', s.kind; end if;
  update adm.booking set status = 'cancelled' where application_id = a.id and kind = s.kind and status = 'booked' and slot_id <> s.id;
  select id into v_id from adm.booking where application_id = a.id and slot_id = s.id and status = 'booked';
  if v_id is null then
    insert into adm.booking (org_id, slot_id, application_id, kind, booked_by_kind, booked_by)
    values (a.org_id, s.id, a.id, s.kind, p_by_kind, case when p_by_kind = 'office' then auth.uid() end) returning id into v_id;
    if a.lead_id is not null then
      insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
      values (a.org_id, a.lead_id, auth.uid(), coalesce(adm._actor_name(), 'Applicant portal'), 'system',
              left('Booked: ' || s.title || ', ' || to_char(s.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI'), 1000), jsonb_build_object('application_id', a.id, 'slot_id', s.id));
    end if;
  end if;
  return v_id;
end $$;

create or replace function adm.book_slot(p_org uuid, p_app bigint, p_slot bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application;
begin
  if not adm.has_role(p_org, 'counsellor') and not adm.has_role(p_org, 'verifier') or not adm._app_ok(p_org, p_app) then raise exception 'You cannot book for this application'; end if;
  select * into a from adm.application where id = p_app for update;
  return adm._book(a, p_slot, 'office');
end $$;

create or replace function adm.cancel_booking(p_org uuid, p_booking bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b adm.booking;
begin
  select * into b from adm.booking where id = p_booking and org_id = p_org;
  if b.id is null or not (adm.has_role(p_org, 'counsellor') or adm.has_role(p_org, 'verifier')) or not adm._app_ok(p_org, b.application_id) then raise exception 'You cannot change this booking'; end if;
  if b.status <> 'booked' then raise exception 'Only an upcoming booking can be cancelled'; end if;
  update adm.booking set status = 'cancelled' where id = b.id;
end $$;

-- Attendance: the head or a panel member of the slot.
create or replace function adm.mark_attendance(p_org uuid, p_booking bigint, p_attended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare b adm.booking; s adm.slot;
begin
  select * into b from adm.booking where id = p_booking and org_id = p_org for update;
  select * into s from adm.slot where id = b.slot_id;
  if b.id is null or not (adm.has_role(p_org, 'head') or (adm.has_role(p_org, 'viewer') and auth.uid() = any (s.panel))) then raise exception 'Only the panel or an admissions head marks attendance'; end if;
  if b.status = 'cancelled' then raise exception 'This booking was cancelled'; end if;
  update adm.booking set status = case when p_attended then 'attended' else 'absent' end where id = b.id;
end $$;

-- p: {kind, slot_id?, marks{key:number}, remarks, panelist? (head scoring for someone else)}
create or replace function adm.save_score(p_org uuid, p_app bigint, p jsonb) returns numeric
language plpgsql security definer set search_path = '' as $$
declare a adm.application; s adm.slot; b adm.booking; c jsonb; v_total numeric := 0; v_max numeric := 0; v_marks jsonb := '{}'::jsonb; v_val numeric;
        v_kind text := p ->> 'kind'; v_who uuid := coalesce(nullif(p ->> 'panelist', '')::uuid, auth.uid());
begin
  select * into a from adm.application where id = p_app and org_id = p_org;
  if a.id is null then raise exception 'Unknown application'; end if;
  if v_kind not in ('test', 'interview', 'gd') then raise exception 'Choose test, interview or group discussion'; end if;
  select * into b from adm.booking where application_id = a.id and kind = v_kind and status <> 'cancelled' order by id desc limit 1;
  if b.id is null then raise exception 'Book a slot first'; end if;
  select * into s from adm.slot where id = b.slot_id;
  if not (adm.has_role(p_org, 'head') or (adm.has_role(p_org, 'viewer') and auth.uid() = any (s.panel) and v_who = auth.uid())) then
    raise exception 'Only the panel of this slot or an admissions head scores it';
  end if;
  if v_who <> auth.uid() and not (v_who = any (s.panel)) then raise exception 'Score only for a member of the panel'; end if;
  if b.status = 'absent' then raise exception 'The applicant was absent'; end if;
  for c in select * from jsonb_array_elements(s.criteria) loop
    v_val := nullif(p -> 'marks' ->> (c ->> 'key'), '')::numeric;
    if v_val is null then raise exception 'Give a mark for %', c ->> 'label'; end if;
    if v_val < 0 or v_val > (c ->> 'max')::numeric then raise exception '% must be between 0 and %', c ->> 'label', c ->> 'max'; end if;
    v_total := v_total + v_val; v_max := v_max + (c ->> 'max')::numeric; v_marks := v_marks || jsonb_build_object(c ->> 'key', v_val);
  end loop;
  insert into adm.score (org_id, application_id, kind, slot_id, panelist, marks, total, max_total, remarks)
  values (p_org, a.id, v_kind, s.id, v_who, v_marks, v_total, v_max, nullif(btrim(p ->> 'remarks'), ''))
  on conflict (application_id, kind, panelist) do update set marks = excluded.marks, total = excluded.total, max_total = excluded.max_total,
     remarks = excluded.remarks, slot_id = excluded.slot_id, at = now();
  update adm.booking set status = 'attended' where id = b.id and status = 'booked';
  return round(100 * v_total / v_max, 2);
end $$;

-- An applicant's marks per kind (panel average, percent), for the merit rule and the screens.
create or replace function adm._marks(p_app bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(kind, pct), '{}'::jsonb) from (
    select kind, round(avg(100 * total / max_total), 2) pct from adm.score where application_id = p_app group by kind) x
$$;

-- Everything about one applicant's selection for the office: bookings, each panel member's scorecard, the averages, merit entries.
create or replace function adm.selection_of(p_org uuid, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not adm._app_ok(p_org, p_app) then return null; end if;
  return jsonb_build_object(
    'bookings', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'status', b.status, 'slot_id', s.id, 'title', s.title, 'starts_at', s.starts_at,
                  'venue', s.venue, 'online_link', s.online_link, 'criteria', s.criteria, 'panel', s.panel,
                  'on_panel', auth.uid() = any (s.panel)) order by s.starts_at)
                from adm.booking b join adm.slot s on s.id = b.slot_id where b.application_id = p_app and b.status <> 'cancelled'), '[]'::jsonb),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'panelist', x.panelist, 'name', coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email),
                  'marks', x.marks, 'total', x.total, 'max', x.max_total, 'remarks', x.remarks, 'at', x.at) order by x.kind, x.at)
                from adm.score x left join auth.users u on u.id = x.panelist where x.application_id = p_app), '[]'::jsonb),
    'marks', adm._marks(p_app),
    'merit', coalesce((select jsonb_agg(jsonb_build_object('round_id', r.id, 'programme', p.code, 'no', r.no, 'quota', r.quota, 'status', r.status, 'rank', e.rank,
                  'category_rank', e.category_rank, 'score', e.score, 'result', e.result, 'seat_category', e.seat_category, 'reason', e.reason, 'released', e.released) order by r.created_at)
                from adm.merit_entry e join adm.round r on r.id = e.round_id join adm.programme p on p.id = r.programme_id where e.application_id = p_app), '[]'::jsonb),
    'cap', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'round_label', c.round_label, 'cap_ref', c.cap_ref, 'status', c.status, 'seat_category', c.seat_category, 'quota', c.quota))
                from adm.cap_allotment c where c.application_id = p_app), '[]'::jsonb));
end $$;

-- A slot's list for the panel: every booking with the applicant, attendance and the scores so far.
create or replace function adm.slot_roster(p_org uuid, p_slot bigint)
returns table (booking_id bigint, application_id bigint, app_no text, full_name text, status text, my_total numeric, panel_avg numeric, scored_by integer)
language sql stable security definer set search_path = '' as $$
  select b.id, a.id, a.app_no, a.full_name, b.status,
         (select round(100 * x.total / x.max_total, 2) from adm.score x where x.application_id = a.id and x.kind = b.kind and x.panelist = auth.uid()),
         (select round(avg(100 * x.total / x.max_total), 2) from adm.score x where x.application_id = a.id and x.kind = b.kind),
         (select count(*)::int from adm.score x where x.application_id = a.id and x.kind = b.kind)
    from adm.booking b join adm.application a on a.id = b.application_id join adm.slot s on s.id = b.slot_id
   where b.slot_id = p_slot and b.org_id = p_org and b.status <> 'cancelled'
     and (adm.has_role(p_org, 'head') or (adm.has_role(p_org, 'viewer') and auth.uid() = any (s.panel)) or adm._app_ok(p_org, a.id))
   order by a.full_name
$$;

-- ---------- the portal: slots the applicant may book, their bookings, published merit results
create or replace function adm.portal_selection(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  return jsonb_build_object(
    'bookings', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'status', b.status, 'title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
                  'venue', s.venue, 'online_link', s.online_link) order by s.starts_at)
                from adm.booking b join adm.slot s on s.id = b.slot_id where b.application_id = a.id and b.status <> 'cancelled'), '[]'::jsonb),
    'open_slots', case when a.status in ('submitted', 'under_review', 'verified') then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'title', s.title,
                  'starts_at', s.starts_at, 'ends_at', s.ends_at, 'venue', s.venue, 'online', s.online_link is not null,
                  'left', s.capacity - (select count(*) from adm.booking b where b.slot_id = s.id and b.status <> 'cancelled')) order by s.starts_at)
                from adm.slot s where s.org_id = a.org_id and s.cycle_id = a.cycle_id and s.is_open and s.starts_at > now() + interval '2 hours'
                  and (s.programme_id is null or s.programme_id in (coalesce(a.programme1_id, 0), coalesce(a.programme2_id, 0), coalesce(a.programme3_id, 0)))
                  and not exists (select 1 from adm.booking b where b.application_id = a.id and b.kind = s.kind and b.status in ('attended', 'absent'))), '[]'::jsonb) else '[]'::jsonb end,
    'merit', coalesce((select jsonb_agg(jsonb_build_object('programme', p.name, 'round', r.no, 'kind', r.kind, 'rank', e.rank, 'category_rank', e.category_rank,
                  'result', e.result, 'seat_category', e.seat_category, 'published_at', r.published_at) order by r.published_at)
                from adm.merit_entry e join adm.round r on r.id = e.round_id join adm.programme p on p.id = r.programme_id
               where e.application_id = a.id and r.status in ('published', 'closed')), '[]'::jsonb));
end $$;

create or replace function adm.portal_book(p_code text, p_token text, p_app bigint, p_slot bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); s adm.slot;
begin
  select * into s from adm.slot where id = p_slot and org_id = a.org_id;
  if s.id is null or not s.is_open then raise exception 'This slot cannot be booked online'; end if;
  if s.starts_at < now() + interval '2 hours' then raise exception 'Book at least two hours before the start'; end if;
  return adm._book(a, p_slot, 'applicant');
end $$;

-- ============================================================ 3. merit rules and the seat matrix (head)
-- p: {w_last_exam, w_entrance, w_test, w_interview, w_gd, entrance_max, min_last_exam, min_by_category{}, only_verified, needs_fee, needs_docs, tie_breaks[]}
create or replace function adm.save_merit_rule(p_org uuid, p_programme bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tb text[];
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets merit rules'; end if;
  if not exists (select 1 from adm.programme where id = p_programme and org_id = p_org) then raise exception 'Unknown programme'; end if;
  select coalesce(array_agg(x order by i), '{}') into v_tb from jsonb_array_elements_text(coalesce(p -> 'tie_breaks', '[]')) with ordinality t(x, i);
  if not v_tb <@ array['entrance', 'last_exam', 'test', 'interview', 'gd', 'older', 'earlier_applied']::text[] then raise exception 'Unknown tie-break'; end if;
  if jsonb_typeof(coalesce(p -> 'min_by_category', '{}')) <> 'object' then raise exception 'Category minimums must be a list'; end if;
  insert into adm.merit_rule (org_id, programme_id, w_last_exam, w_entrance, w_test, w_interview, w_gd, entrance_max, min_last_exam, min_by_category, only_verified, needs_fee, needs_docs, tie_breaks)
  values (p_org, p_programme, coalesce(nullif(p ->> 'w_last_exam', '')::numeric, 0), coalesce(nullif(p ->> 'w_entrance', '')::numeric, 0), coalesce(nullif(p ->> 'w_test', '')::numeric, 0),
          coalesce(nullif(p ->> 'w_interview', '')::numeric, 0), coalesce(nullif(p ->> 'w_gd', '')::numeric, 0), nullif(p ->> 'entrance_max', '')::numeric,
          nullif(p ->> 'min_last_exam', '')::numeric, coalesce(p -> 'min_by_category', '{}'), coalesce((p ->> 'only_verified')::boolean, true),
          coalesce((p ->> 'needs_fee')::boolean, true), coalesce((p ->> 'needs_docs')::boolean, false), case when cardinality(v_tb) = 0 then '{entrance,last_exam,older,earlier_applied}' else v_tb end)
  on conflict (programme_id) do update set w_last_exam = excluded.w_last_exam, w_entrance = excluded.w_entrance, w_test = excluded.w_test, w_interview = excluded.w_interview,
     w_gd = excluded.w_gd, entrance_max = excluded.entrance_max, min_last_exam = excluded.min_last_exam, min_by_category = excluded.min_by_category,
     only_verified = excluded.only_verified, needs_fee = excluded.needs_fee, needs_docs = excluded.needs_docs, tie_breaks = excluded.tie_breaks, updated_at = now();
end $$;

-- p: {id?, programme_id, quota, category, seats, supernumerary, note}
create or replace function adm.save_seat(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cycle bigint := adm._current_cycle(p_org);
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes seats'; end if;
  if not exists (select 1 from adm.programme where id = (p ->> 'programme_id')::bigint and org_id = p_org) then raise exception 'Unknown programme'; end if;
  if v_id is null then
    insert into adm.seat (org_id, cycle_id, programme_id, quota, category, seats, supernumerary, note)
    values (p_org, v_cycle, (p ->> 'programme_id')::bigint, coalesce(nullif(p ->> 'quota', ''), 'institute'), coalesce(nullif(p ->> 'category', ''), 'open'),
            (p ->> 'seats')::int, coalesce((p ->> 'supernumerary')::boolean, false), nullif(btrim(p ->> 'note'), ''))
    on conflict (cycle_id, programme_id, quota, category) do update set seats = excluded.seats, supernumerary = excluded.supernumerary, note = excluded.note
    returning id into v_id;
  else
    update adm.seat set seats = (p ->> 'seats')::int, supernumerary = coalesce((p ->> 'supernumerary')::boolean, false), note = nullif(btrim(p ->> 'note'), '')
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown seat row'; end if;
  end if;
  if (select seats from adm.seat where id = v_id) < adm._seat_taken(v_id) then raise exception 'More seats are already given than this number'; end if;
  return v_id;
end $$;

create or replace function adm.delete_seat(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes seats'; end if;
  if adm._seat_taken(p_id) > 0 then raise exception 'Seats in this row are already given'; end if;
  delete from adm.seat where id = p_id and org_id = p_org;
end $$;

-- The central (Government of India) pattern for one programme and quota: OBC 27%, SC 15%, ST 7.5%, EWS 10%, the rest open; PwD 5% and
-- (when asked) TFWS 5% on top (supernumerary). Rows already there are replaced only while none of their seats is given.
create or replace function adm.seat_preset(p_org uuid, p_programme bigint, p_quota text, p_intake integer, p_tfws boolean default false) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_obc int := floor(p_intake * 0.27); v_sc int := floor(p_intake * 0.15); v_st int := floor(p_intake * 0.075); v_ews int := floor(p_intake * 0.10); r record; n int := 0;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes seats'; end if;
  if p_intake is null or p_intake < 1 or p_intake > 20000 then raise exception 'Enter the intake'; end if;
  for r in select * from (values ('open', p_intake - v_obc - v_sc - v_st - v_ews, false, 'institute'), ('obc', v_obc, false, 'institute'), ('sc', v_sc, false, 'institute'),
                                 ('st', v_st, false, 'institute'), ('ews', v_ews, false, 'institute'), ('pwd', ceil(p_intake * 0.05)::int, true, 'institute')) v(cat, n, sup, q) loop
    perform adm.save_seat(p_org, jsonb_build_object('programme_id', p_programme, 'quota', coalesce(nullif(p_quota, ''), 'institute'), 'category', r.cat, 'seats', r.n,
                                                     'supernumerary', r.sup, 'note', 'Central pattern'));
    n := n + 1;
  end loop;
  if p_tfws then
    perform adm.save_seat(p_org, jsonb_build_object('programme_id', p_programme, 'quota', 'tfws', 'category', 'open', 'seats', ceil(p_intake * 0.05)::int,
                                                     'supernumerary', true, 'note', 'Tuition fee waiver (5%, supernumerary)'));
    n := n + 1;
  end if;
  return n;
end $$;

-- Seats of one row already held: allotted in a published round and not given up, or a CAP applicant reported at the institute.
-- (Package E counts offers here as well.)
create or replace function adm._seat_taken(p_seat bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from adm.merit_entry e join adm.round r on r.id = e.round_id
           where e.seat_id = p_seat and e.result = 'allotted' and not e.released and r.status in ('published', 'closed'))::int
       + (select count(*) from adm.cap_allotment c join adm.seat s on s.id = p_seat
           where c.programme_id = s.programme_id and c.cycle_id = s.cycle_id and c.quota = s.quota and c.seat_category = s.category and c.status = 'reported')::int
$$;

-- The seat position of the current cycle: every row with seats, held and vacant (programme or all).
create or replace function adm.seat_position(p_org uuid, p_programme bigint default null)
returns table (seat_id bigint, programme_id bigint, programme text, quota text, category text, seats integer, supernumerary boolean, taken integer, vacant integer, note text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.programme_id, p.code, s.quota, s.category, s.seats, s.supernumerary, adm._seat_taken(s.id), greatest(s.seats - adm._seat_taken(s.id), 0), s.note
    from adm.seat s join adm.programme p on p.id = s.programme_id
   where s.org_id = p_org and adm.has_role(p_org, 'viewer') and s.cycle_id = adm._current_cycle(p_org) and (p_programme is null or s.programme_id = p_programme)
   order by p.sort, p.code, s.quota, case s.category when 'open' then 0 when 'obc' then 1 when 'sc' then 2 when 'st' then 3 when 'ews' then 4 else 5 end
$$;

-- ============================================================ 4. merit rounds
create or replace function adm.new_round(p_org uuid, p_programme bigint, p_quota text default 'institute', p_kind text default 'merit') returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_cycle bigint := adm._current_cycle(p_org);
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head runs merit rounds'; end if;
  if not exists (select 1 from adm.programme where id = p_programme and org_id = p_org) then raise exception 'Unknown programme'; end if;
  if not exists (select 1 from adm.merit_rule where programme_id = p_programme) then raise exception 'Set the merit rule of this programme first'; end if;
  if not exists (select 1 from adm.seat where programme_id = p_programme and cycle_id = v_cycle and quota = coalesce(p_quota, 'institute')) then raise exception 'Set the seats of this programme and quota first'; end if;
  if exists (select 1 from adm.round where programme_id = p_programme and quota = coalesce(p_quota, 'institute') and status = 'draft') then raise exception 'Publish or delete the draft round first'; end if;
  insert into adm.round (org_id, cycle_id, programme_id, quota, no, kind)
  values (p_org, v_cycle, p_programme, coalesce(p_quota, 'institute'),
          coalesce((select max(no) from adm.round where programme_id = p_programme and quota = coalesce(p_quota, 'institute')), 0) + 1, coalesce(p_kind, 'merit'))
  returning id into v_id;
  perform adm.compute_round(p_org, v_id);
  return v_id;
end $$;

create or replace function adm.delete_round(p_org uuid, p_round bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head runs merit rounds'; end if;
  delete from adm.round where id = p_round and org_id = p_org and status = 'draft';
  if not found then raise exception 'Only a draft round can be deleted'; end if;
end $$;

-- Rank and allot one draft round (again). Returns {ranked, allotted, waitlist, not_eligible}.
create or replace function adm.compute_round(p_org uuid, p_round bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r adm.round; m adm.merit_rule; c record; s record; v_left jsonb := '{}'::jsonb; v_seat bigint; v_cat text; v_rank int := 0; n_a int := 0; n_w int := 0; n_x int := 0;
        v_order text;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head runs merit rounds'; end if;
  select * into r from adm.round where id = p_round and org_id = p_org for update;
  if r.id is null then raise exception 'Unknown round'; end if;
  if r.status <> 'draft' then raise exception 'A published round cannot be computed again'; end if;
  select * into m from adm.merit_rule where programme_id = r.programme_id;
  if m.programme_id is null then raise exception 'Set the merit rule of this programme first'; end if;
  delete from adm.merit_entry where round_id = r.id;

  -- seats left per row of this programme and quota (ordinary first)
  for s in select x.id, x.category, x.supernumerary, x.seats - adm._seat_taken(x.id) free from adm.seat x
            where x.programme_id = r.programme_id and x.cycle_id = r.cycle_id and x.quota = r.quota loop
    v_left := v_left || jsonb_build_object(s.id::text, greatest(s.free, 0));
  end loop;

  -- the candidates with their score and eligibility, in merit order (tie-breaks applied as sort keys)
  create temp table if not exists _cand (app bigint, cat text, pwd boolean, score numeric, parts jsonb, eligible boolean, reason text,
                                         k_entrance numeric, k_last numeric, k_test numeric, k_interview numeric, k_gd numeric, k_dob date, k_applied timestamptz) on commit drop;
  truncate _cand;
  insert into _cand
  select a.id, a.category, a.pwd, round(x.score, 3), x.parts, x.why is null, x.why, x.ent, a.last_exam_pct, (x.mk ->> 'test')::numeric, (x.mk ->> 'interview')::numeric,
         (x.mk ->> 'gd')::numeric, a.dob, a.submitted_at
    from adm.application a
    cross join lateral (select adm._marks(a.id) mk,
                               case when a.entrance_score ~ '^\s*\d{1,6}(\.\d{1,3})?\s*$' then btrim(a.entrance_score)::numeric end ent_raw) y
    cross join lateral (select case when m.entrance_max is not null and y.ent_raw is not null then least(100, 100 * y.ent_raw / m.entrance_max) else y.ent_raw end ent, y.mk) z
    cross join lateral (select z.ent, z.mk,
        (coalesce(a.last_exam_pct, 0) * m.w_last_exam + coalesce(z.ent, 0) * m.w_entrance + coalesce((z.mk ->> 'test')::numeric, 0) * m.w_test
         + coalesce((z.mk ->> 'interview')::numeric, 0) * m.w_interview + coalesce((z.mk ->> 'gd')::numeric, 0) * m.w_gd)
        / (m.w_last_exam + m.w_entrance + m.w_test + m.w_interview + m.w_gd) score,
        jsonb_strip_nulls(jsonb_build_object('last_exam', a.last_exam_pct, 'entrance', round(z.ent, 2), 'test', z.mk -> 'test', 'interview', z.mk -> 'interview', 'gd', z.mk -> 'gd')) parts,
        case when m.only_verified and a.status <> 'verified' then 'Application not checked yet'
             when a.result_awaited and a.last_exam_pct is null then 'Result awaited'
             when a.last_exam_pct < coalesce((m.min_by_category ->> coalesce(a.category, 'general'))::numeric, m.min_last_exam, 0) then 'Below the lowest marks for the category'
             when m.needs_fee and a.fee_status not in ('paid', 'waived') and adm._fee_due(a.id, 'application') > 0 then 'Application fee not paid'
             when m.needs_docs and not a.docs_ok then 'Documents not approved'
             when m.w_entrance > 0 and z.ent is null then 'No entrance score'
             when m.w_test > 0 and z.mk -> 'test' is null then 'No test mark'
             when m.w_interview > 0 and z.mk -> 'interview' is null then 'No interview mark'
             when m.w_gd > 0 and z.mk -> 'gd' is null then 'No group discussion mark' end why) x
   where a.org_id = p_org and a.cycle_id = r.cycle_id and a.status in ('submitted', 'under_review', 'verified')
     and r.programme_id in (coalesce(a.programme1_id, 0), coalesce(a.programme2_id, 0), coalesce(a.programme3_id, 0))
     -- not already holding a seat from another published round of this cycle, and not a CAP applicant reported here
     and not exists (select 1 from adm.merit_entry e join adm.round r2 on r2.id = e.round_id
                      where e.application_id = a.id and e.result = 'allotted' and not e.released and r2.status in ('published', 'closed') and r2.id <> r.id)
     and not exists (select 1 from adm.cap_allotment ca where ca.application_id = a.id and ca.status = 'reported');

  v_order := 'score desc nulls last' || coalesce((select string_agg(case t when 'entrance' then ', k_entrance desc nulls last' when 'last_exam' then ', k_last desc nulls last'
                    when 'test' then ', k_test desc nulls last' when 'interview' then ', k_interview desc nulls last' when 'gd' then ', k_gd desc nulls last'
                    when 'older' then ', k_dob asc nulls last' when 'earlier_applied' then ', k_applied asc nulls last' end, '' order by i)
                  from unnest(m.tie_breaks) with ordinality u(t, i)), '') || ', app';

  for c in execute 'select * from _cand where eligible order by ' || v_order loop
    v_rank := v_rank + 1; v_seat := null; v_cat := null;
    -- an open seat, else the applicant's own category, else PwD for applicants with a disability (ordinary rows only)
    select x.id, x.category into v_seat, v_cat from adm.seat x
     where x.programme_id = r.programme_id and x.cycle_id = r.cycle_id and x.quota = r.quota and not x.supernumerary and coalesce((v_left ->> x.id::text)::int, 0) > 0
       and (x.category = 'open' or (x.category = c.cat and c.cat in ('obc', 'sc', 'st', 'ews')) or (x.category = 'pwd' and c.pwd))
     order by case when x.category = 'open' then 0 when x.category = 'pwd' then 2 else 1 end limit 1;
    if v_seat is not null then
      v_left := jsonb_set(v_left, array[v_seat::text], to_jsonb((v_left ->> v_seat::text)::int - 1));
      n_a := n_a + 1;
    else n_w := n_w + 1; end if;
    insert into adm.merit_entry (org_id, round_id, application_id, rank, score, parts, result, seat_id, seat_category)
    values (p_org, r.id, c.app, v_rank, c.score, c.parts, case when v_seat is null then 'waitlist' else 'allotted' end, v_seat, v_cat);
  end loop;

  -- supernumerary rows: the best waiting applicants who fit them
  for s in select x.id, x.category from adm.seat x where x.programme_id = r.programme_id and x.cycle_id = r.cycle_id and x.quota = r.quota and x.supernumerary order by x.id loop
    for c in select e.id eid, cd.cat, cd.pwd from adm.merit_entry e join _cand cd on cd.app = e.application_id
              where e.round_id = r.id and e.result = 'waitlist'
                and (s.category = 'open' or (s.category = 'pwd' and cd.pwd) or s.category = cd.cat)
              order by e.rank limit greatest(coalesce((v_left ->> s.id::text)::int, 0), 0) loop
      update adm.merit_entry set result = 'allotted', seat_id = s.id, seat_category = s.category where id = c.eid;
      n_a := n_a + 1; n_w := n_w - 1;
    end loop;
  end loop;

  insert into adm.merit_entry (org_id, round_id, application_id, result, score, parts, reason)
  select p_org, r.id, app, 'not_eligible', score, parts, reason from _cand where not eligible;
  get diagnostics n_x = row_count;
  -- rank within the category
  update adm.merit_entry e set category_rank = x.cr from (
    select e2.id, row_number() over (partition by coalesce(a.category, 'general') order by e2.rank) cr
      from adm.merit_entry e2 join adm.application a on a.id = e2.application_id where e2.round_id = r.id and e2.rank is not null) x
   where e.id = x.id;
  update adm.round set computed_at = now() where id = r.id;
  return jsonb_build_object('ranked', v_rank, 'allotted', n_a, 'waitlist', n_w, 'not_eligible', n_x);
end $$;

-- Publish: fixed from now on, shown to applicants, cut-offs recorded, a timeline line per allotted applicant.
create or replace function adm.publish_round(p_org uuid, p_round bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r adm.round; v_cut jsonb;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head publishes merit lists'; end if;
  select * into r from adm.round where id = p_round and org_id = p_org for update;
  if r.id is null or r.status <> 'draft' then raise exception 'Only a draft round can be published'; end if;
  if r.computed_at is null then raise exception 'Compute the round first'; end if;
  select coalesce(jsonb_object_agg(seat_category, jsonb_build_object('last_score', last_score, 'last_rank', last_rank, 'allotted', n)), '{}'::jsonb) into v_cut
    from (select seat_category, min(score) last_score, max(rank) last_rank, count(*) n from adm.merit_entry where round_id = r.id and result = 'allotted' group by seat_category) x;
  update adm.round set status = 'published', published_at = now(), published_by = auth.uid(), cutoffs = v_cut where id = r.id;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
  select p_org, a.lead_id, auth.uid(), adm._actor_name(), 'system',
         left('Merit list ' || p.code || ' round ' || r.no || ': ' || case e.result when 'allotted' then 'seat allotted (' || e.seat_category || '), rank ' || e.rank
                                                                    when 'waitlist' then 'waiting list, rank ' || e.rank else 'not eligible: ' || coalesce(e.reason, '') end, 1000),
         jsonb_build_object('application_id', a.id, 'round_id', r.id)
    from adm.merit_entry e join adm.application a on a.id = e.application_id join adm.programme p on p.id = r.programme_id
   where e.round_id = r.id and a.lead_id is not null;
  return v_cut;
end $$;

create or replace function adm.close_round(p_org uuid, p_round bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head closes rounds'; end if;
  update adm.round set status = 'closed' where id = p_round and org_id = p_org and status = 'published';
  if not found then raise exception 'Only a published round can be closed'; end if;
end $$;

-- One round's list for the office (in scope).
create or replace function adm.round_list(p_org uuid, p_round bigint)
returns table (entry_id bigint, application_id bigint, app_no text, full_name text, category text, pwd boolean, rank integer, category_rank integer, score numeric,
               parts jsonb, result text, seat_category text, reason text, released boolean)
language sql stable security definer set search_path = '' as $$
  select e.id, a.id, a.app_no, a.full_name, a.category, a.pwd, e.rank, e.category_rank, e.score, e.parts, e.result, e.seat_category, e.reason, e.released
    from adm.merit_entry e join adm.application a on a.id = e.application_id
   where e.round_id = p_round and e.org_id = p_org and adm.has_role(p_org, 'viewer')
   order by e.rank nulls last, a.full_name
$$;

-- ============================================================ 5. CAP / state counselling allotments
-- rows: [{cap_ref, full_name, email, phone, dob, category, seat_category, quota, score}] (up to 3,000)
create or replace function adm.import_cap(p_org uuid, p_programme bigint, p_round_label text, p_rows jsonb, p_file text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cycle bigint := adm._current_cycle(p_org); x jsonb; i int := 0; v_added int := 0; v_matched int := 0; v_err jsonb := '[]'::jsonb; v_app bigint; v_lead bigint;
        v_email text; v_phone text; v_dob date; v_seatcat text; v_quota text;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head imports allotment lists'; end if;
  if not exists (select 1 from adm.programme where id = p_programme and org_id = p_org) then raise exception 'Unknown programme'; end if;
  if char_length(btrim(coalesce(p_round_label, ''))) < 1 then raise exception 'Name the counselling round'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'Import at most 3,000 rows at a time'; end if;
  perform adm._ensure_sources(p_org);
  insert into adm.source (org_id, kind, name) values (p_org, 'other', 'State counselling (CAP)') on conflict (org_id, name) do nothing;
  for x in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      if char_length(btrim(coalesce(x ->> 'cap_ref', ''))) < 1 or char_length(btrim(coalesce(x ->> 'full_name', ''))) < 2 then raise exception 'needs the allotment number and the name'; end if;
      v_email := adm._norm_email(x ->> 'email'); v_phone := adm._norm_phone(x ->> 'phone');
      v_dob := case when x ->> 'dob' ~ '^\d{4}-\d{2}-\d{2}$' then (x ->> 'dob')::date end;
      v_seatcat := lower(coalesce(nullif(btrim(x ->> 'seat_category'), ''), 'open')); v_quota := lower(coalesce(nullif(btrim(x ->> 'quota'), ''), 'state'));
      if v_seatcat not in ('open', 'obc', 'sc', 'st', 'ews', 'pwd') then v_seatcat := 'open'; end if;
      if v_quota not in ('institute', 'management', 'nri', 'state', 'tfws', 'other') then v_quota := 'state'; end if;
      select a.id, a.lead_id into v_app, v_lead from adm.application a join adm.applicant ap on ap.id = a.applicant_id
       where a.org_id = p_org and a.cycle_id = v_cycle and a.status not in ('draft', 'withdrawn')
         and ((v_email is not null and ap.email = v_email) or (v_phone is not null and a.phone = v_phone)
              or (v_dob is not null and a.dob = v_dob and lower(btrim(a.full_name)) = lower(btrim(x ->> 'full_name'))))
       order by (a.programme1_id = p_programme)::int desc, a.id limit 1;
      if v_app is null then
        -- not an applicant of ours yet: an enquiry so the counsellors follow up (the state list is the consent record)
        v_lead := (adm._make_lead(p_org, jsonb_strip_nulls(jsonb_build_object('full_name', left(x ->> 'full_name', 120), 'phone', v_phone, 'email', v_email,
                     'programme_id', p_programme, 'source_id', (select id from adm.source where org_id = p_org and name = 'State counselling (CAP)'),
                     'note', 'Allotted by state counselling (' || p_round_label || ', ' || (x ->> 'cap_ref') || ')')),
                   'import', left('state counselling list ' || coalesce(p_file, '') || ', imported by ' || coalesce(adm._actor_name(), 'office'), 200), false) ->> 'id')::bigint;
      else v_matched := v_matched + 1; end if;
      insert into adm.cap_allotment (org_id, cycle_id, programme_id, round_label, cap_ref, full_name, email, phone, dob, category, seat_category, quota, score,
                                     application_id, lead_id, file_name, imported_by)
      values (p_org, v_cycle, p_programme, btrim(p_round_label), btrim(x ->> 'cap_ref'), btrim(x ->> 'full_name'), v_email, v_phone, v_dob, left(x ->> 'category', 30),
              v_seatcat, v_quota, left(x ->> 'score', 30), v_app, v_lead, left(p_file, 180), auth.uid())
      on conflict (cycle_id, programme_id, round_label, cap_ref) do update set full_name = excluded.full_name, email = excluded.email, phone = excluded.phone, dob = excluded.dob,
         category = excluded.category, seat_category = excluded.seat_category, quota = excluded.quota, score = excluded.score,
         application_id = coalesce(adm.cap_allotment.application_id, excluded.application_id), lead_id = coalesce(adm.cap_allotment.lead_id, excluded.lead_id);
      v_added := v_added + 1;
    exception when others then
      v_err := v_err || jsonb_build_object('row', i, 'error', sqlerrm);
    end;
  end loop;
  perform adm._log(p_org, 'batch', 'imported', 'cap_allotment', null, coalesce(p_file, 'file'), null, null, null,
                   jsonb_build_object('rows', v_added, 'matched', v_matched, 'errors', jsonb_array_length(v_err), 'round', p_round_label));
  return jsonb_build_object('added', v_added, 'matched', v_matched, 'errors', v_err);
end $$;

-- Mark an allotted student reported at the institute (holds the seat), not reported, or cancelled. Counsellors and heads.
create or replace function adm.set_cap_status(p_org uuid, p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare c adm.cap_allotment; v_free int;
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads update allotments'; end if;
  select * into c from adm.cap_allotment where id = p_id and org_id = p_org for update;
  if c.id is null then raise exception 'Unknown allotment'; end if;
  if p_status not in ('allotted', 'reported', 'not_reported', 'cancelled') then raise exception 'Unknown status'; end if;
  if p_status = 'reported' and c.status <> 'reported' then
    perform pg_advisory_xact_lock(hashtextextended('adm.seat:' || c.programme_id || ':' || c.quota || ':' || c.seat_category, 0));
    select sum(s.seats - adm._seat_taken(s.id)) into v_free from adm.seat s
     where s.programme_id = c.programme_id and s.cycle_id = c.cycle_id and s.quota = c.quota and s.category = c.seat_category;
    if v_free is not null and v_free <= 0 then raise exception 'No % seat is left in the % quota of this programme', c.seat_category, c.quota; end if;
  end if;
  update adm.cap_allotment set status = p_status, reported_at = case when p_status = 'reported' then now() end where id = c.id;
  if c.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, c.lead_id, auth.uid(), adm._actor_name(), 'system', left('State counselling ' || c.round_label || ' (' || c.cap_ref || '): ' || replace(p_status, '_', ' '), 1000),
            jsonb_build_object('cap_id', c.id));
  end if;
end $$;

-- ============================================================ 6. row security and grants
alter table adm.slot enable row level security;
alter table adm.booking enable row level security;
alter table adm.score enable row level security;
alter table adm.merit_rule enable row level security;
alter table adm.seat enable row level security;
alter table adm.round enable row level security;
alter table adm.merit_entry enable row level security;
alter table adm.cap_allotment enable row level security;

drop policy if exists slot_read on adm.slot;
create policy slot_read on adm.slot for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists booking_read on adm.booking;
create policy booking_read on adm.booking for select to authenticated using (application_id in (select a.id from adm.application a where a.id = booking.application_id));
drop policy if exists score_read on adm.score;
create policy score_read on adm.score for select to authenticated using (application_id in (select a.id from adm.application a where a.id = score.application_id));
drop policy if exists merit_rule_read on adm.merit_rule;
create policy merit_rule_read on adm.merit_rule for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists seat_read on adm.seat;
create policy seat_read on adm.seat for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists round_read on adm.round;
create policy round_read on adm.round for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists merit_entry_read on adm.merit_entry;
create policy merit_entry_read on adm.merit_entry for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists cap_read on adm.cap_allotment;
create policy cap_read on adm.cap_allotment for select to authenticated using (adm.has_role(org_id, 'viewer'));

revoke all on adm.slot, adm.booking, adm.score, adm.merit_rule, adm.seat, adm.round, adm.merit_entry, adm.cap_allotment from public, anon, authenticated;
grant select on adm.slot, adm.booking, adm.score, adm.merit_rule, adm.seat, adm.round, adm.merit_entry, adm.cap_allotment to authenticated;
grant all on adm.slot, adm.booking, adm.score, adm.merit_rule, adm.seat, adm.round, adm.merit_entry, adm.cap_allotment to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._book(adm.application, bigint, text), adm._marks(bigint), adm.portal_selection(text, text, bigint), adm.portal_book(text, text, bigint, bigint),
  adm._seat_taken(bigint) from authenticated;
grant execute on function adm.portal_selection(text, text, bigint), adm.portal_book(text, text, bigint, bigint) to service_role;
grant execute on function adm.save_slot(uuid, jsonb), adm.delete_slot(uuid, bigint), adm.book_slot(uuid, bigint, bigint), adm.cancel_booking(uuid, bigint),
  adm.mark_attendance(uuid, bigint, boolean), adm.save_score(uuid, bigint, jsonb), adm.selection_of(uuid, bigint), adm.slot_roster(uuid, bigint),
  adm.save_merit_rule(uuid, bigint, jsonb), adm.save_seat(uuid, jsonb), adm.delete_seat(uuid, bigint), adm.seat_preset(uuid, bigint, text, integer, boolean),
  adm.seat_position(uuid, bigint), adm.new_round(uuid, bigint, text, text), adm.delete_round(uuid, bigint), adm.compute_round(uuid, bigint),
  adm.publish_round(uuid, bigint), adm.close_round(uuid, bigint), adm.round_list(uuid, bigint), adm.import_cap(uuid, bigint, text, jsonb, text),
  adm.set_cap_status(uuid, bigint, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
