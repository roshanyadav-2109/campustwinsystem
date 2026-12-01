-- Eternity Placement, package C (3 of 3): drives, rounds, interview slots, applications and results.
--   plc.drive          on_campus | off_campus | pool | virtual; window; venue; planned -> registration_open -> in_progress -> completed | cancelled;
--                      registration deadline; public page /apply/<code> (off | info | open: open lets outside candidates of a pool or
--                      off-campus drive register, plc.external_registrant).
--   plc.round          seq, kind, mode, time, venue or online link (Google Meet / Microsoft Teams through the organisation's connected
--                      account, tokens in Vault, or a pasted https link), assessment link, elimination.
--   plc.slot           one student's interview time in a round, with its own optional link; reschedule and cancel notify in app.
--   plc.application    one per (job, student): registered | shortlisted | rejected | offered | joined | withdrawn | no_show.
--                      Students apply only through plc.apply (eligible, before the deadline, drive open, company not blacklisted,
--                      approved resume when the office requires it). 'offered' / 'joined' are set by package D's offer functions.
--   plc.round_result   pass | fail | absent | hold per round and application; bulk by CSV with preview (match roll number or email);
--                      plc._c_advance(round) is the ONE set-based step that advances or eliminates.
--   plc.round_checkin  venue attendance by QR (the student's check-in code) or by hand.
--   Calendar: plc.calendar (month/day lists), plc.calendar_clashes (venue and student clashes), plc.my_calendar (student; ICS).
begin;

-- ============================================================ 0. short codes
create or replace function plc._c_code(p_len int) returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + (get_byte(b, i) % 31), 1), '')
  from (select extensions.gen_random_bytes(p_len) as b) x, generate_series(0, p_len - 1) i
$$;

-- ============================================================ 1. tables
create table if not exists plc.drive (
  id                    bigint generated always as identity primary key,
  org_id                uuid not null references core.organisation(id) on delete cascade,
  company_id            bigint not null,
  title                 text check (title is null or char_length(title) <= 200),
  kind                  text not null default 'on_campus' check (kind in ('on_campus', 'off_campus', 'pool', 'virtual')),
  starts_on             date,
  ends_on               date,
  venue                 text check (venue is null or char_length(venue) <= 200),
  status                text not null default 'planned' check (status in ('planned', 'registration_open', 'in_progress', 'completed', 'cancelled')),
  registration_deadline timestamptz,
  public_code           text not null unique default plc._c_code(10),
  public_mode           text not null default 'off' check (public_mode in ('off', 'info', 'open')),
  instructions          text check (instructions is null or char_length(instructions) <= 5000),
  cancel_reason         text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  created_by            uuid default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (public_mode <> 'open' or kind in ('pool', 'off_campus')),
  unique (org_id, id),
  foreign key (org_id, company_id) references plc.company (org_id, id) on delete restrict
);
create index if not exists plc_drive_company on plc.drive (org_id, company_id);
create index if not exists plc_drive_dates on plc.drive (org_id, starts_on);
create index if not exists plc_drive_open on plc.drive (registration_deadline) where status = 'registration_open';

do $f$ begin
  alter table plc.job add constraint plc_job_drive_fk foreign key (org_id, drive_id) references plc.drive (org_id, id) on delete set null (drive_id);
exception when duplicate_object then null; end $f$;

create table if not exists plc.round (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  drive_id       bigint not null,
  seq            smallint not null check (seq between 1 and 30),
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  kind           text not null default 'other' check (kind in ('aptitude', 'gd', 'technical', 'hr', 'coding', 'other')),
  mode           text not null default 'in_person' check (mode in ('in_person', 'online')),
  starts_at      timestamptz,
  ends_at        timestamptz,
  venue          text check (venue is null or char_length(venue) <= 200),
  meet_provider  text check (meet_provider is null or meet_provider in ('google', 'teams', 'own')),
  meet_url       text check (meet_url is null or (char_length(meet_url) <= 600 and meet_url ~ '^https://[^\s]+$')),
  meet_event_id  text check (meet_event_id is null or char_length(meet_event_id) <= 300),
  meet_error     text check (meet_error is null or char_length(meet_error) <= 300),
  assessment_url text check (assessment_url is null or (char_length(assessment_url) <= 600 and assessment_url ~ '^https://[^\s]+$')),
  elimination    boolean not null default true,
  status         text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  created_at     timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  unique (org_id, id),
  unique (drive_id, seq),
  foreign key (org_id, drive_id) references plc.drive (org_id, id) on delete cascade
);
create index if not exists plc_round_time on plc.round (org_id, starts_at) where status <> 'cancelled';

create table if not exists plc.application (
  id              bigint generated always as identity primary key,
  org_id          uuid not null,
  job_id          bigint not null,
  student_id      bigint not null,
  status          text not null default 'registered' check (status in ('registered', 'shortlisted', 'rejected', 'offered', 'joined', 'withdrawn', 'no_show')),
  resume_kind     text check (resume_kind is null or resume_kind in ('built', 'file')),
  resume_id       bigint,
  source          text not null default 'student' check (source in ('student', 'office', 'import')),
  current_round   bigint,
  status_reason   text check (status_reason is null or char_length(status_reason) <= 300),
  status_by       uuid,
  status_at       timestamptz not null default now(),
  checkin_code    text not null unique default plc._c_code(12),
  applied_at      timestamptz not null default now(),
  check ((resume_kind is null) = (resume_id is null)),
  unique (org_id, id),
  unique (job_id, student_id),
  foreign key (org_id, job_id) references plc.job (org_id, id) on delete restrict,
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create index if not exists plc_application_job on plc.application (org_id, job_id, status);
create index if not exists plc_application_student on plc.application (org_id, student_id, applied_at desc);

create table if not exists plc.round_result (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  round_id       bigint not null,
  application_id bigint not null,
  result         text not null check (result in ('pass', 'fail', 'absent', 'hold')),
  score          numeric(8,2),
  remark         text check (remark is null or char_length(remark) <= 300),
  by_user        uuid default auth.uid(),
  at             timestamptz not null default now(),
  unique (round_id, application_id),
  foreign key (org_id, round_id) references plc.round (org_id, id) on delete cascade,
  foreign key (org_id, application_id) references plc.application (org_id, id) on delete cascade
);
create index if not exists plc_round_result_app on plc.round_result (org_id, application_id);

create table if not exists plc.slot (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  round_id       bigint not null,
  application_id bigint not null,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  panel          text check (panel is null or char_length(panel) <= 120),
  meet_provider  text check (meet_provider is null or meet_provider in ('google', 'teams', 'own')),
  meet_url       text check (meet_url is null or (char_length(meet_url) <= 600 and meet_url ~ '^https://[^\s]+$')),
  meet_event_id  text check (meet_event_id is null or char_length(meet_event_id) <= 300),
  meet_error     text check (meet_error is null or char_length(meet_error) <= 300),
  status         text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  proposed_by    text not null default 'office' check (proposed_by in ('office', 'recruiter')),
  approved       boolean not null default true,
  created_at     timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (org_id, id),
  foreign key (org_id, round_id) references plc.round (org_id, id) on delete cascade,
  foreign key (org_id, application_id) references plc.application (org_id, id) on delete cascade
);
create unique index if not exists plc_slot_one_live on plc.slot (round_id, application_id) where status <> 'cancelled';
create index if not exists plc_slot_time on plc.slot (org_id, starts_at) where status <> 'cancelled';

create table if not exists plc.round_checkin (
  org_id         uuid not null,
  round_id       bigint not null,
  application_id bigint not null,
  method         text not null check (method in ('qr', 'manual')),
  by_user        uuid default auth.uid(),
  at             timestamptz not null default now(),
  primary key (round_id, application_id),
  foreign key (org_id, round_id) references plc.round (org_id, id) on delete cascade,
  foreign key (org_id, application_id) references plc.application (org_id, id) on delete cascade
);

create table if not exists plc.external_registrant (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  drive_id    bigint not null,
  full_name   text not null check (char_length(btrim(full_name)) between 1 and 150),
  email       text not null check (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone       text check (phone is null or phone ~ '^[0-9+()\- ]{6,20}$'),
  college     text not null check (char_length(btrim(college)) between 1 and 200),
  programme   text check (programme is null or char_length(programme) <= 120),
  batch_year  smallint check (batch_year is null or batch_year between 1990 and 2100),
  cgpa        numeric(4,2) check (cgpa is null or cgpa between 0 and 10),
  ip_hash     text,
  status      text not null default 'registered' check (status in ('registered', 'shortlisted', 'rejected', 'withdrawn')),
  created_at  timestamptz not null default now(),
  unique (drive_id, email),
  foreign key (org_id, drive_id) references plc.drive (org_id, id) on delete cascade
);
create index if not exists plc_external_ip on plc.external_registrant (ip_hash, created_at);

create table if not exists plc.meeting_conn (
  org_id       uuid not null references core.organisation(id) on delete cascade,
  provider     text not null check (provider in ('google', 'microsoft')),
  secret_id    uuid,
  account      text check (account is null or char_length(account) <= 200),
  connected_by uuid default auth.uid(),
  connected_at timestamptz not null default now(),
  primary key (org_id, provider)
);

-- ============================================================ 2. visibility helpers
-- office in scope of the student, or office in scope of the company; the student themself
create or replace function plc._c_app_visible(p_org uuid, p_student bigint, p_job bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.can_view_student(p_org, p_student)
      or (plc.has_role(p_org, 'coordinator') and exists (select 1 from plc.job j where j.org_id = p_org and j.id = p_job and plc._c_company_write(p_org, j.company_id)))
$$;
-- may change applications of this job (shortlist, results, slots)
create or replace function plc._c_job_write(p_org uuid, p_job bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.job j where j.org_id = p_org and j.id = p_job and plc._c_company_write(p_org, j.company_id))
$$;
create or replace function plc._c_drive_write(p_org uuid, p_drive bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.drive d where d.org_id = p_org and d.id = p_drive and plc._c_company_write(p_org, d.company_id))
$$;
-- the student has a live application in this drive
create or replace function plc._c_in_drive(p_org uuid, p_drive bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.application a join plc.job j on j.org_id = a.org_id and j.id = a.job_id
                 where a.org_id = p_org and j.drive_id = p_drive and a.student_id = plc.my_student(p_org)
                   and a.status in ('registered', 'shortlisted', 'offered', 'joined'))
$$;

-- tell every student with a live application in the drive (in-app; package E's bell)
create or replace function plc._c_notify_drive(p_org uuid, p_drive bigint, p_kind text, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select distinct s.user_id from plc.application a join plc.job j on j.org_id = a.org_id and j.id = a.job_id
             join plc.student s on s.id = a.student_id
           where a.org_id = p_org and j.drive_id = p_drive and a.status in ('registered', 'shortlisted', 'offered') and s.user_id is not null loop
    perform plc.notify(p_org, u, p_kind, p_ref);
  end loop;
end $$;
create or replace function plc._c_notify_app(p_app bigint, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; u uuid;
begin
  select a.org_id, s.user_id into v_org, u from plc.application a join plc.student s on s.id = a.student_id where a.id = p_app;
  if u is not null then perform plc.notify(v_org, u, p_kind, 'application:' || p_app); end if;
end $$;

-- ============================================================ 3. drives
-- p: {title, kind, starts_on, ends_on, venue, registration_deadline, public_mode, instructions}
create or replace function plc.drive_save(p_org uuid, p_id bigint, p_company bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare d plc.drive; c plc.company; v_id bigint; v_mode text := coalesce(nullif(p ->> 'public_mode', ''), 'off'); v_kind text := coalesce(nullif(p ->> 'kind', ''), 'on_campus');
begin
  if p_id is not null then
    select * into d from plc.drive where id = p_id and org_id = p_org;
    if d.id is null then raise exception 'Drive not found'; end if;
    p_company := d.company_id;
    if d.status in ('completed', 'cancelled') then raise exception 'This drive is closed'; end if;
  end if;
  select * into c from plc.company where id = p_company and org_id = p_org;
  if c.id is null or not plc._c_company_write(p_org, c.id) then raise exception 'You cannot plan drives for this company' using errcode = '42501'; end if;
  if c.status = 'blacklisted' then raise exception 'This company is blacklisted'; end if;
  if v_kind not in ('on_campus', 'off_campus', 'pool', 'virtual') then raise exception 'Unknown drive type'; end if;
  if v_mode not in ('off', 'info', 'open') then raise exception 'Unknown public page setting'; end if;
  if v_mode = 'open' and v_kind not in ('pool', 'off_campus') then raise exception 'Outside candidates can register only for pool or off-campus drives'; end if;
  if p_id is null then
    insert into plc.drive (org_id, company_id, title, kind, starts_on, ends_on, venue, registration_deadline, public_mode, instructions)
    values (p_org, c.id, nullif(btrim(p ->> 'title'), ''), v_kind, nullif(p ->> 'starts_on', '')::date, nullif(p ->> 'ends_on', '')::date,
            nullif(btrim(p ->> 'venue'), ''), nullif(p ->> 'registration_deadline', '')::timestamptz, v_mode, nullif(btrim(p ->> 'instructions'), ''))
    returning id into v_id;
  else
    update plc.drive set title = nullif(btrim(p ->> 'title'), ''), kind = v_kind, starts_on = nullif(p ->> 'starts_on', '')::date,
      ends_on = nullif(p ->> 'ends_on', '')::date, venue = nullif(btrim(p ->> 'venue'), ''),
      registration_deadline = nullif(p ->> 'registration_deadline', '')::timestamptz, public_mode = v_mode,
      instructions = nullif(btrim(p ->> 'instructions'), ''), updated_at = now()
    where id = d.id;
    v_id := d.id;
    if d.registration_deadline is distinct from nullif(p ->> 'registration_deadline', '')::timestamptz or d.starts_on is distinct from nullif(p ->> 'starts_on', '')::date then
      perform plc._c_notify_drive(p_org, d.id, 'drive_changed', 'drive:' || d.id);
    end if;
  end if;
  return v_id;
end $$;

-- planned -> registration_open -> in_progress -> completed; any open state -> cancelled (reason); registration can be reopened.
create or replace function plc.drive_set_status(p_drive bigint, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare d plc.drive;
begin
  select * into d from plc.drive where id = p_drive for update;
  if d.id is null or not plc._c_company_write(d.org_id, d.company_id) then raise exception 'You cannot change this drive' using errcode = '42501'; end if;
  if d.status = p_status then return; end if;
  if d.status in ('completed', 'cancelled') then raise exception 'This drive is closed'; end if;
  if p_status not in ('planned', 'registration_open', 'in_progress', 'completed', 'cancelled') then raise exception 'Unknown status'; end if;
  if p_status = 'registration_open' then
    if exists (select 1 from plc.company c where c.id = d.company_id and c.status = 'blacklisted') then raise exception 'This company is blacklisted'; end if;
    if d.registration_deadline is null or d.registration_deadline <= now() then raise exception 'Set a registration deadline in the future first'; end if;
    if not exists (select 1 from plc.job j where j.drive_id = d.id and j.status = 'open') then raise exception 'Open at least one job of this drive first'; end if;
  end if;
  if p_status = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the reason for cancelling'; end if;
  update plc.drive set status = p_status, cancel_reason = case when p_status = 'cancelled' then left(btrim(p_reason), 500) end, updated_at = now() where id = d.id;
  if p_status = 'cancelled' then
    update plc.round set status = 'cancelled' where drive_id = d.id and status = 'scheduled';
    update plc.slot s set status = 'cancelled' from plc.round r where r.id = s.round_id and r.drive_id = d.id and s.status = 'scheduled';
    perform plc._c_notify_drive(d.org_id, d.id, 'drive_cancelled', 'drive:' || d.id);
  elsif p_status = 'registration_open' then
    perform plc.notify_office(d.org_id, 'drive_open', 'drive:' || d.id);
  end if;
end $$;

-- pg_cron: registration closes by itself at the deadline (registration_open -> in_progress)
create or replace function plc.drive_close_deadlines() returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform set_config('plc.quiet', 'on', true);
  update plc.drive set status = 'in_progress', updated_at = now() where status = 'registration_open' and registration_deadline < now();
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ============================================================ 4. rounds and online links
create or replace function plc.round_save(p_drive bigint, p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare d plc.drive; r plc.round; v_id bigint; v_meet text := nullif(p ->> 'meet_provider', ''); v_url text := nullif(btrim(coalesce(p ->> 'meet_url', '')), '');
        v_seq int := nullif(p ->> 'seq', '')::int; v_mode text := coalesce(nullif(p ->> 'mode', ''), 'in_person');
begin
  select * into d from plc.drive where id = p_drive;
  if d.id is null or not plc._c_company_write(d.org_id, d.company_id) then raise exception 'You cannot change this drive' using errcode = '42501'; end if;
  if d.status in ('completed', 'cancelled') then raise exception 'This drive is closed'; end if;
  if p_id is not null then
    select * into r from plc.round where id = p_id and drive_id = d.id;
    if r.id is null then raise exception 'Round not found'; end if;
  end if;
  if char_length(btrim(coalesce(p ->> 'name', ''))) not between 1 and 120 then raise exception 'Give the round a name'; end if;
  if v_mode = 'in_person' then v_meet := null; v_url := null; end if;
  if v_meet is not null and v_meet not in ('google', 'teams', 'own') then raise exception 'Unknown meeting type'; end if;
  if v_meet = 'own' and v_url is null and r.meet_provider = 'own' then v_url := r.meet_url; end if;   -- editing: keep the pasted link
  if v_meet = 'own' and (v_url is null or v_url !~ '^https://[^\s]+$' or char_length(v_url) > 600) then raise exception 'Paste the full meeting link (it must start with https://)'; end if;
  if v_meet in ('google', 'teams') and not exists (select 1 from plc.meeting_conn c where c.org_id = d.org_id and c.provider = case when v_meet = 'google' then 'google' else 'microsoft' end) then
    raise exception 'Connect the % calendar first, or paste your own link', case when v_meet = 'google' then 'Google' else 'Microsoft' end;
  end if;
  if v_seq is null then v_seq := coalesce(r.seq, (select coalesce(max(seq), 0) + 1 from plc.round where drive_id = d.id)); end if;
  if p_id is null then
    insert into plc.round (org_id, drive_id, seq, name, kind, mode, starts_at, ends_at, venue, meet_provider, meet_url, assessment_url, elimination)
    values (d.org_id, d.id, v_seq, btrim(p ->> 'name'), coalesce(nullif(p ->> 'kind', ''), 'other'), v_mode,
            nullif(p ->> 'starts_at', '')::timestamptz, nullif(p ->> 'ends_at', '')::timestamptz, nullif(btrim(p ->> 'venue'), ''),
            v_meet, case when v_meet = 'own' then v_url end, nullif(btrim(p ->> 'assessment_url'), ''), coalesce((p ->> 'elimination')::boolean, true))
    returning id into v_id;
  else
    update plc.round set seq = v_seq, name = btrim(p ->> 'name'), kind = coalesce(nullif(p ->> 'kind', ''), 'other'), mode = v_mode,
      starts_at = nullif(p ->> 'starts_at', '')::timestamptz, ends_at = nullif(p ->> 'ends_at', '')::timestamptz, venue = nullif(btrim(p ->> 'venue'), ''),
      meet_provider = v_meet,
      meet_url = case when v_meet = 'own' then v_url when v_meet is distinct from r.meet_provider then null else meet_url end,
      meet_event_id = case when v_meet is distinct from r.meet_provider then null else meet_event_id end,
      assessment_url = nullif(btrim(p ->> 'assessment_url'), ''), elimination = coalesce((p ->> 'elimination')::boolean, true)
    where id = r.id;
    v_id := r.id;
    if r.starts_at is distinct from nullif(p ->> 'starts_at', '')::timestamptz or r.venue is distinct from nullif(btrim(p ->> 'venue'), '') then
      perform plc._c_notify_drive(d.org_id, d.id, 'round_changed', 'round:' || r.id);
    end if;
  end if;
  return v_id;
end $$;

create or replace function plc.round_set_status(p_round bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare r plc.round;
begin
  select * into r from plc.round where id = p_round;
  if r.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot change this round' using errcode = '42501'; end if;
  if p_status not in ('scheduled', 'done', 'cancelled') then raise exception 'Unknown status'; end if;
  update plc.round set status = p_status where id = r.id;
  if p_status = 'cancelled' then
    update plc.slot set status = 'cancelled' where round_id = r.id and status = 'scheduled';
    perform plc._c_notify_drive(r.org_id, r.drive_id, 'round_cancelled', 'round:' || r.id);
  end if;
end $$;

create or replace function plc.meeting_connect(p_org uuid, p_provider text, p_account text, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the TPO head can connect a calendar' using errcode = '42501'; end if;
  if p_provider not in ('google', 'microsoft') or coalesce(p_secret, '') = '' then raise exception 'Bad connection details'; end if;
  select secret_id into v_id from plc.meeting_conn where org_id = p_org and provider = p_provider;
  if v_id is null then
    v_id := vault.create_secret(p_secret, 'plcmeet:' || p_org || ':' || p_provider || ':' || gen_random_uuid(), 'Eternity Placement interview calendar token');
  else
    perform vault.update_secret(v_id, p_secret);
  end if;
  insert into plc.meeting_conn (org_id, provider, secret_id, account) values (p_org, p_provider, v_id, left(p_account, 200))
    on conflict (org_id, provider) do update set secret_id = excluded.secret_id, account = excluded.account, connected_by = auth.uid(), connected_at = now();
end $$;

-- read only by the Worker with the service key, after round_meeting_info / slot_meeting_info said this person may manage it
create or replace function plc._meeting_secret(p_org uuid, p_provider text) returns text
language sql stable security definer set search_path = '' as $$
  select ds.decrypted_secret from plc.meeting_conn c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'plcmeet:' || p_org || ':' || p_provider || ':%'
   where c.org_id = p_org and c.provider = p_provider
$$;

create or replace function plc.meeting_disconnect(p_org uuid, p_provider text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the TPO head can disconnect a calendar' using errcode = '42501'; end if;
  select secret_id into v_id from plc.meeting_conn where org_id = p_org and provider = p_provider;
  delete from plc.meeting_conn where org_id = p_org and provider = p_provider;
  if v_id is not null then delete from vault.secrets where id = v_id and name like 'plcmeet:' || p_org || ':%'; end if;
end $$;

-- What the Worker needs to make, move or cancel the calendar event of a round (p_slot null) or of one slot.
create or replace function plc.meeting_info(p_round bigint, p_slot bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r plc.round; s plc.slot; d plc.drive; v_co text;
begin
  select * into r from plc.round where id = p_round;
  if r.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then return null; end if;
  select * into d from plc.drive where id = r.drive_id;
  select name into v_co from plc.company where id = d.company_id;
  if p_slot is not null then
    select * into s from plc.slot where id = p_slot and round_id = r.id;
    if s.id is null then return null; end if;
    return jsonb_build_object('org_id', r.org_id, 'provider', s.meet_provider, 'event_id', s.meet_event_id, 'title', v_co || ': ' || r.name || ' (interview)',
      'starts_at', s.starts_at, 'minutes', greatest(5, (extract(epoch from (s.ends_at - s.starts_at)) / 60)::int), 'status', s.status);
  end if;
  return jsonb_build_object('org_id', r.org_id, 'provider', r.meet_provider, 'event_id', r.meet_event_id, 'title', v_co || ': ' || r.name,
    'starts_at', r.starts_at, 'minutes', greatest(15, coalesce((extract(epoch from (r.ends_at - r.starts_at)) / 60)::int, 60)), 'status', r.status);
end $$;

create or replace function plc.meeting_set(p_round bigint, p_slot bigint, p_provider text, p_url text, p_event_id text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare r plc.round; v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  select * into r from plc.round where id = p_round;
  if r.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot change this round' using errcode = '42501'; end if;
  if p_provider is not null and p_provider not in ('google', 'teams', 'own') then raise exception 'Unknown meeting type'; end if;
  if v_url is not null and (v_url !~ '^https://[^\s]+$' or char_length(v_url) > 600) then raise exception 'The meeting link must start with https://'; end if;
  if p_slot is null then
    update plc.round set meet_provider = coalesce(p_provider, meet_provider), meet_url = coalesce(v_url, meet_url),
      meet_event_id = coalesce(left(p_event_id, 300), meet_event_id), meet_error = left(p_error, 300) where id = r.id;
  else
    update plc.slot set meet_provider = coalesce(p_provider, meet_provider), meet_url = coalesce(v_url, meet_url),
      meet_event_id = coalesce(left(p_event_id, 300), meet_event_id), meet_error = left(p_error, 300) where id = p_slot and round_id = r.id;
  end if;
end $$;

-- ============================================================ 5. applications
-- the student applies (eligible, before the deadline, drive open, company not blacklisted, approved resume when required)
create or replace function plc.apply(p_job bigint, p_resume_kind text default null, p_resume_id bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare j plc.job; d plc.drive; v_me bigint; a plc.application; v_ok boolean; v_failed text[]; v_need boolean; v_id bigint;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null then raise exception 'Job not found'; end if;
  v_me := plc.my_student(j.org_id);
  if v_me is null then raise exception 'Only a student whose record is linked to this login can apply' using errcode = '42501'; end if;
  if j.status <> 'open' then raise exception 'This job is not open for applications'; end if;
  if exists (select 1 from plc.company c where c.id = j.company_id and c.status = 'blacklisted') then raise exception 'This company is not recruiting here'; end if;
  if j.drive_id is not null then
    select * into d from plc.drive where id = j.drive_id;
    if d.status <> 'registration_open' then raise exception 'Registration for this drive is not open'; end if;
    if d.registration_deadline is not null and d.registration_deadline < now() then raise exception 'The registration deadline has passed'; end if;
  end if;
  select e.ok, e.failed_rules into v_ok, v_failed from plc._c_eval(j.org_id, (select el.rules from plc.eligibility el where el.org_id = j.org_id and el.job_id = j.id), j.id, v_me) e;
  if not coalesce(v_ok, false) then
    raise exception 'You are not eligible for this job (%)', array_to_string(v_failed, ', ') using errcode = 'P0001';
  end if;
  -- resume: own, and approved when the office requires approval
  if p_resume_kind is not null or p_resume_id is not null then
    if p_resume_kind = 'built' and not exists (select 1 from plc.resume x where x.id = p_resume_id and x.student_id = v_me) then raise exception 'Resume not found'; end if;
    if p_resume_kind = 'file' and not exists (select 1 from plc.resume_file x where x.id = p_resume_id and x.student_id = v_me) then raise exception 'Resume not found'; end if;
    if p_resume_kind not in ('built', 'file') or p_resume_id is null then raise exception 'Resume not found'; end if;
  end if;
  select coalesce((select st.require_resume_approval from plc.student_settings st where st.org_id = j.org_id), false) into v_need;
  if v_need and not (
       (p_resume_kind = 'built' and exists (select 1 from plc.resume x where x.id = p_resume_id and x.approval = 'approved'))
    or (p_resume_kind = 'file' and exists (select 1 from plc.resume_file x where x.id = p_resume_id and x.approval = 'approved'))) then
    raise exception 'Choose a resume the placement office has approved';
  end if;
  select * into a from plc.application where job_id = j.id and student_id = v_me for update;
  if a.id is not null then
    if a.status <> 'withdrawn' then raise exception 'You have already applied for this job'; end if;
    update plc.application set status = 'registered', resume_kind = p_resume_kind, resume_id = p_resume_id, status_reason = null,
      status_by = auth.uid(), status_at = now(), applied_at = now() where id = a.id;
    return a.id;
  end if;
  insert into plc.application (org_id, job_id, student_id, resume_kind, resume_id, source, status_by)
  values (j.org_id, j.id, v_me, p_resume_kind, p_resume_id, 'student', auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function plc.withdraw_application(p_app bigint, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a plc.application;
begin
  select * into a from plc.application where id = p_app for update;
  if a.id is null or a.student_id is distinct from plc.my_student(a.org_id) then raise exception 'Application not found' using errcode = '42501'; end if;
  if a.status not in ('registered', 'shortlisted') then raise exception 'This application can no longer be withdrawn here (talk to the placement office)'; end if;
  update plc.application set status = 'withdrawn', status_reason = left(nullif(btrim(p_reason), ''), 300), status_by = auth.uid(), status_at = now() where id = a.id;
end $$;

-- The office registers students on their behalf (late or offline). Only eligible ones (or TPO-head overrides) are added.
create or replace function plc.office_register(p_job bigint, p_students bigint[], p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j plc.job; v_added int; v_inelig int;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or not plc._c_company_write(j.org_id, j.company_id) then raise exception 'You cannot change this job' using errcode = '42501'; end if;
  if j.status not in ('open', 'closed') then raise exception 'Open the job first'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the reason'; end if;
  if cardinality(coalesce(p_students, '{}')) > 2000 then raise exception 'Up to 2000 students at a time'; end if;
  perform set_config('plc.quiet', 'on', true);
  with e as (
    select e.student_id, e.ok from plc._c_eval(j.org_id, (select el.rules from plc.eligibility el where el.org_id = j.org_id and el.job_id = j.id), j.id) e
    join plc.student s on s.id = e.student_id
    where e.student_id = any (p_students) and plc._stu_scope_ok(j.org_id, s.campus, s.department, s.programme)
  ), ins as (
    insert into plc.application (org_id, job_id, student_id, source, status_reason, status_by)
    select j.org_id, j.id, e.student_id, 'office', left(btrim(p_reason), 300), auth.uid() from e where e.ok
    on conflict (job_id, student_id) do nothing
    returning 1)
  select (select count(*) from ins), (select count(*) from e where not e.ok) into v_added, v_inelig;
  perform plc.audit_event(j.org_id, 'approval', 'registered', 'application', j.id::text, 'Office registered ' || v_added || ' students', jsonb_build_object('reason', left(p_reason, 300)));
  return jsonb_build_object('added', v_added, 'not_eligible', v_inelig);
end $$;

-- Office sets the status of several applications (shortlist, reject, no-show, back to registered, withdrawn). Offers are package D's.
create or replace function plc.application_set_status(p_apps bigint[], p_status text, p_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_org uuid;
begin
  if p_status not in ('registered', 'shortlisted', 'rejected', 'no_show', 'withdrawn') then raise exception 'Use the offer screens for offers'; end if;
  if cardinality(coalesce(p_apps, '{}')) = 0 then return 0; end if;
  if cardinality(p_apps) > 5000 then raise exception 'Up to 5000 at a time'; end if;
  select a.org_id into v_org from plc.application a where a.id = p_apps[1];
  if v_org is null then raise exception 'Application not found'; end if;
  if exists (select 1 from plc.application a where a.id = any (p_apps) and (a.org_id <> v_org or not plc._c_job_write(a.org_id, a.job_id))) then
    raise exception 'You cannot change some of these applications' using errcode = '42501';
  end if;
  if exists (select 1 from plc.application a where a.id = any (p_apps) and a.status in ('offered', 'joined')) then
    raise exception 'Some of these students already have an offer; change the offer instead';
  end if;
  if p_status in ('rejected', 'withdrawn', 'no_show') and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the reason'; end if;
  perform set_config('plc.quiet', 'on', true);
  update plc.application set status = p_status, status_reason = left(nullif(btrim(p_reason), ''), 300), status_by = auth.uid(), status_at = now()
   where id = any (p_apps) and status <> p_status;
  get diagnostics v_n = row_count;
  perform plc._c_notify_app(x, 'application_status') from unnest(p_apps) x;
  perform plc.audit_event(v_org, 'approval', p_status, 'application', null, v_n || ' applications set to ' || p_status, jsonb_build_object('ids', to_jsonb(p_apps[1:200]), 'reason', left(p_reason, 300)));
  return v_n;
end $$;

-- Bulk shortlist / reject from a sheet. rows: [{"key": roll number or email}]. p_apply false = preview only.
create or replace function plc.shortlist_sheet(p_job bigint, p_rows jsonb, p_status text, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j plc.job; v_ids bigint[]; v jsonb; v_n int := 0;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or not plc._c_company_write(j.org_id, j.company_id) then raise exception 'You cannot change this job' using errcode = '42501'; end if;
  if p_status not in ('shortlisted', 'rejected') then raise exception 'Unknown status'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'Send up to 5000 rows'; end if;
  with r as (select ord, lower(btrim(x ->> 'key')) k from jsonb_array_elements(p_rows) with ordinality t(x, ord)),
  m as (
    select r.ord, r.k, a.id app, a.status, s.full_name, s.roll_number
    from r left join plc.student s on s.org_id = j.org_id and (lower(s.roll_number) = r.k or lower(s.email) = r.k)
           left join plc.application a on a.job_id = j.id and a.student_id = s.id)
  select jsonb_build_object(
    'matched', count(*) filter (where app is not null and status in ('registered', 'shortlisted', 'rejected')),
    'offered', count(*) filter (where status in ('offered', 'joined')),
    'not_applied', count(*) filter (where app is null and roll_number is not null),
    'unknown', count(*) filter (where roll_number is null),
    'problems', coalesce(jsonb_agg(jsonb_build_object('row', ord, 'key', k,
        'issue', case when roll_number is null then 'No student with this roll number or email' when app is null then 'Has not applied for this job'
                      else 'Already has an offer' end) order by ord)
      filter (where app is null or status in ('offered', 'joined', 'withdrawn')), '[]')),
    array_agg(app) filter (where app is not null and status in ('registered', 'shortlisted', 'rejected'))
  into v, v_ids from m;
  if p_apply and cardinality(coalesce(v_ids, '{}')) > 0 then
    v_n := plc.application_set_status(v_ids, p_status, case when p_status = 'rejected' then 'Not shortlisted (sheet)' end);
  end if;
  return v || jsonb_build_object('applied', v_n);
end $$;

-- ============================================================ 6. rounds: results, advance, slots, check-in
-- THE step that advances or eliminates after a round's results: on an elimination round fail -> rejected, absent -> no_show;
-- pass -> shortlisted (if still registered) and current round set. Hold changes nothing. Returns the number of applications changed.
create or replace function plc._c_advance(p_round bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare r plc.round; v_n int; v_m int;
begin
  select * into r from plc.round where id = p_round;
  update plc.application a set
      status = case when r.elimination and rr.result = 'fail' then 'rejected' when r.elimination and rr.result = 'absent' then 'no_show'
                    when rr.result = 'pass' and a.status = 'registered' then 'shortlisted' else a.status end,
      status_reason = case when r.elimination and rr.result in ('fail', 'absent') then left('Round ' || r.seq || ': ' || r.name, 300) else a.status_reason end,
      current_round = case when rr.result = 'pass' then r.id else a.current_round end,
      status_by = auth.uid(), status_at = now()
    from plc.round_result rr
   where rr.round_id = r.id and rr.application_id = a.id and a.status in ('registered', 'shortlisted')
     and ((r.elimination and rr.result in ('fail', 'absent')) or (rr.result = 'pass' and (a.status = 'registered' or a.current_round is distinct from r.id)));
  get diagnostics v_n = row_count;
  -- tell each student whose result is recorded (once per call)
  perform plc._c_notify_app(rr.application_id, 'round_result') from plc.round_result rr where rr.round_id = r.id and rr.at > now() - interval '1 minute';
  return v_n;
end $$;

create or replace function plc.round_advance(p_round bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare r plc.round;
begin
  select * into r from plc.round where id = p_round;
  if r.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot change this round' using errcode = '42501'; end if;
  perform set_config('plc.quiet', 'on', true);
  return plc._c_advance(r.id);
end $$;

-- Results from a sheet or the screen. rows: [{"key": roll | email | "#<application id>", "result": pass|fail|absent|hold, "score", "remark"}].
-- Matches the student's live applications in this round's drive. p_apply false = preview; true = save and advance.
create or replace function plc.round_results(p_round bigint, p_rows jsonb, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r plc.round; v jsonb; v_saved int := 0; v_moved int := 0;
begin
  select * into r from plc.round where id = p_round;
  if r.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot change this round' using errcode = '42501'; end if;
  if r.status = 'cancelled' then raise exception 'This round is cancelled'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'Send up to 5000 rows'; end if;
  create temp table if not exists _c_rr (ord bigint, k text, result text, score numeric, remark text, app bigint, issue text) on commit drop;
  delete from _c_rr where true;
  insert into _c_rr (ord, k, result, score, remark)
  select ord, lower(btrim(x ->> 'key')), lower(btrim(x ->> 'result')),
         case when btrim(coalesce(x ->> 'score', '')) ~ '^-?[0-9]{1,6}(\.[0-9]{1,2})?$' then (x ->> 'score')::numeric end,
         left(nullif(btrim(x ->> 'remark'), ''), 300)
  from jsonb_array_elements(p_rows) with ordinality t(x, ord);
  update _c_rr set issue = 'Result must be pass, fail, absent or hold' where result is null or result not in ('pass', 'fail', 'absent', 'hold');
  update _c_rr t set app = m.app from (
      select t2.ord, min(a.id) app from _c_rr t2
        join plc.student s on s.org_id = r.org_id
        join plc.application a on a.student_id = s.id and a.org_id = r.org_id
        join plc.job j on j.id = a.job_id and j.drive_id = r.drive_id
       where t2.issue is null and a.status in ('registered', 'shortlisted')
         and (lower(s.roll_number) = t2.k or lower(s.email) = t2.k or ('#' || a.id::text) = t2.k)
       group by t2.ord) m
   where t.ord = m.ord;
  update _c_rr set issue = 'No live application in this drive for this roll number or email' where issue is null and app is null;
  update _c_rr t set issue = 'Listed twice' where t.issue is null and exists (select 1 from _c_rr o where o.app = t.app and o.ord < t.ord);
  select jsonb_build_object('rows', count(*), 'ok', count(*) filter (where issue is null),
     'pass', count(*) filter (where issue is null and result = 'pass'), 'fail', count(*) filter (where issue is null and result = 'fail'),
     'absent', count(*) filter (where issue is null and result = 'absent'), 'hold', count(*) filter (where issue is null and result = 'hold'),
     'problems', coalesce(jsonb_agg(jsonb_build_object('row', ord, 'key', k, 'issue', issue) order by ord) filter (where issue is not null), '[]'))
  into v from _c_rr;
  if p_apply then
    perform set_config('plc.quiet', 'on', true);
    insert into plc.round_result (org_id, round_id, application_id, result, score, remark)
    select r.org_id, r.id, app, result, score, remark from _c_rr where issue is null
    on conflict (round_id, application_id) do update set result = excluded.result, score = excluded.score, remark = excluded.remark, by_user = auth.uid(), at = now();
    get diagnostics v_saved = row_count;
    v_moved := plc._c_advance(r.id);
    perform plc.audit_event(r.org_id, 'approval', 'results', 'round', r.id::text, v_saved || ' results saved for ' || r.name, null);
  end if;
  return v || jsonb_build_object('saved', v_saved, 'advanced', v_moved);
end $$;

-- Interview slots: give each listed application a time, one after another (minutes each, gap between). Online rounds with a connected
-- calendar get their links made by the Worker afterwards (one per slot); 'own' copies the round's pasted link.
create or replace function plc.slots_make(p_round bigint, p_apps bigint[], p_start timestamptz, p_minutes int, p_gap int default 0, p_panel text default null)
returns int
language plpgsql security definer set search_path = '' as $$
declare r plc.round; v_n int;
begin
  select * into r from plc.round where id = p_round;
  if r.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot change this round' using errcode = '42501'; end if;
  if r.status <> 'scheduled' then raise exception 'This round is not scheduled'; end if;
  if p_start is null or coalesce(p_minutes, 0) not between 5 and 480 or coalesce(p_gap, 0) not between 0 and 240 then raise exception 'Give a start time, 5 to 480 minutes each and a gap up to 240'; end if;
  if cardinality(coalesce(p_apps, '{}')) > 300 then raise exception 'Up to 300 slots at a time'; end if;
  with x as (
    select a.id, row_number() over (order by s.roll_number, a.id) - 1 n
    from plc.application a join plc.job j on j.id = a.job_id join plc.student s on s.id = a.student_id
    where a.id = any (p_apps) and a.org_id = r.org_id and j.drive_id = r.drive_id and a.status in ('registered', 'shortlisted')
      and not exists (select 1 from plc.slot z where z.round_id = r.id and z.application_id = a.id and z.status <> 'cancelled'))
  insert into plc.slot (org_id, round_id, application_id, starts_at, ends_at, panel, meet_provider, meet_url)
  select r.org_id, r.id, x.id, p_start + make_interval(mins => (x.n * (p_minutes + coalesce(p_gap, 0)))::int),
         p_start + make_interval(mins => (x.n * (p_minutes + coalesce(p_gap, 0)) + p_minutes)::int), nullif(btrim(p_panel), ''),
         case when r.mode = 'online' then r.meet_provider end, case when r.mode = 'online' and r.meet_provider = 'own' then r.meet_url end
  from x;
  get diagnostics v_n = row_count;
  perform plc._c_notify_app(z.application_id, 'interview_slot') from plc.slot z where z.round_id = r.id and z.created_at > now() - interval '1 minute';
  return v_n;
end $$;

create or replace function plc.slot_move(p_slot bigint, p_start timestamptz, p_minutes int, p_url text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s plc.slot; r plc.round; v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  select * into s from plc.slot where id = p_slot;
  select * into r from plc.round where id = s.round_id;
  if s.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot change this slot' using errcode = '42501'; end if;
  if s.status <> 'scheduled' then raise exception 'Only a scheduled slot can be moved'; end if;
  if p_start is null or coalesce(p_minutes, 0) not between 5 and 480 then raise exception 'Give the new time'; end if;
  if v_url is not null and (v_url !~ '^https://[^\s]+$' or char_length(v_url) > 600) then raise exception 'The meeting link must start with https://'; end if;
  update plc.slot set starts_at = p_start, ends_at = p_start + make_interval(mins => p_minutes),
    meet_provider = case when v_url is not null then 'own' else meet_provider end, meet_url = coalesce(v_url, meet_url), approved = true where id = s.id;
  perform plc._c_notify_app(s.application_id, 'interview_moved');
end $$;

create or replace function plc.slot_cancel(p_slot bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s plc.slot; r plc.round;
begin
  select * into s from plc.slot where id = p_slot;
  select * into r from plc.round where id = s.round_id;
  if s.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot change this slot' using errcode = '42501'; end if;
  if s.status = 'cancelled' then return; end if;
  update plc.slot set status = 'cancelled' where id = s.id;
  perform plc._c_notify_app(s.application_id, 'interview_cancelled');
end $$;

-- Venue attendance: the student's check-in code (shown as a QR on their application) or a manual tick.
create or replace function plc.round_checkin(p_round bigint, p_code text, p_app bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r plc.round; a plc.application; v_name text; v_roll text; v_was timestamptz;
begin
  select * into r from plc.round where id = p_round;
  if r.id is null or not plc._c_drive_write(r.org_id, r.drive_id) then raise exception 'You cannot check people in here' using errcode = '42501'; end if;
  select a2.* into a from plc.application a2 join plc.job j on j.id = a2.job_id
   where a2.org_id = r.org_id and j.drive_id = r.drive_id
     and ((p_code is not null and a2.checkin_code = lower(btrim(p_code))) or (p_code is null and a2.id = p_app))
   limit 1;
  if a.id is null then return jsonb_build_object('ok', false, 'message', 'This code is not for this drive.'); end if;
  select full_name, roll_number into v_name, v_roll from plc.student where id = a.student_id;
  if a.status not in ('registered', 'shortlisted') then
    return jsonb_build_object('ok', false, 'message', v_name || ' is not in this round (' || a.status || ').', 'name', v_name, 'roll', v_roll);
  end if;
  select at into v_was from plc.round_checkin where round_id = r.id and application_id = a.id;
  if v_was is not null then return jsonb_build_object('ok', true, 'already', true, 'message', v_name || ' was already checked in.', 'name', v_name, 'roll', v_roll); end if;
  insert into plc.round_checkin (org_id, round_id, application_id, method) values (r.org_id, r.id, a.id, case when p_code is null then 'manual' else 'qr' end);
  return jsonb_build_object('ok', true, 'message', v_name || ' checked in.', 'name', v_name, 'roll', v_roll);
end $$;

-- ============================================================ 7. lists
-- Applications of a job (office): student facts, status, last round result, slot, check-in. Paginated.
create or replace function plc.job_applications(p_job bigint, p_status text default null, p_limit int default 200, p_offset int default 0)
returns table (id bigint, student_id bigint, full_name text, roll_number text, programme text, branch text, batch_year smallint, cgpa numeric,
               status text, status_reason text, applied_at timestamptz, source text, resume_kind text, resume_id bigint,
               last_round text, last_result text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare j plc.job;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or plc.role(j.org_id) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query
  select a.id, s.id, s.full_name, s.roll_number, s.programme, s.branch, s.batch_year, s.cgpa, a.status, a.status_reason, a.applied_at, a.source,
         a.resume_kind, a.resume_id,
         (select rd.name from plc.round_result rr join plc.round rd on rd.id = rr.round_id where rr.application_id = a.id order by rd.seq desc limit 1),
         (select rr.result from plc.round_result rr join plc.round rd on rd.id = rr.round_id where rr.application_id = a.id order by rd.seq desc limit 1),
         count(*) over ()
  from plc.application a join plc.student s on s.id = a.student_id
  where a.job_id = j.id and (p_status is null or a.status = p_status) and plc._c_app_visible(j.org_id, a.student_id, a.job_id)
  order by s.roll_number
  limit greatest(1, least(coalesce(p_limit, 200), 1000)) offset greatest(0, coalesce(p_offset, 0));
end $$;

-- The signed-in student's view: open jobs with eligibility and their applications. Set-based per job (a few dozen open jobs).
create or replace function plc.my_jobs(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org);
begin
  if v_me is null then return null; end if;
  return coalesce((select jsonb_agg(x order by (x ->> 'deadline') nulls last, x ->> 'title') from (
    select jsonb_build_object('job_id', j.id, 'title', j.title, 'kind', j.kind, 'company', c.name, 'location', j.location, 'work_mode', j.work_mode,
             'ctc_min', j.ctc_min, 'ctc_max', j.ctc_max, 'stipend', j.stipend, 'drive_id', d.id, 'drive_status', d.status, 'deadline', d.registration_deadline,
             'starts_on', d.starts_on, 'ok', e.ok, 'failed', e.failed_rules, 'application_id', a.id, 'application_status', a.status,
             'can_apply', e.ok and a.id is null or a.status = 'withdrawn' and e.ok,
             'open', j.status = 'open' and (d.id is null or (d.status = 'registration_open' and (d.registration_deadline is null or d.registration_deadline > now())))) x
    from plc.job j join plc.company c on c.id = j.company_id and c.status <> 'blacklisted'
    left join plc.drive d on d.id = j.drive_id
    left join plc.application a on a.job_id = j.id and a.student_id = v_me
    cross join lateral plc._c_eval(p_org, (select el.rules from plc.eligibility el where el.org_id = p_org and el.job_id = j.id), j.id, v_me) e
    where j.org_id = p_org and (j.status = 'open' or a.id is not null)
    limit 300) y), '[]'::jsonb);
end $$;

-- The student's applications with rounds, results, slots, links (links only to the student themself) and check-in code.
create or replace function plc.my_applications(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org);
begin
  if v_me is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'job', j.title, 'company', c.name, 'status', a.status, 'reason', a.status_reason,
           'applied_at', a.applied_at, 'drive_id', d.id, 'drive', coalesce(d.title, c.name), 'venue', d.venue, 'checkin_code', a.checkin_code,
           'rounds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'seq', r.seq, 'name', r.name, 'kind', r.kind, 'mode', r.mode, 'starts_at', r.starts_at,
                         'ends_at', r.ends_at, 'venue', r.venue, 'status', r.status, 'link', case when a.status in ('registered', 'shortlisted', 'offered') then r.meet_url end,
                         'assessment_url', case when a.status in ('registered', 'shortlisted') then r.assessment_url end,
                         'result', (select rr.result from plc.round_result rr where rr.round_id = r.id and rr.application_id = a.id),
                         'slot', (select jsonb_build_object('starts_at', z.starts_at, 'ends_at', z.ends_at, 'link', z.meet_url, 'panel', z.panel)
                                    from plc.slot z where z.round_id = r.id and z.application_id = a.id and z.status = 'scheduled' and z.approved limit 1))
                       order by r.seq) from plc.round r where d.id is not null and r.drive_id = d.id and r.status <> 'cancelled'), '[]'))
         order by a.applied_at desc)
    from plc.application a join plc.job j on j.id = a.job_id join plc.company c on c.id = j.company_id left join plc.drive d on d.id = j.drive_id
    where a.org_id = p_org and a.student_id = v_me), '[]'::jsonb);
end $$;

-- ============================================================ 8. calendar, clashes
-- Office calendar between two dates: drive windows and deadlines, rounds, (with p_slots) interview slots.
create or replace function plc.calendar(p_org uuid, p_from date, p_to date, p_slots boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := (p_from::timestamp at time zone 'Asia/Kolkata'); v_to timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');
begin
  if plc.role(p_org) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 92 then raise exception 'Choose up to three months'; end if;
  return jsonb_build_object(
    'drives', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', coalesce(d.title, c.name), 'company', c.name, 'kind', d.kind, 'status', d.status,
                 'starts_on', d.starts_on, 'ends_on', d.ends_on, 'deadline', d.registration_deadline, 'venue', d.venue) order by d.starts_on)
               from plc.drive d join plc.company c on c.id = d.company_id
               where d.org_id = p_org and plc._c_company_ok(p_org, d.company_id) and d.status <> 'cancelled'
                 and ((d.starts_on <= p_to and coalesce(d.ends_on, d.starts_on) >= p_from) or (d.registration_deadline >= v_from and d.registration_deadline < v_to))), '[]'),
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'drive_id', r.drive_id, 'name', r.name, 'company', c.name, 'kind', r.kind, 'mode', r.mode,
                 'starts_at', r.starts_at, 'ends_at', r.ends_at, 'venue', r.venue, 'status', r.status) order by r.starts_at)
               from plc.round r join plc.drive d on d.id = r.drive_id join plc.company c on c.id = d.company_id
               where r.org_id = p_org and r.status <> 'cancelled' and r.starts_at >= v_from and r.starts_at < v_to and plc._c_company_ok(p_org, d.company_id)), '[]'),
    'slots', case when p_slots then coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'round_id', z.round_id, 'drive_id', r.drive_id, 'starts_at', z.starts_at, 'ends_at', z.ends_at,
                 'student', s.full_name, 'roll', s.roll_number, 'company', c.name) order by z.starts_at)
               from plc.slot z join plc.round r on r.id = z.round_id join plc.drive d on d.id = r.drive_id join plc.company c on c.id = d.company_id
               join plc.application a on a.id = z.application_id join plc.student s on s.id = a.student_id
               where z.org_id = p_org and z.status = 'scheduled' and z.starts_at >= v_from and z.starts_at < v_to
                 and plc._c_app_visible(p_org, a.student_id, a.job_id)), '[]') else '[]'::jsonb end);
end $$;

-- Clashes in a date range: two rounds at the same venue overlapping, and students with two overlapping rounds or slots.
create or replace function plc.calendar_clashes(p_org uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := (p_from::timestamp at time zone 'Asia/Kolkata'); v_to timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');
begin
  if plc.role(p_org) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 92 then raise exception 'Choose up to three months'; end if;
  return jsonb_build_object(
    'venue', coalesce((select jsonb_agg(jsonb_build_object('a', r1.id, 'a_name', r1.name, 'b', r2.id, 'b_name', r2.name, 'venue', r1.venue, 'at', greatest(r1.starts_at, r2.starts_at)))
               from plc.round r1 join plc.round r2 on r2.org_id = r1.org_id and r2.id > r1.id and r2.status <> 'cancelled'
                 and lower(btrim(r2.venue)) = lower(btrim(r1.venue)) and r2.mode = 'in_person'
                 and tstzrange(r2.starts_at, coalesce(r2.ends_at, r2.starts_at + interval '1 hour')) && tstzrange(r1.starts_at, coalesce(r1.ends_at, r1.starts_at + interval '1 hour'))
               where r1.org_id = p_org and r1.status <> 'cancelled' and r1.mode = 'in_person' and r1.venue is not null
                 and r1.starts_at >= v_from and r1.starts_at < v_to), '[]'),
    'students', coalesce((select jsonb_agg(x) from (
       with ev as (   -- each live student's round times (their slot when they have one, else the round's time)
         select a.student_id, r.id round_id, r.name, d.id drive_id,
                coalesce(z.starts_at, r.starts_at) s, coalesce(z.ends_at, r.ends_at, coalesce(z.starts_at, r.starts_at) + interval '1 hour') e
         from plc.application a join plc.job j on j.id = a.job_id join plc.drive d on d.id = j.drive_id
         join plc.round r on r.drive_id = d.id and r.status <> 'cancelled'
         left join plc.slot z on z.round_id = r.id and z.application_id = a.id and z.status = 'scheduled'
         where a.org_id = p_org and a.status in ('registered', 'shortlisted') and coalesce(z.starts_at, r.starts_at) >= v_from and coalesce(z.starts_at, r.starts_at) < v_to)
       select jsonb_build_object('a', e1.round_id, 'a_name', e1.name, 'b', e2.round_id, 'b_name', e2.name, 'students', count(distinct e1.student_id)) x
       from ev e1 join ev e2 on e2.student_id = e1.student_id and e2.drive_id <> e1.drive_id and e2.round_id > e1.round_id and tstzrange(e1.s, e1.e) && tstzrange(e2.s, e2.e)
       group by e1.round_id, e1.name, e2.round_id, e2.name limit 200) y), '[]'));
end $$;

-- The signed-in student's events (rounds of live applications, their slots) for the calendar file.
create or replace function plc.my_calendar(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org);
begin
  if v_me is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('uid', 'plc-r' || r.id || '-a' || a.id, 'title', c.name || ': ' || r.name,
            'starts_at', coalesce(z.starts_at, r.starts_at), 'ends_at', coalesce(z.ends_at, r.ends_at), 'venue', r.venue,
            'link', coalesce(z.meet_url, r.meet_url), 'stamp', greatest(r.created_at, z.created_at)) order by coalesce(z.starts_at, r.starts_at))
    from plc.application a join plc.job j on j.id = a.job_id join plc.drive d on d.id = j.drive_id join plc.company c on c.id = d.company_id
    join plc.round r on r.drive_id = d.id and r.status = 'scheduled' and r.starts_at is not null
    left join plc.slot z on z.round_id = r.id and z.application_id = a.id and z.status = 'scheduled' and z.approved
    where a.org_id = p_org and a.student_id = v_me and a.status in ('registered', 'shortlisted', 'offered')), '[]'::jsonb);
end $$;

-- ============================================================ 9. public drive page (/apply/<code>)
create or replace function plc.public_drive(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d plc.drive; v_inst text;
begin
  if p_code is null or p_code !~ '^[a-z0-9]{6,16}$' then return null; end if;
  select * into d from plc.drive where public_code = p_code;
  if d.id is null or d.public_mode = 'off' or d.status in ('planned', 'cancelled')
     or not exists (select 1 from core.subscription s where s.org_id = d.org_id and s.product_code = 'placement' and s.status in ('trial', 'active', 'past_due')) then return null; end if;
  select coalesce(st.display_name, o.name) into v_inst from core.organisation o left join plc.settings st on st.org_id = o.id where o.id = d.org_id;
  return jsonb_build_object('institution', v_inst, 'title', coalesce(d.title, (select name from plc.company where id = d.company_id)),
    'company', (select name from plc.company where id = d.company_id), 'website', (select website from plc.company where id = d.company_id),
    'kind', d.kind, 'starts_on', d.starts_on, 'ends_on', d.ends_on, 'venue', d.venue, 'deadline', d.registration_deadline, 'status', d.status,
    'instructions', d.instructions, 'open_registration', d.public_mode = 'open' and d.status = 'registration_open' and (d.registration_deadline is null or d.registration_deadline > now()),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('title', j.title, 'kind', j.kind, 'location', j.location, 'work_mode', j.work_mode,
                       'ctc_min', j.ctc_min, 'ctc_max', j.ctc_max, 'stipend', j.stipend) order by j.title)
                      from plc.job j where j.drive_id = d.id and j.status = 'open'), '[]'));
end $$;

-- Outside candidate registration (pool / off-campus drive with the page set to "open"). Called by the app with the service key after
-- its own throttle; the database also caps 10 registrations per address hash per hour.
create or replace function plc.public_register(p_code text, p jsonb, p_ip_hash text) returns text
language plpgsql security definer set search_path = '' as $$
declare d plc.drive; v_email text := lower(btrim(coalesce(p ->> 'email', '')));
begin
  select * into d from plc.drive where public_code = p_code;
  if d.id is null or d.public_mode <> 'open' or d.status <> 'registration_open' or (d.registration_deadline is not null and d.registration_deadline < now()) then
    raise exception 'Registration is not open for this drive';
  end if;
  if p_ip_hash is not null and (select count(*) from plc.external_registrant x where x.ip_hash = p_ip_hash and x.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many registrations from this connection; try again later';
  end if;
  if (select count(*) from plc.external_registrant x where x.drive_id = d.id) >= 20000 then raise exception 'This drive is full'; end if;
  insert into plc.external_registrant (org_id, drive_id, full_name, email, phone, college, programme, batch_year, cgpa, ip_hash)
  values (d.org_id, d.id, btrim(p ->> 'full_name'), v_email, nullif(btrim(p ->> 'phone'), ''), btrim(p ->> 'college'), nullif(btrim(p ->> 'programme'), ''),
          nullif(p ->> 'batch_year', '')::smallint, nullif(p ->> 'cgpa', '')::numeric, left(p_ip_hash, 64))
  on conflict (drive_id, email) do nothing;
  return 'ok';
end $$;

create or replace function plc.external_set_status(p_ids bigint[], p_status text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if p_status not in ('registered', 'shortlisted', 'rejected', 'withdrawn') then raise exception 'Unknown status'; end if;
  if exists (select 1 from plc.external_registrant x where x.id = any (p_ids) and not plc._c_drive_write(x.org_id, x.drive_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update plc.external_registrant set status = p_status where id = any (p_ids) and status <> p_status;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 0404's list counter, now that drives exist
create or replace function plc._c_company_drives(p_org uuid, p_company bigint) returns int
language sql stable set search_path = '' as $$
  select count(*)::int from plc.drive d where d.org_id = p_org and d.company_id = p_company and d.status <> 'cancelled'
$$;

-- Every application the office person may see, newest first, with filters (status, company, job, drive, search by name or roll).
create or replace function plc.applications_list(p_org uuid, p_status text default null, p_job bigint default null, p_drive bigint default null,
  p_q text default null, p_limit int default 100, p_offset int default 0)
returns table (id bigint, job_id bigint, job text, company text, drive_id bigint, student_id bigint, full_name text, roll_number text, programme text,
               status text, applied_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_q text := nullif(replace(replace(btrim(coalesce(p_q, '')), '%', ''), '_', ''), '');
begin
  if plc.role(p_org) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query
  select a.id, j.id, j.title, c.name, j.drive_id, s.id, s.full_name, s.roll_number, s.programme, a.status, a.applied_at, count(*) over ()
  from plc.application a join plc.job j on j.id = a.job_id join plc.company c on c.id = j.company_id join plc.student s on s.id = a.student_id
  where a.org_id = p_org and (p_status is null or a.status = p_status) and (p_job is null or a.job_id = p_job) and (p_drive is null or j.drive_id = p_drive)
    and (v_q is null or s.full_name ilike '%' || v_q || '%' or s.roll_number ilike v_q || '%')
    and plc._c_app_visible(p_org, a.student_id, a.job_id)
  order by a.applied_at desc, a.id desc
  limit greatest(1, least(coalesce(p_limit, 100), 500)) offset greatest(0, coalesce(p_offset, 0));
end $$;
revoke all on function plc.applications_list(uuid, text, bigint, bigint, text, int, int) from public, anon;
grant execute on function plc.applications_list(uuid, text, bigint, bigint, text, int, int) to authenticated;

-- ============================================================ 10. row security
alter table plc.drive enable row level security;
alter table plc.round enable row level security;
alter table plc.application enable row level security;
alter table plc.round_result enable row level security;
alter table plc.slot enable row level security;
alter table plc.round_checkin enable row level security;
alter table plc.external_registrant enable row level security;
alter table plc.meeting_conn enable row level security;

drop policy if exists drive_read on plc.drive;
create policy drive_read on plc.drive for select to authenticated using (
  plc._c_company_ok(org_id, company_id)
  or (plc.my_student(org_id) is not null and status <> 'planned'));
drop policy if exists round_read on plc.round;
create policy round_read on plc.round for select to authenticated using (
  exists (select 1 from plc.drive d where d.org_id = round.org_id and d.id = round.drive_id and plc._c_company_ok(d.org_id, d.company_id))
  or plc._c_in_drive(org_id, drive_id));
drop policy if exists application_read on plc.application;
create policy application_read on plc.application for select to authenticated using (plc._c_app_visible(org_id, student_id, job_id));
drop policy if exists round_result_read on plc.round_result;
create policy round_result_read on plc.round_result for select to authenticated using (
  exists (select 1 from plc.application a where a.org_id = round_result.org_id and a.id = round_result.application_id and plc._c_app_visible(a.org_id, a.student_id, a.job_id)));
drop policy if exists slot_read on plc.slot;
create policy slot_read on plc.slot for select to authenticated using (
  exists (select 1 from plc.application a where a.org_id = slot.org_id and a.id = slot.application_id and plc._c_app_visible(a.org_id, a.student_id, a.job_id)));
drop policy if exists round_checkin_read on plc.round_checkin;
create policy round_checkin_read on plc.round_checkin for select to authenticated using (
  exists (select 1 from plc.application a where a.org_id = round_checkin.org_id and a.id = round_checkin.application_id and plc._c_app_visible(a.org_id, a.student_id, a.job_id)));
drop policy if exists external_read on plc.external_registrant;
create policy external_read on plc.external_registrant for select to authenticated using (plc._c_drive_write(org_id, drive_id));
drop policy if exists meeting_conn_read on plc.meeting_conn;
create policy meeting_conn_read on plc.meeting_conn for select to authenticated using (plc.has_role(org_id, 'coordinator'));

revoke all on plc.drive, plc.round, plc.application, plc.round_result, plc.slot, plc.round_checkin, plc.external_registrant, plc.meeting_conn from public, anon, authenticated;
grant select on plc.drive, plc.round, plc.application, plc.round_result, plc.slot, plc.round_checkin, plc.external_registrant to authenticated;
-- round rows (with their links) are read only by the office in scope and by students with a live application in the drive (policy);
-- the calendar token never leaves Vault. The check-in code of an application is shown only through my_applications.
revoke select on plc.application from authenticated;
grant select (id, org_id, job_id, student_id, status, resume_kind, resume_id, source, current_round, status_reason, status_by, status_at, applied_at) on plc.application to authenticated;
grant select (org_id, provider, account, connected_at) on plc.meeting_conn to authenticated;
grant all on plc.drive, plc.round, plc.application, plc.round_result, plc.slot, plc.round_checkin, plc.external_registrant, plc.meeting_conn to service_role;

-- ============================================================ 11. function grants
revoke all on function plc._c_code(int), plc._c_notify_drive(uuid, bigint, text, text), plc._c_notify_app(bigint, text), plc._c_advance(bigint),
  plc._c_company_drives(uuid, bigint), plc._meeting_secret(uuid, text), plc.drive_close_deadlines(), plc.public_drive(text),
  plc.public_register(text, jsonb, text) from public, anon, authenticated;
grant execute on function plc._meeting_secret(uuid, text), plc.public_drive(text), plc.public_register(text, jsonb, text) to service_role;
grant execute on function plc._c_code(int) to authenticated, service_role;   -- column defaults
-- row-policy helpers
revoke all on function plc._c_app_visible(uuid, bigint, bigint), plc._c_job_write(uuid, bigint), plc._c_drive_write(uuid, bigint), plc._c_in_drive(uuid, bigint) from public, anon;
grant execute on function plc._c_app_visible(uuid, bigint, bigint), plc._c_job_write(uuid, bigint), plc._c_drive_write(uuid, bigint), plc._c_in_drive(uuid, bigint) to authenticated;

revoke all on function plc.drive_save(uuid, bigint, bigint, jsonb), plc.drive_set_status(bigint, text, text), plc.round_save(bigint, bigint, jsonb),
  plc.round_set_status(bigint, text), plc.meeting_connect(uuid, text, text, text), plc.meeting_disconnect(uuid, text), plc.meeting_info(bigint, bigint),
  plc.meeting_set(bigint, bigint, text, text, text, text), plc.apply(bigint, text, bigint), plc.withdraw_application(bigint, text),
  plc.office_register(bigint, bigint[], text), plc.application_set_status(bigint[], text, text), plc.shortlist_sheet(bigint, jsonb, text, boolean),
  plc.round_advance(bigint), plc.round_results(bigint, jsonb, boolean), plc.slots_make(bigint, bigint[], timestamptz, int, int, text),
  plc.slot_move(bigint, timestamptz, int, text), plc.slot_cancel(bigint), plc.round_checkin(bigint, text, bigint),
  plc.job_applications(bigint, text, int, int), plc.my_jobs(uuid), plc.my_applications(uuid), plc.calendar(uuid, date, date, boolean),
  plc.calendar_clashes(uuid, date, date), plc.my_calendar(uuid), plc.external_set_status(bigint[], text) from public, anon;
grant execute on function plc.drive_save(uuid, bigint, bigint, jsonb), plc.drive_set_status(bigint, text, text), plc.round_save(bigint, bigint, jsonb),
  plc.round_set_status(bigint, text), plc.meeting_connect(uuid, text, text, text), plc.meeting_disconnect(uuid, text), plc.meeting_info(bigint, bigint),
  plc.meeting_set(bigint, bigint, text, text, text, text), plc.apply(bigint, text, bigint), plc.withdraw_application(bigint, text),
  plc.office_register(bigint, bigint[], text), plc.application_set_status(bigint[], text, text), plc.shortlist_sheet(bigint, jsonb, text, boolean),
  plc.round_advance(bigint), plc.round_results(bigint, jsonb, boolean), plc.slots_make(bigint, bigint[], timestamptz, int, int, text),
  plc.slot_move(bigint, timestamptz, int, text), plc.slot_cancel(bigint), plc.round_checkin(bigint, text, bigint),
  plc.job_applications(bigint, text, int, int), plc.my_jobs(uuid), plc.my_applications(uuid), plc.calendar(uuid, date, date, boolean),
  plc.calendar_clashes(uuid, date, date), plc.my_calendar(uuid), plc.external_set_status(bigint[], text) to authenticated;

select plc.audit_attach(t) from unnest(array['plc.drive', 'plc.round', 'plc.application', 'plc.round_result', 'plc.slot', 'plc.round_checkin',
  'plc.external_registrant', 'plc.meeting_conn']::regclass[]) t;
select plc.attach_write_guard(t) from unnest(array['plc.drive', 'plc.round', 'plc.application', 'plc.round_result', 'plc.slot', 'plc.round_checkin',
  'plc.external_registrant', 'plc.meeting_conn']::regclass[]) t;

-- registration closes at the deadline (every 10 minutes)
do $c$ begin
  perform cron.schedule('plc-drive-deadlines', '*/10 * * * *', 'select plc.drive_close_deadlines()');
exception when others then raise notice 'cron not scheduled: %', sqlerrm; end $c$;

notify pgrst, 'reload schema';
commit;
