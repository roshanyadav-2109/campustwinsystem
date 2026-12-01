-- Eternity Placement, package B (0403): resume builder and uploaded PDF resumes. Needs 0400 and 0402. Idempotent.
-- plc.resume: a built resume (template + sections in data). Education is NOT stored here: it is drawn from the verified record
--   (plc.student, plc.academic_term) every time the resume is shown, so a student cannot change marks through a resume.
-- plc.resume_file: an uploaded PDF in private R2 (PDF only, 2 MB, at most 3 per student).
-- One default resume per student across both tables (plc.set_default_resume). When the office turns on
-- "office approves resumes" (plc.student_settings.require_resume_approval), a resume is usable for drives only once approved;
-- any edit sends a built resume back to draft. plc.resume_usable(org, student, kind, id) is the check package C calls at apply time.
begin;

create table if not exists plc.resume (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  student_id   bigint not null,
  title        text not null default 'My resume' check (char_length(btrim(title)) between 1 and 80),
  template_key text not null default 'classic' check (template_key in ('classic', 'modern', 'compact')),
  data         jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 60000),
  show_photo   boolean not null default false,
  is_default   boolean not null default false,
  approval     text not null default 'draft' check (approval in ('draft', 'submitted', 'approved', 'changes_requested')),
  reviewed_by  uuid,
  reviewed_at  timestamptz,
  review_note  text check (review_note is null or char_length(review_note) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  unique (org_id, id)
);
create unique index if not exists plc_resume_one_default on plc.resume (student_id) where is_default;
create index if not exists plc_resume_student on plc.resume (org_id, student_id, updated_at desc);
create index if not exists plc_resume_submitted on plc.resume (org_id, updated_at) where approval = 'submitted';

create table if not exists plc.resume_file (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  student_id  bigint not null,
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  r2_key      text not null,
  mime        text not null default 'application/pdf' check (mime = 'application/pdf'),
  bytes       integer not null check (bytes between 1 and 2097152),
  is_default  boolean not null default false,
  approval    text not null default 'submitted' check (approval in ('submitted', 'approved', 'changes_requested')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 500),
  created_at  timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade,
  unique (org_id, id),
  check (r2_key ~ '^placement/[0-9a-f-]{36}/resume/[0-9]+/[A-Za-z0-9._-]{1,120}\.pdf$'
         and r2_key like 'placement/' || org_id::text || '/resume/' || student_id::text || '/%')
);
create unique index if not exists plc_resume_file_one_default on plc.resume_file (student_id) where is_default;
create unique index if not exists plc_resume_file_key on plc.resume_file (r2_key);
create index if not exists plc_resume_file_student on plc.resume_file (org_id, student_id, created_at desc);
create index if not exists plc_resume_file_submitted on plc.resume_file (org_id, created_at) where approval = 'submitted';

create or replace function plc._resume_limits() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'resume_file' and (select count(*) from plc.resume_file f where f.student_id = new.student_id) >= 3 then
    raise exception 'You can keep up to 3 uploaded resumes; remove one first';
  end if;
  if tg_table_name = 'resume' and (select count(*) from plc.resume r where r.student_id = new.student_id) >= 5 then
    raise exception 'You can keep up to 5 built resumes; remove one first';
  end if;
  return new;
end $$;
drop trigger if exists resume_limits on plc.resume;
create trigger resume_limits before insert on plc.resume for each row execute function plc._resume_limits();
drop trigger if exists resume_limits on plc.resume_file;
create trigger resume_limits before insert on plc.resume_file for each row execute function plc._resume_limits();
drop trigger if exists stu_touch on plc.resume;
create trigger stu_touch before update on plc.resume for each row execute function plc._stu_touch();

alter table plc.resume enable row level security;
alter table plc.resume_file enable row level security;
drop policy if exists resume_read on plc.resume;
create policy resume_read on plc.resume for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists resume_file_read on plc.resume_file;
create policy resume_file_read on plc.resume_file for select to authenticated using (plc._stu_visible(org_id, student_id));

-- ------------------------------------------------------------ the sections a built resume may hold
-- data = {summary, projects[{title, role, from, to, description, link}], experience[{organisation, role, from, to, description}],
--         skills[text], certifications[{name, issuer, year, link}], achievements[text], links[{label, url}], activities[text]}
-- Unknown keys are refused; lists and texts are capped; links must be https.
create or replace function plc._resume_clean(p_data jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text; d jsonb := coalesce(p_data, '{}'::jsonb); v_lists jsonb := '{"projects":8,"experience":8,"skills":40,"certifications":12,"achievements":12,"links":8,"activities":12}';
begin
  if jsonb_typeof(d) <> 'object' then raise exception 'Bad resume data'; end if;
  for k in select jsonb_object_keys(d) loop
    if k not in ('summary', 'projects', 'experience', 'skills', 'certifications', 'achievements', 'links', 'activities') then raise exception 'Unknown resume section %', k; end if;
    if k = 'summary' then
      if jsonb_typeof(d -> k) not in ('string', 'null') or char_length(coalesce(d ->> k, '')) > 1200 then raise exception 'The summary can be up to 1,200 characters'; end if;
    else
      if jsonb_typeof(d -> k) <> 'array' then raise exception 'Section % must be a list', k; end if;
      if jsonb_array_length(d -> k) > (v_lists ->> k)::int then raise exception 'Section % can have up to % entries', k, v_lists ->> k; end if;
      if k in ('skills', 'achievements', 'activities') then
        if exists (select 1 from jsonb_array_elements(d -> k) e where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 300) then
          raise exception 'Entries in % must be short texts', k;
        end if;
      else
        if exists (select 1 from jsonb_array_elements(d -> k) e where jsonb_typeof(e) <> 'object'
                   or exists (select 1 from jsonb_each(e) f where jsonb_typeof(f.value) not in ('string', 'null') or char_length(coalesce(f.value #>> '{}', '')) > 1500
                              or f.key not in ('title', 'role', 'from', 'to', 'description', 'link', 'organisation', 'name', 'issuer', 'year', 'label', 'url'))) then
          raise exception 'Entries in % have unknown or too-long fields', k;
        end if;
        if exists (select 1 from jsonb_array_elements(d -> k) e, jsonb_each_text(e) f
                   where f.key in ('link', 'url') and coalesce(f.value, '') <> '' and (f.value !~ '^https://[^[:space:]<>"]+$' or char_length(f.value) not between 11 and 300)) then
          raise exception 'Links must start with https://';
        end if;
      end if;
    end if;
  end loop;
  return d;
end $$;

-- ------------------------------------------------------------ student functions
-- Save (p_id null = new). Any change sends the resume back to draft when approval is on; returns the id.
create or replace function plc.save_resume(p_org uuid, p_id bigint, p_title text, p_template text, p_data jsonb, p_show_photo boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); v_id bigint; d jsonb;
begin
  if v_me is null then raise exception 'Your student record is not linked to this login'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  d := plc._resume_clean(p_data);
  if p_template not in ('classic', 'modern', 'compact') then raise exception 'Choose a template'; end if;
  if coalesce(p_show_photo, false) and not coalesce((select ss.allow_photo from plc.student_settings ss where ss.org_id = p_org), false) then
    raise exception 'Photos are turned off by the placement office';
  end if;
  if p_id is null then
    insert into plc.resume (org_id, student_id, title, template_key, data, show_photo, is_default)
    values (p_org, v_me, coalesce(nullif(btrim(p_title), ''), 'My resume'), p_template, d, coalesce(p_show_photo, false),
            not exists (select 1 from plc.resume r where r.student_id = v_me and r.is_default) and not exists (select 1 from plc.resume_file f where f.student_id = v_me and f.is_default))
    returning id into v_id;
  else
    update plc.resume set title = coalesce(nullif(btrim(p_title), ''), title), template_key = p_template, data = d, show_photo = coalesce(p_show_photo, false),
           approval = case when (title, template_key, data, show_photo) is distinct from (coalesce(nullif(btrim(p_title), ''), title), p_template, d, coalesce(p_show_photo, false))
                           then 'draft' else approval end
    where id = p_id and org_id = p_org and student_id = v_me
    returning id into v_id;
    if v_id is null then raise exception 'Resume not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function plc.submit_resume(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update plc.resume set approval = 'submitted' where id = p_id and org_id = p_org and student_id = plc.my_student(p_org) and approval in ('draft', 'changes_requested');
  if not found then raise exception 'Resume not found or already sent'; end if;
end $$;

create or replace function plc.delete_resume(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from plc.resume where id = p_id and org_id = p_org and student_id = plc.my_student(p_org);
  if not found then raise exception 'Resume not found'; end if;
end $$;

-- Upload: the app has checked the file landed (size, type) before calling this.
create or replace function plc.add_resume_file(p_org uuid, p_title text, p_key text, p_bytes integer) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); v_id bigint;
begin
  if v_me is null then raise exception 'Your student record is not linked to this login'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  insert into plc.resume_file (org_id, student_id, title, r2_key, bytes, is_default)
  values (p_org, v_me, coalesce(nullif(left(btrim(p_title), 80), ''), 'Resume'), p_key, p_bytes,
          not exists (select 1 from plc.resume r where r.student_id = v_me and r.is_default) and not exists (select 1 from plc.resume_file f where f.student_id = v_me and f.is_default))
  returning id into v_id;
  return v_id;
end $$;

-- Returns the storage key so the app removes the file.
create or replace function plc.delete_resume_file(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_key text;
begin
  delete from plc.resume_file where id = p_id and org_id = p_org and student_id = plc.my_student(p_org) returning r2_key into v_key;
  if v_key is null then raise exception 'Resume not found'; end if;
  return v_key;
end $$;

-- p_kind: 'built' (plc.resume) or 'file' (plc.resume_file).
create or replace function plc.set_default_resume(p_org uuid, p_kind text, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org);
begin
  if v_me is null then raise exception 'Your student record is not linked to this login'; end if;
  if p_kind = 'built' and not exists (select 1 from plc.resume r where r.id = p_id and r.student_id = v_me) then raise exception 'Resume not found'; end if;
  if p_kind = 'file' and not exists (select 1 from plc.resume_file f where f.id = p_id and f.student_id = v_me) then raise exception 'Resume not found'; end if;
  if p_kind not in ('built', 'file') then raise exception 'Resume not found'; end if;
  update plc.resume set is_default = false where student_id = v_me and is_default and not (p_kind = 'built' and id = p_id);
  update plc.resume_file set is_default = false where student_id = v_me and is_default and not (p_kind = 'file' and id = p_id);
  if p_kind = 'built' then update plc.resume set is_default = true where id = p_id and not is_default;
  else update plc.resume_file set is_default = true where id = p_id and not is_default; end if;
end $$;

-- ------------------------------------------------------------ office review (head, coordinator or faculty coordinator in scope)
create or replace function plc.review_resume(p_org uuid, p_kind text, p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_student bigint; s plc.student; v_status text := case when p_approve then 'approved' else 'changes_requested' end;
begin
  if p_kind = 'built' then select student_id into v_student from plc.resume where id = p_id and org_id = p_org;
  elsif p_kind = 'file' then select student_id into v_student from plc.resume_file where id = p_id and org_id = p_org;
  else raise exception 'Resume not found'; end if;
  select * into s from plc.student where id = v_student;
  if not found or not plc._stu_scope_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Resume not found'; end if;
  if s.user_id = auth.uid() then raise exception 'You cannot review your own resume'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say what to change'; end if;
  if p_kind = 'built' then
    update plc.resume set approval = v_status, reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(nullif(btrim(p_note), ''), 500) where id = p_id;
  else
    update plc.resume_file set approval = v_status, reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(nullif(btrim(p_note), ''), 500) where id = p_id;
  end if;
  perform plc.notify(p_org, s.user_id, 'resume_' || v_status, 'resume:' || p_kind || ':' || p_id);
end $$;

-- Resumes waiting for the office (only when approval is on, but listed either way so nothing is lost).
create or replace function plc.resume_review_queue(p_org uuid, p_limit int default 100)
returns table (kind text, id bigint, student_id bigint, student_name text, roll_number text, programme text, title text, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from (
    select 'built'::text, r.id, s.id, s.full_name, s.roll_number, s.programme, r.title, r.updated_at
    from plc.resume r join plc.student s on s.id = r.student_id
    where r.org_id = p_org and r.approval = 'submitted' and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
    union all
    select 'file', f.id, s.id, s.full_name, s.roll_number, s.programme, f.title, f.created_at
    from plc.resume_file f join plc.student s on s.id = f.student_id
    where f.org_id = p_org and f.approval = 'submitted' and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
  ) q order by 8 limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;

-- ------------------------------------------------------------ for other packages and the views
-- C calls this when a student applies with a resume: it belongs to the student and, when approval is on, is approved.
create or replace function plc.resume_usable(p_org uuid, p_student bigint, p_kind text, p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'built' then exists (select 1 from plc.resume r where r.id = p_id and r.org_id = p_org and r.student_id = p_student
                              and (r.approval = 'approved' or not coalesce((select ss.require_resume_approval from plc.student_settings ss where ss.org_id = p_org), false)))
    when 'file' then exists (select 1 from plc.resume_file f where f.id = p_id and f.org_id = p_org and f.student_id = p_student
                             and (f.approval = 'approved' or not coalesce((select ss.require_resume_approval from plc.student_settings ss where ss.org_id = p_org), false)))
    else false end
$$;

-- A built resume with its verified education, for showing or printing. Own resume, or office/faculty in scope (logged).
-- Recruiter access is decided by plc.can_view_student (package A/E) and logged there.
create or replace function plc.resume_view(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r plc.resume; s plc.student; p plc.student_profile; v_own boolean; v_rec boolean := false;
begin
  select * into r from plc.resume where id = p_id and org_id = p_org;
  if not found then return null; end if;
  select * into s from plc.student where id = r.student_id;
  v_own := s.user_id = auth.uid() and not app.second_step_pending();
  if not v_own and not plc._stu_scope_ok(p_org, s.campus, s.department, s.programme) then
    v_rec := coalesce(plc.can_view_student(p_org, s.id), false);
    if not v_rec then return null; end if;
  end if;
  if not v_own then perform plc.log_access(p_org, 'view', 'resume:' || p_id, s.full_name); end if;
  select * into p from plc.student_profile where student_id = s.id;
  return jsonb_build_object(
    'id', r.id, 'title', r.title, 'template', r.template_key, 'data', r.data, 'approval', r.approval, 'review_note', r.review_note,
    'is_default', r.is_default, 'updated_at', r.updated_at,
    'show_photo', r.show_photo and p.photo_key is not null and coalesce((select ss.allow_photo from plc.student_settings ss where ss.org_id = p_org), false),
    'student', jsonb_build_object('id', s.id, 'name', s.full_name, 'email', case when v_rec then null else s.email end,
                                  'phone', case when v_rec then null else s.phone end,
                                  'programme', s.programme, 'branch', s.branch, 'batch_year', s.batch_year, 'campus', s.campus, 'roll_number', case when v_rec then null else s.roll_number end,
                                  'headline', p.headline, 'linkedin', p.linkedin, 'github', p.github, 'portfolio', p.portfolio),
    'education', jsonb_build_object('cgpa', s.cgpa, 'tenth_pct', s.tenth_pct, 'twelfth_pct', s.twelfth_pct, 'diploma_pct', s.diploma_pct, 'ug_pct', s.ug_pct,
                                    'active_backlogs', s.active_backlogs, 'verified_via', s.verified_via,
                                    'terms', coalesce((select jsonb_agg(jsonb_build_object('term', t.term, 'label', t.label, 'sgpa', t.sgpa) order by t.term)
                                                       from plc.academic_term t where t.student_id = s.id), '[]')));
end $$;

-- Storage key of an uploaded resume for the person asking: own, office/faculty in scope (logged), or a recruiter allowed by
-- plc.can_view_student (logged).
create or replace function plc.resume_file_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare f plc.resume_file; s plc.student;
begin
  select * into f from plc.resume_file where id = p_id and org_id = p_org;
  if not found then return null; end if;
  select * into s from plc.student where id = f.student_id;
  if s.user_id = auth.uid() and not app.second_step_pending() then return f.r2_key; end if;
  if not (plc._stu_scope_ok(p_org, s.campus, s.department, s.programme) or coalesce(plc.can_view_student(p_org, s.id), false)) then return null; end if;
  perform plc.log_access(p_org, 'download', 'resume_file:' || p_id, s.full_name || ': ' || f.title);
  return f.r2_key;
end $$;

-- The student's resumes (built and uploaded) in one list.
create or replace function plc.my_resumes(p_org uuid)
returns table (kind text, id bigint, title text, template_key text, is_default boolean, approval text, review_note text, bytes integer, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select 'built'::text, r.id, r.title, r.template_key, r.is_default, r.approval, r.review_note, null::int, r.updated_at
  from plc.resume r where r.org_id = p_org and r.student_id = plc.my_student(p_org)
  union all
  select 'file', f.id, f.title, null, f.is_default, f.approval, f.review_note, f.bytes, f.created_at
  from plc.resume_file f where f.org_id = p_org and f.student_id = plc.my_student(p_org)
  order by 5 desc, 9 desc
$$;

-- the purge queue must not take a key a resume row still points at
create or replace function plc.queue_file_delete(p_org uuid, p_key text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (plc.my_student(p_org) is not null or plc.has_role(p_org, 'viewer') or plc.has_role(p_org, 'faculty_coordinator')
                                or plc.has_role(p_org, 'coordinator') or plc._stu_head(p_org)) then return; end if;
  if p_key is null or p_key !~ ('^placement/' || p_org::text || '/(cred|photo|resume)/[0-9]+/[A-Za-z0-9._-]{1,120}$') then return; end if;
  if exists (select 1 from plc.credential c where c.r2_key = p_key) or exists (select 1 from plc.student_profile p where p.photo_key = p_key)
     or exists (select 1 from plc.resume_file f where f.r2_key = p_key) then return; end if;
  insert into plc.file_purge (org_id, storage_key, error) values (p_org, p_key, left(p_error, 300)) on conflict do nothing;
end $$;

revoke all on plc.resume, plc.resume_file from public, anon, authenticated;
grant select on plc.resume, plc.resume_file to authenticated;
grant all on plc.resume, plc.resume_file to service_role;
grant usage, select on all sequences in schema plc to authenticated, service_role;

revoke all on function plc._resume_limits(), plc._resume_clean(jsonb) from public, anon, authenticated;
revoke all on function plc.save_resume(uuid, bigint, text, text, jsonb, boolean), plc.submit_resume(uuid, bigint), plc.delete_resume(uuid, bigint),
  plc.add_resume_file(uuid, text, text, integer), plc.delete_resume_file(uuid, bigint), plc.set_default_resume(uuid, text, bigint),
  plc.review_resume(uuid, text, bigint, boolean, text), plc.resume_review_queue(uuid, int), plc.resume_usable(uuid, bigint, text, bigint),
  plc.resume_view(uuid, bigint), plc.resume_file_key(uuid, bigint), plc.my_resumes(uuid), plc.queue_file_delete(uuid, text, text) from public, anon;
grant execute on function plc.save_resume(uuid, bigint, text, text, jsonb, boolean), plc.submit_resume(uuid, bigint), plc.delete_resume(uuid, bigint),
  plc.add_resume_file(uuid, text, text, integer), plc.delete_resume_file(uuid, bigint), plc.set_default_resume(uuid, text, bigint),
  plc.review_resume(uuid, text, bigint, boolean, text), plc.resume_review_queue(uuid, int), plc.resume_usable(uuid, bigint, text, bigint),
  plc.resume_view(uuid, bigint), plc.resume_file_key(uuid, bigint), plc.my_resumes(uuid), plc.queue_file_delete(uuid, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
