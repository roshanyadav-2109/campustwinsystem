-- =============================================================================
-- 0980: final-year / semester PROJECT MANAGEMENT (colleges and universities only; schools: off, nothing shown).
-- Gap 4 of eternity-plans/student-lifecycle/05-later-semesters.md (6.4, 6.5) and 06-graduation-and-alumni.md (1.3-1.6).
--
-- Edition fit: school = not built (board practicals, no project/viva in this sense); college and university campus = the same
-- (a university runs it per campus). Students and faculty use it in CampusTwin; nothing here is office work.
--
--   acad.project_offering  a project run for one curriculum course (acad.course, usually kind 'project') in one semester:
--                          coordinator, department (its HoD manages and confirms guides), group size limits, who forms the
--                          groups (students or the HoD), topics (students propose / pick faculty topics / both), how many
--                          guide preferences, guide capacity, deadlines, similarity limit (UGC 2018: 10%), weekly log on/off.
--                          Who takes it: students registered for the course that semester (course registration) and/or
--                          students of the sections listed on the offering.
--   acad.project_guide     faculty who guide in this offering, each with a capacity (groups).
--   acad.project_topic     topics faculty offer; a topic is taken by one group only.
--   acad.project_group     a group: title, abstract, domain, topic state (none / proposed / approved / returned), industry
--                          project + company, guide (none / proposed / confirmed by the HoD), co-guide, external guide name,
--                          similarity % (entered by the guide or coordinator from the report the library's tool gave; no
--                          outside service is called), completed.
--   acad.project_member    members and join requests (a student is in one group per offering).
--   acad.project_pref      a group's guide preferences, in order.
--   acad.project_review    Review 1/2/3 and the final viva: date, which file is due by when, rubric criteria [{label, max}],
--                          and the internal assessment component (exam.assessment_type) the marks feed.
--   acad.project_slot      per group per review: date and time, venue, panel members, external examiner name (viva).
--   acad.project_mark      per student per review: criterion scores, total, absent, remark.
--   acad.project_log       weekly diary: what was done, next steps; the guide comments.
--   acad.project_file      synopsis, report, presentation, similarity report, other; kept in CampusTwin's existing private
--                          store (keys <tenant>/projects/<offering>/<group>/<uuid>.<ext>, the same store and layout family as
--                          portfolio and certificate files). No new storage.
--
-- Marks reach the course result through the EXISTING internal-assessment path: "Send to marks" writes one exam.assessment per
-- section (of the course's subject row) with the review's assessment type, and one exam.mark per student, so the evaluation
-- scheme (CIA/ESE components, sum/average/best), CIA sign-off, term locks and published-result guards all apply unchanged; the
-- course's credits and grade come from compute/publish results as for any course. A change after sending is shown as "not sent".
-- Students see their own review marks only after the coordinator releases that review.
--
-- Who: manager = principal/office (admin scope), the HoD or dean of the offering's department, the offering's coordinator.
--      HoD (confirms guides) = admin scope, HoD or dean. Guides and co-guides: their groups. Panel members: groups they sit on.
--      IQAC / accreditation readers: the export. Students: their own group.
-- Tables are closed to the browser (RLS on, restrictive tenant wall, no grants); everything goes through the functions below.
-- Self-test: scripts/test-0980.sql. Idempotent.
-- =============================================================================
begin;

-- ---------------------------------------------------------------- 1. tables
create table if not exists acad.project_offering (
  id               bigint generated always as identity primary key,
  school_id        bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  course_id        bigint not null references acad.course(id) on delete restrict,
  semester_id      bigint not null references public.semester(id) on delete cascade,
  department_id    bigint references public.department(id) on delete set null,
  title            text not null check (char_length(title) between 2 and 120),
  coordinator_id   bigint references public.staff(id) on delete set null,
  section_ids      bigint[] not null default '{}' check (cardinality(section_ids) <= 60),
  min_size         smallint not null default 1 check (min_size between 1 and 10),
  max_size         smallint not null default 4 check (max_size between 1 and 10),
  formation        text not null default 'students' check (formation in ('students', 'hod')),
  topics           text not null default 'both' check (topics in ('propose', 'pick', 'both')),
  pref_count       smallint not null default 3 check (pref_count between 1 and 5),
  guide_capacity   smallint not null default 4 check (guide_capacity between 1 and 30),
  groups_by        date,
  topics_by        date,
  prefs_by         date,
  similarity_limit numeric(5,2) not null default 10 check (similarity_limit between 0 and 100),
  log_on           boolean not null default true,
  status           text not null default 'open' check (status in ('open', 'closed')),
  created_by       bigint references public.staff(id) on delete set null,
  created_at       timestamptz not null default now(),
  check (min_size <= max_size),
  unique (course_id, semester_id)
);
create index if not exists idx_prj_offering_school on acad.project_offering (school_id, semester_id);
create index if not exists idx_prj_offering_semester on acad.project_offering (semester_id);
create index if not exists idx_prj_offering_department on acad.project_offering (department_id) where department_id is not null;
create index if not exists idx_prj_offering_coordinator on acad.project_offering (coordinator_id) where coordinator_id is not null;
create index if not exists idx_prj_offering_created_by on acad.project_offering (created_by) where created_by is not null;

create table if not exists acad.project_guide (
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  offering_id bigint not null references acad.project_offering(id) on delete cascade,
  staff_id    bigint not null references public.staff(id) on delete cascade,
  capacity    smallint check (capacity is null or capacity between 0 and 30),
  primary key (offering_id, staff_id)
);
create index if not exists idx_prj_guide_staff on acad.project_guide (staff_id);
create index if not exists idx_prj_guide_school on acad.project_guide (school_id);

create table if not exists acad.project_topic (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  offering_id bigint not null references acad.project_offering(id) on delete cascade,
  staff_id    bigint references public.staff(id) on delete set null,
  title       text not null check (char_length(title) between 3 and 200),
  abstract    text check (abstract is null or char_length(abstract) <= 2000),
  domain      text check (domain is null or char_length(domain) <= 80),
  created_at  timestamptz not null default now()
);
create unique index if not exists uq_prj_topic_title on acad.project_topic (offering_id, lower(title));
create index if not exists idx_prj_topic_staff on acad.project_topic (staff_id) where staff_id is not null;
create index if not exists idx_prj_topic_school on acad.project_topic (school_id);

create table if not exists acad.project_group (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  offering_id    bigint not null references acad.project_offering(id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 60),
  leader_id      bigint references public.student(id) on delete set null,
  title          text check (title is null or char_length(title) between 3 and 200),
  abstract       text check (abstract is null or char_length(abstract) <= 3000),
  domain         text check (domain is null or char_length(domain) <= 80),
  topic_id       bigint references acad.project_topic(id) on delete set null,
  topic_state    text not null default 'none' check (topic_state in ('none', 'proposed', 'approved', 'returned')),
  topic_note     text check (topic_note is null or char_length(topic_note) <= 500),
  industry       boolean not null default false,
  company        text check (company is null or char_length(company) <= 120),
  guide_id       bigint references public.staff(id) on delete set null,
  guide_state    text not null default 'none' check (guide_state in ('none', 'proposed', 'confirmed')),
  co_guide_id    bigint references public.staff(id) on delete set null,
  external_guide text check (external_guide is null or char_length(external_guide) <= 120),
  external_org   text check (external_org is null or char_length(external_org) <= 120),
  similarity     numeric(5,2) check (similarity is null or similarity between 0 and 100),
  similarity_file_id bigint,
  similarity_by  bigint references public.staff(id) on delete set null,
  similarity_at  timestamptz,
  closed_at      timestamptz,
  created_at     timestamptz not null default now()
);
create unique index if not exists uq_prj_group_name on acad.project_group (offering_id, lower(name));
create unique index if not exists uq_prj_group_topic on acad.project_group (topic_id) where topic_id is not null;
create index if not exists idx_prj_group_guide on acad.project_group (guide_id) where guide_id is not null;
create index if not exists idx_prj_group_co_guide on acad.project_group (co_guide_id) where co_guide_id is not null;
create index if not exists idx_prj_group_leader on acad.project_group (leader_id) where leader_id is not null;
create index if not exists idx_prj_group_sim_by on acad.project_group (similarity_by) where similarity_by is not null;
create index if not exists idx_prj_group_school on acad.project_group (school_id);

create table if not exists acad.project_member (
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  offering_id bigint not null references acad.project_offering(id) on delete cascade,
  group_id    bigint not null references acad.project_group(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  state       text not null default 'member' check (state in ('member', 'requested')),
  created_at  timestamptz not null default now(),
  primary key (group_id, student_id)
);
create unique index if not exists uq_prj_member_one on acad.project_member (offering_id, student_id) where state = 'member';
create index if not exists idx_prj_member_student on acad.project_member (student_id);
create index if not exists idx_prj_member_school on acad.project_member (school_id);

create table if not exists acad.project_pref (
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  group_id  bigint not null references acad.project_group(id) on delete cascade,
  rank      smallint not null check (rank between 1 and 5),
  staff_id  bigint not null references public.staff(id) on delete cascade,
  primary key (group_id, rank),
  unique (group_id, staff_id)
);
create index if not exists idx_prj_pref_staff on acad.project_pref (staff_id);
create index if not exists idx_prj_pref_school on acad.project_pref (school_id);

create table if not exists acad.project_review (
  id                 bigint generated always as identity primary key,
  school_id          bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  offering_id        bigint not null references acad.project_offering(id) on delete cascade,
  seq                smallint not null check (seq between 1 and 20),
  name               text not null check (char_length(name) between 1 and 60),
  kind               text not null default 'review' check (kind in ('review', 'viva')),
  held_on            date,
  submit_kind        text check (submit_kind is null or submit_kind in ('synopsis', 'report', 'presentation')),
  submit_by          date,
  criteria           jsonb not null default '[]'::jsonb check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 12),
  max_marks          numeric(6,2) not null check (max_marks > 0 and max_marks <= 1000),
  assessment_type_id bigint references exam.assessment_type(id) on delete set null,
  sent_at            timestamptz,
  released_at        timestamptz,
  unique (offering_id, seq)
);
create index if not exists idx_prj_review_type on acad.project_review (assessment_type_id) where assessment_type_id is not null;
create index if not exists idx_prj_review_school on acad.project_review (school_id);

create table if not exists acad.project_slot (
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  review_id    bigint not null references acad.project_review(id) on delete cascade,
  group_id     bigint not null references acad.project_group(id) on delete cascade,
  at           timestamptz,
  venue        text check (venue is null or char_length(venue) <= 80),
  panel        bigint[] not null default '{}' check (cardinality(panel) <= 8),
  examiner     text check (examiner is null or char_length(examiner) <= 120),
  examiner_org text check (examiner_org is null or char_length(examiner_org) <= 120),
  primary key (review_id, group_id)
);
create index if not exists idx_prj_slot_group on acad.project_slot (group_id);
create index if not exists idx_prj_slot_panel on acad.project_slot using gin (panel);
create index if not exists idx_prj_slot_school on acad.project_slot (school_id);

create table if not exists acad.project_mark (
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  review_id  bigint not null references acad.project_review(id) on delete cascade,
  group_id   bigint not null references acad.project_group(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  scores     numeric(6,2)[],
  total      numeric(6,2) check (total is null or total >= 0),
  absent     boolean not null default false,
  remark     text check (remark is null or char_length(remark) <= 300),
  entered_by bigint references public.staff(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (review_id, student_id),
  check (absent or total is not null)
);
create index if not exists idx_prj_mark_group on acad.project_mark (group_id);
create index if not exists idx_prj_mark_student on acad.project_mark (student_id);
create index if not exists idx_prj_mark_entered_by on acad.project_mark (entered_by) where entered_by is not null;
create index if not exists idx_prj_mark_school on acad.project_mark (school_id);

create table if not exists acad.project_log (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  group_id   bigint not null references acad.project_group(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  week_of    date not null,
  done       text not null check (char_length(done) between 1 and 2000),
  next_steps text check (next_steps is null or char_length(next_steps) <= 1000),
  comment    text check (comment is null or char_length(comment) <= 1000),
  comment_by bigint references public.staff(id) on delete set null,
  comment_at timestamptz,
  created_at timestamptz not null default now(),
  unique (group_id, student_id, week_of)
);
create index if not exists idx_prj_log_student on acad.project_log (student_id);
create index if not exists idx_prj_log_comment_by on acad.project_log (comment_by) where comment_by is not null;
create index if not exists idx_prj_log_school on acad.project_log (school_id);

create table if not exists acad.project_file (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  group_id    bigint not null references acad.project_group(id) on delete cascade,
  kind        text not null check (kind in ('synopsis', 'report', 'presentation', 'similarity', 'other')),
  review_id   bigint references acad.project_review(id) on delete set null,
  file_key    text not null check (char_length(file_key) <= 400),
  file_name   text not null check (char_length(file_name) between 1 and 200),
  size_bytes  bigint check (size_bytes is null or size_bytes between 0 and 52428800),
  by_student  bigint references public.student(id) on delete set null,
  by_staff    bigint references public.staff(id) on delete set null,
  late        boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists idx_prj_file_group on acad.project_file (group_id, kind);
create index if not exists idx_prj_file_review on acad.project_file (review_id) where review_id is not null;
create index if not exists idx_prj_file_by_student on acad.project_file (by_student) where by_student is not null;
create index if not exists idx_prj_file_by_staff on acad.project_file (by_staff) where by_staff is not null;
create index if not exists idx_prj_file_school on acad.project_file (school_id);
do $c$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'acad.project_group'::regclass and conname = 'project_group_similarity_file_fk') then
    alter table acad.project_group add constraint project_group_similarity_file_fk foreign key (similarity_file_id) references acad.project_file(id) on delete set null;
  end if;
end $c$;
create index if not exists idx_prj_group_sim_file on acad.project_group (similarity_file_id) where similarity_file_id is not null;

-- the assessment each review wrote per section (so a second "Send to marks" updates the same one)
create table if not exists acad.project_cia (
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  review_id     bigint not null references acad.project_review(id) on delete cascade,
  section_id    bigint not null references public.section(id) on delete cascade,
  assessment_id bigint not null references exam.assessment(id) on delete cascade,
  primary key (review_id, section_id)
);
create index if not exists idx_prj_cia_assessment on acad.project_cia (assessment_id);
create index if not exists idx_prj_cia_section on acad.project_cia (section_id);
create index if not exists idx_prj_cia_school on acad.project_cia (school_id);

-- the wall: RLS on, restrictive tenant rule, no grants to the browser (all through the functions below)
do $p$
declare t text;
begin
  foreach t in array array['project_offering', 'project_guide', 'project_topic', 'project_group', 'project_member', 'project_pref',
                           'project_review', 'project_slot', 'project_mark', 'project_log', 'project_file', 'project_cia'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
  end loop;
end $p$;

drop trigger if exists trg_log_change on acad.project_offering;
create trigger trg_log_change after insert or update or delete on acad.project_offering for each row execute function public.log_change('Project');
drop trigger if exists trg_log_change on acad.project_group;
create trigger trg_log_change after insert or update or delete on acad.project_group for each row execute function public.log_change('Project group');
drop trigger if exists trg_log_change on acad.project_review;
create trigger trg_log_change after insert or update or delete on acad.project_review for each row execute function public.log_change('Project review');

-- ---------------------------------------------------------------- 2. internal helpers (never callable by signed-in people)
create or replace function app.prj_today() returns date
language sql stable security definer set search_path = '' as $f$ select (now() at time zone 'Asia/Kolkata')::date $f$;

create or replace function app.prj_me_student() returns bigint
language sql stable security definer set search_path = '' as $f$
  select m.student_id from public.current_membership() m where m.role = 'student' and m.student_id is not null
    and m.school_id = public.current_school_id() limit 1
$f$;

-- may run the offering: admin scope, HoD / dean of its department, its coordinator
create or replace function app.prj_manager(p_offering bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce((select public.is_higher_ed(o.school_id) and o.school_id = public.current_school_id() and app.my_staff_id() is not null and (
      coalesce(app.is_admin_scope(), false)
      or o.coordinator_id = app.my_staff_id()
      or o.department_id in (select app.my_headed_departments())
      or o.department_id in (select app.my_dean_departments()))
    from acad.project_offering o where o.id = p_offering), false)
$f$;

-- may confirm guides: admin scope, HoD / dean of its department
create or replace function app.prj_hod(p_offering bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce((select public.is_higher_ed(o.school_id) and o.school_id = public.current_school_id() and app.my_staff_id() is not null and (
      coalesce(app.is_admin_scope(), false)
      or o.department_id in (select app.my_headed_departments())
      or o.department_id in (select app.my_dean_departments()))
    from acad.project_offering o where o.id = p_offering), false)
$f$;

-- may start an offering for this department
create or replace function app.prj_creator(p_department bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce(public.is_higher_ed(public.current_school_id()), false) and app.my_staff_id() is not null and (
    coalesce(app.is_admin_scope(), false)
    or (p_department is not null and (p_department in (select app.my_headed_departments()) or p_department in (select app.my_dean_departments()))))
$f$;

create or replace function app.prj_guide_of(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select app.my_staff_id() is not null and exists (select 1 from acad.project_group g where g.id = p_group
    and g.school_id = public.current_school_id() and app.my_staff_id() in (g.guide_id, g.co_guide_id))
$f$;

create or replace function app.prj_panel_of(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select app.my_staff_id() is not null and exists (select 1 from acad.project_slot s where s.group_id = p_group
    and s.school_id = public.current_school_id() and app.my_staff_id() = any(s.panel))
$f$;

create or replace function app.prj_member_of(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select exists (select 1 from acad.project_member m where m.group_id = p_group and m.state = 'member' and m.student_id = app.prj_me_student())
$f$;

-- reads the whole group (marks of everyone, logs, files)
create or replace function app.prj_staff_reads_group(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select app.prj_guide_of(p_group) or app.prj_panel_of(p_group)
    or exists (select 1 from acad.project_group g where g.id = p_group and (app.prj_manager(g.offering_id) or app.reads_accreditation()))
$f$;

-- students who take the offering: registered for the course that semester, or active in a listed section that year
create or replace function app.prj_eligible_set(p_offering bigint) returns setof bigint
language sql stable security definer set search_path = '' as $f$
  select r.student_id from acad.project_offering o
    join acad.course_registration r on r.semester_id = o.semester_id and r.status in ('registered', 'approved')
    join acad.programme_course pc on pc.id = r.programme_course_id and pc.course_id = o.course_id
   where o.id = p_offering
  union
  select e.student_id from acad.project_offering o
    join public.semester s on s.id = o.semester_id
    join public.student_enrollment e on e.section_id = any(o.section_ids) and e.academic_year_id = s.academic_year_id and e.status = 'active'
   where o.id = p_offering
$f$;

create or replace function app.prj_eligible(p_offering bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select exists (select 1 from app.prj_eligible_set(p_offering) x where x = p_student)
$f$;

-- where a group stands, in plain words
create or replace function app.prj_group_status(p_group bigint) returns text
language sql stable security definer set search_path = '' as $f$
  select case
    when g.closed_at is not null then 'Completed'
    when exists (select 1 from acad.project_mark m join acad.project_review r on r.id = m.review_id where m.group_id = g.id and r.kind = 'viva') then 'Viva done'
    when exists (select 1 from acad.project_file f where f.group_id = g.id and f.kind = 'report') then 'Report in'
    when g.topic_state = 'returned' then 'Topic returned'
    when g.topic_state = 'proposed' then 'Topic sent'
    when g.topic_state = 'none' then 'Choosing topic'
    when g.guide_id is null then 'Needs guide'
    when g.guide_state = 'proposed' then 'Guide not confirmed'
    else 'In progress' end
  from acad.project_group g where g.id = p_group
$f$;

create or replace function app.prj_staff_name(p_staff bigint) returns text
language sql stable security definer set search_path = '' as $f$ select s.full_name from public.staff s where s.id = p_staff $f$;

-- the offering must be open for students
create or replace function app.prj_open(p_offering bigint) returns void
language plpgsql stable security definer set search_path = '' as $f$
begin
  if not exists (select 1 from acad.project_offering o where o.id = p_offering and o.status = 'open') then
    raise exception 'This project is closed';
  end if;
end $f$;

revoke all on function app.prj_today(), app.prj_me_student(), app.prj_manager(bigint), app.prj_hod(bigint), app.prj_creator(bigint),
  app.prj_guide_of(bigint), app.prj_panel_of(bigint), app.prj_member_of(bigint), app.prj_staff_reads_group(bigint),
  app.prj_eligible_set(bigint), app.prj_eligible(bigint, bigint), app.prj_group_status(bigint), app.prj_staff_name(bigint),
  app.prj_open(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. reads
-- the list page: offerings this person runs, guides, sits on a panel for, or takes; and what they may start
create or replace function public.project_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_student bigint := app.prj_me_student();
  v_list jsonb; v_create jsonb := null; v_can boolean;
begin
  if v_school is null or not coalesce(public.is_higher_ed(v_school), false) then return jsonb_build_object('on', false); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id, 'title', o.title, 'course', c.code || ' ' || c.name, 'credits', c.credits,
      'semester', s.kind, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'department', d.name, 'status', o.status,
      'coordinator', app.prj_staff_name(o.coordinator_id),
      'groups', (select count(*) from acad.project_group g where g.offering_id = o.id),
      'role', case when app.prj_manager(o.id) then 'manager'
                   when v_staff is not null and (exists (select 1 from acad.project_guide pg where pg.offering_id = o.id and pg.staff_id = v_staff)
                        or exists (select 1 from acad.project_group g where g.offering_id = o.id and v_staff in (g.guide_id, g.co_guide_id))) then 'guide'
                   when v_staff is not null and exists (select 1 from acad.project_slot sl join acad.project_group g on g.id = sl.group_id where g.offering_id = o.id and v_staff = any(sl.panel)) then 'panel'
                   when v_staff is not null then 'reader'
                   else 'student' end,
      'my_group', case when v_student is not null then (select m.group_id from acad.project_member m where m.offering_id = o.id and m.student_id = v_student and m.state = 'member') end)
      order by s.starts_on desc, o.title), '[]'::jsonb)
    into v_list
  from acad.project_offering o
  join acad.course c on c.id = o.course_id
  join public.semester s on s.id = o.semester_id
  left join public.department d on d.id = o.department_id
  where o.school_id = v_school and (
    app.prj_manager(o.id)
    or (v_staff is not null and (app.reads_accreditation()
        or exists (select 1 from acad.project_guide pg where pg.offering_id = o.id and pg.staff_id = v_staff)
        or exists (select 1 from acad.project_group g where g.offering_id = o.id and v_staff in (g.guide_id, g.co_guide_id))
        or exists (select 1 from acad.project_slot sl join acad.project_group g on g.id = sl.group_id where g.offering_id = o.id and v_staff = any(sl.panel))))
    or (v_student is not null and (exists (select 1 from acad.project_member m where m.offering_id = o.id and m.student_id = v_student) or app.prj_eligible(o.id, v_student))));

  v_can := v_staff is not null and (coalesce(app.is_admin_scope(), false) or exists (select 1 from app.my_headed_departments()) or exists (select 1 from app.my_dean_departments()));
  if v_can then
    v_create := jsonb_build_object(
      'courses', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.code || ' ' || c.name, 'kind', c.kind, 'department_id', c.department_id)
                    order by (c.kind = 'project') desc, c.code), '[]'::jsonb) from acad.course c where c.school_id = v_school),
      'semesters', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', y.name || ', ' || s.kind || ' semester', 'current', s.is_current)
                    order by s.starts_on desc), '[]'::jsonb)
                    from public.semester s join public.academic_year y on y.id = s.academic_year_id
                    where s.school_id = v_school and s.ends_on >= app.prj_today() - 400),
      'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by d.name), '[]'::jsonb)
                    from public.department d where d.school_id = v_school and app.prj_creator(d.id)),
      'any_department', coalesce(app.is_admin_scope(), false));
  end if;
  return jsonb_build_object('on', true, 'offerings', v_list, 'create', v_create, 'staff', v_staff is not null, 'student', v_student is not null,
    'export', v_staff is not null and (coalesce(app.is_admin_scope(), false) or app.reads_accreditation() or exists (select 1 from app.my_headed_departments())));
end $f$;

-- one offering, shaped for the person asking
create or replace function public.project_offering_get(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare o acad.project_offering; v_staff bigint := app.my_staff_id(); v_student bigint := app.prj_me_student();
  v_mgr boolean; v_hod boolean; v_guide boolean; v_reader boolean; v_elig boolean := false; v_out jsonb; v_groups jsonb; v_counts jsonb := null;
  v_my_group bigint; v_today date := app.prj_today();
begin
  select * into o from acad.project_offering where id = p_id and school_id = public.current_school_id();
  if o.id is null or not coalesce(public.is_higher_ed(o.school_id), false) then return null; end if;
  v_mgr := app.prj_manager(o.id);
  v_hod := app.prj_hod(o.id);
  v_guide := v_staff is not null and (exists (select 1 from acad.project_guide pg where pg.offering_id = o.id and pg.staff_id = v_staff)
             or exists (select 1 from acad.project_group g where g.offering_id = o.id and v_staff in (g.guide_id, g.co_guide_id))
             or exists (select 1 from acad.project_slot sl join acad.project_group g on g.id = sl.group_id where g.offering_id = o.id and v_staff = any(sl.panel)));
  v_reader := v_staff is not null and app.reads_accreditation();
  if v_student is not null then
    select m.group_id into v_my_group from acad.project_member m where m.offering_id = o.id and m.student_id = v_student and m.state = 'member';
    v_elig := v_my_group is not null or app.prj_eligible(o.id, v_student);
  end if;
  if not (v_mgr or v_guide or v_reader or v_elig) then return null; end if;

  -- groups: staff see their groups in full (managers and readers: all); students see the list to join (no marks, no files)
  select coalesce(jsonb_agg(x.j order by x.n), '[]'::jsonb) into v_groups from (
    select g.id n, jsonb_build_object(
      'id', g.id, 'name', g.name, 'title', g.title, 'domain', g.domain, 'topic_state', g.topic_state, 'industry', g.industry, 'company', g.company,
      'guide', app.prj_staff_name(g.guide_id), 'guide_id', g.guide_id, 'guide_state', g.guide_state,
      'co_guide', app.prj_staff_name(g.co_guide_id), 'external_guide', g.external_guide,
      'leader', (select st.full_name from public.student st where st.id = g.leader_id),
      'size', (select count(*) from acad.project_member m where m.group_id = g.id and m.state = 'member'),
      'status', app.prj_group_status(g.id),
      'mine', v_staff is not null and v_staff in (g.guide_id, g.co_guide_id),
      'members', case when v_mgr or v_reader or (v_staff is not null and (v_staff in (g.guide_id, g.co_guide_id) or app.prj_panel_of(g.id))) or v_student is not null then
        (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'adm', st.admission_no, 'leader', st.id = g.leader_id) order by st.id = g.leader_id desc, st.full_name), '[]'::jsonb)
           from acad.project_member m join public.student st on st.id = m.student_id where m.group_id = g.id and m.state = 'member') end,
      'prefs', case when v_mgr then (select coalesce(jsonb_agg(app.prj_staff_name(p.staff_id) order by p.rank), '[]'::jsonb) from acad.project_pref p where p.group_id = g.id) end,
      'similarity', case when v_mgr or v_reader or (v_staff is not null and v_staff in (g.guide_id, g.co_guide_id)) then g.similarity end,
      'late', case when v_mgr or v_reader or (v_staff is not null and v_staff in (g.guide_id, g.co_guide_id)) then
        (select count(*) from acad.project_file f where f.group_id = g.id and f.late) end)
    j
    from acad.project_group g where g.offering_id = o.id
      and (v_mgr or v_reader or v_student is not null or (v_staff is not null and (v_staff in (g.guide_id, g.co_guide_id) or app.prj_panel_of(g.id))))
  ) x;

  if v_mgr or v_reader then
    v_counts := (select jsonb_build_object(
      'eligible', (select count(*) from app.prj_eligible_set(o.id)),
      'without_group', (select count(*) from app.prj_eligible_set(o.id) e where not exists (select 1 from acad.project_member m where m.offering_id = o.id and m.student_id = e and m.state = 'member')),
      'groups', (select count(*) from acad.project_group g where g.offering_id = o.id),
      'too_small', (select count(*) from acad.project_group g where g.offering_id = o.id and (select count(*) from acad.project_member m where m.group_id = g.id and m.state = 'member') < o.min_size),
      'topics_pending', (select count(*) from acad.project_group g where g.offering_id = o.id and g.topic_state = 'proposed'),
      'no_topic', (select count(*) from acad.project_group g where g.offering_id = o.id and g.topic_state in ('none', 'returned')),
      'without_guide', (select count(*) from acad.project_group g where g.offering_id = o.id and g.guide_id is null),
      'guides_unconfirmed', (select count(*) from acad.project_group g where g.offering_id = o.id and g.guide_state = 'proposed'),
      'reviews_pending', (select count(*) from acad.project_slot sl join acad.project_review r on r.id = sl.review_id
                          where r.offering_id = o.id and sl.at < now()
                            and exists (select 1 from acad.project_member m where m.group_id = sl.group_id and m.state = 'member'
                                          and not exists (select 1 from acad.project_mark k where k.review_id = r.id and k.student_id = m.student_id))),
      'late_files', (select count(*) from acad.project_file f join acad.project_group g on g.id = f.group_id where g.offering_id = o.id and f.late),
      'missing_files', (select count(*) from acad.project_review r cross join acad.project_group g
                        where r.offering_id = o.id and g.offering_id = o.id and r.submit_kind is not null and r.submit_by < v_today
                          and not exists (select 1 from acad.project_file f where f.group_id = g.id and f.kind = r.submit_kind)),
      'over_similarity', (select count(*) from acad.project_group g where g.offering_id = o.id and g.similarity > o.similarity_limit),
      'requests', (select count(*) from acad.project_member m where m.offering_id = o.id and m.state = 'requested')));
  end if;

  v_out := jsonb_build_object(
    'id', o.id, 'title', o.title, 'status', o.status,
    'course', (select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'credits', c.credits, 'kind', c.kind) from acad.course c where c.id = o.course_id),
    'semester', (select jsonb_build_object('id', s.id, 'kind', s.kind, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'year', y.name)
                   from public.semester s join public.academic_year y on y.id = s.academic_year_id where s.id = o.semester_id),
    'department', (select jsonb_build_object('id', d.id, 'name', d.name) from public.department d where d.id = o.department_id),
    'coordinator', case when o.coordinator_id is not null then jsonb_build_object('id', o.coordinator_id, 'name', app.prj_staff_name(o.coordinator_id)) end,
    'settings', jsonb_build_object('min_size', o.min_size, 'max_size', o.max_size, 'formation', o.formation, 'topics', o.topics, 'pref_count', o.pref_count,
                  'guide_capacity', o.guide_capacity, 'groups_by', o.groups_by, 'topics_by', o.topics_by, 'prefs_by', o.prefs_by,
                  'similarity_limit', o.similarity_limit, 'log_on', o.log_on, 'section_ids', to_jsonb(o.section_ids)),
    'me', jsonb_build_object('manager', v_mgr, 'hod', v_hod, 'guide', v_guide, 'reader', v_reader, 'staff_id', v_staff, 'student_id', v_student,
                  'my_group', v_my_group, 'eligible', v_elig,
                  'requested', case when v_student is not null then (select coalesce(jsonb_agg(m.group_id), '[]'::jsonb) from acad.project_member m where m.offering_id = o.id and m.student_id = v_student and m.state = 'requested') end),
    'groups', v_groups,
    'guides', (select coalesce(jsonb_agg(jsonb_build_object('id', pg.staff_id, 'name', st.full_name, 'capacity', coalesce(pg.capacity, o.guide_capacity),
                  'load', (select count(*) from acad.project_group g where g.offering_id = o.id and g.guide_id = pg.staff_id),
                  'first_choice', (select count(*) from acad.project_pref p join acad.project_group g on g.id = p.group_id where g.offering_id = o.id and p.staff_id = pg.staff_id and p.rank = 1))
                  order by st.full_name), '[]'::jsonb)
               from acad.project_guide pg join public.staff st on st.id = pg.staff_id where pg.offering_id = o.id),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'abstract', t.abstract, 'domain', t.domain,
                  'by', app.prj_staff_name(t.staff_id), 'by_id', t.staff_id, 'taken', exists (select 1 from acad.project_group g where g.topic_id = t.id)) order by t.title), '[]'::jsonb)
               from acad.project_topic t where t.offering_id = o.id),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'seq', r.seq, 'name', r.name, 'kind', r.kind, 'held_on', r.held_on,
                  'submit_kind', r.submit_kind, 'submit_by', r.submit_by, 'criteria', r.criteria, 'max_marks', r.max_marks,
                  'assessment_type_id', case when v_mgr then r.assessment_type_id end,
                  'assessment_type', (select t.name from exam.assessment_type t where t.id = r.assessment_type_id),
                  'sent_at', r.sent_at, 'released_at', r.released_at,
                  'marks', (select count(*) from acad.project_mark k where k.review_id = r.id),
                  'unsent', r.assessment_type_id is not null and exists (select 1 from acad.project_mark k where k.review_id = r.id and (r.sent_at is null or k.updated_at > r.sent_at)))
                  order by r.seq), '[]'::jsonb)
               from acad.project_review r where r.offering_id = o.id),
    'counts', v_counts);

  if v_mgr then
    v_out := v_out || jsonb_build_object(
      'without_group', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'adm', st.admission_no) order by st.full_name), '[]'::jsonb)
                          from app.prj_eligible_set(o.id) e join public.student st on st.id = e
                         where not exists (select 1 from acad.project_member m where m.offering_id = o.id and m.student_id = e and m.state = 'member')),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object('group_id', m.group_id, 'student_id', st.id, 'name', st.full_name, 'adm', st.admission_no) order by m.created_at), '[]'::jsonb)
                          from acad.project_member m join public.student st on st.id = m.student_id where m.offering_id = o.id and m.state = 'requested'),
      'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name) order by st.full_name), '[]'::jsonb)
                  from public.staff st where st.school_id = o.school_id and st.role in ('subject_teacher', 'class_teacher', 'principal')
                    and st.left_on is null),
      'assessment_types', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
                  'part', (select string_agg(distinct upper(ec.part), '/') from exam.eval_component ec where ec.assessment_type_id = t.id)) order by t.name), '[]'::jsonb)
                  from exam.assessment_type t where t.school_id = o.school_id and t.is_numeric),
      'sections', (select coalesce(jsonb_agg(jsonb_build_object('id', sec.id, 'label', c.name || ' ' || sec.name) order by c.level, sec.name), '[]'::jsonb)
                  from public.section sec join public.class c on c.id = sec.class_id where sec.school_id = o.school_id and c.programme_id is not null));
  end if;
  return v_out;
end $f$;

-- one group in full, for its members, guides, panel and managers
create or replace function public.project_group_get(p_group bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; v_staff bigint := app.my_staff_id(); v_student bigint := app.prj_me_student();
  v_mgr boolean; v_guide boolean; v_panel boolean; v_member boolean; v_staff_reads boolean;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if g.id is null then return null; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  v_mgr := app.prj_manager(o.id);
  v_guide := app.prj_guide_of(g.id);
  v_panel := app.prj_panel_of(g.id);
  v_member := app.prj_member_of(g.id);
  v_staff_reads := v_mgr or v_guide or v_panel or (v_staff is not null and app.reads_accreditation());
  if not (v_staff_reads or v_member) then return null; end if;
  return jsonb_build_object(
    'id', g.id, 'offering_id', o.id, 'offering', o.title, 'name', g.name, 'title', g.title, 'abstract', g.abstract, 'domain', g.domain,
    'topic_id', g.topic_id, 'topic_state', g.topic_state, 'topic_note', g.topic_note, 'industry', g.industry, 'company', g.company,
    'guide', case when g.guide_id is not null then jsonb_build_object('id', g.guide_id, 'name', app.prj_staff_name(g.guide_id), 'state', g.guide_state) end,
    'co_guide', case when g.co_guide_id is not null then jsonb_build_object('id', g.co_guide_id, 'name', app.prj_staff_name(g.co_guide_id)) end,
    'external_guide', g.external_guide, 'external_org', g.external_org,
    'similarity', g.similarity, 'similarity_limit', o.similarity_limit, 'similarity_file_id', g.similarity_file_id,
    'similarity_by', app.prj_staff_name(g.similarity_by), 'similarity_at', g.similarity_at,
    'closed_at', g.closed_at, 'status', app.prj_group_status(g.id), 'offering_status', o.status,
    'settings', jsonb_build_object('min_size', o.min_size, 'max_size', o.max_size, 'topics', o.topics, 'pref_count', o.pref_count,
                  'groups_by', o.groups_by, 'topics_by', o.topics_by, 'prefs_by', o.prefs_by, 'log_on', o.log_on, 'formation', o.formation),
    'me', jsonb_build_object('manager', v_mgr, 'hod', app.prj_hod(o.id), 'guide', v_guide, 'panel', v_panel, 'member', v_member,
                  'leader', coalesce(v_member and g.leader_id = v_student, false), 'student_id', v_student, 'staff_id', v_staff),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'adm', st.admission_no, 'leader', st.id = g.leader_id, 'state', m.state)
                  order by m.state, st.id = g.leader_id desc, st.full_name), '[]'::jsonb)
                from acad.project_member m join public.student st on st.id = m.student_id
                where m.group_id = g.id and (m.state = 'member' or v_mgr or coalesce(v_member and g.leader_id = v_student, false))),
    'prefs', (select coalesce(jsonb_agg(jsonb_build_object('rank', p.rank, 'id', p.staff_id, 'name', app.prj_staff_name(p.staff_id)) order by p.rank), '[]'::jsonb)
                from acad.project_pref p where p.group_id = g.id),
    'guides', (select coalesce(jsonb_agg(jsonb_build_object('id', pg.staff_id, 'name', st.full_name) order by st.full_name), '[]'::jsonb)
                from acad.project_guide pg join public.staff st on st.id = pg.staff_id where pg.offering_id = o.id),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'domain', t.domain, 'by', app.prj_staff_name(t.staff_id)) order by t.title), '[]'::jsonb)
                from acad.project_topic t where t.offering_id = o.id and not exists (select 1 from acad.project_group x where x.topic_id = t.id and x.id <> g.id)),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.file_name, 'size', f.size_bytes, 'at', f.created_at, 'late', f.late,
                  'review', (select r.name from acad.project_review r where r.id = f.review_id),
                  'by', coalesce((select st.full_name from public.student st where st.id = f.by_student), app.prj_staff_name(f.by_staff)),
                  'mine', (v_student is not null and f.by_student = v_student) or (v_staff is not null and f.by_staff = v_staff))
                  order by f.created_at desc), '[]'::jsonb)
                from acad.project_file f where f.group_id = g.id),
    'logs', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'student', st.full_name, 'student_id', l.student_id, 'week_of', l.week_of, 'done', l.done,
                  'next', l.next_steps, 'comment', l.comment, 'comment_by', app.prj_staff_name(l.comment_by), 'comment_at', l.comment_at)
                  order by l.week_of desc, st.full_name), '[]'::jsonb)
                from acad.project_log l join public.student st on st.id = l.student_id where l.group_id = g.id),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'seq', r.seq, 'name', r.name, 'kind', r.kind, 'held_on', r.held_on,
                  'submit_kind', r.submit_kind, 'submit_by', r.submit_by, 'criteria', r.criteria, 'max_marks', r.max_marks, 'released', r.released_at is not null,
                  'slot', (select jsonb_build_object('at', sl.at, 'venue', sl.venue, 'examiner', sl.examiner, 'examiner_org', sl.examiner_org,
                              'panel', (select coalesce(jsonb_agg(st.full_name order by st.full_name), '[]'::jsonb) from public.staff st where st.id = any(sl.panel)))
                           from acad.project_slot sl where sl.review_id = r.id and sl.group_id = g.id),
                  'can_mark', v_mgr or v_guide or exists (select 1 from acad.project_slot sl where sl.review_id = r.id and sl.group_id = g.id and v_staff = any(sl.panel)),
                  'marks', (select coalesce(jsonb_agg(jsonb_build_object('student_id', k.student_id, 'scores', to_jsonb(k.scores), 'total', k.total,
                              'absent', k.absent, 'remark', k.remark, 'by', app.prj_staff_name(k.entered_by), 'at', k.updated_at)), '[]'::jsonb)
                           from acad.project_mark k where k.review_id = r.id and k.group_id = g.id
                             and (v_staff_reads or (v_member and r.released_at is not null and k.student_id = v_student))))
                  order by r.seq), '[]'::jsonb)
                from acad.project_review r where r.offering_id = o.id));
end $f$;

-- the marks sheet of one review (the joint sheet for the viva: internal and external examiners' columns are criteria)
create or replace function public.project_marks_sheet(p_review bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare r acad.project_review; o acad.project_offering; v_mgr boolean; v_staff bigint := app.my_staff_id();
begin
  select * into r from acad.project_review where id = p_review and school_id = public.current_school_id();
  if r.id is null then return null; end if;
  select * into o from acad.project_offering where id = r.offering_id;
  v_mgr := app.prj_manager(o.id) or (v_staff is not null and app.reads_accreditation());
  if v_staff is null then return null; end if;
  return jsonb_build_object(
    'review', jsonb_build_object('id', r.id, 'name', r.name, 'kind', r.kind, 'held_on', r.held_on, 'criteria', r.criteria, 'max_marks', r.max_marks),
    'offering', jsonb_build_object('id', o.id, 'title', o.title,
                  'course', (select c.code || ' ' || c.name from acad.course c where c.id = o.course_id),
                  'department', (select d.name from public.department d where d.id = o.department_id),
                  'semester', (select y.name || ', ' || s.kind || ' semester' from public.semester s join public.academic_year y on y.id = s.academic_year_id where s.id = o.semester_id)),
    'school', (select s.name from public.school s where s.id = o.school_id),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('group', g.name, 'group_id', g.id, 'title', g.title, 'guide', app.prj_staff_name(g.guide_id),
                  'student', st.full_name, 'adm', st.admission_no, 'scores', to_jsonb(k.scores), 'total', k.total, 'absent', k.absent, 'remark', k.remark,
                  'examiner', sl.examiner, 'examiner_org', sl.examiner_org, 'at', sl.at,
                  'panel', (select coalesce(jsonb_agg(x.full_name order by x.full_name), '[]'::jsonb) from public.staff x where x.id = any(sl.panel)))
                  order by g.name, st.full_name), '[]'::jsonb)
             from acad.project_group g
             join acad.project_member m on m.group_id = g.id and m.state = 'member'
             join public.student st on st.id = m.student_id
             left join acad.project_mark k on k.review_id = r.id and k.student_id = m.student_id
             left join acad.project_slot sl on sl.review_id = r.id and sl.group_id = g.id
             where g.offering_id = o.id and (v_mgr or v_staff in (g.guide_id, g.co_guide_id) or v_staff = any(coalesce(sl.panel, '{}'))))
  );
end $f$;

-- NAAC / NBA project list: title, guide, students, domain (all offerings the person runs or reads; a year if given)
create or replace function public.project_export(p_year bigint default null) returns jsonb
language sql stable security definer set search_path = '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object(
      'year', y.name, 'semester', s.kind, 'course_code', c.code, 'course', c.name, 'department', d.name, 'project', o.title,
      'group', g.name, 'title', g.title, 'domain', g.domain, 'industry', g.industry, 'company', g.company,
      'guide', app.prj_staff_name(g.guide_id), 'co_guide', app.prj_staff_name(g.co_guide_id),
      'external_guide', concat_ws(', ', g.external_guide, g.external_org),
      'students', (select string_agg(st.full_name || ' (' || st.admission_no || ')', '; ' order by st.full_name)
                     from acad.project_member m join public.student st on st.id = m.student_id where m.group_id = g.id and m.state = 'member'),
      'student_count', (select count(*) from acad.project_member m where m.group_id = g.id and m.state = 'member'),
      'similarity', g.similarity, 'status', app.prj_group_status(g.id),
      'examiner', (select string_agg(distinct concat_ws(', ', sl.examiner, sl.examiner_org), '; ') from acad.project_slot sl
                     join acad.project_review r on r.id = sl.review_id where sl.group_id = g.id and r.kind = 'viva' and sl.examiner is not null))
      order by y.name desc, c.code, g.name), '[]'::jsonb)
  from acad.project_group g
  join acad.project_offering o on o.id = g.offering_id
  join acad.course c on c.id = o.course_id
  join public.semester s on s.id = o.semester_id
  join public.academic_year y on y.id = s.academic_year_id
  left join public.department d on d.id = o.department_id
  where o.school_id = public.current_school_id() and coalesce(public.is_higher_ed(o.school_id), false)
    and (p_year is null or s.academic_year_id = p_year)
    and (app.prj_manager(o.id) or (app.my_staff_id() is not null and app.reads_accreditation()))
$f$;

-- ---------------------------------------------------------------- 4. writes: the offering, guides, topics
create or replace function public.project_save_offering(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); o acad.project_offering; v_course acad.course; v_dept bigint; v_id bigint;
  v_sections bigint[]; v_min int; v_max int; v_coord bigint;
begin
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Projects are for colleges and universities'; end if;
  select * into v_course from acad.course where id = (p ->> 'course_id')::bigint and school_id = v_school;
  if v_course.id is null then raise exception 'Choose the course'; end if;
  if not exists (select 1 from public.semester where id = (p ->> 'semester_id')::bigint and school_id = v_school) then raise exception 'Choose the semester'; end if;
  v_dept := coalesce(nullif(p ->> 'department_id', '')::bigint, v_course.department_id);
  if v_dept is not null and not exists (select 1 from public.department where id = v_dept and school_id = v_school) then raise exception 'Choose the department'; end if;
  v_coord := nullif(p ->> 'coordinator_id', '')::bigint;
  if v_coord is not null and not exists (select 1 from public.staff where id = v_coord and school_id = v_school) then raise exception 'Choose the coordinator from your staff'; end if;
  select coalesce(array_agg(distinct x::bigint), '{}') into v_sections from jsonb_array_elements_text(coalesce(p -> 'section_ids', '[]'::jsonb)) x;
  if exists (select 1 from unnest(v_sections) x where not exists (select 1 from public.section s where s.id = x and s.school_id = v_school)) then
    raise exception 'A class section is not of this campus'; end if;
  v_min := coalesce((p ->> 'min_size')::int, 1); v_max := coalesce((p ->> 'max_size')::int, 4);
  if v_min < 1 or v_max > 10 or v_min > v_max then raise exception 'Group size: smallest 1, largest 10, and the smallest can''t be above the largest'; end if;
  if nullif(trim(coalesce(p ->> 'title', '')), '') is null then raise exception 'Give the project a name'; end if;

  if p_id is null then
    if not app.prj_creator(v_dept) then raise exception 'Only the head of the department or the office can start a project'; end if;
    insert into acad.project_offering (school_id, course_id, semester_id, department_id, title, coordinator_id, section_ids, min_size, max_size,
      formation, topics, pref_count, guide_capacity, groups_by, topics_by, prefs_by, similarity_limit, log_on, created_by)
    values (v_school, v_course.id, (p ->> 'semester_id')::bigint, v_dept, trim(p ->> 'title'), v_coord, v_sections, v_min, v_max,
      coalesce(p ->> 'formation', 'students'), coalesce(p ->> 'topics', 'both'), coalesce((p ->> 'pref_count')::int, 3), coalesce((p ->> 'guide_capacity')::int, 4),
      nullif(p ->> 'groups_by', '')::date, nullif(p ->> 'topics_by', '')::date, nullif(p ->> 'prefs_by', '')::date,
      coalesce((p ->> 'similarity_limit')::numeric, 10), coalesce((p ->> 'log_on')::boolean, true), app.my_staff_id())
    on conflict (course_id, semester_id) do nothing
    returning id into v_id;
    if v_id is null then raise exception 'This course already has a project for that semester'; end if;
    return v_id;
  end if;

  select * into o from acad.project_offering where id = p_id and school_id = v_school for update;
  if o.id is null or not app.prj_manager(o.id) then raise exception 'Only the project coordinator or the head of the department can change this'; end if;
  if (v_course.id <> o.course_id or (p ->> 'semester_id')::bigint <> o.semester_id) and exists (select 1 from acad.project_group where offering_id = o.id) then
    raise exception 'Groups exist: the course and semester can''t change now'; end if;
  if v_dept is distinct from o.department_id and not app.prj_creator(v_dept) then raise exception 'You can''t move the project to that department'; end if;
  if v_max < (select coalesce(max(n), 0) from (select count(*) n from acad.project_member m where m.offering_id = o.id and m.state = 'member' group by m.group_id) z) then
    raise exception 'A group already has more members than that'; end if;
  update acad.project_offering set course_id = v_course.id, semester_id = (p ->> 'semester_id')::bigint, department_id = v_dept, title = trim(p ->> 'title'),
    coordinator_id = v_coord, section_ids = v_sections, min_size = v_min, max_size = v_max,
    formation = coalesce(p ->> 'formation', formation), topics = coalesce(p ->> 'topics', topics),
    pref_count = coalesce((p ->> 'pref_count')::int, pref_count), guide_capacity = coalesce((p ->> 'guide_capacity')::int, guide_capacity),
    groups_by = nullif(p ->> 'groups_by', '')::date, topics_by = nullif(p ->> 'topics_by', '')::date, prefs_by = nullif(p ->> 'prefs_by', '')::date,
    similarity_limit = coalesce((p ->> 'similarity_limit')::numeric, similarity_limit), log_on = coalesce((p ->> 'log_on')::boolean, log_on),
    status = coalesce(p ->> 'status', status)
  where id = o.id;
  return o.id;
end $f$;

-- the guides of an offering and their capacity: [{staff_id, capacity}] (replaces the list; a guide with groups stays)
create or replace function public.project_set_guides(p_offering bigint, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_ids bigint[]; v_kept text;
begin
  if not app.prj_manager(p_offering) then raise exception 'Only the project coordinator or the head of the department can choose guides'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Bad list'; end if;
  select coalesce(array_agg((x ->> 'staff_id')::bigint), '{}') into v_ids from jsonb_array_elements(p_rows) x;
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from public.staff s where s.id = i and s.school_id = v_school)) then raise exception 'A guide is not on your staff'; end if;
  select string_agg(distinct app.prj_staff_name(g.guide_id), ', ') into v_kept from acad.project_group g
   where g.offering_id = p_offering and g.guide_id is not null and g.guide_id <> all(v_ids);
  if v_kept is not null then raise exception 'Still guiding a group: %. Move the group first', v_kept; end if;
  delete from acad.project_guide where offering_id = p_offering and staff_id <> all(v_ids);
  delete from acad.project_pref p using acad.project_group g where g.id = p.group_id and g.offering_id = p_offering and p.staff_id <> all(v_ids);
  insert into acad.project_guide (school_id, offering_id, staff_id, capacity)
  select v_school, p_offering, (x ->> 'staff_id')::bigint, nullif(x ->> 'capacity', '')::smallint from jsonb_array_elements(p_rows) x
  on conflict (offering_id, staff_id) do update set capacity = excluded.capacity;
  return cardinality(v_ids);
end $f$;

-- a topic a faculty member offers (a guide of the offering, or a manager)
create or replace function public.project_save_topic(p_id bigint, p_offering bigint, p_title text, p_abstract text, p_domain text) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare v_staff bigint := app.my_staff_id(); t acad.project_topic; v_id bigint; v_mgr boolean;
begin
  if p_id is not null then
    select * into t from acad.project_topic where id = p_id and school_id = public.current_school_id();
    if t.id is null then raise exception 'Topic not found'; end if;
    p_offering := t.offering_id;
  end if;
  v_mgr := app.prj_manager(p_offering);
  if not (v_mgr or exists (select 1 from acad.project_guide g join acad.project_offering o on o.id = g.offering_id
                           where g.offering_id = p_offering and g.staff_id = v_staff and o.school_id = public.current_school_id())) then
    raise exception 'Only the guides of this project can offer topics'; end if;
  if nullif(trim(coalesce(p_title, '')), '') is null then raise exception 'Give the topic a title'; end if;
  if p_id is null then
    insert into acad.project_topic (school_id, offering_id, staff_id, title, abstract, domain)
    values (public.current_school_id(), p_offering, v_staff, trim(p_title), nullif(trim(coalesce(p_abstract, '')), ''), nullif(trim(coalesce(p_domain, '')), ''))
    returning id into v_id;
    return v_id;
  end if;
  if not (v_mgr or t.staff_id = v_staff) then raise exception 'Only the person who offered the topic can change it'; end if;
  update acad.project_topic set title = trim(p_title), abstract = nullif(trim(coalesce(p_abstract, '')), ''), domain = nullif(trim(coalesce(p_domain, '')), '') where id = t.id;
  return t.id;
end $f$;

create or replace function public.project_delete_topic(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare t acad.project_topic;
begin
  select * into t from acad.project_topic where id = p_id and school_id = public.current_school_id();
  if t.id is null then raise exception 'Topic not found'; end if;
  if not (app.prj_manager(t.offering_id) or t.staff_id = app.my_staff_id()) then raise exception 'Only the person who offered the topic can remove it'; end if;
  if exists (select 1 from acad.project_group g where g.topic_id = t.id) then raise exception 'A group has taken this topic'; end if;
  delete from acad.project_topic where id = t.id;
end $f$;

-- ---------------------------------------------------------------- 5. writes: groups and members
-- a student starts a group (when students form groups); a manager makes one with members (HoD assigns)
create or replace function public.project_create_group(p_offering bigint, p_name text default null, p_students bigint[] default null) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare o acad.project_offering; v_me bigint := app.prj_me_student(); v_id bigint; v_name text; v_n int; v_mgr boolean;
begin
  select * into o from acad.project_offering where id = p_offering and school_id = public.current_school_id() for update;
  if o.id is null or not coalesce(public.is_higher_ed(o.school_id), false) then raise exception 'Project not found'; end if;
  v_mgr := app.prj_manager(o.id);
  select count(*) + 1 into v_n from acad.project_group where offering_id = o.id;
  v_name := coalesce(nullif(trim(coalesce(p_name, '')), ''), 'Group ' || v_n);
  while exists (select 1 from acad.project_group where offering_id = o.id and lower(name) = lower(v_name)) loop
    v_n := v_n + 1; v_name := 'Group ' || v_n;
  end loop;
  if v_mgr and v_me is null then
    insert into acad.project_group (school_id, offering_id, name) values (o.school_id, o.id, v_name) returning id into v_id;
    if coalesce(cardinality(p_students), 0) > 0 then perform public.project_set_members(v_id, p_students, p_students[1]); end if;
    return v_id;
  end if;
  if v_me is null then raise exception 'Only students of this project or its coordinator can make groups'; end if;
  perform app.prj_open(o.id);
  if o.formation <> 'students' then raise exception 'Your head of department makes the groups for this project'; end if;
  if o.groups_by is not null and app.prj_today() > o.groups_by then raise exception 'Groups closed on %. Ask your coordinator', to_char(o.groups_by, 'DD Mon YYYY'); end if;
  if not app.prj_eligible(o.id, v_me) then raise exception 'You are not taking this project'; end if;
  if exists (select 1 from acad.project_member where offering_id = o.id and student_id = v_me and state = 'member') then raise exception 'You are already in a group'; end if;
  insert into acad.project_group (school_id, offering_id, name, leader_id) values (o.school_id, o.id, v_name, v_me) returning id into v_id;
  delete from acad.project_member where offering_id = o.id and student_id = v_me and state = 'requested';
  insert into acad.project_member (school_id, offering_id, group_id, student_id, state) values (o.school_id, o.id, v_id, v_me, 'member');
  return v_id;
end $f$;

-- the HoD / coordinator sets who is in a group (moves students out of other groups of the same project)
create or replace function public.project_set_members(p_group bigint, p_students bigint[], p_leader bigint default null) returns int
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; v_ids bigint[]; v_bad text;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id() for update;
  if g.id is null then raise exception 'Group not found'; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  if not app.prj_manager(o.id) then raise exception 'Only the project coordinator or the head of the department can set members'; end if;
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_students, '{}')) x where x is not null;
  if cardinality(v_ids) > o.max_size then raise exception 'A group has at most % students', o.max_size; end if;
  select string_agg(st.full_name, ', ') into v_bad from unnest(v_ids) i join public.student st on st.id = i where not app.prj_eligible(o.id, i);
  if v_bad is not null then raise exception 'Not taking this project: %', v_bad; end if;
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from public.student st where st.id = i and st.school_id = o.school_id)) then raise exception 'A student is not of this campus'; end if;
  -- out of their other groups and requests in this project
  delete from acad.project_member m where m.offering_id = o.id and m.student_id = any(v_ids) and m.group_id <> g.id;
  delete from acad.project_member m where m.group_id = g.id and m.student_id <> all(v_ids);
  insert into acad.project_member (school_id, offering_id, group_id, student_id, state)
  select o.school_id, o.id, g.id, i, 'member' from unnest(v_ids) i
  on conflict (group_id, student_id) do update set state = 'member';
  update acad.project_group set leader_id = case when coalesce(p_leader, leader_id) = any(v_ids) then coalesce(p_leader, leader_id) else v_ids[1] end where id = g.id;
  -- groups left with nobody in them lose their leader
  update acad.project_group x set leader_id = (select m.student_id from acad.project_member m where m.group_id = x.id and m.state = 'member' order by m.created_at limit 1)
   where x.offering_id = o.id and x.id <> g.id and x.leader_id = any(v_ids);
  return cardinality(v_ids);
end $f$;

-- a student asks to join a group
create or replace function public.project_join(p_group bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; v_me bigint := app.prj_me_student();
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if g.id is null or v_me is null then raise exception 'Group not found'; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  perform app.prj_open(o.id);
  if o.formation <> 'students' then raise exception 'Your head of department makes the groups for this project'; end if;
  if o.groups_by is not null and app.prj_today() > o.groups_by then raise exception 'Groups closed on %. Ask your coordinator', to_char(o.groups_by, 'DD Mon YYYY'); end if;
  if not app.prj_eligible(o.id, v_me) then raise exception 'You are not taking this project'; end if;
  if exists (select 1 from acad.project_member where offering_id = o.id and student_id = v_me and state = 'member') then raise exception 'You are already in a group'; end if;
  if (select count(*) from acad.project_member where group_id = g.id and state = 'member') >= o.max_size then raise exception 'This group is full'; end if;
  if (select count(*) from acad.project_member where offering_id = o.id and student_id = v_me and state = 'requested') >= 3 then raise exception 'You can ask up to three groups at a time'; end if;
  insert into acad.project_member (school_id, offering_id, group_id, student_id, state) values (o.school_id, o.id, g.id, v_me, 'requested')
  on conflict (group_id, student_id) do nothing;
end $f$;

-- the group leader (or a manager) lets a student in, or says no
create or replace function public.project_join_decide(p_group bigint, p_student bigint, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id() for update;
  if g.id is null then raise exception 'Group not found'; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  if not (app.prj_manager(o.id) or (app.prj_member_of(g.id) and g.leader_id = app.prj_me_student())) then raise exception 'Only the group leader can answer join requests'; end if;
  if not exists (select 1 from acad.project_member where group_id = g.id and student_id = p_student and state = 'requested') then raise exception 'No such request'; end if;
  if not p_accept then delete from acad.project_member where group_id = g.id and student_id = p_student; return; end if;
  if (select count(*) from acad.project_member where group_id = g.id and state = 'member') >= o.max_size then raise exception 'The group is full'; end if;
  if exists (select 1 from acad.project_member where offering_id = o.id and student_id = p_student and state = 'member') then
    delete from acad.project_member where group_id = g.id and student_id = p_student;
    raise exception 'That student has joined another group';
  end if;
  update acad.project_member set state = 'member' where group_id = g.id and student_id = p_student;
  delete from acad.project_member where offering_id = o.id and student_id = p_student and state = 'requested';
end $f$;

-- a student leaves a group (or takes back a request); not once the guide is confirmed
create or replace function public.project_leave(p_group bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; v_me bigint := app.prj_me_student(); v_state text;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id() for update;
  if g.id is null or v_me is null then raise exception 'Group not found'; end if;
  select state into v_state from acad.project_member where group_id = g.id and student_id = v_me;
  if v_state is null then raise exception 'You are not in this group'; end if;
  if v_state = 'member' then
    perform app.prj_open(g.offering_id);
    if g.guide_state = 'confirmed' then raise exception 'Your guide is confirmed. Ask your coordinator to move you'; end if;
    if exists (select 1 from acad.project_mark where group_id = g.id and student_id = v_me) then raise exception 'You have review marks in this group. Ask your coordinator to move you'; end if;
  end if;
  delete from acad.project_member where group_id = g.id and student_id = v_me;
  if v_state = 'member' and not exists (select 1 from acad.project_member where group_id = g.id and state = 'member')
     and not exists (select 1 from acad.project_file where group_id = g.id) and not exists (select 1 from acad.project_log where group_id = g.id) then
    delete from acad.project_group where id = g.id;
  elsif v_state = 'member' and not exists (select 1 from acad.project_member where group_id = g.id and state = 'member') then
    update acad.project_group set leader_id = null where id = g.id;
  elsif g.leader_id = v_me then
    update acad.project_group set leader_id = (select m.student_id from acad.project_member m where m.group_id = g.id and m.state = 'member' order by m.created_at limit 1) where id = g.id;
  end if;
end $f$;

-- a manager removes an empty group (or one whose members have no marks)
create or replace function public.project_delete_group(p_group bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if g.id is null or not app.prj_manager(g.offering_id) then raise exception 'Only the project coordinator or the head of the department can remove a group'; end if;
  if exists (select 1 from acad.project_mark where group_id = g.id) then raise exception 'This group has review marks; it can''t be removed'; end if;
  delete from acad.project_group where id = g.id;
end $f$;

-- ---------------------------------------------------------------- 6. writes: topic, guide preferences, allotment
-- the group sends its topic (own proposal, or a faculty topic); a manager or the guide saving it approves it at once
create or replace function public.project_send_topic(p_group bigint, p_topic bigint, p_title text, p_abstract text, p_domain text,
  p_industry boolean default false, p_company text default null) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; t acad.project_topic; v_staff_side boolean; v_title text;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id() for update;
  if g.id is null then raise exception 'Group not found'; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  v_staff_side := app.prj_manager(o.id) or app.prj_guide_of(g.id);
  if not (v_staff_side or app.prj_member_of(g.id)) then raise exception 'Only the group can send its topic'; end if;
  if not v_staff_side then
    perform app.prj_open(o.id);
    if g.topic_state = 'approved' then raise exception 'Your topic is approved. Ask your guide to change it'; end if;
    if g.topic_state <> 'returned' and o.topics_by is not null and app.prj_today() > o.topics_by then
      raise exception 'Topics closed on %. Ask your coordinator', to_char(o.topics_by, 'DD Mon YYYY'); end if;
  end if;
  if p_topic is not null then
    select * into t from acad.project_topic where id = p_topic and offering_id = o.id;
    if t.id is null then raise exception 'Topic not found'; end if;
    if o.topics = 'propose' and not v_staff_side then raise exception 'This project takes your own topics only'; end if;
    if exists (select 1 from acad.project_group x where x.topic_id = t.id and x.id <> g.id) then raise exception 'Another group has taken this topic'; end if;
    v_title := t.title;
  else
    if o.topics = 'pick' and not v_staff_side then raise exception 'Pick one of the topics your faculty offer'; end if;
    v_title := nullif(trim(coalesce(p_title, '')), '');
    if v_title is null or char_length(v_title) < 3 then raise exception 'Give the title'; end if;
  end if;
  if coalesce(p_industry, false) and nullif(trim(coalesce(p_company, '')), '') is null then raise exception 'Name the company for an industry project'; end if;
  update acad.project_group set topic_id = p_topic, title = v_title,
    abstract = coalesce(nullif(trim(coalesce(p_abstract, '')), ''), case when p_topic is not null then t.abstract end),
    domain = coalesce(nullif(trim(coalesce(p_domain, '')), ''), case when p_topic is not null then t.domain end),
    industry = coalesce(p_industry, false), company = case when coalesce(p_industry, false) then trim(p_company) end,
    topic_state = case when v_staff_side then 'approved' else 'proposed' end, topic_note = null
  where id = g.id;
end $f$;

create or replace function public.project_decide_topic(p_group bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id() for update;
  if g.id is null then raise exception 'Group not found'; end if;
  if not (app.prj_manager(g.offering_id) or app.prj_guide_of(g.id)) then raise exception 'Only the guide or the coordinator can approve topics'; end if;
  if g.topic_state <> 'proposed' then raise exception 'No topic is waiting'; end if;
  if not p_approve and nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Say what to change'; end if;
  update acad.project_group set topic_state = case when p_approve then 'approved' else 'returned' end,
    topic_note = nullif(trim(coalesce(p_note, '')), ''), topic_id = case when p_approve then topic_id end where id = g.id;
end $f$;

-- the group's guide choices, best first
create or replace function public.project_set_prefs(p_group bigint, p_staff bigint[]) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; v_ids bigint[];
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id() for update;
  if g.id is null then raise exception 'Group not found'; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  if not (app.prj_member_of(g.id) or app.prj_manager(o.id)) then raise exception 'Only the group can choose its guides'; end if;
  if not app.prj_manager(o.id) then
    perform app.prj_open(o.id);
    if o.prefs_by is not null and app.prj_today() > o.prefs_by then raise exception 'Guide choices closed on %', to_char(o.prefs_by, 'DD Mon YYYY'); end if;
    if g.guide_id is not null then raise exception 'Your guide is already allotted'; end if;
  end if;
  v_ids := coalesce(p_staff, '{}');
  if cardinality(v_ids) > o.pref_count then raise exception 'Choose up to % guides', o.pref_count; end if;
  if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then raise exception 'Each guide once'; end if;
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from acad.project_guide pg where pg.offering_id = o.id and pg.staff_id = i)) then
    raise exception 'Choose from this project''s guides'; end if;
  delete from acad.project_pref where group_id = g.id;
  insert into acad.project_pref (school_id, group_id, rank, staff_id) select o.school_id, g.id, x.n, x.i from unnest(v_ids) with ordinality x(i, n);
end $f$;

-- allot guides by preference and capacity to groups without one (first come, first served); the HoD then confirms
create or replace function public.project_auto_allot(p_offering bigint) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare o acad.project_offering; grp record; v_pick bigint; n_done int := 0; n_left int := 0;
begin
  select * into o from acad.project_offering where id = p_offering and school_id = public.current_school_id() for update;
  if o.id is null or not app.prj_manager(o.id) then raise exception 'Only the project coordinator or the head of the department can allot guides'; end if;
  for grp in select g.id from acad.project_group g where g.offering_id = o.id and g.guide_id is null
               and exists (select 1 from acad.project_member m where m.group_id = g.id and m.state = 'member')
             order by (g.topic_state = 'approved') desc, g.created_at, g.id loop
    select p.staff_id into v_pick from acad.project_pref p join acad.project_guide pg on pg.offering_id = o.id and pg.staff_id = p.staff_id
     where p.group_id = grp.id
       and (select count(*) from acad.project_group x where x.offering_id = o.id and x.guide_id = p.staff_id) < coalesce(pg.capacity, o.guide_capacity)
     order by p.rank limit 1;
    if v_pick is null then n_left := n_left + 1; continue; end if;
    update acad.project_group set guide_id = v_pick, guide_state = 'proposed' where id = grp.id;
    n_done := n_done + 1;
  end loop;
  return jsonb_build_object('allotted', n_done, 'left', n_left);
end $f$;

-- a manager sets the guide by hand (HoD: confirmed at once; coordinator: proposed), co-guide and external guide
create or replace function public.project_set_guide(p_group bigint, p_guide bigint, p_co_guide bigint default null,
  p_external text default null, p_external_org text default null) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; v_school bigint := public.current_school_id();
begin
  select * into g from acad.project_group where id = p_group and school_id = v_school for update;
  if g.id is null or not app.prj_manager(g.offering_id) then raise exception 'Only the project coordinator or the head of the department can set guides'; end if;
  if p_guide is not null and not exists (select 1 from public.staff where id = p_guide and school_id = v_school) then raise exception 'The guide is not on your staff'; end if;
  if p_co_guide is not null and not exists (select 1 from public.staff where id = p_co_guide and school_id = v_school) then raise exception 'The co-guide is not on your staff'; end if;
  if p_co_guide is not null and p_co_guide = p_guide then raise exception 'The co-guide must be someone else'; end if;
  update acad.project_group set guide_id = p_guide,
    guide_state = case when p_guide is null then 'none' when p_guide is not distinct from g.guide_id and g.guide_state = 'confirmed' then 'confirmed'
                       when app.prj_hod(g.offering_id) then 'confirmed' else 'proposed' end,
    co_guide_id = p_co_guide, external_guide = nullif(trim(coalesce(p_external, '')), ''), external_org = nullif(trim(coalesce(p_external_org, '')), '')
  where id = g.id;
end $f$;

-- the HoD confirms proposed guides (all, or the groups named)
create or replace function public.project_confirm_guides(p_offering bigint, p_groups bigint[] default null) returns int
language plpgsql security definer set search_path = '' as $f$
declare n int;
begin
  if not app.prj_hod(p_offering) then raise exception 'Only the head of the department confirms guides'; end if;
  update acad.project_group set guide_state = 'confirmed'
   where offering_id = p_offering and guide_state = 'proposed' and (p_groups is null or id = any(p_groups));
  get diagnostics n = row_count;
  return n;
end $f$;

-- ---------------------------------------------------------------- 7. writes: reviews, schedule, marks
create or replace function public.project_save_review(p_id bigint, p_offering bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare r acad.project_review; v_crit jsonb; v_max numeric; v_type bigint; v_id bigint; v_seq int; v_bad int;
begin
  if p_id is not null then
    select * into r from acad.project_review where id = p_id and school_id = public.current_school_id() for update;
    if r.id is null then raise exception 'Review not found'; end if;
    p_offering := r.offering_id;
  end if;
  if not app.prj_manager(p_offering) then raise exception 'Only the project coordinator or the head of the department can plan reviews'; end if;
  if nullif(trim(coalesce(p ->> 'name', '')), '') is null then raise exception 'Name the review'; end if;
  v_crit := coalesce(p -> 'criteria', '[]'::jsonb);
  if jsonb_typeof(v_crit) <> 'array' or jsonb_array_length(v_crit) < 1 or jsonb_array_length(v_crit) > 12 then raise exception 'Give 1 to 12 criteria'; end if;
  select count(*) into v_bad from jsonb_array_elements(v_crit) c
   where nullif(trim(coalesce(c ->> 'label', '')), '') is null or char_length(c ->> 'label') > 60
      or case when coalesce(c ->> 'max', '') ~ '^[0-9]+(\.[0-9]{1,2})?$' then (c ->> 'max')::numeric not between 0.01 and 500 else true end;
  if v_bad > 0 then raise exception 'Each criterion needs a name and marks above 0'; end if;
  select jsonb_agg(jsonb_build_object('label', trim(c ->> 'label'), 'max', (c ->> 'max')::numeric) order by n), sum((c ->> 'max')::numeric)
    into v_crit, v_max from jsonb_array_elements(v_crit) with ordinality x(c, n);
  v_type := nullif(p ->> 'assessment_type_id', '')::bigint;
  if v_type is not null and not exists (select 1 from exam.assessment_type t where t.id = v_type and t.school_id = public.current_school_id() and t.is_numeric) then
    raise exception 'Choose the internal assessment component'; end if;
  if coalesce(p ->> 'submit_kind', '') <> '' and p ->> 'submit_kind' not in ('synopsis', 'report', 'presentation') then raise exception 'Bad file kind'; end if;
  if p_id is null then
    select coalesce(max(seq), 0) + 1 into v_seq from acad.project_review where offering_id = p_offering;
    insert into acad.project_review (school_id, offering_id, seq, name, kind, held_on, submit_kind, submit_by, criteria, max_marks, assessment_type_id)
    values (public.current_school_id(), p_offering, v_seq, trim(p ->> 'name'), coalesce(nullif(p ->> 'kind', ''), 'review'), nullif(p ->> 'held_on', '')::date,
            nullif(p ->> 'submit_kind', ''), nullif(p ->> 'submit_by', '')::date, v_crit, v_max, v_type)
    returning id into v_id;
    return v_id;
  end if;
  if exists (select 1 from acad.project_mark where review_id = r.id) and v_crit is distinct from r.criteria then
    raise exception 'Marks are in for this review: the criteria can''t change now'; end if;
  if r.sent_at is not null and v_type is distinct from r.assessment_type_id then
    raise exception 'Marks were sent with this component; it can''t change now'; end if;
  update acad.project_review set name = trim(p ->> 'name'), kind = coalesce(nullif(p ->> 'kind', ''), kind), held_on = nullif(p ->> 'held_on', '')::date,
    submit_kind = nullif(p ->> 'submit_kind', ''), submit_by = nullif(p ->> 'submit_by', '')::date, criteria = v_crit, max_marks = v_max, assessment_type_id = v_type
  where id = r.id;
  return r.id;
end $f$;

create or replace function public.project_delete_review(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare r acad.project_review;
begin
  select * into r from acad.project_review where id = p_id and school_id = public.current_school_id();
  if r.id is null or not app.prj_manager(r.offering_id) then raise exception 'Only the project coordinator or the head of the department can remove a review'; end if;
  if exists (select 1 from acad.project_mark where review_id = r.id) then raise exception 'Marks are in for this review; it can''t be removed'; end if;
  delete from acad.project_review where id = r.id;
end $f$;

-- when and where each group meets the panel: [{group_id, at, venue, panel:[staff ids], examiner, examiner_org, remove}]
create or replace function public.project_schedule(p_review bigint, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $f$
declare r acad.project_review; x jsonb; v_panel bigint[]; n int := 0; v_school bigint := public.current_school_id();
begin
  select * into r from acad.project_review where id = p_review and school_id = v_school;
  if r.id is null or not app.prj_manager(r.offering_id) then raise exception 'Only the project coordinator or the head of the department can set the schedule'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Bad list'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    if not exists (select 1 from acad.project_group g where g.id = (x ->> 'group_id')::bigint and g.offering_id = r.offering_id) then raise exception 'A group is not in this project'; end if;
    if coalesce((x ->> 'remove')::boolean, false) then
      delete from acad.project_slot where review_id = r.id and group_id = (x ->> 'group_id')::bigint; continue;
    end if;
    select coalesce(array_agg(distinct v::bigint), '{}') into v_panel from jsonb_array_elements_text(coalesce(x -> 'panel', '[]'::jsonb)) v;
    if cardinality(v_panel) > 8 then raise exception 'A panel has at most 8 members'; end if;
    if exists (select 1 from unnest(v_panel) i where not exists (select 1 from public.staff s where s.id = i and s.school_id = v_school)) then raise exception 'A panel member is not on your staff'; end if;
    insert into acad.project_slot (school_id, review_id, group_id, at, venue, panel, examiner, examiner_org)
    values (v_school, r.id, (x ->> 'group_id')::bigint, nullif(x ->> 'at', '')::timestamptz, nullif(trim(coalesce(x ->> 'venue', '')), ''), v_panel,
            nullif(trim(coalesce(x ->> 'examiner', '')), ''), nullif(trim(coalesce(x ->> 'examiner_org', '')), ''))
    on conflict (review_id, group_id) do update set at = excluded.at, venue = excluded.venue, panel = excluded.panel, examiner = excluded.examiner, examiner_org = excluded.examiner_org;
    n := n + 1;
  end loop;
  return n;
end $f$;

-- marks for one group in one review: [{student_id, scores:[...], absent, remark}] by the guide, a panel member or a manager
create or replace function public.project_save_marks(p_review bigint, p_group bigint, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $f$
declare r acad.project_review; g acad.project_group; x jsonb; v_scores numeric[]; v_n int; v_abs boolean; n int := 0; i int;
begin
  select * into r from acad.project_review where id = p_review and school_id = public.current_school_id();
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if r.id is null or g.id is null or g.offering_id <> r.offering_id then raise exception 'Review not found'; end if;
  if not (app.prj_manager(r.offering_id) or app.prj_guide_of(g.id)
          or exists (select 1 from acad.project_slot sl where sl.review_id = r.id and sl.group_id = g.id and app.my_staff_id() = any(sl.panel))) then
    raise exception 'Only the guide, the review panel or the coordinator can enter marks'; end if;
  if g.closed_at is not null then raise exception 'This group is marked completed'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Bad list'; end if;
  v_n := jsonb_array_length(r.criteria);
  for x in select * from jsonb_array_elements(p_rows) loop
    if not exists (select 1 from acad.project_member m where m.group_id = g.id and m.student_id = (x ->> 'student_id')::bigint and m.state = 'member') then
      raise exception 'A student is not in this group'; end if;
    v_abs := coalesce((x ->> 'absent')::boolean, false);
    if v_abs then v_scores := null;
    else
      if jsonb_typeof(x -> 'scores') is distinct from 'array' then continue; end if;
      select array_agg(case when v = 'null' or v = '' then null else v::numeric end order by k) into v_scores
        from jsonb_array_elements_text(x -> 'scores') with ordinality s(v, k);
      if v_scores is null or array_position(v_scores, null) is not null then continue; end if;   -- not filled in: skipped
      if cardinality(v_scores) <> v_n then raise exception 'Give a mark for each criterion'; end if;
      for i in 1..v_n loop
        if v_scores[i] < 0 or v_scores[i] > (r.criteria -> (i - 1) ->> 'max')::numeric then
          raise exception '% is out of % for %', v_scores[i], (r.criteria -> (i - 1) ->> 'max'), (r.criteria -> (i - 1) ->> 'label'); end if;
      end loop;
    end if;
    insert into acad.project_mark (school_id, review_id, group_id, student_id, scores, total, absent, remark, entered_by, updated_at)
    values (g.school_id, r.id, g.id, (x ->> 'student_id')::bigint, v_scores,
            case when v_abs then null else (select sum(s) from unnest(v_scores) s) end, v_abs, nullif(trim(coalesce(x ->> 'remark', '')), ''), app.my_staff_id(), clock_timestamp())
    on conflict (review_id, student_id) do update set group_id = excluded.group_id, scores = excluded.scores, total = excluded.total, absent = excluded.absent,
      remark = excluded.remark, entered_by = excluded.entered_by, updated_at = clock_timestamp()
    where (acad.project_mark.scores, acad.project_mark.absent, acad.project_mark.remark) is distinct from (excluded.scores, excluded.absent, excluded.remark);
    n := n + 1;
  end loop;
  return n;
end $f$;

-- review marks into the course's internal assessment: one assessment per section with the review's component, one mark per student
create or replace function public.project_send_marks(p_review bigint) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare r acad.project_review; o acad.project_offering; v_year bigint; v_term smallint; v_sem_kind text; sec record; v_subject bigint; v_ass bigint;
  n_marks int := 0; n_skip int := 0; n_ass int := 0; v_n int;
begin
  select * into r from acad.project_review where id = p_review and school_id = public.current_school_id() for update;
  if r.id is null or not app.prj_manager(r.offering_id) then raise exception 'Only the project coordinator or the head of the department can send marks'; end if;
  if r.assessment_type_id is null then raise exception 'Choose the internal assessment component for this review first'; end if;
  select * into o from acad.project_offering where id = r.offering_id;
  select s.academic_year_id, s.kind into v_year, v_sem_kind from public.semester s where s.id = o.semester_id;
  v_term := case v_sem_kind when 'odd' then 1 when 'even' then 2 end;
  if not exists (select 1 from public.subject sb where sb.course_id = o.course_id and sb.school_id = o.school_id) then
    raise exception 'The course has no subject for marks yet. Ask the office to add it'; end if;
  -- students with marks and no class section this year are left out (counted)
  select count(*) into n_skip from acad.project_mark k where k.review_id = r.id
    and not exists (select 1 from public.student_enrollment e where e.student_id = k.student_id and e.academic_year_id = v_year and e.status = 'active');
  for sec in select e.section_id from acad.project_mark k
               join public.student_enrollment e on e.student_id = k.student_id and e.academic_year_id = v_year and e.status = 'active'
              where k.review_id = r.id group by e.section_id loop
    -- the course's subject row: the one taught in this section, else the first
    select sb.id into v_subject from public.subject sb where sb.course_id = o.course_id and sb.school_id = o.school_id
     order by exists (select 1 from public.teacher_allotment ta where ta.subject_id = sb.id and ta.section_id = sec.section_id and ta.academic_year_id = v_year) desc, sb.id limit 1;
    select c.assessment_id into v_ass from acad.project_cia c join exam.assessment a on a.id = c.assessment_id where c.review_id = r.id and c.section_id = sec.section_id;
    if v_ass is null then
      insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks, created_by)
      values (o.school_id, r.assessment_type_id, v_subject, sec.section_id, v_year, v_term, left(o.title || ': ' || r.name, 120),
              coalesce(r.held_on, app.prj_today()), r.max_marks, app.my_staff_id())
      returning id into v_ass;
      insert into acad.project_cia (school_id, review_id, section_id, assessment_id) values (o.school_id, r.id, sec.section_id, v_ass)
      on conflict (review_id, section_id) do update set assessment_id = excluded.assessment_id;
      n_ass := n_ass + 1;
    else
      update exam.assessment set max_marks = r.max_marks, name = left(o.title || ': ' || r.name, 120), assessed_on = coalesce(r.held_on, assessed_on)
       where id = v_ass and (max_marks, name, assessed_on) is distinct from (r.max_marks, left(o.title || ': ' || r.name, 120), coalesce(r.held_on, assessed_on));
    end if;
    insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, is_absent, entered_by)
    select o.school_id, v_ass, k.student_id, k.total, k.absent, k.entered_by
      from acad.project_mark k join public.student_enrollment e on e.student_id = k.student_id and e.academic_year_id = v_year and e.status = 'active'
     where k.review_id = r.id and e.section_id = sec.section_id
    on conflict (assessment_id, student_id) do update set marks_obtained = excluded.marks_obtained, is_absent = excluded.is_absent, entered_by = excluded.entered_by
    where (exam.mark.marks_obtained, exam.mark.is_absent) is distinct from (excluded.marks_obtained, excluded.is_absent);
    get diagnostics v_n = row_count;
    n_marks := n_marks + v_n;
  end loop;
  update acad.project_review set sent_at = clock_timestamp() where id = r.id;
  return jsonb_build_object('changed', n_marks, 'new_tests', n_ass, 'no_section', n_skip);
end $f$;

-- students see this review's marks (or not any more)
create or replace function public.project_release(p_review bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $f$
declare r acad.project_review;
begin
  select * into r from acad.project_review where id = p_review and school_id = public.current_school_id();
  if r.id is null or not app.prj_manager(r.offering_id) then raise exception 'Only the project coordinator or the head of the department can release marks'; end if;
  update acad.project_review set released_at = case when p_on then coalesce(released_at, now()) end where id = r.id;
end $f$;

-- ---------------------------------------------------------------- 8. writes: weekly log, files, similarity, completion
create or replace function public.project_save_log(p_group bigint, p_week date, p_done text, p_next text) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; v_me bigint := app.prj_me_student(); v_week date; v_id bigint; v_commented boolean;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if g.id is null or not app.prj_member_of(g.id) then raise exception 'Only members of the group write its log'; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  if not o.log_on then raise exception 'This project has no weekly log'; end if;
  perform app.prj_open(o.id);
  if nullif(trim(coalesce(p_done, '')), '') is null then raise exception 'Say what you did this week'; end if;
  v_week := date_trunc('week', coalesce(p_week, app.prj_today()))::date;
  if v_week > app.prj_today() then raise exception 'That week has not started'; end if;
  select l.comment is not null into v_commented from acad.project_log l where l.group_id = g.id and l.student_id = v_me and l.week_of = v_week;
  if coalesce(v_commented, false) then raise exception 'Your guide has commented on this week; it can''t change now'; end if;
  insert into acad.project_log (school_id, group_id, student_id, week_of, done, next_steps)
  values (g.school_id, g.id, v_me, v_week, trim(p_done), nullif(trim(coalesce(p_next, '')), ''))
  on conflict (group_id, student_id, week_of) do update set done = excluded.done, next_steps = excluded.next_steps
  returning id into v_id;
  return v_id;
end $f$;

create or replace function public.project_comment_log(p_log bigint, p_comment text) returns void
language plpgsql security definer set search_path = '' as $f$
declare l acad.project_log;
begin
  select * into l from acad.project_log where id = p_log and school_id = public.current_school_id();
  if l.id is null then raise exception 'Entry not found'; end if;
  if not (app.prj_guide_of(l.group_id) or exists (select 1 from acad.project_group g where g.id = l.group_id and app.prj_manager(g.offering_id))) then
    raise exception 'Only the guide can comment'; end if;
  update acad.project_log set comment = nullif(trim(coalesce(p_comment, '')), ''),
    comment_by = case when nullif(trim(coalesce(p_comment, '')), '') is null then null else app.my_staff_id() end,
    comment_at = case when nullif(trim(coalesce(p_comment, '')), '') is null then null else now() end
  where id = l.id;
end $f$;

-- where this person may upload a file of this kind for the group: the key prefix, or null
create or replace function public.project_upload_ok(p_group bigint, p_kind text) returns text
language plpgsql stable security definer set search_path = '' as $f$
declare g acad.project_group; v_staff_side boolean;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if g.id is null or p_kind not in ('synopsis', 'report', 'presentation', 'similarity', 'other') then return null; end if;
  v_staff_side := app.prj_manager(g.offering_id) or app.prj_guide_of(g.id);
  if p_kind = 'similarity' and not v_staff_side then return null; end if;
  if not (v_staff_side or app.prj_member_of(g.id)) then return null; end if;
  if not v_staff_side and not exists (select 1 from acad.project_offering o where o.id = g.offering_id and o.status = 'open') then return null; end if;
  return public.tenant_prefix(g.school_id) || '/projects/' || g.offering_id || '/' || g.id || '/';
end $f$;

create or replace function public.project_add_file(p_group bigint, p_kind text, p_review bigint, p_key text, p_name text, p_size bigint) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; v_prefix text := public.project_upload_ok(p_group, p_kind); v_late boolean := false; v_due date; v_id bigint;
  v_student bigint := app.prj_me_student();
begin
  if v_prefix is null then raise exception 'You can''t add this file here'; end if;
  if p_key is null or p_key not like v_prefix || '%' or p_key ~ '\.\.' or p_key !~ '^[A-Za-z0-9._/-]+$' then raise exception 'Upload the file again'; end if;
  select * into g from acad.project_group where id = p_group;
  select * into o from acad.project_offering where id = g.offering_id;
  if (select count(*) from acad.project_file where group_id = g.id) >= 100 then raise exception 'A group keeps up to 100 files'; end if;
  if p_review is not null and not exists (select 1 from acad.project_review r where r.id = p_review and r.offering_id = o.id) then raise exception 'Review not found'; end if;
  -- late: after the review's due date for this kind, else (synopsis) after the topic deadline
  select r.submit_by into v_due from acad.project_review r where r.offering_id = o.id and r.submit_kind = p_kind and (p_review is null or r.id = p_review)
   order by (r.id = p_review) desc nulls last, r.submit_by limit 1;
  if v_due is null and p_kind = 'synopsis' then v_due := o.topics_by; end if;
  v_late := v_student is not null and v_due is not null and app.prj_today() > v_due;
  insert into acad.project_file (school_id, group_id, kind, review_id, file_key, file_name, size_bytes, by_student, by_staff, late)
  values (g.school_id, g.id, p_kind, p_review, p_key, left(coalesce(nullif(trim(coalesce(p_name, '')), ''), p_kind), 200), p_size,
          v_student, case when v_student is null then app.my_staff_id() end, v_late)
  returning id into v_id;
  return v_id;
end $f$;

-- removes a file; returns its key so the app can delete it from storage
create or replace function public.project_delete_file(p_file bigint) returns text
language plpgsql security definer set search_path = '' as $f$
declare f acad.project_file;
begin
  select * into f from acad.project_file where id = p_file and school_id = public.current_school_id();
  if f.id is null then raise exception 'File not found'; end if;
  if not ((f.by_student is not null and f.by_student = app.prj_me_student() and app.prj_member_of(f.group_id))
          or (f.by_staff is not null and f.by_staff = app.my_staff_id())
          or exists (select 1 from acad.project_group g where g.id = f.group_id and app.prj_manager(g.offering_id))) then
    raise exception 'Only the person who added it can remove it'; end if;
  delete from acad.project_file where id = f.id;
  return f.file_key;
end $f$;

-- the key and name of a file the person may open
create or replace function public.project_file_key(p_file bigint) returns jsonb
language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object('key', f.file_key, 'name', f.file_name) from acad.project_file f
  where f.id = p_file and f.school_id = public.current_school_id()
    and f.file_key like public.tenant_prefix(f.school_id) || '/projects/%'
    and (app.prj_member_of(f.group_id) or app.prj_staff_reads_group(f.group_id))
$f$;

-- similarity % from the institution's plagiarism tool, with its report file (kind 'similarity')
create or replace function public.project_set_similarity(p_group bigint, p_percent numeric, p_file bigint default null) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id() for update;
  if g.id is null or not (app.prj_manager(g.offering_id) or app.prj_guide_of(g.id)) then raise exception 'Only the guide or the coordinator records the similarity check'; end if;
  if p_percent is not null and (p_percent < 0 or p_percent > 100) then raise exception 'Similarity is a percentage from 0 to 100'; end if;
  if p_file is not null and not exists (select 1 from acad.project_file f where f.id = p_file and f.group_id = g.id and f.kind = 'similarity') then
    raise exception 'Choose the similarity report of this group'; end if;
  update acad.project_group set similarity = p_percent, similarity_file_id = coalesce(p_file, similarity_file_id),
    similarity_by = app.my_staff_id(), similarity_at = now() where id = g.id;
end $f$;

create or replace function public.project_close_group(p_group bigint, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $f$
declare g acad.project_group;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if g.id is null or not app.prj_manager(g.offering_id) then raise exception 'Only the project coordinator or the head of the department can mark a group completed'; end if;
  update acad.project_group set closed_at = case when p_done then coalesce(closed_at, now()) end where id = g.id;
end $f$;

-- ---------------------------------------------------------------- 9. grants
do $g$
declare f text;
begin
  foreach f in array array[
    'public.project_home()', 'public.project_offering_get(bigint)', 'public.project_group_get(bigint)', 'public.project_marks_sheet(bigint)',
    'public.project_export(bigint)', 'public.project_save_offering(bigint, jsonb)', 'public.project_set_guides(bigint, jsonb)',
    'public.project_save_topic(bigint, bigint, text, text, text)', 'public.project_delete_topic(bigint)',
    'public.project_create_group(bigint, text, bigint[])', 'public.project_set_members(bigint, bigint[], bigint)', 'public.project_join(bigint)',
    'public.project_join_decide(bigint, bigint, boolean)', 'public.project_leave(bigint)', 'public.project_delete_group(bigint)',
    'public.project_send_topic(bigint, bigint, text, text, text, boolean, text)', 'public.project_decide_topic(bigint, boolean, text)',
    'public.project_set_prefs(bigint, bigint[])', 'public.project_auto_allot(bigint)', 'public.project_set_guide(bigint, bigint, bigint, text, text)',
    'public.project_confirm_guides(bigint, bigint[])', 'public.project_save_review(bigint, bigint, jsonb)', 'public.project_delete_review(bigint)',
    'public.project_schedule(bigint, jsonb)', 'public.project_save_marks(bigint, bigint, jsonb)', 'public.project_send_marks(bigint)',
    'public.project_release(bigint, boolean)', 'public.project_save_log(bigint, date, text, text)', 'public.project_comment_log(bigint, text)',
    'public.project_upload_ok(bigint, text)', 'public.project_add_file(bigint, text, bigint, text, text, bigint)', 'public.project_delete_file(bigint)',
    'public.project_file_key(bigint)', 'public.project_set_similarity(bigint, numeric, bigint)', 'public.project_close_group(bigint, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $g$;

commit;
