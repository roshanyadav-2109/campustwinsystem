-- Eternity Placement, package C (2 of 3): jobs and internships, and the eligibility engine.
--   plc.job               job | internship | ppo_conversion; CTC annual INR; stipend monthly INR; draft -> pending (recruiter draft) -> open -> closed.
--   plc.eligibility       typed rules per job (jsonb). Only the keys below are accepted: there is NO gender (or any personal-attribute) rule.
--   plc.flag_def / plc.student_flag   office-defined yes/no flags a job can require (e.g. "Signed placement undertaking").
--   plc.eligibility_override          TPO head lets in (allow) or keeps out (block) one student for one job, with a reason (logged).
--   plc._c_eval(...)      ONE set-based evaluator: every student of the org (or one student) against one rule set.
--   plc.eligible(job)     -> (student_id, ok, failed_rules[])  office view; plc.eligible_one(job, student) single-student wrapper (apply, student pages).
--   plc.eligibility_preview(job, rules)   counts and excluded students with reasons, before saving.
-- Rule keys: min_cgpa, min_tenth, min_twelfth, min_diploma, min_ug_pct, max_active_backlogs, max_history_backlogs, max_gap_months,
--   programmes[], branches[], batch_years[], campuses[], flags[], twelfth_or_diploma (bool), apply_policy (bool).
-- Students who are debarred, opted out or graduated never qualify; placed students qualify only when apply_policy is on and the
-- placement policy (package D, plc.policy_block_set / plc.policy_check, called only when present) allows the offer.
begin;

-- ============================================================ 1. jobs
create table if not exists plc.job (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  company_id    bigint not null,
  drive_id      bigint,
  kind          text not null default 'job' check (kind in ('job', 'internship', 'ppo_conversion')),
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  location      text check (location is null or char_length(location) <= 200),
  work_mode     text not null default 'onsite' check (work_mode in ('onsite', 'remote', 'hybrid')),
  ctc_min       numeric(14,2) check (ctc_min is null or ctc_min >= 0),
  ctc_max       numeric(14,2) check (ctc_max is null or ctc_max >= 0),
  stipend       numeric(12,2) check (stipend is null or stipend >= 0),
  bond_months   smallint check (bond_months is null or bond_months between 0 and 120),
  joining_date  date,
  openings      integer check (openings is null or openings between 1 and 100000),
  description   text check (description is null or char_length(description) <= 10000),
  referral_note text check (referral_note is null or char_length(referral_note) <= 1000),
  status        text not null default 'draft' check (status in ('draft', 'pending', 'open', 'closed')),
  created_by    uuid default auth.uid(),
  approved_by   uuid,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (ctc_min is null or ctc_max is null or ctc_min <= ctc_max),
  unique (org_id, id),
  foreign key (org_id, company_id) references plc.company (org_id, id) on delete restrict
);
create index if not exists plc_job_company on plc.job (org_id, company_id);
create index if not exists plc_job_status on plc.job (org_id, status, created_at desc);
create index if not exists plc_job_drive on plc.job (org_id, drive_id) where drive_id is not null;

-- ============================================================ 2. eligibility rules, flags, overrides
create or replace function plc._c_rules_ok(r jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb;
begin
  if r is null or jsonb_typeof(r) <> 'object' then return false; end if;
  for k, v in select * from jsonb_each(r) loop
    if k in ('min_cgpa') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 10 then return false; end if;
    elsif k in ('min_tenth', 'min_twelfth', 'min_diploma', 'min_ug_pct') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 100 then return false; end if;
    elsif k in ('max_active_backlogs', 'max_history_backlogs') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 99 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then return false; end if;
    elsif k = 'max_gap_months' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 240 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then return false; end if;
    elsif k in ('programmes', 'branches', 'campuses', 'flags') then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 200
         or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 1 and 120) then return false; end if;
    elsif k = 'batch_years' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 50
         or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'number' or (e #>> '{}')::numeric not between 1990 and 2100) then return false; end if;
    elsif k in ('twelfth_or_diploma', 'apply_policy') then
      if jsonb_typeof(v) <> 'boolean' then return false; end if;
    else
      return false;   -- unknown key (gender, category, religion, anything else): refused
    end if;
  end loop;
  return true;
end $$;

create table if not exists plc.eligibility (
  org_id     uuid not null,
  job_id     bigint not null,
  rules      jsonb not null default '{}' check (plc._c_rules_ok(rules)),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (org_id, job_id),
  foreign key (org_id, job_id) references plc.job (org_id, id) on delete cascade
);

create table if not exists plc.flag_def (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  key        text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  label      text not null check (char_length(btrim(label)) between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (org_id, key)
);
create table if not exists plc.student_flag (
  org_id     uuid not null,
  student_id bigint not null,
  flag_key   text not null,
  set_by     uuid default auth.uid(),
  set_at     timestamptz not null default now(),
  primary key (org_id, student_id, flag_key),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  foreign key (org_id, flag_key) references plc.flag_def (org_id, key) on delete cascade
);
create index if not exists plc_student_flag_key on plc.student_flag (org_id, flag_key);

create table if not exists plc.eligibility_override (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  job_id     bigint not null,
  student_id bigint not null,
  kind       text not null check (kind in ('allow', 'block')),
  reason     text not null check (char_length(btrim(reason)) between 5 and 500),
  by_user    uuid default auth.uid(),
  at         timestamptz not null default now(),
  unique (org_id, job_id, student_id),
  foreign key (org_id, job_id) references plc.job (org_id, id) on delete cascade,
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);

-- ============================================================ 3. the evaluator (set-based; internal)
-- p_student null = every student of the org; otherwise just that one. p_job gives overrides and the CTC/kind for the policy.
create or replace function plc._c_eval(p_org uuid, p_rules jsonb, p_job bigint, p_student bigint default null)
returns table (student_id bigint, ok boolean, failed_rules text[])
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := coalesce(p_rules, '{}'); j plc.job; v_ctc numeric; v_kind text; v_pol boolean; v_blocked bigint[] := '{}';
begin
  if p_job is not null then select * into j from plc.job where id = p_job and org_id = p_org; end if;
  v_ctc := coalesce(j.ctc_max, j.ctc_min, j.stipend * 12);
  v_kind := case j.kind when 'internship' then 'internship' when 'ppo_conversion' then 'ppo' else 'offer' end;
  v_pol := coalesce((r ->> 'apply_policy')::boolean, false);

  if v_pol and p_student is not null and to_regprocedure('plc.policy_check(bigint,numeric,text,bigint,bigint)') is not null then
    execute 'select case when coalesce((select c.allowed from plc.policy_check($1, $2, $3, null, null) c limit 1), true) then ''{}''::bigint[] else array[$1] end'
      into v_blocked using p_student, v_ctc, v_kind;
  elsif v_pol and p_student is null and to_regprocedure('plc.policy_block_set(uuid,numeric,text)') is not null then
    execute 'select coalesce(array_agg(distinct b.student_id), ''{}'') from plc.policy_block_set($1, $2, $3) b where not b.allowed'
      into v_blocked using p_org, v_ctc, v_kind;
  end if;

  return query
  with s as (
    select st.* from plc.student st where st.org_id = p_org and (p_student is null or st.id = p_student)
  ), f as (
    select s.id,
      array_remove(array[
        case when s.status in ('debarred', 'opted_out', 'graduated') or (s.status = 'placed' and not v_pol) then 'status' end,
        case when r ? 'min_cgpa' and coalesce(s.cgpa, -1) < (r ->> 'min_cgpa')::numeric then 'min_cgpa' end,
        case when r ? 'min_tenth' and coalesce(s.tenth_pct, -1) < (r ->> 'min_tenth')::numeric then 'min_tenth' end,
        case when r ? 'min_twelfth' and not (coalesce(s.twelfth_pct, -1) >= (r ->> 'min_twelfth')::numeric
              or (coalesce((r ->> 'twelfth_or_diploma')::boolean, false) and coalesce(s.diploma_pct, -1) >= (r ->> 'min_twelfth')::numeric)) then 'min_twelfth' end,
        case when r ? 'min_diploma' and coalesce(s.diploma_pct, -1) < (r ->> 'min_diploma')::numeric then 'min_diploma' end,
        case when r ? 'min_ug_pct' and coalesce(s.ug_pct, -1) < (r ->> 'min_ug_pct')::numeric then 'min_ug_pct' end,
        case when r ? 'max_active_backlogs' and s.active_backlogs > (r ->> 'max_active_backlogs')::int then 'max_active_backlogs' end,
        case when r ? 'max_history_backlogs' and s.history_backlogs > (r ->> 'max_history_backlogs')::int then 'max_history_backlogs' end,
        case when r ? 'max_gap_months' and s.gap_months > (r ->> 'max_gap_months')::int then 'max_gap_months' end,
        case when jsonb_array_length(coalesce(r -> 'programmes', '[]')) > 0 and not coalesce((r -> 'programmes') ? s.programme, false) then 'programmes' end,
        case when jsonb_array_length(coalesce(r -> 'branches', '[]')) > 0 and not coalesce((r -> 'branches') ? s.branch, false) then 'branches' end,
        case when jsonb_array_length(coalesce(r -> 'campuses', '[]')) > 0 and not coalesce((r -> 'campuses') ? s.campus, false) then 'campuses' end,
        case when jsonb_array_length(coalesce(r -> 'batch_years', '[]')) > 0 and not coalesce((r -> 'batch_years') @> to_jsonb(s.batch_year::int), false) then 'batch_years' end,
        case when jsonb_array_length(coalesce(r -> 'flags', '[]')) > 0 and exists (
               select 1 from jsonb_array_elements_text(r -> 'flags') need
               where not exists (select 1 from plc.student_flag sf where sf.org_id = p_org and sf.student_id = s.id and sf.flag_key = need)) then 'flags' end,
        case when v_pol and s.id = any (v_blocked) then 'policy' end,
        case when o.kind = 'block' then 'blocked' end
      ], null) fr,
      o.kind ok_kind
    from s left join plc.eligibility_override o on o.org_id = p_org and o.job_id = p_job and o.student_id = s.id
  )
  select f.id, (coalesce(f.ok_kind = 'allow', false) or cardinality(f.fr) = 0), f.fr from f;
end $$;

-- ============================================================ 4. public functions
-- may see eligibility lists: TPO head, coordinators (their students only, by package B's scope), faculty coordinators (own students)
create or replace function plc.eligible(p_job bigint) returns table (student_id bigint, ok boolean, failed_rules text[])
language plpgsql stable security definer set search_path = '' as $$
declare j plc.job;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or not (plc._c_office_write(j.org_id) or plc.has_role(j.org_id, 'faculty_coordinator')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query select e.student_id, e.ok, e.failed_rules
    from plc._c_eval(j.org_id, (select el.rules from plc.eligibility el where el.org_id = j.org_id and el.job_id = j.id), j.id) e
    join plc.student s on s.id = e.student_id
   where plc._stu_scope_ok(j.org_id, s.campus, s.department, s.programme);
end $$;

-- One student and one job: the student themself, or office in scope. Used by apply and by the student's drive list.
create or replace function plc.eligible_one(p_job bigint, p_student bigint) returns table (ok boolean, failed_rules text[])
language plpgsql stable security definer set search_path = '' as $$
declare j plc.job; s plc.student;
begin
  select * into j from plc.job where id = p_job;
  select * into s from plc.student where id = p_student and org_id = j.org_id;
  if j.id is null or s.id is null then raise exception 'Not found' using errcode = 'P0002'; end if;
  if not coalesce((s.user_id = auth.uid() and auth.uid() is not null and not app.second_step_pending()) or plc._stu_scope_ok(j.org_id, s.campus, s.department, s.programme), false) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query select e.ok, e.failed_rules
    from plc._c_eval(j.org_id, (select el.rules from plc.eligibility el where el.org_id = j.org_id and el.job_id = j.id), j.id, s.id) e;
end $$;

-- Before saving: how many qualify under these rules and why the others do not (first p_limit excluded, office scope).
create or replace function plc.eligibility_preview(p_job bigint, p_rules jsonb, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare j plc.job; v jsonb;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or not plc._c_office_write(j.org_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not plc._c_rules_ok(coalesce(p_rules, '{}')) then raise exception 'These rules are not valid (only the listed rule types are allowed)'; end if;
  with e as (
    select e.*, s.full_name, s.roll_number, s.programme, s.branch, s.batch_year, s.status
    from plc._c_eval(j.org_id, p_rules, j.id) e join plc.student s on s.id = e.student_id
    where plc._stu_scope_ok(j.org_id, s.campus, s.department, s.programme))
  select jsonb_build_object(
    'eligible', count(*) filter (where ok), 'excluded', count(*) filter (where not ok), 'total', count(*),
    'by_rule', coalesce((select jsonb_object_agg(fr, n) from (select fr, count(*) n from e, unnest(e.failed_rules) fr where not e.ok group by fr) x), '{}'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('student_id', x.student_id, 'name', x.full_name, 'roll', x.roll_number, 'programme', x.programme,
               'branch', x.branch, 'batch', x.batch_year, 'status', x.status, 'failed', x.failed_rules) order by x.roll_number)
             from (select * from e where not e.ok order by e.roll_number limit greatest(1, least(coalesce(p_limit, 100), 500))) x), '[]'))
  into v from e;
  return v;
end $$;

-- p: {title, kind, location, work_mode, ctc_min, ctc_max, stipend, bond_months, joining_date, openings, description, referral_note, drive_id}
create or replace function plc.job_save(p_org uuid, p_id bigint, p_company bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare j plc.job; c plc.company; v_id bigint; v_drive bigint := nullif(p ->> 'drive_id', '')::bigint; v_drive_company bigint;
begin
  if p_id is not null then
    select * into j from plc.job where id = p_id and org_id = p_org;
    if j.id is null then raise exception 'Job not found'; end if;
    p_company := j.company_id;
  end if;
  select * into c from plc.company where id = p_company and org_id = p_org;
  if c.id is null or not plc._c_company_write(p_org, c.id) then raise exception 'You cannot add or change jobs of this company' using errcode = '42501'; end if;
  if c.status = 'blacklisted' then raise exception 'This company is blacklisted'; end if;
  if char_length(btrim(coalesce(p ->> 'title', ''))) not between 1 and 200 then raise exception 'Give the job title'; end if;
  if v_drive is not null then
    if to_regclass('plc.drive') is null then raise exception 'Drives are not set up yet'; end if;
    execute 'select company_id from plc.drive where id = $1 and org_id = $2' into v_drive_company using v_drive, p_org;
    if v_drive_company is distinct from c.id then raise exception 'That drive belongs to another company'; end if;
  end if;
  if p_id is null then
    insert into plc.job (org_id, company_id, drive_id, kind, title, location, work_mode, ctc_min, ctc_max, stipend, bond_months, joining_date, openings, description, referral_note)
    values (p_org, c.id, v_drive, coalesce(nullif(p ->> 'kind', ''), 'job'), btrim(p ->> 'title'), nullif(btrim(p ->> 'location'), ''),
            coalesce(nullif(p ->> 'work_mode', ''), 'onsite'), nullif(p ->> 'ctc_min', '')::numeric, nullif(p ->> 'ctc_max', '')::numeric,
            nullif(p ->> 'stipend', '')::numeric, nullif(p ->> 'bond_months', '')::smallint, nullif(p ->> 'joining_date', '')::date,
            nullif(p ->> 'openings', '')::int, nullif(btrim(p ->> 'description'), ''), nullif(btrim(p ->> 'referral_note'), ''))
    returning id into v_id;
    insert into plc.eligibility (org_id, job_id, rules) values (p_org, v_id, '{}');
  else
    update plc.job set drive_id = v_drive, kind = coalesce(nullif(p ->> 'kind', ''), 'job'), title = btrim(p ->> 'title'), location = nullif(btrim(p ->> 'location'), ''),
      work_mode = coalesce(nullif(p ->> 'work_mode', ''), 'onsite'), ctc_min = nullif(p ->> 'ctc_min', '')::numeric, ctc_max = nullif(p ->> 'ctc_max', '')::numeric,
      stipend = nullif(p ->> 'stipend', '')::numeric, bond_months = nullif(p ->> 'bond_months', '')::smallint, joining_date = nullif(p ->> 'joining_date', '')::date,
      openings = nullif(p ->> 'openings', '')::int, description = nullif(btrim(p ->> 'description'), ''), referral_note = nullif(btrim(p ->> 'referral_note'), ''),
      updated_at = now()
    where id = j.id;
    v_id := j.id;
  end if;
  return v_id;
end $$;

-- draft|pending -> open (approve), open -> closed, closed -> open (reopen), open -> draft (pull back).
create or replace function plc.job_set_status(p_job bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare j plc.job; c plc.company;
begin
  select * into j from plc.job where id = p_job for update;
  if j.id is null or not plc._c_company_write(j.org_id, j.company_id) then raise exception 'You cannot change this job' using errcode = '42501'; end if;
  if p_status not in ('draft', 'open', 'closed') then raise exception 'Unknown status'; end if;
  select * into c from plc.company where id = j.company_id;
  if p_status = 'open' and c.status = 'blacklisted' then raise exception 'This company is blacklisted'; end if;
  if p_status = 'open' and j.status in ('draft', 'pending') then
    update plc.job set status = 'open', approved_by = auth.uid(), approved_at = now(), updated_at = now() where id = j.id;
  else
    update plc.job set status = p_status, updated_at = now() where id = j.id;
  end if;
end $$;

create or replace function plc.job_delete(p_job bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare j plc.job; v_n int := 0;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or not plc._c_company_write(j.org_id, j.company_id) then raise exception 'You cannot change this job' using errcode = '42501'; end if;
  if to_regclass('plc.application') is not null then
    execute 'select count(*) from plc.application where job_id = $1' into v_n using j.id;
  end if;
  if v_n > 0 then raise exception 'Students have applied to this job; close it instead'; end if;
  delete from plc.job where id = j.id;
end $$;

create or replace function plc.eligibility_save(p_job bigint, p_rules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare j plc.job;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or not plc._c_company_write(j.org_id, j.company_id) then raise exception 'You cannot change this job' using errcode = '42501'; end if;
  if not plc._c_rules_ok(coalesce(p_rules, '{}')) then raise exception 'These rules are not valid (only the listed rule types are allowed)'; end if;
  insert into plc.eligibility (org_id, job_id, rules, updated_by, updated_at) values (j.org_id, j.id, coalesce(p_rules, '{}'), auth.uid(), now())
    on conflict (org_id, job_id) do update set rules = excluded.rules, updated_by = auth.uid(), updated_at = now();
end $$;

-- TPO head only; reason required; logged in the audit trail (table trigger) and the access log.
create or replace function plc.eligibility_override_set(p_job bigint, p_student bigint, p_kind text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare j plc.job;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or not plc.has_role(j.org_id, 'tpo_head') then raise exception 'Only the TPO head can override eligibility' using errcode = '42501'; end if;
  if not exists (select 1 from plc.student where id = p_student and org_id = j.org_id) then raise exception 'Student not found'; end if;
  if p_kind is null then
    delete from plc.eligibility_override where org_id = j.org_id and job_id = j.id and student_id = p_student;
    return;
  end if;
  if p_kind not in ('allow', 'block') then raise exception 'Unknown override'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give the reason (at least 5 characters)'; end if;
  insert into plc.eligibility_override (org_id, job_id, student_id, kind, reason) values (j.org_id, j.id, p_student, p_kind, btrim(p_reason))
    on conflict (org_id, job_id, student_id) do update set kind = excluded.kind, reason = excluded.reason, by_user = auth.uid(), at = now();
end $$;

create or replace function plc.flag_def_save(p_org uuid, p_key text, p_label text, p_delete boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc._c_office_write(p_org) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_delete then delete from plc.flag_def where org_id = p_org and key = p_key; return; end if;
  if (select count(*) from plc.flag_def where org_id = p_org) >= 50 and not exists (select 1 from plc.flag_def where org_id = p_org and key = p_key) then
    raise exception 'Up to 50 flags';
  end if;
  insert into plc.flag_def (org_id, key, label) values (p_org, p_key, btrim(p_label))
    on conflict (org_id, key) do update set label = excluded.label;
end $$;

-- Set or clear a flag on many students at once (office in scope; others skipped). Returns how many changed.
create or replace function plc.student_flag_set(p_org uuid, p_key text, p_students bigint[], p_on boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not (plc._c_office_write(p_org) or plc.has_role(p_org, 'faculty_coordinator')) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from plc.flag_def where org_id = p_org and key = p_key) then raise exception 'Unknown flag'; end if;
  if cardinality(coalesce(p_students, '{}')) > 5000 then raise exception 'Up to 5000 students at a time'; end if;
  if p_on then
    insert into plc.student_flag (org_id, student_id, flag_key)
    select p_org, s.id, p_key from plc.student s where s.org_id = p_org and s.id = any (p_students)
      and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
    on conflict do nothing;
  else
    delete from plc.student_flag f using plc.student s
     where f.org_id = p_org and f.flag_key = p_key and f.student_id = any (p_students) and s.id = f.student_id
       and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme);
  end if;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 0404's list counter, now that jobs exist
create or replace function plc._c_company_open_jobs(p_org uuid, p_company bigint) returns int
language sql stable set search_path = '' as $$
  select count(*)::int from plc.job j where j.org_id = p_org and j.company_id = p_company and j.status = 'open'
$$;

-- ============================================================ 5. row security, grants, audit
alter table plc.job enable row level security;
alter table plc.eligibility enable row level security;
alter table plc.flag_def enable row level security;
alter table plc.student_flag enable row level security;
alter table plc.eligibility_override enable row level security;
-- Office reads jobs of companies in its scope; students read open jobs (their own eligibility comes from eligible_one).
drop policy if exists job_read on plc.job;
create policy job_read on plc.job for select to authenticated using (
  plc._c_company_ok(org_id, company_id) or (status in ('open', 'closed') and plc.my_student(org_id) is not null));
drop policy if exists eligibility_read on plc.eligibility;
create policy eligibility_read on plc.eligibility for select to authenticated using (
  exists (select 1 from plc.job j where j.org_id = eligibility.org_id and j.id = eligibility.job_id
          and (plc._c_company_ok(j.org_id, j.company_id) or (j.status in ('open', 'closed') and plc.my_student(j.org_id) is not null))));
drop policy if exists flag_def_read on plc.flag_def;
create policy flag_def_read on plc.flag_def for select to authenticated using (plc._c_office_read(org_id) or plc.my_student(org_id) is not null);
drop policy if exists student_flag_read on plc.student_flag;
create policy student_flag_read on plc.student_flag for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists override_read on plc.eligibility_override;
create policy override_read on plc.eligibility_override for select to authenticated using (plc._c_office_write(org_id));

revoke all on plc.job, plc.eligibility, plc.flag_def, plc.student_flag, plc.eligibility_override from public, anon, authenticated;
grant select on plc.job, plc.eligibility, plc.flag_def, plc.student_flag, plc.eligibility_override to authenticated;
grant all on plc.job, plc.eligibility, plc.flag_def, plc.student_flag, plc.eligibility_override to service_role;

revoke all on function plc._c_rules_ok(jsonb), plc._c_eval(uuid, jsonb, bigint, bigint), plc._c_company_open_jobs(uuid, bigint) from public, anon, authenticated;
-- row policies call these two
grant execute on function plc._c_office_read(uuid), plc._c_office_write(uuid) to authenticated;
revoke all on function plc.eligible(bigint), plc.eligible_one(bigint, bigint), plc.eligibility_preview(bigint, jsonb, int), plc.job_save(uuid, bigint, bigint, jsonb),
  plc.job_set_status(bigint, text), plc.job_delete(bigint), plc.eligibility_save(bigint, jsonb), plc.eligibility_override_set(bigint, bigint, text, text),
  plc.flag_def_save(uuid, text, text, boolean), plc.student_flag_set(uuid, text, bigint[], boolean) from public, anon;
grant execute on function plc.eligible(bigint), plc.eligible_one(bigint, bigint), plc.eligibility_preview(bigint, jsonb, int), plc.job_save(uuid, bigint, bigint, jsonb),
  plc.job_set_status(bigint, text), plc.job_delete(bigint), plc.eligibility_save(bigint, jsonb), plc.eligibility_override_set(bigint, bigint, text, text),
  plc.flag_def_save(uuid, text, text, boolean), plc.student_flag_set(uuid, text, bigint[], boolean) to authenticated;

select plc.audit_attach(t) from unnest(array['plc.job', 'plc.eligibility', 'plc.flag_def', 'plc.student_flag', 'plc.eligibility_override']::regclass[]) t;
select plc.attach_write_guard(t) from unnest(array['plc.job', 'plc.eligibility', 'plc.flag_def', 'plc.student_flag', 'plc.eligibility_override']::regclass[]) t;

notify pgrst, 'reload schema';
commit;
