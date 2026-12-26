-- 1121: rules that place students into course groups by themselves (Digii comparison, row 9), colleges and universities only.
-- A rule names one course of a choice group. The course says the programme and the semester; the rule may narrow it to a section,
-- a specialisation or a language choice. Students who match get that course when they register for the semester, or when the office
-- places everyone. The most exact rule wins. A student who already has a course in the group keeps it, and seats, needed courses
-- and the most credits a semester are respected. Without rules nothing changes.

create table if not exists acad.group_rule (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_course_id bigint not null references acad.programme_course(id) on delete cascade,
  section_id bigint references public.section(id) on delete cascade,
  specialisation_id bigint references acad.specialisation(id) on delete cascade,
  language text check (char_length(language) between 2 and 40),
  created_at timestamptz not null default now()
);
create unique index if not exists group_rule_once on acad.group_rule (programme_course_id, coalesce(section_id, 0), coalesce(specialisation_id, 0), coalesce(lower(language), ''));
create index if not exists group_rule_school_idx on acad.group_rule (school_id);
create index if not exists group_rule_section_idx on acad.group_rule (section_id);
create index if not exists group_rule_spec_idx on acad.group_rule (specialisation_id);
create table if not exists acad.student_language (
  student_id bigint primary key references public.student(id) on delete cascade,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  language text not null check (char_length(language) between 2 and 40),
  set_by bigint references public.staff(id) on delete set null,   -- empty: the student's own choice
  set_at timestamptz not null default now()
);
create index if not exists student_language_school_idx on acad.student_language (school_id);
create index if not exists student_language_by_idx on acad.student_language (set_by);

do $$ declare t text; begin
  foreach t in array array['group_rule', 'student_language'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists device_block on acad.%I', t);
    execute format('create policy device_block on acad.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);   -- read and written only through the functions below
    execute format('grant all on acad.%I to service_role', t);
  end loop;
end $$;

create or replace function app.group_rules_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select app.not_device() and public.is_higher_ed(public.current_school_id()) and (coalesce(app.can_set_up(), false) or coalesce(app.cbcs_staff(), false));
$$;

/* who matches which rule this semester, and what stands in the way: place, has, needs, full or credits */
create or replace function app.group_rule_matches(p_semester bigint, p_students bigint[] default null)
returns table (student_id bigint, rule_id bigint, pc_id bigint, status text, state text) language sql stable security definer set search_path = '' as $$
  with s as (select * from public.semester where id = p_semester),
  slips as (select exists (select 1 from acad.semester_registration r where r.semester_id = p_semester) any_slip),
  cand as (
    select e.student_id sid, e.section_id, c.programme_id, app.sem_no(c.year_no, s.kind) no, r.status slip
      from s cross join slips join public.student_enrollment e on e.academic_year_id = s.academic_year_id and e.school_id = s.school_id and e.status = 'active'
      join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      left join acad.semester_registration r on r.semester_id = s.id and r.student_id = e.student_id
     where app.term_no(s.kind) is not null and (p_students is null or e.student_id = any(p_students)) and (r.status in ('registered', 'approved') or not slips.any_slip)),
  best as (
    select distinct on (k.sid, pc.elective_group) k.sid, k.slip, k.programme_id, g.id rid, pc.id pid, pc.course_id, pc.elective_group grp, pc.seat_limit, co.shared_seat_limit, co.credits
      from cand k join acad.programme_course pc on pc.programme_id = k.programme_id and pc.semester_no = k.no and pc.elective_group is not null
      join acad.group_rule g on g.programme_course_id = pc.id join acad.course co on co.id = pc.course_id
      left join acad.student_specialisation y on y.student_id = k.sid left join acad.student_language l on l.student_id = k.sid
     where (g.section_id is null or g.section_id = k.section_id) and (g.specialisation_id is null or g.specialisation_id = y.specialisation_id) and (g.language is null or lower(g.language) = lower(l.language))
     order by k.sid, pc.elective_group, (g.section_id is not null)::int + (g.specialisation_id is not null)::int + (g.language is not null)::int desc, g.id),
  judged as (
    select b.*, exists (select 1 from acad.course_registration z join acad.programme_course y on y.id = z.programme_course_id
        where z.semester_id = p_semester and z.student_id = b.sid and y.programme_id = b.programme_id and y.elective_group = b.grp and (z.status not in ('dropped', 'withdrawn') or (z.status = 'withdrawn' and y.id = b.pid))) has,
      exists (select 1 from acad.course_prerequisite q where q.course_id = b.course_id) and app.prereq_missing(b.sid, b.course_id) is not null lacks,
      (select g.max_credits_per_semester from public.programme g where g.id = b.programme_id) max_cr
      from best b),
  queue as (
    select j.*, row_number() over (partition by j.pid order by j.sid) n_pc, row_number() over (partition by j.course_id order by j.sid) n_c, sum(j.credits) over (partition by j.sid order by j.grp) run_cr
      from judged j where not j.has and not j.lacks),
  used as (select x.pid, app.seats_used(p_semester, x.pid) u from (select distinct q.pid from queue q where q.seat_limit is not null) x),
  shared as (select x.course_id, app.shared_seats_used(p_semester, x.course_id) u from (select distinct q.course_id from queue q where q.shared_seat_limit is not null) x),
  held as (select z.student_id sid, sum(co.credits) cr from acad.course_registration z join acad.programme_course y on y.id = z.programme_course_id join acad.course co on co.id = y.course_id
            where z.semester_id = p_semester and z.status not in ('dropped', 'withdrawn') and z.student_id in (select q.sid from queue q where q.max_cr is not null) group by 1)
  select j.sid, j.rid, j.pid, case when j.slip = 'registered' then 'registered' else 'approved' end,
    case when j.has then 'has' when j.lacks then 'needs'
         when (j.seat_limit is not null and q.n_pc + coalesce(u.u, 0) > j.seat_limit) or (j.shared_seat_limit is not null and q.n_c + coalesce(h.u, 0) > j.shared_seat_limit) then 'full'
         when j.max_cr is not null and coalesce(hd.cr, 0) + q.run_cr > j.max_cr then 'credits' else 'place' end
    from judged j left join queue q on q.sid = j.sid and q.pid = j.pid left join used u on u.pid = j.pid left join shared h on h.course_id = j.course_id left join held hd on hd.sid = j.sid;
$$;

create or replace function app.group_rules_apply(p_semester bigint, p_students bigint[] default null) returns int language plpgsql security definer set search_path = '' as $$
declare s public.semester; x record; n int := 0;
begin
  select * into s from public.semester where id = p_semester;
  if s.id is null or not exists (select 1 from acad.group_rule g where g.school_id = s.school_id) then return 0; end if;
  if s.elective_mode = 'preference' and s.electives_allotted_at is null then return 0; end if;   -- the rankings are allotted first
  -- the same seat locks as registering a course: shared courses first, then programme courses, in order
  for x in select distinct co.id from acad.group_rule g join acad.programme_course pc on pc.id = g.programme_course_id join acad.course co on co.id = pc.course_id where g.school_id = s.school_id and co.shared_seat_limit is not null order by co.id loop
    perform pg_advisory_xact_lock(hashtextextended('course_shared:' || p_semester || ':' || x.id, 0)); end loop;
  for x in select distinct pc.id from acad.group_rule g join acad.programme_course pc on pc.id = g.programme_course_id where g.school_id = s.school_id and pc.seat_limit is not null order by pc.id loop
    perform pg_advisory_xact_lock(hashtextextended('course_seat:' || p_semester || ':' || x.id, 0)); end loop;
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status)
  select s.school_id, s.id, m.student_id, m.pc_id, m.status from app.group_rule_matches(p_semester, p_students) m where m.state = 'place'
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status, drop_reason = null where acad.course_registration.status = 'dropped';
  get diagnostics n = row_count;
  return n;
end $$;

/* a changed language: this semester's language course goes with it (never one with a result), then the rules place again */
create or replace function app.language_sync(p_student bigint) returns void language plpgsql security definer set search_path = '' as $$
declare v_sem bigint;
begin
  select m.id into v_sem from public.semester m join public.student k on k.school_id = m.school_id where k.id = p_student and m.is_current;
  if v_sem is null then return; end if;
  update acad.course_registration r set status = 'dropped', drop_reason = 'Another language chosen'
    from acad.programme_course pc
   where pc.id = r.programme_course_id and r.semester_id = v_sem and r.student_id = p_student and r.status in ('registered', 'approved') and not r.is_repeat
     and exists (select 1 from acad.group_rule g where g.programme_course_id = pc.id and g.language is not null)
     and not exists (select 1 from acad.group_rule g join acad.student_language l on l.student_id = p_student and lower(l.language) = lower(g.language) where g.programme_course_id = pc.id)
     and not exists (select 1 from exam.course_result z where z.semester_id = v_sem and z.student_id = p_student and z.course_id = pc.course_id);
  if exists (select 1 from acad.course_registration r where r.semester_id = v_sem and r.student_id = p_student and r.status in ('registered', 'approved', 'dropped')) then
    perform app.group_rules_apply(v_sem, array[p_student]); end if;
end $$;

/* ---- the office ---- */
create or replace function public.group_rules() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester;
begin
  if not app.group_rules_staff() then return null; end if;
  select * into s from public.semester where school_id = v_school and is_current;
  return jsonb_build_object('semester_id', s.id, 'ranked', coalesce(s.elective_mode = 'preference' and s.electives_allotted_at is null, false),
    'languages', coalesce((select jsonb_agg(distinct l.language) from acad.student_language l where l.school_id = v_school), '[]'::jsonb),
    'rules', coalesce((with m as materialized (select x.rule_id, x.state, count(*) n from app.group_rule_matches(s.id) x group by 1, 2)
      select jsonb_agg(jsonb_build_object('id', g.id, 'programme_course_id', pc.id, 'programme_id', pc.programme_id, 'programme', p.name, 'semester_no', pc.semester_no, 'group', pc.elective_group, 'course', c.name, 'code', c.code,
          'section_id', g.section_id, 'section', (select cl.name || '-' || sec.name from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = g.section_id),
          'specialisation_id', g.specialisation_id, 'specialisation', (select z.name from acad.specialisation z where z.id = g.specialisation_id), 'language', g.language,
          'now', s.id is not null and app.term_no(s.kind) is not null and app.same_term(pc.semester_no, s.kind),
          'counts', coalesce((select jsonb_object_agg(m.state, m.n) from m where m.rule_id = g.id), '{}'::jsonb)) order by p.name, pc.semester_no, pc.elective_group, c.name, g.id)
      from acad.group_rule g join acad.programme_course pc on pc.id = g.programme_course_id join acad.course c on c.id = pc.course_id join public.programme p on p.id = pc.programme_id where g.school_id = v_school), '[]'::jsonb));
end $$;

create or replace function public.group_rule_save(p_id bigint, p jsonb) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); pc acad.programme_course; v_id bigint; v_lang text := nullif(btrim(coalesce(p ->> 'language', '')), ''); v_sec bigint := (p ->> 'section_id')::bigint; v_spec bigint := (p ->> 'specialisation_id')::bigint;
begin
  if not app.group_rules_staff() then raise exception 'Only the office can change these rules'; end if;
  select * into pc from acad.programme_course where id = (p ->> 'programme_course_id')::bigint and school_id = v_school;
  if pc.id is null then raise exception 'Choose the course'; end if;
  if pc.elective_group is null then raise exception 'Everyone takes a compulsory course: choose a course of a choice group'; end if;
  if v_sec is not null and not exists (select 1 from public.section sec join public.class c on c.id = sec.class_id where sec.id = v_sec and sec.school_id = v_school and c.programme_id = pc.programme_id and c.year_no = app.year_of_sem(pc.semester_no)) then
    raise exception 'That section does not study this course'; end if;
  if v_spec is not null and not exists (select 1 from acad.specialisation z where z.id = v_spec and z.programme_id = pc.programme_id) then raise exception 'That specialisation is in another programme'; end if;
  if v_lang is not null and char_length(v_lang) not between 2 and 40 then raise exception 'Give the language (2 to 40 letters)'; end if;
  if exists (select 1 from acad.group_rule g where g.programme_course_id = pc.id and g.section_id is not distinct from v_sec and g.specialisation_id is not distinct from v_spec and lower(g.language) is not distinct from lower(v_lang) and g.id is distinct from p_id) then raise exception 'This rule is already there'; end if;
  if p_id is null then
    insert into acad.group_rule (school_id, programme_course_id, section_id, specialisation_id, language) values (v_school, pc.id, v_sec, v_spec, v_lang) returning id into v_id;
  else
    update acad.group_rule set programme_course_id = pc.id, section_id = v_sec, specialisation_id = v_spec, language = v_lang where id = p_id and school_id = v_school returning id into v_id;
    if v_id is null then raise exception 'Unknown rule'; end if;
  end if;
  perform app.grad_audit(v_school, case when p_id is null then 'added' else 'changed' end, 'Course group rule', v_id, (select c.code || ' ' || c.name from acad.course c where c.id = pc.course_id));
  return v_id;
end $$;

create or replace function public.group_rule_remove(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.group_rules_staff() then raise exception 'Only the office can change these rules'; end if;
  delete from acad.group_rule where id = p_id and school_id = v_school;
  if not found then raise exception 'Unknown rule'; end if;
  perform app.grad_audit(v_school, 'removed', 'Course group rule', p_id, 'Course group rule');
end $$;

/* everyone who matches a rule and has no course in the group yet */
create or replace function public.group_rules_run() returns int language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; n int;
begin
  if not app.group_rules_staff() then raise exception 'Only the office can place students'; end if;
  select * into s from public.semester where school_id = v_school and is_current;
  if s.id is null then raise exception 'No current semester'; end if;
  if s.elective_mode = 'preference' and s.electives_allotted_at is null then raise exception 'Electives this semester are allotted from the students'' rankings: allot them first'; end if;
  n := app.group_rules_apply(s.id);
  if n > 0 then perform app.grad_audit(v_school, 'added', 'Course group rule', s.id, n || ' students placed in course groups'); end if;
  return n;
end $$;

create or replace function public.language_students(p_programme bigint) returns table (student_id bigint, name text, admission_no text, section text, year_no int, language text, own_choice boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.group_rules_staff() then raise exception 'Not allowed'; end if;
  return query select st.id, st.full_name, st.admission_no, c.name || '-' || sec.name, c.year_no::int, l.language, l.student_id is not null and l.set_by is null
    from public.student_enrollment e join public.student st on st.id = e.student_id join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id left join acad.student_language l on l.student_id = st.id
   where e.school_id = public.current_school_id() and e.academic_year_id = app.current_year_id() and e.status = 'active' and c.programme_id = p_programme
   order by c.year_no, sec.name, st.full_name limit 5000;
end $$;

create or replace function public.language_set(p_students bigint[], p_language text) returns int language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_lang text := nullif(btrim(coalesce(p_language, '')), ''); v_id bigint; n int := 0;
begin
  if not app.group_rules_staff() then raise exception 'Only the office can change this'; end if;
  if cardinality(coalesce(p_students, '{}')) = 0 or cardinality(p_students) > 500 then raise exception 'Choose 1 to 500 students'; end if;
  if v_lang is not null and char_length(v_lang) not between 2 and 40 then raise exception 'Give the language (2 to 40 letters)'; end if;
  if exists (select 1 from unnest(p_students) x where not exists (select 1 from public.student k where k.id = x and k.school_id = v_school)) then raise exception 'Unknown student'; end if;
  foreach v_id in array p_students loop
    if v_lang is null then delete from acad.student_language where student_id = v_id;
    else insert into acad.student_language (student_id, school_id, language, set_by) values (v_id, v_school, v_lang, app.my_staff_id())
      on conflict (student_id) do update set language = excluded.language, set_by = excluded.set_by, set_at = now() where lower(acad.student_language.language) <> lower(excluded.language); end if;
    if found then n := n + 1; perform app.language_sync(v_id); end if;
  end loop;
  if n > 0 then perform app.grad_audit(v_school, 'changed', 'Language choice', null, n || ' students: ' || coalesce(v_lang, 'none')); end if;
  return n;
end $$;

/* ---- the student: the languages their programme's rules know ---- */
create or replace function public.my_language(p_student bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_opts jsonb; s public.semester; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (app.owns_student(p_student) or public.staff_sees_student(p_student)) or not exists (select 1 from public.student k where k.id = p_student and k.school_id = public.current_school_id()) then return null; end if;
  select jsonb_agg(distinct g.language) into v_opts from acad.group_rule g join acad.programme_course pc on pc.id = g.programme_course_id where g.language is not null and pc.programme_id = app.student_programme(p_student);
  if v_opts is null then return null; end if;
  select * into s from public.semester where school_id = public.current_school_id() and is_current;
  return jsonb_build_object('language', (select l.language from acad.student_language l where l.student_id = p_student), 'options', v_opts,
    'open', not exists (select 1 from acad.semester_registration r where r.semester_id = s.id and r.student_id = p_student and r.status = 'approved')
            and (coalesce(s.add_drop_until, s.registration_closes) is null or v_today <= coalesce(s.add_drop_until, s.registration_closes))
            and not exists (select 1 from acad.student_language l where l.student_id = p_student and l.set_by is not null));
end $$;
create or replace function public.choose_language(p_student bigint, p_language text) returns void language plpgsql security definer set search_path = '' as $$
declare j jsonb; v_lang text;
begin
  if not app.owns_student(p_student) or not app.not_device() then raise exception 'Not allowed'; end if;
  j := public.my_language(p_student);
  select x into v_lang from jsonb_array_elements_text(coalesce(j -> 'options', '[]'::jsonb)) x where lower(x) = lower(btrim(coalesce(p_language, ''))) limit 1;
  if v_lang is null then raise exception 'Choose one of the languages'; end if;
  if not (j ->> 'open')::boolean then raise exception 'It cannot be changed any more. Ask the office.'; end if;
  insert into acad.student_language (student_id, school_id, language) values (p_student, public.current_school_id(), v_lang)
  on conflict (student_id) do update set language = excluded.language, set_by = null, set_at = now();
  perform app.language_sync(p_student);
end $$;

revoke all on function app.group_rules_staff(), app.group_rule_matches(bigint, bigint[]), app.group_rules_apply(bigint, bigint[]), app.language_sync(bigint) from public, anon, authenticated;
revoke all on function public.group_rules(), public.group_rule_save(bigint, jsonb), public.group_rule_remove(bigint), public.group_rules_run(), public.language_students(bigint), public.language_set(bigint[], text), public.my_language(bigint), public.choose_language(bigint, text) from public, anon;
grant execute on function public.group_rules(), public.group_rule_save(bigint, jsonb), public.group_rule_remove(bigint), public.group_rules_run(), public.language_students(bigint), public.language_set(bigint[], text), public.my_language(bigint), public.choose_language(bigint, text) to authenticated;

/* a student who registers for the semester is placed at once */
do $$
declare d text := replace(pg_get_functiondef('public.register_for_semester'::regproc), E'\r', ''); a text := 'get diagnostics n = row_count;';
begin
  if position('app.group_rules_apply(s.id, array[p_student])' in d) > 0 then return; end if;   -- run again: already there
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'register_for_semester is not as expected'; end if;
  execute replace(d, a, a || E'\n  perform app.group_rules_apply(s.id, array[p_student]);   -- 1121: course groups by rule');
end $$;
notify pgrst, 'reload schema';
