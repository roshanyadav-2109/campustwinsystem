-- Registration options (each off until an institution uses it):
--   1. Shared electives: a course offered to several programmes can have one seat limit for all of them
--      (course.shared_seat_limit); seats are counted, and locked, per semester and course.
--   2. Prerequisites: "course B needs course A passed" (or "taken": a result or a registration in A). A student cannot
--      choose a course without them; the office can. Core courses are part of the programme, so registering for the
--      semester still adds them, but the board shows "prerequisite missing" and only the office (or principal) can
--      approve such a slip: the class teacher and HoD cannot. Cycles are refused.
--   3. Electives by preference (semester.elective_mode = 'preference'): students rank the courses of each choice
--      group; the office or the examinations department allots seats in order of CGPA or of who ranked first, as
--      often as needed until it is confirmed (each run replaces the previous run's allotments, never a choice the
--      office made by hand). Students left without a seat are listed for the office. A slip is approved only once
--      every choice group has a course, as before.
--   4. Reports for the HoD and Dean: registration by department, programme and section, and per course (seats used
--      against the limit, shared aware); each sees their own sections, the office and the exam department all.
--   Withdrawn courses (0219) count like dropped ones everywhere here.
begin;
alter table public.course add column if not exists shared_seat_limit int check (shared_seat_limit is null or shared_seat_limit between 1 and 5000);
alter table public.semester add column if not exists elective_mode text not null default 'choose' check (elective_mode in ('choose', 'preference'));
alter table public.semester add column if not exists electives_allotted_at timestamptz;
alter table public.course_registration add column if not exists allotted boolean not null default false;

create table if not exists public.course_prerequisite (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  course_id       bigint not null references public.course(id) on delete cascade,
  needs_course_id bigint not null references public.course(id) on delete cascade,
  kind            text not null default 'passed' check (kind in ('passed', 'taken')),
  created_at      timestamptz not null default now(),
  unique (course_id, needs_course_id),
  check (course_id <> needs_course_id)
);
create index if not exists idx_prereq_needs on public.course_prerequisite (needs_course_id);
alter table public.course_prerequisite enable row level security;
drop policy if exists tenant_isolation on public.course_prerequisite;
create policy tenant_isolation on public.course_prerequisite as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists prereq_read on public.course_prerequisite;
create policy prereq_read on public.course_prerequisite for select to authenticated using (true);
revoke all on public.course_prerequisite from anon, authenticated;
grant select on public.course_prerequisite to authenticated;
grant all on public.course_prerequisite to service_role;

create table if not exists public.elective_preference (
  id                  bigint generated always as identity primary key,
  school_id           bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id         bigint not null references public.semester(id) on delete cascade,
  student_id          bigint not null references public.student(id) on delete cascade,
  programme_course_id bigint not null references public.programme_course(id) on delete cascade,
  elective_group      text not null,
  rank                smallint not null check (rank between 1 and 20),
  created_at          timestamptz not null default now(),
  unique (semester_id, student_id, programme_course_id),
  unique (semester_id, student_id, elective_group, rank)
);
create index if not exists idx_pref_student on public.elective_preference (student_id);
create index if not exists idx_pref_pc on public.elective_preference (programme_course_id);
alter table public.elective_preference enable row level security;
drop policy if exists tenant_isolation on public.elective_preference;
create policy tenant_isolation on public.elective_preference as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists pref_read on public.elective_preference;
create policy pref_read on public.elective_preference for select to authenticated
  using (app.owns_student(student_id) or (select app.runs_registration()) or (select coalesce(app.is_office(), false)) or public.staff_sees_student(student_id));
revoke all on public.elective_preference from anon, authenticated;
grant select on public.elective_preference to authenticated;
grant all on public.elective_preference to service_role;

-- ---------- prerequisites ----------
create or replace function public.course_prerequisite_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.course where id = new.course_id and school_id = new.school_id)
     or not exists (select 1 from public.course where id = new.needs_course_id and school_id = new.school_id) then
    raise exception 'That course belongs to another institution';
  end if;
  -- no cycle: the needed course must not (directly or through others) need this course
  if exists (with recursive up(c) as (select new.needs_course_id union select p.needs_course_id from public.course_prerequisite p join up on p.course_id = up.c)
             select 1 from up where c = new.course_id) then
    raise exception 'That makes a circle of prerequisites';
  end if;
  return new;
end $$;
drop trigger if exists trg_course_prerequisite_guard on public.course_prerequisite;
create trigger trg_course_prerequisite_guard before insert or update on public.course_prerequisite for each row execute function public.course_prerequisite_guard();

-- the prerequisites a student does not meet for a course (codes), or null
create or replace function app.prereq_missing(p_student bigint, p_course bigint) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(c.code || case when p.kind = 'taken' then ' (taken)' else '' end, ', ' order by c.code)
  from public.course_prerequisite p join public.course c on c.id = p.needs_course_id
  where p.course_id = p_course
    and not case when p.kind = 'passed'
                 then exists (select 1 from public.course_result r where r.student_id = p_student and r.course_id = p.needs_course_id and r.passed and r.counts)
                 else exists (select 1 from public.course_result r where r.student_id = p_student and r.course_id = p.needs_course_id)
                   or exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                              where x.student_id = p_student and y.course_id = p.needs_course_id and x.status not in ('dropped', 'withdrawn')) end;
$$;
revoke all on function app.prereq_missing(bigint, bigint) from public, anon;
grant execute on function app.prereq_missing(bigint, bigint) to authenticated;

create or replace function public.save_course_prerequisite(p_course bigint, p_needs bigint, p_kind text default 'passed') returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the office sets prerequisites'; end if;
  if p_kind not in ('passed', 'taken') then raise exception 'Choose passed or taken'; end if;
  if p_course = p_needs then raise exception 'A course cannot need itself'; end if;
  insert into public.course_prerequisite (course_id, needs_course_id, kind) values (p_course, p_needs, p_kind)
  on conflict (course_id, needs_course_id) do update set kind = excluded.kind returning id into v_id;
  return v_id;
end $$;
create or replace function public.remove_course_prerequisite(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the office sets prerequisites'; end if;
  delete from public.course_prerequisite where id = p_id and school_id = public.current_school_id();
end $$;
create or replace function public.set_course_shared_seats(p_course bigint, p_limit int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the office sets seats'; end if;
  if p_limit is not null and (p_limit < 1 or p_limit > 5000) then raise exception 'Seats are between 1 and 5000'; end if;
  update public.course set shared_seat_limit = p_limit where id = p_course and school_id = public.current_school_id();
  if not found then raise exception 'Unknown course'; end if;
end $$;
revoke all on function public.save_course_prerequisite(bigint, bigint, text), public.remove_course_prerequisite(bigint), public.set_course_shared_seats(bigint, int) from public, anon;
grant execute on function public.save_course_prerequisite(bigint, bigint, text), public.remove_course_prerequisite(bigint), public.set_course_shared_seats(bigint, int) to authenticated;

-- seats used per programme course, and per course for a shared limit
drop function if exists public.course_seat_usage(bigint);
create function public.course_seat_usage(p_semester bigint)
returns table (programme_course_id bigint, used int, shared_used int, shared_limit int)
language sql stable security definer set search_path = '' as $$
  with u as (select r.programme_course_id, pc.course_id, count(*)::int n from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
             where r.semester_id = p_semester and r.status not in ('dropped', 'withdrawn') and r.school_id = public.current_school_id()
             group by r.programme_course_id, pc.course_id)
  select pc.id, coalesce(u.n, 0), case when c.shared_seat_limit is not null then coalesce((select sum(x.n) from u x where x.course_id = c.id), 0)::int end, c.shared_seat_limit
  from public.programme_course pc join public.course c on c.id = pc.course_id left join u on u.programme_course_id = pc.id
  where pc.school_id = public.current_school_id() and (u.n is not null or c.shared_seat_limit is not null);
$$;
revoke all on function public.course_seat_usage(bigint) from public, anon;
grant execute on function public.course_seat_usage(bigint) to authenticated;

-- ---------- electives by preference ----------
create or replace function public.set_elective_mode(p_semester bigint, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.runs_registration() then raise exception 'Set by the office or the examinations department'; end if;
  if p_mode not in ('choose', 'preference') then raise exception 'Choose how electives are given'; end if;
  update public.semester set elective_mode = p_mode where id = p_semester and school_id = public.current_school_id() and is_current;
  if not found then raise exception 'This is for the current semester'; end if;
end $$;
revoke all on function public.set_elective_mode(bigint, text) from public, anon;
grant execute on function public.set_elective_mode(bigint, text) to authenticated;

-- a student ranks the courses of one choice group (replacing the earlier ranking of that group)
create or replace function public.save_elective_preferences(p_semester bigint, p_student bigint, p_group text, p_pcs bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.semester; st record; v_reg text; n int; v_staff boolean := app.runs_registration() or coalesce(app.is_office(), false);
begin
  if not (v_staff or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null or not s.is_current then raise exception 'This is for the current semester'; end if;
  if s.elective_mode <> 'preference' then raise exception 'Electives this semester are chosen directly'; end if;
  if s.electives_allotted_at is not null and not v_staff then raise exception 'Electives are already allotted. Ask the office to change yours.'; end if;
  if not v_staff and coalesce(s.add_drop_until, s.registration_closes) is not null and (now() at time zone 'Asia/Kolkata')::date > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Preferences closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
  end if;
  select status into v_reg from public.semester_registration where semester_id = p_semester and student_id = p_student;
  if v_reg in ('open', 'held') then raise exception 'Register for the semester first'; end if;
  if v_reg = 'approved' then raise exception 'Your registration is approved. Ask the office to change your courses.'; end if;
  if v_reg is null and exists (select 1 from public.semester_registration where semester_id = p_semester) and not v_staff then raise exception 'You are not on this semester''s registration list yet: ask the office'; end if;
  if cardinality(coalesce(p_pcs, '{}')) > 20 then raise exception 'Rank at most 20 courses'; end if;
  if (select count(distinct x) from unnest(coalesce(p_pcs, '{}')) x) <> cardinality(coalesce(p_pcs, '{}')) then raise exception 'A course is ranked twice'; end if;
  select * into st from public.student_semester(p_student, p_semester);
  if exists (select 1 from unnest(coalesce(p_pcs, '{}')) x where not exists (
      select 1 from public.programme_course pc where pc.id = x and pc.programme_id = st.programme_id and pc.semester_no = st.semester_no and pc.elective_group = p_group)) then
    raise exception 'Those courses are not all in this choice group of your semester';
  end if;
  delete from public.elective_preference where semester_id = p_semester and student_id = p_student and elective_group = p_group;
  insert into public.elective_preference (semester_id, student_id, programme_course_id, elective_group, rank)
  select p_semester, p_student, x.pc, p_group, x.k from unnest(coalesce(p_pcs, '{}')) with ordinality x(pc, k);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.save_elective_preferences(bigint, bigint, text, bigint[]) from public, anon;
grant execute on function public.save_elective_preferences(bigint, bigint, text, bigint[]) to authenticated;

-- allot elective seats from the rankings: students in order (CGPA, or who ranked first), each gets their best-ranked
-- course with a seat left in every choice group. Re-runnable until confirmed (each run replaces the last run's).
create or replace function public.allot_electives(p_semester bigint, p_programme bigint default null, p_method text default 'cgpa') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; v_pc jsonb; v_c jsonb; v_done jsonb := '{}'; r record; v_stu bigint[] := '{}'; v_pcs bigint[] := '{}'; n int;
  v_key text; v_un jsonb; v_un_n int;
begin
  if not app.runs_registration() then raise exception 'Electives are allotted by the office or the examinations department'; end if;
  if p_method not in ('cgpa', 'first_come') then raise exception 'Allot by CGPA or by who ranked first'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'This is for the current semester'; end if;
  if s.elective_mode <> 'preference' then raise exception 'Electives this semester are chosen directly, not allotted'; end if;
  if s.electives_allotted_at is not null then raise exception 'The allotment is confirmed; change single students by hand'; end if;
  perform pg_advisory_xact_lock(hashtextextended('allot_electives:' || p_semester, 0));
  -- the last run's allotments go (never a choice made by hand, nor an approved one)
  delete from public.course_registration x using public.programme_course y
   where y.id = x.programme_course_id and x.semester_id = p_semester and x.allotted and x.status = 'registered' and (p_programme is null or y.programme_id = p_programme);
  -- seats left after what stays
  select coalesce(jsonb_object_agg(pc.id::text, pc.seat_limit - (select count(*) from public.course_registration x where x.semester_id = p_semester and x.programme_course_id = pc.id and x.status not in ('dropped', 'withdrawn'))), '{}')
    into v_pc from public.programme_course pc where pc.school_id = v_school and pc.seat_limit is not null and pc.elective_group is not null;
  select coalesce(jsonb_object_agg(c.id::text, c.shared_seat_limit - (select count(*) from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                                                                       where x.semester_id = p_semester and y.course_id = c.id and x.status not in ('dropped', 'withdrawn'))), '{}')
    into v_c from public.course c where c.school_id = v_school and c.shared_seat_limit is not null;
  for r in
    with cand as (
      select sr.student_id, sr.programme_id, sr.semester_no,
        (select g.cgpa from public.semester_result g join public.semester m on m.id = g.semester_id where g.student_id = sr.student_id order by m.starts_on desc limit 1) cgpa
      from public.semester_registration sr
      where sr.semester_id = p_semester and sr.status = 'registered' and (p_programme is null or sr.programme_id = p_programme)),
    prefs as (
      select p.student_id, p.elective_group, p.programme_course_id pc, pc.course_id, p.rank, c.cgpa,
        min(p.created_at) over (partition by p.student_id) first_at
      from public.elective_preference p join public.programme_course pc on pc.id = p.programme_course_id
      join cand c on c.student_id = p.student_id and pc.programme_id = c.programme_id and pc.semester_no = c.semester_no and pc.elective_group = p.elective_group
      where p.semester_id = p_semester
        and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                        where x.semester_id = p_semester and x.student_id = p.student_id and y.programme_id = pc.programme_id and y.elective_group = p.elective_group
                          and x.status not in ('dropped', 'withdrawn')))
    select * from prefs
    order by case when p_method = 'cgpa' then coalesce(prefs.cgpa, -1) end desc nulls last, prefs.first_at, prefs.student_id, prefs.elective_group, prefs.rank
  loop
    v_key := r.student_id || ':' || r.elective_group;
    continue when v_done ? v_key;
    continue when v_pc ? r.pc::text and (v_pc ->> r.pc::text)::int <= 0;
    continue when v_c ? r.course_id::text and (v_c ->> r.course_id::text)::int <= 0;
    continue when app.prereq_missing(r.student_id, r.course_id) is not null;
    if v_pc ? r.pc::text then v_pc := jsonb_set(v_pc, array[r.pc::text], to_jsonb((v_pc ->> r.pc::text)::int - 1)); end if;
    if v_c ? r.course_id::text then v_c := jsonb_set(v_c, array[r.course_id::text], to_jsonb((v_c ->> r.course_id::text)::int - 1)); end if;
    v_done := v_done || jsonb_build_object(v_key, true);
    v_stu := v_stu || r.student_id; v_pcs := v_pcs || r.pc;
  end loop;
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status, allotted)
  select v_school, p_semester, x.sid, x.pc, 'registered', true from unnest(v_stu, v_pcs) x(sid, pc)
  on conflict (semester_id, student_id, programme_course_id) do update set status = 'registered', allotted = true where public.course_registration.status = 'dropped';
  get diagnostics n = row_count;
  -- who is still without a course in a choice group
  with miss as (
    select sr.student_id, st.full_name, st.admission_no, g.elective_group,
      exists (select 1 from public.elective_preference p where p.semester_id = p_semester and p.student_id = sr.student_id and p.elective_group = g.elective_group) ranked
    from public.semester_registration sr join public.student st on st.id = sr.student_id
    cross join lateral (select distinct pc.elective_group from public.programme_course pc where pc.programme_id = sr.programme_id and pc.semester_no = sr.semester_no and pc.elective_group is not null) g
    where sr.semester_id = p_semester and sr.status = 'registered' and (p_programme is null or sr.programme_id = p_programme)
      and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                      where x.semester_id = p_semester and x.student_id = sr.student_id and y.programme_id = sr.programme_id and y.elective_group = g.elective_group and x.status not in ('dropped', 'withdrawn')))
  select coalesce(jsonb_agg(jsonb_build_object('student_id', m.student_id, 'name', m.full_name, 'admission_no', m.admission_no, 'group', m.elective_group, 'ranked', m.ranked) order by m.full_name), '[]')
    into v_un from (select * from miss order by full_name limit 300) m;
  select count(*) into v_un_n from (
    select 1 from public.semester_registration sr
    cross join lateral (select distinct pc.elective_group from public.programme_course pc where pc.programme_id = sr.programme_id and pc.semester_no = sr.semester_no and pc.elective_group is not null) g
    where sr.semester_id = p_semester and sr.status = 'registered' and (p_programme is null or sr.programme_id = p_programme)
      and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                      where x.semester_id = p_semester and x.student_id = sr.student_id and y.programme_id = sr.programme_id and y.elective_group = g.elective_group and x.status not in ('dropped', 'withdrawn'))) z;
  return jsonb_build_object('allotted', n, 'unallotted_count', v_un_n, 'unallotted', v_un);
end $$;
revoke all on function public.allot_electives(bigint, bigint, text) from public, anon;
grant execute on function public.allot_electives(bigint, bigint, text) to authenticated;

create or replace function public.confirm_elective_allotment(p_semester bigint, p_confirm boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.runs_registration() then raise exception 'Confirmed by the office or the examinations department'; end if;
  update public.semester set electives_allotted_at = case when p_confirm then now() end where id = p_semester and school_id = public.current_school_id() and is_current;
  if not found then raise exception 'This is for the current semester'; end if;
  if p_confirm then update public.course_registration set allotted = false where semester_id = p_semester and allotted; end if;
end $$;
revoke all on function public.confirm_elective_allotment(bigint, boolean) from public, anon;
grant execute on function public.confirm_elective_allotment(bigint, boolean) to authenticated;

-- ---------- reports for the HoD and Dean ----------
create or replace function public.registration_report(p_semester bigint)
returns table (department text, programme text, section_id bigint, section text, total int, open int, held int, registered int, approved int, electives_open int)
language sql stable security definer set search_path = '' as $$
  with me as (select app.runs_registration() or coalesce(app.is_office(), false) allx, array(select app.my_scope_sections()) scope, app.current_year_id() yr)
  select coalesce(d.name, 'No department'), p.code || ' ' || p.name, r.section_id, c.name || '-' || sec.name, count(*)::int,
    count(*) filter (where r.status = 'open')::int, count(*) filter (where r.status = 'held')::int,
    count(*) filter (where r.status = 'registered')::int, count(*) filter (where r.status = 'approved')::int,
    count(*) filter (where r.status in ('registered', 'approved') and exists (
      select 1 from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
        and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                        where x.semester_id = r.semester_id and x.student_id = r.student_id and y.programme_id = pc.programme_id and y.elective_group = pc.elective_group and x.status not in ('dropped', 'withdrawn'))))::int
  from public.semester_registration r cross join me
  join public.programme p on p.id = r.programme_id left join public.department d on d.id = p.department_id
  join public.section sec on sec.id = r.section_id join public.class c on c.id = sec.class_id
  where r.semester_id = p_semester and r.school_id = public.current_school_id()
    and (me.allx or r.section_id = any(me.scope) or coalesce(app.ct_of_section(r.section_id, me.yr), false))
  group by d.name, p.code, p.name, r.section_id, c.level, c.name, sec.name
  order by 1, 2, c.level, c.name, sec.name;
$$;
revoke all on function public.registration_report(bigint) from public, anon;
grant execute on function public.registration_report(bigint) to authenticated;

create or replace function public.course_registration_counts(p_semester bigint)
returns table (course_id bigint, code text, name text, department text, programmes text, registered int, approved int, seat_limit int, shared boolean)
language sql stable security definer set search_path = '' as $$
  with me as (select app.runs_registration() or coalesce(app.is_office(), false) allx, array(select app.my_scope_sections()) scope),
  s as (select academic_year_id from public.semester where id = p_semester and school_id = public.current_school_id()),
  regs as (
    select pc.course_id, x.status from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id cross join me cross join s
    where x.semester_id = p_semester and x.school_id = public.current_school_id() and x.status not in ('dropped', 'withdrawn')
      and (me.allx or exists (select 1 from public.student_enrollment e where e.student_id = x.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active' and e.section_id = any(me.scope))))
  select c.id, c.code, c.name, d.name,
    (select string_agg(distinct g.code, ', ') from public.programme_course pc join public.programme g on g.id = pc.programme_id where pc.course_id = c.id),
    count(*)::int, count(*) filter (where r.status = 'approved')::int,
    coalesce(c.shared_seat_limit, (select case when count(*) filter (where pc.seat_limit is null) = 0 then sum(pc.seat_limit)::int end from public.programme_course pc where pc.course_id = c.id)),
    c.shared_seat_limit is not null
  from regs r join public.course c on c.id = r.course_id left join public.department d on d.id = c.department_id
  group by c.id, c.code, c.name, d.name, c.shared_seat_limit
  order by d.name nulls last, c.code;
$$;
revoke all on function public.course_registration_counts(bigint) from public, anon;
grant execute on function public.course_registration_counts(bigint) to authenticated;

create or replace function public.register_course(p_semester bigint, p_student bigint, p_pc bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); pc public.programme_course; st record; v_used int; v_credits numeric; v_max numeric; v_new numeric; s public.semester; v_office boolean := coalesce(app.is_office(), false);
  v_reg text; v_shared int; v_miss text;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'Registration is only for the current semester'; end if;
  if not v_office and coalesce(s.add_drop_until, s.registration_closes) is not null and (now() at time zone 'Asia/Kolkata')::date > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Course choices closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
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
  if pc.elective_group is not null and s.elective_mode = 'preference' and not v_office then
    raise exception 'Electives this semester are allotted from your ranked preferences: rank them instead';
  end if;
  v_miss := app.prereq_missing(p_student, pc.course_id);
  if v_miss is not null and not v_office then raise exception 'This course needs % first', v_miss; end if;
  select shared_seat_limit into v_shared from public.course where id = pc.course_id;
  if v_shared is not null then
    perform pg_advisory_xact_lock(hashtextextended('course_shared:' || p_semester || ':' || pc.course_id, 0));
    select count(*) into v_used from public.course_registration r join public.programme_course y on y.id = r.programme_course_id
     where r.semester_id = p_semester and y.course_id = pc.course_id and r.status not in ('dropped', 'withdrawn') and r.student_id <> p_student;
    if v_used >= v_shared then raise exception 'This course is full (% seats across programmes)', v_shared; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || p_pc, 0));
  if pc.seat_limit is not null then
    select count(*) into v_used from public.course_registration where semester_id = p_semester and programme_course_id = p_pc and status not in ('dropped', 'withdrawn') and student_id <> p_student;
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
       and r.semester_id = p_semester and r.student_id = p_student and r.programme_course_id <> p_pc and r.status not in ('dropped', 'withdrawn');
  end if;
  select max_credits_per_semester into v_max from public.programme where id = pc.programme_id;
  if v_max is not null then
    select coalesce(sum(c.credits), 0) into v_credits from public.course_registration r join public.programme_course x on x.id = r.programme_course_id join public.course c on c.id = x.course_id
     where r.semester_id = p_semester and r.student_id = p_student and r.status not in ('dropped', 'withdrawn') and r.programme_course_id <> p_pc;
    select credits into v_new from public.course where id = pc.course_id;
    if v_credits + v_new > v_max then raise exception 'This takes the semester over % credits', v_max; end if;
  end if;
  -- the office adding to an approved slip: approved with it
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status)
  values (v_school, p_semester, p_student, p_pc, case when v_reg = 'approved' then 'approved' else 'registered' end)
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status where public.course_registration.status = 'dropped';
  return 'registered';
end $$;

create or replace function public.drop_course(p_semester bigint, p_student bigint, p_pc bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.semester; v_office boolean := coalesce(app.is_office(), false);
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
    if s.add_drop_until is not null and (now() at time zone 'Asia/Kolkata')::date > s.add_drop_until then raise exception 'Add and drop closed on %', to_char(s.add_drop_until, 'DD/MM/YYYY'); end if;
  end if;
  update public.course_registration set status = 'dropped' where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and school_id = public.current_school_id() and status <> 'withdrawn';
end $$;

create or replace function public.register_for_semester(p_student bigint, p_semester bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.semester; r public.semester_registration; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_office boolean := coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false);
  v_runs boolean := app.runs_registration(); v_inv bigint;
  v_block text[]; v_late boolean := false; n int;
begin
  if not (v_runs or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null or not s.is_current then raise exception 'Registration is for the current semester'; end if;
  select * into r from public.semester_registration where semester_id = s.id and student_id = p_student for update;
  if r.id is null then raise exception 'Registration for this semester has not opened'; end if;
  if r.status in ('registered', 'approved') then return jsonb_build_object('status', r.status); end if;
  if not v_runs then
    if s.registration_opens is not null and v_today < s.registration_opens then raise exception 'Registration opens on %', to_char(s.registration_opens, 'DD/MM/YYYY'); end if;
    if s.registration_closes is not null and v_today > s.registration_closes then
      if s.late_until is null or v_today > s.late_until then raise exception 'Registration closed on %. Ask the office.', to_char(coalesce(s.late_until, s.registration_closes), 'DD/MM/YYYY'); end if;
      v_late := true;
    end if;
  elsif s.registration_closes is not null and v_today > s.registration_closes then
    v_late := true;   -- registered by the office after the closing date
  end if;
  v_block := public.semester_reg_blockers(p_student, s.id);
  -- the office may register a student past fees or library (not past its own hold, which it releases first)
  if cardinality(v_block) > 0 and (not v_office or r.office_hold is not null) then
    update public.semester_registration set status = 'held', holds = v_block where id = r.id;
    return jsonb_build_object('status', 'held', 'holds', v_block);
  end if;
  -- the late fee, as a bill in Fees
  if v_late and coalesce(s.late_fine, 0) > 0 then
    insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
    values (s.school_id, p_student, r.section_id, s.academic_year_id, left('Late semester registration fee (semester ' || r.semester_no || ')', 80), s.late_fine, v_today + 7, 'due')
    returning id into v_inv;
  end if;
  update public.semester_registration set status = 'registered', holds = '{}', late = v_late, late_fine = case when v_late then s.late_fine end, fine_invoice_id = v_inv,
    registered_at = now(), registered_by = (select auth.uid()) where id = r.id;
  -- the semester's core courses
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id)
  select s.school_id, s.id, p_student, pc.id from public.programme_course pc
  where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is null
  on conflict (semester_id, student_id, programme_course_id) do update set status = 'registered' where public.course_registration.status = 'dropped';
  get diagnostics n = row_count;
  return jsonb_build_object('status', 'registered', 'late', v_late, 'late_fine', case when v_late then s.late_fine end, 'core_courses', n,
    'prerequisites_missing', (select string_agg(c.code || ' needs ' || app.prereq_missing(p_student, c.id), '; ' order by c.code)
                              from public.programme_course pc join public.course c on c.id = pc.course_id
                              where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is null and app.prereq_missing(p_student, c.id) is not null));
end $$;

create or replace function public.approve_semester_registrations(p_semester bigint, p_students bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; v_override boolean := coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false);
begin
  perform 1 from public.semester_registration where semester_id = p_semester and student_id = any(p_students) order by student_id for update;
  with ok as (
    update public.semester_registration r set status = 'approved', approved_by = app.my_staff_id(), approved_at = now()
    where r.semester_id = p_semester and r.student_id = any(p_students) and r.status = 'registered' and r.school_id = public.current_school_id()
      and r.office_hold is null and app.approves_registration(r.section_id)
      and coalesce((select g.min_credits_per_semester from public.programme g where g.id = r.programme_id), 0)
          <= (select coalesce(sum(co.credits), 0) from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id join public.course co on co.id = pc.course_id
              where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status not in ('dropped', 'withdrawn'))
      and not exists (select 1 from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
                      and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                                      where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status not in ('dropped', 'withdrawn') and y.elective_group = pc.elective_group and y.programme_id = pc.programme_id))
      and (v_override or not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                                     where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status not in ('dropped', 'withdrawn') and app.prereq_missing(r.student_id, y.course_id) is not null))
    returning r.student_id),
  cr as (update public.course_registration c set status = 'approved' from ok where c.semester_id = p_semester and c.student_id = ok.student_id and c.status = 'registered' returning 1)
  select count(*) into n from ok;
  return n;
end $$;

drop function if exists public.semester_registration_board(bigint, bigint, text);
create function public.semester_registration_board(p_semester bigint, p_section bigint, p_status text default null)
returns table (student_id bigint, student_name text, admission_no text, roll_no int, section_id bigint, section text, status text, holds text[], office_hold text, late boolean,
               credits numeric, courses int, groups_open int, registered_at timestamptz, approved_at timestamptz, late_fine numeric, min_credits numeric, prereq_missing text)
language sql stable security definer set search_path = '' as $$
  with me as (select app.runs_registration() runs, app.approves_registration(p_section) appr),
  s as (select academic_year_id from public.semester where id = p_semester and school_id = public.current_school_id())
  select r.student_id, st.full_name, st.admission_no, e.roll_no::int, r.section_id, c.name || '-' || sec.name, r.status,
    case when r.status in ('open', 'held') then public.semester_reg_blockers(r.student_id, p_semester) else r.holds end, r.office_hold, r.late,
    (select coalesce(sum(co.credits), 0) from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id join public.course co on co.id = pc.course_id
      where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status not in ('dropped', 'withdrawn')),
    (select count(*)::int from public.course_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status not in ('dropped', 'withdrawn')),
    (select count(distinct pc.elective_group)::int from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
       and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                       where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status not in ('dropped', 'withdrawn') and y.elective_group = pc.elective_group and y.programme_id = pc.programme_id)),
    r.registered_at, r.approved_at, r.late_fine, (select g.min_credits_per_semester from public.programme g where g.id = r.programme_id),
    case when exists (select 1 from public.course_prerequisite) then
      (select string_agg(co.code || ' needs ' || app.prereq_missing(r.student_id, co.id), '; ' order by co.code)
       from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id join public.course co on co.id = pc.course_id
       where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status not in ('dropped', 'withdrawn') and app.prereq_missing(r.student_id, co.id) is not null) end
  from public.semester_registration r cross join me cross join s join public.student st on st.id = r.student_id
  left join public.section sec on sec.id = r.section_id left join public.class c on c.id = sec.class_id
  left join public.student_enrollment e on e.student_id = r.student_id and e.section_id = r.section_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  where r.semester_id = p_semester and r.school_id = public.current_school_id() and r.section_id = p_section and (me.runs or me.appr)
    and (p_status is null or r.status = p_status)
  order by e.roll_no nulls last, st.full_name
  limit 1000;
$$;
revoke all on function public.semester_registration_board(bigint, bigint, text) from public, anon;
grant execute on function public.semester_registration_board(bigint, bigint, text) to authenticated;

commit;
notify pgrst, 'reload schema';
