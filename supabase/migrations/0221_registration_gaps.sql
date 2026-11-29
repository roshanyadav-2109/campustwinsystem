-- Registration gaps after review of 0218:
--   1. One rule for who takes a seat: app.takes_seat(course_registration) (not dropped or withdrawn). Courses taken
--      again (0219 repeats) DO take a seat: a seat limit stands for the room or lab, and a repeater sits in it. A
--      separately taught backlog batch can be left out later by redefining app.takes_seat alone. Seats are counted
--      by app.seats_used(semester, programme course) and app.shared_seats_used(semester, course).
--   2. Prerequisites: met also by an equivalent course (course_equivalence) and by a waiver the office or the exam
--      department records (lateral entry, transfers whose results did not carry over). app.prereq_missing is no
--      longer callable by users (it told anyone whether any student had passed a course).
--      The old approval queue (colleges without semester registration) checks prerequisites too; the office or the
--      principal may approve anyway.
--   3. Electives by preference:
--      - allotment runs in one ordered pass with arrays (no growing jsonb), safe for thousands of students;
--      - it takes the same seat locks as registering a course, so a course added by hand during a run cannot overfill;
--      - it keeps to the programme's maximum credits a semester;
--      - students ranked without a semester registration list (none opened) are allotted too;
--      - "who ranked first" uses when the student first ranked (editing a ranking no longer moves them back);
--      - confirming keeps the allotted marks, so reopening and running again replaces the earlier allotment.
--   4. A course withdrawn this semester cannot be registered again this semester (a clear refusal, not a silent
--      success); dropping a course taken again cancels its unpaid fee.
--   5. A student moved to a section of another programme or year: the old programme's registrations (not repeats)
--      are dropped, the rankings cleared and the semester registration follows the new section (an approved slip
--      goes back to the approver). A move within the programme only updates the section.
begin;
alter table public.elective_preference add column if not exists first_ranked_at timestamptz;
update public.elective_preference set first_ranked_at = created_at where first_ranked_at is null;

create table if not exists public.prerequisite_waiver (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  course_id   bigint not null references public.course(id) on delete cascade,
  reason      text not null check (char_length(reason) between 3 and 200),
  waived_by   bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (student_id, course_id)
);
alter table public.prerequisite_waiver enable row level security;
drop policy if exists tenant_isolation on public.prerequisite_waiver;
create policy tenant_isolation on public.prerequisite_waiver as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists waiver_read on public.prerequisite_waiver;
create policy waiver_read on public.prerequisite_waiver for select to authenticated
  using ((select app.runs_registration()) or (select coalesce(app.is_office(), false)) or app.owns_student(student_id) or public.staff_sees_student(student_id));
revoke all on public.prerequisite_waiver from anon, authenticated;
grant select on public.prerequisite_waiver to authenticated;
grant all on public.prerequisite_waiver to service_role;

-- ---------- seats ----------
create or replace function app.takes_seat(r public.course_registration) returns boolean
language sql immutable set search_path = '' as $$
  select r.status not in ('dropped', 'withdrawn');
$$;
revoke all on function app.takes_seat(public.course_registration) from public, anon, authenticated;

create or replace function app.seats_used(p_semester bigint, p_pc bigint, p_except bigint default null) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.course_registration r
  where r.semester_id = p_semester and r.programme_course_id = p_pc and app.takes_seat(r) and (p_except is null or r.student_id <> p_except);
$$;
revoke all on function app.seats_used(bigint, bigint, bigint) from public, anon, authenticated;

create or replace function app.shared_seats_used(p_semester bigint, p_course bigint, p_except bigint default null) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.course_registration r join public.programme_course y on y.id = r.programme_course_id
  where r.semester_id = p_semester and y.course_id = p_course and app.takes_seat(r) and (p_except is null or r.student_id <> p_except);
$$;
revoke all on function app.shared_seats_used(bigint, bigint, bigint) from public, anon, authenticated;

drop function if exists public.course_seat_usage(bigint);
create function public.course_seat_usage(p_semester bigint)
returns table (programme_course_id bigint, used int, shared_used int, shared_limit int)
language sql stable security definer set search_path = '' as $$
  with u as (select r.programme_course_id, pc.course_id, count(*)::int n from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
             where r.semester_id = p_semester and app.takes_seat(r) and r.school_id = public.current_school_id()
             group by r.programme_course_id, pc.course_id)
  select pc.id, coalesce(u.n, 0), case when c.shared_seat_limit is not null then coalesce((select sum(x.n) from u x where x.course_id = c.id), 0)::int end, c.shared_seat_limit
  from public.programme_course pc join public.course c on c.id = pc.course_id left join u on u.programme_course_id = pc.id
  where pc.school_id = public.current_school_id() and (u.n is not null or c.shared_seat_limit is not null);
$$;
revoke all on function public.course_seat_usage(bigint) from public, anon;
grant execute on function public.course_seat_usage(bigint) to authenticated;

-- ---------- prerequisites ----------
create or replace function app.prereq_missing(p_student bigint, p_course bigint) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(c.code || case when p.kind = 'taken' then ' (taken)' else '' end, ', ' order by c.code)
  from public.course_prerequisite p join public.course c on c.id = p.needs_course_id
  where p.course_id = p_course
    and not exists (select 1 from public.prerequisite_waiver w where w.student_id = p_student and w.course_id = p.needs_course_id)
    and not exists (
      -- the course itself, or one declared equivalent to it
      select 1 from (select p.needs_course_id cid
                     union select e.from_course_id from public.course_equivalence e where e.to_course_id = p.needs_course_id
                     union select e.to_course_id from public.course_equivalence e where e.from_course_id = p.needs_course_id) eq
      where case when p.kind = 'passed'
                 then exists (select 1 from public.course_result r where r.student_id = p_student and r.course_id = eq.cid and r.passed and r.counts)
                 else exists (select 1 from public.course_result r where r.student_id = p_student and r.course_id = eq.cid)
                   or exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                              where x.student_id = p_student and y.course_id = eq.cid and x.status not in ('dropped', 'withdrawn')) end);
$$;
revoke all on function app.prereq_missing(bigint, bigint) from public, anon, authenticated;

create or replace function public.waive_prerequisite(p_student bigint, p_course bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (app.runs_registration() or coalesce(app.is_office(), false)) then raise exception 'Prerequisites are waived by the office or the examinations department'; end if;
  if not exists (select 1 from public.student s join public.student_enrollment e on e.student_id = s.id where s.id = p_student and e.school_id = public.current_school_id())
     or not exists (select 1 from public.course where id = p_course and school_id = public.current_school_id()) then raise exception 'Unknown student or course'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason (for example lateral entry)'; end if;
  insert into public.prerequisite_waiver (student_id, course_id, reason, waived_by) values (p_student, p_course, left(trim(p_reason), 200), app.my_staff_id())
  on conflict (student_id, course_id) do update set reason = excluded.reason, waived_by = excluded.waived_by, created_at = now();
end $$;
revoke all on function public.waive_prerequisite(bigint, bigint, text) from public, anon;
grant execute on function public.waive_prerequisite(bigint, bigint, text) to authenticated;

create or replace function public.remove_prerequisite_waiver(p_student bigint, p_course bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (app.runs_registration() or coalesce(app.is_office(), false)) then raise exception 'Not allowed'; end if;
  delete from public.prerequisite_waiver where student_id = p_student and course_id = p_course and school_id = public.current_school_id();
end $$;
revoke all on function public.remove_prerequisite_waiver(bigint, bigint) from public, anon;
grant execute on function public.remove_prerequisite_waiver(bigint, bigint) to authenticated;

-- waive every missing prerequisite of a student's courses this semester (from the registration board)
create or replace function public.waive_missing_prerequisites(p_semester bigint, p_student bigint, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not (app.runs_registration() or coalesce(app.is_office(), false)) then raise exception 'Prerequisites are waived by the office or the examinations department'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason (for example lateral entry)'; end if;
  insert into public.prerequisite_waiver (student_id, course_id, reason, waived_by)
  select distinct p_student, p.needs_course_id, left(trim(p_reason), 200), app.my_staff_id()
  from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
  join public.course_prerequisite p on p.course_id = y.course_id
  where x.semester_id = p_semester and x.student_id = p_student and x.school_id = public.current_school_id() and x.status not in ('dropped', 'withdrawn')
    and app.prereq_missing(p_student, y.course_id) is not null
  on conflict (student_id, course_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.waive_missing_prerequisites(bigint, bigint, text) from public, anon;
grant execute on function public.waive_missing_prerequisites(bigint, bigint, text) to authenticated;

-- the old approval queue: prerequisites are checked too (the office or the principal may approve anyway)
create or replace function public.approve_registrations(p_semester bigint, p_ids bigint[]) returns int
language sql security definer set search_path = '' as $$
  with u as (update public.course_registration r set status = 'approved'
             where r.semester_id = p_semester and r.id = any(p_ids) and r.status = 'registered' and r.school_id = public.current_school_id()
               and (coalesce(app.is_office(), false) or coalesce(public.section_in_semester(r.student_id, r.semester_id) in (select app.my_scope_sections()), false))
               and (not exists (select 1 from public.semester_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id)
                    or exists (select 1 from public.semester_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status = 'approved'))
               and (coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false)
                    or app.prereq_missing(r.student_id, (select y.course_id from public.programme_course y where y.id = r.programme_course_id)) is null)
             returning 1)
  select count(*)::int from u;
$$;

-- ---------- registering and dropping ----------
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
  if exists (select 1 from public.course_registration where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and status = 'withdrawn') then
    raise exception 'This course was withdrawn this semester; it can be taken again in a later semester';
  end if;
  if pc.elective_group is not null and s.elective_mode = 'preference' and not v_office then
    raise exception 'Electives this semester are allotted from your ranked preferences: rank them instead';
  end if;
  v_miss := app.prereq_missing(p_student, pc.course_id);
  if v_miss is not null and not v_office then raise exception 'This course needs % first', v_miss; end if;
  select shared_seat_limit into v_shared from public.course where id = pc.course_id;
  if v_shared is not null then
    perform pg_advisory_xact_lock(hashtextextended('course_shared:' || p_semester || ':' || pc.course_id, 0));
    if app.shared_seats_used(p_semester, pc.course_id, p_student) >= v_shared then raise exception 'This course is full (% seats across programmes)', v_shared; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || p_pc, 0));
  if pc.seat_limit is not null then
    if app.seats_used(p_semester, p_pc, p_student) >= pc.seat_limit then raise exception 'This course is full (% seats)', pc.seat_limit; end if;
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
  -- the office adding to an approved slip: approved with it. A choice made here is never an allotment.
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status, allotted)
  values (v_school, p_semester, p_student, p_pc, case when v_reg = 'approved' then 'approved' else 'registered' end, false)
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status, allotted = false where public.course_registration.status = 'dropped';
  return 'registered';
end $$;

create or replace function public.drop_course(p_semester bigint, p_student bigint, p_pc bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.semester; v_office boolean := coalesce(app.is_office(), false); v_r public.course_registration;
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
  update public.course_registration set status = 'dropped'
   where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and school_id = public.current_school_id() and status not in ('withdrawn', 'dropped')
  returning * into v_r;
  -- a course taken again: its unpaid fee goes with it
  if v_r.id is not null and v_r.is_repeat and v_r.invoice_id is not null then
    update public.fee_invoice set status = 'cancelled' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
  end if;
end $$;

-- ---------- electives by preference ----------
create or replace function public.save_elective_preferences(p_semester bigint, p_student bigint, p_group text, p_pcs bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.semester; st record; v_reg text; n int; v_staff boolean := app.runs_registration() or coalesce(app.is_office(), false); v_first timestamptz;
begin
  if not (v_staff or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null or not s.is_current then raise exception 'This is for the current semester'; end if;
  if s.elective_mode <> 'preference' then raise exception 'Electives this semester are chosen directly'; end if;
  if s.electives_allotted_at is not null and not v_staff then raise exception 'Electives are already allotted. Ask the office to change yours.'; end if;
  if not v_staff and coalesce(s.add_drop_until, s.registration_closes) is not null and (now() at time zone 'Asia/Kolkata')::date > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Preferences closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course_student:' || p_semester || ':' || p_student, 0));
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
  -- when the student first ranked (any group) is kept: editing a ranking does not move them back
  select min(coalesce(first_ranked_at, created_at)) into v_first from public.elective_preference where semester_id = p_semester and student_id = p_student;
  delete from public.elective_preference where semester_id = p_semester and student_id = p_student and elective_group = p_group;
  insert into public.elective_preference (semester_id, student_id, programme_course_id, elective_group, rank, first_ranked_at)
  select p_semester, p_student, x.pc, p_group, x.k, coalesce(v_first, now()) from unnest(coalesce(p_pcs, '{}')) with ordinality x(pc, k);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.save_elective_preferences(bigint, bigint, text, bigint[]) from public, anon;
grant execute on function public.save_elective_preferences(bigint, bigint, text, bigint[]) to authenticated;

-- the students an allotment is for: registered for the semester, or (no list opened) everyone who ranked; programme
-- and semester number from their section now
create or replace function app.allot_candidates(p_semester bigint, p_programme bigint)
returns table (student_id bigint, programme_id bigint, semester_no int)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.semester where id = p_semester),
  who as (
    select sr.student_id from public.semester_registration sr where sr.semester_id = p_semester and sr.status = 'registered'
    union
    select distinct p.student_id from public.elective_preference p
    where p.semester_id = p_semester and not exists (select 1 from public.semester_registration x where x.semester_id = p_semester))
  select w.student_id, c.programme_id, (2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end)::int
  from who w cross join s
  join public.student_enrollment e on e.student_id = w.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where c.programme_id is not null and c.year_no is not null and (p_programme is null or c.programme_id = p_programme);
$$;
revoke all on function app.allot_candidates(bigint, bigint) from public, anon, authenticated;

create or replace function public.allot_electives(p_semester bigint, p_programme bigint default null, p_method text default 'cgpa') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; r record; n int := 0; k int := 0; v_un jsonb; v_un_n int; x record;
  v_left_pc int[]; v_left_c int[]; v_done boolean[]; v_cred numeric[]; v_stu bigint[]; v_pcs bigint[]; v_ins int;
begin
  if not app.runs_registration() then raise exception 'Electives are allotted by the office or the examinations department'; end if;
  if p_method not in ('cgpa', 'first_come') then raise exception 'Allot by CGPA or by who ranked first'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'This is for the current semester'; end if;
  if s.elective_mode <> 'preference' then raise exception 'Electives this semester are chosen directly, not allotted'; end if;
  if s.electives_allotted_at is not null then raise exception 'The allotment is confirmed; reopen it to run again, or change single students by hand'; end if;
  perform pg_advisory_xact_lock(hashtextextended('allot_electives:' || p_semester, 0));
  -- the same seat locks as registering a course (shared courses first, then programme courses, in order)
  for x in select distinct c.id from public.programme_course pc join public.course c on c.id = pc.course_id
           where pc.school_id = v_school and pc.elective_group is not null and c.shared_seat_limit is not null order by c.id loop
    perform pg_advisory_xact_lock(hashtextextended('course_shared:' || p_semester || ':' || x.id, 0));
  end loop;
  for x in select pc.id from public.programme_course pc where pc.school_id = v_school and pc.elective_group is not null and pc.seat_limit is not null
             and (p_programme is null or pc.programme_id = p_programme or exists (select 1 from public.course c where c.id = pc.course_id and c.shared_seat_limit is not null))
           order by pc.id loop
    perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || x.id, 0));
  end loop;
  -- the last run's allotments go (never a choice made by hand, nor an approved one)
  delete from public.course_registration z using public.programme_course y
   where y.id = z.programme_course_id and z.semester_id = p_semester and z.allotted and z.status = 'registered' and (p_programme is null or y.programme_id = p_programme);

  -- one ordered pass: dense numbers for each (student, group), programme course, course and student; seats in arrays
  for r in
    with cand as (select * from app.allot_candidates(p_semester, p_programme)),
    cg as (select distinct on (g.student_id) g.student_id, g.cgpa from public.semester_result g join public.semester m on m.id = g.semester_id
           where g.student_id in (select student_id from cand) order by g.student_id, m.starts_on desc),
    used_pc as (select z.programme_course_id pc, count(*)::int n from public.course_registration z where z.semester_id = p_semester and app.takes_seat(z) group by 1),
    used_c as (select y.course_id, count(*)::int n from public.course_registration z join public.programme_course y on y.id = z.programme_course_id
               where z.semester_id = p_semester and app.takes_seat(z) group by 1),
    credits as (select z.student_id, sum(co.credits) cr from public.course_registration z join public.programme_course y on y.id = z.programme_course_id join public.course co on co.id = y.course_id
                where z.semester_id = p_semester and app.takes_seat(z) and z.student_id in (select student_id from cand) group by 1),
    prefs as (
      select p.student_id, p.elective_group, p.programme_course_id pc, pc.course_id, p.rank, cg.cgpa,
        min(coalesce(p.first_ranked_at, p.created_at)) over (partition by p.student_id) first_at,
        pc.seat_limit - coalesce(up.n, 0) pc_left, co.shared_seat_limit - coalesce(uc.n, 0) c_left, co.credits,
        coalesce(cr.cr, 0) base_cr, g.max_credits_per_semester max_cr,
        (not exists (select 1 from public.course_prerequisite q where q.course_id = pc.course_id) or app.prereq_missing(p.student_id, pc.course_id) is null) ok
      from public.elective_preference p join public.programme_course pc on pc.id = p.programme_course_id
      join cand c on c.student_id = p.student_id and pc.programme_id = c.programme_id and pc.semester_no = c.semester_no and pc.elective_group = p.elective_group
      join public.course co on co.id = pc.course_id join public.programme g on g.id = pc.programme_id
      left join cg on cg.student_id = p.student_id left join used_pc up on up.pc = pc.id left join used_c uc on uc.course_id = co.id
      left join credits cr on cr.student_id = p.student_id
      where p.semester_id = p_semester
        and not exists (select 1 from public.course_registration z join public.programme_course y on y.id = z.programme_course_id
                        where z.semester_id = p_semester and z.student_id = p.student_id and y.programme_id = pc.programme_id and y.elective_group = p.elective_group
                          and z.status not in ('dropped', 'withdrawn'))
        and not exists (select 1 from public.course_registration z where z.semester_id = p_semester and z.student_id = p.student_id and z.programme_course_id = pc.id and z.status = 'withdrawn')),
    numbered as (
      select f.*, dense_rank() over (order by f.student_id, f.elective_group) sg, dense_rank() over (order by f.pc) pi,
        dense_rank() over (order by f.course_id) ci, dense_rank() over (order by f.student_id) si
      from prefs f)
    select nb.*, max(nb.sg) over () n_sg, max(nb.pi) over () n_pi, max(nb.ci) over () n_ci, max(nb.si) over () n_si from numbered nb
    order by case when p_method = 'cgpa' then coalesce(nb.cgpa, -1) end desc nulls last, nb.first_at, nb.student_id, nb.elective_group, nb.rank
  loop
    if k = 0 then
      v_left_pc := array_fill(null::int, array[r.n_pi::int]); v_left_c := array_fill(null::int, array[r.n_ci::int]);
      v_done := array_fill(false, array[r.n_sg::int]); v_cred := array_fill(null::numeric, array[r.n_si::int]);
      v_stu := array_fill(null::bigint, array[r.n_sg::int]); v_pcs := array_fill(null::bigint, array[r.n_sg::int]);
    end if;
    k := k + 1;
    continue when v_done[r.sg] or not r.ok;
    if v_left_pc[r.pi] is null then v_left_pc[r.pi] := coalesce(r.pc_left, 2147483647); end if;
    if v_left_c[r.ci] is null then v_left_c[r.ci] := coalesce(r.c_left, 2147483647); end if;
    if v_cred[r.si] is null then v_cred[r.si] := r.base_cr; end if;
    continue when v_left_pc[r.pi] <= 0 or v_left_c[r.ci] <= 0;
    continue when r.max_cr is not null and v_cred[r.si] + r.credits > r.max_cr;
    v_left_pc[r.pi] := v_left_pc[r.pi] - 1; v_left_c[r.ci] := v_left_c[r.ci] - 1; v_cred[r.si] := v_cred[r.si] + r.credits; v_done[r.sg] := true;
    n := n + 1; v_stu[n] := r.student_id; v_pcs[n] := r.pc;
  end loop;
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status, allotted)
  select v_school, p_semester, z.sid, z.pc, 'registered', true from unnest(coalesce(v_stu, '{}'), coalesce(v_pcs, '{}')) z(sid, pc) where z.sid is not null
  on conflict (semester_id, student_id, programme_course_id) do update set status = 'registered', allotted = true where public.course_registration.status = 'dropped';
  get diagnostics v_ins = row_count;
  -- who is still without a course in a choice group
  with cand as (select * from app.allot_candidates(p_semester, p_programme)),
  miss as (
    select c.student_id, st.full_name, st.admission_no, g.elective_group,
      exists (select 1 from public.elective_preference p where p.semester_id = p_semester and p.student_id = c.student_id and p.elective_group = g.elective_group) ranked
    from cand c join public.student st on st.id = c.student_id
    cross join lateral (select distinct pc.elective_group from public.programme_course pc where pc.programme_id = c.programme_id and pc.semester_no = c.semester_no and pc.elective_group is not null) g
    where not exists (select 1 from public.course_registration z join public.programme_course y on y.id = z.programme_course_id
                      where z.semester_id = p_semester and z.student_id = c.student_id and y.programme_id = c.programme_id and y.elective_group = g.elective_group and z.status not in ('dropped', 'withdrawn')))
  select (select count(*) from miss),
    (select coalesce(jsonb_agg(jsonb_build_object('student_id', m.student_id, 'name', m.full_name, 'admission_no', m.admission_no, 'group', m.elective_group, 'ranked', m.ranked) order by m.full_name), '[]')
     from (select * from miss order by full_name limit 300) m)
    into v_un_n, v_un;
  return jsonb_build_object('allotted', v_ins, 'unallotted_count', v_un_n, 'unallotted', v_un);
end $$;
revoke all on function public.allot_electives(bigint, bigint, text) from public, anon;
grant execute on function public.allot_electives(bigint, bigint, text) to authenticated;

-- confirming keeps the allotted marks: reopening and running again replaces the earlier allotment
create or replace function public.confirm_elective_allotment(p_semester bigint, p_confirm boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.runs_registration() then raise exception 'Confirmed by the office or the examinations department'; end if;
  update public.semester set electives_allotted_at = case when p_confirm then now() end where id = p_semester and school_id = public.current_school_id() and is_current;
  if not found then raise exception 'This is for the current semester'; end if;
end $$;
revoke all on function public.confirm_elective_allotment(bigint, boolean) from public, anon;
grant execute on function public.confirm_elective_allotment(bigint, boolean) to authenticated;

-- ---------- a student moved to another programme or year ----------
create or replace function public.enrollment_registration_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_sem public.semester; v_old record; v_new record;
begin
  if new.status <> 'active' or new.section_id is not distinct from old.section_id then return null; end if;
  select * into v_sem from public.semester where school_id = new.school_id and is_current and academic_year_id = new.academic_year_id and kind in ('odd', 'even');
  if v_sem.id is null then return null; end if;
  select c.programme_id, (2 * c.year_no - case when v_sem.kind = 'odd' then 1 else 0 end)::int semester_no into v_old
    from public.section sec join public.class c on c.id = sec.class_id where sec.id = old.section_id;
  select c.programme_id, (2 * c.year_no - case when v_sem.kind = 'odd' then 1 else 0 end)::int semester_no into v_new
    from public.section sec join public.class c on c.id = sec.class_id where sec.id = new.section_id;
  if v_old.programme_id is not distinct from v_new.programme_id and v_old.semester_no is not distinct from v_new.semester_no then
    update public.semester_registration set section_id = new.section_id where semester_id = v_sem.id and student_id = new.student_id;
    return null;
  end if;
  -- the old programme's courses (not courses taken again) and rankings go; the slip follows the new section
  update public.course_registration z set status = 'dropped', drop_reason = 'Moved to another programme or year'
    from public.programme_course y
   where y.id = z.programme_course_id and z.semester_id = v_sem.id and z.student_id = new.student_id and not z.is_repeat
     and z.status in ('registered', 'approved') and (y.programme_id is distinct from v_new.programme_id or y.semester_no is distinct from v_new.semester_no);
  delete from public.elective_preference where semester_id = v_sem.id and student_id = new.student_id;
  update public.semester_registration set section_id = new.section_id, programme_id = v_new.programme_id, semester_no = v_new.semester_no,
      status = case when status = 'approved' then 'registered' else status end, approved_by = null, approved_at = null
   where semester_id = v_sem.id and student_id = new.student_id;
  return null;
end $$;
revoke all on function public.enrollment_registration_sync() from public, anon, authenticated;
drop trigger if exists trg_enrollment_registration_sync on public.student_enrollment;
create trigger trg_enrollment_registration_sync after update of section_id, status on public.student_enrollment
  for each row execute function public.enrollment_registration_sync();
commit;
notify pgrst, 'reload schema';
