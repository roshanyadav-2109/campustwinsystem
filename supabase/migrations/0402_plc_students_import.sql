-- Eternity Placement, package B (0402): student placement profiles with verified academic data, the import hook, record claim.
-- Needs 0400 (plc schema, role_grant, has_role, writable, audit trail with auto-attach, access log). Replaces A's stub plc.my_student. Idempotent.
--
-- 1. plc.student: one row per student per organisation (roll number unique). Marks, backlogs, programme and personal fields are
--    written only by the office (tpo_head / coordinator in scope), a faculty coordinator in scope (through change requests and
--    credential checks) or an import. There is no UPDATE/INSERT policy: every write goes through a function here.
--    plc.student_profile holds what the student owns (headline, about, links, skills, photo): the student writes it directly.
-- 2. plc.academic_term (SGPA per term), plc.credential (marksheets, certificates in private R2, verified by the office/faculty),
--    plc.change_request (a student asks to correct a verified field with a reason and proof; faculty/office decides).
-- 3. Scope: coordinator scope {"programmes":[..],"campuses":[..]} (empty = whole institution); faculty_coordinator scope
--    {"departments":[..],"programmes":[..]} (empty = nobody). tpo_head and the owner are unscoped. viewer sees no student rows
--    (reports only). plc._stu_scope_ok is the one check, used by the row policies and every function.
-- 4. Import: plc.import_students(org, source_product, rows) is the hook another product calls (service role or office);
--    plc.import_students_sheet(org, rows, apply) is the office spreadsheet with preview. Both run plc._stu_import_core:
--    set-based, at most 500 rows a call, idempotent, never overwrites a field in edited_by_student, reports rejects by row.
-- 5. Claim: the office issues a one-time code per student (only its hash is kept); a signed-in person whose proven login email is
--    the record's email types roll number + code (plc.claim_my_record) and the record is linked to the login. Throttled per login.
--    Logins made by password self-sign-up whose email is not proven are refused (suite C1).
-- 6. Files: private R2 keys placement/<org>/(cred|photo)/<student>/<name>; the key must belong to the row's org and student.
--    plc.file_purge is the delete-retry queue the app works through.
begin;

-- ============================================================ tables
create table if not exists plc.student (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  roll_number      text not null check (char_length(btrim(roll_number)) between 1 and 40),
  full_name        text not null check (char_length(btrim(full_name)) between 1 and 150),
  email            text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone            text check (phone is null or char_length(phone) <= 20),
  dob              date check (dob is null or dob between date '1940-01-01' and date '2015-12-31'),
  gender           text check (gender is null or gender in ('female', 'male', 'other', 'undisclosed')),  -- NIRF/NAAC reporting only, never a rule
  campus           text check (campus is null or char_length(campus) <= 80),
  department       text check (department is null or char_length(department) <= 120),
  programme        text check (programme is null or char_length(programme) <= 120),
  branch           text check (branch is null or char_length(branch) <= 120),
  batch_year       smallint check (batch_year is null or batch_year between 1990 and 2100),
  tenth_pct        numeric(5,2) check (tenth_pct is null or tenth_pct between 0 and 100),
  twelfth_pct      numeric(5,2) check (twelfth_pct is null or twelfth_pct between 0 and 100),
  diploma_pct      numeric(5,2) check (diploma_pct is null or diploma_pct between 0 and 100),
  ug_pct           numeric(5,2) check (ug_pct is null or ug_pct between 0 and 100),
  cgpa             numeric(4,2) check (cgpa is null or cgpa between 0 and 10),
  active_backlogs  smallint not null default 0 check (active_backlogs between 0 and 99),
  history_backlogs smallint not null default 0 check (history_backlogs between 0 and 99),
  gap_months       smallint not null default 0 check (gap_months between 0 and 240),
  status           text not null default 'active' check (status in ('active', 'placed', 'opted_out', 'debarred', 'graduated')),
  status_reason    text check (status_reason is null or char_length(status_reason) <= 300),
  status_by        uuid,
  status_at        timestamptz,
  verified_via     text check (verified_via is null or verified_via in ('institution_record', 'office', 'faculty')),
  verified_by      uuid,
  verified_at      timestamptz,
  source_product   text check (source_product is null or source_product ~ '^[a-z][a-z0-9_]{1,39}$'),
  source_ref       text check (source_ref is null or char_length(source_ref) <= 120),
  edited_by_student text[] not null default '{}',
  user_id          uuid references auth.users(id) on delete set null,
  linked_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (org_id, id)
);
create unique index if not exists plc_student_roll on plc.student (org_id, lower(btrim(roll_number)));
create unique index if not exists plc_student_email on plc.student (org_id, lower(email)) where email is not null;
create unique index if not exists plc_student_source on plc.student (org_id, source_product, source_ref) where source_ref is not null;
create unique index if not exists plc_student_user on plc.student (org_id, user_id) where user_id is not null;
create index if not exists plc_student_user_any on plc.student (user_id) where user_id is not null;
create index if not exists plc_student_list on plc.student (org_id, batch_year, programme, full_name);
create index if not exists plc_student_status on plc.student (org_id, status);

create table if not exists plc.student_profile (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  student_id  bigint primary key,
  headline    text check (headline is null or char_length(headline) <= 160),
  about       text check (about is null or char_length(about) <= 2000),
  linkedin    text check (linkedin is null or (char_length(linkedin) <= 200 and linkedin ~ '^https://')),
  github      text check (github is null or (char_length(github) <= 200 and github ~ '^https://')),
  portfolio   text check (portfolio is null or (char_length(portfolio) <= 200 and portfolio ~ '^https://')),
  skills      text[] not null default '{}' check (cardinality(skills) <= 40),
  languages   text[] not null default '{}' check (cardinality(languages) <= 12),
  preferred_locations text[] not null default '{}' check (cardinality(preferred_locations) <= 10),
  photo_key   text,
  updated_at  timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  check (photo_key is null or (photo_key ~ '^placement/[0-9a-f-]{36}/photo/[0-9]+/[A-Za-z0-9._-]{1,120}$'
         and photo_key like 'placement/' || org_id::text || '/photo/' || student_id::text || '/%'))
);

create table if not exists plc.academic_term (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  student_id bigint not null,
  term       smallint not null check (term between 1 and 14),
  label      text check (label is null or char_length(label) <= 40),
  sgpa       numeric(4,2) check (sgpa is null or sgpa between 0 and 10),
  credits    numeric(5,1) check (credits is null or credits between 0 and 100),
  backlogs   smallint not null default 0 check (backlogs between 0 and 30),
  updated_at timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  unique (student_id, term)
);
create index if not exists plc_term_org on plc.academic_term (org_id, student_id);

create table if not exists plc.credential (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  student_id  bigint not null,
  kind        text not null check (kind in ('marksheet_10', 'marksheet_12', 'diploma', 'semester_marksheet', 'degree', 'certificate', 'id_proof', 'other')),
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  issuer      text check (issuer is null or char_length(issuer) <= 120),
  issued_on   date,
  r2_key      text not null,
  mime        text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  bytes       integer not null check (bytes between 1 and 5242880),
  uploaded_by uuid default auth.uid(),
  by_office   boolean not null default false,
  status      text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  verified_by uuid,
  verified_at timestamptz,
  reason      text check (reason is null or char_length(reason) <= 300),
  created_at  timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  unique (org_id, id),
  check (r2_key ~ '^placement/[0-9a-f-]{36}/cred/[0-9]+/[A-Za-z0-9._-]{1,120}$'
         and r2_key like 'placement/' || org_id::text || '/cred/' || student_id::text || '/%')
);
create index if not exists plc_credential_student on plc.credential (org_id, student_id, created_at desc);
create index if not exists plc_credential_pending on plc.credential (org_id, created_at) where status = 'pending';
create unique index if not exists plc_credential_key on plc.credential (r2_key);

create table if not exists plc.change_request (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  student_id    bigint not null,
  field         text not null check (field in ('full_name', 'dob', 'gender', 'tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct', 'cgpa',
                                                'active_backlogs', 'history_backlogs', 'gap_months', 'branch', 'phone')),
  old_value     text check (old_value is null or char_length(old_value) <= 150),
  new_value     text not null check (char_length(new_value) between 1 and 150),
  reason        text not null check (char_length(btrim(reason)) between 3 and 500),
  credential_id bigint,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  created_at    timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  foreign key (org_id, credential_id) references plc.credential (org_id, id) on delete set null (credential_id)
);
create unique index if not exists plc_change_one_open on plc.change_request (student_id, field) where status = 'pending';
create index if not exists plc_change_pending on plc.change_request (org_id, created_at) where status = 'pending';
create index if not exists plc_change_student on plc.change_request (org_id, student_id, created_at desc);

create table if not exists plc.student_status_log (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  student_id  bigint not null,
  from_status text,
  to_status   text not null,
  reason      text check (reason is null or char_length(reason) <= 300),
  by_user     uuid default auth.uid(),
  at          timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create index if not exists plc_status_log_student on plc.student_status_log (org_id, student_id, at desc);

create table if not exists plc.claim_code (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  student_id bigint not null,
  code_hash  text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  issued_by  uuid default auth.uid(),
  issued_at  timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at    timestamptz,
  attempts   smallint not null default 0,
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create unique index if not exists plc_claim_open on plc.claim_code (student_id) where used_at is null;

-- Throttle for claims. org_id is the organisation of the matched record when there was one.
create table if not exists plc.claim_attempt (
  id      bigint generated always as identity primary key,
  org_id  uuid references core.organisation(id) on delete cascade,
  user_id uuid not null,
  ok      boolean not null default false,
  at      timestamptz not null default now()
);
create index if not exists plc_claim_attempt_user on plc.claim_attempt (user_id, at desc);

-- Per-organisation choices for students and resumes (package B).
create table if not exists plc.student_settings (
  org_id                   uuid primary key references core.organisation(id) on delete cascade,
  require_resume_approval  boolean not null default false,
  allow_photo              boolean not null default false,
  students_upload_documents boolean not null default true,
  updated_at               timestamptz not null default now()
);

create table if not exists plc.file_purge (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  storage_key text not null check (storage_key ~ '^placement/[0-9a-f-]{36}/(cred|photo|resume)/[0-9]+/[A-Za-z0-9._-]{1,120}$'),
  error       text,
  tries       integer not null default 0,
  next_try    timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  unique (org_id, storage_key)
);
create index if not exists plc_file_purge_due on plc.file_purge (org_id, next_try) where tries < 8;

-- ============================================================ helpers
create or replace function plc._stu_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists stu_touch on plc.student;
create trigger stu_touch before update on plc.student for each row execute function plc._stu_touch();
drop trigger if exists stu_touch on plc.student_profile;
create trigger stu_touch before update on plc.student_profile for each row execute function plc._stu_touch();
drop trigger if exists stu_touch on plc.student_settings;
create trigger stu_touch before update on plc.student_settings for each row execute function plc._stu_touch();

-- Unscoped office: owner or tpo_head.
create or replace function plc._stu_head(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.has_role(p_org, 'owner') or plc.has_role(p_org, 'tpo_head')
$$;

-- May the signed-in person (office) see or work on a student with these fields? See header (3).
create or replace function plc._stu_scope_ok(p_org uuid, p_campus text, p_department text, p_programme text) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc._stu_head(p_org)
    or (plc.has_role(p_org, 'coordinator') and exists (
          select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'coordinator'
            and (   (coalesce(jsonb_array_length(case when jsonb_typeof(g.scope -> 'programmes') = 'array' then g.scope -> 'programmes' end), 0) = 0
                     and coalesce(jsonb_array_length(case when jsonb_typeof(g.scope -> 'campuses') = 'array' then g.scope -> 'campuses' end), 0) = 0)
                 or (p_programme is not null and g.scope -> 'programmes' @> to_jsonb(p_programme))
                 or (p_campus is not null and g.scope -> 'campuses' @> to_jsonb(p_campus)))))
    or (plc.has_role(p_org, 'faculty_coordinator') and exists (
          select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'faculty_coordinator'
            and (   (p_department is not null and g.scope -> 'departments' @> to_jsonb(p_department))
                 or (p_programme is not null and g.scope -> 'programmes' @> to_jsonb(p_programme)))))
$$;

-- Office (not faculty) who may write student records in scope.
create or replace function plc._stu_office_ok(p_org uuid, p_campus text, p_department text, p_programme text) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc._stu_head(p_org)
    or (plc.has_role(p_org, 'coordinator') and exists (
          select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'coordinator'
            and (   (coalesce(jsonb_array_length(case when jsonb_typeof(g.scope -> 'programmes') = 'array' then g.scope -> 'programmes' end), 0) = 0
                     and coalesce(jsonb_array_length(case when jsonb_typeof(g.scope -> 'campuses') = 'array' then g.scope -> 'campuses' end), 0) = 0)
                 or (p_programme is not null and g.scope -> 'programmes' @> to_jsonb(p_programme))
                 or (p_campus is not null and g.scope -> 'campuses' @> to_jsonb(p_campus)))))
$$;

-- The signed-in person's own student record in this organisation (null when none, or the second step is still due).
create or replace function plc.my_student(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select s.id from plc.student s
  where s.org_id = p_org and s.user_id = auth.uid() and auth.uid() is not null and not app.second_step_pending()
  limit 1
$$;

-- Row check used by the policies of every student-owned table: own record, or office/faculty in scope.
create or replace function plc._stu_visible(p_org uuid, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.student s where s.id = p_student and s.org_id = p_org
                 and ((s.user_id = auth.uid() and not app.second_step_pending()) or plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)))
$$;

-- ============================================================ row security (reads; writes go through the functions below)
alter table plc.student enable row level security;
alter table plc.student_profile enable row level security;
alter table plc.academic_term enable row level security;
alter table plc.credential enable row level security;
alter table plc.change_request enable row level security;
alter table plc.student_status_log enable row level security;
alter table plc.claim_code enable row level security;
alter table plc.claim_attempt enable row level security;
alter table plc.student_settings enable row level security;
alter table plc.file_purge enable row level security;

drop policy if exists student_read on plc.student;
create policy student_read on plc.student for select to authenticated using (
  (user_id = auth.uid() and not app.second_step_pending()) or plc._stu_scope_ok(org_id, campus, department, programme));
drop policy if exists student_profile_read on plc.student_profile;
create policy student_profile_read on plc.student_profile for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists student_profile_own_ins on plc.student_profile;
create policy student_profile_own_ins on plc.student_profile for insert to authenticated with check (student_id = plc.my_student(org_id) and photo_key is null);
drop policy if exists student_profile_own_upd on plc.student_profile;
create policy student_profile_own_upd on plc.student_profile for update to authenticated
  using (student_id = plc.my_student(org_id)) with check (student_id = plc.my_student(org_id));
drop policy if exists academic_term_read on plc.academic_term;
create policy academic_term_read on plc.academic_term for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists credential_read on plc.credential;
create policy credential_read on plc.credential for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists change_request_read on plc.change_request;
create policy change_request_read on plc.change_request for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists status_log_read on plc.student_status_log;
create policy status_log_read on plc.student_status_log for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists student_settings_read on plc.student_settings;
create policy student_settings_read on plc.student_settings for select to authenticated
  using (plc.has_role(org_id, 'viewer') or plc.has_role(org_id, 'faculty_coordinator') or plc.has_role(org_id, 'coordinator') or plc._stu_head(org_id) or plc.my_student(org_id) is not null);
-- claim_code, claim_attempt, file_purge: no policies (functions only).

-- Student photo key may only be set through plc.set_my_photo; the owner of the row may not change it by hand.
create or replace function plc._stu_profile_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_setting('plc.stu_trusted', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and new.photo_key is distinct from old.photo_key then raise exception 'Use the photo upload to change the photo'; end if;
  if tg_op = 'UPDATE' and (new.org_id <> old.org_id or new.student_id <> old.student_id) then raise exception 'Not allowed'; end if;
  if not plc.writable(new.org_id) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  return new;
end $$;
drop trigger if exists stu_profile_guard on plc.student_profile;
create trigger stu_profile_guard before insert or update on plc.student_profile for each row execute function plc._stu_profile_guard();

-- ============================================================ office writes
-- Add or edit one student (office in scope). p_id null = new. Fields absent from p_data are left as they are; "" clears a field.
create or replace function plc.save_student(p_org uuid, p_id bigint, p_data jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s plc.student; v_id bigint; d jsonb := coalesce(p_data, '{}'::jsonb); k text;
  v_num text := '^\s*[0-9]{1,3}(\.[0-9]{1,2})?\s*$'; v_int text := '^\s*[0-9]{1,3}\s*$';
begin
  if jsonb_typeof(d) <> 'object' then raise exception 'Bad data'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  for k in select jsonb_object_keys(d) loop
    if k not in ('roll_number', 'full_name', 'email', 'phone', 'dob', 'gender', 'campus', 'department', 'programme', 'branch', 'batch_year',
                 'tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct', 'cgpa', 'active_backlogs', 'history_backlogs', 'gap_months') then
      raise exception 'Unknown field %', k;
    end if;
  end loop;
  -- check every number before casting so the person sees which field is wrong
  for k in select unnest(array['tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct', 'cgpa']) loop
    if coalesce(d ->> k, '') <> '' and (d ->> k) !~ v_num then raise exception '% must be a number', k; end if;
  end loop;
  for k in select unnest(array['active_backlogs', 'history_backlogs', 'gap_months', 'batch_year']) loop
    if coalesce(d ->> k, '') <> '' and (d ->> k) !~ '^\s*[0-9]{1,4}\s*$' then raise exception '% must be a whole number', k; end if;
  end loop;
  if coalesce(d ->> 'dob', '') <> '' and (d ->> 'dob') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Date of birth must be YYYY-MM-DD'; end if;

  if p_id is null then
    if not plc._stu_office_ok(p_org, nullif(btrim(d ->> 'campus'), ''), nullif(btrim(d ->> 'department'), ''), nullif(btrim(d ->> 'programme'), '')) then
      raise exception 'You may add students only within your scope';
    end if;
    insert into plc.student (org_id, roll_number, full_name, verified_via, verified_by, verified_at)
    values (p_org, btrim(d ->> 'roll_number'), btrim(d ->> 'full_name'), 'office', auth.uid(), now())
    returning id into v_id;
  else
    select * into s from plc.student where id = p_id and org_id = p_org for update;
    if not found or not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Student not found'; end if;
    v_id := p_id;
  end if;

  update plc.student t set
    roll_number = case when d ? 'roll_number' then btrim(d ->> 'roll_number') else t.roll_number end,
    full_name = case when d ? 'full_name' then btrim(d ->> 'full_name') else t.full_name end,
    email = case when d ? 'email' then nullif(lower(btrim(d ->> 'email')), '') else t.email end,
    phone = case when d ? 'phone' then nullif(btrim(d ->> 'phone'), '') else t.phone end,
    dob = case when d ? 'dob' then nullif(d ->> 'dob', '')::date else t.dob end,
    gender = case when d ? 'gender' then nullif(d ->> 'gender', '') else t.gender end,
    campus = case when d ? 'campus' then nullif(btrim(d ->> 'campus'), '') else t.campus end,
    department = case when d ? 'department' then nullif(btrim(d ->> 'department'), '') else t.department end,
    programme = case when d ? 'programme' then nullif(btrim(d ->> 'programme'), '') else t.programme end,
    branch = case when d ? 'branch' then nullif(btrim(d ->> 'branch'), '') else t.branch end,
    batch_year = case when d ? 'batch_year' then nullif(btrim(d ->> 'batch_year'), '')::smallint else t.batch_year end,
    tenth_pct = case when d ? 'tenth_pct' then nullif(btrim(d ->> 'tenth_pct'), '')::numeric else t.tenth_pct end,
    twelfth_pct = case when d ? 'twelfth_pct' then nullif(btrim(d ->> 'twelfth_pct'), '')::numeric else t.twelfth_pct end,
    diploma_pct = case when d ? 'diploma_pct' then nullif(btrim(d ->> 'diploma_pct'), '')::numeric else t.diploma_pct end,
    ug_pct = case when d ? 'ug_pct' then nullif(btrim(d ->> 'ug_pct'), '')::numeric else t.ug_pct end,
    cgpa = case when d ? 'cgpa' then nullif(btrim(d ->> 'cgpa'), '')::numeric else t.cgpa end,
    active_backlogs = case when d ? 'active_backlogs' then coalesce(nullif(btrim(d ->> 'active_backlogs'), '')::smallint, 0) else t.active_backlogs end,
    history_backlogs = case when d ? 'history_backlogs' then coalesce(nullif(btrim(d ->> 'history_backlogs'), '')::smallint, 0) else t.history_backlogs end,
    gap_months = case when d ? 'gap_months' then coalesce(nullif(btrim(d ->> 'gap_months'), '')::smallint, 0) else t.gap_months end,
    verified_via = case when p_id is null then t.verified_via else 'office' end,
    verified_by = auth.uid(), verified_at = now()
  where t.id = v_id
  returning * into s;
  -- the edited record must still be inside the person's scope (a coordinator cannot move a student out of it)
  if not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then raise exception 'That change would move the student outside your scope'; end if;
  return v_id;
exception
  when unique_violation then raise exception 'Another student already has this roll number or email';
end $$;

-- SGPA per term, replaced as a whole (office in scope). p_terms: [{"term":1,"label":"Sem 1","sgpa":8.1,"credits":22,"backlogs":0}, ...]
create or replace function plc.save_terms(p_org uuid, p_student bigint, p_terms jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare s plc.student; n int;
begin
  select * into s from plc.student where id = p_student and org_id = p_org;
  if not found or not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Student not found'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if jsonb_typeof(p_terms) <> 'array' or jsonb_array_length(p_terms) > 14 then raise exception 'Give up to 14 terms'; end if;
  if exists (select 1 from jsonb_array_elements(p_terms) x
             where coalesce(x ->> 'term', '') !~ '^[0-9]{1,2}$'
                or (coalesce(x ->> 'sgpa', '') <> '' and (x ->> 'sgpa') !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$')
                or (coalesce(x ->> 'credits', '') <> '' and (x ->> 'credits') !~ '^[0-9]{1,3}(\.[0-9])?$')
                or (coalesce(x ->> 'backlogs', '') <> '' and (x ->> 'backlogs') !~ '^[0-9]{1,2}$')) then
    raise exception 'Each term needs a number; SGPA, credits and backlogs must be numbers';
  end if;
  delete from plc.academic_term where student_id = p_student and org_id = p_org
    and term not in (select (x ->> 'term')::smallint from jsonb_array_elements(p_terms) x);
  insert into plc.academic_term (org_id, student_id, term, label, sgpa, credits, backlogs)
  select p_org, p_student, (x ->> 'term')::smallint, nullif(left(btrim(x ->> 'label'), 40), ''), nullif(x ->> 'sgpa', '')::numeric,
         nullif(x ->> 'credits', '')::numeric, coalesce(nullif(x ->> 'backlogs', '')::smallint, 0)
  from jsonb_array_elements(p_terms) x
  on conflict (student_id, term) do update set label = excluded.label, sgpa = excluded.sgpa, credits = excluded.credits, backlogs = excluded.backlogs, updated_at = now()
    where (plc.academic_term.label, plc.academic_term.sgpa, plc.academic_term.credits, plc.academic_term.backlogs)
          is distinct from (excluded.label, excluded.sgpa, excluded.credits, excluded.backlogs);
  get diagnostics n = row_count;
  return n;
end $$;

-- Placed / opted out / debarred / graduated / active, always with a reason (except back to active) and logged.
create or replace function plc.set_student_status(p_org uuid, p_student bigint, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s plc.student; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_status not in ('active', 'placed', 'opted_out', 'debarred', 'graduated') then raise exception 'Unknown status'; end if;
  select * into s from plc.student where id = p_student and org_id = p_org for update;
  if not found or not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Student not found'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if p_status = 'debarred' and not plc._stu_head(p_org) then raise exception 'Only the placement head can debar a student'; end if;
  if p_status <> 'active' and char_length(coalesce(v_reason, '')) < 3 then raise exception 'Give a reason'; end if;
  if s.status = p_status then return; end if;
  update plc.student set status = p_status, status_reason = left(v_reason, 300), status_by = auth.uid(), status_at = now() where id = p_student;
  insert into plc.student_status_log (org_id, student_id, from_status, to_status, reason) values (p_org, p_student, s.status, p_status, left(v_reason, 300));
  perform plc.notify(p_org, s.user_id, 'student_status', 'student:' || p_student);
end $$;

-- Remove a student record (placement head only). Later packages' rows that point at the student stop this with an error.
create or replace function plc.delete_student(p_org uuid, p_student bigint) returns text[]
language plpgsql security definer set search_path = '' as $$
declare v_keys text[];
begin
  if not plc._stu_head(p_org) then raise exception 'Only the placement head can remove a student'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  select array_agg(k) into v_keys from (
    select c.r2_key k from plc.credential c where c.student_id = p_student and c.org_id = p_org
    union all select p.photo_key from plc.student_profile p where p.student_id = p_student and p.org_id = p_org and p.photo_key is not null) z;
  if to_regclass('plc.resume_file') is not null then
    execute 'select coalesce($1, ''{}'') || coalesce((select array_agg(r2_key) from plc.resume_file where student_id = $2 and org_id = $3), ''{}'')'
      into v_keys using v_keys, p_student, p_org;
  end if;
  delete from plc.student where id = p_student and org_id = p_org;
  if not found then raise exception 'Student not found'; end if;
  return coalesce(v_keys, '{}');
exception
  when foreign_key_violation then raise exception 'This student has applications or offers; mark them graduated or opted out instead';
end $$;

-- Office view of one student's contact details: logged.
create or replace function plc.reveal_student_contact(p_org uuid, p_student bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s plc.student;
begin
  select * into s from plc.student where id = p_student and org_id = p_org;
  if not found or not plc._stu_scope_ok(p_org, s.campus, s.department, s.programme) then return null; end if;
  perform plc.log_access(p_org, 'reveal_contact', 'student:' || p_student, s.full_name);
  return jsonb_build_object('email', s.email, 'phone', s.phone, 'dob', s.dob);
end $$;

-- ============================================================ credentials (documents)
create or replace function plc._stu_cred_limit() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from plc.credential c where c.student_id = new.student_id) >= 30 then raise exception 'A student can keep up to 30 documents'; end if;
  return new;
end $$;
drop trigger if exists stu_cred_limit on plc.credential;
create trigger stu_cred_limit before insert on plc.credential for each row execute function plc._stu_cred_limit();

-- A student adds a document for themselves, or the office adds one for a student in scope (then it is verified at once).
create or replace function plc.add_credential(p_org uuid, p_student bigint, p_kind text, p_title text, p_issuer text, p_issued_on date,
                                              p_key text, p_mime text, p_bytes integer) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s plc.student; v_office boolean; v_id bigint;
begin
  select * into s from plc.student where id = p_student and org_id = p_org;
  if not found then raise exception 'Student not found'; end if;
  v_office := plc._stu_scope_ok(p_org, s.campus, s.department, s.programme);
  if not v_office and plc.my_student(p_org) is distinct from p_student then raise exception 'Student not found'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if not v_office and not coalesce((select ss.students_upload_documents from plc.student_settings ss where ss.org_id = p_org), true) then
    raise exception 'The placement office adds documents for you';
  end if;
  insert into plc.credential (org_id, student_id, kind, title, issuer, issued_on, r2_key, mime, bytes, by_office, status, verified_by, verified_at)
  values (p_org, p_student, p_kind, btrim(p_title), nullif(btrim(p_issuer), ''), p_issued_on, p_key, p_mime, p_bytes, v_office,
          case when v_office then 'verified' else 'pending' end, case when v_office then auth.uid() end, case when v_office then now() end)
  returning id into v_id;
  return v_id;
end $$;

create or replace function plc.review_credential(p_org uuid, p_credential bigint, p_decision text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c plc.credential; s plc.student;
begin
  if p_decision not in ('verified', 'rejected') then raise exception 'Choose verified or rejected'; end if;
  select * into c from plc.credential where id = p_credential and org_id = p_org for update;
  if not found then raise exception 'Document not found'; end if;
  select * into s from plc.student where id = c.student_id;
  if not plc._stu_scope_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Document not found'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if p_decision = 'rejected' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update plc.credential set status = p_decision, verified_by = auth.uid(), verified_at = now(), reason = left(nullif(btrim(p_reason), ''), 300) where id = p_credential;
  perform plc.notify(p_org, s.user_id, 'credential_' || p_decision, 'credential:' || p_credential);
end $$;

-- Returns the storage key so the app can remove the file (the row goes now; the file is removed or queued by the app).
create or replace function plc.delete_credential(p_org uuid, p_credential bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare c plc.credential; s plc.student;
begin
  select * into c from plc.credential where id = p_credential and org_id = p_org for update;
  if not found then return null; end if;
  select * into s from plc.student where id = c.student_id;
  if not (plc._stu_office_ok(p_org, s.campus, s.department, s.programme)
          or (plc.my_student(p_org) = c.student_id and c.status <> 'verified')) then raise exception 'You cannot remove this document'; end if;
  if exists (select 1 from plc.change_request r where r.credential_id = c.id and r.status = 'pending') then raise exception 'This document is proof for a pending request'; end if;
  delete from plc.credential where id = p_credential;
  return c.r2_key;
end $$;

-- The storage key of a document when the person may see it (own, or office/faculty in scope: logged).
create or replace function plc.credential_key(p_org uuid, p_credential bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare c plc.credential; s plc.student;
begin
  select * into c from plc.credential where id = p_credential and org_id = p_org;
  if not found then return null; end if;
  select * into s from plc.student where id = c.student_id;
  if s.user_id = auth.uid() and not app.second_step_pending() then return c.r2_key; end if;
  if not plc._stu_scope_ok(p_org, s.campus, s.department, s.programme) then return null; end if;
  perform plc.log_access(p_org, 'download', 'credential:' || c.id, s.full_name || ': ' || c.title);
  return c.r2_key;
end $$;

-- ============================================================ change requests
create or replace function plc._stu_field_value(s plc.student, p_field text) returns text
language sql immutable set search_path = '' as $$
  select case p_field
    when 'full_name' then s.full_name when 'dob' then s.dob::text when 'gender' then s.gender when 'tenth_pct' then s.tenth_pct::text
    when 'twelfth_pct' then s.twelfth_pct::text when 'diploma_pct' then s.diploma_pct::text when 'ug_pct' then s.ug_pct::text
    when 'cgpa' then s.cgpa::text when 'active_backlogs' then s.active_backlogs::text when 'history_backlogs' then s.history_backlogs::text
    when 'gap_months' then s.gap_months::text when 'branch' then s.branch when 'phone' then s.phone end
$$;

-- Checks a proposed value the same way the table does; raises with a plain message.
create or replace function plc._stu_check_value(p_field text, p_value text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if v = '' then raise exception 'Give the corrected value'; end if;
  if p_field in ('tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct') and (v !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or v::numeric > 100) then raise exception 'Give a percentage between 0 and 100'; end if;
  if p_field = 'cgpa' and (v !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$' or v::numeric > 10) then raise exception 'Give a CGPA between 0 and 10'; end if;
  if p_field in ('active_backlogs', 'history_backlogs') and v !~ '^[0-9]{1,2}$' then raise exception 'Give a whole number'; end if;
  if p_field = 'gap_months' and (v !~ '^[0-9]{1,3}$' or v::int > 240) then raise exception 'Give the gap in months'; end if;
  if p_field = 'dob' and v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Give the date as YYYY-MM-DD'; end if;
  if p_field = 'dob' then perform v::date; end if;
  if p_field = 'gender' and v not in ('female', 'male', 'other', 'undisclosed') then raise exception 'Choose female, male, other or undisclosed'; end if;
  if p_field = 'phone' and (char_length(v) > 20 or v !~ '^[0-9+() -]{6,20}$') then raise exception 'Give a phone number'; end if;
  if p_field in ('full_name', 'branch') and char_length(v) > 150 then raise exception 'Too long'; end if;
  return v;
end $$;

-- The student asks to correct a verified field. Marks need a proof document they uploaded (or one on file).
create or replace function plc.request_change(p_org uuid, p_field text, p_value text, p_reason text, p_credential bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s plc.student; v text; v_id bigint;
begin
  select * into s from plc.student where id = plc.my_student(p_org);
  if not found then raise exception 'Your student record is not linked to this login'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if p_field not in ('full_name', 'dob', 'gender', 'tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct', 'cgpa', 'active_backlogs', 'history_backlogs', 'gap_months', 'branch', 'phone') then
    raise exception 'This field cannot be changed by request';
  end if;
  v := plc._stu_check_value(p_field, p_value);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the value is wrong'; end if;
  if p_field in ('tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct', 'cgpa', 'active_backlogs', 'history_backlogs', 'dob') and p_credential is null then
    raise exception 'Attach a document that shows the correct value';
  end if;
  if p_credential is not null and not exists (select 1 from plc.credential c where c.id = p_credential and c.student_id = s.id and c.org_id = p_org) then
    raise exception 'Document not found';
  end if;
  if (select count(*) from plc.change_request r where r.student_id = s.id and r.status = 'pending') >= 10 then raise exception 'You have 10 requests waiting already'; end if;
  insert into plc.change_request (org_id, student_id, field, old_value, new_value, reason, credential_id)
  values (p_org, s.id, p_field, left(plc._stu_field_value(s, p_field), 150), v, btrim(p_reason), p_credential)
  returning id into v_id;
  return v_id;
exception
  when unique_violation then raise exception 'You already asked to change this field; wait for the answer or withdraw it';
end $$;

create or replace function plc.withdraw_change(p_org uuid, p_request bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update plc.change_request set status = 'withdrawn', decided_at = now()
  where id = p_request and org_id = p_org and status = 'pending' and student_id = plc.my_student(p_org);
  if not found then raise exception 'Request not found'; end if;
end $$;

-- Faculty coordinator / coordinator / head in scope decides. Approving writes the value, marks it verified by faculty or office,
-- and adds the field to edited_by_student so a later import does not undo the correction.
create or replace function plc.decide_change(p_org uuid, p_request bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r plc.change_request; s plc.student; v text; v_via text;
begin
  select * into r from plc.change_request where id = p_request and org_id = p_org and status = 'pending' for update;
  if not found then raise exception 'Request not found'; end if;
  select * into s from plc.student where id = r.student_id for update;
  if not plc._stu_scope_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Request not found'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if s.user_id = auth.uid() then raise exception 'You cannot decide your own request'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Give a reason for declining'; end if;
  if p_approve then
    v := plc._stu_check_value(r.field, r.new_value);
    v_via := case when plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then 'office' else 'faculty' end;
    execute format('update plc.student set %I = $1::%s, verified_via = $2, verified_by = auth.uid(), verified_at = now(),
                    edited_by_student = case when $3 = any (edited_by_student) then edited_by_student else edited_by_student || $3 end where id = $4',
                   r.field, case when r.field in ('tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct', 'cgpa') then 'numeric'
                                 when r.field in ('active_backlogs', 'history_backlogs', 'gap_months') then 'smallint'
                                 when r.field = 'dob' then 'date' else 'text' end)
      using v, v_via, r.field, s.id;
    if r.credential_id is not null then
      update plc.credential set status = 'verified', verified_by = auth.uid(), verified_at = now() where id = r.credential_id and status = 'pending';
    end if;
  end if;
  update plc.change_request set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = left(nullif(btrim(p_note), ''), 300) where id = p_request;
  perform plc.notify(p_org, s.user_id, case when p_approve then 'change_approved' else 'change_rejected' end, 'change_request:' || p_request);
end $$;

-- What waits for the signed-in office/faculty person: change requests and documents to check, in their scope (newest last).
create or replace function plc.student_review_queue(p_org uuid, p_limit int default 100)
returns table (kind text, id bigint, student_id bigint, student_name text, roll_number text, programme text, field text, old_value text,
               new_value text, reason text, credential_id bigint, title text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from (
    select 'change'::text, r.id, s.id, s.full_name, s.roll_number, s.programme, r.field, r.old_value, r.new_value, r.reason, r.credential_id,
           c.title, r.created_at
    from plc.change_request r join plc.student s on s.id = r.student_id left join plc.credential c on c.id = r.credential_id
    where r.org_id = p_org and r.status = 'pending' and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
    union all
    select 'document', c.id, s.id, s.full_name, s.roll_number, s.programme, c.kind, null, null, null, c.id, c.title, c.created_at
    from plc.credential c join plc.student s on s.id = c.student_id
    where c.org_id = p_org and c.status = 'pending' and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
      and not exists (select 1 from plc.change_request r where r.credential_id = c.id and r.status = 'pending')
  ) q order by 13 limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;

-- ============================================================ student-owned profile
create or replace function plc.update_my_phone(p_org uuid, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := plc.my_student(p_org); v text;
begin
  if v_id is null then raise exception 'Your student record is not linked to this login'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  v := plc._stu_check_value('phone', p_phone);
  update plc.student set phone = v, edited_by_student = case when 'phone' = any (edited_by_student) then edited_by_student else edited_by_student || 'phone'::text end
  where id = v_id;
end $$;

create or replace function plc.set_my_photo(p_org uuid, p_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := plc.my_student(p_org); v_old text;
begin
  if v_id is null then raise exception 'Your student record is not linked to this login'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if p_key is not null and not coalesce((select ss.allow_photo from plc.student_settings ss where ss.org_id = p_org), false) then
    raise exception 'Photos are turned off by the placement office';
  end if;
  select photo_key into v_old from plc.student_profile where student_id = v_id;
  perform set_config('plc.stu_trusted', 'on', true);
  insert into plc.student_profile (org_id, student_id, photo_key) values (p_org, v_id, p_key)
  on conflict (student_id) do update set photo_key = excluded.photo_key;
  perform set_config('plc.stu_trusted', 'off', true);
  return v_old;
end $$;

-- The photo's storage key for the signed-in person (own photo, or office/faculty in scope).
create or replace function plc.photo_key(p_org uuid, p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select p.photo_key from plc.student_profile p where p.student_id = p_student and p.org_id = p_org and plc._stu_visible(p_org, p_student)
$$;

create or replace function plc.save_student_settings(p_org uuid, p_require_resume_approval boolean, p_allow_photo boolean, p_students_upload boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc._stu_head(p_org) then raise exception 'Only the placement head can change these settings'; end if;
  insert into plc.student_settings (org_id, require_resume_approval, allow_photo, students_upload_documents)
  values (p_org, coalesce(p_require_resume_approval, false), coalesce(p_allow_photo, false), coalesce(p_students_upload, true))
  on conflict (org_id) do update set require_resume_approval = excluded.require_resume_approval, allow_photo = excluded.allow_photo,
    students_upload_documents = excluded.students_upload_documents;
end $$;

-- ============================================================ list for the office (paged, filtered, set-based)
create or replace function plc.student_list(p_org uuid, p_q text default null, p_programme text default null, p_batch int default null,
                                            p_status text default null, p_campus text default null, p_limit int default 50, p_offset int default 0)
returns table (id bigint, roll_number text, full_name text, programme text, branch text, batch_year smallint, campus text, department text,
               cgpa numeric, active_backlogs smallint, status text, verified_via text, linked boolean, pending_requests int, total bigint)
language sql stable security definer set search_path = '' as $$
  with f as (
    select s.* from plc.student s
    where s.org_id = p_org and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
      and (p_programme is null or s.programme = p_programme) and (p_batch is null or s.batch_year = p_batch)
      and (p_status is null or s.status = p_status) and (p_campus is null or s.campus = p_campus)
      and (coalesce(btrim(p_q), '') = '' or s.full_name ilike '%' || btrim(p_q) || '%' or s.roll_number ilike btrim(p_q) || '%'
           or lower(s.email) = lower(btrim(p_q))))
  select f.id, f.roll_number, f.full_name, f.programme, f.branch, f.batch_year, f.campus, f.department, f.cgpa, f.active_backlogs, f.status,
         f.verified_via, f.user_id is not null,
         (select count(*)::int from plc.change_request r where r.student_id = f.id and r.status = 'pending'),
         count(*) over ()
  from f order by f.batch_year desc nulls last, f.programme, f.full_name
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Filter choices for the list (distinct programmes, batches, campuses in the person's scope).
create or replace function plc.student_facets(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with f as (select s.programme, s.batch_year, s.campus, s.department from plc.student s
             where s.org_id = p_org and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme))
  select jsonb_build_object(
    'programmes', coalesce((select jsonb_agg(x order by x) from (select distinct programme x from f where programme is not null) a), '[]'),
    'batches', coalesce((select jsonb_agg(x order by x desc) from (select distinct batch_year x from f where batch_year is not null) b), '[]'),
    'campuses', coalesce((select jsonb_agg(x order by x) from (select distinct campus x from f where campus is not null) c), '[]'),
    'departments', coalesce((select jsonb_agg(x order by x) from (select distinct department x from f where department is not null) d), '[]'))
$$;

-- ============================================================ import (set-based, 500 rows a call)
create or replace function plc._stu_try_date(p text) returns date language plpgsql immutable set search_path = '' as $$
begin
  return p::date;
exception when others then return null;
end $$;

create or replace function plc._stu_import_core(p_org uuid, p_product text, p_rows jsonb, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_ins int := 0; v_upd int := 0; v_match int; v_err jsonb; v_errc int; v_ids jsonb; v_trusted boolean := coalesce(auth.role(), '') = 'service_role';
  v_num text := '^[0-9]{1,3}(\.[0-9]{1,2})?$';
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Rows must be a list'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n = 0 then raise exception 'There are no rows to import'; end if;
  if v_n > 500 then raise exception 'Import at most 500 rows at a time'; end if;
  drop table if exists pg_temp._plc_imp;
  create temp table _plc_imp on commit drop as
  select o.ord::int ord,
         nullif(left(btrim(x ->> 'roll_number'), 41), '') roll_number, nullif(left(btrim(x ->> 'full_name'), 151), '') full_name,
         nullif(lower(btrim(x ->> 'email')), '') email, nullif(btrim(x ->> 'phone'), '') phone, nullif(btrim(x ->> 'dob'), '') raw_dob,
         nullif(lower(btrim(x ->> 'gender')), '') gender, nullif(left(btrim(x ->> 'campus'), 81), '') campus,
         nullif(left(btrim(x ->> 'department'), 121), '') department, nullif(left(btrim(x ->> 'programme'), 121), '') programme,
         nullif(left(btrim(x ->> 'branch'), 121), '') branch, nullif(btrim(x ->> 'batch_year'), '') raw_batch,
         nullif(btrim(x ->> 'tenth_pct'), '') raw_10, nullif(btrim(x ->> 'twelfth_pct'), '') raw_12, nullif(btrim(x ->> 'diploma_pct'), '') raw_dip,
         nullif(btrim(x ->> 'ug_pct'), '') raw_ug, nullif(btrim(x ->> 'cgpa'), '') raw_cgpa, nullif(btrim(x ->> 'active_backlogs'), '') raw_ab,
         nullif(btrim(x ->> 'history_backlogs'), '') raw_hb, nullif(btrim(x ->> 'gap_months'), '') raw_gap,
         nullif(left(btrim(x ->> 'source_ref'), 121), '') source_ref,
         null::date dob, null::smallint batch_year, null::numeric tenth_pct, null::numeric twelfth_pct, null::numeric diploma_pct, null::numeric ug_pct,
         null::numeric cgpa, null::smallint active_backlogs, null::smallint history_backlogs, null::smallint gap_months,
         null::bigint sid, null::text err, null::text action
  from jsonb_array_elements(p_rows) with ordinality o(x, ord);

  update _plc_imp set err = case
      when full_name is null then 'no name'
      when roll_number is null then 'no roll number'
      when char_length(roll_number) > 40 then 'roll number too long'
      when char_length(full_name) > 150 then 'name too long'
      when email is not null and email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'email does not look right'
      when phone is not null and char_length(phone) > 20 then 'phone too long'
      when raw_dob is not null and raw_dob !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then 'date of birth must be YYYY-MM-DD'
      when gender is not null and gender not in ('female', 'male', 'other', 'undisclosed') then 'gender must be female, male, other or undisclosed'
      when raw_batch is not null and (raw_batch !~ '^[0-9]{4}$' or raw_batch::int not between 1990 and 2100) then 'batch must be a year like 2026'
      when raw_10 is not null and (raw_10 !~ v_num or raw_10::numeric > 100) then '10th % must be 0 to 100'
      when raw_12 is not null and (raw_12 !~ v_num or raw_12::numeric > 100) then '12th % must be 0 to 100'
      when raw_dip is not null and (raw_dip !~ v_num or raw_dip::numeric > 100) then 'diploma % must be 0 to 100'
      when raw_ug is not null and (raw_ug !~ v_num or raw_ug::numeric > 100) then 'graduation % must be 0 to 100'
      when raw_cgpa is not null and (raw_cgpa !~ v_num or raw_cgpa::numeric > 10) then 'CGPA must be 0 to 10'
      when raw_ab is not null and raw_ab !~ '^[0-9]{1,2}$' then 'active backlogs must be a whole number'
      when raw_hb is not null and raw_hb !~ '^[0-9]{1,2}$' then 'backlog history must be a whole number'
      when raw_gap is not null and (raw_gap !~ '^[0-9]{1,3}$' or raw_gap::int > 240) then 'gap must be months, up to 240'
      when p_product is not null and source_ref is null then 'missing source_ref'
      when source_ref is not null and char_length(source_ref) > 120 then 'source_ref too long' end
  where true;
  -- dates that look right but are not real dates
  update _plc_imp set err = 'date of birth is not a real date' where err is null and raw_dob is not null
    and coalesce(plc._stu_try_date(raw_dob) between date '1940-01-01' and date '2015-12-31', false) is false;
  update _plc_imp set dob = raw_dob::date, batch_year = raw_batch::smallint, tenth_pct = raw_10::numeric, twelfth_pct = raw_12::numeric,
         diploma_pct = raw_dip::numeric, ug_pct = raw_ug::numeric, cgpa = raw_cgpa::numeric, active_backlogs = raw_ab::smallint,
         history_backlogs = raw_hb::smallint, gap_months = raw_gap::smallint
  where err is null;
  update _plc_imp i set err = 'repeated in this file' where i.err is null and exists (
    select 1 from _plc_imp j where j.err is null and j.ord < i.ord
      and (lower(j.roll_number) = lower(i.roll_number) or (i.email is not null and j.email = i.email)
           or (p_product is not null and j.source_ref = i.source_ref)));
  -- match: by (product, source_ref), then by roll number
  update _plc_imp i set sid = coalesce(
      case when p_product is not null then (select s.id from plc.student s where s.org_id = p_org and s.source_product = p_product and s.source_ref = i.source_ref) end,
      (select s.id from plc.student s where s.org_id = p_org and lower(btrim(s.roll_number)) = lower(i.roll_number)))
  where i.err is null;
  update _plc_imp i set err = 'roll number belongs to a record from another source' where i.err is null and p_product is not null and i.sid is not null
    and exists (select 1 from plc.student s where s.id = i.sid and s.source_ref is not null and (s.source_product is distinct from p_product or s.source_ref <> i.source_ref));
  update _plc_imp i set err = 'roll number already used by another record' where i.err is null and i.sid is not null
    and exists (select 1 from plc.student s where s.org_id = p_org and lower(btrim(s.roll_number)) = lower(i.roll_number) and s.id <> i.sid);
  update _plc_imp i set err = 'email already belongs to another student' where i.err is null and i.email is not null
    and exists (select 1 from plc.student s where s.org_id = p_org and lower(s.email) = i.email and s.id is distinct from i.sid);
  -- scope (an office person importing; the service role is unscoped)
  if not v_trusted then
    update _plc_imp i set err = 'outside your scope' where i.err is null and (
      not plc._stu_office_ok(p_org, i.campus, i.department, i.programme)
      or (i.sid is not null and not exists (select 1 from plc.student s where s.id = i.sid and plc._stu_office_ok(p_org, s.campus, s.department, s.programme))));
  end if;
  update _plc_imp set action = case when err is not null then 'error' when sid is null then 'insert' else 'update' end where true;
  select count(*) filter (where action = 'insert'), count(*) filter (where action = 'update') into v_ins, v_match from _plc_imp;
  select coalesce(jsonb_agg(jsonb_build_object('row', ord, 'reason', err) order by ord), '[]'), count(*) into v_err, v_errc
    from (select ord, err from _plc_imp where action = 'error' order by ord limit 50) z;
  select count(*) into v_errc from _plc_imp where action = 'error';
  if not p_apply then
    return jsonb_build_object('preview', true, 'inserted', v_ins, 'would_update', v_match, 'error_count', v_errc, 'errors', v_err);
  end if;

  perform set_config('plc.quiet', 'on', true);
  -- a value present in the row replaces the record's value unless the student corrected that field (edited_by_student)
  with u as (
    update plc.student s set
      full_name = case when i.full_name is not null and not 'full_name' = any (s.edited_by_student) then i.full_name else s.full_name end,
      roll_number = coalesce(i.roll_number, s.roll_number),
      email = coalesce(i.email, s.email),
      phone = case when i.phone is not null and not 'phone' = any (s.edited_by_student) then i.phone else s.phone end,
      dob = case when i.dob is not null and not 'dob' = any (s.edited_by_student) then i.dob else s.dob end,
      gender = case when i.gender is not null and not 'gender' = any (s.edited_by_student) then i.gender else s.gender end,
      campus = coalesce(i.campus, s.campus), department = coalesce(i.department, s.department), programme = coalesce(i.programme, s.programme),
      branch = case when i.branch is not null and not 'branch' = any (s.edited_by_student) then i.branch else s.branch end,
      batch_year = coalesce(i.batch_year, s.batch_year),
      tenth_pct = case when i.tenth_pct is not null and not 'tenth_pct' = any (s.edited_by_student) then i.tenth_pct else s.tenth_pct end,
      twelfth_pct = case when i.twelfth_pct is not null and not 'twelfth_pct' = any (s.edited_by_student) then i.twelfth_pct else s.twelfth_pct end,
      diploma_pct = case when i.diploma_pct is not null and not 'diploma_pct' = any (s.edited_by_student) then i.diploma_pct else s.diploma_pct end,
      ug_pct = case when i.ug_pct is not null and not 'ug_pct' = any (s.edited_by_student) then i.ug_pct else s.ug_pct end,
      cgpa = case when i.cgpa is not null and not 'cgpa' = any (s.edited_by_student) then i.cgpa else s.cgpa end,
      active_backlogs = case when i.active_backlogs is not null and not 'active_backlogs' = any (s.edited_by_student) then i.active_backlogs else s.active_backlogs end,
      history_backlogs = case when i.history_backlogs is not null and not 'history_backlogs' = any (s.edited_by_student) then i.history_backlogs else s.history_backlogs end,
      gap_months = case when i.gap_months is not null and not 'gap_months' = any (s.edited_by_student) then i.gap_months else s.gap_months end,
      source_product = case when s.source_ref is null and p_product is not null then p_product else s.source_product end,
      source_ref = case when s.source_ref is null and p_product is not null then i.source_ref else s.source_ref end,
      verified_via = case when p_product is not null then 'institution_record' else coalesce(s.verified_via, 'office') end,
      verified_at = now(), verified_by = auth.uid()
    from _plc_imp i
    where i.sid = s.id and i.action = 'update'
      and (s.full_name, s.roll_number, s.email, s.phone, s.dob, s.gender, s.campus, s.department, s.programme, s.branch, s.batch_year, s.tenth_pct,
           s.twelfth_pct, s.diploma_pct, s.ug_pct, s.cgpa, s.active_backlogs, s.history_backlogs, s.gap_months, s.source_product, s.source_ref)
          is distinct from (
           case when i.full_name is not null and not 'full_name' = any (s.edited_by_student) then i.full_name else s.full_name end,
           coalesce(i.roll_number, s.roll_number), coalesce(i.email, s.email),
           case when i.phone is not null and not 'phone' = any (s.edited_by_student) then i.phone else s.phone end,
           case when i.dob is not null and not 'dob' = any (s.edited_by_student) then i.dob else s.dob end,
           case when i.gender is not null and not 'gender' = any (s.edited_by_student) then i.gender else s.gender end,
           coalesce(i.campus, s.campus), coalesce(i.department, s.department), coalesce(i.programme, s.programme),
           case when i.branch is not null and not 'branch' = any (s.edited_by_student) then i.branch else s.branch end,
           coalesce(i.batch_year, s.batch_year),
           case when i.tenth_pct is not null and not 'tenth_pct' = any (s.edited_by_student) then i.tenth_pct else s.tenth_pct end,
           case when i.twelfth_pct is not null and not 'twelfth_pct' = any (s.edited_by_student) then i.twelfth_pct else s.twelfth_pct end,
           case when i.diploma_pct is not null and not 'diploma_pct' = any (s.edited_by_student) then i.diploma_pct else s.diploma_pct end,
           case when i.ug_pct is not null and not 'ug_pct' = any (s.edited_by_student) then i.ug_pct else s.ug_pct end,
           case when i.cgpa is not null and not 'cgpa' = any (s.edited_by_student) then i.cgpa else s.cgpa end,
           case when i.active_backlogs is not null and not 'active_backlogs' = any (s.edited_by_student) then i.active_backlogs else s.active_backlogs end,
           case when i.history_backlogs is not null and not 'history_backlogs' = any (s.edited_by_student) then i.history_backlogs else s.history_backlogs end,
           case when i.gap_months is not null and not 'gap_months' = any (s.edited_by_student) then i.gap_months else s.gap_months end,
           case when s.source_ref is null and p_product is not null then p_product else s.source_product end,
           case when s.source_ref is null and p_product is not null then i.source_ref else s.source_ref end)
    returning s.id)
  select count(*), coalesce(jsonb_agg(id), '[]') into v_upd, v_ids from u;

  with ins as (
    insert into plc.student (org_id, roll_number, full_name, email, phone, dob, gender, campus, department, programme, branch, batch_year,
                             tenth_pct, twelfth_pct, diploma_pct, ug_pct, cgpa, active_backlogs, history_backlogs, gap_months,
                             verified_via, verified_by, verified_at, source_product, source_ref)
    select p_org, i.roll_number, i.full_name, i.email, i.phone, i.dob, i.gender, i.campus, i.department, i.programme, i.branch, i.batch_year,
           i.tenth_pct, i.twelfth_pct, i.diploma_pct, i.ug_pct, i.cgpa, coalesce(i.active_backlogs, 0), coalesce(i.history_backlogs, 0), coalesce(i.gap_months, 0),
           case when p_product is not null then 'institution_record' else 'office' end, auth.uid(), now(), p_product,
           case when p_product is not null then i.source_ref end
    from _plc_imp i where i.action = 'insert' order by i.ord
    returning id)
  select v_ids || coalesce(jsonb_agg(id), '[]'), count(*) into v_ids, v_ins from ins;
  perform set_config('plc.quiet', 'off', true);
  perform plc.audit_event(p_org, 'approval', case when p_product is null then 'students imported' else 'students imported from ' || p_product end,
                          'student', null, coalesce(p_product, 'sheet'), jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'errors', v_errc, 'rows', v_n));
  return jsonb_build_object('preview', false, 'inserted', v_ins, 'updated', v_upd, 'skipped', v_match - v_upd, 'error_count', v_errc,
                            'errors', v_err, 'ids', v_ids);
end $$;

-- Office spreadsheet (tpo_head, or a coordinator within scope), with preview.
create or replace function plc.import_students_sheet(p_org uuid, p_rows jsonb, p_apply boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not (plc._stu_head(p_org) or plc.has_role(p_org, 'coordinator')) then raise exception 'Only the placement office can import students'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  return plc._stu_import_core(p_org, null, p_rows, coalesce(p_apply, true));
end $$;

-- THE HOOK. Another product (CampusTwin) sends its students here. Idempotent on (org, source_product, source_ref) and falls back to the
-- roll number; never overwrites a field the student corrected; new rows are verified by institution record; at most 500 rows a call;
-- returns counts, rejected rows ({row, reason}) and the student ids. Called with the service role, or by the placement office.
create or replace function plc.import_students(p_org uuid, p_source_product text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not (plc._stu_head(p_org) or plc.has_role(p_org, 'coordinator')) then raise exception 'Not allowed'; end if;
  if coalesce(p_source_product, '') !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'source_product must be a short lower-case name'; end if;
  if not exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code = 'placement') then
    raise exception 'This organisation has no Placement subscription';
  end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  return plc._stu_import_core(p_org, p_source_product, p_rows, true);
end $$;

-- ============================================================ record claim
-- Office issues codes for students in scope (set-based). Each call replaces any unused code. Codes are shown once.
create or replace function plc.issue_claim_codes(p_org uuid, p_students bigint[]) returns table (student_id bigint, roll_number text, full_name text, email text, code text)
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if coalesce(cardinality(p_students), 0) = 0 or cardinality(p_students) > 500 then raise exception 'Choose 1 to 500 students'; end if;
  drop table if exists pg_temp._plc_codes;
  create temp table _plc_codes on commit drop as
  select s.id sid, s.roll_number t_roll, s.full_name t_name, s.email t_email,
         upper(substr(translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=0O1lI', ''), 1, 8)) t_code
  from plc.student s
  where s.org_id = p_org and s.id = any (p_students) and s.user_id is null and s.email is not null
    and plc._stu_office_ok(p_org, s.campus, s.department, s.programme);
  delete from _plc_codes z where char_length(z.t_code) < 8;
  update plc.claim_code c set used_at = now(), attempts = 99 where c.org_id = p_org and c.used_at is null and c.student_id in (select z.sid from _plc_codes z);
  insert into plc.claim_code (org_id, student_id, code_hash)
  select p_org, sid, encode(sha256(convert_to(p_org::text || ':' || z.t_code, 'UTF8')), 'hex') from _plc_codes z;
  perform plc.audit_event(p_org, 'approval', 'claim codes issued', 'student', null, null, jsonb_build_object('count', (select count(*) from _plc_codes)));
  return query select c.sid, c.t_roll, c.t_name, c.t_email, c.t_code from _plc_codes c order by c.t_name;
end $$;

-- The signed-in person links their login to their record: the record's email must be this login's proven email, the roll number must
-- match and the code must be the one the office issued. Throttled: 5 tries an hour, 20 a day per login; a code dies after 5 wrong tries.
-- Answers {ok:true, org_id} or {ok:false} without saying what did not match.
create or replace function plc.claim_my_record(p_roll text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u auth.users; r record; v_code text := upper(btrim(coalesce(p_code, ''))); v_hit uuid;
begin
  if auth.uid() is null or app.second_step_pending() then return jsonb_build_object('ok', false); end if;
  select * into u from auth.users where id = auth.uid();
  if (select count(*) from plc.claim_attempt a where a.user_id = u.id and a.at > now() - interval '1 hour') >= 5
     or (select count(*) from plc.claim_attempt a where a.user_id = u.id and a.at > now() - interval '1 day') >= 20 then
    raise exception 'Too many attempts. Try again later.';
  end if;
  if u.email is null or u.email_confirmed_at is null or core.login_unproven(u.raw_app_meta_data) then
    insert into plc.claim_attempt (user_id, ok) values (u.id, false);
    return jsonb_build_object('ok', false, 'unproven', true);
  end if;
  for r in select s.id, s.org_id, c.id cid, c.code_hash, c.attempts from plc.student s
           join plc.claim_code c on c.student_id = s.id and c.used_at is null and c.expires_at > now() and c.attempts < 5
           where lower(s.email) = lower(u.email) and lower(btrim(s.roll_number)) = lower(btrim(coalesce(p_roll, ''))) and s.user_id is null
           for update of s, c loop
    if r.code_hash = encode(sha256(convert_to(r.org_id::text || ':' || v_code, 'UTF8')), 'hex') then
      if exists (select 1 from plc.student x where x.org_id = r.org_id and x.user_id = u.id) then continue; end if;
      update plc.student set user_id = u.id, linked_at = now() where id = r.id;
      update plc.claim_code set used_at = now() where id = r.cid;
      v_hit := r.org_id;
      exit;
    else
      update plc.claim_code set attempts = attempts + 1 where id = r.cid;
    end if;
  end loop;
  insert into plc.claim_attempt (org_id, user_id, ok) values (v_hit, u.id, v_hit is not null);
  if v_hit is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'org_id', v_hit);
end $$;

-- Office unlinks a login from a record (wrong person linked, student changed email).
create or replace function plc.unlink_student(p_org uuid, p_student bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s plc.student;
begin
  select * into s from plc.student where id = p_student and org_id = p_org for update;
  if not found or not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Student not found'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update plc.student set user_id = null, linked_at = null where id = p_student;
  insert into plc.student_status_log (org_id, student_id, from_status, to_status, reason) values (p_org, p_student, s.status, s.status, 'Login unlinked: ' || left(btrim(p_reason), 280));
end $$;

-- ============================================================ the signed-in student's own page in one call
create or replace function plc.my_student_profile(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s plc.student; p plc.student_profile;
begin
  select * into s from plc.student where id = plc.my_student(p_org);
  if not found then return null; end if;
  select * into p from plc.student_profile where student_id = s.id;
  return jsonb_build_object(
    'student', to_jsonb(s) - 'edited_by_student' - 'verified_by' - 'status_by' - 'source_product' - 'source_ref',
    'profile', case when p.student_id is null then null else to_jsonb(p) - 'photo_key' || jsonb_build_object('has_photo', p.photo_key is not null) end,
    'terms', coalesce((select jsonb_agg(to_jsonb(t) - 'org_id' order by t.term) from plc.academic_term t where t.student_id = s.id), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'issuer', c.issuer, 'status', c.status,
                            'reason', c.reason, 'by_office', c.by_office, 'created_at', c.created_at) order by c.created_at desc)
                           from plc.credential c where c.student_id = s.id), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'field', r.field, 'old_value', r.old_value, 'new_value', r.new_value,
                           'reason', r.reason, 'status', r.status, 'note', r.decision_note, 'created_at', r.created_at, 'decided_at', r.decided_at) order by r.created_at desc)
                          from (select * from plc.change_request x where x.student_id = s.id order by x.created_at desc limit 30) r), '[]'),
    'settings', coalesce((select to_jsonb(ss) - 'org_id' from plc.student_settings ss where ss.org_id = p_org),
                         jsonb_build_object('require_resume_approval', false, 'allow_photo', false, 'students_upload_documents', true)));
end $$;

-- ============================================================ file clean-up queue
create or replace function plc.queue_file_delete(p_org uuid, p_key text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (plc.my_student(p_org) is not null or plc.has_role(p_org, 'viewer') or plc.has_role(p_org, 'faculty_coordinator')
                                or plc.has_role(p_org, 'coordinator') or plc._stu_head(p_org)) then return; end if;
  if p_key is null or p_key !~ ('^placement/' || p_org::text || '/(cred|photo|resume)/[0-9]+/[A-Za-z0-9._-]{1,120}$') then return; end if;
  -- never queue a file a row still points at
  if exists (select 1 from plc.credential c where c.r2_key = p_key) or exists (select 1 from plc.student_profile p where p.photo_key = p_key) then return; end if;
  insert into plc.file_purge (org_id, storage_key, error) values (p_org, p_key, left(p_error, 300)) on conflict do nothing;
end $$;

create or replace function plc.pending_purge(p_org uuid, p_limit int default 25) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  if not (plc._stu_head(p_org) or plc.has_role(p_org, 'coordinator')) then return '{}'; end if;
  return coalesce((select array_agg(storage_key) from (select storage_key from plc.file_purge
                   where org_id = p_org and tries < 8 and next_try <= now() order by next_try limit least(greatest(p_limit, 1), 100)) x), '{}');
end $$;

create or replace function plc.finish_purge(p_org uuid, p_done text[], p_failed text[], p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (plc._stu_head(p_org) or plc.has_role(p_org, 'coordinator')) then return; end if;
  delete from plc.file_purge where org_id = p_org and storage_key = any (coalesce(p_done, '{}'));
  update plc.file_purge set tries = tries + 1, error = left(p_error, 300), next_try = now() + make_interval(mins => power(2, tries + 1)::int)
    where org_id = p_org and storage_key = any (coalesce(p_failed, '{}'));
end $$;

-- ============================================================ grants
revoke all on plc.student, plc.student_profile, plc.academic_term, plc.credential, plc.change_request, plc.student_status_log,
  plc.claim_code, plc.claim_attempt, plc.student_settings, plc.file_purge from public, anon, authenticated;
grant select on plc.student, plc.academic_term, plc.credential, plc.change_request, plc.student_status_log, plc.student_settings to authenticated;
grant select, insert, update on plc.student_profile to authenticated;
grant all on plc.student, plc.student_profile, plc.academic_term, plc.credential, plc.change_request, plc.student_status_log,
  plc.claim_code, plc.claim_attempt, plc.student_settings, plc.file_purge to service_role;
grant usage, select on all sequences in schema plc to authenticated, service_role;

-- helpers used inside row policies stay callable by authenticated; the rest are internal
revoke all on function plc._stu_try_date(text), plc._stu_touch(), plc._stu_profile_guard(), plc._stu_cred_limit(), plc._stu_import_core(uuid, text, jsonb, boolean),
  plc._stu_field_value(plc.student, text), plc._stu_check_value(text, text), plc._stu_office_ok(uuid, text, text, text)
  from public, anon, authenticated;
revoke all on function plc._stu_head(uuid), plc._stu_scope_ok(uuid, text, text, text), plc._stu_visible(uuid, bigint), plc.my_student(uuid) from public, anon;
grant execute on function plc._stu_head(uuid), plc._stu_scope_ok(uuid, text, text, text), plc._stu_visible(uuid, bigint), plc.my_student(uuid) to authenticated, service_role;
grant execute on function plc._stu_office_ok(uuid, text, text, text), plc._stu_import_core(uuid, text, jsonb, boolean) to service_role;

revoke all on function plc.save_student(uuid, bigint, jsonb), plc.save_terms(uuid, bigint, jsonb), plc.set_student_status(uuid, bigint, text, text),
  plc.delete_student(uuid, bigint), plc.reveal_student_contact(uuid, bigint),
  plc.add_credential(uuid, bigint, text, text, text, date, text, text, integer), plc.review_credential(uuid, bigint, text, text),
  plc.delete_credential(uuid, bigint), plc.credential_key(uuid, bigint), plc.request_change(uuid, text, text, text, bigint),
  plc.withdraw_change(uuid, bigint), plc.decide_change(uuid, bigint, boolean, text), plc.student_review_queue(uuid, int),
  plc.update_my_phone(uuid, text), plc.set_my_photo(uuid, text), plc.photo_key(uuid, bigint), plc.save_student_settings(uuid, boolean, boolean, boolean),
  plc.student_list(uuid, text, text, int, text, text, int, int), plc.student_facets(uuid), plc.import_students_sheet(uuid, jsonb, boolean),
  plc.import_students(uuid, text, jsonb), plc.issue_claim_codes(uuid, bigint[]), plc.claim_my_record(text, text), plc.unlink_student(uuid, bigint, text),
  plc.my_student_profile(uuid), plc.queue_file_delete(uuid, text, text), plc.pending_purge(uuid, int), plc.finish_purge(uuid, text[], text[], text)
  from public, anon;
grant execute on function plc.save_student(uuid, bigint, jsonb), plc.save_terms(uuid, bigint, jsonb), plc.set_student_status(uuid, bigint, text, text),
  plc.delete_student(uuid, bigint), plc.reveal_student_contact(uuid, bigint),
  plc.add_credential(uuid, bigint, text, text, text, date, text, text, integer), plc.review_credential(uuid, bigint, text, text),
  plc.delete_credential(uuid, bigint), plc.credential_key(uuid, bigint), plc.request_change(uuid, text, text, text, bigint),
  plc.withdraw_change(uuid, bigint), plc.decide_change(uuid, bigint, boolean, text), plc.student_review_queue(uuid, int),
  plc.update_my_phone(uuid, text), plc.set_my_photo(uuid, text), plc.photo_key(uuid, bigint), plc.save_student_settings(uuid, boolean, boolean, boolean),
  plc.student_list(uuid, text, text, int, text, text, int, int), plc.student_facets(uuid), plc.import_students_sheet(uuid, jsonb, boolean),
  plc.import_students(uuid, text, jsonb), plc.issue_claim_codes(uuid, bigint[]), plc.claim_my_record(text, text), plc.unlink_student(uuid, bigint, text),
  plc.my_student_profile(uuid), plc.queue_file_delete(uuid, text, text), plc.pending_purge(uuid, int), plc.finish_purge(uuid, text[], text[], text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
