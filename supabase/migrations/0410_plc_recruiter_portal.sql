-- Eternity Placement, package E (1 of 3): recruiter portal and consent.
--   plc.recruiter_invite   the office invites a company HR person (email + company); only a SHA-256 hash of the link token is kept;
--                          7-day expiry; accepted only by a signed-in login whose email IS the invited email and is proven
--                          (suite C1: a password self-sign-up with an unproven email is refused; Google/Microsoft prove it).
--   plc.recruiter_user     login <-> company (company_admin | member), active flag. One company per login per organisation.
--                          plc.my_recruiter(org) (contract stub of 0400) now answers from here.
--   plc.recruiter_setting  per organisation: which student fields recruiters may see (never DOB, gender, ID numbers), contact only
--                          after shortlist, whether recruiters may post jobs, post results, propose interview times, record offers.
--   plc.drive_share        the office opens a drive to its company's recruiters (closed by default).
--   plc.consent            DPDP log, one row per change: student, drive, scope (profile_share | resume_share | contact_share),
--                          granted | withdrawn, notice version. The latest row per (student, drive, scope) decides; withdrawal
--                          blocks further recruiter views at once.
--   ONE gate for every recruiter read of a student: plc._rec_can_see(org, application, scope): active recruiter of the drive's
--   company, drive opened by the office, application live in that drive, latest consent for the scope granted.
--   Recruiter functions (all named r_*): r_home, r_drives, r_applicants, r_applicant, r_resume, r_shortlist, r_post_job, r_jobs,
--   r_rounds, r_propose_slot, r_slots, r_results, r_stats (cells under 5 suppressed), r_team. Tables are never readable by recruiters.
--   Office: invite/revoke/resend, recruiter list, deactivate, settings, open/close a drive, approve proposed slots.
-- Needs 0400 (A), 0402/0403 (B), 0404-0406 (C). Idempotent.
begin;

create temp table _e1_before on commit drop as select oid from pg_proc where pronamespace = 'plc'::regnamespace;

-- ============================================================ 1. tables
create table if not exists plc.recruiter_invite (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  company_id    bigint not null,
  email         text not null check (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and email = lower(email)),
  name          text check (name is null or char_length(name) <= 150),
  role          text not null default 'member' check (role in ('company_admin', 'member')),
  token_hash    text not null unique,
  expires_at    timestamptz not null,
  status        text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by    uuid default auth.uid(),
  accepted_user uuid,
  accepted_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, company_id) references plc.company (org_id, id) on delete cascade
);
create index if not exists plc_recruiter_invite_org on plc.recruiter_invite (org_id, company_id, status);
create unique index if not exists plc_recruiter_invite_live on plc.recruiter_invite (org_id, email) where status = 'pending';

create table if not exists plc.recruiter_user (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  company_id     bigint not null,
  user_id        uuid not null references auth.users(id) on delete cascade,
  role           text not null default 'member' check (role in ('company_admin', 'member')),
  name           text check (name is null or char_length(name) <= 150),
  email          text check (email is null or char_length(email) <= 254),
  active         boolean not null default true,
  invite_id      bigint,
  deactivated_at timestamptz,
  deactivated_reason text check (deactivated_reason is null or char_length(deactivated_reason) <= 300),
  created_at     timestamptz not null default now(),
  unique (org_id, user_id),
  unique (org_id, id),
  foreign key (org_id, company_id) references plc.company (org_id, id) on delete cascade
);
create index if not exists plc_recruiter_user_company on plc.recruiter_user (org_id, company_id);
create index if not exists plc_recruiter_user_user on plc.recruiter_user (user_id) where active;

create table if not exists plc.recruiter_setting (
  org_id          uuid primary key references core.organisation(id) on delete cascade,
  fields          text[] not null default array['full_name', 'programme', 'branch', 'batch_year', 'cgpa', 'resume'],
  contact_after   text not null default 'shortlisted' check (contact_after in ('shortlisted', 'never')),
  allow_jobs      boolean not null default true,
  allow_results   boolean not null default true,
  allow_slots     boolean not null default true,
  allow_offers    boolean not null default false,
  updated_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now()
);

create table if not exists plc.drive_share (
  org_id     uuid not null,
  drive_id   bigint primary key,
  open       boolean not null default false,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now(),
  foreign key (org_id, drive_id) references plc.drive (org_id, id) on delete cascade
);

create table if not exists plc.consent (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  student_id   bigint not null,
  drive_id     bigint not null,
  scope        text not null check (scope in ('profile_share', 'resume_share', 'contact_share')),
  status       text not null check (status in ('granted', 'withdrawn')),
  text_version text not null default 'v1' check (char_length(text_version) <= 20),
  by_user      uuid default auth.uid(),
  at           timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  foreign key (org_id, drive_id) references plc.drive (org_id, id) on delete cascade
);
create index if not exists plc_consent_latest on plc.consent (student_id, drive_id, scope, at desc, id desc);
create index if not exists plc_consent_org on plc.consent (org_id, drive_id);

-- privacy notice (its version is stamped on every consent row), breach contact and retention (screens and rules in 0412)
create table if not exists plc.privacy_setting (
  org_id           uuid primary key references core.organisation(id) on delete cascade,
  notice           text check (notice is null or char_length(notice) <= 8000),
  notice_version   text not null default 'v1' check (char_length(notice_version) <= 20),
  breach_contact   text check (breach_contact is null or char_length(breach_contact) <= 200),
  retention_months integer not null default 36 check (retention_months between 12 and 240),
  auto_erase       boolean not null default false,
  updated_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now()
);
alter table plc.privacy_setting enable row level security;
drop policy if exists privacy_setting_read on plc.privacy_setting;
create policy privacy_setting_read on plc.privacy_setting for select to authenticated
  using (plc.role(org_id) is not null or plc.my_student(org_id) is not null or plc.my_recruiter(org_id) is not null);
revoke all on plc.privacy_setting from public, anon, authenticated;
grant select on plc.privacy_setting to authenticated;
grant all on plc.privacy_setting to service_role;

-- accept attempts by login (throttle against token guessing)
create table if not exists plc.recruiter_accept_try (
  user_id uuid not null,
  at      timestamptz not null default now(),
  ok      boolean not null default false
);
create index if not exists plc_recruiter_accept_try_user on plc.recruiter_accept_try (user_id, at desc);

-- the consent log and the attempts table stay writable after a plan ends (withdrawal must always work); no per-row trail on attempts
drop trigger if exists audit_change on plc.recruiter_accept_try; drop trigger if exists write_guard on plc.recruiter_accept_try;
drop trigger if exists write_guard on plc.consent;

-- consent rows are a log: never edited or removed by hand
create or replace function plc._consent_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;   -- cascades (student or drive removed, erasure)
  raise exception 'The consent log cannot be edited';
end $$;
drop trigger if exists consent_no_change on plc.consent;
create trigger consent_no_change before update or delete on plc.consent for each row execute function plc._consent_append_only();

-- ============================================================ 2. row security (recruiters read nothing directly)
alter table plc.recruiter_invite enable row level security;
alter table plc.recruiter_user enable row level security;
alter table plc.recruiter_setting enable row level security;
alter table plc.drive_share enable row level security;
alter table plc.consent enable row level security;
alter table plc.recruiter_accept_try enable row level security;

create or replace function plc._rec_office(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.has_role(p_org, 'tpo_head') or plc.has_role(p_org, 'coordinator')
$$;

drop policy if exists recruiter_invite_read on plc.recruiter_invite;
create policy recruiter_invite_read on plc.recruiter_invite for select to authenticated using (plc._rec_office(org_id) and plc._c_company_ok(org_id, company_id));
drop policy if exists recruiter_user_read on plc.recruiter_user;
create policy recruiter_user_read on plc.recruiter_user for select to authenticated using ((plc._rec_office(org_id) and plc._c_company_ok(org_id, company_id)) or user_id = auth.uid());
drop policy if exists recruiter_setting_read on plc.recruiter_setting;
create policy recruiter_setting_read on plc.recruiter_setting for select to authenticated using (plc.role(org_id) is not null);
drop policy if exists drive_share_read on plc.drive_share;
create policy drive_share_read on plc.drive_share for select to authenticated using (plc.role(org_id) is not null);
drop policy if exists consent_read on plc.consent;
create policy consent_read on plc.consent for select to authenticated using (plc._stu_visible(org_id, student_id));

revoke all on plc.recruiter_invite, plc.recruiter_user, plc.recruiter_setting, plc.drive_share, plc.consent, plc.recruiter_accept_try from public, anon, authenticated;
grant select (id, org_id, company_id, email, name, role, expires_at, status, invited_by, accepted_user, accepted_at, created_at) on plc.recruiter_invite to authenticated;
grant select on plc.recruiter_user, plc.recruiter_setting, plc.drive_share, plc.consent to authenticated;
grant select, insert, update, delete on plc.recruiter_invite, plc.recruiter_user, plc.recruiter_setting, plc.drive_share, plc.consent, plc.recruiter_accept_try to service_role;
grant usage, select on all sequences in schema plc to service_role;

-- ============================================================ 3. who is a recruiter here (replaces the 0400 stub; same signature)
create or replace function plc.my_recruiter(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select r.id from plc.recruiter_user r join plc.company c on c.org_id = r.org_id and c.id = r.company_id
   where r.org_id = p_org and r.user_id = auth.uid() and auth.uid() is not null and r.active and c.status <> 'blacklisted'
     and not app.second_step_pending() and plc.subscribed(p_org)
   limit 1
$$;

-- the signed-in recruiter's company (null if none)
create or replace function plc._rec_company(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select r.company_id from plc.recruiter_user r where r.id = plc.my_recruiter(p_org)
$$;

create or replace function plc._rec_need(p_org uuid) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint := plc._rec_company(p_org);
begin
  if v is null then raise exception 'Only an invited recruiter can do this' using errcode = '42501'; end if;
  return v;
end $$;

-- latest consent state for one student, drive and scope
create or replace function plc._consent_granted(p_student bigint, p_drive bigint, p_scope text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.status = 'granted' from plc.consent c where c.student_id = p_student and c.drive_id = p_drive and c.scope = p_scope
                   order by c.at desc, c.id desc limit 1), false)
$$;

-- THE gate for recruiter reads of an applicant. scope: profile_share | resume_share | contact_share.
-- contact also needs the institution's setting (contact_after = shortlisted) and the application to be shortlisted or later.
create or replace function plc._rec_can_see(p_org uuid, p_app bigint, p_scope text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from plc.application a join plc.job j on j.org_id = a.org_id and j.id = a.job_id join plc.drive d on d.org_id = j.org_id and d.id = j.drive_id
      join plc.drive_share sh on sh.drive_id = d.id and sh.open
     where a.org_id = p_org and a.id = p_app and d.company_id = plc._rec_company(p_org) and d.status <> 'cancelled'
       and a.status in ('registered', 'shortlisted', 'rejected', 'offered', 'joined', 'no_show')
       and plc._consent_granted(a.student_id, d.id, 'profile_share')
       and (p_scope = 'profile_share' or plc._consent_granted(a.student_id, d.id, p_scope))
       and (p_scope <> 'contact_share' or (a.status in ('shortlisted', 'offered', 'joined')
            and coalesce((select s.contact_after from plc.recruiter_setting s where s.org_id = p_org), 'shortlisted') = 'shortlisted')))
$$;

create or replace function plc._rec_allowed_fields() returns text[] language sql immutable as $$
  select array['full_name', 'roll_number', 'programme', 'branch', 'department', 'campus', 'batch_year', 'cgpa', 'tenth_pct', 'twelfth_pct',
               'diploma_pct', 'ug_pct', 'active_backlogs', 'history_backlogs', 'skills', 'headline', 'links', 'resume']
$$;

-- The one list of fields a recruiter may see (institution setting intersected with what is ever allowed).
create or replace function plc.recruiter_visible_fields(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce((select array_agg(f order by f) from unnest(coalesce((select s.fields from plc.recruiter_setting s where s.org_id = p_org),
                     array['full_name', 'programme', 'branch', 'batch_year', 'cgpa', 'resume'])) f
                   where f = any (plc._rec_allowed_fields())), '{}')
$$;

-- one applicant as the recruiter may see it (null when the gate says no)
create or replace function plc._rec_row(p_org uuid, p_app bigint, p_fields text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not plc._rec_can_see(p_org, p_app, 'profile_share') then null else (
    select jsonb_strip_nulls(jsonb_build_object(
      'application_id', a.id, 'job_id', a.job_id, 'job', j.title, 'status', a.status, 'applied_at', a.applied_at, 'current_round', a.current_round,
      'full_name', case when 'full_name' = any (p_fields) then s.full_name end,
      'roll_number', case when 'roll_number' = any (p_fields) then s.roll_number end,
      'programme', case when 'programme' = any (p_fields) then s.programme end,
      'branch', case when 'branch' = any (p_fields) then s.branch end,
      'department', case when 'department' = any (p_fields) then s.department end,
      'campus', case when 'campus' = any (p_fields) then s.campus end,
      'batch_year', case when 'batch_year' = any (p_fields) then s.batch_year end,
      'cgpa', case when 'cgpa' = any (p_fields) then s.cgpa end,
      'tenth_pct', case when 'tenth_pct' = any (p_fields) then s.tenth_pct end,
      'twelfth_pct', case when 'twelfth_pct' = any (p_fields) then s.twelfth_pct end,
      'diploma_pct', case when 'diploma_pct' = any (p_fields) then s.diploma_pct end,
      'ug_pct', case when 'ug_pct' = any (p_fields) then s.ug_pct end,
      'active_backlogs', case when 'active_backlogs' = any (p_fields) then s.active_backlogs end,
      'history_backlogs', case when 'history_backlogs' = any (p_fields) then s.history_backlogs end,
      'skills', case when 'skills' = any (p_fields) then to_jsonb(p.skills) end,
      'headline', case when 'headline' = any (p_fields) then p.headline end,
      'links', case when 'links' = any (p_fields) then jsonb_strip_nulls(jsonb_build_object('linkedin', p.linkedin, 'github', p.github, 'portfolio', p.portfolio)) end,
      'resume', case when 'resume' = any (p_fields) and a.resume_id is not null and plc._rec_can_see(p_org, a.id, 'resume_share') then a.resume_kind end,
      'email', case when plc._rec_can_see(p_org, a.id, 'contact_share') then s.email end,
      'phone', case when plc._rec_can_see(p_org, a.id, 'contact_share') then s.phone end))
      from plc.application a join plc.job j on j.id = a.job_id join plc.student s on s.id = a.student_id
      left join plc.student_profile p on p.student_id = s.id
     where a.org_id = p_org and a.id = p_app) end
$$;

-- ============================================================ 4. office: invites, recruiters, settings, drive sharing, slot approval
create or replace function plc.recruiter_invite_create(p_org uuid, p_company bigint, p_email text, p_name text, p_role text default 'member') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_tok text := 'rinv_' || encode(extensions.gen_random_bytes(24), 'hex'); v_id bigint; v_email text := lower(btrim(coalesce(p_email, ''))); c plc.company;
begin
  if not plc._rec_office(p_org) then raise exception 'Only the placement office can invite recruiters' using errcode = '42501'; end if;
  select * into c from plc.company where org_id = p_org and id = p_company;
  if c.id is null or not plc._c_company_write(p_org, p_company) then raise exception 'Company not found'; end if;
  if c.status = 'blacklisted' then raise exception 'This company is blacklisted'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if coalesce(p_role, 'member') not in ('company_admin', 'member') then raise exception 'Unknown role'; end if;
  if exists (select 1 from plc.recruiter_user r join auth.users u on u.id = r.user_id where r.org_id = p_org and lower(u.email) = v_email and r.active) then
    raise exception 'This person already has recruiter access here'; end if;
  if exists (select 1 from plc.student s where s.org_id = p_org and lower(s.email) = v_email) then raise exception 'This email belongs to a student of this institution'; end if;
  if (select count(*) from plc.recruiter_invite i where i.org_id = p_org and i.created_at > now() - interval '1 day') >= 200 then raise exception 'Too many invitations today'; end if;
  -- a new invitation replaces an open one for the same email
  update plc.recruiter_invite set status = 'revoked' where org_id = p_org and email = v_email and status = 'pending';
  insert into plc.recruiter_invite (org_id, company_id, email, name, role, token_hash, expires_at)
  values (p_org, p_company, v_email, nullif(btrim(p_name), ''), coalesce(p_role, 'member'), encode(sha256(convert_to(v_tok, 'utf8')), 'hex'), now() + interval '7 days')
  returning id into v_id;
  if c.status = 'prospect' then update plc.company set status = 'invited' where id = c.id; end if;
  return jsonb_build_object('id', v_id, 'token', v_tok);
end $$;

create or replace function plc.recruiter_invite_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc._rec_office(p_org) then raise exception 'Only the placement office can do this' using errcode = '42501'; end if;
  update plc.recruiter_invite i set status = 'revoked' where i.org_id = p_org and i.id = p_id and i.status = 'pending' and plc._c_company_write(p_org, i.company_id);
  if not found then raise exception 'Invitation not found or already used'; end if;
end $$;

-- What the invitation page shows before sign-in (no email in full, nothing about students).
create or replace function plc.recruiter_invite_peek(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_token !~ '^rinv_[0-9a-f]{48}$' then null else (
    select jsonb_build_object('institution', coalesce(st.brand_name, st.display_name, o.name), 'company', c.name,
             'email_hint', left(i.email, 2) || '***@' || split_part(i.email, '@', 2),
             'status', case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end, 'expires_at', i.expires_at)
      from plc.recruiter_invite i join core.organisation o on o.id = i.org_id join plc.company c on c.id = i.company_id
      left join plc.settings st on st.org_id = i.org_id
     where i.token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex')) end
$$;

-- The signed-in person accepts. Email must match and be proven (suite C1); 10 failed tries an hour per login.
-- Returns {org_id, recruiter_id} or {error}.
create or replace function plc.recruiter_invite_accept(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i plc.recruiter_invite; u record; v_id bigint; v_org_name text;
begin
  if auth.uid() is null or app.second_step_pending() then raise exception 'Sign in first' using errcode = '42501'; end if;
  if (select count(*) from plc.recruiter_accept_try t where t.user_id = auth.uid() and not t.ok and t.at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many tries; wait an hour'; end if;
  select * into i from plc.recruiter_invite where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex') for update;
  select x.id, lower(x.email) email, x.raw_app_meta_data meta, coalesce(nullif(x.raw_user_meta_data ->> 'full_name', ''), x.email) nm into u from auth.users x where x.id = auth.uid();
  if i.id is null or i.status <> 'pending' or i.expires_at <= now() or u.email is distinct from i.email or core.login_unproven(coalesce(u.meta, '{}'::jsonb)) then
    -- a refusal is RETURNED (not raised) so the try is kept for the throttle
    insert into plc.recruiter_accept_try (user_id) values (auth.uid());
    if i.id is not null and i.status = 'pending' and i.expires_at > now() and u.email = i.email then
      return jsonb_build_object('error', 'Your email is not proven yet: sign in with Google or Microsoft using ' || i.email || ', then open the link again'); end if;
    return jsonb_build_object('error', 'This invitation is not valid for this login (it may be used, expired or for another email)');
  end if;
  if exists (select 1 from plc.company c where c.id = i.company_id and c.status = 'blacklisted') then raise exception 'This invitation is no longer valid'; end if;
  if exists (select 1 from plc.recruiter_user r where r.org_id = i.org_id and r.user_id = auth.uid() and r.company_id <> i.company_id and r.active) then
    raise exception 'This login is already a recruiter for another company here; use a different login'; end if;
  if exists (select 1 from plc.student s where s.org_id = i.org_id and s.user_id = auth.uid()) then raise exception 'A student login cannot be a recruiter'; end if;
  insert into plc.recruiter_user (org_id, company_id, user_id, role, name, email, invite_id)
  values (i.org_id, i.company_id, auth.uid(), i.role, coalesce(i.name, u.nm), u.email, i.id)
  on conflict (org_id, user_id) do update set company_id = excluded.company_id, role = excluded.role, active = true, deactivated_at = null, deactivated_reason = null, invite_id = excluded.invite_id
  returning id into v_id;
  update plc.recruiter_invite set status = 'accepted', accepted_user = auth.uid(), accepted_at = now() where id = i.id;
  update plc.company set status = 'active' where id = i.company_id and status in ('prospect', 'invited');
  insert into plc.recruiter_accept_try (user_id, ok) values (auth.uid(), true);
  perform plc.notify_office(i.org_id, 'recruiter_joined', 'company:' || i.company_id);
  return jsonb_build_object('org_id', i.org_id, 'recruiter_id', v_id);
end $$;

-- Office (in the company's scope) or the company's own admin switches a recruiter off or on.
create or replace function plc.recruiter_set_active(p_org uuid, p_id bigint, p_active boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r plc.recruiter_user;
begin
  select * into r from plc.recruiter_user where org_id = p_org and id = p_id for update;
  if r.id is null then raise exception 'Recruiter not found'; end if;
  if not ((plc._rec_office(p_org) and plc._c_company_write(p_org, r.company_id))
          or (not coalesce(p_active, false) and exists (select 1 from plc.recruiter_user me where me.id = plc.my_recruiter(p_org) and me.company_id = r.company_id and me.role = 'company_admin' and me.id <> r.id))) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  if not coalesce(p_active, false) and nullif(btrim(p_reason), '') is null then raise exception 'Give a reason'; end if;
  update plc.recruiter_user set active = coalesce(p_active, false), deactivated_at = case when p_active then null else now() end,
         deactivated_reason = case when p_active then null else left(btrim(p_reason), 300) end where id = p_id;
end $$;

create or replace function plc.recruiter_setting_save(p_org uuid, p_fields text[], p_contact_after text, p_jobs boolean, p_results boolean, p_slots boolean, p_offers boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v text[];
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only the TPO head can change what recruiters see' using errcode = '42501'; end if;
  if exists (select 1 from unnest(coalesce(p_fields, '{}')) f where not (f = any (plc._rec_allowed_fields()))) then
    raise exception 'Some fields can never be shown to recruiters'; end if;
  select coalesce(array_agg(distinct f), '{}') into v from unnest(coalesce(p_fields, '{}')) f;
  if coalesce(p_contact_after, 'shortlisted') not in ('shortlisted', 'never') then raise exception 'Unknown contact rule'; end if;
  insert into plc.recruiter_setting (org_id, fields, contact_after, allow_jobs, allow_results, allow_slots, allow_offers)
  values (p_org, v, coalesce(p_contact_after, 'shortlisted'), coalesce(p_jobs, true), coalesce(p_results, true), coalesce(p_slots, true), coalesce(p_offers, false))
  on conflict (org_id) do update set fields = excluded.fields, contact_after = excluded.contact_after, allow_jobs = excluded.allow_jobs,
     allow_results = excluded.allow_results, allow_slots = excluded.allow_slots, allow_offers = excluded.allow_offers, updated_by = auth.uid(), updated_at = now();
end $$;

-- Open or close a drive to its company's recruiters.
create or replace function plc.drive_share_set(p_org uuid, p_drive bigint, p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (plc._rec_office(p_org) and plc._c_drive_write(p_org, p_drive)) then raise exception 'You cannot change this drive' using errcode = '42501'; end if;
  insert into plc.drive_share (org_id, drive_id, open) values (p_org, p_drive, coalesce(p_open, false))
  on conflict (drive_id) do update set open = excluded.open, changed_by = auth.uid(), changed_at = now();
end $$;

-- Office approves or turns down interview times a recruiter proposed.
create or replace function plc.slot_approve(p_org uuid, p_slots bigint[], p_approve boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer; x record;
begin
  if exists (select 1 from plc.slot s join plc.round r on r.id = s.round_id where s.id = any (p_slots) and (s.org_id <> p_org or not plc._c_drive_write(p_org, r.drive_id))) then
    raise exception 'You cannot change some of these slots' using errcode = '42501'; end if;
  if coalesce(p_approve, false) then
    update plc.slot set approved = true where org_id = p_org and id = any (p_slots) and not approved and status = 'scheduled';
  else
    update plc.slot set status = 'cancelled' where org_id = p_org and id = any (p_slots) and not approved and status = 'scheduled';
  end if;
  get diagnostics v_n = row_count;
  for x in select s.id, st.user_id from plc.slot s join plc.application a on a.id = s.application_id join plc.student st on st.id = a.student_id
            where s.id = any (p_slots) and s.approved and coalesce(p_approve, false) and st.user_id is not null loop
    perform plc.notify(p_org, x.user_id, 'slot_scheduled', 'slot:' || x.id);
  end loop;
  return v_n;
end $$;

-- Office list of recruiters and invitations for one company (or all in scope).
create or replace function plc.recruiter_list(p_org uuid, p_company bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._rec_office(p_org) and plc.role(p_org) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'company_id', r.company_id, 'company', c.name, 'name', r.name, 'email', r.email, 'role', r.role,
               'active', r.active, 'deactivated_reason', r.deactivated_reason, 'created_at', r.created_at) order by c.name, r.name)
       from plc.recruiter_user r join plc.company c on c.id = r.company_id
      where r.org_id = p_org and (p_company is null or r.company_id = p_company) and plc._c_company_ok(p_org, r.company_id)), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'company_id', i.company_id, 'company', c.name, 'email', i.email, 'name', i.name, 'role', i.role,
               'status', case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end, 'expires_at', i.expires_at, 'created_at', i.created_at) order by i.id desc)
       from (select * from plc.recruiter_invite x where x.org_id = p_org and (p_company is null or x.company_id = p_company) order by x.id desc limit 200) i
       join plc.company c on c.id = i.company_id where plc._c_company_ok(p_org, i.company_id)), '[]'));
end $$;

-- ============================================================ 5. students: consent per drive
create or replace function plc.consent_set(p_org uuid, p_drive bigint, p_scopes text[], p_granted boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); v_ver text; v_n integer;
begin
  if v_me is null then raise exception 'Only a student can give or withdraw consent' using errcode = '42501'; end if;
  if not exists (select 1 from plc.drive d where d.org_id = p_org and d.id = p_drive) then raise exception 'Drive not found'; end if;
  if exists (select 1 from unnest(coalesce(p_scopes, '{}')) x where x not in ('profile_share', 'resume_share', 'contact_share')) or cardinality(coalesce(p_scopes, '{}')) = 0 then
    raise exception 'Unknown consent purpose'; end if;
  select coalesce(s.notice_version, 'v1') into v_ver from plc.privacy_setting s where s.org_id = p_org;
  insert into plc.consent (org_id, student_id, drive_id, scope, status, text_version)
  select p_org, v_me, p_drive, x, case when coalesce(p_granted, false) then 'granted' else 'withdrawn' end, coalesce(v_ver, 'v1')
    from (select distinct unnest(p_scopes) x) z
   -- withdrawing profile sharing withdraws everything; granting resume/contact needs profile sharing too
   where plc._consent_granted(v_me, p_drive, x) is distinct from coalesce(p_granted, false);
  get diagnostics v_n = row_count;
  if not coalesce(p_granted, false) and 'profile_share' = any (p_scopes) then
    insert into plc.consent (org_id, student_id, drive_id, scope, status, text_version)
    select p_org, v_me, p_drive, x, 'withdrawn', coalesce(v_ver, 'v1') from unnest(array['resume_share', 'contact_share']) x
     where plc._consent_granted(v_me, p_drive, x);
  end if;
  if coalesce(p_granted, false) and not plc._consent_granted(v_me, p_drive, 'profile_share') then
    insert into plc.consent (org_id, student_id, drive_id, scope, status, text_version) values (p_org, v_me, p_drive, 'profile_share', 'granted', coalesce(v_ver, 'v1'));
  end if;
  return v_n;
end $$;

-- The student's drives (where they applied) with the current consent per purpose and the notice text version.
create or replace function plc.my_consents(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select plc.my_student(p_org) sid)
  select coalesce(jsonb_agg(jsonb_build_object('drive_id', d.id, 'drive', coalesce(d.title, c.name), 'company', c.name, 'status', d.status,
           'open_to_recruiters', coalesce(sh.open, false),
           'profile_share', plc._consent_granted(me.sid, d.id, 'profile_share'), 'resume_share', plc._consent_granted(me.sid, d.id, 'resume_share'),
           'contact_share', plc._consent_granted(me.sid, d.id, 'contact_share'),
           'changed_at', (select max(x.at) from plc.consent x where x.student_id = me.sid and x.drive_id = d.id)) order by d.starts_on desc nulls last, d.id desc), '[]')
    from me join plc.drive d on d.org_id = p_org
    join plc.company c on c.id = d.company_id left join plc.drive_share sh on sh.drive_id = d.id
   where me.sid is not null and exists (select 1 from plc.application a join plc.job j on j.id = a.job_id where a.student_id = me.sid and j.drive_id = d.id)
$$;

create or replace function plc.my_consent_log(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('drive', coalesce(d.title, c.name), 'scope', x.scope, 'status', x.status, 'version', x.text_version, 'at', x.at) order by x.at desc, x.id desc), '[]')
    from (select * from plc.consent where student_id = plc.my_student(p_org) and org_id = p_org order by at desc limit 300) x
    join plc.drive d on d.id = x.drive_id join plc.company c on c.id = d.company_id
$$;

-- ============================================================ 6. recruiter portal (every function: r_*; the gate above decides each row)
create or replace function plc.r_home(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org); me plc.recruiter_user; s plc.recruiter_setting;
begin
  select * into me from plc.recruiter_user where id = plc.my_recruiter(p_org);
  select * into s from plc.recruiter_setting where org_id = p_org;
  return jsonb_build_object('company', (select jsonb_build_object('id', c.id, 'name', c.name, 'tier', c.tier) from plc.company c where c.id = v_co),
    'me', jsonb_build_object('id', me.id, 'name', me.name, 'role', me.role),
    'institution', (select coalesce(st.brand_name, st.display_name, o.name) from core.organisation o left join plc.settings st on st.org_id = o.id where o.id = p_org),
    'can', jsonb_build_object('jobs', coalesce(s.allow_jobs, true), 'results', coalesce(s.allow_results, true), 'slots', coalesce(s.allow_slots, true), 'offers', coalesce(s.allow_offers, false)),
    'fields', to_jsonb(plc.recruiter_visible_fields(p_org)),
    'drives', (select count(*) from plc.drive d join plc.drive_share sh on sh.drive_id = d.id and sh.open where d.org_id = p_org and d.company_id = v_co and d.status <> 'cancelled'),
    'upcoming', coalesce((select jsonb_agg(jsonb_build_object('round_id', r.id, 'drive_id', d.id, 'drive', coalesce(d.title, ''), 'name', r.name, 'starts_at', r.starts_at, 'venue', r.venue, 'mode', r.mode) order by r.starts_at)
       from plc.round r join plc.drive d on d.id = r.drive_id join plc.drive_share sh on sh.drive_id = d.id and sh.open
      where d.org_id = p_org and d.company_id = v_co and r.status = 'scheduled' and r.starts_at between now() - interval '12 hours' and now() + interval '30 days'), '[]'));
end $$;

-- Drives of the recruiter's company that the office opened. Counts of consenting applicants only, plus the total (suppressed under 5).
create or replace function plc.r_drives(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org);
begin
  return coalesce((select jsonb_agg(x order by x ->> 'starts_on' desc nulls last) from (
    select jsonb_build_object('id', d.id, 'title', coalesce(d.title, c.name), 'kind', d.kind, 'status', d.status, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
             'venue', d.venue, 'registration_deadline', d.registration_deadline,
             'jobs', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'kind', j.kind, 'status', j.status) order by j.id), '[]') from plc.job j where j.drive_id = d.id),
             'visible_applicants', (select count(*) from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = d.id
                                      and a.status in ('registered', 'shortlisted', 'rejected', 'offered', 'joined', 'no_show') and plc._consent_granted(a.student_id, d.id, 'profile_share')),
             'all_applicants', (select case when count(*) < 5 then null else count(*) end from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = d.id and a.status <> 'withdrawn')) x
      from plc.drive d join plc.company c on c.id = d.company_id join plc.drive_share sh on sh.drive_id = d.id and sh.open
     where d.org_id = p_org and d.company_id = v_co and d.status <> 'cancelled') z), '[]');
end $$;

create or replace function plc._rec_drive_ok(p_org uuid, p_drive bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.drive d join plc.drive_share sh on sh.drive_id = d.id and sh.open
                  where d.org_id = p_org and d.id = p_drive and d.company_id = plc._rec_company(p_org) and d.status <> 'cancelled')
$$;

-- Applicants of one drive who consented to share their profile, with the allowed fields. Logs one view per call.
create or replace function plc.r_applicants(p_org uuid, p_drive bigint, p_status text default null, p_limit integer default 200, p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org); v_f text[] := plc.recruiter_visible_fields(p_org); v jsonb; v_lim integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
begin
  if not plc._rec_drive_ok(p_org, p_drive) then raise exception 'Drive not found'; end if;
  select coalesce(jsonb_agg(plc._rec_row(p_org, a.id, v_f) order by a.applied_at, a.id), '[]') into v
    from (select a.id, a.applied_at from plc.application a join plc.job j on j.id = a.job_id
           where a.org_id = p_org and j.drive_id = p_drive and (p_status is null or a.status = p_status)
             and a.status in ('registered', 'shortlisted', 'rejected', 'offered', 'joined', 'no_show')
             and plc._consent_granted(a.student_id, p_drive, 'profile_share')
           order by a.applied_at, a.id limit v_lim offset greatest(coalesce(p_offset, 0), 0)) a;
  perform plc.log_access(p_org, 'view', 'drive_applicants:' || p_drive, 'Recruiter viewed the applicant list', null, jsonb_build_object('rows', jsonb_array_length(v)));
  return jsonb_build_object('fields', to_jsonb(v_f), 'rows', v);
end $$;

-- One applicant (logs the view; a contact reveal is logged as such).
create or replace function plc.r_applicant(p_org uuid, p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform plc._rec_need(p_org);
  v := plc._rec_row(p_org, p_app, plc.recruiter_visible_fields(p_org));
  if v is null then raise exception 'Applicant not found'; end if;
  perform plc.log_access(p_org, case when v ? 'email' or v ? 'phone' then 'reveal_contact' else 'view' end, 'application:' || p_app, coalesce(v ->> 'full_name', 'Applicant'));
  return v || jsonb_build_object('results', coalesce((select jsonb_agg(jsonb_build_object('round', r.name, 'seq', r.seq, 'result', rr.result, 'score', rr.score) order by r.seq)
     from plc.round_result rr join plc.round r on r.id = rr.round_id where rr.application_id = p_app), '[]'));
end $$;

-- What the resume download route needs (kind + id + key or data); null when not allowed. Logs the download.
create or replace function plc.r_resume(p_org uuid, p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.application; v jsonb; v_name text;
begin
  perform plc._rec_need(p_org);
  if not ('resume' = any (plc.recruiter_visible_fields(p_org))) or not plc._rec_can_see(p_org, p_app, 'resume_share') then return null; end if;
  select * into a from plc.application where org_id = p_org and id = p_app;
  if a.resume_id is null then return null; end if;
  select full_name into v_name from plc.student where id = a.student_id;
  if a.resume_kind = 'file' then
    select jsonb_build_object('kind', 'file', 'key', f.r2_key, 'title', f.title, 'name', v_name) into v from plc.resume_file f where f.id = a.resume_id and f.student_id = a.student_id;
  else
    select jsonb_build_object('kind', 'built', 'id', r.id, 'template', r.template_key, 'title', r.title, 'name', v_name) into v from plc.resume r where r.id = a.resume_id and r.student_id = a.student_id;
  end if;
  if v is not null then perform plc.log_access(p_org, 'download', 'resume:' || a.id, coalesce(v_name, 'Applicant') || ': resume'); end if;
  return v;
end $$;

-- A built resume as the recruiter may see it: the student's sections plus VERIFIED education from the record (no DOB, contact only if allowed).
create or replace function plc.r_resume_view(p_org uuid, p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.application; s plc.student; r plc.resume; v_contact boolean;
begin
  perform plc._rec_need(p_org);
  if not ('resume' = any (plc.recruiter_visible_fields(p_org))) or not plc._rec_can_see(p_org, p_app, 'resume_share') then raise exception 'Resume not available'; end if;
  select * into a from plc.application where org_id = p_org and id = p_app;
  select * into r from plc.resume where id = a.resume_id and student_id = a.student_id and a.resume_kind = 'built';
  if r.id is null then raise exception 'Resume not available'; end if;
  select * into s from plc.student where id = a.student_id;
  v_contact := plc._rec_can_see(p_org, p_app, 'contact_share');
  perform plc.log_access(p_org, 'view', 'resume:' || a.id, s.full_name || ': resume');
  return jsonb_build_object('template', r.template_key, 'title', r.title, 'data', r.data - 'photo',
    'student', jsonb_strip_nulls(jsonb_build_object('full_name', s.full_name, 'programme', s.programme, 'branch', s.branch, 'batch_year', s.batch_year, 'campus', s.campus,
       'cgpa', s.cgpa, 'tenth_pct', s.tenth_pct, 'twelfth_pct', s.twelfth_pct, 'diploma_pct', s.diploma_pct, 'ug_pct', s.ug_pct,
       'email', case when v_contact then s.email end, 'phone', case when v_contact then s.phone end)),
    'terms', coalesce((select jsonb_agg(jsonb_build_object('term', t.term, 'label', t.label, 'sgpa', t.sgpa) order by t.term) from plc.academic_term t where t.student_id = s.id), '[]'));
end $$;

-- Shortlist or reject consenting applicants of an opened drive of the recruiter's company.
create or replace function plc.r_shortlist(p_org uuid, p_apps bigint[], p_status text, p_reason text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform plc._rec_need(p_org);
  if p_status not in ('shortlisted', 'rejected') then raise exception 'Shortlist or reject only'; end if;
  if cardinality(coalesce(p_apps, '{}')) = 0 or cardinality(p_apps) > 2000 then raise exception 'Choose 1 to 2000 applicants'; end if;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the reason'; end if;
  if exists (select 1 from unnest(p_apps) x where not plc._rec_can_see(p_org, x, 'profile_share')) then raise exception 'Some applicants are not visible to you'; end if;
  if exists (select 1 from plc.application a where a.id = any (p_apps) and a.status in ('offered', 'joined')) then raise exception 'Some of these students already have an offer'; end if;
  update plc.application set status = p_status, status_reason = left(coalesce(nullif(btrim(p_reason), ''), 'By the recruiter'), 300), status_by = auth.uid(), status_at = now()
   where org_id = p_org and id = any (p_apps) and status in ('registered', 'shortlisted', 'rejected') and status <> p_status;
  get diagnostics v_n = row_count;
  perform plc._c_notify_app(x, 'application_status') from unnest(p_apps) x;
  return v_n;
end $$;

-- Recruiter posts a job: saved as 'pending' for the office to approve (never open directly).
create or replace function plc.r_post_job(p_org uuid, p_drive bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org); v_id bigint;
begin
  if not coalesce((select s.allow_jobs from plc.recruiter_setting s where s.org_id = p_org), true) then raise exception 'The institution does not take job posts from recruiters'; end if;
  if p_drive is not null and not plc._rec_drive_ok(p_org, p_drive) then raise exception 'Drive not found'; end if;
  if (select count(*) from plc.job j where j.org_id = p_org and j.company_id = v_co and j.status = 'pending') >= 20 then raise exception 'At most 20 jobs can wait for approval'; end if;
  insert into plc.job (org_id, company_id, drive_id, kind, title, location, work_mode, ctc_min, ctc_max, stipend, bond_months, joining_date, openings, description, status)
  values (p_org, v_co, p_drive, coalesce(nullif(p ->> 'kind', ''), 'job'), btrim(p ->> 'title'), nullif(btrim(p ->> 'location'), ''), coalesce(nullif(p ->> 'work_mode', ''), 'onsite'),
          nullif(p ->> 'ctc_min', '')::numeric, nullif(p ->> 'ctc_max', '')::numeric, nullif(p ->> 'stipend', '')::numeric, nullif(p ->> 'bond_months', '')::smallint,
          nullif(p ->> 'joining_date', '')::date, nullif(p ->> 'openings', '')::int, nullif(btrim(p ->> 'description'), ''), 'pending')
  returning id into v_id;
  perform plc.notify_office(p_org, 'job_pending', 'job:' || v_id);
  return v_id;
end $$;

-- Jobs of the recruiter's company (no eligibility internals, no other companies).
create or replace function plc.r_jobs(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'kind', j.kind, 'status', j.status, 'drive_id', j.drive_id, 'location', j.location,
           'work_mode', j.work_mode, 'ctc_min', j.ctc_min, 'ctc_max', j.ctc_max, 'stipend', j.stipend, 'openings', j.openings, 'created_at', j.created_at) order by j.id desc)
    from plc.job j where j.org_id = p_org and j.company_id = v_co and (j.drive_id is null or plc._rec_drive_ok(p_org, j.drive_id))), '[]');
end $$;

-- Rounds of an opened drive, with this company's slots (only for consenting applicants).
create or replace function plc.r_rounds(p_org uuid, p_drive bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform plc._rec_need(p_org);
  if not plc._rec_drive_ok(p_org, p_drive) then raise exception 'Drive not found'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'seq', r.seq, 'name', r.name, 'kind', r.kind, 'mode', r.mode, 'starts_at', r.starts_at, 'ends_at', r.ends_at,
           'venue', r.venue, 'meet_url', r.meet_url, 'status', r.status, 'elimination', r.elimination,
           'results', (select count(*) from plc.round_result rr where rr.round_id = r.id and plc._rec_can_see(p_org, rr.application_id, 'profile_share')),
           'slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'application_id', s.application_id, 'name', (select st.full_name from plc.application a join plc.student st on st.id = a.student_id where a.id = s.application_id),
                     'starts_at', s.starts_at, 'ends_at', s.ends_at, 'meet_url', s.meet_url, 'status', s.status, 'approved', s.approved, 'proposed_by', s.proposed_by) order by s.starts_at)
               from plc.slot s where s.round_id = r.id and s.status <> 'cancelled' and plc._rec_can_see(p_org, s.application_id, 'profile_share')), '[]')) order by r.seq)
    from plc.round r where r.drive_id = p_drive), '[]');
end $$;

-- Propose an interview time (office approves). Own https link optional.
create or replace function plc.r_propose_slot(p_org uuid, p_round bigint, p_app bigint, p_start timestamptz, p_minutes integer, p_url text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r plc.round; v_id bigint;
begin
  perform plc._rec_need(p_org);
  if not coalesce((select s.allow_slots from plc.recruiter_setting s where s.org_id = p_org), true) then raise exception 'The institution schedules interviews itself'; end if;
  select * into r from plc.round where org_id = p_org and id = p_round;
  if r.id is null or not plc._rec_drive_ok(p_org, r.drive_id) or r.status <> 'scheduled' then raise exception 'Round not found'; end if;
  if not plc._rec_can_see(p_org, p_app, 'profile_share') or not exists (select 1 from plc.application a join plc.job j on j.id = a.job_id where a.id = p_app and j.drive_id = r.drive_id) then
    raise exception 'Applicant not found'; end if;
  if p_start is null or p_start < now() or coalesce(p_minutes, 0) not between 5 and 480 then raise exception 'Choose a future time and 5 to 480 minutes'; end if;
  if p_url is not null and btrim(p_url) <> '' and btrim(p_url) !~ '^https://[^\s]+$' then raise exception 'The meeting link must start with https://'; end if;
  update plc.slot set status = 'cancelled' where round_id = p_round and application_id = p_app and status = 'scheduled' and not approved and proposed_by = 'recruiter';
  insert into plc.slot (org_id, round_id, application_id, starts_at, ends_at, meet_provider, meet_url, proposed_by, approved)
  values (p_org, p_round, p_app, p_start, p_start + make_interval(mins => p_minutes), case when nullif(btrim(p_url), '') is not null then 'own' end, nullif(btrim(p_url), ''), 'recruiter', false)
  returning id into v_id;
  perform plc.notify_office(p_org, 'slot_proposed', 'slot:' || v_id);
  return v_id;
exception when unique_violation then raise exception 'This applicant already has a time in this round; ask the office to move it';
end $$;

-- Post results for one round (consenting applicants only). rows: [{"application_id", "result", "score", "remark"}]. Advances like the office's sheet.
create or replace function plc.r_results(p_org uuid, p_round bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r plc.round; v_saved integer; v_bad jsonb; v_moved integer;
begin
  perform plc._rec_need(p_org);
  if not coalesce((select s.allow_results from plc.recruiter_setting s where s.org_id = p_org), true) then raise exception 'The institution records results itself'; end if;
  select * into r from plc.round where org_id = p_org and id = p_round;
  if r.id is null or not plc._rec_drive_ok(p_org, r.drive_id) or r.status = 'cancelled' then raise exception 'Round not found'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'Send up to 2000 rows'; end if;
  drop table if exists _rr;
  create temp table _rr on commit drop as
    select o::int ord, case when (x ->> 'application_id') ~ '^[0-9]{1,15}$' then (x ->> 'application_id')::bigint end app, lower(btrim(x ->> 'result')) result,
           case when btrim(coalesce(x ->> 'score', '')) ~ '^-?[0-9]{1,6}(\.[0-9]{1,2})?$' then (x ->> 'score')::numeric end score, left(nullif(btrim(x ->> 'remark'), ''), 300) remark
      from jsonb_array_elements(p_rows) with ordinality t(x, o);
  select coalesce(jsonb_agg(jsonb_build_object('row', ord, 'issue', why) order by ord), '[]') into v_bad from (
    select ord, case when result is null or result not in ('pass', 'fail', 'absent', 'hold') then 'Result must be pass, fail, absent or hold'
                     when app is null or not plc._rec_can_see(p_org, app, 'profile_share')
                       or not exists (select 1 from plc.application a join plc.job j on j.id = a.job_id where a.id = app and j.drive_id = r.drive_id and a.status in ('registered', 'shortlisted')) then 'Applicant not found in this round' end why
      from _rr) b where why is not null;
  insert into plc.round_result (org_id, round_id, application_id, result, score, remark)
  select p_org, p_round, app, result, score, remark from _rr
   where result in ('pass', 'fail', 'absent', 'hold') and app is not null and plc._rec_can_see(p_org, app, 'profile_share')
     and exists (select 1 from plc.application a join plc.job j on j.id = a.job_id where a.id = app and j.drive_id = r.drive_id and a.status in ('registered', 'shortlisted'))
  on conflict (round_id, application_id) do update set result = excluded.result, score = excluded.score, remark = excluded.remark, by_user = auth.uid(), at = now();
  get diagnostics v_saved = row_count;
  v_moved := plc._c_advance(p_round);
  return jsonb_build_object('saved', v_saved, 'advanced', v_moved, 'problems', v_bad);
end $$;

-- Funnel for the company's drives: registered, shortlisted, offered, joined, and per programme. Any count under 5 is shown as null
-- ("fewer than 5") so a recruiter cannot single out students; only consenting applicants are counted per programme.
create or replace function plc.r_stats(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org);
begin
  return jsonb_build_object('note', 'Counts under 5 are hidden.',
    'drives', coalesce((select jsonb_agg(jsonb_build_object('drive_id', d.id, 'title', coalesce(d.title, ''), 'starts_on', d.starts_on,
        'applied', plc._rec_cell((select count(*) from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = d.id and a.status <> 'withdrawn')),
        'shortlisted', plc._rec_cell((select count(*) from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = d.id and a.status in ('shortlisted', 'offered', 'joined'))),
        'offered', plc._rec_cell((select count(*) from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = d.id and a.status in ('offered', 'joined'))),
        'joined', plc._rec_cell((select count(*) from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = d.id and a.status = 'joined')),
        'by_programme', coalesce((select jsonb_agg(jsonb_build_object('programme', z.programme, 'applied', plc._rec_cell(z.n), 'shortlisted', plc._rec_cell(z.sl)) order by z.programme)
             from (select coalesce(s.programme, 'Not given') programme, count(*) n, count(*) filter (where a.status in ('shortlisted', 'offered', 'joined')) sl
                     from plc.application a join plc.job j on j.id = a.job_id join plc.student s on s.id = a.student_id
                    where j.drive_id = d.id and a.status <> 'withdrawn' and plc._consent_granted(a.student_id, d.id, 'profile_share') group by 1) z), '[]'))
        order by d.starts_on desc nulls last)
      from plc.drive d join plc.drive_share sh on sh.drive_id = d.id and sh.open where d.org_id = p_org and d.company_id = v_co and d.status <> 'cancelled'), '[]'));
end $$;
create or replace function plc._rec_cell(n bigint) returns bigint language sql immutable as $$ select case when n < 5 then null else n end $$;

-- Colleagues of the same company (names and roles only).
create or replace function plc.r_team(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'email', r.email, 'role', r.role, 'active', r.active, 'me', r.user_id = auth.uid()) order by r.name)
    from plc.recruiter_user r where r.org_id = p_org and r.company_id = v_co), '[]');
end $$;

-- ============================================================ 7. grants
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.oid not in (select oid from _e1_before) loop
    execute format('revoke all on function %s from public, anon', f.sig);
    -- row-policy helpers stay callable by authenticated; other internal helpers are service role only
    if f.proname like '\_%' and f.proname not in ('_rec_office', '_rec_cell') then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $g$;
-- my_recruiter keeps the 0400 grants (it existed before)
revoke all on function plc.my_recruiter(uuid) from public, anon;
grant execute on function plc.my_recruiter(uuid) to authenticated, service_role;
-- the invitation page calls recruiter_invite_peek with the service role before sign-in (anon has no access to schema plc)

notify pgrst, 'reload schema';
commit;
