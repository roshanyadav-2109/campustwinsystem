-- =============================================================================
-- 0483: degree audit reads the CBCS work (0470):
--   * credits from SWAYAM, NPTEL and other MOOCs: approved external_credit rows count in the
--     credit total and in a "MOOC" category (as student_credit_summary does);
--   * an open elective offered into the student's programme (programme_course.open_elective)
--     counts as an open elective, not under its course type.
-- Both are read late-bound, so the audit keeps working if either is missing.
-- =============================================================================
begin;
create or replace function app.grad_mooc_credits(p_students bigint[])
returns table (student_id bigint, credits numeric)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if to_regclass('public.external_credit') is null then return; end if;
  return query execute $q$
    select e.student_id, sum(e.credits)::numeric from public.external_credit e
    where e.student_id in (select unnest($1)) and e.status = 'approved'
    group by e.student_id $q$ using p_students;
end $fn$;
revoke all on function app.grad_mooc_credits(bigint[]) from public, anon, authenticated;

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
    select l.student_id, l.credits, c.kind, (pc.id is not null and not coalesce((to_jsonb(pc) ->> 'open_elective')::boolean, false)) in_prog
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
commit;
notify pgrst, 'reload schema';
