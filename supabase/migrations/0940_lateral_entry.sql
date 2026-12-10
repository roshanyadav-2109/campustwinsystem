-- =============================================================================
-- 0940: lateral entry and credit transfer (colleges and universities only).
--   Before this, a diploma holder who joins in semester 3 came out of the degree audit short of
--   credits and missing every year-1 core course: a wrong "not eligible".
--   * acad.student_entry: a student who joined late: lateral entry or transfer, and the semester they joined in.
--   * acad.lateral_rule: per programme and entry semester, the credits counted as exempt. With no rule (or no
--     number) the exemption is automatic: the programme's courses before the entry semester (core courses one by
--     one, each elective group once at its largest credits).
--   * acad.bridge_course: courses a lateral entrant must pass (they don't count towards the degree's credits).
--   * acad.credit_transfer: credits a transfer student brings, optionally as an equivalent course here.
--   * app.entry_credit_rows(): those credits per student; app.degree_audit_rows() counts them (credits,
--     categories, compulsory courses) and asks for the bridge courses. CGPA is still only from courses taken here.
-- Who: the graduation admins (office, head, Controller of Examinations and deputy) write through functions;
-- graduation readers and staff who see the student read; the student reads their own.
-- =============================================================================
begin;

create table if not exists acad.student_entry (
  student_id      bigint primary key references public.student(id) on delete cascade,
  school_id       bigint not null references public.school(id) on delete cascade,
  kind            text not null check (kind in ('lateral', 'transfer')),
  entry_semester  smallint not null check (entry_semester between 2 and 20),
  came_from       text check (came_from is null or char_length(came_from) <= 160),
  set_by          bigint references public.staff(id) on delete set null,
  set_at          timestamptz not null default now()
);
create index if not exists idx_student_entry_school on acad.student_entry (school_id);

create table if not exists acad.lateral_rule (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
  programme_id    bigint not null references public.programme(id) on delete cascade,
  entry_semester  smallint not null check (entry_semester between 2 and 20),
  exempt_credits  numeric(6,1) check (exempt_credits is null or exempt_credits between 0 and 1000),
  updated_at      timestamptz not null default now(),
  unique (programme_id, entry_semester)
);
create index if not exists idx_lateral_rule_school on acad.lateral_rule (school_id);

create table if not exists acad.bridge_course (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  programme_id  bigint not null references public.programme(id) on delete cascade,
  course_id     bigint not null references acad.course(id) on delete cascade,
  unique (programme_id, course_id)
);
create index if not exists idx_bridge_course_school on acad.bridge_course (school_id);
create index if not exists idx_bridge_course_course on acad.bridge_course (course_id);

create table if not exists acad.credit_transfer (
  id                bigint generated always as identity primary key,
  school_id         bigint not null references public.school(id) on delete cascade,
  student_id        bigint not null references public.student(id) on delete cascade,
  course_id         bigint references acad.course(id) on delete set null,
  title             text not null check (char_length(title) between 1 and 160),
  credits           numeric(5,1) not null check (credits > 0 and credits <= 100),
  grade             text check (grade is null or char_length(grade) <= 10),
  from_institution  text check (from_institution is null or char_length(from_institution) <= 160),
  added_by          bigint references public.staff(id) on delete set null,
  added_at          timestamptz not null default now()
);
create index if not exists idx_credit_transfer_student on acad.credit_transfer (student_id);
create index if not exists idx_credit_transfer_school on acad.credit_transfer (school_id);
create index if not exists idx_credit_transfer_course on acad.credit_transfer (course_id);
create index if not exists idx_student_entry_setby on acad.student_entry (set_by);
create index if not exists idx_credit_transfer_addedby on acad.credit_transfer (added_by);

-- references stay inside the institution, and only colleges and universities
create or replace function app.entry_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Lateral entry and credit transfer are for colleges and universities'; end if;
  if tg_table_name in ('student_entry', 'credit_transfer') then
    if not exists (select 1 from public.student s where s.id = new.student_id and s.school_id = new.school_id) then raise exception 'That student is not at this institution'; end if;
  end if;
  if tg_table_name in ('lateral_rule', 'bridge_course') then
    if not exists (select 1 from public.programme p where p.id = new.programme_id and p.school_id = new.school_id) then raise exception 'That programme is not at this institution'; end if;
  end if;
  if tg_table_name in ('bridge_course', 'credit_transfer') then
    if new.course_id is not null and not exists (select 1 from acad.course c where c.id = new.course_id and c.school_id = new.school_id) then
      raise exception 'That course is not at this institution';
    end if;
  end if;
  if tg_table_name = 'bridge_course' then
    if exists (select 1 from acad.programme_course pc where pc.programme_id = new.programme_id and pc.course_id = new.course_id) then
      raise exception 'A bridge course is taken on top of the programme: choose a course that is not one of its own';
    end if;
  end if;
  if tg_table_name = 'lateral_rule' then new.updated_at := now(); end if;
  return new;
end $$;
revoke all on function app.entry_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['student_entry', 'lateral_rule', 'bridge_course', 'credit_transfer'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop trigger if exists trg_entry_guard on acad.%I', t);
    execute format('create trigger trg_entry_guard before insert or update on acad.%I for each row execute function app.entry_guard()', t);
    execute format('revoke all on acad.%I from anon, authenticated', t);
    execute format('grant select on acad.%I to authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
  end loop;
end $$;
-- programme rules: anyone on the staff reads them (the screens explain them); the students' own rows: readers, their staff, themselves
drop policy if exists entry_read on acad.lateral_rule;
create policy entry_read on acad.lateral_rule for select to authenticated using ((select app.grad_reader()) or app.my_staff_id() is not null);
drop policy if exists entry_read on acad.bridge_course;
create policy entry_read on acad.bridge_course for select to authenticated using ((select app.grad_reader()) or app.my_staff_id() is not null);
drop policy if exists entry_read on acad.student_entry;
create policy entry_read on acad.student_entry for select to authenticated
  using ((select app.grad_reader()) or app.owns_student(student_id) or public.staff_sees_student(student_id));
drop policy if exists entry_read on acad.credit_transfer;
create policy entry_read on acad.credit_transfer for select to authenticated
  using ((select app.grad_reader()) or app.owns_student(student_id) or public.staff_sees_student(student_id));

do $$ declare t record; begin
  for t in select * from (values ('student_entry', 'Lateral entry or transfer'), ('lateral_rule', 'Lateral entry exemption'),
      ('bridge_course', 'Bridge course'), ('credit_transfer', 'Transferred credits')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on acad.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on acad.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---- credits a late joiner brings ---------------------------------------------------------
-- One row per exempt or transferred piece: course_id (when it stands for a course here), its type, credits and source.
-- A row with course_id = null and kind = null only adds to the total (a fixed exemption's difference, an unmatched transfer).
create or replace function app.entry_credit_rows(p_students bigint[])
returns table (student_id bigint, course_id bigint, kind text, credits numeric, source text)
language sql stable security definer set search_path = '' as $$
  with se as materialized (
    select e.student_id, e.kind ekind, e.entry_semester, pe.programme_id
    from acad.student_entry e
    cross join lateral (
      select c.programme_id from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
      where en.student_id = e.student_id and c.programme_id is not null
      order by (en.status = 'active') desc, en.academic_year_id desc limit 1) pe
    where e.student_id = any(p_students) and e.kind = 'lateral'),
  core as (
    select se.student_id, pc.course_id, c.kind, c.credits
    from se join acad.programme_course pc on pc.programme_id = se.programme_id and pc.semester_no < se.entry_semester and pc.elective_group is null
    join acad.course c on c.id = pc.course_id),
  grp as (
    select distinct on (se.student_id, pc.semester_no, pc.elective_group) se.student_id, null::bigint course_id, c.kind, c.credits
    from se join acad.programme_course pc on pc.programme_id = se.programme_id and pc.semester_no < se.entry_semester and pc.elective_group is not null
    join acad.course c on c.id = pc.course_id
    order by se.student_id, pc.semester_no, pc.elective_group, c.credits desc),
  auto as (select * from core union all select * from grp),
  fixed as (
    select se.student_id, r.exempt_credits - coalesce((select sum(a.credits) from auto a where a.student_id = se.student_id), 0) diff
    from se join acad.lateral_rule r on r.programme_id = se.programme_id and r.entry_semester = se.entry_semester
    where r.exempt_credits is not null)
  select a.student_id, a.course_id, a.kind, a.credits, 'exempt' from auto a
  union all
  select f.student_id, null::bigint, null::text, f.diff, 'exempt' from fixed f where f.diff <> 0
  union all
  select t.student_id, t.course_id, c.kind, t.credits, 'transfer' from acad.credit_transfer t left join acad.course c on c.id = t.course_id
  where t.student_id = any(p_students);
$$;
revoke all on function app.entry_credit_rows(bigint[]) from public, anon, authenticated;

-- bridge courses a lateral entrant must pass: (student, course)
create or replace function app.entry_bridge_rows(p_students bigint[])
returns table (student_id bigint, course_id bigint)
language sql stable security definer set search_path = '' as $$
  select e.student_id, b.course_id
  from acad.student_entry e
  cross join lateral (
    select c.programme_id from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
    where en.student_id = e.student_id and c.programme_id is not null
    order by (en.status = 'active') desc, en.academic_year_id desc limit 1) pe
  join acad.bridge_course b on b.programme_id = pe.programme_id
  where e.student_id = any(p_students) and e.kind = 'lateral';
$$;
revoke all on function app.entry_bridge_rows(bigint[]) from public, anon, authenticated;

-- ---- the degree audit, now counting late joiners' credits ------------------------------------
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
      left join public.programme p on p.id = c.programme_id left join exam.eval_scheme es on es.id = p.eval_scheme_id
      where e.student_id = s.id and c.programme_id is not null
      order by (e.status = 'active') desc, e.academic_year_id desc limit 1) pe
    where s.id in (select unnest($1))),
  -- bridge courses of lateral entrants: must be passed, never counted in credits or CGPA
  brg as materialized (select b.student_id, b.course_id from app.entry_bridge_rows($1) b),
  -- latest counted attempt of each course (as student_standing)
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.point, cr.passed
    from exam.course_result cr
    where cr.student_id in (select unnest($1)) and cr.counts
      and not exists (select 1 from brg where brg.student_id = cr.student_id and brg.course_id = cr.course_id)
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  -- backlogs (as student_backlogs): latest of counted or withdrawn attempts not passed, and never passed
  latw as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
    from exam.course_result cr
    where cr.student_id in (select unnest($1)) and (cr.counts or cr.grade = 'W')
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  passed_any as (select distinct cr.student_id, cr.course_id from exam.course_result cr where cr.student_id in (select unnest($1)) and cr.counts and cr.passed),
  bl as (
    select w.student_id, count(*)::int n from latw w
    left join passed_any p on p.student_id = w.student_id and p.course_id = w.course_id
    where not w.passed and p.student_id is null
    group by w.student_id),
  mooc as (select m.student_id, sum(m.credits) credits from app.grad_mooc_credits($1) m group by m.student_id),
  -- credits a lateral entrant is exempt from, or a transfer student brings (a course passed here is not counted twice)
  ent as materialized (
    select e.* from app.entry_credit_rows($1) e
    where e.course_id is null or not exists (select 1 from passed_any p where p.student_id = e.student_id and p.course_id = e.course_id)),
  entsum as (
    select e.student_id, sum(e.credits) credits,
           max(case when e.source = 'exempt' then 1 else 0 end) has_exempt, sum(e.credits) filter (where e.source = 'exempt') exempt_credits,
           sum(e.credits) filter (where e.source = 'transfer') transfer_credits
    from ent e group by e.student_id),
  std as (
    select st.sid,
      round(sum(l.credits * l.point) filter (where l.passed or st.fail_counts) / nullif(sum(l.credits) filter (where l.passed or st.fail_counts), 0), 2) cgpa,
      coalesce(sum(l.credits) filter (where l.passed), 0) earned
    from st left join lat l on l.student_id = st.sid group by st.sid),
  -- passed courses with their type and whether they belong to the student's programme (exempt and transferred ones too)
  pc_passed as materialized (
    select l.student_id, l.credits, c.kind, (pc.id is not null and not coalesce(pc.open_elective, false)) in_prog
    from lat l join st on st.sid = l.student_id join acad.course c on c.id = l.course_id
    left join acad.programme_course pc on pc.programme_id = st.programme_id and pc.course_id = l.course_id
    where l.passed
    union all
    select e.student_id, e.credits, e.kind,
      e.course_id is null or exists (select 1 from acad.programme_course pc where pc.programme_id = st.programme_id and pc.course_id = e.course_id and not coalesce(pc.open_elective, false))
    from ent e join st on st.sid = e.student_id
    where e.kind is not null),
  catsum as (
    select x.student_id, g.id gid, sum(x.credits) earned
    from pc_passed x join st on st.sid = x.student_id
    join acad.graduation_rule_category g on g.programme_id = st.programme_id
      and ((g.match = 'open' and not x.in_prog) or (g.match = 'kinds' and x.in_prog and x.kind = any(g.kinds)))
    group by x.student_id, g.id),
  cats as (
    select st.sid, jsonb_agg(jsonb_build_object('name', g.name, 'match', g.match, 'required', g.min_credits,
             'earned', case when g.match = 'mooc' then coalesce(m.credits, 0) else coalesce(cs.earned, 0) end) order by g.id) j
    from st join acad.graduation_rule_category g on g.programme_id = st.programme_id
    left join catsum cs on cs.student_id = st.sid and cs.gid = g.id
    left join mooc m on m.student_id = st.sid
    group by st.sid),
  -- shown as information lines in the categories (match 'entry', nothing required)
  entcats as (
    select es.student_id sid,
      case when es.exempt_credits is not null then jsonb_build_array(jsonb_build_object('name', 'Exempt on lateral entry', 'match', 'entry', 'required', 0, 'earned', es.exempt_credits)) else '[]'::jsonb end
      || case when es.transfer_credits is not null then jsonb_build_array(jsonb_build_object('name', 'Transferred in', 'match', 'entry', 'required', 0, 'earned', es.transfer_credits)) else '[]'::jsonb end j
    from entsum es),
  need as (
    select st.sid, pc.course_id from st join acad.graduation_rule r on r.programme_id = st.programme_id and r.core_mandatory
      join acad.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null
    union
    select st.sid, rc.course_id from st join acad.graduation_rule_course rc on rc.programme_id = st.programme_id
    union
    select b.student_id, b.course_id from brg b),
  miss as (
    select n.sid, jsonb_agg(jsonb_build_object('course_id', c.id, 'code', c.code, 'name', c.name) order by c.code) j, count(*)::int k
    from need n join acad.course c on c.id = n.course_id
    left join passed_any p on p.student_id = n.sid and p.course_id = n.course_id
    where p.student_id is null
      and not exists (select 1 from ent e where e.student_id = n.sid and e.course_id = n.course_id)
    group by n.sid),
  ext as (
    select st.sid, jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label, 'met', coalesce(s.met, false), 'note', s.note) order by x.id) j,
           count(*) filter (where not coalesce(s.met, false))::int open_n
    from st join acad.graduation_rule_extra x on x.programme_id = st.programme_id
    left join acad.graduation_extra_status s on s.extra_id = x.id and s.student_id = st.sid
    group by st.sid),
  res as (
    select st.*, p.code pcode, r.id rule_id, r.degree_title, r.total_credits, r.min_cgpa, r.no_backlogs,
      std.earned + coalesce(m.credits, 0) + coalesce(es.credits, 0) earned, std.cgpa, coalesce(bl.n, 0) backlogs,
      coalesce(cats.j, '[]'::jsonb) cats, coalesce(ec.j, '[]'::jsonb) ecats, coalesce(miss.j, '[]'::jsonb) miss, coalesce(miss.k, 0) miss_n,
      coalesce(ext.j, '[]'::jsonb) ext, coalesce(ext.open_n, 0) ext_open
    from st join std on std.sid = st.sid
    left join public.programme p on p.id = st.programme_id
    left join acad.graduation_rule r on r.programme_id = st.programme_id
    left join mooc m on m.student_id = st.sid
    left join entsum es on es.student_id = st.sid
    left join entcats ec on ec.sid = st.sid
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
         why.earned, why.total_credits, why.cgpa, why.min_cgpa, why.backlogs, why.cats || why.ecats, why.miss, why.ext,
         cardinality(why.reasons) = 0, why.reasons
  from why order by why.full_name
$q$ using p_students;
end $fn$;
revoke all on function app.degree_audit_rows(bigint[]) from public, anon, authenticated;

-- ---- writes (graduation admins) -------------------------------------------------------------
-- Mark students as lateral entrants or transfers, or back to regular, by admission number (paste from a list or a file).
-- Rows: {admission_no, kind: lateral|transfer|regular, entry_semester, came_from}. Returns {saved, errors: [text]}.
create or replace function public.set_student_entries(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); r jsonb; v_sid bigint; v_kind text; v_sem int; n int := 0; v_err text[] := '{}'; v_line int := 0;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head mark lateral entry'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'There are no rows'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'At most 2,000 rows at a time'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_line := v_line + 1;
    select s.id into v_sid from public.student s where s.school_id = v_school and s.admission_no = btrim(coalesce(r ->> 'admission_no', ''));
    v_kind := lower(btrim(coalesce(r ->> 'kind', 'lateral')));
    v_sem := case when coalesce(r ->> 'entry_semester', '') ~ '^\s*\d{1,2}\s*$' then (r ->> 'entry_semester')::int end;
    if v_sid is null then v_err := v_err || ('Line ' || v_line || ': no student with admission no ' || coalesce(r ->> 'admission_no', '(blank)')); continue; end if;
    if v_kind = 'regular' then
      delete from acad.student_entry where student_id = v_sid;
      n := n + 1; continue;
    end if;
    if v_kind not in ('lateral', 'transfer') then v_err := v_err || ('Line ' || v_line || ': write lateral, transfer or regular'); continue; end if;
    if v_sem is null or v_sem < 2 or v_sem > 20 then v_err := v_err || ('Line ' || v_line || ': the semester they joined in, 2 or more'); continue; end if;
    insert into acad.student_entry (student_id, school_id, kind, entry_semester, came_from, set_by)
    values (v_sid, v_school, v_kind, v_sem, left(nullif(btrim(coalesce(r ->> 'came_from', '')), ''), 160), app.my_staff_id())
    on conflict (student_id) do update set kind = excluded.kind, entry_semester = excluded.entry_semester,
      came_from = coalesce(excluded.came_from, acad.student_entry.came_from), set_by = excluded.set_by, set_at = now();
    n := n + 1;
  end loop;
  return jsonb_build_object('saved', n, 'errors', to_jsonb(v_err));
end $$;
revoke all on function public.set_student_entries(jsonb) from public, anon;
grant execute on function public.set_student_entries(jsonb) to authenticated;

-- exemption for a programme and entry semester: a number, or null for automatic (the earlier semesters' courses)
create or replace function public.save_lateral_rule(p_programme bigint, p_entry_semester int, p_exempt_credits numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change lateral entry rules'; end if;
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = v_school) then raise exception 'Unknown programme'; end if;
  if p_entry_semester is null or p_entry_semester < 2 or p_entry_semester > 20 then raise exception 'Entry semester is 2 or more'; end if;
  if p_exempt_credits is not null and (p_exempt_credits < 0 or p_exempt_credits > 1000) then raise exception 'Exempt credits between 0 and 1000'; end if;
  insert into acad.lateral_rule (school_id, programme_id, entry_semester, exempt_credits) values (v_school, p_programme, p_entry_semester, p_exempt_credits)
  on conflict (programme_id, entry_semester) do update set exempt_credits = excluded.exempt_credits;
end $$;
revoke all on function public.save_lateral_rule(bigint, int, numeric) from public, anon;
grant execute on function public.save_lateral_rule(bigint, int, numeric) to authenticated;

create or replace function public.remove_lateral_rule(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change lateral entry rules'; end if;
  delete from acad.lateral_rule where id = p_id and school_id = public.current_school_id();
end $$;
revoke all on function public.remove_lateral_rule(bigint) from public, anon;
grant execute on function public.remove_lateral_rule(bigint) to authenticated;

create or replace function public.set_bridge_course(p_programme bigint, p_course bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change bridge courses'; end if;
  if p_on then
    insert into acad.bridge_course (school_id, programme_id, course_id) values (v_school, p_programme, p_course) on conflict (programme_id, course_id) do nothing;
  else
    delete from acad.bridge_course where programme_id = p_programme and course_id = p_course and school_id = v_school;
  end if;
end $$;
revoke all on function public.set_bridge_course(bigint, bigint, boolean) from public, anon;
grant execute on function public.set_bridge_course(bigint, bigint, boolean) to authenticated;

create or replace function public.add_credit_transfer(p_admission_no text, p_title text, p_credits numeric, p_course bigint default null,
  p_grade text default null, p_from text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_sid bigint; v_id bigint;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head record transferred credits'; end if;
  select s.id into v_sid from public.student s where s.school_id = v_school and s.admission_no = btrim(coalesce(p_admission_no, ''));
  if v_sid is null then raise exception 'No student with that admission no'; end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'Name the course they passed elsewhere'; end if;
  if p_credits is null or p_credits <= 0 or p_credits > 100 then raise exception 'Credits between 0 and 100'; end if;
  insert into acad.credit_transfer (school_id, student_id, course_id, title, credits, grade, from_institution, added_by)
  values (v_school, v_sid, p_course, left(btrim(p_title), 160), p_credits, left(nullif(btrim(coalesce(p_grade, '')), ''), 10),
          left(nullif(btrim(coalesce(p_from, '')), ''), 160), app.my_staff_id())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_credit_transfer(text, text, numeric, bigint, text, text) from public, anon;
grant execute on function public.add_credit_transfer(text, text, numeric, bigint, text, text) to authenticated;

create or replace function public.remove_credit_transfer(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head record transferred credits'; end if;
  delete from acad.credit_transfer where id = p_id and school_id = public.current_school_id();
end $$;
revoke all on function public.remove_credit_transfer(bigint) from public, anon;
grant execute on function public.remove_credit_transfer(bigint) to authenticated;

-- automatic exemption of a programme for an entry semester (what "automatic" means on the screen)
create or replace function public.lateral_auto_credits(p_programme bigint, p_entry_semester int) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(c.credits) from acad.programme_course pc join acad.course c on c.id = pc.course_id
                    where pc.programme_id = p_programme and pc.semester_no < p_entry_semester and pc.elective_group is null), 0)
       + coalesce((select sum(g.cr) from (select max(c.credits) cr from acad.programme_course pc join acad.course c on c.id = pc.course_id
                    where pc.programme_id = p_programme and pc.semester_no < p_entry_semester and pc.elective_group is not null
                    group by pc.semester_no, pc.elective_group) g), 0)
  where app.grad_reader() and exists (select 1 from public.programme p where p.id = p_programme and p.school_id = public.current_school_id());
$$;
revoke all on function public.lateral_auto_credits(bigint, int) from public, anon;
grant execute on function public.lateral_auto_credits(bigint, int) to authenticated;
commit;
notify pgrst, 'reload schema';
