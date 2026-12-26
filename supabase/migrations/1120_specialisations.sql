-- 1120: named specialisations within a programme (Digii comparison, row 7), colleges and universities only. A specialisation has
-- its own list of compulsory courses: only its students are registered for them, and only they need them to move up and to
-- graduate. The transcript names it. A programme without specialisations works exactly as before.
-- The office defines them and may place any student; students choose for themselves while the dates are open.

create table if not exists acad.specialisation (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id bigint not null references public.programme(id) on delete cascade,
  code text not null check (char_length(code) between 1 and 16),
  name text not null check (char_length(name) between 2 and 100),
  from_semester smallint not null default 1 check (from_semester between 1 and 12),
  seats int check (seats between 1 and 5000),
  choose_from date, choose_until date,
  created_at timestamptz not null default now(),
  unique (programme_id, code),
  check (choose_until is null or choose_from is null or choose_until >= choose_from)
);
create index if not exists specialisation_school_idx on acad.specialisation (school_id);
create table if not exists acad.specialisation_course (
  specialisation_id bigint not null references acad.specialisation(id) on delete cascade,
  programme_course_id bigint not null references acad.programme_course(id) on delete cascade,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  primary key (specialisation_id, programme_course_id)
);
create index if not exists specialisation_course_pc_idx on acad.specialisation_course (programme_course_id);
create index if not exists specialisation_course_school_idx on acad.specialisation_course (school_id);
create table if not exists acad.student_specialisation (
  student_id bigint primary key references public.student(id) on delete cascade,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  specialisation_id bigint not null references acad.specialisation(id),
  placed_by bigint references public.staff(id) on delete set null,   -- empty: the student's own choice
  placed_at timestamptz not null default now()
);
create index if not exists student_specialisation_spec_idx on acad.student_specialisation (specialisation_id);
create index if not exists student_specialisation_school_idx on acad.student_specialisation (school_id);
create index if not exists student_specialisation_by_idx on acad.student_specialisation (placed_by);

do $$ declare t text; begin
  foreach t in array array['specialisation', 'specialisation_course', 'student_specialisation'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists device_block on acad.%I', t);
    execute format('create policy device_block on acad.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);   -- read and written only through the functions below
    execute format('grant all on acad.%I to service_role', t);
  end loop;
end $$;

/* the programme and semester a student is in now */
create or replace function app.student_programme(p_student bigint) returns bigint language sql stable security definer set search_path = '' as $$
  select c.programme_id from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
   where e.student_id = p_student and c.programme_id is not null order by (e.status = 'active') desc, e.academic_year_id desc limit 1;
$$;
/* the student's specialisation in the programme they are in */
create or replace function app.specialisation_name(p_student bigint) returns text language sql stable security definer set search_path = '' as $$
  select s.name from acad.student_specialisation x join acad.specialisation s on s.id = x.specialisation_id where x.student_id = p_student and s.programme_id = app.student_programme(p_student);
$$;

/* this semester's courses follow the student's specialisation: only for a student already registered, and never a course with a result */
create or replace function app.specialisation_sync(p_student bigint) returns void language plpgsql security definer set search_path = '' as $$
declare s public.semester; st record; v_slip text; v_any boolean;
begin
  select m.* into s from public.semester m join public.student k on k.school_id = m.school_id where k.id = p_student and m.is_current;
  if s.id is null then return; end if;
  select c.programme_id, app.sem_no(c.year_no, s.kind) no into st from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
   where e.student_id = p_student and e.academic_year_id = s.academic_year_id and e.status = 'active' and c.programme_id is not null and app.term_no(s.kind) is not null limit 1;
  update acad.course_registration r set status = 'dropped', drop_reason = 'Another specialisation'
    from acad.programme_course pc
   where pc.id = r.programme_course_id and r.semester_id = s.id and r.student_id = p_student and r.status in ('registered', 'approved') and not r.is_repeat and pc.elective_group is null
     and exists (select 1 from acad.specialisation_course x where x.programme_course_id = pc.id)
     and not exists (select 1 from acad.specialisation_course x join acad.student_specialisation y on y.specialisation_id = x.specialisation_id where x.programme_course_id = pc.id and y.student_id = p_student)
     and not exists (select 1 from exam.course_result z where z.semester_id = s.id and z.student_id = p_student and z.course_id = pc.course_id);
  if st.programme_id is null then return; end if;
  select status into v_slip from acad.semester_registration where semester_id = s.id and student_id = p_student;
  v_any := exists (select 1 from acad.course_registration where semester_id = s.id and student_id = p_student and status in ('registered', 'approved'));
  if not (coalesce(v_slip in ('registered', 'approved'), false) or (v_slip is null and v_any)) then return; end if;
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status)
  select s.school_id, s.id, p_student, pc.id, case when v_slip = 'registered' then 'registered' else 'approved' end
    from acad.student_specialisation y join acad.specialisation_course x on x.specialisation_id = y.specialisation_id join acad.programme_course pc on pc.id = x.programme_course_id
   where y.student_id = p_student and pc.programme_id = st.programme_id and pc.semester_no = st.no and pc.elective_group is null
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status, drop_reason = null where acad.course_registration.status = 'dropped';
end $$;

/* ---- the office ---- */
create or replace function public.specialisation_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not public.is_higher_ed(v_school) or not app.not_device() or not (coalesce(app.can_set_up(), false) or coalesce(app.grad_reader(), false)) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'programme_id', s.programme_id, 'code', s.code, 'name', s.name, 'from_semester', s.from_semester, 'seats', s.seats,
      'choose_from', s.choose_from, 'choose_until', s.choose_until, 'students', (select count(*) from acad.student_specialisation y where y.specialisation_id = s.id),
      'courses', coalesce((select jsonb_agg(x.programme_course_id) from acad.specialisation_course x where x.specialisation_id = s.id), '[]'::jsonb)) order by s.programme_id, s.name)
    from acad.specialisation s where s.school_id = v_school), '[]'::jsonb);
end $$;

create or replace function public.specialisation_save(p_id bigint, p jsonb) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint := p_id; v_prog public.programme; v_courses bigint[]; v_from int := coalesce((p ->> 'from_semester')::int, 1); s acad.specialisation; r record;
  v_name text := btrim(coalesce(p ->> 'name', '')); v_code text := upper(btrim(coalesce(p ->> 'code', '')));
begin
  if not coalesce(app.can_set_up(), false) or not app.not_device() then raise exception 'Only the office can change specialisations'; end if;
  if not public.is_higher_ed(v_school) then raise exception 'Specialisations are for colleges and universities'; end if;
  if p_id is not null then
    select * into s from acad.specialisation where id = p_id and school_id = v_school for update;
    if s.id is null then raise exception 'Unknown specialisation'; end if;
  end if;
  select * into v_prog from public.programme where id = coalesce(s.programme_id, (p ->> 'programme_id')::bigint) and school_id = v_school;
  if v_prog.id is null then raise exception 'Choose the programme'; end if;
  if char_length(v_name) not between 2 and 100 then raise exception 'Give the name (2 to 100 letters)'; end if;
  if char_length(v_code) not between 1 and 16 then raise exception 'Give a short code (up to 16 letters)'; end if;
  if v_from not between 1 and v_prog.semesters then raise exception 'The programme has semesters 1 to %', v_prog.semesters; end if;
  select coalesce(array_agg(distinct x::bigint), '{}') into v_courses from jsonb_array_elements_text(coalesce(p -> 'courses', '[]'::jsonb)) x;
  if exists (select 1 from unnest(v_courses) x where not exists (select 1 from acad.programme_course pc where pc.id = x and pc.programme_id = v_prog.id)) then raise exception 'A course is not in this programme'; end if;
  if exists (select 1 from acad.programme_course pc where pc.id = any(v_courses) and pc.elective_group is not null) then raise exception 'Courses of a choice group stay open to everyone: list compulsory courses only'; end if;
  if exists (select 1 from acad.programme_course pc where pc.id = any(v_courses) and pc.semester_no < v_from) then raise exception 'A course is taught before semester %', v_from; end if;
  if (p ->> 'choose_until')::date < (p ->> 'choose_from')::date then raise exception 'The last day is before the first'; end if;
  if exists (select 1 from acad.specialisation z where z.programme_id = v_prog.id and z.code = v_code and z.id is distinct from p_id) then raise exception 'That code is already used in this programme'; end if;
  if p_id is null then
    insert into acad.specialisation (school_id, programme_id, code, name, from_semester, seats, choose_from, choose_until)
    values (v_school, v_prog.id, v_code, v_name, v_from, (p ->> 'seats')::int, (p ->> 'choose_from')::date, (p ->> 'choose_until')::date) returning id into v_id;
  else
    update acad.specialisation set code = v_code, name = v_name, from_semester = v_from, seats = (p ->> 'seats')::int, choose_from = (p ->> 'choose_from')::date, choose_until = (p ->> 'choose_until')::date where id = p_id;
  end if;
  delete from acad.specialisation_course x where x.specialisation_id = v_id and x.programme_course_id <> all(v_courses);
  insert into acad.specialisation_course (specialisation_id, programme_course_id, school_id) select v_id, x, v_school from unnest(v_courses) x on conflict do nothing;
  for r in select student_id from acad.student_specialisation where specialisation_id = v_id loop perform app.specialisation_sync(r.student_id); end loop;
  perform app.grad_audit(v_school, case when p_id is null then 'added' else 'changed' end, 'Specialisation', v_id, v_prog.code || ', ' || v_name, array['courses']);
  return v_id;
end $$;

create or replace function public.specialisation_remove(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare s acad.specialisation;
begin
  if not coalesce(app.can_set_up(), false) or not app.not_device() then raise exception 'Only the office can change specialisations'; end if;
  select * into s from acad.specialisation where id = p_id and school_id = public.current_school_id();
  if s.id is null then raise exception 'Unknown specialisation'; end if;
  if exists (select 1 from acad.student_specialisation where specialisation_id = p_id) then raise exception 'Students are in it: place them elsewhere first'; end if;
  delete from acad.specialisation where id = p_id;
  perform app.grad_audit(s.school_id, 'removed', 'Specialisation', p_id, s.name);
end $$;

/* the students of a programme from the semester before its first specialisation starts, with the one they are in */
create or replace function public.specialisation_students(p_programme bigint) returns table (student_id bigint, name text, admission_no text, section text, year_no int, specialisation_id bigint, own_choice boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.not_device() or not (coalesce(app.can_set_up(), false) or coalesce(app.grad_reader(), false)) then raise exception 'Not allowed'; end if;
  return query select st.id, st.full_name, st.admission_no, c.name || '-' || sec.name, c.year_no::int, y.specialisation_id, y.student_id is not null and y.placed_by is null
    from public.student_enrollment e join public.student st on st.id = e.student_id join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    left join (acad.student_specialisation y join acad.specialisation s on s.id = y.specialisation_id and s.programme_id = p_programme) on y.student_id = st.id
   where e.school_id = public.current_school_id() and e.academic_year_id = app.current_year_id() and e.status = 'active' and c.programme_id = p_programme
   order by c.year_no, sec.name, st.full_name limit 5000;
end $$;

create or replace function public.specialisation_place(p_id bigint, p_programme bigint, p_students bigint[]) returns int language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s acad.specialisation; v_id bigint; n int := 0;
begin
  if not coalesce(app.can_set_up(), false) or not app.not_device() then raise exception 'Only the office places students'; end if;
  if cardinality(coalesce(p_students, '{}')) = 0 or cardinality(p_students) > 500 then raise exception 'Choose 1 to 500 students'; end if;
  if p_id is not null then
    select * into s from acad.specialisation where id = p_id and school_id = v_school and programme_id = p_programme;
    if s.id is null then raise exception 'Unknown specialisation'; end if;
  end if;
  if exists (select 1 from unnest(p_students) x where not exists (select 1 from public.student k where k.id = x and k.school_id = v_school) or app.student_programme(x) is distinct from p_programme) then raise exception 'A student is not in this programme'; end if;
  foreach v_id in array p_students loop
    if p_id is null then delete from acad.student_specialisation where student_id = v_id;
    else
      insert into acad.student_specialisation (student_id, school_id, specialisation_id, placed_by) values (v_id, v_school, p_id, app.my_staff_id())
      on conflict (student_id) do update set specialisation_id = excluded.specialisation_id, placed_by = excluded.placed_by, placed_at = now() where acad.student_specialisation.specialisation_id <> excluded.specialisation_id;
    end if;
    if found then n := n + 1; perform app.specialisation_sync(v_id);
      perform app.grad_audit(v_school, 'changed', 'Specialisation of a student', v_id, (select full_name from public.student where id = v_id) || ': ' || coalesce(s.name, 'none')); end if;
  end loop;
  return n;
end $$;

/* ---- the student ---- */
create or replace function public.my_specialisation(p_student bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_prog bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (app.owns_student(p_student) or public.staff_sees_student(p_student) or coalesce(app.can_set_up(), false)) or not exists (select 1 from public.student k where k.id = p_student and k.school_id = public.current_school_id()) then return null; end if;
  v_prog := app.student_programme(p_student);
  if not exists (select 1 from acad.specialisation s where s.programme_id = v_prog) then return null; end if;
  return jsonb_build_object('name', app.specialisation_name(p_student), 'id', (select y.specialisation_id from acad.student_specialisation y where y.student_id = p_student),
    -- courses of the programme that are only for students of another specialisation
    'not_mine', coalesce((select jsonb_agg(distinct x.programme_course_id) from acad.specialisation_course x join acad.specialisation s on s.id = x.specialisation_id where s.programme_id = v_prog
       and not exists (select 1 from acad.specialisation_course x2 join acad.student_specialisation y on y.specialisation_id = x2.specialisation_id where x2.programme_course_id = x.programme_course_id and y.student_id = p_student)), '[]'::jsonb),
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'from_semester', s.from_semester, 'until', s.choose_until,
         'left', case when s.seats is not null then greatest(s.seats - (select count(*) from acad.student_specialisation y where y.specialisation_id = s.id), 0) end,
         'courses', coalesce((select jsonb_agg(c.name order by pc.semester_no, c.name) from acad.specialisation_course x join acad.programme_course pc on pc.id = x.programme_course_id join acad.course c on c.id = pc.course_id where x.specialisation_id = s.id), '[]'::jsonb)) order by s.name)
       from acad.specialisation s where s.programme_id = v_prog and s.choose_until is not null and v_today between coalesce(s.choose_from, v_today) and s.choose_until), '[]'::jsonb));
end $$;

create or replace function public.choose_specialisation(p_student bigint, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare s acad.specialisation; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not app.owns_student(p_student) or not app.not_device() then raise exception 'Not allowed'; end if;
  select * into s from acad.specialisation where id = p_id and school_id = public.current_school_id();
  if s.id is null or app.student_programme(p_student) is distinct from s.programme_id then raise exception 'This specialisation is not in your programme'; end if;
  if s.choose_until is null or v_today not between coalesce(s.choose_from, v_today) and s.choose_until then raise exception 'Choosing is closed. Ask the office.'; end if;
  if exists (select 1 from acad.student_specialisation y where y.student_id = p_student and y.placed_by is not null) then raise exception 'The office has placed you already. Ask the office to change it.'; end if;
  -- the courses it asks for must still be ahead (or now)
  if exists (select 1 from public.student_semester(p_student, (select m.id from public.semester m where m.school_id = s.school_id and m.is_current)) x where x.semester_no > s.from_semester) then raise exception 'It started in semester %. Ask the office.', s.from_semester; end if;
  perform pg_advisory_xact_lock(hashtextextended('specialisation:' || p_id, 0));
  if s.seats is not null and (select count(*) from acad.student_specialisation y where y.specialisation_id = p_id and y.student_id <> p_student) >= s.seats then raise exception 'All % seats are taken', s.seats; end if;
  insert into acad.student_specialisation (student_id, school_id, specialisation_id) values (p_student, s.school_id, p_id)
  on conflict (student_id) do update set specialisation_id = excluded.specialisation_id, placed_by = null, placed_at = now();
  perform app.specialisation_sync(p_student);
end $$;

/* a listed course cannot be moved into a choice group while it is on a list */
create or replace function app.specialisation_pc_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.elective_group is not null and old.elective_group is null and exists (select 1 from acad.specialisation_course x where x.programme_course_id = new.id) then raise exception 'This course is on a specialisation''s list'; end if;
  return new;
end $$;
drop trigger if exists trg_specialisation_pc on acad.programme_course;
create trigger trg_specialisation_pc before update of elective_group on acad.programme_course for each row execute function app.specialisation_pc_guard();

revoke all on function app.student_programme(bigint), app.specialisation_name(bigint), app.specialisation_sync(bigint), app.specialisation_pc_guard() from public, anon, authenticated;
revoke all on function public.specialisation_list(), public.specialisation_save(bigint, jsonb), public.specialisation_remove(bigint), public.specialisation_students(bigint), public.specialisation_place(bigint, bigint, bigint[]), public.my_specialisation(bigint), public.choose_specialisation(bigint, bigint) from public, anon;
grant execute on function public.specialisation_list(), public.specialisation_save(bigint, jsonb), public.specialisation_remove(bigint), public.specialisation_students(bigint), public.specialisation_place(bigint, bigint, bigint[]), public.my_specialisation(bigint), public.choose_specialisation(bigint, bigint) to authenticated;

/* ---- the functions that take "the compulsory courses of the semester" ---- */
create function pg_temp.swap(p_fn text, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare d text; n int; o oid;
begin
  select count(*), min(p.oid) into n, o from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname || '.' || p.proname = p_fn;
  if n <> 1 then raise exception '%: % functions of that name', p_fn, n; end if;
  d := replace(pg_get_functiondef(o), E'\r', '');
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if position(p_new in d) > 0 and (n = 0 or position(p_old in p_new) > 0) then return; end if;   -- run again: already exchanged
  if n <> p_times then raise exception '%: found % times, expected %: %', p_fn, n, p_times, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$
declare mine text := ' and (not exists (select 1 from acad.specialisation_course sx where sx.programme_course_id = pc.id) or exists (select 1 from acad.specialisation_course sx join acad.student_specialisation sy on sy.specialisation_id = sx.specialisation_id where sx.programme_course_id = pc.id and sy.student_id = %s))';
  a text;
begin
  a := 'and pc.semester_no = app.sem_no(c.year_no, s.kind)';
  perform pg_temp.swap('public.register_core_courses', a, a || format(mine, 'e.student_id'));
  a := 'pc.semester_no = r.semester_no and pc.elective_group is null';
  perform pg_temp.swap('public.register_for_semester', a, a || format(mine, 'p_student'), 2);
  a := 'join acad.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null';
  perform pg_temp.swap('app.degree_audit_rows', a, a || format(mine, 'st.sid'));
  a := 'pc.elective_group is null and pc.semester_no <= ru.must_clear_year * app.terms_here()';
  perform pg_temp.swap('app.promotion_standing', a, a || format(mine, 'st.sid'));
  a := 'pc.semester_no < se.entry_semester and pc.elective_group is null';
  perform pg_temp.swap('app.entry_credit_rows', a, a || format(mine, 'se.student_id'));
  a := 'raise exception ''This course is not in the student''''s semester''; end if;';
  perform pg_temp.swap('public.register_course', a, a || E'\n  if exists (select 1 from acad.specialisation_course sx where sx.programme_course_id = pc.id) and not exists (select 1 from acad.specialisation_course sx join acad.student_specialisation sy on sy.specialisation_id = sx.specialisation_id where sx.programme_course_id = pc.id and sy.student_id = p_student) then\n    raise exception ''This course is only for students of its specialisation''; end if;');
  -- lecture registers and tests show only the students registered for such a course, as for an elective
  perform pg_temp.swap('public.subject_is_elective', 'pc.elective_group is not null)', '(pc.elective_group is not null or exists (select 1 from acad.specialisation_course sx where sx.programme_course_id = pc.id)))');
  -- the credits of a semester: the common courses, and the fullest specialisation
  perform pg_temp.swap('public.programme_credits', 'select pc.semester_no, pc.elective_group, c.credits', 'select pc.id, exists (select 1 from acad.specialisation_course sx where sx.programme_course_id = pc.id) sp, pc.semester_no, pc.elective_group, c.credits');
  perform pg_temp.swap('public.programme_credits', 'filter (where x.elective_group is null), 0)', 'filter (where x.elective_group is null and not x.sp), 0)
    + coalesce((select max(z.t) from (select sum(y.credits) t from x y join acad.specialisation_course sx on sx.programme_course_id = y.id where y.semester_no = x.semester_no group by sx.specialisation_id) z), 0)');
  -- the transcript keeps the name
  perform pg_temp.swap('public.issue_transcript', 'jsonb_build_object(''semesters'', v_sems,', 'jsonb_build_object(''semesters'', v_sems, ''specialisation'', app.specialisation_name(p_student),');
end $$;
drop function pg_temp.swap(text, text, text, int);
notify pgrst, 'reload schema';
