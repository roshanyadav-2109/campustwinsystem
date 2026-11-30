-- Eternity HR, phase 6: recruitment, onboarding, appraisal, promotion files, training.
--
--   Recruitment  requisition (with approval) -> opening -> public careers page ->
--                applicant + application (resume in private storage) -> pipeline stages ->
--                interviews with panel scores -> offer letter -> hired = employee
--                (the employee's "joined" service entry comes from the existing trigger).
--   Onboarding   checklist templates (tasks per role, documents to collect, due days),
--                tasks per new employee.
--   Appraisal    cycles, goals, self review, manager review, optional second reviewer,
--                calibration, final rating, final letter.
--   Promotion    CAS-style files: template (scored or no-score format, both editable),
--                claims, evidence in private storage, committee stages, outcome writes a
--                'promoted' service entry and keeps a pay revision hook for payroll.
--   Training     programmes attended, FDPs, certificates.
--   DPDP         retention of rejected candidates (auto-purge), consent on the careers
--                form, erase on request; the files go to a queue the app drains.
--
-- Who may do what: HR = hr.can_edit_records (HR Head / HR Executive). A panel member sees
-- only the applications whose interviews they sit on; a committee member only the cases
-- they review; a manager only their team's appraisals. Payroll and Accounts see none of it.
-- Row security is on everywhere; changes that need rules go through functions.
-- Idempotent: safe to run twice.

begin;

-- ============================================================ settings
create or replace function hr._default_consent() returns text language sql immutable set search_path = '' as $$
  select 'I agree that this organisation may keep and use the details and resume I submit to consider me for jobs, and may contact me about them. I understand they are deleted after the retention period and that I can ask for them to be erased at any time.'::text
$$;

create table if not exists hr.recruit_settings (
  org_id              uuid primary key references core.organisation(id) on delete cascade,
  careers_enabled     boolean not null default true,
  require_requisition boolean not null default false,
  retention_months    integer not null default 12 check (retention_months between 1 and 120),
  consent_text        text not null default hr._default_consent() check (char_length(consent_text) between 10 and 1500),
  intro_text          text check (intro_text is null or char_length(intro_text) <= 1000),
  updated_at          timestamptz not null default now()
);

-- ============================================================ switch points
-- A panel member of an interview for this application.
create or replace function hr._panel_app(p_org uuid, p_app bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from hr.interview i join hr.interview_panel ip on ip.org_id = i.org_id and ip.interview_id = i.id
                  where i.org_id = p_org and i.application_id = p_app and ip.employee_id = hr.my_employee(p_org));
end $$;

-- The manager's side of a goal: its reviewers always; the employee only once the review is final.
create or replace function hr._goal_rating_visible(p_org uuid, p_goal bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org);
begin
  if v_me is null then return false; end if;
  return exists (select 1 from hr.goal g join hr.review r on r.org_id = g.org_id and r.cycle_id = g.cycle_id and r.employee_id = g.employee_id
                  where g.org_id = p_org and g.id = p_goal
                    and (r.reviewer_id = v_me or r.reviewer2_id = v_me or (r.status = 'final' and g.employee_id = v_me)));
end $$;

create or replace function hr._is_manager_of(p_org uuid, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.employee e where e.org_id = p_org and e.id = p_employee and e.manager_id = hr.my_employee(p_org))
$$;

-- ============================================================ letter kinds
do $k$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'hr.letter_template'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%salary_certificate%';
  if c is not null then execute format('alter table hr.letter_template drop constraint %I', c); end if;
  if not exists (select 1 from pg_constraint where conrelid = 'hr.letter_template'::regclass and conname = 'letter_template_kind_v2') then
    alter table hr.letter_template add constraint letter_template_kind_v2
      check (kind in ('appointment', 'confirmation', 'experience', 'relieving', 'salary_certificate', 'other', 'offer', 'appraisal'));
  end if;
end $k$;

-- ============================================================ recruitment
create table if not exists hr.requisition (
  id                    bigint generated always as identity primary key,
  org_id                uuid not null references core.organisation(id) on delete cascade,
  title                 text not null check (char_length(btrim(title)) between 1 and 150),
  department_id         bigint,
  designation_id        bigint,
  location_id           bigint,
  positions             integer not null default 1 check (positions between 1 and 500),
  employment_type       text not null default 'permanent' check (employment_type in ('permanent', 'probation', 'contract', 'intern', 'part_time', 'daily_wage', 'guest', 'visiting')),
  staff_category        text check (staff_category is null or staff_category in ('teaching', 'non_teaching', 'admin', 'support')),
  justification         text check (justification is null or char_length(justification) <= 1500),
  needed_by             date,
  status                text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by          uuid default auth.uid(),
  requested_employee_id bigint,
  decided_by            uuid,
  decided_at            timestamptz,
  decision_note         text check (decision_note is null or char_length(decision_note) <= 500),
  created_at            timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, department_id)  references hr.department (org_id, id)  on delete set null (department_id) deferrable initially deferred,
  foreign key (org_id, designation_id) references hr.designation (org_id, id) on delete set null (designation_id) deferrable initially deferred,
  foreign key (org_id, location_id)    references hr.location (org_id, id)    on delete set null (location_id) deferrable initially deferred
);
create index if not exists requisition_org on hr.requisition (org_id, status, created_at desc);

create table if not exists hr.opening (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  requisition_id  bigint,
  title           text not null check (char_length(btrim(title)) between 1 and 150),
  department_id   bigint,
  designation_id  bigint,
  location_id     bigint,
  employment_type text not null default 'permanent' check (employment_type in ('permanent', 'probation', 'contract', 'intern', 'part_time', 'daily_wage', 'guest', 'visiting')),
  staff_category  text check (staff_category is null or staff_category in ('teaching', 'non_teaching', 'admin', 'support')),
  post_type       text check (post_type is null or post_type in ('aided', 'self_financing', 'contract', 'guest', 'management')),
  description     text check (description is null or char_length(description) <= 8000),
  requirements    text check (requirements is null or char_length(requirements) <= 4000),
  positions       integer not null default 1 check (positions between 1 and 500),
  status          text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  is_public       boolean not null default true,
  closes_on       date,
  closed_at       timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, requisition_id) references hr.requisition (org_id, id) on delete set null (requisition_id) deferrable initially deferred,
  foreign key (org_id, department_id)  references hr.department (org_id, id)  on delete set null (department_id) deferrable initially deferred,
  foreign key (org_id, designation_id) references hr.designation (org_id, id) on delete set null (designation_id) deferrable initially deferred,
  foreign key (org_id, location_id)    references hr.location (org_id, id)    on delete set null (location_id) deferrable initially deferred
);
create index if not exists opening_org on hr.opening (org_id, status);

-- An opening goes live only from an approved requisition (or without one, unless the
-- organisation insists on a requisition).
create or replace function hr.opening_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r hr.requisition; v_req boolean;
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open') then
    if new.requisition_id is not null then
      select * into r from hr.requisition where org_id = new.org_id and id = new.requisition_id;
      if r.id is null or r.status <> 'approved' then raise exception 'The requisition for this opening is not approved yet'; end if;
    else
      select s.require_requisition into v_req from hr.recruit_settings s where s.org_id = new.org_id;
      if coalesce(v_req, false) then raise exception 'This organisation needs an approved requisition before an opening can go live'; end if;
    end if;
  end if;
  if new.status = 'closed' and (tg_op = 'INSERT' or old.status is distinct from 'closed') then new.closed_at := now(); end if;
  if new.status <> 'closed' then new.closed_at := null; end if;
  return new;
end $$;
drop trigger if exists opening_check on hr.opening;
create trigger opening_check before insert or update on hr.opening for each row execute function hr.opening_check();

create table if not exists hr.applicant (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  full_name        text not null check (char_length(btrim(full_name)) between 1 and 150),
  email            text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  phone            text check (phone is null or char_length(phone) <= 20),
  current_employer text check (current_employer is null or char_length(current_employer) <= 150),
  experience_years numeric(4,1) check (experience_years is null or experience_years between 0 and 60),
  qualification    text check (qualification is null or char_length(qualification) <= 200),
  source           text not null default 'careers' check (source in ('careers', 'referral', 'walk_in', 'agency', 'other')),
  consent_at       timestamptz not null,
  consent_text     text not null check (char_length(consent_text) between 1 and 1500),
  created_at       timestamptz not null default now(),
  unique (org_id, id)
);
create unique index if not exists applicant_org_email on hr.applicant (org_id, lower(email));

create table if not exists hr.application (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  opening_id       bigint not null,
  applicant_id     bigint not null,
  stage            text not null default 'applied' check (stage in ('applied', 'screening', 'shortlisted', 'interview', 'selected', 'offered', 'hired', 'rejected', 'withdrawn')),
  stage_changed_at timestamptz not null default now(),
  cover_note       text check (cover_note is null or char_length(cover_note) <= 2000),
  resume_key       text check (resume_key is null or (char_length(resume_key) <= 300 and resume_key !~ '\.\.')),
  resume_type      text check (resume_type is null or char_length(resume_type) <= 100),
  resume_size      bigint check (resume_size is null or resume_size between 0 and 20971520),
  reject_reason    text check (reject_reason is null or char_length(reject_reason) <= 300),
  hired_employee_id bigint,
  created_at       timestamptz not null default now(),
  unique (org_id, id),
  unique (opening_id, applicant_id),
  foreign key (org_id, opening_id)   references hr.opening (org_id, id)   on delete cascade deferrable initially deferred,
  foreign key (org_id, applicant_id) references hr.applicant (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, hired_employee_id) references hr.employee (org_id, id) on delete set null (hired_employee_id) deferrable initially deferred
);
create index if not exists application_opening on hr.application (opening_id, stage);
create index if not exists application_applicant on hr.application (applicant_id);
create index if not exists application_purge on hr.application (org_id, stage, stage_changed_at);
do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'application_resume_prefix' and conrelid = 'hr.application'::regclass) then
    alter table hr.application add constraint application_resume_prefix
      check (resume_key is null or resume_key like 'hr/' || org_id::text || '/recruit/%');
  end if;
end $c$;

create table if not exists hr.interview (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null,
  kind           text not null default 'interview' check (kind in ('interview', 'demo_lecture', 'written_test', 'hr_round')),
  round_name     text check (round_name is null or char_length(round_name) <= 80),
  scheduled_at   timestamptz not null,
  duration_min   integer not null default 30 check (duration_min between 5 and 600),
  mode           text not null default 'in_person' check (mode in ('in_person', 'online', 'phone')),
  venue          text check (venue is null or char_length(venue) <= 300),
  status         text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, application_id) references hr.application (org_id, id) on delete cascade deferrable initially deferred
);
create index if not exists interview_app on hr.interview (application_id);
create index if not exists interview_when on hr.interview (org_id, scheduled_at);

create table if not exists hr.interview_panel (
  org_id         uuid not null,
  interview_id   bigint not null,
  employee_id    bigint not null,
  score          numeric(3,1) check (score is null or score between 0 and 10),
  recommendation text check (recommendation is null or recommendation in ('strong_yes', 'yes', 'maybe', 'no')),
  comments       text check (comments is null or char_length(comments) <= 2000),
  submitted_at   timestamptz,
  primary key (interview_id, employee_id),
  foreign key (org_id, interview_id) references hr.interview (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, employee_id)  references hr.employee (org_id, id) on delete cascade deferrable initially deferred
);
create index if not exists interview_panel_emp on hr.interview_panel (employee_id);

create table if not exists hr.offer (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null,
  number         text not null,
  template_id    bigint,
  designation_id bigint,
  department_id  bigint,
  location_id    bigint,
  employment_type text not null default 'permanent' check (employment_type in ('permanent', 'probation', 'contract', 'intern', 'part_time', 'daily_wage', 'guest', 'visiting')),
  staff_category text check (staff_category is null or staff_category in ('teaching', 'non_teaching', 'admin', 'support')),
  post_type      text check (post_type is null or post_type in ('aided', 'self_financing', 'contract', 'guest', 'management')),
  joining_on     date not null,
  ctc_text       text check (ctc_text is null or char_length(ctc_text) <= 200),
  valid_till     date,
  subject        text,
  body           text not null,
  status         text not null default 'issued' check (status in ('issued', 'accepted', 'declined', 'withdrawn')),
  issued_on      date not null,
  decided_on     date,
  issued_by      uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, number),
  foreign key (org_id, application_id) references hr.application (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, template_id)    references hr.letter_template (org_id, id) on delete set null (template_id) deferrable initially deferred
);
create unique index if not exists offer_one_live on hr.offer (application_id) where status in ('issued', 'accepted');

create table if not exists hr.offer_counter (
  org_id  uuid not null references core.organisation(id) on delete cascade,
  year    integer not null,
  last_no integer not null default 0,
  primary key (org_id, year)
);

-- Careers-form attempts, kept for two days to slow spam. Only a salted hash of the address.
create table if not exists hr.apply_attempt (
  id      bigint generated always as identity primary key,
  org_id  uuid not null references core.organisation(id) on delete cascade,
  ip_hash text not null,
  at      timestamptz not null default now()
);
create index if not exists apply_attempt_ip on hr.apply_attempt (org_id, ip_hash, at desc);
create index if not exists apply_attempt_at on hr.apply_attempt (at);

-- Files whose rows were purged; the app deletes them from private storage and clears the line.
create table if not exists hr.storage_purge (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  storage_key text not null unique,
  created_at  timestamptz not null default now()
);

-- ============================================================ onboarding
create table if not exists hr.onboarding_template (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 100),
  staff_category text check (staff_category is null or staff_category in ('teaching', 'non_teaching', 'admin', 'support')),
  active         boolean not null default true,
  unique (org_id, name),
  unique (org_id, id)
);

create table if not exists hr.onboarding_template_task (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  template_id    bigint not null,
  title          text not null check (char_length(btrim(title)) between 1 and 150),
  detail         text check (detail is null or char_length(detail) <= 500),
  assignee_role  text not null default 'hr' check (assignee_role in ('employee', 'manager', 'hr', 'it', 'admin', 'accounts')),
  due_after_days integer not null default 0 check (due_after_days between -60 and 365),
  document_kind  text check (document_kind is null or document_kind in ('resume', 'offer_letter', 'appointment_letter', 'id_proof', 'address_proof', 'education',
                                                                       'experience', 'pan_card', 'bank_proof', 'medical', 'photo', 'other')),
  sort           integer not null default 0,
  unique (org_id, id),
  foreign key (org_id, template_id) references hr.onboarding_template (org_id, id) on delete cascade deferrable initially deferred
);
create index if not exists onboarding_tt_template on hr.onboarding_template_task (template_id, sort);

create table if not exists hr.onboarding_task (
  id                   bigint generated always as identity primary key,
  org_id               uuid not null,
  employee_id          bigint not null,
  template_id          bigint,
  title                text not null check (char_length(btrim(title)) between 1 and 150),
  detail               text check (detail is null or char_length(detail) <= 500),
  assignee_role        text not null default 'hr' check (assignee_role in ('employee', 'manager', 'hr', 'it', 'admin', 'accounts')),
  assignee_employee_id bigint,
  due_on               date,
  document_kind        text check (document_kind is null or char_length(document_kind) <= 30),
  status               text not null default 'pending' check (status in ('pending', 'done', 'skipped')),
  note                 text check (note is null or char_length(note) <= 300),
  done_by              uuid,
  done_at              timestamptz,
  sort                 integer not null default 0,
  created_at           timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, template_id) references hr.onboarding_template (org_id, id) on delete set null (template_id) deferrable initially deferred,
  foreign key (org_id, assignee_employee_id) references hr.employee (org_id, id) on delete set null (assignee_employee_id) deferrable initially deferred
);
create index if not exists onboarding_task_emp on hr.onboarding_task (employee_id, status);
create index if not exists onboarding_task_assignee on hr.onboarding_task (assignee_employee_id) where assignee_employee_id is not null;

-- ============================================================ appraisal
create table if not exists hr.review_cycle (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  name               text not null check (char_length(btrim(name)) between 1 and 100),
  period_start       date not null,
  period_end         date not null,
  stage              text not null default 'goals' check (stage in ('goals', 'self', 'manager', 'calibration', 'closed')),
  scale_max          smallint not null default 5 check (scale_max between 3 and 10),
  rating_labels      text[],
  use_reviewer       boolean not null default false,
  calibrate          boolean not null default true,
  staff_category     text check (staff_category is null or staff_category in ('teaching', 'non_teaching', 'admin', 'support')),
  letter_template_id bigint,
  created_at         timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, name),
  check (period_end >= period_start),
  foreign key (org_id, letter_template_id) references hr.letter_template (org_id, id) on delete set null (letter_template_id) deferrable initially deferred
);

create table if not exists hr.review (
  id               bigint generated always as identity primary key,
  org_id           uuid not null,
  cycle_id         bigint not null,
  employee_id      bigint not null,
  reviewer_id      bigint,
  reviewer2_id     bigint,
  status           text not null default 'open' check (status in ('open', 'final')),
  self_rating      numeric(3,1) check (self_rating is null or self_rating >= 0),
  self_comment     text check (self_comment is null or char_length(self_comment) <= 3000),
  self_at          timestamptz,
  mgr_rating       numeric(3,1) check (mgr_rating is null or mgr_rating >= 0),
  mgr_comment      text check (mgr_comment is null or char_length(mgr_comment) <= 3000),
  mgr_at           timestamptz,
  rev2_rating      numeric(3,1) check (rev2_rating is null or rev2_rating >= 0),
  rev2_comment     text check (rev2_comment is null or char_length(rev2_comment) <= 3000),
  rev2_at          timestamptz,
  final_rating     numeric(3,1) check (final_rating is null or final_rating >= 0),
  final_comment    text check (final_comment is null or char_length(final_comment) <= 2000),
  calibration_note text check (calibration_note is null or char_length(calibration_note) <= 1000),
  letter_id        bigint,
  created_at       timestamptz not null default now(),
  unique (org_id, id),
  unique (cycle_id, employee_id),
  foreign key (org_id, cycle_id)     references hr.review_cycle (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, employee_id)  references hr.employee (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, reviewer_id)  references hr.employee (org_id, id) on delete set null (reviewer_id) deferrable initially deferred,
  foreign key (org_id, reviewer2_id) references hr.employee (org_id, id) on delete set null (reviewer2_id) deferrable initially deferred,
  foreign key (letter_id) references hr.letter (id) on delete set null
);
create index if not exists review_reviewer on hr.review (reviewer_id) where reviewer_id is not null;
create index if not exists review_reviewer2 on hr.review (reviewer2_id) where reviewer2_id is not null;
create index if not exists review_employee on hr.review (employee_id);

create table if not exists hr.goal (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  cycle_id     bigint not null,
  employee_id  bigint not null,
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  detail       text check (detail is null or char_length(detail) <= 1000),
  target       text check (target is null or char_length(target) <= 300),
  weight       numeric(5,2) not null default 0 check (weight between 0 and 100),
  self_score   numeric(3,1) check (self_score is null or self_score >= 0),
  self_comment text check (self_comment is null or char_length(self_comment) <= 1000),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, cycle_id)    references hr.review_cycle (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade deferrable initially deferred
);
create index if not exists goal_cycle_emp on hr.goal (cycle_id, employee_id);

-- The manager's side of a goal, kept apart so the employee sees it only once the review is final.
create table if not exists hr.goal_rating (
  org_id          uuid not null,
  goal_id         bigint not null primary key,
  manager_score   numeric(3,1) check (manager_score is null or manager_score >= 0),
  manager_comment text check (manager_comment is null or char_length(manager_comment) <= 1000),
  rated_by        uuid default auth.uid(),
  rated_at        timestamptz not null default now(),
  foreign key (org_id, goal_id) references hr.goal (org_id, id) on delete cascade deferrable initially deferred
);

-- ============================================================ promotion files
create table if not exists hr.promotion_template (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  format      text not null default 'custom' check (format in ('api', 'qualitative', 'custom')),
  from_level  text check (from_level is null or char_length(from_level) <= 120),
  to_level    text check (to_level is null or char_length(to_level) <= 120),
  min_years   numeric(4,1) not null default 0 check (min_years between 0 and 40),
  note        text check (note is null or char_length(note) <= 1000),
  -- [{"key":"cat1","title":"...","kind":"score"|"narrative","min":75,"max":null}]
  sections    jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  -- ["Completed orientation and refresher courses", ...]: declared by the claimant, checked by HR
  rules       jsonb not null default '[]'::jsonb check (jsonb_typeof(rules) = 'array'),
  -- [{"name":"Head of department"}, ...]: committee stages in order
  stages      jsonb not null default '[]'::jsonb check (jsonb_typeof(stages) = 'array'),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);

create table if not exists hr.promotion_case (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null,
  template_id        bigint,
  employee_id        bigint not null,
  snapshot           jsonb not null,                      -- the template as it was when the file was opened
  from_level         text,
  to_level           text,
  level_since        date not null,
  years_in_level     numeric(4,1) not null default 0,
  eligible           boolean not null default true,
  override_note      text check (override_note is null or char_length(override_note) <= 500),
  claims             jsonb not null default '{}'::jsonb check (jsonb_typeof(claims) = 'object'),
  rule_checks        jsonb not null default '{}'::jsonb check (jsonb_typeof(rule_checks) = 'object'),
  status             text not null default 'draft' check (status in ('draft', 'submitted', 'committee', 'recommended', 'approved', 'rejected', 'withdrawn')),
  current_stage      integer not null default 0,
  submitted_at       timestamptz,
  outcome_on         date,
  order_ref          text check (order_ref is null or char_length(order_ref) <= 100),
  outcome_note       text check (outcome_note is null or char_length(outcome_note) <= 500),
  to_designation_id  bigint,
  new_pay_level      text check (new_pay_level is null or char_length(new_pay_level) <= 120),
  pay_revision_status text check (pay_revision_status is null or pay_revision_status in ('draft', 'taken')),
  decided_by         uuid,
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, template_id) references hr.promotion_template (org_id, id) on delete set null (template_id) deferrable initially deferred,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, to_designation_id) references hr.designation (org_id, id) on delete set null (to_designation_id) deferrable initially deferred
);
create unique index if not exists promotion_one_open on hr.promotion_case (employee_id) where status in ('draft', 'submitted', 'committee', 'recommended');

create table if not exists hr.promotion_evidence (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  case_id      bigint not null,
  section_key  text check (section_key is null or char_length(section_key) <= 40),
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  storage_key  text not null check (char_length(storage_key) <= 300 and storage_key !~ '\.\.'),
  content_type text check (content_type is null or char_length(content_type) <= 100),
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  added_by     uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (storage_key),
  foreign key (org_id, case_id) references hr.promotion_case (org_id, id) on delete cascade deferrable initially deferred,
  check (storage_key like 'hr/' || org_id::text || '/promo/' || case_id::text || '/%')
);
create index if not exists promotion_evidence_case on hr.promotion_evidence (case_id);

create table if not exists hr.promotion_review (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  case_id     bigint not null,
  stage_no    integer not null check (stage_no >= 1),
  reviewer_id bigint not null,
  decision    text not null default 'pending' check (decision in ('pending', 'recommend', 'not_recommend')),
  comment     text check (comment is null or char_length(comment) <= 2000),
  scores      jsonb not null default '{}'::jsonb check (jsonb_typeof(scores) = 'object'),
  decided_at  timestamptz,
  unique (case_id, stage_no, reviewer_id),
  foreign key (org_id, case_id)     references hr.promotion_case (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, reviewer_id) references hr.employee (org_id, id) on delete cascade deferrable initially deferred
);
create index if not exists promotion_review_rev on hr.promotion_review (reviewer_id);

-- ============================================================ training
create table if not exists hr.training (
  id              bigint generated always as identity primary key,
  org_id          uuid not null,
  employee_id     bigint not null,
  title           text not null check (char_length(btrim(title)) between 1 and 200),
  kind            text not null default 'workshop' check (kind in ('fdp', 'workshop', 'conference', 'seminar', 'course', 'orientation', 'refresher', 'other')),
  provider        text check (provider is null or char_length(provider) <= 200),
  from_date       date not null,
  to_date         date,
  hours           numeric(6,1) check (hours is null or hours between 0 and 5000),
  mode            text not null default 'offline' check (mode in ('offline', 'online')),
  certificate_key text check (certificate_key is null or (char_length(certificate_key) <= 300 and certificate_key !~ '\.\.')),
  certificate_type text check (certificate_type is null or char_length(certificate_type) <= 100),
  verified_by     uuid,
  verified_at     timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade deferrable initially deferred,
  check (to_date is null or to_date >= from_date),
  check (certificate_key is null or certificate_key like 'hr/' || org_id::text || '/' || employee_id::text || '/%')
);
create index if not exists training_emp on hr.training (employee_id, from_date desc);
create index if not exists training_org on hr.training (org_id, from_date desc);

-- ============================================================ row security
alter table hr.recruit_settings          enable row level security;
alter table hr.requisition               enable row level security;
alter table hr.opening                   enable row level security;
alter table hr.applicant                 enable row level security;
alter table hr.application               enable row level security;
alter table hr.interview                 enable row level security;
alter table hr.interview_panel           enable row level security;
alter table hr.offer                     enable row level security;
alter table hr.offer_counter             enable row level security;
alter table hr.apply_attempt             enable row level security;
alter table hr.storage_purge             enable row level security;
alter table hr.onboarding_template       enable row level security;
alter table hr.onboarding_template_task  enable row level security;
alter table hr.onboarding_task           enable row level security;
alter table hr.review_cycle              enable row level security;
alter table hr.review                    enable row level security;
alter table hr.goal                      enable row level security;
alter table hr.goal_rating               enable row level security;
alter table hr.promotion_template        enable row level security;
alter table hr.promotion_case            enable row level security;
alter table hr.promotion_evidence        enable row level security;
alter table hr.promotion_review          enable row level security;
alter table hr.training                  enable row level security;

-- settings, openings: HR
drop policy if exists recruit_settings_all on hr.recruit_settings;
create policy recruit_settings_all on hr.recruit_settings for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));

drop policy if exists requisition_read on hr.requisition;
create policy requisition_read on hr.requisition for select to authenticated
  using (hr.can_edit_records(org_id) or requested_by = auth.uid());

drop policy if exists opening_read on hr.opening;
create policy opening_read on hr.opening for select to authenticated
  using (hr.can_edit_records(org_id) or exists (
    select 1 from hr.application a where a.org_id = opening.org_id and a.opening_id = opening.id and hr._panel_app(a.org_id, a.id)));
drop policy if exists opening_write on hr.opening;
create policy opening_write on hr.opening for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));

-- candidates: HR, and the panel members of that very application
drop policy if exists application_read on hr.application;
create policy application_read on hr.application for select to authenticated
  using (hr.can_edit_records(org_id) or hr._panel_app(org_id, id));
drop policy if exists applicant_read on hr.applicant;
create policy applicant_read on hr.applicant for select to authenticated
  using (hr.can_edit_records(org_id) or exists (
    select 1 from hr.application a where a.org_id = applicant.org_id and a.applicant_id = applicant.id and hr._panel_app(a.org_id, a.id)));

drop policy if exists interview_read on hr.interview;
create policy interview_read on hr.interview for select to authenticated
  using (hr.can_edit_records(org_id) or hr._panel_app(org_id, application_id));
drop policy if exists interview_write on hr.interview;
create policy interview_write on hr.interview for update to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));

-- a panel member sees only their own scoring row until HR reads them all
drop policy if exists interview_panel_read on hr.interview_panel;
create policy interview_panel_read on hr.interview_panel for select to authenticated
  using (hr.can_edit_records(org_id) or employee_id = hr.my_employee(org_id));

drop policy if exists offer_read on hr.offer;
create policy offer_read on hr.offer for select to authenticated using (hr.can_edit_records(org_id));

-- onboarding
drop policy if exists onboarding_template_all on hr.onboarding_template;
create policy onboarding_template_all on hr.onboarding_template for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));
drop policy if exists onboarding_tt_all on hr.onboarding_template_task;
create policy onboarding_tt_all on hr.onboarding_template_task for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));
drop policy if exists onboarding_task_read on hr.onboarding_task;
create policy onboarding_task_read on hr.onboarding_task for select to authenticated
  using (hr.can_edit_records(org_id) or employee_id = hr.my_employee(org_id) or assignee_employee_id = hr.my_employee(org_id)
         or (assignee_role = 'accounts' and hr.has_role(org_id, 'accounts')));
drop policy if exists onboarding_task_hr on hr.onboarding_task;
create policy onboarding_task_hr on hr.onboarding_task for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));

-- appraisal: payroll and accounts never see it
drop policy if exists review_cycle_read on hr.review_cycle;
create policy review_cycle_read on hr.review_cycle for select to authenticated
  using (org_id in (select hr.my_orgs()));
drop policy if exists review_cycle_write on hr.review_cycle;
create policy review_cycle_write on hr.review_cycle for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));
drop policy if exists review_read on hr.review;
create policy review_read on hr.review for select to authenticated
  using (hr.can_edit_records(org_id) or reviewer_id = hr.my_employee(org_id) or reviewer2_id = hr.my_employee(org_id));
drop policy if exists goal_read on hr.goal;
create policy goal_read on hr.goal for select to authenticated
  using (hr.can_edit_records(org_id) or employee_id = hr.my_employee(org_id)
         or exists (select 1 from hr.review r where r.org_id = goal.org_id and r.cycle_id = goal.cycle_id and r.employee_id = goal.employee_id
                      and (r.reviewer_id = hr.my_employee(r.org_id) or r.reviewer2_id = hr.my_employee(r.org_id))));
drop policy if exists goal_rating_read on hr.goal_rating;
create policy goal_rating_read on hr.goal_rating for select to authenticated
  using (hr.can_edit_records(org_id) or hr._goal_rating_visible(org_id, goal_id));

-- promotion files
drop policy if exists promotion_template_read on hr.promotion_template;
create policy promotion_template_read on hr.promotion_template for select to authenticated
  using (org_id in (select hr.my_orgs()));
drop policy if exists promotion_template_write on hr.promotion_template;
create policy promotion_template_write on hr.promotion_template for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));
drop policy if exists promotion_case_read on hr.promotion_case;
create policy promotion_case_read on hr.promotion_case for select to authenticated
  using (hr.can_edit_records(org_id) or employee_id = hr.my_employee(org_id)
         or exists (select 1 from hr.promotion_review v where v.org_id = promotion_case.org_id and v.case_id = promotion_case.id
                      and v.reviewer_id = hr.my_employee(v.org_id)));
drop policy if exists promotion_evidence_read on hr.promotion_evidence;
create policy promotion_evidence_read on hr.promotion_evidence for select to authenticated
  using (hr.can_edit_records(org_id)
         or exists (select 1 from hr.promotion_case c where c.org_id = promotion_evidence.org_id and c.id = promotion_evidence.case_id
                      and c.employee_id = hr.my_employee(c.org_id))
         or exists (select 1 from hr.promotion_review v where v.org_id = promotion_evidence.org_id and v.case_id = promotion_evidence.case_id
                      and v.reviewer_id = hr.my_employee(v.org_id)));
drop policy if exists promotion_review_read on hr.promotion_review;
create policy promotion_review_read on hr.promotion_review for select to authenticated
  using (hr.can_edit_records(org_id) or reviewer_id = hr.my_employee(org_id));

-- training: HR, the person, their manager read; HR or the person (while unverified) write
drop policy if exists training_read on hr.training;
create policy training_read on hr.training for select to authenticated
  using (hr.can_see_record(org_id, employee_id) or hr._is_manager_of(org_id, employee_id));
drop policy if exists training_hr on hr.training;
create policy training_hr on hr.training for all to authenticated
  using (hr.can_edit_records(org_id)) with check (hr.can_edit_records(org_id));
drop policy if exists training_self_add on hr.training;
create policy training_self_add on hr.training for insert to authenticated
  with check (employee_id = hr.my_employee(org_id) and verified_at is null and verified_by is null);
drop policy if exists training_self_edit on hr.training;
create policy training_self_edit on hr.training for update to authenticated
  using (employee_id = hr.my_employee(org_id) and verified_at is null)
  with check (employee_id = hr.my_employee(org_id) and verified_at is null and verified_by is null);
drop policy if exists training_self_del on hr.training;
create policy training_self_del on hr.training for delete to authenticated
  using (employee_id = hr.my_employee(org_id) and verified_at is null);

-- ============================================================ requisitions
create or replace function hr.raise_requisition(
  p_org uuid, p_title text, p_department bigint, p_designation bigint, p_location bigint, p_positions integer,
  p_type text, p_category text, p_justification text, p_needed_by date)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (hr.can_edit_records(p_org) or hr.has_role(p_org, 'approver')) then
    raise exception 'Only HR and people with a team can raise a requisition';
  end if;
  insert into hr.requisition (org_id, title, department_id, designation_id, location_id, positions, employment_type, staff_category,
                              justification, needed_by, requested_by, requested_employee_id)
  values (p_org, btrim(coalesce(p_title, '')), p_department, p_designation, p_location, coalesce(p_positions, 1),
          coalesce(nullif(p_type, ''), 'permanent'), nullif(p_category, ''), nullif(btrim(p_justification), ''), p_needed_by,
          auth.uid(), hr.my_employee(p_org))
  returning id into v_id;
  return v_id;
end $$;

-- HR Head or the account owner decides, and never their own request (unless nobody else could).
create or replace function hr.decide_requisition(p_id bigint, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r hr.requisition; v_other boolean;
begin
  select * into r from hr.requisition where id = p_id for update;
  if not found then raise exception 'Requisition not found'; end if;
  if not (hr.has_role(r.org_id, 'hr_head') or hr.has_role(r.org_id, 'owner')) then
    raise exception 'Only the HR Head or the account owner can decide a requisition';
  end if;
  if r.status <> 'pending' then raise exception 'This requisition has already been decided'; end if;
  if r.requested_by = auth.uid() then
    select exists (select 1 from hr.role_grant g where g.org_id = r.org_id and g.role = 'hr_head' and g.user_id <> auth.uid())
        or exists (select 1 from core.membership m where m.org_id = r.org_id and m.role = 'owner' and m.status = 'active' and m.user_id <> auth.uid())
      into v_other;
    if v_other then raise exception 'You cannot decide your own requisition; ask another approver'; end if;
  end if;
  update hr.requisition set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_id;
end $$;

create or replace function hr.cancel_requisition(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.requisition;
begin
  select * into r from hr.requisition where id = p_id for update;
  if not found or not coalesce(hr.can_edit_records(r.org_id) or r.requested_by = auth.uid(), false) then raise exception 'You cannot cancel this requisition'; end if;
  if r.status <> 'pending' then raise exception 'Only a waiting requisition can be cancelled'; end if;
  update hr.requisition set status = 'cancelled' where id = p_id;
end $$;

-- ============================================================ public careers page
-- Service role only. Only whitelisted fields; nothing about applicants.
create or replace function hr._careers_org(p_sub text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.org_id from hr.settings s join core.organisation o on o.id = s.org_id
   where lower(s.sub_address) = lower(p_sub) and o.status = 'active' and hr.subscribed(s.org_id) and hr.writable(s.org_id)
     and coalesce((select rs.careers_enabled from hr.recruit_settings rs where rs.org_id = s.org_id), true)
$$;

create or replace function hr.public_careers(p_sub text, p_opening bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := hr._careers_org(p_sub); s hr.settings; rs hr.recruit_settings; v jsonb;
begin
  if v_org is null then return null; end if;
  select * into s from hr.settings where org_id = v_org;
  select * into rs from hr.recruit_settings where org_id = v_org;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', op.id, 'title', op.title, 'department', d.name, 'location', l.name,
      'type', op.employment_type, 'closes_on', op.closes_on,
      'description', case when p_opening = op.id then op.description end,
      'requirements', case when p_opening = op.id then op.requirements end) order by op.created_at desc), '[]'::jsonb)
    into v
    from hr.opening op
    left join hr.department d on d.org_id = op.org_id and d.id = op.department_id
    left join hr.location l on l.org_id = op.org_id and l.id = op.location_id
   where op.org_id = v_org and op.status = 'open' and op.is_public
     and (op.closes_on is null or op.closes_on >= hr.today())
     and (p_opening is null or op.id = p_opening);
  return jsonb_build_object(
    'org_id', v_org, 'name', s.brand_name, 'colour', s.colour, 'has_logo', s.logo_data is not null, 'logo_version', s.logo_version, 'sub', s.sub_address,
    'intro', rs.intro_text,
    'consent', coalesce(rs.consent_text, hr._default_consent()),
    'openings', v);
end $$;

-- One application. Always returns {ok, application_id, org_id} or {error}; failed attempts are
-- counted too (so nothing here raises: a raise would roll the count back).
create or replace function hr.public_apply(
  p_sub text, p_opening bigint, p_name text, p_email text, p_phone text, p_employer text, p_exp numeric, p_qual text,
  p_cover text, p_consent boolean, p_ip text, p_resume_key text, p_resume_type text, p_resume_size bigint, p_trap text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_hash text; op hr.opening; v_app bigint; v_ap bigint; v_consent text; v_email text := lower(btrim(coalesce(p_email, '')));
begin
  v_org := hr._careers_org(p_sub);
  if v_org is null then return jsonb_build_object('error', 'This careers page is not available.'); end if;
  v_hash := encode(extensions.digest(coalesce(nullif(p_ip, ''), 'unknown') || ':' || v_org::text || ':' || current_date::text, 'sha256'), 'hex');
  -- limits: 5 tries an hour from one address, 300 an hour for the organisation
  if (select count(*) from hr.apply_attempt a where a.org_id = v_org and a.ip_hash = v_hash and a.at > now() - interval '1 hour') >= 5
     or (select count(*) from hr.apply_attempt a where a.org_id = v_org and a.at > now() - interval '1 hour') >= 300 then
    return jsonb_build_object('error', 'Too many applications from here. Please try again later.');
  end if;
  insert into hr.apply_attempt (org_id, ip_hash) values (v_org, v_hash);
  if nullif(btrim(coalesce(p_trap, '')), '') is not null then   -- the hidden field a person never fills
    return jsonb_build_object('ok', true, 'trap', true);
  end if;
  if p_consent is not true then return jsonb_build_object('error', 'Please tick the box to agree to how your details are kept.'); end if;
  select * into op from hr.opening o where o.org_id = v_org and o.id = p_opening and o.status = 'open' and o.is_public
     and (o.closes_on is null or o.closes_on >= hr.today());
  if not found then return jsonb_build_object('error', 'This post is no longer open.'); end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 150 then return jsonb_build_object('error', 'Please enter your name.'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then return jsonb_build_object('error', 'The email address does not look right.'); end if;
  if char_length(coalesce(p_phone, '')) > 20 or char_length(coalesce(p_employer, '')) > 150 or char_length(coalesce(p_qual, '')) > 200
     or char_length(coalesce(p_cover, '')) > 2000 or (p_exp is not null and (p_exp < 0 or p_exp > 60)) then
    return jsonb_build_object('error', 'One of the answers is too long or out of range.');
  end if;
  if p_resume_key is not null and (p_resume_key not like 'hr/' || v_org::text || '/recruit/%' or p_resume_key ~ '\.\.'
                                   or coalesce(p_resume_size, 0) <= 0 or p_resume_size > 3145728) then
    return jsonb_build_object('error', 'The resume could not be accepted.');
  end if;

  select consent_text into v_consent from hr.recruit_settings where org_id = v_org;
  v_consent := coalesce(v_consent, hr._default_consent());
  select id into v_ap from hr.applicant where org_id = v_org and lower(email) = v_email;
  if v_ap is null then
    insert into hr.applicant (org_id, full_name, email, phone, current_employer, experience_years, qualification, source, consent_at, consent_text)
    values (v_org, btrim(p_name), v_email, nullif(btrim(p_phone), ''), nullif(btrim(p_employer), ''), p_exp, nullif(btrim(p_qual), ''), 'careers', now(), left(v_consent, 1500))
    returning id into v_ap;
  end if;
  begin
    insert into hr.application (org_id, opening_id, applicant_id, cover_note, resume_key, resume_type, resume_size)
    values (v_org, op.id, v_ap, nullif(btrim(p_cover), ''), p_resume_key, p_resume_type, p_resume_size)
    returning id into v_app;
  exception when unique_violation then
    return jsonb_build_object('error', 'We already have your application for this post.');
  end;
  return jsonb_build_object('ok', true, 'application_id', v_app, 'org_id', v_org);
end $$;

-- The file could not be stored: take the application back (only a fresh one, only if it has a file slot).
create or replace function hr.public_apply_abort(p_application bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a hr.application;
begin
  select * into a from hr.application where id = p_application and created_at > now() - interval '10 minutes' and resume_key is not null;
  if not found then return; end if;
  delete from hr.application where id = a.id;
  delete from hr.applicant ap where ap.id = a.applicant_id and not exists (select 1 from hr.application x where x.applicant_id = ap.id);
end $$;

-- ============================================================ pipeline
create or replace function hr.add_applicant(
  p_opening bigint, p_name text, p_email text, p_phone text, p_employer text, p_exp numeric, p_qual text, p_source text, p_cover text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare op hr.opening; v_ap bigint; v_app bigint; v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select * into op from hr.opening where id = p_opening;
  if not found or not hr.can_edit_records(op.org_id) then raise exception 'You cannot add candidates here'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The email address does not look right'; end if;
  select id into v_ap from hr.applicant where org_id = op.org_id and lower(email) = v_email;
  if v_ap is null then
    insert into hr.applicant (org_id, full_name, email, phone, current_employer, experience_years, qualification, source, consent_at, consent_text)
    values (op.org_id, btrim(p_name), v_email, nullif(btrim(p_phone), ''), nullif(btrim(p_employer), ''), p_exp, nullif(btrim(p_qual), ''),
            case when p_source in ('referral', 'walk_in', 'agency', 'other') then p_source else 'other' end,
            now(), 'Added by HR at the candidate''s request; the candidate has agreed to HR keeping these details for hiring.')
    returning id into v_ap;
  end if;
  begin
    insert into hr.application (org_id, opening_id, applicant_id, cover_note) values (op.org_id, op.id, v_ap, nullif(btrim(p_cover), ''))
    returning id into v_app;
  exception when unique_violation then raise exception 'This person has already applied for this post';
  end;
  return v_app;
end $$;

create or replace function hr.set_resume(p_application bigint, p_key text, p_type text, p_size bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare a hr.application; v_old text;
begin
  select * into a from hr.application where id = p_application for update;
  if not found or not hr.can_edit_records(a.org_id) then raise exception 'You cannot change this application'; end if;
  if p_key not like 'hr/' || a.org_id::text || '/recruit/%' or p_key ~ '\.\.' then raise exception 'That file does not belong here'; end if;
  v_old := a.resume_key;
  update hr.application set resume_key = p_key, resume_type = left(p_type, 100), resume_size = p_size where id = a.id;
  return v_old;
end $$;

create or replace function hr.move_application(p_app bigint, p_stage text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a hr.application;
begin
  select * into a from hr.application where id = p_app for update;
  if not found or not hr.can_edit_records(a.org_id) then raise exception 'You cannot move this candidate'; end if;
  if p_stage not in ('applied', 'screening', 'shortlisted', 'interview', 'selected', 'rejected', 'withdrawn') then
    raise exception 'Offers and hiring have their own buttons';
  end if;
  if a.stage = 'hired' then raise exception 'This candidate has already been hired'; end if;
  if a.stage = 'offered' and p_stage not in ('rejected', 'withdrawn') then raise exception 'Withdraw the offer first'; end if;
  update hr.application set stage = p_stage, stage_changed_at = now(),
         reject_reason = case when p_stage in ('rejected', 'withdrawn') then nullif(btrim(p_reason), '') else null end
   where id = a.id;
end $$;

create or replace function hr.schedule_interview(
  p_app bigint, p_kind text, p_round text, p_at timestamptz, p_minutes integer, p_mode text, p_venue text, p_panel bigint[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare a hr.application; v_id bigint; e bigint;
begin
  select * into a from hr.application where id = p_app for update;
  if not found or not hr.can_edit_records(a.org_id) then raise exception 'You cannot schedule interviews here'; end if;
  if a.stage in ('rejected', 'withdrawn', 'hired') then raise exception 'This candidate is no longer in the process'; end if;
  if p_at is null then raise exception 'Choose the date and time'; end if;
  if p_panel is null or cardinality(p_panel) = 0 then raise exception 'Choose at least one panel member'; end if;
  insert into hr.interview (org_id, application_id, kind, round_name, scheduled_at, duration_min, mode, venue)
  values (a.org_id, a.id, coalesce(nullif(p_kind, ''), 'interview'), nullif(btrim(p_round), ''), p_at, coalesce(p_minutes, 30),
          coalesce(nullif(p_mode, ''), 'in_person'), nullif(btrim(p_venue), ''))
  returning id into v_id;
  foreach e in array (select array_agg(distinct x) from unnest(p_panel) x) loop
    if not exists (select 1 from hr.employee em where em.org_id = a.org_id and em.id = e and em.status <> 'left') then
      raise exception 'A panel member is not an active employee here';
    end if;
    insert into hr.interview_panel (org_id, interview_id, employee_id) values (a.org_id, v_id, e);
  end loop;
  if a.stage in ('applied', 'screening', 'shortlisted') then
    update hr.application set stage = 'interview', stage_changed_at = now() where id = a.id;
  end if;
  return v_id;
end $$;

create or replace function hr.cancel_interview(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare i hr.interview;
begin
  select * into i from hr.interview where id = p_id;
  if not found or not hr.can_edit_records(i.org_id) then raise exception 'You cannot cancel this interview'; end if;
  update hr.interview set status = 'cancelled' where id = p_id;
end $$;

-- A panel member scores the interview they sit on. Only their own row changes.
create or replace function hr.submit_feedback(p_interview bigint, p_score numeric, p_recommendation text, p_comments text)
returns void language plpgsql security definer set search_path = '' as $$
declare i hr.interview; v_emp bigint; n int;
begin
  select * into i from hr.interview where id = p_interview;
  if not found then raise exception 'Interview not found'; end if;
  v_emp := hr.my_employee(i.org_id);
  if v_emp is null or not exists (select 1 from hr.interview_panel ip where ip.interview_id = i.id and ip.employee_id = v_emp) then
    raise exception 'You are not on the panel for this interview';
  end if;
  if i.status = 'cancelled' then raise exception 'This interview was cancelled'; end if;
  if p_score is null or p_score < 0 or p_score > 10 then raise exception 'Give a score from 0 to 10'; end if;
  if p_recommendation is null or p_recommendation not in ('strong_yes', 'yes', 'maybe', 'no') then raise exception 'Choose a recommendation'; end if;
  update hr.interview_panel set score = p_score, recommendation = p_recommendation, comments = nullif(btrim(p_comments), ''), submitted_at = now()
   where interview_id = i.id and employee_id = v_emp;
  select count(*) into n from hr.interview_panel where interview_id = i.id and submitted_at is null;
  if n = 0 then update hr.interview set status = 'done' where id = i.id and status = 'scheduled'; end if;
end $$;

-- ============================================================ offers and hiring
create or replace function hr.issue_offer(
  p_app bigint, p_template bigint, p_joining date, p_ctc text, p_valid_till date,
  p_designation bigint, p_department bigint, p_location bigint, p_type text, p_category text, p_post_type text, p_extras jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  a hr.application; ap hr.applicant; op hr.opening; t hr.letter_template; v_on date := hr.today(); v_no int; v_number text;
  v_fields jsonb; v_body text; v_subject text; k text; v text; v_id bigint;
  v_desig bigint; v_dept bigint; v_loc bigint; v_post text;
begin
  select * into a from hr.application where id = p_app for update;
  if not found or not hr.can_edit_records(a.org_id) then raise exception 'Only HR can issue offers'; end if;
  if a.stage not in ('selected', 'offered') then raise exception 'Select the candidate before making an offer'; end if;
  if exists (select 1 from hr.offer o where o.application_id = a.id and o.status in ('issued', 'accepted')) then
    raise exception 'There is already a live offer for this candidate; withdraw it first';
  end if;
  if p_joining is null or p_joining < v_on - 30 then raise exception 'Check the joining date'; end if;
  select * into ap from hr.applicant where id = a.applicant_id;
  select * into op from hr.opening where id = a.opening_id;
  select * into t from hr.letter_template where id = p_template and org_id = a.org_id and active and kind = 'offer';
  if not found then raise exception 'Choose an offer letter template'; end if;
  v_desig := coalesce(p_designation, op.designation_id);
  v_dept := coalesce(p_department, op.department_id);
  v_loc := coalesce(p_location, op.location_id);

  insert into hr.offer_counter as c (org_id, year, last_no) values (a.org_id, extract(year from v_on)::int, 1)
  on conflict (org_id, year) do update set last_no = c.last_no + 1 returning last_no into v_no;
  v_number := 'OFR/' || extract(year from v_on)::int || '/' || lpad(v_no::text, 4, '0');
  v_post := coalesce((select d.name from hr.designation d where d.id = v_desig), op.title);

  v_fields := jsonb_strip_nulls(jsonb_build_object(
    'offer_no', v_number, 'issue_date', hr._fmt_date(v_on),
    'organisation', (select o.name from core.organisation o where o.id = a.org_id),
    'candidate_name', ap.full_name, 'post', v_post,
    'department', (select d.name from hr.department d where d.id = v_dept),
    'location', (select l.name from hr.location l where l.id = v_loc),
    'employment_type', replace(coalesce(nullif(p_type, ''), 'permanent'), '_', ' '),
    'joining_date', hr._fmt_date(p_joining), 'ctc', nullif(btrim(p_ctc), ''), 'valid_till', hr._fmt_date(p_valid_till)));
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

  insert into hr.offer (org_id, application_id, number, template_id, designation_id, department_id, location_id, employment_type, staff_category,
                        post_type, joining_on, ctc_text, valid_till, subject, body, issued_on)
  values (a.org_id, a.id, v_number, t.id, v_desig, v_dept, v_loc, coalesce(nullif(p_type, ''), 'permanent'),
          coalesce(nullif(p_category, ''), op.staff_category), coalesce(nullif(p_post_type, ''), op.post_type),
          p_joining, nullif(btrim(p_ctc), ''), p_valid_till, v_subject, v_body, v_on)
  returning id into v_id;
  update hr.application set stage = 'offered', stage_changed_at = now() where id = a.id;
  return v_id;
end $$;

-- HR records the candidate's answer (the candidate replies on paper or by email).
create or replace function hr.decide_offer(p_offer bigint, p_decision text) returns void
language plpgsql security definer set search_path = '' as $$
declare o hr.offer;
begin
  select * into o from hr.offer where id = p_offer for update;
  if not found or not hr.can_edit_records(o.org_id) then raise exception 'You cannot change this offer'; end if;
  if p_decision not in ('accepted', 'declined', 'withdrawn') then raise exception 'Choose accepted, declined or withdrawn'; end if;
  if o.status not in ('issued', 'accepted') then raise exception 'This offer is already closed'; end if;
  if p_decision = 'accepted' and o.status = 'accepted' then return; end if;
  if exists (select 1 from hr.application a where a.id = o.application_id and a.stage = 'hired') then raise exception 'This candidate has already been hired'; end if;
  update hr.offer set status = p_decision, decided_on = hr.today() where id = o.id;
  if p_decision = 'declined' then
    update hr.application set stage = 'withdrawn', stage_changed_at = now(), reject_reason = 'Declined the offer' where id = o.application_id;
  elsif p_decision = 'withdrawn' then
    update hr.application set stage = 'selected', stage_changed_at = now() where id = o.application_id;
  end if;
end $$;

-- An accepted offer becomes an employee, with nothing typed twice. The employee's "joined"
-- service entry is written by the existing trigger on hr.employee.
create or replace function hr.hire_candidate(p_offer bigint, p_code text, p_manager bigint default null, p_onboarding bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare o hr.offer; a hr.application; ap hr.applicant; v_emp bigint;
begin
  select * into o from hr.offer where id = p_offer for update;
  if not found or not hr.can_edit_records(o.org_id) then raise exception 'Only HR can hire'; end if;
  if o.status <> 'accepted' then raise exception 'Mark the offer as accepted first'; end if;
  select * into a from hr.application where id = o.application_id for update;
  if a.stage = 'hired' then raise exception 'This candidate has already been hired'; end if;
  select * into ap from hr.applicant where id = a.applicant_id;
  if nullif(btrim(coalesce(p_code, '')), '') is null then raise exception 'Give the employee number'; end if;
  if exists (select 1 from hr.employee e where e.org_id = o.org_id and lower(e.email) = lower(ap.email)) then
    raise exception 'An employee with this email already exists';
  end if;
  insert into hr.employee (org_id, code, full_name, email, phone, department_id, designation_id, location_id, manager_id, employment_type,
                           staff_category, post_type, date_of_joining)
  values (o.org_id, btrim(p_code), ap.full_name, lower(ap.email), ap.phone, o.department_id, o.designation_id, o.location_id, p_manager,
          o.employment_type, o.staff_category, o.post_type, o.joining_on)
  returning id into v_emp;
  update hr.application set stage = 'hired', stage_changed_at = now(), hired_employee_id = v_emp where id = a.id;
  if p_onboarding is not null then perform hr.start_onboarding(v_emp, p_onboarding); end if;
  perform hr.log_event(o.org_id, 'change', 'hired', 'application', a.id::text, 'Candidate hired as employee ' || btrim(p_code));
  return v_emp;
end $$;

-- ============================================================ DPDP: purge, erase, queue
create or replace function hr._queue_files(p_org uuid, p_keys text[]) returns void
language sql security definer set search_path = '' as $$
  insert into hr.storage_purge (org_id, storage_key)
  select p_org, k from unnest(p_keys) k where k is not null on conflict (storage_key) do nothing
$$;

-- Unsuccessful candidates older than the organisation's retention period go, files included.
create or replace function hr._purge_org(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_months int; v_cut timestamptz; v_keys text[]; v_ids bigint[]; v_aps bigint[]; n int := 0; m int;
begin
  select coalesce((select retention_months from hr.recruit_settings where org_id = p_org), 12) into v_months;
  v_cut := now() - make_interval(months => v_months);
  select array_agg(a.id), array_agg(a.resume_key) filter (where a.resume_key is not null), array_agg(distinct a.applicant_id)
    into v_ids, v_keys, v_aps
    from hr.application a join hr.opening o on o.org_id = a.org_id and o.id = a.opening_id
   where a.org_id = p_org
     and ((a.stage in ('rejected', 'withdrawn') and a.stage_changed_at < v_cut)
          or (a.stage in ('applied', 'screening', 'shortlisted', 'interview') and o.status = 'closed' and o.closed_at < v_cut));
  if v_ids is not null then
    perform hr._queue_files(p_org, v_keys);
    perform set_config('hr.quiet', 'on', true);
    delete from hr.application where id = any (v_ids);
    get diagnostics n = row_count;
  end if;
  perform set_config('hr.quiet', 'on', true);
  delete from hr.applicant ap where ap.org_id = p_org
    and (ap.id = any (coalesce(v_aps, '{}')) or ap.created_at < v_cut)
    and not exists (select 1 from hr.application x where x.applicant_id = ap.id);
  get diagnostics m = row_count;
  perform set_config('hr.quiet', 'off', true);
  if n + m > 0 then
    perform hr.log_event(p_org, 'change', 'purged', 'candidate', null, 'Candidate data past retention', null,
                         jsonb_build_object('applications', n, 'applicants', m, 'retention_months', v_months));
  end if;
  return n + m;
end $$;

-- Every organisation, one at a time, so one lapsed or broken one never stops the rest.
create or replace function hr.run_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select distinct a.org_id from hr.application a loop
    begin n := n + hr._purge_org(r.org_id);
    exception when others then null;
    end;
  end loop;
  delete from hr.apply_attempt where at < now() - interval '2 days';
  return n;
end $$;

create or replace function hr.purge_now(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.can_edit_records(p_org) then raise exception 'Only HR can run the clean-up'; end if;
  return hr._purge_org(p_org);
end $$;

-- Erase a candidate on request.
create or replace function hr.erase_applicant(p_applicant bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare ap hr.applicant; v_keys text[];
begin
  select * into ap from hr.applicant where id = p_applicant for update;
  if not found or not hr.can_edit_records(ap.org_id) then raise exception 'You cannot erase this candidate'; end if;
  select array_agg(resume_key) filter (where resume_key is not null) into v_keys from hr.application where applicant_id = ap.id;
  perform hr._queue_files(ap.org_id, v_keys);
  perform set_config('hr.quiet', 'on', true);
  delete from hr.applicant where id = ap.id;
  perform set_config('hr.quiet', 'off', true);
  perform hr.log_event(ap.org_id, 'change', 'erased', 'candidate', p_applicant::text, 'Candidate erased on request');
end $$;

create or replace function hr.pending_purge(p_org uuid, p_limit integer default 20) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.can_edit_records(p_org) then return '{}'; end if;
  return coalesce((select array_agg(storage_key) from (select storage_key from hr.storage_purge where org_id = p_org order by id limit least(greatest(p_limit, 1), 50)) s), '{}');
end $$;

create or replace function hr.ack_purge(p_org uuid, p_keys text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.can_edit_records(p_org) then return; end if;
  delete from hr.storage_purge where org_id = p_org and storage_key = any (p_keys);
end $$;

-- ============================================================ onboarding
create or replace function hr.start_onboarding(p_employee bigint, p_template bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; t hr.onboarding_template; n int;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or not hr.can_edit_records(e.org_id) then raise exception 'Only HR can start onboarding'; end if;
  select * into t from hr.onboarding_template where id = p_template and org_id = e.org_id and active;
  if not found then raise exception 'Choose a checklist'; end if;
  if exists (select 1 from hr.onboarding_task x where x.employee_id = e.id and x.template_id = t.id) then
    raise exception 'This checklist has already been started for this person';
  end if;
  insert into hr.onboarding_task (org_id, employee_id, template_id, title, detail, assignee_role, assignee_employee_id, due_on, document_kind, sort)
  select e.org_id, e.id, t.id, tt.title, tt.detail, tt.assignee_role,
         case tt.assignee_role when 'employee' then e.id when 'manager' then e.manager_id end,
         coalesce(e.date_of_joining, hr.today()) + tt.due_after_days, tt.document_kind, tt.sort
    from hr.onboarding_template_task tt where tt.template_id = t.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- Mark a task done (or skipped, by HR). A task that collects a document is done only once the document is on file.
create or replace function hr.set_task(p_task bigint, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare k hr.onboarding_task; v_hr boolean; v_mine boolean;
begin
  select * into k from hr.onboarding_task where id = p_task for update;
  if not found then raise exception 'Task not found'; end if;
  v_hr := hr.can_edit_records(k.org_id);
  v_mine := coalesce(k.assignee_employee_id = hr.my_employee(k.org_id), false)
            or (k.assignee_role = 'accounts' and hr.has_role(k.org_id, 'accounts'));
  if not (v_hr or v_mine) then raise exception 'This task is not yours'; end if;
  if p_status not in ('pending', 'done', 'skipped') then raise exception 'Unknown status'; end if;
  if p_status = 'skipped' and not v_hr then raise exception 'Only HR can skip a task'; end if;
  if p_status = 'done' and k.document_kind is not null
     and not exists (select 1 from hr.document d where d.org_id = k.org_id and d.employee_id = k.employee_id and d.kind = k.document_kind) then
    raise exception 'Upload the document first (it goes in the Documents tab of the employee record)';
  end if;
  update hr.onboarding_task set status = p_status, note = nullif(btrim(p_note), ''),
         done_by = case when p_status = 'pending' then null else auth.uid() end,
         done_at = case when p_status = 'pending' then null else now() end
   where id = k.id;
end $$;

-- ============================================================ appraisal
create or replace function hr.start_cycle_reviews(p_cycle bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare c hr.review_cycle; n int;
begin
  select * into c from hr.review_cycle where id = p_cycle;
  if not found or not hr.can_edit_records(c.org_id) then raise exception 'Only HR can start a cycle'; end if;
  if c.stage = 'closed' then raise exception 'This cycle is closed'; end if;
  insert into hr.review (org_id, cycle_id, employee_id, reviewer_id)
  select e.org_id, c.id, e.id, case when e.manager_id <> e.id then e.manager_id end
    from hr.employee e
   where e.org_id = c.org_id and e.status <> 'left'
     and coalesce(e.date_of_joining, c.period_start) <= c.period_end
     and (c.staff_category is null or e.staff_category = c.staff_category)
  on conflict (cycle_id, employee_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function hr.set_reviewers(p_review bigint, p_reviewer bigint, p_reviewer2 bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.review;
begin
  select * into r from hr.review where id = p_review for update;
  if not found or not hr.can_edit_records(r.org_id) then raise exception 'Only HR can assign reviewers'; end if;
  if r.status = 'final' then raise exception 'This review is final'; end if;
  if p_reviewer = r.employee_id or p_reviewer2 = r.employee_id then raise exception 'People cannot review themselves'; end if;
  if p_reviewer is not null and p_reviewer = p_reviewer2 then raise exception 'Choose two different reviewers'; end if;
  update hr.review set reviewer_id = p_reviewer, reviewer2_id = p_reviewer2 where id = r.id;
end $$;

create or replace function hr.set_cycle_stage(p_cycle bigint, p_stage text) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.review_cycle; ord text[] := array['goals', 'self', 'manager', 'calibration', 'closed']; i int; j int;
begin
  select * into c from hr.review_cycle where id = p_cycle for update;
  if not found or not hr.can_edit_records(c.org_id) then raise exception 'Only HR can move a cycle'; end if;
  i := array_position(ord, c.stage); j := array_position(ord, p_stage);
  if j is null then raise exception 'Unknown stage'; end if;
  if j <= i then raise exception 'A cycle only moves forward'; end if;
  if p_stage = 'closed' then
    -- no calibration: the manager's rating stands
    update hr.review set final_rating = coalesce(final_rating, mgr_rating), status = 'final' where cycle_id = c.id and status = 'open';
  end if;
  update hr.review_cycle set stage = p_stage where id = c.id;
end $$;

create or replace function hr.save_goal(p_cycle bigint, p_employee bigint, p_id bigint, p_title text, p_detail text, p_target text, p_weight numeric)
returns bigint language plpgsql security definer set search_path = '' as $$
declare c hr.review_cycle; v_hr boolean; v_me bigint; v_sum numeric; v_id bigint; r hr.review;
begin
  select * into c from hr.review_cycle where id = p_cycle;
  if not found then raise exception 'Cycle not found'; end if;
  select * into r from hr.review where cycle_id = p_cycle and employee_id = p_employee;
  if not found then raise exception 'This person is not in the cycle'; end if;
  v_hr := hr.can_edit_records(c.org_id);
  v_me := hr.my_employee(c.org_id);
  if not coalesce(v_hr or v_me = p_employee or v_me = r.reviewer_id, false) then raise exception 'You cannot set goals for this person'; end if;
  if c.stage <> 'goals' and not v_hr then raise exception 'Goals are closed for this cycle'; end if;
  if c.stage = 'closed' then raise exception 'This cycle is closed'; end if;
  if p_weight is null or p_weight < 0 or p_weight > 100 then raise exception 'The weight must be 0 to 100'; end if;
  select coalesce(sum(weight), 0) into v_sum from hr.goal where cycle_id = p_cycle and employee_id = p_employee and id is distinct from p_id;
  if v_sum + p_weight > 100 then raise exception 'Goal weights cannot add up to more than 100'; end if;
  if p_id is null then
    insert into hr.goal (org_id, cycle_id, employee_id, title, detail, target, weight)
    values (c.org_id, p_cycle, p_employee, btrim(coalesce(p_title, '')), nullif(btrim(p_detail), ''), nullif(btrim(p_target), ''), p_weight)
    returning id into v_id;
  else
    update hr.goal set title = btrim(coalesce(p_title, '')), detail = nullif(btrim(p_detail), ''), target = nullif(btrim(p_target), ''), weight = p_weight
     where id = p_id and cycle_id = p_cycle and employee_id = p_employee returning id into v_id;
    if v_id is null then raise exception 'Goal not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function hr.delete_goal(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare g hr.goal; c hr.review_cycle; r hr.review; v_hr boolean; v_me bigint;
begin
  select * into g from hr.goal where id = p_id;
  if not found then raise exception 'Goal not found'; end if;
  select * into c from hr.review_cycle where id = g.cycle_id;
  select * into r from hr.review where cycle_id = g.cycle_id and employee_id = g.employee_id;
  v_hr := hr.can_edit_records(g.org_id); v_me := hr.my_employee(g.org_id);
  if not coalesce(v_hr or v_me = g.employee_id or v_me = r.reviewer_id, false) then raise exception 'You cannot remove this goal'; end if;
  if c.stage <> 'goals' and not v_hr then raise exception 'Goals are closed for this cycle'; end if;
  if c.stage = 'closed' then raise exception 'This cycle is closed'; end if;
  delete from hr.goal where id = p_id;
end $$;

-- p_scores: {"<goal id>": {"score": 4, "comment": "..."}}
create or replace function hr.save_self_review(p_cycle bigint, p_scores jsonb, p_rating numeric, p_comment text, p_submit boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c hr.review_cycle; v_me bigint; r hr.review; g record; v_s numeric;
begin
  select * into c from hr.review_cycle where id = p_cycle;
  if not found then raise exception 'Cycle not found'; end if;
  v_me := hr.my_employee(c.org_id);
  if v_me is null then raise exception 'You are not an employee here'; end if;
  select * into r from hr.review where cycle_id = p_cycle and employee_id = v_me for update;
  if not found then raise exception 'You are not in this cycle'; end if;
  if c.stage <> 'self' then raise exception 'The self review is not open'; end if;
  if r.self_at is not null then raise exception 'You have already submitted your self review'; end if;
  if p_rating is not null and (p_rating < 1 or p_rating > c.scale_max) then raise exception 'The rating must be from 1 to %', c.scale_max; end if;
  for g in select id from hr.goal where cycle_id = p_cycle and employee_id = v_me loop
    if p_scores ? g.id::text then
      v_s := nullif(p_scores -> g.id::text ->> 'score', '')::numeric;
      if v_s is not null and (v_s < 1 or v_s > c.scale_max) then raise exception 'Scores must be from 1 to %', c.scale_max; end if;
      update hr.goal set self_score = v_s, self_comment = left(nullif(btrim(p_scores -> g.id::text ->> 'comment'), ''), 1000) where id = g.id;
    end if;
  end loop;
  update hr.review set self_rating = p_rating, self_comment = nullif(btrim(p_comment), ''),
         self_at = case when p_submit then now() end where id = r.id;
end $$;

create or replace function hr.save_manager_review(p_review bigint, p_scores jsonb, p_rating numeric, p_comment text, p_second boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare r hr.review; c hr.review_cycle; v_me bigint; g record; v_s numeric;
begin
  select * into r from hr.review where id = p_review for update;
  if not found then raise exception 'Review not found'; end if;
  select * into c from hr.review_cycle where id = r.cycle_id;
  v_me := hr.my_employee(r.org_id);
  if v_me is null then raise exception 'You cannot review this person'; end if;
  if c.stage <> 'manager' then raise exception 'Manager review is not open'; end if;
  if r.status = 'final' then raise exception 'This review is final'; end if;
  if p_rating is null or p_rating < 1 or p_rating > c.scale_max then raise exception 'The rating must be from 1 to %', c.scale_max; end if;
  if coalesce(p_second, false) then
    if r.reviewer2_id is distinct from v_me or not c.use_reviewer then raise exception 'You are not the second reviewer'; end if;
    if r.mgr_at is null then raise exception 'The manager has not reviewed yet'; end if;
    update hr.review set rev2_rating = p_rating, rev2_comment = nullif(btrim(p_comment), ''), rev2_at = now() where id = r.id;
    return;
  end if;
  if r.reviewer_id is distinct from v_me then raise exception 'You are not the reviewer of this person'; end if;
  if r.self_at is null then raise exception 'The employee has not submitted a self review yet'; end if;
  for g in select id from hr.goal where cycle_id = r.cycle_id and employee_id = r.employee_id loop
    if p_scores ? g.id::text then
      v_s := nullif(p_scores -> g.id::text ->> 'score', '')::numeric;
      if v_s is not null and (v_s < 1 or v_s > c.scale_max) then raise exception 'Scores must be from 1 to %', c.scale_max; end if;
      insert into hr.goal_rating (org_id, goal_id, manager_score, manager_comment)
      values (r.org_id, g.id, v_s, left(nullif(btrim(p_scores -> g.id::text ->> 'comment'), ''), 1000))
      on conflict (goal_id) do update set manager_score = excluded.manager_score, manager_comment = excluded.manager_comment,
             rated_by = auth.uid(), rated_at = now();
    end if;
  end loop;
  update hr.review set mgr_rating = p_rating, mgr_comment = nullif(btrim(p_comment), ''), mgr_at = now() where id = r.id;
end $$;

-- HR sets the final rating (after looking at the spread), with a note kept for HR only.
create or replace function hr.calibrate(p_review bigint, p_final numeric, p_final_comment text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.review; c hr.review_cycle;
begin
  select * into r from hr.review where id = p_review for update;
  if not found or not hr.can_edit_records(r.org_id) then raise exception 'Only HR can calibrate'; end if;
  select * into c from hr.review_cycle where id = r.cycle_id;
  if c.stage not in ('calibration', 'manager') then raise exception 'Calibration is open after the manager review'; end if;
  if p_final is not null and (p_final < 1 or p_final > c.scale_max) then raise exception 'The rating must be from 1 to %', c.scale_max; end if;
  update hr.review set final_rating = p_final, final_comment = nullif(btrim(p_final_comment), ''), calibration_note = nullif(btrim(p_note), '') where id = r.id;
end $$;

-- What the signed-in employee may see of their own review: the manager's side only once it is final.
create or replace function hr.my_reviews(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org);
begin
  if v_me is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'review_id', r.id, 'cycle_id', c.id, 'name', c.name, 'stage', c.stage, 'scale_max', c.scale_max, 'labels', c.rating_labels,
      'period_start', c.period_start, 'period_end', c.period_end,
      'self_at', r.self_at, 'self_rating', r.self_rating, 'self_comment', r.self_comment,
      'final', r.status = 'final',
      'final_rating', case when r.status = 'final' then r.final_rating end,
      'final_comment', case when r.status = 'final' then r.final_comment end,
      'mgr_rating', case when r.status = 'final' then r.mgr_rating end,
      'mgr_comment', case when r.status = 'final' then r.mgr_comment end,
      'letter_id', case when r.status = 'final' then r.letter_id end) order by c.period_end desc)
    from hr.review r join hr.review_cycle c on c.org_id = r.org_id and c.id = r.cycle_id
   where r.org_id = p_org and r.employee_id = v_me), '[]'::jsonb);
end $$;

-- Final letters, up to 150 at a time (run again until it returns 0).
create or replace function hr.issue_appraisal_letters(p_cycle bigint, p_template bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare c hr.review_cycle; r record; v_id bigint; n int := 0; v_label text;
begin
  select * into c from hr.review_cycle where id = p_cycle;
  if not found or not hr.can_edit_records(c.org_id) then raise exception 'Only HR can issue appraisal letters'; end if;
  if c.stage <> 'closed' then raise exception 'Close the cycle first'; end if;
  if not exists (select 1 from hr.letter_template t where t.id = p_template and t.org_id = c.org_id and t.kind = 'appraisal' and t.active) then
    raise exception 'Choose an appraisal letter template';
  end if;
  for r in select * from hr.review where cycle_id = c.id and status = 'final' and letter_id is null and final_rating is not null order by id limit 150 loop
    v_label := coalesce(c.rating_labels[round(r.final_rating)::int], '');
    v_id := hr.issue_letter(r.employee_id, p_template, jsonb_build_object(
      'cycle', c.name, 'rating', trim_scale(r.final_rating)::text, 'rating_label', v_label,
      'remarks', coalesce(r.final_comment, '')));
    update hr.review set letter_id = v_id where id = r.id;
    n := n + 1;
  end loop;
  update hr.review_cycle set letter_template_id = p_template where id = c.id;
  return n;
end $$;

-- ============================================================ promotion files
-- Years in the present level: since the last promotion, or since joining.
create or replace function hr.promotion_eligibility(p_employee bigint, p_template bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e hr.employee; t hr.promotion_template; v_since date; v_years numeric;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or not hr.can_see_record(e.org_id, e.id) then raise exception 'You cannot see this person'; end if;
  select * into t from hr.promotion_template where id = p_template and org_id = e.org_id;
  if not found then raise exception 'Choose a promotion template'; end if;
  select coalesce(max(s.effective_on), e.date_of_joining) into v_since
    from hr.service_event s where s.employee_id = e.id and s.kind = 'promoted';
  if v_since is null then v_since := coalesce(e.date_of_joining, hr.today()); end if;
  v_years := round(((hr.today() - v_since) / 365.25)::numeric, 1);
  return jsonb_build_object('since', v_since, 'years', v_years, 'min_years', t.min_years, 'eligible', v_years >= t.min_years);
end $$;

create or replace function hr.open_promotion_case(p_employee bigint, p_template bigint, p_override_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare e hr.employee; t hr.promotion_template; el jsonb; v_hr boolean; v_id bigint;
begin
  select * into e from hr.employee where id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  v_hr := hr.can_edit_records(e.org_id);
  if not (v_hr or coalesce(e.id = hr.my_employee(e.org_id), false)) then raise exception 'You cannot open a promotion file for this person'; end if;
  select * into t from hr.promotion_template where id = p_template and org_id = e.org_id and active;
  if not found then raise exception 'Choose a promotion template'; end if;
  el := hr.promotion_eligibility(e.id, t.id);
  if not (el ->> 'eligible')::boolean and not (v_hr and nullif(btrim(p_override_note), '') is not null) then
    raise exception 'Not yet eligible: % years in the present level, % needed', el ->> 'years', t.min_years;
  end if;
  begin
    insert into hr.promotion_case (org_id, template_id, employee_id, snapshot, from_level, to_level, level_since, years_in_level, eligible, override_note)
    values (e.org_id, t.id, e.id, jsonb_build_object('name', t.name, 'format', t.format, 'note', t.note, 'min_years', t.min_years,
              'sections', t.sections, 'rules', t.rules, 'stages', t.stages),
            t.from_level, t.to_level, (el ->> 'since')::date, (el ->> 'years')::numeric, (el ->> 'eligible')::boolean, nullif(btrim(p_override_note), ''))
    returning id into v_id;
  exception when unique_violation then raise exception 'This person already has an open promotion file';
  end;
  return v_id;
end $$;

-- Claims and declarations: the employee while it is a draft; HR any time before the outcome.
-- p_claims: {"<section key>": {"score": 80, "text": "..."}}; p_rules: {"0": true, ...}
create or replace function hr.save_promotion_claims(p_case bigint, p_claims jsonb, p_rules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.promotion_case; v_hr boolean; v_mine boolean;
begin
  select * into c from hr.promotion_case where id = p_case for update;
  if not found then raise exception 'Promotion file not found'; end if;
  v_hr := hr.can_edit_records(c.org_id); v_mine := coalesce(c.employee_id = hr.my_employee(c.org_id), false);
  if not (v_hr or v_mine) then raise exception 'You cannot change this file'; end if;
  if c.status not in ('draft') and not (v_hr and c.status in ('submitted', 'committee')) then raise exception 'This file can no longer be changed'; end if;
  if jsonb_typeof(coalesce(p_claims, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_rules, '{}'::jsonb)) <> 'object' then raise exception 'Bad input'; end if;
  if char_length(coalesce(p_claims, '{}'::jsonb)::text) > 40000 then raise exception 'The claims are too long'; end if;
  update hr.promotion_case set claims = coalesce(p_claims, '{}'::jsonb), rule_checks = coalesce(p_rules, '{}'::jsonb) where id = c.id;
end $$;

create or replace function hr.submit_promotion_case(p_case bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.promotion_case; s jsonb; v_text text; v_num numeric; v_missing text := '';
begin
  select * into c from hr.promotion_case where id = p_case for update;
  if not found or not (hr.can_edit_records(c.org_id) or coalesce(c.employee_id = hr.my_employee(c.org_id), false)) then raise exception 'You cannot submit this file'; end if;
  if c.status <> 'draft' then raise exception 'This file has already been submitted'; end if;
  for s in select * from jsonb_array_elements(c.snapshot -> 'sections') loop
    if s ->> 'kind' = 'score' then
      v_num := nullif(c.claims -> (s ->> 'key') ->> 'score', '')::numeric;
      if v_num is null then v_missing := v_missing || (s ->> 'title') || '; ';
      elsif s ->> 'min' is not null and v_num < (s ->> 'min')::numeric then
        raise exception 'The score for "%" is below the minimum of %', s ->> 'title', s ->> 'min';
      end if;
    else
      v_text := nullif(btrim(coalesce(c.claims -> (s ->> 'key') ->> 'text', '')), '');
      if v_text is null then v_missing := v_missing || (s ->> 'title') || '; '; end if;
    end if;
  end loop;
  if v_missing <> '' then raise exception 'Fill in: %', v_missing; end if;
  update hr.promotion_case set status = 'submitted', submitted_at = now() where id = c.id;
end $$;

create or replace function hr.assign_committee(p_case bigint, p_stage integer, p_reviewer bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.promotion_case; v_n int;
begin
  select * into c from hr.promotion_case where id = p_case for update;
  if not found or not hr.can_edit_records(c.org_id) then raise exception 'Only HR can assign the committee'; end if;
  v_n := jsonb_array_length(c.snapshot -> 'stages');
  if p_stage < 1 or p_stage > v_n then raise exception 'Choose one of the committee stages'; end if;
  if p_reviewer = c.employee_id then raise exception 'A person cannot review their own file'; end if;
  if not exists (select 1 from hr.employee e where e.org_id = c.org_id and e.id = p_reviewer and e.status <> 'left') then raise exception 'Choose an active employee'; end if;
  if c.status not in ('submitted', 'committee') then raise exception 'Committee members are assigned once the file is submitted'; end if;
  if c.status = 'committee' and p_stage < c.current_stage then raise exception 'That stage is already over'; end if;
  insert into hr.promotion_review (org_id, case_id, stage_no, reviewer_id) values (c.org_id, c.id, p_stage, p_reviewer)
  on conflict (case_id, stage_no, reviewer_id) do nothing;
end $$;

create or replace function hr.remove_committee_member(p_review bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v hr.promotion_review; c hr.promotion_case;
begin
  select * into v from hr.promotion_review where id = p_review;
  if not found or not hr.can_edit_records(v.org_id) then raise exception 'Only HR can change the committee'; end if;
  select * into c from hr.promotion_case where id = v.case_id;
  if v.decision <> 'pending' or (c.status = 'committee' and v.stage_no < c.current_stage) then raise exception 'This member has already decided'; end if;
  delete from hr.promotion_review where id = v.id;
end $$;

create or replace function hr.send_to_committee(p_case bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.promotion_case;
begin
  select * into c from hr.promotion_case where id = p_case for update;
  if not found or not hr.can_edit_records(c.org_id) then raise exception 'Only HR can send a file to the committee'; end if;
  if c.status <> 'submitted' then raise exception 'Only a submitted file can be sent'; end if;
  if jsonb_array_length(c.snapshot -> 'stages') = 0 then raise exception 'This template has no committee stages'; end if;
  if not exists (select 1 from hr.promotion_review v where v.case_id = c.id and v.stage_no = 1) then raise exception 'Assign at least one member to stage 1'; end if;
  update hr.promotion_case set status = 'committee', current_stage = 1 where id = c.id;
end $$;

-- A committee member decides at the file's present stage. When the whole stage has decided,
-- a majority moves the file on (or to "recommended" after the last stage); otherwise it is rejected.
create or replace function hr.decide_promotion_review(p_review bigint, p_decision text, p_comment text, p_scores jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v hr.promotion_review; c hr.promotion_case; v_total int; v_decided int; v_yes int; v_stages int;
begin
  select * into v from hr.promotion_review where id = p_review for update;
  if not found or v.reviewer_id is distinct from hr.my_employee(v.org_id) then raise exception 'This review is not yours'; end if;
  select * into c from hr.promotion_case where id = v.case_id for update;
  if c.status <> 'committee' or c.current_stage <> v.stage_no then raise exception 'This file is not at your stage'; end if;
  if p_decision not in ('recommend', 'not_recommend') then raise exception 'Choose recommend or not recommend'; end if;
  if p_decision = 'not_recommend' and nullif(btrim(p_comment), '') is null then raise exception 'Say why you do not recommend'; end if;
  update hr.promotion_review set decision = p_decision, comment = nullif(btrim(p_comment), ''),
         scores = coalesce(p_scores, '{}'::jsonb), decided_at = now() where id = v.id;
  select count(*), count(*) filter (where decision <> 'pending'), count(*) filter (where decision = 'recommend')
    into v_total, v_decided, v_yes from hr.promotion_review where case_id = c.id and stage_no = c.current_stage;
  if v_decided < v_total then return; end if;
  v_stages := jsonb_array_length(c.snapshot -> 'stages');
  if v_yes * 2 <= v_total then
    update hr.promotion_case set status = 'rejected', outcome_on = hr.today(), outcome_note = 'The committee did not recommend the promotion' where id = c.id;
  elsif c.current_stage >= v_stages then
    update hr.promotion_case set status = 'recommended' where id = c.id;
  else
    update hr.promotion_case set current_stage = current_stage + 1 where id = c.id;
  end if;
end $$;

-- The outcome. Approving writes the service entry (and the new designation when given) and
-- leaves a pay revision hook for payroll. HR Head only, never on their own file.
create or replace function hr.record_promotion_outcome(
  p_case bigint, p_approve boolean, p_effective date, p_order_ref text, p_note text, p_designation bigint default null, p_pay_level text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c hr.promotion_case; e hr.employee; v_from text; v_to text;
begin
  select * into c from hr.promotion_case where id = p_case for update;
  if not found or not hr.has_role(c.org_id, 'hr_head') then raise exception 'Only the HR Head can record the outcome'; end if;
  if coalesce(c.employee_id = hr.my_employee(c.org_id), false) then raise exception 'You cannot decide your own promotion'; end if;
  if c.status in ('approved', 'rejected', 'withdrawn') then raise exception 'The outcome is already recorded'; end if;
  if p_approve then
    if c.status <> 'recommended' then raise exception 'The committee has not recommended this file yet'; end if;
    if p_effective is null then raise exception 'Give the date the promotion takes effect'; end if;
    select * into e from hr.employee where id = c.employee_id for update;
    if p_designation is not null and not exists (select 1 from hr.designation d where d.org_id = c.org_id and d.id = p_designation) then
      raise exception 'Choose a designation from the list';
    end if;
    v_from := coalesce(c.from_level, (select d.name from hr.designation d where d.id = e.designation_id));
    v_to := coalesce(c.to_level, (select d.name from hr.designation d where d.id = p_designation));
    if p_designation is not null then update hr.employee set designation_id = p_designation where id = e.id; end if;
    insert into hr.service_event (org_id, employee_id, kind, effective_on, title, note, from_value, to_value, order_ref)
    values (c.org_id, c.employee_id, 'promoted', p_effective, 'Promoted under the career advancement scheme',
            nullif(btrim(p_note), ''), v_from, v_to, nullif(btrim(p_order_ref), ''));
    update hr.promotion_case set status = 'approved', outcome_on = p_effective, order_ref = nullif(btrim(p_order_ref), ''),
           outcome_note = nullif(btrim(p_note), ''), to_designation_id = p_designation, new_pay_level = nullif(btrim(p_pay_level), ''),
           pay_revision_status = 'draft', decided_by = auth.uid() where id = c.id;
  else
    update hr.promotion_case set status = 'rejected', outcome_on = hr.today(), order_ref = nullif(btrim(p_order_ref), ''),
           outcome_note = nullif(btrim(p_note), ''), decided_by = auth.uid() where id = c.id;
  end if;
end $$;

create or replace function hr.withdraw_promotion_case(p_case bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.promotion_case;
begin
  select * into c from hr.promotion_case where id = p_case for update;
  if not found or not (hr.can_edit_records(c.org_id) or coalesce(c.employee_id = hr.my_employee(c.org_id), false)) then raise exception 'You cannot withdraw this file'; end if;
  if c.status in ('approved', 'rejected', 'withdrawn') then raise exception 'The file is already closed'; end if;
  update hr.promotion_case set status = 'withdrawn', outcome_on = hr.today() where id = c.id;
end $$;

-- Evidence: recorded after the browser has put the file in private storage.
create or replace function hr.add_promotion_evidence(p_case bigint, p_section text, p_title text, p_key text, p_type text, p_size bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c hr.promotion_case; v_id bigint;
begin
  select * into c from hr.promotion_case where id = p_case;
  if not found or not (hr.can_edit_records(c.org_id) or coalesce(c.employee_id = hr.my_employee(c.org_id), false)) then raise exception 'You cannot add evidence here'; end if;
  if c.status not in ('draft', 'submitted', 'committee') then raise exception 'This file is closed'; end if;
  if (select count(*) from hr.promotion_evidence where case_id = c.id) >= 60 then raise exception 'A file can hold up to 60 pieces of evidence'; end if;
  insert into hr.promotion_evidence (org_id, case_id, section_key, title, storage_key, content_type, size_bytes)
  values (c.org_id, c.id, nullif(left(p_section, 40), ''), btrim(p_title), p_key, left(p_type, 100), p_size) returning id into v_id;
  return v_id;
end $$;

create or replace function hr.remove_promotion_evidence(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare ev hr.promotion_evidence; c hr.promotion_case;
begin
  select * into ev from hr.promotion_evidence where id = p_id;
  if not found then raise exception 'Not found'; end if;
  select * into c from hr.promotion_case where id = ev.case_id;
  if not (hr.can_edit_records(c.org_id) or (coalesce(c.employee_id = hr.my_employee(c.org_id), false) and c.status = 'draft')) then raise exception 'You cannot remove this'; end if;
  delete from hr.promotion_evidence where id = p_id;
  return ev.storage_key;
end $$;

-- ============================================================ training
create or replace function hr.verify_training(p_id bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t hr.training;
begin
  select * into t from hr.training where id = p_id;
  if not found or not hr.can_edit_records(t.org_id) then raise exception 'Only HR can verify training'; end if;
  update hr.training set verified_by = case when p_on then auth.uid() end, verified_at = case when p_on then now() end where id = p_id;
end $$;

-- ============================================================ standard templates
-- A starting point, added on request: offer and appraisal letters, a new-joiner checklist,
-- and two promotion formats. Everything is editable afterwards. The score minimums and
-- years below are placeholders to be set from the institution's own rules.
create or replace function hr.seed_recruit_defaults(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n int := 0; m int; v_t bigint;
begin
  if not hr.can_edit_records(p_org) then raise exception 'Only HR can set these up'; end if;
  insert into hr.recruit_settings (org_id) values (p_org) on conflict do nothing;

  insert into hr.letter_template (org_id, kind, name, subject, body) values
  (p_org, 'offer', 'Offer letter', 'Offer of appointment as {{post}}',
E'Ref: {{offer_no}}\nDate: {{issue_date}}\n\nTo,\n{{candidate_name}}\n\nSubject: Offer of appointment as {{post}}\n\nDear {{candidate_name}},\n\nWe are pleased to offer you the post of {{post}} in the {{department}} department of {{organisation}}, {{location}}, on a {{employment_type}} basis.\n\nYour expected date of joining is {{joining_date}}. Your compensation will be {{ctc}}.\n\nThis offer is valid until {{valid_till}}. Please sign and return a copy of this letter as your acceptance. It is subject to verification of your documents and references.\n\nWe look forward to welcoming you.\n\nYours sincerely,\n\n\nAuthorised signatory\n{{organisation}}'),
  (p_org, 'appraisal', 'Appraisal letter', 'Performance review: {{cycle}}',
E'Ref: {{letter_no}}\nDate: {{issue_date}}\n\nTo,\n{{employee_name}} ({{employee_code}})\n{{designation}}, {{department}}\n\nSubject: Performance review: {{cycle}}\n\nDear {{employee_name}},\n\nYour performance review for {{cycle}} is complete. Your final rating is {{rating}} ({{rating_label}}).\n\n{{remarks}}\n\nThank you for your contribution.\n\nYours sincerely,\n\n\nAuthorised signatory\n{{organisation}}')
  on conflict (org_id, name) do nothing;
  get diagnostics m = row_count; n := n + m;

  insert into hr.onboarding_template (org_id, name) values (p_org, 'New joiner checklist') on conflict (org_id, name) do nothing;
  get diagnostics m = row_count; n := n + m;
  select id into v_t from hr.onboarding_template where org_id = p_org and name = 'New joiner checklist';
  if not exists (select 1 from hr.onboarding_template_task where template_id = v_t) then
    insert into hr.onboarding_template_task (org_id, template_id, title, assignee_role, due_after_days, document_kind, sort) values
      (p_org, v_t, 'Upload an ID proof', 'employee', 7, 'id_proof', 10),
      (p_org, v_t, 'Upload an address proof', 'employee', 7, 'address_proof', 20),
      (p_org, v_t, 'Upload education certificates', 'employee', 7, 'education', 30),
      (p_org, v_t, 'Upload experience certificates (if any)', 'employee', 7, 'experience', 40),
      (p_org, v_t, 'Upload a PAN card', 'employee', 7, 'pan_card', 50),
      (p_org, v_t, 'Upload bank proof (cancelled cheque or passbook page)', 'employee', 7, 'bank_proof', 60),
      (p_org, v_t, 'Upload a passport-size photo', 'employee', 7, 'photo', 70),
      (p_org, v_t, 'Check your details in My profile', 'employee', 7, null, 80),
      (p_org, v_t, 'Issue the appointment letter', 'hr', 0, null, 90),
      (p_org, v_t, 'Verify the uploaded documents', 'hr', 10, null, 100),
      (p_org, v_t, 'Set up an email account and system access', 'it', 0, null, 110),
      (p_org, v_t, 'Issue an ID card and workspace', 'admin', 2, null, 120),
      (p_org, v_t, 'Introduce the new joiner to the team', 'manager', 1, null, 130),
      (p_org, v_t, 'Agree goals for the first three months', 'manager', 14, null, 140);
    n := n + 14;
  end if;

  insert into hr.promotion_template (org_id, name, format, from_level, to_level, min_years, note, sections, rules, stages) values
  (p_org, 'Career advancement: scored format (API, 2018 style)', 'api', null, null, 4,
   'Starting values only. Set the levels, years and score minimums from your university''s statutes for each stage before using it.',
   '[{"key":"cat1","title":"Category I: teaching, learning and evaluation","kind":"score","min":75,"max":null},
     {"key":"cat2","title":"Category II: professional development, co-curricular and extension","kind":"score","min":15,"max":null},
     {"key":"cat3","title":"Category III: research and academic contribution","kind":"score","min":10,"max":null}]'::jsonb,
   '["Completed the required orientation and refresher courses","Holds the qualification the next level needs","No disciplinary action pending"]'::jsonb,
   '[{"name":"Head of department"},{"name":"Screening committee"},{"name":"Selection committee"}]'::jsonb),
  (p_org, 'Career advancement: no-score format (qualitative)', 'qualitative', null, null, 4,
   'For a draft or final rule that replaces API scores with a qualitative assessment. Edit the sections to match the notified format.',
   '[{"key":"teaching","title":"Teaching, learning and evaluation","kind":"narrative"},
     {"key":"research","title":"Research and scholarship","kind":"narrative"},
     {"key":"service","title":"Institutional service and extension","kind":"narrative"},
     {"key":"development","title":"Professional development","kind":"narrative"}]'::jsonb,
   '["Completed the required orientation and refresher courses","Holds the qualification the next level needs","No disciplinary action pending"]'::jsonb,
   '[{"name":"Head of department"},{"name":"Screening committee"},{"name":"Selection committee"}]'::jsonb)
  on conflict (org_id, name) do nothing;
  get diagnostics m = row_count; n := n + m;
  return n;
end $$;

-- ============================================================ audit, write guard, links
do $a$
declare t text;
begin
  -- Personal data of candidates, appraisal comments and committee comments are not copied
  -- into the access log's text; only the structural tables are.
  foreach t in array array['recruit_settings', 'requisition', 'opening', 'application', 'interview', 'offer', 'onboarding_template',
                           'onboarding_template_task', 'onboarding_task', 'review_cycle', 'promotion_template', 'promotion_case', 'training'] loop
    perform hr.attach_audit(format('hr.%I', t)::regclass);
  end loop;
  foreach t in array array['recruit_settings', 'requisition', 'opening', 'interview', 'interview_panel', 'offer', 'offer_counter',
                           'onboarding_template', 'onboarding_template_task', 'onboarding_task', 'review_cycle', 'review', 'goal',
                           'goal_rating', 'promotion_template', 'promotion_case', 'promotion_evidence', 'promotion_review', 'training'] loop
    perform hr.attach_write_guard(format('hr.%I', t)::regclass);
  end loop;
  -- Candidate rows: guarded on insert and update only. Removing them (retention clean-up,
  -- erase on request) must work even after a plan has lapsed.
  foreach t in array array['applicant', 'application'] loop
    execute format('drop trigger if exists write_guard on hr.%I', t);
    execute format('create trigger write_guard before insert or update on hr.%I for each row execute function hr.guard_writable()', t);
  end loop;
end $a$;

-- ============================================================ grants
grant select, insert, update, delete on hr.recruit_settings, hr.opening, hr.onboarding_template, hr.onboarding_template_task,
  hr.onboarding_task, hr.review_cycle, hr.promotion_template, hr.training to authenticated, service_role;
-- a cycle's stage moves only through hr.set_cycle_stage
revoke update on hr.review_cycle from authenticated;
grant update (name, period_start, period_end, scale_max, rating_labels, use_reviewer, calibrate, staff_category, letter_template_id)
  on hr.review_cycle to authenticated;
grant update on hr.interview to authenticated;
grant select on hr.requisition, hr.applicant, hr.application, hr.interview, hr.interview_panel, hr.offer, hr.review, hr.goal, hr.goal_rating,
  hr.promotion_case, hr.promotion_evidence, hr.promotion_review to authenticated;
grant all on hr.requisition, hr.applicant, hr.application, hr.interview, hr.interview_panel, hr.offer, hr.offer_counter, hr.apply_attempt,
  hr.storage_purge, hr.review, hr.goal, hr.goal_rating, hr.promotion_case, hr.promotion_evidence, hr.promotion_review to service_role;
revoke all on hr.offer_counter, hr.apply_attempt, hr.storage_purge from public, anon, authenticated;
-- onboarding task rows change only through hr.set_task (HR may add or remove a task by hand)
revoke update on hr.onboarding_task from authenticated;
-- the interview row's only direct change is a status the HR person sets
revoke update on hr.interview from authenticated;
grant update (status) on hr.interview to authenticated;
grant usage, select on all sequences in schema hr to authenticated, service_role;

-- New functions are open to everyone by default: close them, then open exactly what is meant.
revoke all on function
  hr._panel_app(uuid, bigint), hr._is_manager_of(uuid, bigint), hr._goal_rating_visible(uuid, bigint), hr.opening_check(), hr._careers_org(text),
  hr.public_careers(text, bigint), hr.public_apply(text, bigint, text, text, text, text, numeric, text, text, boolean, text, text, text, bigint, text),
  hr.public_apply_abort(bigint), hr._queue_files(uuid, text[]), hr._purge_org(uuid), hr.run_purge()
  from public, anon, authenticated;
grant execute on function hr._panel_app(uuid, bigint), hr._is_manager_of(uuid, bigint), hr._goal_rating_visible(uuid, bigint) to authenticated, service_role;
grant execute on function
  hr.public_careers(text, bigint), hr.public_apply(text, bigint, text, text, text, text, numeric, text, text, boolean, text, text, text, bigint, text),
  hr.public_apply_abort(bigint), hr._careers_org(text), hr.run_purge() to service_role;

revoke all on function
  hr.raise_requisition(uuid, text, bigint, bigint, bigint, integer, text, text, text, date), hr.decide_requisition(bigint, boolean, text),
  hr.cancel_requisition(bigint), hr.add_applicant(bigint, text, text, text, text, numeric, text, text, text),
  hr.set_resume(bigint, text, text, bigint), hr.move_application(bigint, text, text),
  hr.schedule_interview(bigint, text, text, timestamptz, integer, text, text, bigint[]), hr.cancel_interview(bigint),
  hr.submit_feedback(bigint, numeric, text, text),
  hr.issue_offer(bigint, bigint, date, text, date, bigint, bigint, bigint, text, text, text, jsonb), hr.decide_offer(bigint, text),
  hr.hire_candidate(bigint, text, bigint, bigint), hr.purge_now(uuid), hr.erase_applicant(bigint),
  hr.pending_purge(uuid, integer), hr.ack_purge(uuid, text[]), hr.start_onboarding(bigint, bigint), hr.set_task(bigint, text, text),
  hr.start_cycle_reviews(bigint), hr.set_reviewers(bigint, bigint, bigint), hr.set_cycle_stage(bigint, text),
  hr.save_goal(bigint, bigint, bigint, text, text, text, numeric), hr.delete_goal(bigint),
  hr.save_self_review(bigint, jsonb, numeric, text, boolean), hr.save_manager_review(bigint, jsonb, numeric, text, boolean),
  hr.calibrate(bigint, numeric, text, text), hr.my_reviews(uuid), hr.issue_appraisal_letters(bigint, bigint),
  hr.promotion_eligibility(bigint, bigint), hr.open_promotion_case(bigint, bigint, text), hr.save_promotion_claims(bigint, jsonb, jsonb),
  hr.submit_promotion_case(bigint), hr.assign_committee(bigint, integer, bigint), hr.remove_committee_member(bigint),
  hr.send_to_committee(bigint), hr.decide_promotion_review(bigint, text, text, jsonb),
  hr.record_promotion_outcome(bigint, boolean, date, text, text, bigint, text), hr.withdraw_promotion_case(bigint),
  hr.add_promotion_evidence(bigint, text, text, text, text, bigint), hr.remove_promotion_evidence(bigint),
  hr.verify_training(bigint, boolean), hr.seed_recruit_defaults(uuid)
  from public, anon;
grant execute on function
  hr.raise_requisition(uuid, text, bigint, bigint, bigint, integer, text, text, text, date), hr.decide_requisition(bigint, boolean, text),
  hr.cancel_requisition(bigint), hr.add_applicant(bigint, text, text, text, text, numeric, text, text, text),
  hr.set_resume(bigint, text, text, bigint), hr.move_application(bigint, text, text),
  hr.schedule_interview(bigint, text, text, timestamptz, integer, text, text, bigint[]), hr.cancel_interview(bigint),
  hr.submit_feedback(bigint, numeric, text, text),
  hr.issue_offer(bigint, bigint, date, text, date, bigint, bigint, bigint, text, text, text, jsonb), hr.decide_offer(bigint, text),
  hr.hire_candidate(bigint, text, bigint, bigint), hr.purge_now(uuid), hr.erase_applicant(bigint),
  hr.pending_purge(uuid, integer), hr.ack_purge(uuid, text[]), hr.start_onboarding(bigint, bigint), hr.set_task(bigint, text, text),
  hr.start_cycle_reviews(bigint), hr.set_reviewers(bigint, bigint, bigint), hr.set_cycle_stage(bigint, text),
  hr.save_goal(bigint, bigint, bigint, text, text, text, numeric), hr.delete_goal(bigint),
  hr.save_self_review(bigint, jsonb, numeric, text, boolean), hr.save_manager_review(bigint, jsonb, numeric, text, boolean),
  hr.calibrate(bigint, numeric, text, text), hr.my_reviews(uuid), hr.issue_appraisal_letters(bigint, bigint),
  hr.promotion_eligibility(bigint, bigint), hr.open_promotion_case(bigint, bigint, text), hr.save_promotion_claims(bigint, jsonb, jsonb),
  hr.submit_promotion_case(bigint), hr.assign_committee(bigint, integer, bigint), hr.remove_committee_member(bigint),
  hr.send_to_committee(bigint), hr.decide_promotion_review(bigint, text, text, jsonb),
  hr.record_promotion_outcome(bigint, boolean, date, text, text, bigint, text), hr.withdraw_promotion_case(bigint),
  hr.add_promotion_evidence(bigint, text, text, text, text, bigint), hr.remove_promotion_evidence(bigint),
  hr.verify_training(bigint, boolean), hr.seed_recruit_defaults(uuid)
  to authenticated, service_role;

-- ============================================================ nightly clean-up
do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('hr-recruit-purge'); exception when others then null; end;
    perform cron.schedule('hr-recruit-purge', '40 20 * * *', 'select hr.run_purge();');
  end if;
end $cron$;

commit;

notify pgrst, 'reload schema';
