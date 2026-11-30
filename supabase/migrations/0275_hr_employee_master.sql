-- Eternity HR, phase 1: the full employee master.
--
--   * hr.employee grows: identity, place and type of work, probation and
--     confirmation dates, statutory flags.
--   * hr.employee_private: UAN, ESI number, Aadhaar LAST FOUR digits only,
--     address, emergency contact, and the MASKED forms of PAN and bank details.
--   * hr.employee_secret: PAN, bank account and IFSC, encrypted (pgcrypto, with a
--     per-organisation key kept in Supabase Vault). No policy lets anyone read
--     this table; only the functions below open it, and every opening is logged.
--   * family, qualifications, past employment, the append-only service book,
--     documents (files live in private storage, only the key is kept), letter
--     templates and issued letters, Excel/CSV import jobs, saved list views.
--
-- Who may do what goes through two switch points, hr.can_edit_records() and
-- hr.can_read_private(). Until the role table (hr.has_role) exists they mean
-- "HR admin" (hr.is_admin); the moment hr.has_role(uuid, text) exists they mean
-- hr_head / hr_exec (and payroll for reading). Nothing here needs editing then.
--
-- Idempotent: safe to run twice.

begin;

-- ============================================================ switch points
create or replace function hr._has_role(p_org uuid, p_role text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v boolean;
begin
  if to_regprocedure('hr.has_role(uuid,text)') is null then return null; end if;
  execute 'select hr.has_role($1, $2)' into v using p_org, p_role;
  return coalesce(v, false);
end $$;

-- HR people who keep employee records.
create or replace function hr.can_edit_records(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(coalesce(hr._has_role(p_org, 'hr_head') or hr._has_role(p_org, 'hr_exec'), hr.is_admin(p_org)), false)
$$;

-- Who reads statutory details (UAN, ESI, masked PAN and bank): HR and payroll.
create or replace function hr.can_read_private(p_org uuid, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(coalesce(hr._has_role(p_org, 'hr_head') or hr._has_role(p_org, 'hr_exec') or hr._has_role(p_org, 'payroll'),
                           hr.is_admin(p_org))
                  or p_employee = hr.my_employee(p_org), false)
$$;

-- Who may see PAN and bank details in full: HR, payroll, accounts (bank file), the person themselves.
create or replace function hr.can_reveal(p_org uuid, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(coalesce(hr._has_role(p_org, 'hr_head') or hr._has_role(p_org, 'hr_exec')
                           or hr._has_role(p_org, 'payroll') or hr._has_role(p_org, 'accounts'),
                           hr.is_admin(p_org))
                  or p_employee = hr.my_employee(p_org), false)
$$;

-- An employee's own record, or HR.
create or replace function hr.can_see_record(p_org uuid, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.can_edit_records(p_org) or p_employee = hr.my_employee(p_org), false)
$$;

-- ============================================================ locations
-- Created here only if the sign-up phase has not created it yet.
do $loc$
begin
  if to_regclass('hr.location') is null then
    create table hr.location (
      id         bigint generated always as identity primary key,
      org_id     uuid not null references core.organisation(id) on delete cascade,
      name       text not null check (char_length(btrim(name)) between 1 and 120),
      state      text check (state is null or char_length(state) <= 60),
      created_at timestamptz not null default now(),
      unique (org_id, name),
      unique (org_id, id)
    );
    alter table hr.location enable row level security;
    create policy location_read on hr.location for select to authenticated using (org_id in (select hr.my_orgs()));
    create policy location_write on hr.location for all to authenticated
      using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));
    grant select, insert, update, delete on hr.location to authenticated, service_role;
  end if;
end $loc$;

-- ============================================================ employee
alter table hr.employee
  add column if not exists personal_email text check (personal_email is null or personal_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists photo_key text check (photo_key is null or char_length(photo_key) <= 300),
  add column if not exists blood_group text check (blood_group is null or blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  add column if not exists marital_status text check (marital_status is null or marital_status in ('single', 'married', 'widowed', 'divorced', 'separated')),
  add column if not exists location_id bigint,
  add column if not exists staff_category text check (staff_category is null or staff_category in ('teaching', 'non_teaching', 'admin', 'support')),
  add column if not exists post_type text check (post_type is null or post_type in ('aided', 'self_financing', 'contract', 'guest', 'management')),
  add column if not exists grade text check (grade is null or char_length(grade) <= 60),
  add column if not exists probation_end date,
  add column if not exists confirmation_date date,
  add column if not exists notice_days integer check (notice_days is null or notice_days between 0 and 365),
  add column if not exists pf_applicable boolean not null default true,
  add column if not exists esi_applicable boolean not null default false,
  add column if not exists pt_applicable boolean not null default true,
  add column if not exists gratuity_applicable boolean not null default true;

-- Guest and visiting faculty join the employment types.
alter table hr.employee drop constraint if exists employee_employment_type_check;
alter table hr.employee add constraint employee_employment_type_check
  check (employment_type in ('permanent', 'probation', 'contract', 'intern', 'part_time', 'daily_wage', 'guest', 'visiting'));

do $fk$
begin
  -- the location list must be addressable by (org_id, id) for the composite link
  if not exists (select 1 from pg_constraint where conrelid = 'hr.location'::regclass and contype in ('u', 'p')
                 and pg_get_constraintdef(oid) ilike '%(org_id, id)%') then
    alter table hr.location add constraint location_org_id_id_key unique (org_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'employee_location_fk' and conrelid = 'hr.employee'::regclass) then
    alter table hr.employee add constraint employee_location_fk
      foreign key (org_id, location_id) references hr.location (org_id, id) on delete set null (location_id);
  end if;
end $fk$;

create index if not exists employee_org_location on hr.employee (org_id, location_id) where location_id is not null;
create index if not exists employee_org_category on hr.employee (org_id, staff_category) where staff_category is not null;

-- Records are kept by the HR people.
drop policy if exists employee_write on hr.employee;
create policy employee_write on hr.employee for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));

-- ============================================================ private details
create table if not exists hr.employee_private (
  org_id              uuid not null,
  employee_id         bigint not null,
  uan                 text check (uan is null or uan ~ '^\d{12}$'),
  esi_ip              text check (esi_ip is null or esi_ip ~ '^(\d{10}|\d{17})$'),
  aadhaar_last4       text check (aadhaar_last4 is null or aadhaar_last4 ~ '^\d{4}$'),
  aadhaar_verified    boolean not null default false,
  pan_masked          text,
  bank_account_masked text,
  ifsc_masked         text,
  bank_name           text check (bank_name is null or char_length(bank_name) <= 100),
  account_holder      text check (account_holder is null or char_length(account_holder) <= 150),
  address_current     text check (address_current is null or char_length(address_current) <= 400),
  address_permanent   text check (address_permanent is null or char_length(address_permanent) <= 400),
  pincode             text check (pincode is null or pincode ~ '^\d{6}$'),
  emergency_name      text check (emergency_name is null or char_length(emergency_name) <= 150),
  emergency_phone     text check (emergency_phone is null or char_length(emergency_phone) <= 20),
  emergency_relation  text check (emergency_relation is null or char_length(emergency_relation) <= 60),
  updated_at          timestamptz not null default now(),
  updated_by          uuid default auth.uid(),
  primary key (org_id, employee_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);

-- Ciphertext only. Row security is on and there is NO policy: nobody reads it
-- directly, whatever table grants are given later.
create table if not exists hr.employee_secret (
  org_id           uuid not null,
  employee_id      bigint not null,
  pan_enc          bytea,
  bank_account_enc bytea,
  ifsc_enc         bytea,
  updated_at       timestamptz not null default now(),
  primary key (org_id, employee_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);

-- An employee asks to change PAN or bank details; HR approves.
create table if not exists hr.private_change_request (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null,
  employee_id         bigint not null,
  pan_masked          text,
  bank_account_masked text,
  ifsc_masked         text,
  bank_name           text check (bank_name is null or char_length(bank_name) <= 100),
  account_holder      text check (account_holder is null or char_length(account_holder) <= 150),
  status              text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note                text check (note is null or char_length(note) <= 300),
  decided_by          uuid,
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create unique index if not exists private_change_one_pending on hr.private_change_request (employee_id) where status = 'pending';

create table if not exists hr.private_change_secret (
  org_id           uuid not null,
  request_id       bigint not null,
  pan_enc          bytea,
  bank_account_enc bytea,
  ifsc_enc         bytea,
  primary key (org_id, request_id),
  foreign key (org_id, request_id) references hr.private_change_request (org_id, id) on delete cascade
);

-- Every opening of statutory details, documents and the like. Append-only.
create table if not exists hr.private_access_log (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  user_id     uuid default auth.uid(),
  employee_id bigint,
  what        text not null check (char_length(what) between 1 and 40),
  at          timestamptz not null default now()
);
create index if not exists private_access_log_org on hr.private_access_log (org_id, at desc);

-- ============================================================ family, qualifications, past jobs
create table if not exists hr.family_member (
  id            bigint generated always as identity primary key,
  org_id        uuid not null,
  employee_id   bigint not null,
  name          text not null check (char_length(btrim(name)) between 1 and 150),
  relation      text not null check (relation in ('spouse', 'child', 'father', 'mother', 'sibling', 'other')),
  date_of_birth date,
  nominee_share numeric(5,2) not null default 0 check (nominee_share between 0 and 100),
  nominee_for   text not null default 'all' check (nominee_for in ('all', 'pf', 'gratuity', 'insurance')),
  created_at    timestamptz not null default now(),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists family_member_employee on hr.family_member (employee_id);

create or replace function hr.family_member_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v numeric;
begin
  if new.nominee_share > 0 then
    select coalesce(sum(f.nominee_share), 0) into v from hr.family_member f
     where f.employee_id = new.employee_id and f.nominee_for = new.nominee_for and f.id is distinct from new.id;
    if v + new.nominee_share > 100 then
      raise exception 'Nominee shares for this purpose would add up to more than 100 percent';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists family_member_check on hr.family_member;
create trigger family_member_check before insert or update on hr.family_member
  for each row execute function hr.family_member_check();

create table if not exists hr.qualification (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  employee_id bigint not null,
  level       text not null check (level in ('secondary', 'senior_secondary', 'diploma', 'graduate', 'postgraduate', 'mphil', 'phd', 'net', 'set', 'slet', 'bed', 'other')),
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  institution text check (institution is null or char_length(institution) <= 200),
  year_passed integer check (year_passed is null or year_passed between 1950 and 2100),
  result      text check (result is null or char_length(result) <= 60),
  verified    boolean not null default false,
  created_at  timestamptz not null default now(),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists qualification_employee on hr.qualification (employee_id);

create table if not exists hr.past_employment (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  employee_id bigint not null,
  employer    text not null check (char_length(btrim(employer)) between 1 and 200),
  designation text check (designation is null or char_length(designation) <= 120),
  from_date   date,
  to_date     date,
  is_teaching boolean not null default false,
  reason_left text check (reason_left is null or char_length(reason_left) <= 300),
  created_at  timestamptz not null default now(),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  check (to_date is null or from_date is null or to_date >= from_date)
);
create index if not exists past_employment_employee on hr.past_employment (employee_id);

-- ============================================================ service book
create table if not exists hr.service_event (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  employee_id bigint not null,
  kind        text not null check (kind in ('joined', 'probation_extended', 'confirmed', 'transferred', 'promoted', 'increment',
                                            'pay_revised', 'leave_without_pay', 'suspended', 'reinstated', 'warning', 'punishment',
                                            'award', 'left', 'note')),
  effective_on date not null,
  until_on     date,
  title        text check (title is null or char_length(title) <= 200),
  note         text check (note is null or char_length(note) <= 1000),
  from_value   text check (from_value is null or char_length(from_value) <= 200),
  to_value     text check (to_value is null or char_length(to_value) <= 200),
  order_ref    text check (order_ref is null or char_length(order_ref) <= 100),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  check (until_on is null or until_on >= effective_on)
);
create index if not exists service_event_employee on hr.service_event (employee_id, effective_on desc, id desc);

-- Never edited, never deleted (except when the whole employee or organisation goes: a cascade, one trigger level deeper).
create or replace function hr.service_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Service book entries cannot be changed or removed; add a new entry instead';
end $$;
drop trigger if exists service_event_append_only on hr.service_event;
create trigger service_event_append_only before update or delete on hr.service_event
  for each row execute function hr.service_event_append_only();

create or replace function hr.private_access_log_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The access log cannot be changed';
end $$;
drop trigger if exists private_access_log_append_only on hr.private_access_log;
create trigger private_access_log_append_only before update or delete on hr.private_access_log
  for each row execute function hr.private_access_log_append_only();

-- Joining is the first entry of everyone's service book.
create or replace function hr.employee_joined() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.date_of_joining is not null then
    insert into hr.service_event (org_id, employee_id, kind, effective_on, title, created_by)
    values (new.org_id, new.id, 'joined', new.date_of_joining, 'Joined', auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists employee_joined on hr.employee;
create trigger employee_joined after insert on hr.employee for each row execute function hr.employee_joined();

-- ============================================================ documents
create table if not exists hr.document (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  employee_id  bigint not null,
  kind         text not null check (kind in ('resume', 'offer_letter', 'appointment_letter', 'id_proof', 'address_proof', 'education',
                                             'experience', 'pan_card', 'bank_proof', 'medical', 'photo', 'other')),
  title        text check (title is null or char_length(title) <= 200),
  storage_key  text not null check (char_length(storage_key) between 1 and 400),
  content_type text check (content_type is null or char_length(content_type) <= 100),
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  expires_on   date,
  verified_by  uuid,
  verified_at  timestamptz,
  uploaded_by  uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (storage_key),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists document_employee on hr.document (employee_id);
do $docchk$
begin
  if not exists (select 1 from pg_constraint where conname = 'document_key_prefix' and conrelid = 'hr.document'::regclass) then
    alter table hr.document add constraint document_key_prefix
      check (storage_key like 'hr/' || org_id::text || '/' || employee_id::text || '/%' and storage_key !~ '\.\.');
  end if;
end $docchk$;

-- ============================================================ letters
create table if not exists hr.letter_template (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('appointment', 'confirmation', 'experience', 'relieving', 'salary_certificate', 'other')),
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  subject    text check (subject is null or char_length(subject) <= 200),
  body       text not null check (char_length(body) between 1 and 12000),
  active     boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);

create table if not exists hr.letter_counter (
  org_id  uuid not null references core.organisation(id) on delete cascade,
  year    integer not null,
  last_no integer not null default 0,
  primary key (org_id, year)
);

create table if not exists hr.letter (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  employee_id bigint not null,
  template_id bigint,
  kind        text not null,
  number      text not null,
  issued_on   date not null,
  subject     text,
  body        text not null,
  issued_by   uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (org_id, number),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, template_id) references hr.letter_template (org_id, id) on delete set null (template_id)
);
create index if not exists letter_employee on hr.letter (employee_id, issued_on desc);

-- ============================================================ import jobs and saved views
create table if not exists hr.import_job (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  file_name   text check (file_name is null or char_length(file_name) <= 200),
  total_rows  integer not null default 0,
  imported    integer not null default 0,
  failed      integer not null default 0,
  errors      jsonb not null default '[]'::jsonb,
  status      text not null default 'running' check (status in ('running', 'done')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists hr.saved_view (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null default auth.uid(),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  query      text not null check (char_length(query) <= 300),
  created_at timestamptz not null default now(),
  unique (org_id, user_id, name)
);

-- ============================================================ row security
alter table hr.employee_private        enable row level security;
alter table hr.employee_secret         enable row level security;
alter table hr.private_change_request  enable row level security;
alter table hr.private_change_secret   enable row level security;
alter table hr.private_access_log      enable row level security;
alter table hr.family_member           enable row level security;
alter table hr.qualification           enable row level security;
alter table hr.past_employment         enable row level security;
alter table hr.service_event           enable row level security;
alter table hr.document                enable row level security;
alter table hr.letter_template         enable row level security;
alter table hr.letter_counter          enable row level security;
alter table hr.letter                  enable row level security;
alter table hr.import_job              enable row level security;
alter table hr.saved_view              enable row level security;

drop policy if exists employee_private_read on hr.employee_private;
create policy employee_private_read on hr.employee_private for select to authenticated
  using (hr.can_read_private(org_id, employee_id));

drop policy if exists private_change_read on hr.private_change_request;
create policy private_change_read on hr.private_change_request for select to authenticated
  using (hr.can_see_record(org_id, employee_id));

drop policy if exists private_access_log_read on hr.private_access_log;
create policy private_access_log_read on hr.private_access_log for select to authenticated
  using (hr.can_edit_records(org_id));

-- family: HR or the person themselves keep it
drop policy if exists family_member_all on hr.family_member;
create policy family_member_all on hr.family_member for all to authenticated
  using (hr.can_see_record(org_id, employee_id)) with check (hr.can_see_record(org_id, employee_id));

do $pol$
declare t text;
begin
  -- read: HR or the person; write: HR only
  foreach t in array array['qualification', 'past_employment'] loop
    execute format('drop policy if exists %1$s_read on hr.%1$s', t);
    execute format('create policy %1$s_read on hr.%1$s for select to authenticated using (hr.can_see_record(org_id, employee_id))', t);
    execute format('drop policy if exists %1$s_write on hr.%1$s', t);
    execute format('create policy %1$s_write on hr.%1$s for all to authenticated using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id))', t);
  end loop;
end $pol$;

drop policy if exists service_event_read on hr.service_event;
create policy service_event_read on hr.service_event for select to authenticated
  using (hr.can_see_record(org_id, employee_id));

drop policy if exists document_read on hr.document;
create policy document_read on hr.document for select to authenticated
  using (hr.can_see_record(org_id, employee_id));
drop policy if exists document_add on hr.document;
create policy document_add on hr.document for insert to authenticated
  with check (hr.can_edit_records(org_id)
              or (employee_id = hr.my_employee(org_id) and verified_by is null and verified_at is null));
drop policy if exists document_verify on hr.document;
create policy document_verify on hr.document for update to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));
drop policy if exists document_remove on hr.document;
create policy document_remove on hr.document for delete to authenticated
  using (hr.can_edit_records(org_id) or (employee_id = hr.my_employee(org_id) and verified_by is null));

drop policy if exists letter_template_all on hr.letter_template;
create policy letter_template_all on hr.letter_template for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));

drop policy if exists letter_read on hr.letter;
create policy letter_read on hr.letter for select to authenticated
  using (hr.can_see_record(org_id, employee_id));

drop policy if exists import_job_read on hr.import_job;
create policy import_job_read on hr.import_job for select to authenticated
  using (hr.can_edit_records(org_id));

drop policy if exists saved_view_own on hr.saved_view;
create policy saved_view_own on hr.saved_view for all to authenticated
  using (user_id = auth.uid() and org_id in (select hr.my_orgs()))
  with check (user_id = auth.uid() and org_id in (select hr.my_orgs()));

-- ============================================================ helpers
create or replace function hr._d(p text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then return null;
end $$;

create or replace function hr._mask(p text, p_keep int) returns text
language sql immutable set search_path = '' as $$
  select case when p is null or p = '' then null else 'XXXXXX' || right(p, p_keep) end
$$;

-- The organisation's own encryption key, kept in Vault; made on first use.
create or replace function hr._org_key(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text; v_name text := 'hr-pii:' || p_org::text;
begin
  select ds.decrypted_secret into v from vault.decrypted_secrets ds where ds.name = v_name;
  if v is null then
    begin
      perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), v_name, 'Eternity HR: encrypts PAN and bank details');
    exception when unique_violation then null;
    end;
    select ds.decrypted_secret into v from vault.decrypted_secrets ds where ds.name = v_name;
  end if;
  return v;
end $$;

create or replace function hr._enc(p_text text, p_key text) returns bytea
language sql immutable set search_path = '' as $$
  select extensions.pgp_sym_encrypt(p_text, p_key)
$$;

-- Every opening or change of personal data goes to the organisation's access log
-- (hr.log_event / hr.log_view); if that is not there, to hr.private_access_log.
create or replace function hr._pii_log(p_org uuid, p_employee bigint, p_what text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_label text;
begin
  select e.full_name || ' (' || e.code || ')' into v_label from hr.employee e where e.id = p_employee;
  if to_regprocedure('hr.log_event(uuid,text,text,text,text,text,jsonb,jsonb)') is not null then
    if p_what = 'reveal_pan_bank' then
      execute 'select hr.log_event($1, ''reveal'', ''revealed'', ''pan_bank'', $2, $3, null, null)' using p_org, p_employee::text, v_label;
    elsif p_what = 'statutory_change' then
      execute 'select hr.log_event($1, ''change'', ''changed'', ''statutory'', $2, $3, null, null)' using p_org, p_employee::text, v_label;
    elsif p_what = 'import' then
      execute 'select hr.log_event($1, ''change'', ''imported'', ''employee'', null, ''Excel or CSV import'', null, null)' using p_org;
    elsif to_regprocedure('hr.log_view(uuid,text,text,text)') is not null then
      execute 'select hr.log_view($1, $2, $3, $4)' using p_org, left(p_what, 60), p_employee::text, v_label;
    end if;
  else
    insert into hr.private_access_log (org_id, user_id, employee_id, what) values (p_org, auth.uid(), p_employee, left(p_what, 40));
  end if;
end $$;

-- Anyone who can see the record may note that they opened it.
create or replace function hr.note_private_view(p_org uuid, p_employee bigint, p_what text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (hr.can_see_record(p_org, p_employee) or hr.can_read_private(p_org, p_employee)) then
    raise exception 'You cannot open this record';
  end if;
  perform hr._pii_log(p_org, p_employee, p_what);
end $$;

-- ============================================================ personal details (HR or the person)
-- p_data holds only the keys to change; an empty value clears a field.
create or replace function hr.save_personal(p_employee bigint, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v text;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or not (hr.can_edit_records(e.org_id) or p_employee = hr.my_employee(e.org_id)) then
    raise exception 'You cannot change these details';
  end if;
  if p_data ? 'phone' and char_length(coalesce(p_data->>'phone', '')) > 20 then raise exception 'The phone number is too long'; end if;
  if p_data ? 'personal_email' and nullif(btrim(p_data->>'personal_email'), '') is not null
     and btrim(p_data->>'personal_email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The personal email does not look right'; end if;
  if p_data ? 'blood_group' and nullif(btrim(p_data->>'blood_group'), '') is not null
     and upper(btrim(p_data->>'blood_group')) not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') then raise exception 'Choose a blood group from the list'; end if;
  if p_data ? 'marital_status' and nullif(btrim(p_data->>'marital_status'), '') is not null
     and lower(btrim(p_data->>'marital_status')) not in ('single', 'married', 'widowed', 'divorced', 'separated') then raise exception 'Choose a marital status from the list'; end if;
  if p_data ? 'pincode' and nullif(btrim(p_data->>'pincode'), '') is not null
     and btrim(p_data->>'pincode') !~ '^\d{6}$' then raise exception 'The pincode must be 6 digits'; end if;
  if p_data ? 'address_current' and char_length(coalesce(p_data->>'address_current', '')) > 400 then raise exception 'The address is too long'; end if;
  if p_data ? 'address_permanent' and char_length(coalesce(p_data->>'address_permanent', '')) > 400 then raise exception 'The address is too long'; end if;
  if p_data ? 'emergency_phone' and char_length(coalesce(p_data->>'emergency_phone', '')) > 20 then raise exception 'The emergency phone is too long'; end if;

  update hr.employee set
    phone          = case when p_data ? 'phone' then nullif(btrim(p_data->>'phone'), '') else phone end,
    personal_email = case when p_data ? 'personal_email' then lower(nullif(btrim(p_data->>'personal_email'), '')) else personal_email end,
    blood_group    = case when p_data ? 'blood_group' then upper(nullif(btrim(p_data->>'blood_group'), '')) else blood_group end,
    marital_status = case when p_data ? 'marital_status' then lower(nullif(btrim(p_data->>'marital_status'), '')) else marital_status end
  where id = p_employee;

  insert into hr.employee_private (org_id, employee_id) values (e.org_id, e.id) on conflict do nothing;
  update hr.employee_private set
    address_current    = case when p_data ? 'address_current' then nullif(btrim(p_data->>'address_current'), '') else address_current end,
    address_permanent  = case when p_data ? 'address_permanent' then nullif(btrim(p_data->>'address_permanent'), '') else address_permanent end,
    pincode            = case when p_data ? 'pincode' then nullif(btrim(p_data->>'pincode'), '') else pincode end,
    emergency_name     = case when p_data ? 'emergency_name' then nullif(btrim(p_data->>'emergency_name'), '') else emergency_name end,
    emergency_phone    = case when p_data ? 'emergency_phone' then nullif(btrim(p_data->>'emergency_phone'), '') else emergency_phone end,
    emergency_relation = case when p_data ? 'emergency_relation' then nullif(btrim(p_data->>'emergency_relation'), '') else emergency_relation end,
    updated_at = now(), updated_by = auth.uid()
  where employee_id = p_employee;
end $$;

-- ============================================================ statutory details (HR only)
create or replace function hr._check_statutory(p_data jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare v text;
begin
  if p_data ? 'uan' then v := btrim(coalesce(p_data->>'uan', ''));
    if v <> '' and v !~ '^\d{12}$' then raise exception 'The UAN must be 12 digits'; end if; end if;
  if p_data ? 'esi_ip' then v := btrim(coalesce(p_data->>'esi_ip', ''));
    if v <> '' and v !~ '^(\d{10}|\d{17})$' then raise exception 'The ESI number must be 10 or 17 digits'; end if; end if;
  if p_data ? 'aadhaar_last4' then v := btrim(coalesce(p_data->>'aadhaar_last4', ''));
    if v <> '' and v !~ '^\d{4}$' then raise exception 'Enter only the last 4 digits of Aadhaar. The full number is never kept.'; end if; end if;
  if p_data ? 'pan' then v := upper(btrim(coalesce(p_data->>'pan', '')));
    if v <> '' and v !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then raise exception 'The PAN does not look right (for example ABCDE1234F)'; end if; end if;
  if p_data ? 'bank_account' then v := btrim(coalesce(p_data->>'bank_account', ''));
    if v <> '' and v !~ '^\d{6,20}$' then raise exception 'The account number must be 6 to 20 digits'; end if; end if;
  if p_data ? 'ifsc' then v := upper(btrim(coalesce(p_data->>'ifsc', '')));
    if v <> '' and v !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'The IFSC does not look right (for example SBIN0001234)'; end if; end if;
  if p_data ? 'bank_name' and char_length(coalesce(p_data->>'bank_name', '')) > 100 then raise exception 'The bank name is too long'; end if;
  if p_data ? 'account_holder' and char_length(coalesce(p_data->>'account_holder', '')) > 150 then raise exception 'The account holder name is too long'; end if;
end $$;

create or replace function hr.save_statutory(p_employee bigint, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_key text; v text;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or not hr.can_edit_records(e.org_id) then raise exception 'You cannot change these details'; end if;
  perform hr._check_statutory(p_data);

  insert into hr.employee_private (org_id, employee_id) values (e.org_id, e.id) on conflict do nothing;
  insert into hr.employee_secret (org_id, employee_id) values (e.org_id, e.id) on conflict do nothing;
  update hr.employee_private set
    uan              = case when p_data ? 'uan' then nullif(btrim(p_data->>'uan'), '') else uan end,
    esi_ip           = case when p_data ? 'esi_ip' then nullif(btrim(p_data->>'esi_ip'), '') else esi_ip end,
    aadhaar_last4    = case when p_data ? 'aadhaar_last4' then nullif(btrim(p_data->>'aadhaar_last4'), '') else aadhaar_last4 end,
    aadhaar_verified = case when p_data ? 'aadhaar_verified' then (p_data->>'aadhaar_verified') in ('true', 't', '1', 'on') else aadhaar_verified end,
    bank_name        = case when p_data ? 'bank_name' then nullif(btrim(p_data->>'bank_name'), '') else bank_name end,
    account_holder   = case when p_data ? 'account_holder' then nullif(btrim(p_data->>'account_holder'), '') else account_holder end,
    updated_at = now(), updated_by = auth.uid()
  where employee_id = p_employee;

  if p_data ? 'pan' or p_data ? 'bank_account' or p_data ? 'ifsc' then
    v_key := hr._org_key(e.org_id);
    if p_data ? 'pan' then
      v := upper(btrim(p_data->>'pan'));
      update hr.employee_secret set pan_enc = case when v = '' then null else hr._enc(v, v_key) end, updated_at = now() where employee_id = p_employee;
      update hr.employee_private set pan_masked = case when v = '' then null else hr._mask(v, 4) end where employee_id = p_employee;
    end if;
    if p_data ? 'bank_account' then
      v := btrim(p_data->>'bank_account');
      update hr.employee_secret set bank_account_enc = case when v = '' then null else hr._enc(v, v_key) end, updated_at = now() where employee_id = p_employee;
      update hr.employee_private set bank_account_masked = case when v = '' then null else hr._mask(v, 4) end where employee_id = p_employee;
    end if;
    if p_data ? 'ifsc' then
      v := upper(btrim(p_data->>'ifsc'));
      update hr.employee_secret set ifsc_enc = case when v = '' then null else hr._enc(v, v_key) end, updated_at = now() where employee_id = p_employee;
      update hr.employee_private set ifsc_masked = case when v = '' then null else left(v, 4) || 'XXXXXXX' end where employee_id = p_employee;
    end if;
  end if;
  perform hr._pii_log(e.org_id, e.id, 'statutory_change');
end $$;

-- PAN and bank details in full, for the people allowed; each opening is logged.
create or replace function hr.reveal_statutory(p_employee bigint)
returns table (o_pan text, o_account text, o_ifsc text)
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; s hr.employee_secret; v_key text;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or not hr.can_reveal(e.org_id, e.id) then raise exception 'You cannot see these details'; end if;
  select * into s from hr.employee_secret where employee_id = p_employee;
  perform hr._pii_log(e.org_id, e.id, 'reveal_pan_bank');
  if s.employee_id is null then return query select null::text, null::text, null::text; return; end if;
  v_key := hr._org_key(e.org_id);
  return query select
    case when s.pan_enc is null then null else extensions.pgp_sym_decrypt(s.pan_enc, v_key) end,
    case when s.bank_account_enc is null then null else extensions.pgp_sym_decrypt(s.bank_account_enc, v_key) end,
    case when s.ifsc_enc is null then null else extensions.pgp_sym_decrypt(s.ifsc_enc, v_key) end;
end $$;

-- The person asks to change their PAN or bank details; HR decides.
drop function if exists hr.request_private_change(jsonb);
create or replace function hr.request_private_change(p_org uuid, p_data jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_org uuid := p_org; v_emp bigint; v_key text; v_id bigint; v_pan text; v_acc text; v_ifsc text;
begin
  v_emp := hr.my_employee(p_org);
  if v_emp is null then raise exception 'You are not an employee here'; end if;
  perform hr._check_statutory(p_data);
  v_pan := upper(nullif(btrim(coalesce(p_data->>'pan', '')), ''));
  v_acc := nullif(btrim(coalesce(p_data->>'bank_account', '')), '');
  v_ifsc := upper(nullif(btrim(coalesce(p_data->>'ifsc', '')), ''));
  if v_pan is null and v_acc is null and v_ifsc is null then raise exception 'Enter the PAN or bank details you want to change'; end if;
  if exists (select 1 from hr.private_change_request r where r.employee_id = v_emp and r.status = 'pending') then
    raise exception 'You already have a change waiting for HR. Wait for it to be decided.';
  end if;
  v_key := hr._org_key(v_org);
  insert into hr.private_change_request (org_id, employee_id, pan_masked, bank_account_masked, ifsc_masked, bank_name, account_holder)
  values (v_org, v_emp, hr._mask(v_pan, 4), hr._mask(v_acc, 4), case when v_ifsc is null then null else left(v_ifsc, 4) || 'XXXXXXX' end,
          nullif(btrim(coalesce(p_data->>'bank_name', '')), ''), nullif(btrim(coalesce(p_data->>'account_holder', '')), ''))
  returning id into v_id;
  insert into hr.private_change_secret (org_id, request_id, pan_enc, bank_account_enc, ifsc_enc)
  values (v_org, v_id,
          case when v_pan is null then null else hr._enc(v_pan, v_key) end,
          case when v_acc is null then null else hr._enc(v_acc, v_key) end,
          case when v_ifsc is null then null else hr._enc(v_ifsc, v_key) end);
  return v_id;
end $$;

create or replace function hr.decide_private_change(p_request bigint, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r hr.private_change_request; s hr.private_change_secret;
begin
  select * into r from hr.private_change_request where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  if not hr.can_edit_records(r.org_id) then raise exception 'You cannot decide this request'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been decided'; end if;
  if r.employee_id = hr.my_employee(r.org_id) then raise exception 'You cannot decide your own request'; end if;
  if p_note is not null and char_length(p_note) > 300 then raise exception 'The note is too long'; end if;
  if p_approve then
    select * into s from hr.private_change_secret where request_id = p_request;
    insert into hr.employee_private (org_id, employee_id) values (r.org_id, r.employee_id) on conflict do nothing;
    insert into hr.employee_secret (org_id, employee_id) values (r.org_id, r.employee_id) on conflict do nothing;
    update hr.employee_secret set
      pan_enc = coalesce(s.pan_enc, pan_enc),
      bank_account_enc = coalesce(s.bank_account_enc, bank_account_enc),
      ifsc_enc = coalesce(s.ifsc_enc, ifsc_enc), updated_at = now()
    where employee_id = r.employee_id;
    update hr.employee_private set
      pan_masked = coalesce(r.pan_masked, pan_masked),
      bank_account_masked = coalesce(r.bank_account_masked, bank_account_masked),
      ifsc_masked = coalesce(r.ifsc_masked, ifsc_masked),
      bank_name = coalesce(r.bank_name, bank_name),
      account_holder = coalesce(r.account_holder, account_holder),
      updated_at = now(), updated_by = auth.uid()
    where employee_id = r.employee_id;
    perform hr._pii_log(r.org_id, r.employee_id, 'statutory_change');
  end if;
  update hr.private_change_request set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), note = nullif(btrim(p_note), '') where id = p_request;
  delete from hr.private_change_secret where request_id = p_request;
end $$;

-- ============================================================ service book
create or replace function hr.add_service_event(
  p_employee bigint, p_kind text, p_effective date, p_title text default null, p_note text default null,
  p_from text default null, p_to text default null, p_until date default null, p_order_ref text default null,
  p_designation bigint default null, p_department bigint default null, p_location bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_id bigint; v_from text := nullif(btrim(p_from), ''); v_to text := nullif(btrim(p_to), '');
begin
  select * into e from hr.employee where id = p_employee for update;
  if not found or not hr.can_edit_records(e.org_id) then raise exception 'You cannot add to this service book'; end if;
  if p_kind is null or p_kind not in ('probation_extended', 'confirmed', 'transferred', 'promoted', 'increment', 'pay_revised',
       'leave_without_pay', 'suspended', 'reinstated', 'warning', 'punishment', 'award', 'left', 'note') then
    raise exception 'Choose what kind of entry this is';
  end if;
  if p_effective is null then raise exception 'Choose the date it takes effect'; end if;
  if p_until is not null and p_until < p_effective then raise exception 'The end date cannot be before the start date'; end if;
  if p_kind = 'leave_without_pay' and p_until is null then
    raise exception 'Give the last day of the leave without pay';
  end if;

  if p_kind = 'confirmed' then
    update hr.employee set confirmation_date = p_effective,
           employment_type = case when employment_type = 'probation' then 'permanent' else employment_type end
     where id = e.id;
  elsif p_kind = 'probation_extended' then
    if p_until is null then raise exception 'Give the new probation end date'; end if;
    update hr.employee set probation_end = p_until where id = e.id;
  elsif p_kind = 'promoted' and p_designation is not null then
    select coalesce(v_from, (select d.name from hr.designation d where d.id = e.designation_id)) into v_from;
    select coalesce(v_to, (select d.name from hr.designation d where d.org_id = e.org_id and d.id = p_designation)) into v_to;
    update hr.employee set designation_id = p_designation where id = e.id;
  elsif p_kind = 'transferred' and (p_department is not null or p_location is not null) then
    select coalesce(v_from, concat_ws(', ',
        (select d.name from hr.department d where d.id = e.department_id),
        (select l.name from hr.location l where l.id = e.location_id))) into v_from;
    select coalesce(v_to, concat_ws(', ',
        (select d.name from hr.department d where d.org_id = e.org_id and d.id = coalesce(p_department, e.department_id)),
        (select l.name from hr.location l where l.org_id = e.org_id and l.id = coalesce(p_location, e.location_id)))) into v_to;
    update hr.employee set department_id = coalesce(p_department, department_id), location_id = coalesce(p_location, location_id) where id = e.id;
  elsif p_kind = 'left' then
    update hr.employee set status = 'left', date_of_leaving = p_effective where id = e.id;
  end if;

  insert into hr.service_event (org_id, employee_id, kind, effective_on, until_on, title, note, from_value, to_value, order_ref)
  values (e.org_id, e.id, p_kind, p_effective, p_until, nullif(btrim(p_title), ''), nullif(btrim(p_note), ''), v_from, v_to, nullif(btrim(p_order_ref), ''))
  returning id into v_id;
  return v_id;
end $$;

-- ============================================================ letters
create or replace function hr.seed_letter_templates(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not hr.can_edit_records(p_org) then raise exception 'Only HR can set up letters'; end if;
  insert into hr.letter_template (org_id, kind, name, subject, body) values
  (p_org, 'appointment', 'Appointment letter', 'Appointment as {{designation}}',
E'Ref: {{letter_no}}\nDate: {{issue_date}}\n\nTo,\n{{employee_name}}\n{{address}}\n\nSubject: Appointment as {{designation}}\n\nDear {{employee_name}},\n\nWe are pleased to appoint you as {{designation}} in the {{department}} department of {{organisation}}, {{location}}, on a {{employment_type}} basis with effect from {{date_of_joining}}. Your employee number is {{employee_code}}.\n\nYour probation, if any, ends on {{probation_end}}. Your appointment will be confirmed in writing after a satisfactory review.\n\nPlease sign and return a copy of this letter as your acceptance.\n\nYours sincerely,\n\n\nAuthorised signatory\n{{organisation}}'),
  (p_org, 'confirmation', 'Confirmation letter', 'Confirmation of service',
E'Ref: {{letter_no}}\nDate: {{issue_date}}\n\nTo,\n{{employee_name}} ({{employee_code}})\n{{designation}}, {{department}}\n\nSubject: Confirmation of service\n\nDear {{employee_name}},\n\nWe are pleased to inform you that, on completion of your probation, your services as {{designation}} are confirmed with effect from {{confirmation_date}}.\n\nAll other terms of your appointment remain unchanged.\n\nYours sincerely,\n\n\nAuthorised signatory\n{{organisation}}'),
  (p_org, 'experience', 'Experience certificate', 'Experience certificate',
E'Ref: {{letter_no}}\nDate: {{issue_date}}\n\nTO WHOMSOEVER IT MAY CONCERN\n\nThis is to certify that {{employee_name}} (employee number {{employee_code}}) worked with {{organisation}} as {{designation}} in the {{department}} department from {{date_of_joining}} to {{date_of_leaving}}.\n\nDuring this period we found the conduct and work of {{employee_name}} satisfactory. We wish them every success.\n\nAuthorised signatory\n{{organisation}}'),
  (p_org, 'relieving', 'Relieving letter', 'Relieving letter',
E'Ref: {{letter_no}}\nDate: {{issue_date}}\n\nTo,\n{{employee_name}} ({{employee_code}})\n{{designation}}, {{department}}\n\nSubject: Relieving from service\n\nDear {{employee_name}},\n\nYour resignation has been accepted and you are relieved from the services of {{organisation}} at the close of working hours on {{date_of_leaving}}.\n\nWe thank you for your contribution and wish you well.\n\nYours sincerely,\n\n\nAuthorised signatory\n{{organisation}}'),
  (p_org, 'salary_certificate', 'Salary certificate', 'Salary certificate',
E'Ref: {{letter_no}}\nDate: {{issue_date}}\n\nTO WHOMSOEVER IT MAY CONCERN\n\nThis is to certify that {{employee_name}} (employee number {{employee_code}}) is employed with {{organisation}} as {{designation}} in the {{department}} department since {{date_of_joining}}.\n\n{{salary_statement}}\n\nThis certificate is issued at the request of the employee for {{purpose}}.\n\nAuthorised signatory\n{{organisation}}')
  on conflict (org_id, name) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function hr._fmt_date(p date) returns text
language sql immutable set search_path = '' as $$
  select case when p is null then null else to_char(p, 'FMDD FMMonth YYYY') end
$$;

-- Fill a template for an employee and keep the finished letter with a number.
-- p_extras: values for fields the template asks for that are not in the record
-- (for example salary_statement, purpose).
create or replace function hr.issue_letter(p_employee bigint, p_template bigint, p_extras jsonb default '{}'::jsonb, p_issued_on date default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  e hr.employee; t hr.letter_template; v_on date := coalesce(p_issued_on, hr.today());
  v_no integer; v_number text; v_fields jsonb; v_body text; v_subject text; k text; v text; v_id bigint;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or not hr.can_edit_records(e.org_id) then raise exception 'Only HR can issue letters'; end if;
  select * into t from hr.letter_template where id = p_template and org_id = e.org_id and active;
  if not found then raise exception 'This letter template is not available'; end if;

  insert into hr.letter_counter as c (org_id, year, last_no) values (e.org_id, extract(year from v_on)::int, 1)
  on conflict (org_id, year) do update set last_no = c.last_no + 1 returning last_no into v_no;
  v_number := 'HR/' || extract(year from v_on)::int || '/' || lpad(v_no::text, 4, '0');

  v_fields := jsonb_strip_nulls(jsonb_build_object(
    'letter_no', v_number,
    'issue_date', hr._fmt_date(v_on),
    'organisation', (select o.name from core.organisation o where o.id = e.org_id),
    'employee_name', e.full_name,
    'employee_code', e.code,
    'designation', (select d.name from hr.designation d where d.id = e.designation_id),
    'department', (select d.name from hr.department d where d.id = e.department_id),
    'location', (select l.name from hr.location l where l.id = e.location_id),
    'employment_type', replace(e.employment_type, '_', ' '),
    'date_of_joining', hr._fmt_date(e.date_of_joining),
    'date_of_leaving', hr._fmt_date(e.date_of_leaving),
    'confirmation_date', hr._fmt_date(e.confirmation_date),
    'probation_end', hr._fmt_date(e.probation_end),
    'address', (select p.address_current from hr.employee_private p where p.employee_id = e.id)));
  v_body := t.body; v_subject := t.subject;
  for k, v in select key, value from jsonb_each_text(coalesce(p_extras, '{}'::jsonb)) loop
    if k ~ '^[a-z_]{1,40}$' and nullif(btrim(v), '') is not null and not v_fields ? k then
      v_fields := v_fields || jsonb_build_object(k, left(btrim(v), 500));
    end if;
  end loop;
  for k, v in select key, value from jsonb_each_text(v_fields) loop
    v_body := replace(v_body, '{{' || k || '}}', v);
    v_subject := replace(v_subject, '{{' || k || '}}', v);
  end loop;
  v_body := regexp_replace(v_body, '\{\{[a-z_]+\}\}', '__________', 'g');
  v_subject := regexp_replace(v_subject, '\{\{[a-z_]+\}\}', '__________', 'g');

  insert into hr.letter (org_id, employee_id, template_id, kind, number, issued_on, subject, body)
  values (e.org_id, e.id, t.id, t.kind, v_number, v_on, v_subject, v_body) returning id into v_id;
  return v_id;
end $$;

-- ============================================================ Excel / CSV import
-- The browser reads the file and sends rows in chunks of up to 200. Each row is
-- checked on its own; a good row is saved whole (employee, private details,
-- encrypted PAN and bank) or not at all, and a bad row is reported by its
-- spreadsheet row number and column. No row values are kept in the job record.
drop function if exists hr._import_parse(uuid, jsonb);
drop function if exists hr.import_check(uuid, jsonb);
create or replace function hr._import_parse(p_org uuid, p_rows jsonb, p_codes text[] default null)
returns table (
  rn int, code text, full_name text, email text, phone text, gender text, date_of_birth date, date_of_joining date,
  department text, designation text, location_id bigint, staff_category text, post_type text, employment_type text,
  manager_code text, probation_end date, confirmation_date date, personal_email text, blood_group text, marital_status text,
  uan text, esi_ip text, aadhaar_last4 text, pan text, bank_account text, ifsc text, bank_name text, err text)
language sql stable security definer set search_path = '' as $$
with r as (
  select x."_row" as rn,
    nullif(btrim(x.code), '') as code, nullif(btrim(x.full_name), '') as full_name,
    lower(nullif(btrim(x.email), '')) as email, nullif(btrim(x.phone), '') as phone,
    lower(nullif(btrim(x.gender), '')) as gender,
    nullif(btrim(x.date_of_birth), '') as dob_t, nullif(btrim(x.date_of_joining), '') as doj_t,
    nullif(btrim(x.department), '') as department, nullif(btrim(x.designation), '') as designation,
    nullif(btrim(x.location), '') as location_t,
    regexp_replace(lower(nullif(btrim(x.staff_category), '')), '[\s-]+', '_', 'g') as staff_category,
    regexp_replace(lower(nullif(btrim(x.post_type), '')), '[\s-]+', '_', 'g') as post_type,
    regexp_replace(lower(nullif(btrim(x.employment_type), '')), '[\s-]+', '_', 'g') as employment_type,
    nullif(btrim(x.manager_code), '') as manager_code,
    nullif(btrim(x.probation_end), '') as pe_t, nullif(btrim(x.confirmation_date), '') as cd_t,
    lower(nullif(btrim(x.personal_email), '')) as personal_email,
    upper(nullif(btrim(x.blood_group), '')) as blood_group, lower(nullif(btrim(x.marital_status), '')) as marital_status,
    nullif(regexp_replace(coalesce(x.uan, ''), '\s', '', 'g'), '') as uan,
    nullif(regexp_replace(coalesce(x.esi_ip, ''), '\s', '', 'g'), '') as esi_ip,
    nullif(regexp_replace(coalesce(x.aadhaar_last4, ''), '\s', '', 'g'), '') as aadhaar_last4,
    upper(nullif(regexp_replace(coalesce(x.pan, ''), '\s', '', 'g'), '')) as pan,
    nullif(regexp_replace(coalesce(x.bank_account, ''), '\s', '', 'g'), '') as bank_account,
    upper(nullif(regexp_replace(coalesce(x.ifsc, ''), '\s', '', 'g'), '')) as ifsc,
    nullif(btrim(x.bank_name), '') as bank_name
  from jsonb_to_recordset(p_rows) as x("_row" int, code text, full_name text, email text, phone text, gender text,
    date_of_birth text, date_of_joining text, department text, designation text, location text, staff_category text,
    post_type text, employment_type text, manager_code text, probation_end text, confirmation_date text,
    personal_email text, blood_group text, marital_status text, uan text, esi_ip text, aadhaar_last4 text,
    pan text, bank_account text, ifsc text, bank_name text)
), c as (
  select r.*, hr._d(dob_t) as dob, hr._d(doj_t) as doj, hr._d(pe_t) as pe, hr._d(cd_t) as cd,
    (select l.id from hr.location l where l.org_id = p_org and lower(l.name) = lower(r.location_t) limit 1) as loc_id,
    count(*) over (partition by lower(r.code)) as dup_code,
    count(r.email) over (partition by r.email) as dup_email
  from r
)
select c.rn, c.code, c.full_name, c.email, c.phone, c.gender, c.dob, c.doj, c.department, c.designation, c.loc_id,
  c.staff_category, c.post_type, coalesce(c.employment_type, 'permanent'), c.manager_code, c.pe, c.cd, c.personal_email,
  c.blood_group, c.marital_status, c.uan, c.esi_ip, c.aadhaar_last4, c.pan, c.bank_account, c.ifsc, c.bank_name,
  nullif(concat_ws('; ',
    case when c.code is null then 'Employee number is missing' when char_length(c.code) > 30 then 'Employee number is longer than 30 characters' end,
    case when c.code is not null and c.dup_code > 1 then 'Employee number appears more than once in the file' end,
    case when c.code is not null and exists (select 1 from hr.employee e where e.org_id = p_org and e.code = c.code) then 'Employee number already exists' end,
    case when c.full_name is null then 'Name is missing' when char_length(c.full_name) > 150 then 'Name is longer than 150 characters' end,
    case when c.email is not null and c.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'Email does not look right' end,
    case when c.email is not null and c.dup_email > 1 then 'Email appears more than once in the file' end,
    case when c.email is not null and exists (select 1 from hr.employee e where e.org_id = p_org and lower(e.email) = c.email) then 'Email is already used by another employee' end,
    case when c.personal_email is not null and c.personal_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'Personal email does not look right' end,
    case when c.phone is not null and char_length(c.phone) > 20 then 'Phone is longer than 20 characters' end,
    case when c.gender is not null and c.gender not in ('female', 'male', 'other') then 'Gender must be female, male or other' end,
    case when c.dob_t is not null and c.dob is null then 'Date of birth must be a real date (DD/MM/YYYY)' end,
    case when c.doj_t is not null and c.doj is null then 'Date of joining must be a real date (DD/MM/YYYY)' end,
    case when c.pe_t is not null and c.pe is null then 'Probation end must be a real date (DD/MM/YYYY)' end,
    case when c.cd_t is not null and c.cd is null then 'Confirmation date must be a real date (DD/MM/YYYY)' end,
    case when c.dob is not null and c.doj is not null and c.doj < c.dob then 'Joining date is before the date of birth' end,
    case when c.department is not null and char_length(c.department) > 120 then 'Department name is too long' end,
    case when c.designation is not null and char_length(c.designation) > 120 then 'Designation name is too long' end,
    case when c.location_t is not null and c.loc_id is null then 'Location "' || left(c.location_t, 60) || '" is not set up' end,
    case when c.staff_category is not null and c.staff_category not in ('teaching', 'non_teaching', 'admin', 'support') then 'Staff category must be teaching, non-teaching, admin or support' end,
    case when c.post_type is not null and c.post_type not in ('aided', 'self_financing', 'contract', 'guest', 'management') then 'Post type must be aided, self-financing, contract, guest or management' end,
    case when c.employment_type is not null and c.employment_type not in ('permanent', 'probation', 'contract', 'intern', 'part_time', 'daily_wage', 'guest', 'visiting') then 'Employment type is not one of the standard types' end,
    case when c.manager_code is not null and c.manager_code = c.code then 'An employee cannot report to themselves' end,
    case when c.manager_code is not null and c.manager_code is distinct from c.code
          and not exists (select 1 from hr.employee e where e.org_id = p_org and e.code = c.manager_code)
          and not exists (select 1 from r r2 where r2.code = c.manager_code)
          and not (c.manager_code = any (coalesce(p_codes, '{}'::text[]))) then 'Reporting manager "' || left(c.manager_code, 30) || '" was not found' end,
    case when c.blood_group is not null and c.blood_group not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') then 'Blood group is not valid' end,
    case when c.marital_status is not null and c.marital_status not in ('single', 'married', 'widowed', 'divorced', 'separated') then 'Marital status is not valid' end,
    case when c.uan is not null and c.uan !~ '^\d{12}$' then 'UAN must be 12 digits' end,
    case when c.esi_ip is not null and c.esi_ip !~ '^(\d{10}|\d{17})$' then 'ESI number must be 10 or 17 digits' end,
    case when c.aadhaar_last4 is not null and c.aadhaar_last4 ~ '^\d{12}$' then 'Enter only the last 4 digits of Aadhaar, never the full number'
         when c.aadhaar_last4 is not null and c.aadhaar_last4 !~ '^\d{4}$' then 'Aadhaar must be the last 4 digits' end,
    case when c.pan is not null and c.pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then 'PAN does not look right' end,
    case when c.bank_account is not null and c.bank_account !~ '^\d{6,20}$' then 'Bank account must be 6 to 20 digits' end,
    case when c.ifsc is not null and c.ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then 'IFSC does not look right' end,
    case when c.bank_name is not null and char_length(c.bank_name) > 100 then 'Bank name is too long' end
  ), '')
from c
$$;

-- Check rows without saving anything. p_codes: every employee number in the whole
-- file, so a manager in another chunk is known. Returns {rows, ok, errors:[{row, message}]}.
create or replace function hr.import_check(p_org uuid, p_rows jsonb, p_codes text[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not hr.can_edit_records(p_org) then raise exception 'Only HR can import employees'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send up to 200 rows at a time'; end if;
  select jsonb_build_object(
    'rows', count(*),
    'ok', count(*) filter (where err is null),
    'errors', coalesce(jsonb_agg(jsonb_build_object('row', rn, 'message', err) order by rn) filter (where err is not null), '[]'::jsonb))
  into v from hr._import_parse(p_org, p_rows, p_codes);
  return v;
end $$;

create or replace function hr.import_start(p_org uuid, p_file text, p_total int)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not hr.can_edit_records(p_org) then raise exception 'Only HR can import employees'; end if;
  insert into hr.import_job (org_id, file_name, total_rows) values (p_org, left(p_file, 200), greatest(coalesce(p_total, 0), 0)) returning id into v_id;
  return v_id;
end $$;

-- Save the good rows of one chunk. Returns {imported, failed, errors:[{row, message}]}.
create or replace function hr.import_chunk(p_job bigint, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j hr.import_job; v_key text; v_total int; v_in int; v_errs jsonb;
begin
  select * into j from hr.import_job where id = p_job for update;
  if not found or not hr.can_edit_records(j.org_id) then raise exception 'Only HR can import employees'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send up to 200 rows at a time'; end if;

  drop table if exists pg_temp.hr_imp;
  create temp table hr_imp on commit drop as select * from hr._import_parse(j.org_id, p_rows);
  select count(*) into v_total from pg_temp.hr_imp;

  -- departments and designations the file names that do not exist yet
  insert into hr.department (org_id, name)
  select j.org_id, min(i.department) from pg_temp.hr_imp i
   where i.err is null and i.department is not null
     and not exists (select 1 from hr.department d where d.org_id = j.org_id and lower(d.name) = lower(i.department))
   group by lower(i.department)
  on conflict do nothing;
  insert into hr.designation (org_id, name)
  select j.org_id, min(i.designation) from pg_temp.hr_imp i
   where i.err is null and i.designation is not null
     and not exists (select 1 from hr.designation d where d.org_id = j.org_id and lower(d.name) = lower(i.designation))
   group by lower(i.designation)
  on conflict do nothing;

  -- a number or email taken a moment ago stops the whole chunk (nothing half-saved)
  insert into hr.employee (org_id, code, full_name, email, phone, gender, date_of_birth, date_of_joining, department_id, designation_id,
                             location_id, staff_category, post_type, employment_type, probation_end, confirmation_date,
                             personal_email, blood_group, marital_status)
    select j.org_id, i.code, i.full_name, i.email, i.phone, i.gender, i.date_of_birth, i.date_of_joining,
           (select d.id from hr.department d where d.org_id = j.org_id and lower(d.name) = lower(i.department) limit 1),
           (select d.id from hr.designation d where d.org_id = j.org_id and lower(d.name) = lower(i.designation) limit 1),
           i.location_id, i.staff_category, i.post_type, i.employment_type, i.probation_end, i.confirmation_date,
           i.personal_email, i.blood_group, i.marital_status
    from pg_temp.hr_imp i where i.err is null;

  -- reporting managers (they may be in this file or already there)
  update hr.employee e set manager_id = m.id
    from pg_temp.hr_imp i join hr.employee m on m.org_id = j.org_id and m.code = i.manager_code
   where i.err is null and i.manager_code is not null and e.org_id = j.org_id and e.code = i.code and m.id <> e.id;

  -- statutory details, PAN and bank encrypted
  v_key := case when exists (select 1 from pg_temp.hr_imp i where i.err is null and (i.pan is not null or i.bank_account is not null or i.ifsc is not null))
                then hr._org_key(j.org_id) end;
  insert into hr.employee_private (org_id, employee_id, uan, esi_ip, aadhaar_last4, pan_masked, bank_account_masked, ifsc_masked, bank_name)
  select j.org_id, e.id, i.uan, i.esi_ip, i.aadhaar_last4, hr._mask(i.pan, 4), hr._mask(i.bank_account, 4),
         case when i.ifsc is null then null else left(i.ifsc, 4) || 'XXXXXXX' end, i.bank_name
    from pg_temp.hr_imp i join hr.employee e on e.org_id = j.org_id and e.code = i.code
   where i.err is null and (i.uan is not null or i.esi_ip is not null or i.aadhaar_last4 is not null or i.pan is not null
                            or i.bank_account is not null or i.ifsc is not null or i.bank_name is not null)
  on conflict do nothing;
  insert into hr.employee_secret (org_id, employee_id, pan_enc, bank_account_enc, ifsc_enc)
  select j.org_id, e.id,
         case when i.pan is null then null else hr._enc(i.pan, v_key) end,
         case when i.bank_account is null then null else hr._enc(i.bank_account, v_key) end,
         case when i.ifsc is null then null else hr._enc(i.ifsc, v_key) end
    from pg_temp.hr_imp i join hr.employee e on e.org_id = j.org_id and e.code = i.code
   where i.err is null and (i.pan is not null or i.bank_account is not null or i.ifsc is not null)
  on conflict do nothing;

  select count(*) filter (where err is null),
         coalesce(jsonb_agg(jsonb_build_object('row', rn, 'message', err) order by rn) filter (where err is not null), '[]'::jsonb)
    into v_in, v_errs from pg_temp.hr_imp;

  update hr.import_job set imported = imported + v_in, failed = failed + (v_total - v_in),
         errors = (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select x from jsonb_array_elements(errors || v_errs) x limit 500) s),
         status = case when imported + v_in + failed + (v_total - v_in) >= total_rows then 'done' else status end,
         finished_at = case when imported + v_in + failed + (v_total - v_in) >= total_rows then now() else finished_at end
   where id = p_job;
  perform hr._pii_log(j.org_id, null, 'import');
  return jsonb_build_object('imported', v_in, 'failed', v_total - v_in, 'errors', v_errs);
end $$;

-- ============================================================ grants
grant select, insert, update, delete on hr.family_member, hr.qualification, hr.past_employment, hr.saved_view,
  hr.letter_template, hr.document to authenticated, service_role;
grant select on hr.employee_private, hr.private_change_request, hr.private_access_log, hr.service_event,
  hr.letter, hr.import_job to authenticated, service_role;
revoke all on hr.employee_secret, hr.private_change_secret, hr.letter_counter from public, anon, authenticated;
revoke insert, update, delete on hr.employee_private, hr.private_change_request, hr.private_access_log, hr.service_event,
  hr.letter, hr.import_job from authenticated;
grant usage, select on all sequences in schema hr to authenticated, service_role;

revoke all on function hr._has_role(uuid, text), hr._d(text), hr._mask(text, int), hr._org_key(uuid), hr._enc(text, text),
  hr._check_statutory(jsonb), hr._fmt_date(date), hr._pii_log(uuid, bigint, text), hr._import_parse(uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function
  hr.can_edit_records(uuid), hr.can_read_private(uuid, bigint), hr.can_reveal(uuid, bigint), hr.can_see_record(uuid, bigint),
  hr.note_private_view(uuid, bigint, text), hr.save_personal(bigint, jsonb), hr.save_statutory(bigint, jsonb),
  hr.reveal_statutory(bigint), hr.request_private_change(uuid, jsonb), hr.decide_private_change(bigint, boolean, text),
  hr.add_service_event(bigint, text, date, text, text, text, text, date, text, bigint, bigint, bigint),
  hr.seed_letter_templates(uuid), hr.issue_letter(bigint, bigint, jsonb, date),
  hr.import_check(uuid, jsonb, text[]), hr.import_start(uuid, text, int), hr.import_chunk(bigint, jsonb)
  to authenticated, service_role;

commit;
