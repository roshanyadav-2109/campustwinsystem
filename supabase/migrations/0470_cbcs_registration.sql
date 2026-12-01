-- CBCS course registration in depth (colleges and universities only; schools see no change). Builds on 0121/0122,
-- 0213-0221 (semester registration, shared seats, prerequisites, preferences, withdraw/redo) without duplicating them.
--   1. Seat limits stay optional (programme_course.seat_limit, course.shared_seat_limit; null = unlimited, never
--      fills). A WAITING LIST exists only where a limit is set and the course is full: an ordered queue
--      (course_waitlist.sort_key). When a seat frees (a drop, withdrawal, rejection, release of an unpaid seat, or a
--      higher limit) the first waiting student is registered automatically, under the same advisory locks that
--      registering takes, so the last seat goes to exactly one student. The student sees their position; the office
--      moves, removes or registers a waiting student over the limit, always with a reason (registration_override).
--   2. Prerequisites (0218/0221) gain an optional minimum grade point. The office registering a student who misses
--      one now must give a reason (register_course_override), which records a waiver and an override; it no longer
--      passes silently.
--   3. Timetable clash: the courses a student holds are compared with the timetable (timetable_slot through
--      subject.course_id; the student's own section, else wherever the course is timetabled). Per institution: off,
--      warn (the student is told) or block (the student cannot choose it; the office may, with a reason).
--   4. Add and drop window: semester.add_drop_opens with the existing add_drop_until; between the close of
--      registration and the opening of add/drop students cannot change courses; after the close only the office.
--      Every change of a semester's registration dates is kept (semester_window_change), with a reason when given.
--   5. Pay to confirm (optional per institution): an elective registration with a fee (programme_course.course_fee,
--      else credits x school.cbcs_fee_per_credit) gets a bill in Fees and stays "provisional" until it is paid; payment
--      confirms it automatically. The office can release seats whose bill passed its due date unpaid (the waiting
--      list then moves). Dropping a provisional course cancels its unpaid bill.
--   6. Open and cross-department electives: one course offered into other programmes' semesters as an elective, each
--      programme with its own seat pool (and optionally one shared limit, 0218). Optionally students may only take an
--      open elective from another department.
--   7. Credits from SWAYAM, NPTEL or other MOOCs: the student or the office records the course with its certificate
--      (private file), the office approves, and approved credits count in the student's credit total and transcript.
--      A credit list for upload to the Academic Bank of Credits (CSV built in the app).
begin;

-- ---------- settings and columns ----------
alter table public.school add column if not exists cbcs_clash_mode text not null default 'off' check (cbcs_clash_mode in ('off', 'warn', 'block'));
alter table public.school add column if not exists cbcs_pay_to_confirm boolean not null default false;
alter table public.school add column if not exists cbcs_fee_per_credit numeric(10,2) check (cbcs_fee_per_credit is null or cbcs_fee_per_credit >= 0);
alter table public.school add column if not exists cbcs_pay_days smallint not null default 7 check (cbcs_pay_days between 1 and 60);
alter table public.school add column if not exists cbcs_oe_other_dept boolean not null default false;
alter table public.semester add column if not exists add_drop_opens date;
alter table public.programme_course add column if not exists course_fee numeric(10,2) check (course_fee is null or course_fee >= 0);
alter table public.programme_course add column if not exists open_elective boolean not null default false;
alter table public.course_prerequisite add column if not exists min_point numeric(4,2) check (min_point is null or min_point between 0 and 10);
alter table public.course_registration add column if not exists pay_state text check (pay_state is null or pay_state in ('provisional', 'confirmed'));
alter table public.course_registration add column if not exists confirmed_at timestamptz;
create index if not exists idx_course_reg_invoice on public.course_registration (invoice_id) where invoice_id is not null;
create index if not exists idx_tt_slot_subject_year on public.timetable_slot (subject_id, academic_year_id);

-- ---------- tables ----------
create table if not exists public.course_waitlist (
  id                  bigint generated always as identity primary key,
  school_id           bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id         bigint not null references public.semester(id) on delete cascade,
  student_id          bigint not null references public.student(id) on delete cascade,
  programme_course_id bigint not null references public.programme_course(id) on delete cascade,
  sort_key            numeric not null,
  status              text not null default 'waiting' check (status in ('waiting', 'promoted', 'left', 'removed', 'lapsed')),
  note                text check (note is null or char_length(note) <= 200),
  created_at          timestamptz not null default now(),
  decided_at          timestamptz
);
create unique index if not exists uq_waitlist_waiting on public.course_waitlist (semester_id, student_id, programme_course_id) where status = 'waiting';
create index if not exists idx_waitlist_queue on public.course_waitlist (programme_course_id, semester_id, sort_key) where status = 'waiting';
create index if not exists idx_waitlist_student on public.course_waitlist (student_id, semester_id);

create table if not exists public.registration_override (
  id                  bigint generated always as identity primary key,
  school_id           bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id         bigint references public.semester(id) on delete cascade,
  student_id          bigint references public.student(id) on delete cascade,
  programme_course_id bigint references public.programme_course(id) on delete set null,
  kind                text not null check (kind in ('prerequisite', 'seat', 'clash', 'window', 'credit', 'waitlist_move', 'waitlist_remove', 'waitlist_promote')),
  label               text check (label is null or char_length(label) <= 200),
  reason              text not null check (char_length(reason) between 3 and 300),
  by_staff            bigint references public.staff(id) on delete set null,
  by_user             uuid default auth.uid(),
  created_at          timestamptz not null default now()
);
create index if not exists idx_reg_override_sem on public.registration_override (semester_id, created_at desc);
create index if not exists idx_reg_override_student on public.registration_override (student_id);

create table if not exists public.semester_window_change (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  semester_id bigint not null references public.semester(id) on delete cascade,
  field       text not null,
  old_value   text,
  new_value   text,
  reason      text check (reason is null or char_length(reason) <= 300),
  changed_by  uuid default auth.uid(),
  changed_at  timestamptz not null default now()
);
create index if not exists idx_window_change_sem on public.semester_window_change (semester_id, changed_at desc);

create table if not exists public.external_credit (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id   bigint not null references public.student(id) on delete cascade,
  platform     text not null check (platform in ('SWAYAM', 'NPTEL', 'MOOC', 'Other')),
  course_name  text not null check (char_length(course_name) between 2 and 200),
  provider     text check (provider is null or char_length(provider) <= 120),
  course_code  text check (course_code is null or char_length(course_code) <= 40),
  credits      numeric(4,1) not null check (credits > 0 and credits <= 40),
  grade        text check (grade is null or char_length(grade) <= 10),
  completed_on date not null,
  file_key     text check (file_key is null or char_length(file_key) <= 400),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note         text check (note is null or char_length(note) <= 300),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  decided_by   bigint references public.staff(id) on delete set null,
  decided_at   timestamptz
);
create index if not exists idx_ext_credit_student on public.external_credit (student_id);
create index if not exists idx_ext_credit_pending on public.external_credit (school_id, status, created_at);

do $$ declare t text; begin
  foreach t in array array['course_waitlist', 'registration_override', 'semester_window_change', 'external_credit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
drop policy if exists waitlist_read on public.course_waitlist;
create policy waitlist_read on public.course_waitlist for select to authenticated
  using (app.owns_student(student_id) or (select app.runs_registration()) or (select coalesce(app.is_office(), false)));
drop policy if exists override_read on public.registration_override;
create policy override_read on public.registration_override for select to authenticated
  using ((select app.runs_registration()) or (select coalesce(app.is_office(), false)) or (student_id is not null and app.owns_student(student_id)));
drop policy if exists window_read on public.semester_window_change;
create policy window_read on public.semester_window_change for select to authenticated
  using ((select app.runs_registration()) or (select coalesce(app.is_office(), false)));
drop policy if exists ext_credit_read on public.external_credit;
create policy ext_credit_read on public.external_credit for select to authenticated
  using (app.owns_student(student_id) or (select app.runs_registration()) or (select coalesce(app.is_office(), false)) or public.staff_sees_student(student_id));

drop trigger if exists trg_log_change on public.course_waitlist;
create trigger trg_log_change after insert or update or delete on public.course_waitlist for each row execute function public.log_change('Course waiting list');
drop trigger if exists trg_log_change on public.registration_override;
create trigger trg_log_change after insert or update or delete on public.registration_override for each row execute function public.log_change('Registration override');
drop trigger if exists trg_log_change on public.semester_window_change;
create trigger trg_log_change after insert or update or delete on public.semester_window_change for each row execute function public.log_change('Registration dates');
drop trigger if exists trg_log_change on public.external_credit;
create trigger trg_log_change after insert or update or delete on public.external_credit for each row execute function public.log_change('External course credits');
-- prerequisites and waivers were not on the change log yet
drop trigger if exists trg_log_change on public.course_prerequisite;
create trigger trg_log_change after insert or update or delete on public.course_prerequisite for each row execute function public.log_change('Course prerequisite');
drop trigger if exists trg_log_change on public.prerequisite_waiver;
create trigger trg_log_change after insert or update or delete on public.prerequisite_waiver for each row execute function public.log_change('Prerequisite waiver');

-- who may set CBCS rules and run the desk
create or replace function app.cbcs_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select (coalesce(app.is_office(), false) or coalesce(app.runs_registration(), false)) and public.is_higher_ed(public.current_school_id());
$$;
revoke all on function app.cbcs_staff() from public, anon;
grant execute on function app.cbcs_staff() to authenticated;

create or replace function app.cbcs_reason(p_reason text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason'; end if;
  return left(trim(p_reason), 300);
end $$;

-- ---------- prerequisites: minimum grade point ----------
create or replace function app.prereq_missing(p_student bigint, p_course bigint) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(c.code || case when p.kind = 'taken' then ' (taken)' else '' end
                    || case when p.min_point is not null and p.kind = 'passed' then ' (grade point ' || trim(to_char(p.min_point, 'FM90.0')) || '+)' else '' end, ', ' order by c.code)
  from public.course_prerequisite p join public.course c on c.id = p.needs_course_id
  where p.course_id = p_course
    and not exists (select 1 from public.prerequisite_waiver w where w.student_id = p_student and w.course_id = p.needs_course_id)
    and not exists (
      -- the course itself, or one declared equivalent to it
      select 1 from (select p.needs_course_id cid
                     union select e.from_course_id from public.course_equivalence e where e.to_course_id = p.needs_course_id
                     union select e.to_course_id from public.course_equivalence e where e.from_course_id = p.needs_course_id) eq
      where case when p.kind = 'passed'
                 then exists (select 1 from public.course_result r where r.student_id = p_student and r.course_id = eq.cid and r.passed and r.counts
                                and (p.min_point is null or r.point >= p.min_point))
                 else exists (select 1 from public.course_result r where r.student_id = p_student and r.course_id = eq.cid)
                   or exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                              where x.student_id = p_student and y.course_id = eq.cid and x.status not in ('dropped', 'withdrawn')) end);
$$;
revoke all on function app.prereq_missing(bigint, bigint) from public, anon, authenticated;

drop function if exists public.save_course_prerequisite(bigint, bigint, text);
create or replace function public.save_course_prerequisite(p_course bigint, p_needs bigint, p_kind text default 'passed', p_min_point numeric default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the office sets prerequisites'; end if;
  if p_kind not in ('passed', 'taken') then raise exception 'Choose passed or taken'; end if;
  if p_course = p_needs then raise exception 'A course cannot need itself'; end if;
  if p_min_point is not null and (p_min_point < 0 or p_min_point > 10) then raise exception 'The minimum grade point is between 0 and 10'; end if;
  if p_min_point is not null and p_kind <> 'passed' then raise exception 'A minimum grade applies to "passed" only'; end if;
  insert into public.course_prerequisite (course_id, needs_course_id, kind, min_point) values (p_course, p_needs, p_kind, p_min_point)
  on conflict (course_id, needs_course_id) do update set kind = excluded.kind, min_point = excluded.min_point returning id into v_id;
  return v_id;
end $$;
revoke all on function public.save_course_prerequisite(bigint, bigint, text, numeric) from public, anon;
grant execute on function public.save_course_prerequisite(bigint, bigint, text, numeric) to authenticated;

-- ---------- timetable ----------
-- the (day, period) slots of a course for a student in a section: their own section's slots when the course is
-- timetabled there, else wherever the course is timetabled this year (an open elective taught with another programme)
create or replace function app.course_slots(p_year bigint, p_section bigint, p_course bigint)
returns table (d smallint, p smallint)
language sql stable security definer set search_path = '' as $$
  with all_s as (select ts.day_of_week d, ts.period_no p, ts.section_id from public.timetable_slot ts join public.subject sb on sb.id = ts.subject_id
                 where ts.academic_year_id = p_year and sb.course_id = p_course)
  select distinct a.d, a.p from all_s a
  where a.section_id = p_section or not exists (select 1 from all_s b where b.section_id = p_section);
$$;
revoke all on function app.course_slots(bigint, bigint, bigint) from public, anon, authenticated;

-- the clashes of a course (programme course) with the other courses the student holds this semester; the other
-- choices of the same choice group are left out (choosing replaces them)
create or replace function app.course_clash_text(p_semester bigint, p_student bigint, p_pc bigint) returns text
language sql stable security definer set search_path = '' as $$
  with s as (select academic_year_id y from public.semester where id = p_semester),
  me as (select public.section_in_semester(p_student, p_semester) sec),
  tgt as (select pc.course_id, pc.programme_id, pc.elective_group from public.programme_course pc where pc.id = p_pc),
  mine as (select distinct y.course_id, coalesce(r.attend_section_id, me.sec) sec
           from public.course_registration r join public.programme_course y on y.id = r.programme_course_id cross join me cross join tgt
           where r.semester_id = p_semester and r.student_id = p_student and app.takes_seat(r) and y.course_id <> tgt.course_id
             and not (tgt.elective_group is not null and y.elective_group = tgt.elective_group and y.programme_id = tgt.programme_id))
  select string_agg(distinct c.code || ' (' || (array['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])[a.d] || ' period ' || a.p || ')', ', ')
  from s cross join me cross join tgt
  cross join lateral app.course_slots(s.y, me.sec, tgt.course_id) a
  join mine m on true
  cross join lateral app.course_slots(s.y, m.sec, m.course_id) b
  join public.course c on c.id = m.course_id
  where b.d = a.d and b.p = a.p;
$$;
revoke all on function app.course_clash_text(bigint, bigint, bigint) from public, anon, authenticated;

-- every course of the student's semester with its clashes (for the course list)
create or replace function public.course_clashes(p_semester bigint, p_student bigint)
returns table (programme_course_id bigint, clashes text)
language sql stable security definer set search_path = '' as $$
  select pc.id, app.course_clash_text(p_semester, p_student, pc.id)
  from public.student_semester(p_student, p_semester) st
  join public.programme_course pc on pc.programme_id = st.programme_id and pc.semester_no = st.semester_no
  where pc.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.cbcs_staff() or public.staff_sees_student(p_student))
    and exists (select 1 from public.timetable_slot t where t.school_id = public.current_school_id() limit 1)
    and app.course_clash_text(p_semester, p_student, pc.id) is not null;
$$;
revoke all on function public.course_clashes(bigint, bigint) from public, anon;
grant execute on function public.course_clashes(bigint, bigint) to authenticated;

-- ---------- registering a course (live definition from 0221, with the additions marked NEW) ----------
create or replace function public.register_course(p_semester bigint, p_student bigint, p_pc bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); pc public.programme_course; st record; v_used int; v_credits numeric; v_max numeric; v_new numeric; s public.semester;
  -- NEW: overrides are set only by register_course_override / promote_waitlist_entry (office or examinations department)
  v_ovr text := coalesce(current_setting('cbcs.override', true), '');
  v_office boolean := coalesce(app.is_office(), false) or (coalesce(current_setting('cbcs.override', true), '') <> '' and app.runs_registration());
  v_reg text; v_shared int; v_miss text; sc public.school; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_clash text; v_pdept bigint; v_cdept bigint;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'Registration is only for the current semester'; end if;
  select * into sc from public.school where id = v_school;
  if not v_office and coalesce(s.add_drop_until, s.registration_closes) is not null and v_today > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Course choices closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
  end if;
  -- NEW: between the close of registration and the opening of add and drop, no changes
  if not v_office and s.add_drop_opens is not null and v_today < s.add_drop_opens and s.registration_closes is not null and v_today > s.registration_closes then
    raise exception 'Add and drop opens on %', to_char(s.add_drop_opens, 'DD/MM/YYYY');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course_student:' || p_semester || ':' || p_student, 0));
  select status into v_reg from public.semester_registration where semester_id = p_semester and student_id = p_student;
  if not v_office and v_reg is null and exists (select 1 from public.semester_registration where semester_id = p_semester) then
    raise exception 'You are not on this semester''s registration list yet: ask the office';
  end if;
  if not v_office and v_reg in ('open', 'held') then raise exception 'Register for the semester first (My courses, Register for the semester)'; end if;
  if not v_office and v_reg = 'approved' then raise exception 'Your registration is approved. Ask the office to change your courses.'; end if;
  select * into st from public.student_semester(p_student, p_semester);
  select * into pc from public.programme_course where id = p_pc and school_id = v_school;
  if pc.id is null or st.programme_id is distinct from pc.programme_id or st.semester_no <> pc.semester_no then raise exception 'This course is not in the student''s semester'; end if;
  if exists (select 1 from public.course_registration where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and status = 'withdrawn') then
    raise exception 'This course was withdrawn this semester; it can be taken again in a later semester';
  end if;
  if pc.elective_group is not null and s.elective_mode = 'preference' and not v_office then
    raise exception 'Electives this semester are allotted from your ranked preferences: rank them instead';
  end if;
  -- NEW: an open elective from the student's own department, when the institution does not allow it
  if pc.open_elective and sc.cbcs_oe_other_dept and not v_office then
    select department_id into v_pdept from public.programme where id = pc.programme_id;
    select department_id into v_cdept from public.course where id = pc.course_id;
    if v_pdept is not null and v_pdept = v_cdept then raise exception 'Open electives are taken from another department'; end if;
  end if;
  v_miss := app.prereq_missing(p_student, pc.course_id);
  if v_miss is not null and not v_office then raise exception 'This course needs % first', v_miss; end if;
  -- NEW: the office too gives a reason (an override) to register past a prerequisite
  if v_miss is not null and position('prerequisite' in v_ovr) = 0 then raise exception 'This course needs % first. To register anyway, use Override with the reason.', v_miss; end if;
  -- NEW: timetable clash, blocked when the institution says so (the office may override)
  if sc.cbcs_clash_mode in ('warn', 'block') then
    v_clash := app.course_clash_text(p_semester, p_student, p_pc);
    if v_clash is not null and sc.cbcs_clash_mode = 'block' and not v_office then raise exception 'This clashes in the timetable with %', v_clash; end if;
  end if;
  select shared_seat_limit into v_shared from public.course where id = pc.course_id;
  if v_shared is not null then
    perform pg_advisory_xact_lock(hashtextextended('course_shared:' || p_semester || ':' || pc.course_id, 0));
    if position('seat' in v_ovr) = 0 and app.shared_seats_used(p_semester, pc.course_id, p_student) >= v_shared then
      raise exception 'This course is full (% seats across programmes). You can join its waiting list.', v_shared;
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || p_pc, 0));
  if pc.seat_limit is not null and position('seat' in v_ovr) = 0 then
    if app.seats_used(p_semester, p_pc, p_student) >= pc.seat_limit then raise exception 'This course is full (% seats). You can join its waiting list.', pc.seat_limit; end if;
    -- NEW: a free seat with students waiting goes to the queue first (fairness), unless the office registers
    if not v_office and exists (select 1 from public.course_waitlist q where q.semester_id = p_semester and q.programme_course_id = p_pc and q.status = 'waiting' and q.student_id <> p_student) then
      raise exception 'Students are waiting for this course. Join its waiting list.';
    end if;
  end if;
  if pc.elective_group is not null then
    if not v_office and exists (select 1 from public.course_registration r join public.programme_course x on x.id = r.programme_course_id
         where x.elective_group = pc.elective_group and x.programme_id = pc.programme_id and r.semester_id = p_semester and r.student_id = p_student
           and r.programme_course_id <> p_pc and r.status = 'approved') then
      raise exception 'Your choice in this group is already approved. Ask the office to change it.';
    end if;
    update public.course_registration r set status = 'dropped'
      from public.programme_course x where x.id = r.programme_course_id and x.elective_group = pc.elective_group and x.programme_id = pc.programme_id
       and r.semester_id = p_semester and r.student_id = p_student and r.programme_course_id <> p_pc and r.status not in ('dropped', 'withdrawn');
  end if;
  select max_credits_per_semester into v_max from public.programme where id = pc.programme_id;
  if v_max is not null and position('credit' in v_ovr) = 0 then
    select coalesce(sum(c.credits), 0) into v_credits from public.course_registration r join public.programme_course x on x.id = r.programme_course_id join public.course c on c.id = x.course_id
     where r.semester_id = p_semester and r.student_id = p_student and r.status not in ('dropped', 'withdrawn') and r.programme_course_id <> p_pc;
    select credits into v_new from public.course where id = pc.course_id;
    if v_credits + v_new > v_max then raise exception 'This takes the semester over % credits', v_max; end if;
  end if;
  -- the office adding to an approved slip: approved with it. A choice made here is never an allotment.
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status, allotted)
  values (v_school, p_semester, p_student, p_pc, case when v_reg = 'approved' then 'approved' else 'registered' end, false)
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status, allotted = false where public.course_registration.status = 'dropped';
  -- NEW: registered directly: the student no longer waits for it
  update public.course_waitlist set status = 'promoted', decided_at = now(), note = coalesce(note, 'Registered directly')
   where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and status = 'waiting';
  if v_clash is not null then return 'registered; clashes with ' || v_clash; end if;
  return 'registered';
end $$;
revoke all on function public.register_course(bigint, bigint, bigint) from public, anon;
grant execute on function public.register_course(bigint, bigint, bigint) to authenticated;

-- drop (live 0221 definition; NEW: the add/drop opening date)
create or replace function public.drop_course(p_semester bigint, p_student bigint, p_pc bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.semester; v_office boolean := coalesce(app.is_office(), false); v_r public.course_registration; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if not v_office then
    if exists (select 1 from public.programme_course where id = p_pc and elective_group is null) then raise exception 'Core courses cannot be dropped'; end if;
    if exists (select 1 from public.course_registration where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and status = 'approved') then
      raise exception 'This choice is approved. Ask the office to change it.';
    end if;
    if s.elective_mode = 'preference' and exists (select 1 from public.programme_course where id = p_pc and elective_group is not null) then
      raise exception 'Electives this semester are allotted: ask the office to change yours';
    end if;
    if s.add_drop_until is not null and v_today > s.add_drop_until then raise exception 'Add and drop closed on %', to_char(s.add_drop_until, 'DD/MM/YYYY'); end if;
    if s.add_drop_opens is not null and v_today < s.add_drop_opens and s.registration_closes is not null and v_today > s.registration_closes then
      raise exception 'Add and drop opens on %', to_char(s.add_drop_opens, 'DD/MM/YYYY');
    end if;
  end if;
  update public.course_registration set status = 'dropped'
   where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and school_id = public.current_school_id() and status not in ('withdrawn', 'dropped')
  returning * into v_r;
  -- a course taken again: its unpaid fee goes with it
  if v_r.id is not null and v_r.is_repeat and v_r.invoice_id is not null then
    update public.fee_invoice set status = 'cancelled' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
  end if;
end $$;

-- ---------- waiting list ----------
-- the first waiting students get the seats free in a course (all its programme pools), under the registration locks
create or replace function app.promote_waitlist(p_semester bigint, p_course bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_shared int; w record; n int := 0; pc public.programme_course; st record; v_reg text; v_max numeric; v_cr numeric; v_new numeric; v_code text;
begin
  if not exists (select 1 from public.course_waitlist q join public.programme_course y on y.id = q.programme_course_id
                 where q.semester_id = p_semester and y.course_id = p_course and q.status = 'waiting') then return 0; end if;
  select shared_seat_limit, code, credits into v_shared, v_code, v_new from public.course where id = p_course;
  perform pg_advisory_xact_lock(hashtextextended('course_shared:' || p_semester || ':' || p_course, 0));
  for w in select q.* from public.course_waitlist q join public.programme_course y on y.id = q.programme_course_id
           where q.semester_id = p_semester and y.course_id = p_course and q.status = 'waiting' order by q.sort_key, q.id loop
    select * into pc from public.programme_course where id = w.programme_course_id;
    perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || pc.id, 0));
    exit when v_shared is not null and app.shared_seats_used(p_semester, p_course) >= v_shared;
    continue when pc.seat_limit is not null and app.seats_used(p_semester, pc.id) >= pc.seat_limit;
    if exists (select 1 from public.course_registration r where r.semester_id = p_semester and r.student_id = w.student_id and r.programme_course_id = pc.id and app.takes_seat(r)) then
      update public.course_waitlist set status = 'promoted', decided_at = now() where id = w.id; continue;
    end if;
    -- (not student_semester: that needs a signed-in caller, and a seat may free from a system job)
    select c.programme_id, (2 * c.year_no - case when sm.kind = 'odd' then 1 else 0 end)::int semester_no into st
      from public.semester sm join public.student_enrollment e on e.student_id = w.student_id and e.academic_year_id = sm.academic_year_id and e.status = 'active'
      join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
     where sm.id = p_semester and c.programme_id is not null and c.year_no is not null limit 1;
    if st.programme_id is distinct from pc.programme_id or st.semester_no is distinct from pc.semester_no then
      update public.course_waitlist set status = 'lapsed', decided_at = now(), note = 'No longer in this programme and semester' where id = w.id; continue;
    end if;
    select max_credits_per_semester into v_max from public.programme where id = pc.programme_id;
    if v_max is not null then
      select coalesce(sum(c.credits), 0) into v_cr from public.course_registration r join public.programme_course x on x.id = r.programme_course_id join public.course c on c.id = x.course_id
       where r.semester_id = p_semester and r.student_id = w.student_id and app.takes_seat(r)
         and not (pc.elective_group is not null and x.elective_group = pc.elective_group and x.programme_id = pc.programme_id);
      if v_cr + v_new > v_max then
        update public.course_waitlist set status = 'lapsed', decided_at = now(), note = 'Over the credit limit when a seat freed' where id = w.id; continue;
      end if;
    end if;
    -- the student's other choice in the same group gives way (its seat then goes to its own queue)
    if pc.elective_group is not null then
      update public.course_registration r set status = 'dropped', drop_reason = left('Moved to ' || v_code || ' from the waiting list', 200)
        from public.programme_course x where x.id = r.programme_course_id and x.elective_group = pc.elective_group and x.programme_id = pc.programme_id
         and r.semester_id = p_semester and r.student_id = w.student_id and r.programme_course_id <> pc.id and r.status not in ('dropped', 'withdrawn');
    end if;
    select status into v_reg from public.semester_registration where semester_id = p_semester and student_id = w.student_id;
    insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status, allotted)
    values (pc.school_id, p_semester, w.student_id, pc.id, case when v_reg = 'approved' then 'approved' else 'registered' end, false)
    on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status, allotted = false, drop_reason = null
      where public.course_registration.status = 'dropped';
    update public.course_waitlist set status = 'promoted', decided_at = now() where id = w.id;
    perform public.notify_safe(pc.school_id, 'announcement', 'cbcs-wl:' || w.id, null, null, w.student_id, '{}'::jsonb,
      'You got a seat in ' || v_code, 'A seat freed and you were registered from the waiting list.', '/dashboard/courses');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.promote_waitlist(bigint, bigint) from public, anon, authenticated;

-- pay to confirm: the bill for an elective registration (none for core courses or courses taken again)
create or replace function app.cbcs_bill(p_reg bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.course_registration; sc public.school; pc public.programme_course; c public.course; v_fee numeric; v_inv bigint; v_year bigint;
begin
  select * into r from public.course_registration where id = p_reg;
  if r.id is null or r.is_repeat or r.pay_state = 'confirmed' or r.status not in ('registered', 'approved') then return; end if;
  select * into sc from public.school where id = r.school_id;
  if not sc.cbcs_pay_to_confirm then return; end if;
  select * into pc from public.programme_course where id = r.programme_course_id;
  if pc.elective_group is null then return; end if;
  if r.invoice_id is not null and exists (select 1 from public.fee_invoice i where i.id = r.invoice_id and i.status <> 'cancelled') then return; end if;
  select * into c from public.course where id = pc.course_id;
  v_fee := coalesce(pc.course_fee, c.credits * sc.cbcs_fee_per_credit);
  if v_fee is null or v_fee <= 0 then return; end if;
  select academic_year_id into v_year from public.semester where id = r.semester_id;
  insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
  values (r.school_id, r.student_id, (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = v_year order by (e.status = 'active') desc limit 1), v_year, left('Course registration: ' || c.code || ' ' || c.name, 80), v_fee,
          (now() at time zone 'Asia/Kolkata')::date + sc.cbcs_pay_days, 'due')
  returning id into v_inv;
  update public.course_registration set pay_state = 'provisional', invoice_id = v_inv, confirmed_at = null where id = r.id;
end $$;
revoke all on function app.cbcs_bill(bigint) from public, anon, authenticated;

-- after a registration changes: bill a new elective; a freed seat moves the waiting list; a dropped provisional
-- registration cancels its unpaid bill
create or replace function public.cbcs_registration_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_course bigint;
begin
  if tg_op = 'DELETE' then
    if old.status not in ('dropped', 'withdrawn') then
      select course_id into v_course from public.programme_course where id = old.programme_course_id;
      perform app.promote_waitlist(old.semester_id, v_course);
    end if;
    return null;
  end if;
  if new.status in ('registered', 'approved') and (tg_op = 'INSERT' or old.status in ('dropped', 'withdrawn')) and not new.is_repeat
     and exists (select 1 from public.school sc where sc.id = new.school_id and sc.cbcs_pay_to_confirm) then
    perform app.cbcs_bill(new.id);
  end if;
  if tg_op = 'UPDATE' and old.status not in ('dropped', 'withdrawn') and new.status in ('dropped', 'withdrawn') then
    if new.pay_state = 'provisional' and new.invoice_id is not null then
      update public.fee_invoice set status = 'cancelled' where id = new.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
      update public.course_registration set pay_state = null where id = new.id;
    end if;
    select course_id into v_course from public.programme_course where id = new.programme_course_id;
    perform app.promote_waitlist(new.semester_id, v_course);
  end if;
  return null;
end $$;
drop trigger if exists trg_cbcs_registration_after on public.course_registration;
create trigger trg_cbcs_registration_after after insert or update of status or delete on public.course_registration
  for each row execute function public.cbcs_registration_after();

-- a higher (or removed) seat limit lets waiting students in
create or replace function public.cbcs_limit_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_sem bigint; v_course bigint;
begin
  if tg_table_name = 'programme_course' then
    if new.seat_limit is not null and old.seat_limit is not null and new.seat_limit <= old.seat_limit then return null; end if;
    v_course := new.course_id;
  else
    if new.shared_seat_limit is not null and old.shared_seat_limit is not null and new.shared_seat_limit <= old.shared_seat_limit then return null; end if;
    v_course := new.id;
  end if;
  for v_sem in select id from public.semester where school_id = new.school_id and is_current loop
    perform app.promote_waitlist(v_sem, v_course);
  end loop;
  return null;
end $$;
drop trigger if exists trg_cbcs_limit_after on public.programme_course;
create trigger trg_cbcs_limit_after after update of seat_limit on public.programme_course for each row
  when (old.seat_limit is distinct from new.seat_limit) execute function public.cbcs_limit_after();
drop trigger if exists trg_cbcs_limit_after on public.course;
create trigger trg_cbcs_limit_after after update of shared_seat_limit on public.course for each row
  when (old.shared_seat_limit is distinct from new.shared_seat_limit) execute function public.cbcs_limit_after();

-- payment confirms a provisional registration
create or replace function public.cbcs_invoice_paid() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in update public.course_registration set pay_state = 'confirmed', confirmed_at = now()
            where invoice_id = new.id and pay_state = 'provisional' returning id, student_id, school_id loop
    perform public.notify_safe(r.school_id, 'announcement', 'cbcs-paid:' || r.id, null, null, r.student_id, '{}'::jsonb,
      'Course registration confirmed', 'Your fee is paid and your course registration is confirmed.', '/dashboard/courses');
  end loop;
  return null;
end $$;
drop trigger if exists trg_cbcs_invoice_paid on public.fee_invoice;
create trigger trg_cbcs_invoice_paid after update of status on public.fee_invoice for each row
  when (new.status = 'paid' and old.status is distinct from 'paid') execute function public.cbcs_invoice_paid();

-- a student (or the office for them) joins the queue of a full course with a seat limit
create or replace function public.join_waitlist(p_semester bigint, p_student bigint, p_pc bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_office boolean := coalesce(app.is_office(), false); s public.semester; pc public.programme_course; st record;
  v_shared int; v_full boolean := false; v_reg text; v_miss text; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_pos int;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'Waiting lists are for the current semester'; end if;
  if not v_office and coalesce(s.add_drop_until, s.registration_closes) is not null and v_today > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Course choices closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
  end if;
  select status into v_reg from public.semester_registration where semester_id = p_semester and student_id = p_student;
  if not v_office and v_reg in ('open', 'held') then raise exception 'Register for the semester first'; end if;
  if not v_office and v_reg = 'approved' then raise exception 'Your registration is approved. Ask the office to change your courses.'; end if;
  select * into st from public.student_semester(p_student, p_semester);
  select * into pc from public.programme_course where id = p_pc and school_id = v_school;
  if pc.id is null or st.programme_id is distinct from pc.programme_id or st.semester_no <> pc.semester_no then raise exception 'This course is not in the student''s semester'; end if;
  if pc.elective_group is not null and s.elective_mode = 'preference' then raise exception 'Electives this semester are allotted from rankings'; end if;
  select shared_seat_limit into v_shared from public.course where id = pc.course_id;
  if pc.seat_limit is null and v_shared is null then raise exception 'This course has no seat limit: register directly'; end if;
  v_miss := app.prereq_missing(p_student, pc.course_id);
  if v_miss is not null and not v_office then raise exception 'This course needs % first', v_miss; end if;
  if exists (select 1 from public.course_registration r where r.semester_id = p_semester and r.student_id = p_student and r.programme_course_id = p_pc and app.takes_seat(r)) then
    raise exception 'Already registered for this course';
  end if;
  if v_shared is not null then
    perform pg_advisory_xact_lock(hashtextextended('course_shared:' || p_semester || ':' || pc.course_id, 0));
    v_full := app.shared_seats_used(p_semester, pc.course_id) >= v_shared;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || p_pc, 0));
  v_full := v_full or (pc.seat_limit is not null and app.seats_used(p_semester, p_pc) >= pc.seat_limit);
  if not v_full then raise exception 'Seats are free: register directly'; end if;
  if (select count(*) from public.course_waitlist where semester_id = p_semester and student_id = p_student and status = 'waiting') >= 5 then
    raise exception 'You can wait for at most 5 courses at a time';
  end if;
  insert into public.course_waitlist (school_id, semester_id, student_id, programme_course_id, sort_key)
  values (v_school, p_semester, p_student, p_pc, extract(epoch from clock_timestamp()))
  on conflict (semester_id, student_id, programme_course_id) where status = 'waiting' do nothing;
  select count(*)::int into v_pos from public.course_waitlist q
   where q.semester_id = p_semester and q.programme_course_id = p_pc and q.status = 'waiting'
     and (q.sort_key, q.id) <= (select x.sort_key, x.id from public.course_waitlist x where x.semester_id = p_semester and x.programme_course_id = p_pc and x.student_id = p_student and x.status = 'waiting');
  return v_pos;
end $$;
revoke all on function public.join_waitlist(bigint, bigint, bigint) from public, anon;
grant execute on function public.join_waitlist(bigint, bigint, bigint) to authenticated;

create or replace function public.leave_waitlist(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.course_waitlist;
begin
  select * into w from public.course_waitlist where id = p_id and school_id = public.current_school_id();
  if w.id is null or not (app.owns_student(w.student_id) or coalesce(app.is_office(), false)) then raise exception 'Not allowed'; end if;
  update public.course_waitlist set status = 'left', decided_at = now() where id = p_id and status = 'waiting';
end $$;
revoke all on function public.leave_waitlist(bigint) from public, anon;
grant execute on function public.leave_waitlist(bigint) to authenticated;

-- the student's waiting lists with their place in each queue
create or replace function public.my_waitlist(p_semester bigint, p_student bigint)
returns table (id bigint, programme_course_id bigint, code text, name text, place int, waiting int, status text, note text)
language sql stable security definer set search_path = '' as $$
  select q.id, q.programme_course_id, c.code, c.name,
    case when q.status = 'waiting' then (select count(*)::int from public.course_waitlist x where x.semester_id = q.semester_id and x.programme_course_id = q.programme_course_id
                                          and x.status = 'waiting' and (x.sort_key, x.id) <= (q.sort_key, q.id)) end,
    (select count(*)::int from public.course_waitlist x where x.semester_id = q.semester_id and x.programme_course_id = q.programme_course_id and x.status = 'waiting'),
    q.status, q.note
  from public.course_waitlist q join public.programme_course pc on pc.id = q.programme_course_id join public.course c on c.id = pc.course_id
  where q.semester_id = p_semester and q.student_id = p_student and q.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.cbcs_staff())
  order by q.status = 'waiting' desc, q.created_at desc
  limit 50;
$$;
revoke all on function public.my_waitlist(bigint, bigint) from public, anon;
grant execute on function public.my_waitlist(bigint, bigint) to authenticated;

-- the office's view of every queue
create or replace function public.waitlist_board(p_semester bigint)
returns table (id bigint, student_id bigint, student_name text, admission_no text, programme text, programme_course_id bigint, code text, name text,
               place int, seat_limit int, used int, shared_limit int, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select q.id, q.student_id, st.full_name, st.admission_no, g.code, q.programme_course_id, c.code, c.name,
    (row_number() over (partition by q.programme_course_id order by q.sort_key, q.id))::int,
    pc.seat_limit, app.seats_used(p_semester, pc.id), c.shared_seat_limit, q.created_at
  from public.course_waitlist q join public.programme_course pc on pc.id = q.programme_course_id join public.course c on c.id = pc.course_id
  join public.programme g on g.id = pc.programme_id join public.student st on st.id = q.student_id
  where q.semester_id = p_semester and q.status = 'waiting' and q.school_id = public.current_school_id() and app.cbcs_staff()
  order by c.code, g.code, q.sort_key, q.id
  limit 2000;
$$;
revoke all on function public.waitlist_board(bigint) from public, anon;
grant execute on function public.waitlist_board(bigint) to authenticated;

create or replace function app.log_override(p_semester bigint, p_student bigint, p_pc bigint, p_kind text, p_reason text, p_label text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.registration_override (school_id, semester_id, student_id, programme_course_id, kind, label, reason, by_staff)
  values (public.current_school_id(), p_semester, p_student, p_pc, p_kind, left(p_label, 200), p_reason, app.my_staff_id());
$$;
revoke all on function app.log_override(bigint, bigint, bigint, text, text, text) from public, anon, authenticated;

-- move a waiting student to a place in the queue (1 = first), with a reason
create or replace function public.move_waitlist_entry(p_id bigint, p_place int, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.course_waitlist; v_reason text := app.cbcs_reason(p_reason);
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department changes a waiting list'; end if;
  select * into w from public.course_waitlist where id = p_id and school_id = public.current_school_id() and status = 'waiting';
  if w.id is null then raise exception 'Not on a waiting list'; end if;
  if p_place is null or p_place < 1 then raise exception 'Give the new place (1 is first)'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_seat:' || w.semester_id || ':' || w.programme_course_id, 0));
  with ordered as (select q.id, row_number() over (order by q.sort_key, q.id) rn from public.course_waitlist q
                   where q.semester_id = w.semester_id and q.programme_course_id = w.programme_course_id and q.status = 'waiting' and q.id <> p_id),
  placed as (select o.id, case when o.rn >= p_place then o.rn + 1 else o.rn end k from ordered o
             union all select p_id, least(p_place, (select count(*) + 1 from ordered)))
  update public.course_waitlist q set sort_key = placed.k from placed where q.id = placed.id;
  perform app.log_override(w.semester_id, w.student_id, w.programme_course_id, 'waitlist_move', v_reason, 'Moved to place ' || p_place);
end $$;
revoke all on function public.move_waitlist_entry(bigint, int, text) from public, anon;
grant execute on function public.move_waitlist_entry(bigint, int, text) to authenticated;

create or replace function public.remove_waitlist_entry(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.course_waitlist; v_reason text := app.cbcs_reason(p_reason);
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department changes a waiting list'; end if;
  update public.course_waitlist set status = 'removed', decided_at = now(), note = left(v_reason, 200)
   where id = p_id and school_id = public.current_school_id() and status = 'waiting' returning * into w;
  if w.id is null then raise exception 'Not on a waiting list'; end if;
  perform app.log_override(w.semester_id, w.student_id, w.programme_course_id, 'waitlist_remove', v_reason);
end $$;
revoke all on function public.remove_waitlist_entry(bigint, text) from public, anon;
grant execute on function public.remove_waitlist_entry(bigint, text) to authenticated;

-- the office registers a student with overrides (each recorded with the reason): prerequisite, seat (over the
-- limit), clash, window, credit (over the semester maximum)
create or replace function public.register_course_override(p_semester bigint, p_student bigint, p_pc bigint, p_reason text, p_kinds text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare v_reason text := app.cbcs_reason(p_reason); v_kinds text[] := coalesce(p_kinds, '{}'); pc public.programme_course; v_miss text; v_res text; k text; v_code text;
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department overrides registration rules'; end if;
  if exists (select 1 from unnest(v_kinds) x where x not in ('prerequisite', 'seat', 'clash', 'window', 'credit')) then raise exception 'Unknown override'; end if;
  select * into pc from public.programme_course where id = p_pc and school_id = public.current_school_id();
  if pc.id is null then raise exception 'Unknown course'; end if;
  if not exists (select 1 from public.student where id = p_student and school_id = public.current_school_id()) then raise exception 'Unknown student'; end if;
  select code into v_code from public.course where id = pc.course_id;
  v_miss := app.prereq_missing(p_student, pc.course_id);
  if v_miss is not null and 'prerequisite' = any(v_kinds) then
    insert into public.prerequisite_waiver (student_id, course_id, reason, waived_by)
    select p_student, p.needs_course_id, left(v_reason, 200), app.my_staff_id() from public.course_prerequisite p join public.course c on c.id = p.needs_course_id
    where p.course_id = pc.course_id and position(c.code in v_miss) > 0
    on conflict (student_id, course_id) do nothing;
  end if;
  perform set_config('cbcs.override', 'office,' || array_to_string(v_kinds, ','), true);
  begin
    v_res := public.register_course(p_semester, p_student, p_pc);
  exception when others then
    perform set_config('cbcs.override', '', true);
    raise;
  end;
  perform set_config('cbcs.override', '', true);
  foreach k in array v_kinds loop
    perform app.log_override(p_semester, p_student, p_pc, k, v_reason, v_code);
  end loop;
  if cardinality(v_kinds) = 0 then perform app.log_override(p_semester, p_student, p_pc, 'window', v_reason, v_code || ' registered by the office'); end if;
  return v_res;
end $$;
revoke all on function public.register_course_override(bigint, bigint, bigint, text, text[]) from public, anon;
grant execute on function public.register_course_override(bigint, bigint, bigint, text, text[]) to authenticated;

-- register a waiting student now, over the limit if need be
create or replace function public.promote_waitlist_entry(p_id bigint, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare w public.course_waitlist; v_res text;
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department changes a waiting list'; end if;
  select * into w from public.course_waitlist where id = p_id and school_id = public.current_school_id() and status = 'waiting';
  if w.id is null then raise exception 'Not on a waiting list'; end if;
  v_res := public.register_course_override(w.semester_id, w.student_id, w.programme_course_id, p_reason, array['seat', 'clash', 'window']);
  update public.course_waitlist set status = 'promoted', decided_at = now(), note = 'Registered by the office' where id = p_id;
  perform app.log_override(w.semester_id, w.student_id, w.programme_course_id, 'waitlist_promote', app.cbcs_reason(p_reason));
  return v_res;
end $$;
revoke all on function public.promote_waitlist_entry(bigint, text) from public, anon;
grant execute on function public.promote_waitlist_entry(bigint, text) to authenticated;

-- ---------- pay to confirm ----------
-- seats whose bill passed its due date with nothing paid are released (the waiting list moves)
create or replace function public.release_unpaid_registrations(p_semester bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department releases seats'; end if;
  with u as (update public.course_registration r set status = 'dropped', drop_reason = left('Fee not paid by ' || to_char(i.due_date, 'DD/MM/YYYY'), 200)
             from public.fee_invoice i
             where i.id = r.invoice_id and r.pay_state = 'provisional' and i.status = 'due' and coalesce(i.paid_amount, 0) = 0
               and i.due_date < (now() at time zone 'Asia/Kolkata')::date and r.semester_id = p_semester and r.school_id = public.current_school_id()
               and r.status in ('registered', 'approved')
             returning 1)
  select count(*)::int into n from u;
  return n;
end $$;
revoke all on function public.release_unpaid_registrations(bigint) from public, anon;
grant execute on function public.release_unpaid_registrations(bigint) to authenticated;

-- the student's provisional registrations with their bills
create or replace function public.my_course_payments(p_semester bigint, p_student bigint)
returns table (programme_course_id bigint, pay_state text, invoice_id bigint, amount numeric, paid numeric, due_date date, invoice_status text)
language sql stable security definer set search_path = '' as $$
  select r.programme_course_id, r.pay_state, r.invoice_id, i.amount, i.paid_amount, i.due_date, i.status
  from public.course_registration r left join public.fee_invoice i on i.id = r.invoice_id
  where r.semester_id = p_semester and r.student_id = p_student and r.pay_state is not null and r.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.cbcs_staff());
$$;
revoke all on function public.my_course_payments(bigint, bigint) from public, anon;
grant execute on function public.my_course_payments(bigint, bigint) to authenticated;

-- ---------- settings and window ----------
create or replace function public.cbcs_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('clash_mode', sc.cbcs_clash_mode, 'pay_to_confirm', sc.cbcs_pay_to_confirm, 'fee_per_credit', sc.cbcs_fee_per_credit,
    'pay_days', sc.cbcs_pay_days, 'oe_other_dept', sc.cbcs_oe_other_dept, 'can_edit', app.cbcs_staff())
  from public.school sc where sc.id = public.current_school_id() and public.is_higher_ed(sc.id);
$$;
revoke all on function public.cbcs_settings() from public, anon;
grant execute on function public.cbcs_settings() to authenticated;

create or replace function public.set_cbcs_settings(p_clash_mode text, p_pay_to_confirm boolean, p_fee_per_credit numeric, p_pay_days int, p_oe_other_dept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department sets registration rules'; end if;
  if p_clash_mode not in ('off', 'warn', 'block') then raise exception 'Choose off, warn or block for clashes'; end if;
  if p_fee_per_credit is not null and (p_fee_per_credit < 0 or p_fee_per_credit > 1000000) then raise exception 'Check the fee per credit'; end if;
  if p_pay_days is null or p_pay_days < 1 or p_pay_days > 60 then raise exception 'Days to pay are between 1 and 60'; end if;
  update public.school set cbcs_clash_mode = p_clash_mode, cbcs_pay_to_confirm = coalesce(p_pay_to_confirm, false), cbcs_fee_per_credit = p_fee_per_credit,
    cbcs_pay_days = p_pay_days, cbcs_oe_other_dept = coalesce(p_oe_other_dept, false)
  where id = public.current_school_id();
end $$;
revoke all on function public.set_cbcs_settings(text, boolean, numeric, int, boolean) from public, anon;
grant execute on function public.set_cbcs_settings(text, boolean, numeric, int, boolean) to authenticated;

create or replace function public.set_course_fee(p_pc bigint, p_fee numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.cbcs_staff() then raise exception 'Only the office sets course fees'; end if;
  if p_fee is not null and (p_fee < 0 or p_fee > 1000000) then raise exception 'Check the fee'; end if;
  update public.programme_course set course_fee = p_fee where id = p_pc and school_id = public.current_school_id();
  if not found then raise exception 'Unknown course'; end if;
end $$;
revoke all on function public.set_course_fee(bigint, numeric) from public, anon;
grant execute on function public.set_course_fee(bigint, numeric) to authenticated;

-- every change of a semester's registration dates, with the reason when the desk gave one
create or replace function public.semester_window_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_reason text := nullif(current_setting('cbcs.reason', true), '');
begin
  insert into public.semester_window_change (school_id, semester_id, field, old_value, new_value, reason)
  select new.school_id, new.id, f.name, f.o, f.n, left(v_reason, 300)
  from (values ('Registration opens', old.registration_opens::text, new.registration_opens::text),
               ('Registration closes', old.registration_closes::text, new.registration_closes::text),
               ('Late registration until', old.late_until::text, new.late_until::text),
               ('Add and drop opens', old.add_drop_opens::text, new.add_drop_opens::text),
               ('Add and drop closes', old.add_drop_until::text, new.add_drop_until::text),
               ('Withdraw until', old.withdraw_until::text, new.withdraw_until::text)) f(name, o, n)
  where f.o is distinct from f.n;
  return null;
end $$;
drop trigger if exists trg_semester_window_log on public.semester;
create trigger trg_semester_window_log after update of registration_opens, registration_closes, late_until, add_drop_opens, add_drop_until, withdraw_until on public.semester
  for each row execute function public.semester_window_log();

create or replace function public.set_add_drop_window(p_semester bigint, p_opens date, p_closes date, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department sets add and drop'; end if;
  if p_opens is not null and p_closes is not null and p_closes < p_opens then raise exception 'Add and drop closes after it opens'; end if;
  perform set_config('cbcs.reason', coalesce(left(trim(p_reason), 300), ''), true);
  update public.semester set add_drop_opens = p_opens, add_drop_until = p_closes where id = p_semester and school_id = public.current_school_id() and is_current;
  if not found then raise exception 'This is for the current semester'; end if;
  perform set_config('cbcs.reason', '', true);
end $$;
revoke all on function public.set_add_drop_window(bigint, date, date, text) from public, anon;
grant execute on function public.set_add_drop_window(bigint, date, date, text) to authenticated;

-- ---------- open and cross-department electives ----------
-- offer a course as an elective into other programmes' semesters, each programme with its own seats (null = unlimited)
create or replace function public.offer_open_elective(p_course bigint, p_programmes bigint[], p_semester_no int, p_group text, p_seats int default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_cdept bigint; n int; v_group text := nullif(trim(p_group), '');
begin
  if not app.cbcs_staff() then raise exception 'Only the office offers open electives'; end if;
  if v_group is null or char_length(v_group) > 30 then raise exception 'Name the choice group (up to 30 letters), for example Open elective'; end if;
  if p_seats is not null and (p_seats < 1 or p_seats > 5000) then raise exception 'Seats are between 1 and 5000'; end if;
  select department_id into v_cdept from public.course where id = p_course and school_id = v_school;
  if not found then raise exception 'Unknown course'; end if;
  if cardinality(coalesce(p_programmes, '{}')) = 0 then raise exception 'Choose the programmes'; end if;
  if exists (select 1 from unnest(p_programmes) x where not exists (select 1 from public.programme g where g.id = x and g.school_id = v_school and p_semester_no between 1 and g.semesters)) then
    raise exception 'A programme is not at this institution or has no such semester';
  end if;
  if (select cbcs_oe_other_dept from public.school where id = v_school) and v_cdept is not null
     and exists (select 1 from public.programme g where g.id = any(p_programmes) and g.department_id = v_cdept) then
    raise exception 'Open electives go to programmes of other departments only (the rule is on)';
  end if;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit, open_elective)
  select v_school, x, p_course, p_semester_no, v_group, p_seats, true from unnest(p_programmes) x
  on conflict (programme_id, course_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.offer_open_elective(bigint, bigint[], int, text, int) from public, anon;
grant execute on function public.offer_open_elective(bigint, bigint[], int, text, int) to authenticated;

create or replace function public.open_elective_list(p_semester bigint)
returns table (programme_course_id bigint, course_id bigint, code text, name text, department text, programme text, semester_no int, elective_group text, seat_limit int, used int, waiting int, course_fee numeric)
language sql stable security definer set search_path = '' as $$
  select pc.id, c.id, c.code, c.name, d.name, g.code, pc.semester_no::int, pc.elective_group, pc.seat_limit, app.seats_used(p_semester, pc.id),
    (select count(*)::int from public.course_waitlist q where q.semester_id = p_semester and q.programme_course_id = pc.id and q.status = 'waiting'), pc.course_fee
  from public.programme_course pc join public.course c on c.id = pc.course_id join public.programme g on g.id = pc.programme_id left join public.department d on d.id = c.department_id
  where pc.school_id = public.current_school_id() and pc.open_elective and app.cbcs_staff()
  order by c.code, g.code
  limit 1000;
$$;
revoke all on function public.open_elective_list(bigint) from public, anon;
grant execute on function public.open_elective_list(bigint) to authenticated;

-- ---------- credits from SWAYAM / MOOCs ----------
create or replace function public.submit_external_credit(p_student bigint, p_platform text, p_course_name text, p_provider text, p_course_code text,
  p_credits numeric, p_grade text, p_completed_on date, p_file_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_dir text; v_staff boolean := app.cbcs_staff();
begin
  if not (v_staff or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'External credits are for colleges and universities'; end if;
  if not exists (select 1 from public.student where id = p_student and school_id = public.current_school_id()) then raise exception 'Unknown student'; end if;
  if p_platform not in ('SWAYAM', 'NPTEL', 'MOOC', 'Other') then raise exception 'Choose the platform'; end if;
  if char_length(coalesce(trim(p_course_name), '')) < 2 then raise exception 'Give the course name'; end if;
  if p_credits is null or p_credits <= 0 or p_credits > 40 then raise exception 'Credits are between 0.5 and 40'; end if;
  if p_completed_on is null or p_completed_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Give the date the course was completed'; end if;
  if p_file_key is null and not v_staff then raise exception 'Attach the certificate'; end if;
  if p_file_key is not null then
    v_dir := public.tenant_prefix(public.current_school_id()) || '/students/' || p_student || '/credits/';
    if left(p_file_key, length(v_dir)) <> v_dir or substr(p_file_key, length(v_dir) + 1) !~ '^[0-9a-f-]{36}\.(pdf|jpg|png)$' then raise exception 'Upload the certificate first'; end if;
  end if;
  insert into public.external_credit (student_id, platform, course_name, provider, course_code, credits, grade, completed_on, file_key)
  values (p_student, p_platform, left(trim(p_course_name), 200), left(nullif(trim(p_provider), ''), 120), left(nullif(trim(p_course_code), ''), 40), p_credits,
          left(nullif(trim(p_grade), ''), 10), p_completed_on, p_file_key)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_external_credit(bigint, text, text, text, text, numeric, text, date, text) from public, anon;
grant execute on function public.submit_external_credit(bigint, text, text, text, text, numeric, text, date, text) to authenticated;

create or replace function public.decide_external_credit(p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.external_credit;
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department approves credits'; end if;
  if not coalesce(p_approve, false) and char_length(coalesce(trim(p_note), '')) < 3 then raise exception 'Give the reason'; end if;
  update public.external_credit set status = case when p_approve then 'approved' else 'rejected' end, note = left(nullif(trim(p_note), ''), 300),
    decided_by = app.my_staff_id(), decided_at = now()
  where id = p_id and school_id = public.current_school_id() and status = 'pending' returning * into e;
  if e.id is null then raise exception 'Already decided'; end if;
  perform public.notify_safe(e.school_id, 'announcement', 'cbcs-ext:' || e.id, null, null, e.student_id, '{}'::jsonb,
    case when p_approve then 'Credits approved: ' else 'Credits not approved: ' end || left(e.course_name, 60),
    case when p_approve then e.credits || ' credits now count in your total.' else coalesce(e.note, '') end, '/dashboard/courses');
end $$;
revoke all on function public.decide_external_credit(bigint, boolean, text) from public, anon;
grant execute on function public.decide_external_credit(bigint, boolean, text) to authenticated;

create or replace function public.withdraw_external_credit(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.external_credit;
begin
  select * into e from public.external_credit where id = p_id and school_id = public.current_school_id();
  if e.id is null or not (app.owns_student(e.student_id) or app.cbcs_staff()) then raise exception 'Not allowed'; end if;
  if e.status <> 'pending' then raise exception 'Only a pending record can be withdrawn'; end if;
  delete from public.external_credit where id = p_id;
end $$;
revoke all on function public.withdraw_external_credit(bigint) from public, anon;
grant execute on function public.withdraw_external_credit(bigint) to authenticated;

create or replace function public.external_credit_file_key(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select e.file_key from public.external_credit e where e.id = p_id and e.school_id = public.current_school_id()
    and (app.owns_student(e.student_id) or app.cbcs_staff());
$$;
revoke all on function public.external_credit_file_key(bigint) from public, anon;
grant execute on function public.external_credit_file_key(bigint) to authenticated;

-- the student's credit total: earned in the institution plus approved external credits
create or replace function public.student_credit_summary(p_student bigint)
returns table (earned numeric, external numeric, total numeric, cgpa numeric)
language sql stable security definer set search_path = '' as $$
  with st as (select * from public.student_standing(p_student)),
  ex as (select coalesce(sum(e.credits), 0) n from public.external_credit e where e.student_id = p_student and e.status = 'approved' and e.school_id = public.current_school_id())
  select coalesce((select credits_earned from st), 0), ex.n, coalesce((select credits_earned from st), 0) + ex.n, (select cgpa from st)
  from ex
  where app.owns_student(p_student) or public.staff_sees_student(p_student) or app.cbcs_staff();
$$;
revoke all on function public.student_credit_summary(bigint) from public, anon;
grant execute on function public.student_credit_summary(bigint) to authenticated;

create or replace function public.student_external_credits(p_student bigint)
returns table (id bigint, platform text, course_name text, provider text, course_code text, credits numeric, grade text, completed_on date, status text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.platform, e.course_name, e.provider, e.course_code, e.credits, e.grade, e.completed_on, e.status
  from public.external_credit e
  where e.student_id = p_student and e.status = 'approved' and e.school_id = public.current_school_id()
    and (app.owns_student(p_student) or public.staff_sees_student(p_student) or app.cbcs_staff())
  order by e.completed_on;
$$;
revoke all on function public.student_external_credits(bigint) from public, anon;
grant execute on function public.student_external_credits(bigint) to authenticated;

-- the office's list of external credit records
create or replace function public.external_credit_desk(p_status text default 'pending')
returns table (id bigint, student_id bigint, student_name text, admission_no text, platform text, course_name text, provider text, course_code text,
               credits numeric, grade text, completed_on date, has_file boolean, status text, note text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, e.student_id, st.full_name, st.admission_no, e.platform, e.course_name, e.provider, e.course_code, e.credits, e.grade, e.completed_on,
    e.file_key is not null, e.status, e.note, e.created_at
  from public.external_credit e join public.student st on st.id = e.student_id
  where e.school_id = public.current_school_id() and app.cbcs_staff() and (p_status is null or e.status = p_status)
  order by e.created_at desc
  limit 500;
$$;
revoke all on function public.external_credit_desk(text) from public, anon;
grant execute on function public.external_credit_desk(text) to authenticated;

-- credits for the Academic Bank of Credits: published passed results and approved external credits in a period,
-- by APAAR id. The CSV layout is built in the app (a generic layout; see the note on the screen).
create or replace function public.abc_credit_export(p_from date, p_to date)
returns table (apaar_id text, admission_no text, university_reg_no text, student_name text, programme text, course_code text, course_name text,
               credits numeric, grade text, grade_point numeric, earned_on date, source text)
language sql stable security definer set search_path = '' as $$
  select i.apaar_id, st.admission_no, st.university_reg_no, st.full_name, g.code, c.code, c.name, r.credits, r.grade, r.point,
    (r.published_at at time zone 'Asia/Kolkata')::date, 'Institution'
  from public.course_result r join public.student st on st.id = r.student_id join public.course c on c.id = r.course_id
  left join public.student_identity i on i.student_id = st.id
  left join lateral (select pg.code from public.programme_course pc join public.programme pg on pg.id = pc.programme_id where pc.course_id = c.id limit 1) g on true
  where r.school_id = public.current_school_id() and r.passed and r.counts and app.cbcs_staff()
    and (r.published_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  union all
  select i.apaar_id, st.admission_no, st.university_reg_no, st.full_name, null, coalesce(e.course_code, e.platform), e.course_name || ' (' || e.platform || ')', e.credits, e.grade, null,
    e.completed_on, e.platform
  from public.external_credit e join public.student st on st.id = e.student_id left join public.student_identity i on i.student_id = st.id
  where e.school_id = public.current_school_id() and e.status = 'approved' and app.cbcs_staff()
    and (e.decided_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  order by 4, 11
  limit 20000;
$$;
revoke all on function public.abc_credit_export(date, date) from public, anon;
grant execute on function public.abc_credit_export(date, date) to authenticated;

-- the override log for the desk
create or replace function public.registration_override_log(p_semester bigint)
returns table (id bigint, student_name text, admission_no text, course text, kind text, label text, reason text, by_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, st.full_name, st.admission_no, c.code, o.kind, o.label, o.reason, sf.full_name, o.created_at
  from public.registration_override o left join public.student st on st.id = o.student_id
  left join public.programme_course pc on pc.id = o.programme_course_id left join public.course c on c.id = pc.course_id
  left join public.staff sf on sf.id = o.by_staff
  where o.semester_id = p_semester and o.school_id = public.current_school_id() and app.cbcs_staff()
  order by o.created_at desc limit 300;
$$;
revoke all on function public.registration_override_log(bigint) from public, anon;
grant execute on function public.registration_override_log(bigint) to authenticated;

create or replace function public.semester_window_history(p_semester bigint)
returns table (field text, old_value text, new_value text, reason text, changed_by text, changed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select w.field, w.old_value, w.new_value, w.reason, coalesce(p.full_name, 'System'), w.changed_at
  from public.semester_window_change w left join public.profile p on p.id = w.changed_by
  where w.semester_id = p_semester and w.school_id = public.current_school_id() and app.cbcs_staff()
  order by w.changed_at desc limit 100;
$$;
revoke all on function public.semester_window_history(bigint) from public, anon;
grant execute on function public.semester_window_history(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';
