-- =============================================================================
-- 0943: bridge courses may count (owner, 10 Dec). Colleges differ: per programme, two yes/no settings on
--   Graduation > Lateral entry: "Bridge courses count towards degree credits" and "Bridge courses count in CGPA".
--   Both default to NO (the 0940 behaviour: bridge courses must be passed, never counted), so nothing changes for
--   existing data (and there were no bridge courses on live when this was written).
--   * acad.bridge_setting: one row per programme (no row = both no).
--   * app.bridge_rows(): each lateral entrant's bridge courses with the two settings.
--   * Respected by: the degree audit (credits and CGPA; a bridge course never fills a credit category: it sits
--     outside the programme's own course types), promotion (credits, the same way as the audit), the CGPA on
--     every published semester (refresh_cgpa) and the student's standing (student_standing: CGPA and credits,
--     used by transcripts and the credit summary).
--   * Changing a setting, a bridge course or who is a lateral entrant refreshes the stored CGPA of the students it touches.
--   The semester's own line (SGPA, credits of that semester) still lists every course taken that semester.
-- Who: graduation admins change the settings; anyone on the staff reads them (as the bridge courses).
-- =============================================================================
begin;

create table if not exists acad.bridge_setting (
  programme_id  bigint primary key references public.programme(id) on delete cascade,
  school_id     bigint not null references public.school(id) on delete cascade,
  in_credits    boolean not null default false,
  in_cgpa       boolean not null default false,
  updated_at    timestamptz not null default now()
);
create index if not exists idx_bridge_setting_school on acad.bridge_setting (school_id);

create or replace function app.bridge_setting_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Lateral entry and credit transfer are for colleges and universities'; end if;
  if not exists (select 1 from public.programme p where p.id = new.programme_id and p.school_id = new.school_id) then raise exception 'That programme is not at this institution'; end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function app.bridge_setting_guard() from public, anon, authenticated;

alter table acad.bridge_setting enable row level security;
drop policy if exists tenant_isolation on acad.bridge_setting;
create policy tenant_isolation on acad.bridge_setting as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists entry_read on acad.bridge_setting;
create policy entry_read on acad.bridge_setting for select to authenticated using ((select app.grad_reader()) or app.my_staff_id() is not null);
drop trigger if exists trg_bridge_setting_guard on acad.bridge_setting;
create trigger trg_bridge_setting_guard before insert or update on acad.bridge_setting for each row execute function app.bridge_setting_guard();
revoke all on acad.bridge_setting from anon, authenticated;
grant select on acad.bridge_setting to authenticated;
grant all on acad.bridge_setting to service_role;
drop trigger if exists trg_log_change on acad.bridge_setting;
create trigger trg_log_change after insert or update or delete on acad.bridge_setting for each row execute function public.log_change('Bridge course counting');

-- bridge courses of lateral entrants, with whether they count: (student, course, in credits, in CGPA)
create or replace function app.bridge_rows(p_students bigint[])
returns table (student_id bigint, course_id bigint, in_credits boolean, in_cgpa boolean)
language sql stable security definer set search_path = '' as $$
  select e.student_id, b.course_id, coalesce(bs.in_credits, false), coalesce(bs.in_cgpa, false)
  from acad.student_entry e
  cross join lateral (
    select c.programme_id from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
    where en.student_id = e.student_id and c.programme_id is not null
    order by (en.status = 'active') desc, en.academic_year_id desc limit 1) pe
  join acad.bridge_course b on b.programme_id = pe.programme_id
  left join acad.bridge_setting bs on bs.programme_id = pe.programme_id
  where e.student_id = any(p_students) and e.kind = 'lateral';
$$;
revoke all on function app.bridge_rows(bigint[]) from public, anon, authenticated;

-- ---- CGPA on every published semester (as before, less bridge courses that don't count in CGPA) ----------------
create or replace function public.refresh_cgpa(p_students bigint[]) returns void
language sql security definer set search_path = '' as $$
  with nb as materialized (select b.student_id, b.course_id from app.bridge_rows(p_students) b where not b.in_cgpa)
  update exam.semester_result sr set cgpa = x.cgpa
  from (
    select me.id, round(sum(l.credits * l.point) filter (where l.passed or fc.fail_counts) / nullif(sum(l.credits) filter (where l.passed or fc.fail_counts), 0), 2) cgpa
    from exam.semester_result me join public.semester ms on ms.id = me.semester_id
    cross join lateral (
      select coalesce((select es.fail_counts_in_gpa from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                        join public.programme p on p.id = c.programme_id join exam.eval_scheme es on es.id = p.eval_scheme_id
                        where e.student_id = me.student_id order by (e.status = 'active') desc limit 1), true) fail_counts) fc
    cross join lateral (
      select distinct on (cr.course_id) cr.credits, cr.point, cr.passed
      from exam.course_result cr join public.semester cs on cs.id = cr.semester_id
      where cr.student_id = me.student_id and cs.starts_on <= ms.starts_on and cr.counts
        and not exists (select 1 from nb where nb.student_id = cr.student_id and nb.course_id = cr.course_id)
      order by cr.course_id, cr.attempt desc, cr.published_at desc) l
    where me.student_id = any(p_students)
    group by me.id) x
  where sr.id = x.id and sr.cgpa is distinct from x.cgpa;
$$;
revoke all on function public.refresh_cgpa(bigint[]) from public, anon, authenticated;

-- ---- the student's standing (transcripts, credit summary) ------------------------------------------------------
create or replace function public.student_standing(p_student bigint)
returns table (cgpa numeric, credits_earned numeric, backlogs integer)
language sql stable security definer set search_path = '' as $$
  select round(sum(l.credits * l.point) filter (where l.in_cgpa and (l.passed or fc.fail_counts)) / nullif(sum(l.credits) filter (where l.in_cgpa and (l.passed or fc.fail_counts)), 0), 2),
         coalesce(sum(l.credits) filter (where l.passed and l.in_credits), 0), (count(*) filter (where not l.passed))::int
  from (select distinct on (cr.course_id) cr.credits, cr.point, cr.passed, coalesce(b.in_cgpa, true) in_cgpa, coalesce(b.in_credits, true) in_credits
        from exam.course_result cr join public.semester cs on cs.id = cr.semester_id
        left join app.bridge_rows(array[p_student]) b on b.course_id = cr.course_id
        where cr.student_id = p_student and cr.school_id = public.current_school_id() and cr.counts order by cr.course_id, cr.attempt desc, cr.published_at desc) l
  cross join lateral (select coalesce((select es.fail_counts_in_gpa from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                        join public.programme p on p.id = c.programme_id join exam.eval_scheme es on es.id = p.eval_scheme_id
                        where e.student_id = p_student order by (e.status = 'active') desc limit 1), true) fail_counts) fc
  where app.owns_student(p_student) or public.staff_sees_student(p_student)
  having count(*) > 0;
$$;

-- ---- the degree audit (0940, with the two settings) -------------------------------------------------------------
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
  -- bridge courses of lateral entrants: must be passed; counted in credits / CGPA only when the programme says so
  brg as materialized (select b.student_id, b.course_id, b.in_credits, b.in_cgpa from app.bridge_rows($1) b),
  -- latest counted attempt of each course (as student_standing)
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.point, cr.passed,
           (brg.course_id is not null) is_bridge, coalesce(brg.in_credits, true) in_credits, coalesce(brg.in_cgpa, true) in_cgpa
    from exam.course_result cr
    left join brg on brg.student_id = cr.student_id and brg.course_id = cr.course_id
    where cr.student_id in (select unnest($1)) and cr.counts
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
      round(sum(l.credits * l.point) filter (where l.in_cgpa and (l.passed or st.fail_counts)) / nullif(sum(l.credits) filter (where l.in_cgpa and (l.passed or st.fail_counts)), 0), 2) cgpa,
      coalesce(sum(l.credits) filter (where l.passed and l.in_credits), 0) earned
    from st left join lat l on l.student_id = st.sid group by st.sid),
  -- passed courses with their type and whether they belong to the student's programme (exempt and transferred ones too;
  -- bridge courses never fill a category)
  pc_passed as materialized (
    select l.student_id, l.credits, c.kind, (pc.id is not null and not coalesce(pc.open_elective, false)) in_prog
    from lat l join st on st.sid = l.student_id join acad.course c on c.id = l.course_id
    left join acad.programme_course pc on pc.programme_id = st.programme_id and pc.course_id = l.course_id
    where l.passed and not l.is_bridge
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

-- ---- promotion (0941): credits counted the same way as the audit ----------------------------------------------
create or replace function app.promotion_standing(p_students bigint[], p_from_year bigint)
returns table (student_id bigint, programme_id bigint, year_no smallint, section_id bigint, credits numeric, backlogs int,
               pending text[], proposed text, reasons text[], deadline date, time_flag text)
language sql stable security definer set search_path = '' as $$
  with st as materialized (
    select e.student_id sid, e.section_id, c.programme_id, c.year_no, ent.entry_semester
    from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    left join acad.student_entry ent on ent.student_id = e.student_id
    where e.academic_year_id = p_from_year and e.student_id = any(p_students) and c.programme_id is not null and c.year_no is not null),
  -- bridge courses that don't count towards credits (the programme's setting)
  brg as materialized (select b.student_id, b.course_id from app.bridge_rows(p_students) b where not b.in_credits),
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.passed
    from exam.course_result cr
    where cr.student_id = any(p_students) and cr.counts
      and not exists (select 1 from brg where brg.student_id = cr.student_id and brg.course_id = cr.course_id)
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  latw as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
    from exam.course_result cr
    where cr.student_id = any(p_students) and (cr.counts or cr.grade = 'W')
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  passed_any as (select distinct cr.student_id, cr.course_id from exam.course_result cr where cr.student_id = any(p_students) and cr.counts and cr.passed),
  bl as (
    select w.student_id, count(*)::int n from latw w
    left join passed_any p on p.student_id = w.student_id and p.course_id = w.course_id
    where not w.passed and p.student_id is null group by w.student_id),
  ent as materialized (
    select e.* from app.entry_credit_rows(p_students) e
    where e.course_id is null or not exists (select 1 from passed_any p where p.student_id = e.student_id and p.course_id = e.course_id)),
  cred as (
    select st.sid, coalesce((select sum(l.credits) from lat l where l.student_id = st.sid and l.passed), 0)
                 + coalesce((select sum(e.credits) from ent e where e.student_id = st.sid), 0) credits
    from st),
  rule as (
    select st.sid, r.id rid, r.min_credits, r.max_backlogs, r.must_clear_year
    from st left join acad.promotion_rule r on r.programme_id = st.programme_id and r.year_no = st.year_no),
  -- core courses of year K and before not passed (exempt and transferred ones count as passed)
  unclear as (
    select st.sid, count(*)::int n
    from st join rule ru on ru.sid = st.sid and ru.must_clear_year is not null
    join acad.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null and pc.semester_no <= ru.must_clear_year * 2
    where not exists (select 1 from passed_any p where p.student_id = st.sid and p.course_id = pc.course_id)
      and not exists (select 1 from ent e where e.student_id = st.sid and e.course_id = pc.course_id)
    group by st.sid),
  pend as (
    select st.sid, array_remove(array[
      case when exists (select 1 from exam.reval_request r where r.student_id = st.sid and r.status in ('requested', 'forwarded') and r.kind in ('revaluation', 'retotalling'))
           then 'Revaluation pending' end,
      case when exists (select 1 from exam.supp_registration s where s.student_id = st.sid and s.status = 'registered')
           then 'Supplementary result pending' end,
      (select case when count(*) > 0 then 'Results not out for ' || count(*) || ' course' || case when count(*) > 1 then 's' else '' end end
         from acad.course_registration cr join public.semester sm on sm.id = cr.semester_id and sm.academic_year_id = p_from_year
         join acad.programme_course pc on pc.id = cr.programme_course_id
         where cr.student_id = st.sid and cr.status in ('registered', 'approved')
           and not exists (select 1 from exam.course_result r where r.student_id = st.sid and r.course_id = pc.course_id and r.semester_id = cr.semester_id))
    ], null) p
    from st),
  -- the time limit runs from the student's first year in the programme; a lateral entrant has the years they skipped less
  tl as (
    select st.sid, ((min(y.start_date) + make_interval(years => greatest(1, coalesce(t.max_years, p.years + 2)
              - (coalesce(st.entry_semester, 1) - 1) / 2)))::date - 1) deadline,
           coalesce(t.warn_months, 6) warn_months
    from st join public.programme p on p.id = st.programme_id
    left join acad.programme_time_limit t on t.programme_id = st.programme_id
    join public.student_enrollment e2 on e2.student_id = st.sid
    join public.section s2 on s2.id = e2.section_id join public.class c2 on c2.id = s2.class_id and c2.programme_id = st.programme_id
    join public.academic_year y on y.id = e2.academic_year_id
    where t.max_years is not null or p.years is not null
    group by st.sid, st.entry_semester, t.max_years, t.warn_months, p.years),
  base as (
    select st.*, c.credits, coalesce(bl.n, 0) backlogs, coalesce(u.n, 0) unclear_n, ru.rid, ru.min_credits, ru.max_backlogs, ru.must_clear_year, pe.p pending,
      tl.deadline, case when tl.deadline is null then 'ok' when tl.deadline < current_date then 'over'
                        when tl.deadline < (current_date + make_interval(months => tl.warn_months))::date then 'warn' else 'ok' end time_flag,
      (ru.min_credits is null or c.credits >= ru.min_credits) credit_ok, (ru.must_clear_year is null or coalesce(u.n, 0) = 0) clear_ok
    from st join cred c on c.sid = st.sid join rule ru on ru.sid = st.sid join pend pe on pe.sid = st.sid
    left join bl on bl.student_id = st.sid left join unclear u on u.sid = st.sid left join tl on tl.sid = st.sid),
  judged as (
    select b.*, case when b.backlogs = 0 and b.credit_ok and b.clear_ok then 'promote'
                     when b.credit_ok and b.clear_ok and (b.max_backlogs is null or b.backlogs <= b.max_backlogs) then 'atkt'
                     else 'year_back' end res
    from base b)
  select j.sid, j.programme_id, j.year_no, j.section_id, j.credits, j.backlogs, j.pending,
    case when j.res = 'year_back' and cardinality(j.pending) > 0 then 'provisional' else j.res end,
    array_remove(array[
      case when j.rid is null then 'No promotion rule for year ' || j.year_no || ' yet: moves up with any backlogs' end,
      case when not j.credit_ok then 'Credits ' || trim(to_char(j.credits, 'FM9999990.0')) || ', needs ' || trim(to_char(j.min_credits, 'FM9999990.0')) end,
      case when j.backlogs > 0 and j.max_backlogs is not null and j.backlogs > j.max_backlogs
           then j.backlogs || ' backlog' || case when j.backlogs > 1 then 's' else '' end || ', at most ' || j.max_backlogs || ' allowed' end,
      case when j.backlogs > 0 and (j.max_backlogs is null or j.backlogs <= j.max_backlogs)
           then j.backlogs || ' backlog' || case when j.backlogs > 1 then 's' else '' end || ' carried' end,
      case when not j.clear_ok then j.unclear_n || ' course' || case when j.unclear_n > 1 then 's' else '' end || ' of year ' || j.must_clear_year || ' or before not passed' end,
      case when j.time_flag = 'over' then 'Time limit to finish passed on ' || to_char(j.deadline, 'DD Mon YYYY') end,
      case when j.time_flag = 'warn' then 'Time limit to finish ends on ' || to_char(j.deadline, 'DD Mon YYYY') end], null),
    j.deadline, j.time_flag
  from judged j;
$$;
revoke all on function app.promotion_standing(bigint[], bigint) from public, anon, authenticated;

-- ---- keeping stored CGPA right when what counts changes -----------------------------------------------------------
-- lateral entrants with a result in one of these courses (null = any bridge course of the programme)
create or replace function app.bridge_refresh(p_programme bigint, p_course bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v bigint[];
begin
  select array_agg(distinct cr.student_id) into v
  from exam.course_result cr join acad.student_entry e on e.student_id = cr.student_id and e.kind = 'lateral'
  where cr.course_id in (select b.course_id from acad.bridge_course b where b.programme_id = p_programme and (p_course is null or b.course_id = p_course)
                         union select p_course where p_course is not null);
  if v is not null then perform public.refresh_cgpa(v); end if;
end $$;
revoke all on function app.bridge_refresh(bigint, bigint) from public, anon, authenticated;

create or replace function public.save_bridge_setting(p_programme bigint, p_in_credits boolean, p_in_cgpa boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change bridge courses'; end if;
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = v_school) then raise exception 'Unknown programme'; end if;
  insert into acad.bridge_setting (programme_id, school_id, in_credits, in_cgpa) values (p_programme, v_school, coalesce(p_in_credits, false), coalesce(p_in_cgpa, false))
  on conflict (programme_id) do update set in_credits = excluded.in_credits, in_cgpa = excluded.in_cgpa;
  perform app.bridge_refresh(p_programme, null);
end $$;
revoke all on function public.save_bridge_setting(bigint, boolean, boolean) from public, anon;
grant execute on function public.save_bridge_setting(bigint, boolean, boolean) to authenticated;

-- as 0940, and the stored CGPA of the students who took the course follows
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
  if exists (select 1 from public.programme p where p.id = p_programme and p.school_id = v_school) then perform app.bridge_refresh(p_programme, p_course); end if;
end $$;
revoke all on function public.set_bridge_course(bigint, bigint, boolean) from public, anon;
grant execute on function public.set_bridge_course(bigint, bigint, boolean) to authenticated;

-- as 0940, and the stored CGPA of the students marked (or made regular) follows when they took a bridge course
create or replace function public.set_student_entries(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); r jsonb; v_sid bigint; v_kind text; v_sem int; n int := 0; v_err text[] := '{}'; v_line int := 0;
  v_ids bigint[] := '{}';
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
      n := n + 1; v_ids := v_ids || v_sid; continue;
    end if;
    if v_kind not in ('lateral', 'transfer') then v_err := v_err || ('Line ' || v_line || ': write lateral, transfer or regular'); continue; end if;
    if v_sem is null or v_sem < 2 or v_sem > 20 then v_err := v_err || ('Line ' || v_line || ': the semester they joined in, 2 or more'); continue; end if;
    insert into acad.student_entry (student_id, school_id, kind, entry_semester, came_from, set_by)
    values (v_sid, v_school, v_kind, v_sem, left(nullif(btrim(coalesce(r ->> 'came_from', '')), ''), 160), app.my_staff_id())
    on conflict (student_id) do update set kind = excluded.kind, entry_semester = excluded.entry_semester,
      came_from = coalesce(excluded.came_from, acad.student_entry.came_from), set_by = excluded.set_by, set_at = now();
    n := n + 1; v_ids := v_ids || v_sid;
  end loop;
  -- only students with a result in some bridge course can have a different CGPA
  select array_agg(distinct cr.student_id) into v_ids from exam.course_result cr
   where cr.student_id = any(v_ids) and exists (select 1 from acad.bridge_course b where b.course_id = cr.course_id and b.school_id = v_school);
  if v_ids is not null then perform public.refresh_cgpa(v_ids); end if;
  return jsonb_build_object('saved', n, 'errors', to_jsonb(v_err));
end $$;
revoke all on function public.set_student_entries(jsonb) from public, anon;
grant execute on function public.set_student_entries(jsonb) to authenticated;
commit;
notify pgrst, 'reload schema';
