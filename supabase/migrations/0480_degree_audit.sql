-- =============================================================================
-- 0480: graduation, part 1 - degree audit (colleges and universities only).
--   * graduation rules per programme: degree title, total credits, minimum CGPA,
--     "no active backlogs", "every core course of the programme is compulsory",
--     credit categories (by course type inside the programme, open electives =
--     courses outside the programme, MOOC credits), extra compulsory courses, and
--     extra conditions (internship, project...) ticked per student.
--   * a graduation batch = a programme's final-year class in an academic year.
--   * degree_audit(batch): one set-based pass for the whole batch. Credits, CGPA
--     and backlogs follow student_standing / student_backlogs exactly: the latest
--     counted attempt of each course, fail_counts_in_gpa of the programme's scheme,
--     a withdrawn (W) course with no pass counts as a backlog.
--   * MOOC credits come from app.grad_mooc_credits(), late-bound so the MOOC
--     tables (another migration) can be read once they exist.
-- Who: the office (Registrar), the head, the Controller of Examinations and deputy
-- write; exam staff, deans, HoDs, programme coordinators, deputy heads and
-- Management read; the student reads their own audit.
-- =============================================================================
begin;

-- ---- who -------------------------------------------------------------------------
create or replace function app.grad_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_higher_ed(public.current_school_id())
     and not coalesce(app.is_management(), false)
     and (coalesce(app.is_office(), false) or coalesce(app.is_head(), false) or app.my_access_types() && array['exams_head', 'exams_deputy']);
$$;
create or replace function app.grad_reader() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_higher_ed(public.current_school_id())
     and (app.grad_admin() or coalesce(app.is_management(), false)
          or app.my_access_types() && array['exams_staff', 'dean', 'dept_head', 'programme_coord', 'deputy_head', 'registrar']);
$$;
revoke all on function app.grad_admin(), app.grad_reader() from public, anon;
grant execute on function app.grad_admin(), app.grad_reader() to authenticated;
create or replace function public.grad_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('admin', app.grad_admin(), 'reader', app.grad_reader());
$$;
revoke all on function public.grad_access() from public, anon;
grant execute on function public.grad_access() to authenticated;

-- one summary line in the change history for a bulk action (row triggers are quiet then)
create or replace function app.grad_audit(p_school bigint, p_action text, p_entity text, p_id bigint, p_label text, p_fields text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  select p.full_name into v_name from public.profile p where p.id = auth.uid();
  insert into public.audit_log (school_id, actor_id, actor_name, action, entity, entity_id, label, fields)
  values (p_school, auth.uid(), coalesce(v_name, case when auth.uid() is null then 'Eternity or system' else 'Unknown user' end),
          p_action, p_entity, p_id::text, left(p_label, 160), coalesce(p_fields, '{}'));
end $$;
revoke all on function app.grad_audit(bigint, text, text, bigint, text, text[]) from public, anon, authenticated;

-- ---- tables ------------------------------------------------------------------------
create table if not exists public.graduation_rule (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id    bigint not null unique references public.programme(id) on delete cascade,
  degree_title    text check (degree_title is null or char_length(degree_title) between 1 and 160),
  total_credits   numeric(6,1) check (total_credits is null or total_credits between 0 and 1000),
  min_cgpa        numeric(4,2) check (min_cgpa is null or min_cgpa between 0 and 10),
  no_backlogs     boolean not null default true,
  core_mandatory  boolean not null default true,
  updated_at      timestamptz not null default now()
);
create table if not exists public.graduation_rule_category (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id  bigint not null references public.programme(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 60),
  match         text not null default 'kinds' check (match in ('kinds', 'open', 'mooc')),
  kinds         text[] not null default '{}',
  min_credits   numeric(6,1) not null check (min_credits between 0 and 1000),
  unique (programme_id, name),
  check (match <> 'kinds' or cardinality(kinds) > 0)
);
create table if not exists public.graduation_rule_course (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id  bigint not null references public.programme(id) on delete cascade,
  course_id     bigint not null references public.course(id) on delete cascade,
  unique (programme_id, course_id)
);
create table if not exists public.graduation_rule_extra (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id  bigint not null references public.programme(id) on delete cascade,
  label         text not null check (char_length(label) between 1 and 80),
  unique (programme_id, label)
);
create table if not exists public.graduation_extra_status (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  extra_id    bigint not null references public.graduation_rule_extra(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  met         boolean not null,
  note        text check (note is null or char_length(note) <= 200),
  decided_by  bigint references public.staff(id) on delete set null,
  decided_at  timestamptz not null default now(),
  unique (extra_id, student_id)
);
create index if not exists idx_grad_extra_status_student on public.graduation_extra_status (student_id);
create table if not exists public.graduation_batch (
  id                bigint generated always as identity primary key,
  school_id         bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id      bigint not null references public.programme(id) on delete cascade,
  class_id          bigint not null references public.class(id) on delete cascade,
  academic_year_id  bigint not null references public.academic_year(id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 80),
  created_at        timestamptz not null default now(),
  unique (class_id, academic_year_id)
);

-- references stay inside the institution, and only colleges and universities
create or replace function app.grad_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Graduation is for colleges and universities'; end if;
  if tg_table_name in ('graduation_rule', 'graduation_rule_category', 'graduation_rule_course', 'graduation_rule_extra', 'graduation_batch') then
    if not exists (select 1 from public.programme p where p.id = new.programme_id and p.school_id = new.school_id) then raise exception 'That programme is not at this institution'; end if;
  end if;
  if tg_table_name = 'graduation_rule_course' then
    if not exists (select 1 from public.course c where c.id = new.course_id and c.school_id = new.school_id) then raise exception 'That course is not at this institution'; end if;
  end if;
  if tg_table_name = 'graduation_rule_category' then
    if new.match <> 'kinds' then new.kinds := '{}'; end if;
    if exists (select 1 from unnest(new.kinds) k where k not in ('core', 'elective', 'lab', 'aec', 'sec', 'vac', 'project')) then
      raise exception 'Course types are core, elective, lab, aec, sec, vac or project';
    end if;
  end if;
  if tg_table_name = 'graduation_batch' then
    if not exists (select 1 from public.class c where c.id = new.class_id and c.school_id = new.school_id and c.programme_id = new.programme_id) then
      raise exception 'Choose a year batch (class) of this programme';
    end if;
    if not exists (select 1 from public.academic_year y where y.id = new.academic_year_id and y.school_id = new.school_id) then raise exception 'That year is not at this institution'; end if;
  end if;
  if tg_table_name = 'graduation_extra_status' then
    if not exists (select 1 from public.graduation_rule_extra x where x.id = new.extra_id and x.school_id = new.school_id)
       or not exists (select 1 from public.student s where s.id = new.student_id and s.school_id = new.school_id) then
      raise exception 'That student or condition is not at this institution';
    end if;
  end if;
  if tg_table_name = 'graduation_rule' then new.updated_at := now(); end if;
  return new;
end $$;
revoke all on function app.grad_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['graduation_rule', 'graduation_rule_category', 'graduation_rule_course', 'graduation_rule_extra', 'graduation_extra_status', 'graduation_batch'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop trigger if exists trg_grad_guard on public.%I', t);
    execute format('create trigger trg_grad_guard before insert or update on public.%I for each row execute function app.grad_guard()', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, trigger, references on public.%I from authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- rules and batches: readers read, the graduation admins write
do $$ declare t text; begin
  foreach t in array array['graduation_rule', 'graduation_rule_category', 'graduation_rule_course', 'graduation_rule_extra', 'graduation_batch'] loop
    execute format('drop policy if exists grad_read on public.%I', t);
    execute format('create policy grad_read on public.%I for select to authenticated using ((select app.grad_reader()) or app.my_staff_id() is not null)', t);
    execute format('drop policy if exists grad_write on public.%I', t);
    execute format('create policy grad_write on public.%I for all to authenticated using ((select app.grad_admin())) with check ((select app.grad_admin()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- per-student conditions: written only through set_grad_extra; readers and the student read
revoke insert, update, delete on public.graduation_extra_status from authenticated;
grant select on public.graduation_extra_status to authenticated;
drop policy if exists ges_read on public.graduation_extra_status;
create policy ges_read on public.graduation_extra_status for select to authenticated
  using ((select app.grad_reader()) or app.owns_student(student_id));

-- change history
do $$ declare t record; begin
  for t in select * from (values ('graduation_rule', 'Graduation rule'), ('graduation_rule_category', 'Graduation credit category'),
      ('graduation_rule_course', 'Compulsory course for graduation'), ('graduation_rule_extra', 'Graduation condition'),
      ('graduation_extra_status', 'Graduation condition for a student'), ('graduation_batch', 'Graduation batch')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---- MOOC credits (late-bound) -------------------------------------------------------
-- Returns MOOC credits per student that are NOT already in course_result. Until the
-- MOOC credit tables exist this returns nothing; it is redefined once they do.
create or replace function app.grad_mooc_credits(p_students bigint[])
returns table (student_id bigint, credits numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  return;
end $$;
revoke all on function app.grad_mooc_credits(bigint[]) from public, anon, authenticated;

-- ---- the students of a batch ------------------------------------------------------------
-- everyone enrolled in a section of the batch's class that year (graduated ones stay; transferred ones leave)
create or replace function app.grad_batch_students(p_batch bigint) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct e.student_id), '{}')
  from public.graduation_batch b
  join public.section sec on sec.class_id = b.class_id
  join public.student_enrollment e on e.section_id = sec.id and e.academic_year_id = b.academic_year_id
  join public.student st on st.id = e.student_id and st.status <> 'transferred'
  where b.id = p_batch;
$$;
revoke all on function app.grad_batch_students(bigint) from public, anon, authenticated;

-- ---- the audit (no permission checks: callers check) --------------------------------------
create or replace function app.degree_audit_rows(p_students bigint[])
returns table (student_id bigint, full_name text, admission_no text, reg_no text, programme_id bigint, programme_code text, degree_title text,
               credits_earned numeric, credits_required numeric, cgpa numeric, min_cgpa numeric, backlogs int,
               categories jsonb, missing_courses jsonb, extras jsonb, eligible boolean, reasons text[])
language plpgsql stable security definer set search_path = '' as $fn$
begin
  -- dynamic so the plan sees the real list of students (a generic plan is far slower for a whole batch)
  return query execute $q$
  with st as (
    select s.id sid, s.full_name, s.admission_no, s.university_reg_no, pe.programme_id, pe.fail_counts
    from public.student s
    cross join lateral (
      select c.programme_id, coalesce(es.fail_counts_in_gpa, true) fail_counts
      from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      left join public.programme p on p.id = c.programme_id left join public.eval_scheme es on es.id = p.eval_scheme_id
      where e.student_id = s.id and c.programme_id is not null
      order by (e.status = 'active') desc, e.academic_year_id desc limit 1) pe
    where s.id in (select unnest($1))),
  -- latest counted attempt of each course (as student_standing)
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.point, cr.passed
    from public.course_result cr
    where cr.student_id in (select unnest($1)) and cr.counts
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  -- backlogs (as student_backlogs): latest of counted or withdrawn attempts not passed, and never passed
  latw as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
    from public.course_result cr
    where cr.student_id in (select unnest($1)) and (cr.counts or cr.grade = 'W')
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  passed_any as (select distinct cr.student_id, cr.course_id from public.course_result cr where cr.student_id in (select unnest($1)) and cr.counts and cr.passed),
  bl as (
    select w.student_id, count(*)::int n from latw w
    left join passed_any p on p.student_id = w.student_id and p.course_id = w.course_id
    where not w.passed and p.student_id is null
    group by w.student_id),
  mooc as (select m.student_id, sum(m.credits) credits from app.grad_mooc_credits($1) m group by m.student_id),
  std as (
    select st.sid,
      round(sum(l.credits * l.point) filter (where l.passed or st.fail_counts) / nullif(sum(l.credits) filter (where l.passed or st.fail_counts), 0), 2) cgpa,
      coalesce(sum(l.credits) filter (where l.passed), 0) earned
    from st left join lat l on l.student_id = st.sid group by st.sid),
  -- passed courses with their type and whether they belong to the student's programme
  pc_passed as (
    select l.student_id, l.credits, c.kind, (pc.id is not null) in_prog
    from lat l join st on st.sid = l.student_id join public.course c on c.id = l.course_id
    left join public.programme_course pc on pc.programme_id = st.programme_id and pc.course_id = l.course_id
    where l.passed),
  catsum as (
    select x.student_id, g.id gid, sum(x.credits) earned
    from pc_passed x join st on st.sid = x.student_id
    join public.graduation_rule_category g on g.programme_id = st.programme_id
      and ((g.match = 'open' and not x.in_prog) or (g.match = 'kinds' and x.in_prog and x.kind = any(g.kinds)))
    group by x.student_id, g.id),
  cats as (
    select st.sid, jsonb_agg(jsonb_build_object('name', g.name, 'match', g.match, 'required', g.min_credits,
             'earned', case when g.match = 'mooc' then coalesce(m.credits, 0) else coalesce(cs.earned, 0) end) order by g.id) j
    from st join public.graduation_rule_category g on g.programme_id = st.programme_id
    left join catsum cs on cs.student_id = st.sid and cs.gid = g.id
    left join mooc m on m.student_id = st.sid
    group by st.sid),
  need as (
    select st.sid, pc.course_id from st join public.graduation_rule r on r.programme_id = st.programme_id and r.core_mandatory
      join public.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null
    union
    select st.sid, rc.course_id from st join public.graduation_rule_course rc on rc.programme_id = st.programme_id),
  miss as (
    select n.sid, jsonb_agg(jsonb_build_object('course_id', c.id, 'code', c.code, 'name', c.name) order by c.code) j, count(*)::int k
    from need n join public.course c on c.id = n.course_id
    left join passed_any p on p.student_id = n.sid and p.course_id = n.course_id
    where p.student_id is null
    group by n.sid),
  ext as (
    select st.sid, jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label, 'met', coalesce(s.met, false), 'note', s.note) order by x.id) j,
           count(*) filter (where not coalesce(s.met, false))::int open_n
    from st join public.graduation_rule_extra x on x.programme_id = st.programme_id
    left join public.graduation_extra_status s on s.extra_id = x.id and s.student_id = st.sid
    group by st.sid),
  res as (
    select st.*, p.code pcode, r.id rule_id, r.degree_title, r.total_credits, r.min_cgpa, r.no_backlogs,
      std.earned + coalesce(m.credits, 0) earned, std.cgpa, coalesce(bl.n, 0) backlogs,
      coalesce(cats.j, '[]'::jsonb) cats, coalesce(miss.j, '[]'::jsonb) miss, coalesce(miss.k, 0) miss_n,
      coalesce(ext.j, '[]'::jsonb) ext, coalesce(ext.open_n, 0) ext_open
    from st join std on std.sid = st.sid
    left join public.programme p on p.id = st.programme_id
    left join public.graduation_rule r on r.programme_id = st.programme_id
    left join mooc m on m.student_id = st.sid
    left join bl on bl.student_id = st.sid
    left join cats on cats.sid = st.sid
    left join miss on miss.sid = st.sid
    left join ext on ext.sid = st.sid),
  why as (
    select res.*, array_remove(array[
      case when res.rule_id is null then 'No graduation rules for this programme yet' end,
      case when res.total_credits is not null and res.earned < res.total_credits then 'Credits ' || trim(to_char(res.earned, 'FM9999990.0')) || ' of ' || trim(to_char(res.total_credits, 'FM9999990.0')) end,
      case when res.min_cgpa is not null and coalesce(res.cgpa, 0) < res.min_cgpa then 'CGPA ' || coalesce(res.cgpa::text, 'none') || ', needs ' || res.min_cgpa end,
      case when res.rule_id is not null and res.no_backlogs and res.backlogs > 0 then res.backlogs || ' active backlog' || case when res.backlogs > 1 then 's' else '' end end,
      case when res.miss_n > 0 then res.miss_n || ' compulsory course' || case when res.miss_n > 1 then 's' else '' end || ' not passed' end,
      case when res.ext_open > 0 then res.ext_open || ' condition' || case when res.ext_open > 1 then 's' else '' end || ' not met' end]
      || coalesce((select array_agg(c ->> 'name' || ' credits ' || (c ->> 'earned') || ' of ' || (c ->> 'required'))
                   from jsonb_array_elements(res.cats) c where (c ->> 'earned')::numeric < (c ->> 'required')::numeric), '{}'), null) reasons
    from res)
  select why.sid, why.full_name, why.admission_no, why.university_reg_no, why.programme_id, why.pcode, why.degree_title,
         why.earned, why.total_credits, why.cgpa, why.min_cgpa, why.backlogs, why.cats, why.miss, why.ext,
         cardinality(why.reasons) = 0, why.reasons
  from why order by why.full_name
$q$ using p_students;
end $fn$;
revoke all on function app.degree_audit_rows(bigint[]) from public, anon, authenticated;

-- ---- the screens ------------------------------------------------------------------------
-- a batch's audit (graduation readers)
create or replace function public.degree_audit(p_batch bigint)
returns table (student_id bigint, full_name text, admission_no text, reg_no text, programme_id bigint, programme_code text, degree_title text,
               credits_earned numeric, credits_required numeric, cgpa numeric, min_cgpa numeric, backlogs int,
               categories jsonb, missing_courses jsonb, extras jsonb, eligible boolean, reasons text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.grad_reader() then raise exception 'Only the Registrar, the exam cell or the head see degree audits'; end if;
  if not exists (select 1 from public.graduation_batch b where b.id = p_batch and b.school_id = public.current_school_id()) then raise exception 'Unknown batch'; end if;
  return query select * from app.degree_audit_rows(app.grad_batch_students(p_batch));
end $$;
revoke all on function public.degree_audit(bigint) from public, anon;
grant execute on function public.degree_audit(bigint) to authenticated;

-- one student's own audit (the student, or staff who see them)
create or replace function public.student_degree_audit(p_student bigint)
returns table (student_id bigint, full_name text, admission_no text, reg_no text, programme_id bigint, programme_code text, degree_title text,
               credits_earned numeric, credits_required numeric, cgpa numeric, min_cgpa numeric, backlogs int,
               categories jsonb, missing_courses jsonb, extras jsonb, eligible boolean, reasons text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(public.current_school_id()) then return; end if;
  if not exists (select 1 from public.student s where s.id = p_student and s.school_id = public.current_school_id()) then return; end if;
  if not (app.owns_student(p_student) or app.grad_reader() or public.staff_sees_student(p_student)) then return; end if;
  return query select * from app.degree_audit_rows(array[p_student]);
end $$;
revoke all on function public.student_degree_audit(bigint) from public, anon;
grant execute on function public.student_degree_audit(bigint) to authenticated;

-- tick a condition (internship, project...) for students of the institution
create or replace function public.set_grad_extra(p_extra bigint, p_students bigint[], p_met boolean, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n int; v_label text;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head record graduation conditions'; end if;
  select label into v_label from public.graduation_rule_extra where id = p_extra and school_id = v_school;
  if v_label is null then raise exception 'Unknown condition'; end if;
  if exists (select 1 from unnest(p_students) x where not exists (select 1 from public.student s where s.id = x and s.school_id = v_school)) then
    raise exception 'A student is not at this institution';
  end if;
  perform set_config('audit.quiet', 'on', true);
  insert into public.graduation_extra_status (school_id, extra_id, student_id, met, note, decided_by)
  select v_school, p_extra, x, p_met, left(nullif(trim(coalesce(p_note, '')), ''), 200), app.my_staff_id() from unnest(p_students) x
  on conflict (extra_id, student_id) do update set met = excluded.met, note = excluded.note, decided_by = excluded.decided_by, decided_at = now();
  get diagnostics n = row_count;
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Graduation condition for students', p_extra,
    v_label || ': ' || case when p_met then 'met' else 'not met' end || ' for ' || n || ' student' || case when n = 1 then '' else 's' end, array['met']);
  return n;
end $$;
revoke all on function public.set_grad_extra(bigint, bigint[], boolean, text) from public, anon;
grant execute on function public.set_grad_extra(bigint, bigint[], boolean, text) to authenticated;

-- a student's graduation batch (latest), for their own screen
create or replace function public.my_graduation_batch(p_student bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select b.id from public.graduation_batch b
  join public.section sec on sec.class_id = b.class_id
  join public.student_enrollment e on e.section_id = sec.id and e.academic_year_id = b.academic_year_id and e.student_id = p_student
  where b.school_id = public.current_school_id() and (app.owns_student(p_student) or app.grad_reader())
  order by b.academic_year_id desc limit 1;
$$;
revoke all on function public.my_graduation_batch(bigint) from public, anon;
grant execute on function public.my_graduation_batch(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
