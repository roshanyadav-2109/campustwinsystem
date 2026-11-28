-- After review of 0213: nothing about a student of another campus can be read; summer semesters are registered course
-- by course (not opened here); the late fee is charged as a fee bill; only the office registers a student past fees
-- or library; a slip is approved only with every elective chosen and no hold; holds work on registered students too;
-- re-opening keeps approved slips as they were; students added after opening must be added (not slip past); the old
-- bulk core button and approval queue respect semester registration; the board comes a section at a time, with counts.
begin;

alter table public.semester_registration add column if not exists fine_invoice_id bigint references public.fee_invoice(id) on delete set null;
create index if not exists idx_fk_semreg_fine on public.semester_registration (fine_invoice_id) where fine_invoice_id is not null;

create or replace function public.open_semester_registration(p_semester bigint, p_opens date, p_closes date, p_late_until date, p_late_fine numeric) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.semester; n int;
begin
  if not app.runs_registration() then raise exception 'Registration is opened by the office or the examinations department'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null or not s.is_current then raise exception 'Registration is for the current semester'; end if;
  if not public.is_higher_ed(s.school_id) then raise exception 'For colleges and universities'; end if;
  if s.kind not in ('odd', 'even') then raise exception 'A summer semester is registered course by course, not opened here'; end if;
  if p_closes is null or (p_opens is not null and p_closes < p_opens) then raise exception 'Give the closing date (after the opening date)'; end if;
  if p_late_until is not null and p_late_until < p_closes then raise exception 'The late window ends after the closing date'; end if;
  update public.semester set registration_opens = p_opens, registration_closes = p_closes, late_until = p_late_until, late_fine = case when p_late_until is null then null else p_late_fine end,
    add_drop_until = greatest(coalesce(add_drop_until, p_closes), coalesce(p_late_until, p_closes)) where id = s.id;
  insert into public.semester_registration (school_id, semester_id, student_id, programme_id, semester_no, section_id)
  select s.school_id, s.id, e.student_id, c.programme_id, (2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end)::int, e.section_id
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.academic_year_id = s.academic_year_id and e.status = 'active' and sec.school_id = s.school_id and c.programme_id is not null and c.year_no is not null
  on conflict (semester_id, student_id) do update set section_id = excluded.section_id, programme_id = excluded.programme_id, semester_no = excluded.semester_no
    where public.semester_registration.status in ('open', 'held');
  get diagnostics n = row_count;
  return n;
end $$;

-- what stops a student registering now (this campus only; staff who run or approve registration)
create or replace function public.semester_reg_blockers(p_student bigint, p_semester bigint) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    (select 'Office hold: ' || r.office_hold from public.semester_registration r where r.semester_id = p_semester and r.student_id = p_student and r.office_hold is not null),
    case when public.overdue_fees(p_student, (now() at time zone 'Asia/Kolkata')::date) > 0 and not public.fee_relaxed(p_student, (now() at time zone 'Asia/Kolkata')::date)
         then 'Fees overdue: Rs ' || to_char(public.overdue_fees(p_student, (now() at time zone 'Asia/Kolkata')::date), 'FM99,99,99,990.00') || ' (pay, or ask the office for an extension)' end,
    (select 'Library: ' || count(*) || ' book' || case when count(*) > 1 then 's' else '' end || ' overdue' from public.library_issue i
      where i.student_id = p_student and i.returned_on is null and i.due_on < (now() at time zone 'Asia/Kolkata')::date having count(*) > 0)
  ], null)
  from public.student st
  where st.id = p_student and st.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.runs_registration()
         or exists (select 1 from public.semester_registration r where r.semester_id = p_semester and r.student_id = p_student and app.approves_registration(r.section_id)));
$$;

create or replace function public.my_semester_registration(p_student bigint, p_semester bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', r.status, 'holds', r.holds, 'office_hold', r.office_hold, 'late', r.late, 'late_fine', r.late_fine, 'fine_charged', r.fine_invoice_id is not null,
    'registered_at', r.registered_at, 'approved_at', r.approved_at,
    'semester_no', r.semester_no, 'opens', s.registration_opens, 'closes', s.registration_closes, 'late_until', s.late_until, 'fine', s.late_fine, 'add_drop_until', s.add_drop_until,
    'blockers', case when r.status in ('open', 'held') then public.semester_reg_blockers(p_student, p_semester) end,
    'approved_by', (select full_name from public.staff where id = r.approved_by))
  from public.semester_registration r join public.semester s on s.id = r.semester_id
  where r.semester_id = p_semester and r.student_id = p_student and r.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.runs_registration() or app.approves_registration(r.section_id));
$$;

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
  return jsonb_build_object('status', 'registered', 'late', v_late, 'late_fine', case when v_late then s.late_fine end, 'core_courses', n);
end $$;

-- a hold stops approval too (a registered student stays registered, but cannot be approved until released)
create or replace function public.set_registration_hold(p_semester bigint, p_student bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if not app.runs_registration() then raise exception 'Holds are set by the office or the examinations department'; end if;
  update public.semester_registration set office_hold = v_r,
    status = case when v_r is not null and status = 'open' then 'held' when v_r is null and status = 'held' then 'open' else status end,
    holds = case when v_r is null then array(select h from unnest(holds) h where h not like 'Office hold:%') else holds end
  where semester_id = p_semester and student_id = p_student and school_id = public.current_school_id() and status <> 'approved';
  if not found then raise exception 'Not on the list, or already approved'; end if;
end $$;

-- approving whole slips: only registered, with no hold and every elective chosen
create or replace function public.approve_semester_registrations(p_semester bigint, p_students bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform 1 from public.semester_registration where semester_id = p_semester and student_id = any(p_students) order by student_id for update;
  with ok as (
    update public.semester_registration r set status = 'approved', approved_by = app.my_staff_id(), approved_at = now()
    where r.semester_id = p_semester and r.student_id = any(p_students) and r.status = 'registered' and r.school_id = public.current_school_id()
      and r.office_hold is null and app.approves_registration(r.section_id)
      and not exists (select 1 from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
                      and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                                      where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped' and y.elective_group = pc.elective_group and y.programme_id = pc.programme_id))
    returning r.student_id),
  cr as (update public.course_registration c set status = 'approved' from ok where c.semester_id = p_semester and c.student_id = ok.student_id and c.status = 'registered' returning 1)
  select count(*) into n from ok;
  return n;
end $$;

-- the board, a section (and a status) at a time
drop function if exists public.semester_registration_board(bigint, bigint);
create function public.semester_registration_board(p_semester bigint, p_section bigint, p_status text default null)
returns table (student_id bigint, student_name text, admission_no text, roll_no int, section_id bigint, section text, status text, holds text[], office_hold text, late boolean,
               credits numeric, courses int, groups_open int, registered_at timestamptz, approved_at timestamptz, late_fine numeric)
language sql stable security definer set search_path = '' as $$
  with me as (select app.runs_registration() runs, app.approves_registration(p_section) appr),
  s as (select academic_year_id from public.semester where id = p_semester and school_id = public.current_school_id())
  select r.student_id, st.full_name, st.admission_no, e.roll_no::int, r.section_id, c.name || '-' || sec.name, r.status,
    case when r.status in ('open', 'held') then public.semester_reg_blockers(r.student_id, p_semester) else r.holds end, r.office_hold, r.late,
    (select coalesce(sum(co.credits), 0) from public.course_registration x join public.programme_course pc on pc.id = x.programme_course_id join public.course co on co.id = pc.course_id
      where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped'),
    (select count(*)::int from public.course_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped'),
    (select count(distinct pc.elective_group)::int from public.programme_course pc where pc.programme_id = r.programme_id and pc.semester_no = r.semester_no and pc.elective_group is not null
       and not exists (select 1 from public.course_registration x join public.programme_course y on y.id = x.programme_course_id
                       where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status <> 'dropped' and y.elective_group = pc.elective_group and y.programme_id = pc.programme_id)),
    r.registered_at, r.approved_at, r.late_fine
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

-- the sections I can see on the board, with counts by status
create or replace function public.semester_registration_sections(p_semester bigint)
returns table (section_id bigint, section text, total int, open int, held int, registered int, approved int)
language sql stable security definer set search_path = '' as $$
  with me as (select app.runs_registration() runs, array(select app.my_scope_sections()) scope, app.current_year_id() yr, coalesce(app.is_office(), false) office)
  select r.section_id, c.name || '-' || sec.name, count(*)::int, count(*) filter (where r.status = 'open')::int, count(*) filter (where r.status = 'held')::int,
    count(*) filter (where r.status = 'registered')::int, count(*) filter (where r.status = 'approved')::int
  from public.semester_registration r cross join me join public.section sec on sec.id = r.section_id join public.class c on c.id = sec.class_id
  where r.semester_id = p_semester and r.school_id = public.current_school_id()
    and (me.runs or me.office or r.section_id = any(me.scope) or coalesce(app.ct_of_section(r.section_id, me.yr), false))
  group by r.section_id, c.level, c.name, sec.name
  order by c.level, c.name, sec.name;
$$;
revoke all on function public.semester_registration_sections(bigint) from public, anon;
grant execute on function public.semester_registration_sections(bigint) to authenticated;

-- the old bulk core button: once semester registration is open, only for students registered for the semester
create or replace function public.register_core_courses(p_semester bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n int; v_open boolean;
begin
  if not coalesce(app.is_office(), false) then raise exception 'Only the office can do this'; end if;
  if not exists (select 1 from public.semester where id = p_semester and school_id = v_school and is_current) then raise exception 'Registration is for the current semester'; end if;
  v_open := exists (select 1 from public.semester_registration where semester_id = p_semester);
  with ins as (
    insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status)
    select v_school, s.id, e.student_id, pc.id, case when v_open then 'registered' else 'approved' end
    from public.semester s
    join public.student_enrollment e on e.academic_year_id = s.academic_year_id and e.status = 'active' and e.school_id = v_school
    join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id and c.programme_id is not null
    join public.programme_course pc on pc.programme_id = c.programme_id and pc.elective_group is null
      and pc.semester_no = 2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end
    where s.id = p_semester and s.school_id = v_school and s.kind in ('odd', 'even')
      and (not v_open or exists (select 1 from public.semester_registration r where r.semester_id = s.id and r.student_id = e.student_id and r.status in ('registered', 'approved')))
    on conflict do nothing returning 1)
  select count(*) into n from ins;
  return n;
end $$;

-- the old approval queue: courses of a student whose slip is handled by semester registration are approved with the slip
create or replace function public.approve_registrations(p_semester bigint, p_ids bigint[]) returns int
language sql security definer set search_path = '' as $$
  with u as (update public.course_registration r set status = 'approved'
             where r.semester_id = p_semester and r.id = any(p_ids) and r.status = 'registered' and r.school_id = public.current_school_id()
               and (coalesce(app.is_office(), false) or coalesce(public.section_in_semester(r.student_id, r.semester_id) in (select app.my_scope_sections()), false))
               and (not exists (select 1 from public.semester_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id)
                    or exists (select 1 from public.semester_registration x where x.semester_id = r.semester_id and x.student_id = r.student_id and x.status = 'approved'))
             returning 1)
  select count(*)::int from u;
$$;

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
  -- the office adding to an approved slip: approved with it
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status)
  values (v_school, p_semester, p_student, p_pc, case when v_reg = 'approved' then 'approved' else 'registered' end)
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status where public.course_registration.status = 'dropped';
  return 'registered';
end $$;
commit;
notify pgrst, 'reload schema';
