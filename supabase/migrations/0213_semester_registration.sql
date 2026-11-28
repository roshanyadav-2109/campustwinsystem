-- Semester registration (colleges and universities): the office or the examinations department opens it for the
-- semester (dates: opens, closes, a late window with a fine); each student (or a parent) registers: blocked while fees
-- are overdue (unless relaxed), a library book is overdue or the office holds them, and told why; registering adds the
-- semester's core courses; electives are then chosen as before. The class teacher (advisor), the Head of Department /
-- Dean / coordinator of the area, or the office approves the student's whole slip (semester and courses together).
-- A board per section shows who has not registered, who is held and why, credits, and approvals.
-- Also after review: adds allowed until the add/drop date (not only the first closing date); core registration only
-- for the current semester.
begin;

alter table public.semester
  add column if not exists registration_opens date,
  add column if not exists late_until date,
  add column if not exists late_fine numeric(10,2) check (late_fine is null or late_fine >= 0);

create table if not exists public.semester_registration (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id  bigint not null references public.semester(id) on delete cascade,
  student_id   bigint not null references public.student(id) on delete cascade,
  programme_id bigint references public.programme(id) on delete set null,
  semester_no  int,
  section_id   bigint references public.section(id) on delete set null,
  status       text not null default 'open' check (status in ('open', 'held', 'registered', 'approved')),
  holds        text[] not null default '{}',
  office_hold  text check (office_hold is null or char_length(office_hold) <= 300),
  late         boolean not null default false,
  late_fine    numeric(10,2),
  registered_at timestamptz,
  registered_by uuid,
  approved_by  bigint references public.staff(id) on delete set null,
  approved_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (semester_id, student_id)
);
create index if not exists idx_semreg_section on public.semester_registration (semester_id, section_id);
create index if not exists idx_fk_semreg_student on public.semester_registration (student_id);
create index if not exists idx_fk_semreg_approved_by on public.semester_registration (approved_by) where approved_by is not null;
alter table public.semester_registration enable row level security;
revoke all on public.semester_registration from anon, authenticated;
grant all on public.semester_registration to service_role;

-- who runs registration (opens it, holds students): the office or the examinations department
create or replace function app.runs_registration() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false);
$$;
-- who approves a student's slip: the office, the class teacher of their section, the HoD/Dean/coordinator of the area
create or replace function app.approves_registration(p_section bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)
    or coalesce(app.ct_of_section(p_section, app.current_year_id()), false)
    or coalesce(p_section in (select app.my_scope_sections()), false);
$$;
revoke all on function app.runs_registration(), app.approves_registration(bigint) from public, anon;
grant execute on function app.runs_registration(), app.approves_registration(bigint) to authenticated;

-- open registration for the current semester: every active student of a programme gets a row (set-based)
create or replace function public.open_semester_registration(p_semester bigint, p_opens date, p_closes date, p_late_until date, p_late_fine numeric) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.semester; n int;
begin
  if not app.runs_registration() then raise exception 'Registration is opened by the office or the examinations department'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null or not s.is_current then raise exception 'Registration is for the current semester'; end if;
  if not public.is_higher_ed(s.school_id) then raise exception 'For colleges and universities'; end if;
  if p_closes is null or (p_opens is not null and p_closes < p_opens) then raise exception 'Give the closing date (after the opening date)'; end if;
  if p_late_until is not null and p_late_until < p_closes then raise exception 'The late window ends after the closing date'; end if;
  update public.semester set registration_opens = p_opens, registration_closes = p_closes, late_until = p_late_until, late_fine = case when p_late_until is null then null else p_late_fine end,
    add_drop_until = greatest(coalesce(add_drop_until, p_closes), coalesce(p_late_until, p_closes)) where id = s.id;
  insert into public.semester_registration (school_id, semester_id, student_id, programme_id, semester_no, section_id)
  select s.school_id, s.id, e.student_id, c.programme_id, (2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end)::int, e.section_id
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.academic_year_id = s.academic_year_id and e.status = 'active' and sec.school_id = s.school_id and c.programme_id is not null and c.year_no is not null
  on conflict (semester_id, student_id) do update set section_id = excluded.section_id, programme_id = excluded.programme_id, semester_no = excluded.semester_no;
  get diagnostics n = row_count;
  return n;
end $$;

-- what stops a student registering now
create or replace function public.semester_reg_blockers(p_student bigint, p_semester bigint) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    (select 'Office hold: ' || r.office_hold from public.semester_registration r where r.semester_id = p_semester and r.student_id = p_student and r.office_hold is not null),
    case when public.overdue_fees(p_student, (now() at time zone 'Asia/Kolkata')::date) > 0 and not public.fee_relaxed(p_student, (now() at time zone 'Asia/Kolkata')::date)
         then 'Fees overdue: Rs ' || to_char(public.overdue_fees(p_student, (now() at time zone 'Asia/Kolkata')::date), 'FM99,99,99,990.00') || ' (pay, or ask the office for an extension)' end,
    (select 'Library: ' || count(*) || ' book' || case when count(*) > 1 then 's' else '' end || ' overdue' from public.library_issue i
      where i.student_id = p_student and i.returned_on is null and i.due_on < (now() at time zone 'Asia/Kolkata')::date having count(*) > 0)
  ], null)
  where app.owns_student(p_student) or app.my_staff_id() is not null;
$$;

-- the student registers for the semester (or the office for them)
create or replace function public.register_for_semester(p_student bigint, p_semester bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.semester; r public.semester_registration; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_office boolean := app.runs_registration();
  v_block text[]; v_late boolean := false; n int;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null or not s.is_current then raise exception 'Registration is for the current semester'; end if;
  select * into r from public.semester_registration where semester_id = s.id and student_id = p_student for update;
  if r.id is null then raise exception 'Registration for this semester has not opened'; end if;
  if r.status in ('registered', 'approved') then return jsonb_build_object('status', r.status); end if;
  if not v_office then
    if s.registration_opens is not null and v_today < s.registration_opens then raise exception 'Registration opens on %', to_char(s.registration_opens, 'DD/MM/YYYY'); end if;
    if s.registration_closes is not null and v_today > s.registration_closes then
      if s.late_until is null or v_today > s.late_until then raise exception 'Registration closed on %. Ask the office.', to_char(coalesce(s.late_until, s.registration_closes), 'DD/MM/YYYY'); end if;
      v_late := true;
    end if;
  end if;
  v_block := public.semester_reg_blockers(p_student, s.id);
  -- the office may register a student past fees or library (not past its own hold, which it releases first)
  if cardinality(v_block) > 0 and (not v_office or r.office_hold is not null) then
    update public.semester_registration set status = 'held', holds = v_block where id = r.id;
    return jsonb_build_object('status', 'held', 'holds', v_block);
  end if;
  update public.semester_registration set status = 'registered', holds = '{}', late = v_late, late_fine = case when v_late then s.late_fine end,
    registered_at = now(), registered_by = (select auth.uid()) where id = r.id;
  -- the semester's core courses
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id)
  select s.school_id, s.id, p_student, pc.id from public.programme_course pc
  where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is null
  on conflict (semester_id, student_id, programme_course_id) do update set status = 'registered' where public.course_registration.status = 'dropped';
  get diagnostics n = row_count;
  return jsonb_build_object('status', 'registered', 'late', v_late, 'late_fine', case when v_late then s.late_fine end, 'core_courses', n);
end $$;

-- the office holds or releases a student
create or replace function public.set_registration_hold(p_semester bigint, p_student bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.runs_registration() then raise exception 'Holds are set by the office or the examinations department'; end if;
  update public.semester_registration set office_hold = nullif(left(btrim(coalesce(p_reason, '')), 300), ''),
    status = case when nullif(btrim(coalesce(p_reason, '')), '') is not null and status = 'open' then 'held' when nullif(btrim(coalesce(p_reason, '')), '') is null and status = 'held' then 'open' else status end
  where semester_id = p_semester and student_id = p_student and school_id = public.current_school_id();
  if not found then raise exception 'Registration for this semester has not opened'; end if;
end $$;

-- approving whole slips: the semester registration and the student's courses
create or replace function public.approve_semester_registrations(p_semester bigint, p_students bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with ok as (
    update public.semester_registration r set status = 'approved', approved_by = app.my_staff_id(), approved_at = now()
    where r.semester_id = p_semester and r.student_id = any(p_students) and r.status = 'registered' and r.school_id = public.current_school_id()
      and app.approves_registration(r.section_id)
    returning r.student_id),
  cr as (update public.course_registration c set status = 'approved' from ok where c.semester_id = p_semester and c.student_id = ok.student_id and c.status = 'registered' returning 1)
  select count(*) into n from ok;
  return n;
end $$;

-- the board: every student of a section (or of the area) with status, holds, credits and electives still to choose
create or replace function public.semester_registration_board(p_semester bigint, p_section bigint default null)
returns table (student_id bigint, student_name text, admission_no text, roll_no int, section_id bigint, section text, status text, holds text[], office_hold text, late boolean,
               credits numeric, courses int, groups_open int, registered_at timestamptz, approved_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.student_id, st.full_name, st.admission_no, e.roll_no::int, r.section_id, c.name || '-' || sec.name, r.status, r.holds, r.office_hold, r.late,
    (select coalesce(sum(co.credits), 0) from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id join public.course co on co.id = pc.course_id
      where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped'),
    (select count(*)::int from public.course_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped'),
    (select count(distinct pc.elective_group)::int from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
       and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                       where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped' and y.elective_group = pc.elective_group and y.programme_id = pc.programme_id)),
    r.registered_at, r.approved_at
  from public.semester_registration r join public.student st on st.id = r.student_id
  left join public.section sec on sec.id = r.section_id left join public.class c on c.id = sec.class_id
  left join public.student_enrollment e on e.student_id = r.student_id and e.section_id = r.section_id and e.status = 'active'
  where r.semester_id = p_semester and r.school_id = public.current_school_id() and (p_section is null or r.section_id = p_section)
    and (app.runs_registration() or app.approves_registration(r.section_id))
  order by 6, e.roll_no nulls last, st.full_name
  limit 5000;
$$;

-- the student's own registration (with what blocks it now)
create or replace function public.my_semester_registration(p_student bigint, p_semester bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', r.status, 'holds', r.holds, 'late', r.late, 'late_fine', r.late_fine, 'registered_at', r.registered_at, 'approved_at', r.approved_at,
    'semester_no', r.semester_no, 'opens', s.registration_opens, 'closes', s.registration_closes, 'late_until', s.late_until, 'fine', s.late_fine, 'add_drop_until', s.add_drop_until,
    'blockers', case when r.status in ('open', 'held') then public.semester_reg_blockers(p_student, p_semester) end,
    'approved_by', (select full_name from public.staff where id = r.approved_by))
  from public.semester_registration r join public.semester s on s.id = r.semester_id
  where r.semester_id = p_semester and r.student_id = p_student and (app.owns_student(p_student) or app.runs_registration() or app.approves_registration(r.section_id));
$$;

-- choosing courses waits for the semester registration (when the institution uses it); adds until the add/drop date
create or replace function public.register_course(p_semester bigint, p_student bigint, p_pc bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); pc public.programme_course; st record; v_used int; v_credits numeric; v_max numeric; v_new numeric; s public.semester; v_office boolean := coalesce(app.is_office(), false);
  v_reg text;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'Registration is only for the current semester'; end if;
  if not v_office and coalesce(s.add_drop_until, s.registration_closes) is not null and (now() at time zone 'Asia/Kolkata')::date > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Course choices closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
  end if;
  select status into v_reg from public.semester_registration where semester_id = p_semester and student_id = p_student;
  if not v_office and v_reg in ('open', 'held') then raise exception 'Register for the semester first (My courses, Register for the semester)'; end if;
  if not v_office and v_reg = 'approved' then raise exception 'Your registration is approved. Ask the office to change your courses.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_student:' || p_semester || ':' || p_student, 0));
  select * into st from public.student_semester(p_student, p_semester);
  select * into pc from public.programme_course where id = p_pc and school_id = v_school;
  if pc.id is null or st.programme_id is distinct from pc.programme_id or st.semester_no <> pc.semester_no then raise exception 'This course is not in the student''s semester'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || p_pc, 0));
  if pc.seat_limit is not null then
    select count(*) into v_used from public.course_registration where semester_id = p_semester and programme_course_id = p_pc and status <> 'dropped' and student_id <> p_student;
    if v_used >= pc.seat_limit then raise exception 'This course is full (% seats)', pc.seat_limit; end if;
  end if;
  if pc.elective_group is not null then
    if not v_office and exists (select 1 from public.course_registration r join public.programme_course x on x.id = r.programme_course_id
         where x.elective_group = pc.elective_group and x.programme_id = pc.programme_id and r.semester_id = p_semester and r.student_id = p_student
           and r.programme_course_id <> p_pc and r.status = 'approved') then
      raise exception 'Your choice in this group is already approved. Ask the office to change it.';
    end if;
    update public.course_registration r set status = 'dropped'
      from public.programme_course x where x.id = r.programme_course_id and x.elective_group = pc.elective_group and x.programme_id = pc.programme_id
       and r.semester_id = p_semester and r.student_id = p_student and r.programme_course_id <> p_pc and r.status <> 'dropped';
  end if;
  select max_credits_per_semester into v_max from public.programme where id = pc.programme_id;
  if v_max is not null then
    select coalesce(sum(c.credits), 0) into v_credits from public.course_registration r join public.programme_course x on x.id = r.programme_course_id join public.course c on c.id = x.course_id
     where r.semester_id = p_semester and r.student_id = p_student and r.status <> 'dropped' and r.programme_course_id <> p_pc;
    select credits into v_new from public.course where id = pc.course_id;
    if v_credits + v_new > v_max then raise exception 'This takes the semester over % credits', v_max; end if;
  end if;
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id)
  values (v_school, p_semester, p_student, p_pc)
  on conflict (semester_id, student_id, programme_course_id) do update set status = 'registered' where public.course_registration.status = 'dropped';
  return 'registered';
end $$;

revoke all on function public.open_semester_registration(bigint, date, date, date, numeric), public.semester_reg_blockers(bigint, bigint), public.register_for_semester(bigint, bigint),
  public.set_registration_hold(bigint, bigint, text), public.approve_semester_registrations(bigint, bigint[]), public.semester_registration_board(bigint, bigint),
  public.my_semester_registration(bigint, bigint) from public, anon;
grant execute on function public.open_semester_registration(bigint, date, date, date, numeric), public.semester_reg_blockers(bigint, bigint), public.register_for_semester(bigint, bigint),
  public.set_registration_hold(bigint, bigint, text), public.approve_semester_registrations(bigint, bigint[]), public.semester_registration_board(bigint, bigint),
  public.my_semester_registration(bigint, bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
