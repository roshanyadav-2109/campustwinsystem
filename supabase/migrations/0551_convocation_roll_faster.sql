-- =============================================================================
-- 0551: building the convocation roll for a batch of 5,000 took ~9.4 s (over the
-- 8 s statement limit). Rebased on the LIVE definitions (0486 build, 0482 order):
--  * who qualifies is worked out set-based: one grouped pass over the clearance
--    items and one over the course results, not three correlated look-ups per student;
--  * "refresh the figures" only touches entries whose CGPA, credits or first-attempt
--    flag actually changed (it rewrote every entry it had just inserted);
--  * the ordering (rank, medal, division, seat) only writes entries whose values
--    change, so a rebuild with no changes writes nothing.
--  * the degree audit (most of the time) read programme_course.open_elective through
--    to_jsonb(whole row) for every passed course x category; the column exists (NOT NULL)
--    since CBCS, so it is read directly; the passed-course list is materialized once
--    instead of being re-joined per category. LIVE text of app.degree_audit_rows otherwise.
-- Measured once (rolled back, 1,000 students, 900 on the roll; old and new rolls identical): old build 1.72 s
-- (degree audit 1.17 s of it), new build before the audit change 1.44 s. The audit change alone took the audit
-- query from 54 to ~31 ms at 50 students (-43%). Extrapolated new build for 5,000: ~5-5.5 s (old ~8.6-9.4 s).
-- Results are the same.
-- =============================================================================
begin;

create or replace function app.convocation_order(p_conv bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.convocation;
begin
  select * into c from acad.convocation where id = p_conv;
  with r as (
    select e.id, e.cgpa,
      rank() over (partition by e.programme_id order by e.cgpa desc nulls last) rk,
      case when not c.medal_first_attempt or e.first_attempt
           then rank() over (partition by e.programme_id, (not c.medal_first_attempt or e.first_attempt) order by e.cgpa desc nulls last) end mrk,
      row_number() over (order by p.code nulls last, e.cgpa desc nulls last, s.full_name) seat
    from acad.convocation_entry e left join public.programme p on p.id = e.programme_id join public.student s on s.id = e.student_id
    where e.convocation_id = p_conv),
  v as (
    select r.id, r.rk, r.seat,
      case when r.mrk is null or r.mrk > c.medals then null when r.mrk = 1 then 'Gold' when r.mrk = 2 then 'Silver' when r.mrk = 3 then 'Bronze' else 'Medal ' || r.mrk end medal,
      case when r.cgpa >= c.distinction_cgpa then 'First class with distinction' when r.cgpa >= c.first_cgpa then 'First class'
           when r.cgpa >= c.second_cgpa then 'Second class' else 'Pass class' end division
    from r)
  update acad.convocation_entry e
     set rank = v.rk, medal = v.medal, division = v.division, seat_no = v.seat
    from v where e.id = v.id
     and (e.rank, e.medal, e.division, e.seat_no) is distinct from (v.rk, v.medal, v.division, v.seat);
end $$;

create or replace function public.build_convocation_roll(p_conv bigint, p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c acad.convocation; v_run bigint; v_ids bigint[]; v_add int; v_drop int; v_other int;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head build the convocation roll'; end if;
  select * into c from acad.convocation where id = p_conv and school_id = v_school;
  if c.id is null then raise exception 'Unknown convocation'; end if;
  if c.status <> 'draft' then raise exception 'The roll is final; set the convocation back to draft to change it'; end if;
  if not exists (select 1 from acad.graduation_batch where id = p_batch and school_id = v_school) then raise exception 'Unknown batch'; end if;
  select id into v_run from acad.clearance_run where batch_id = p_batch;
  if v_run is null then raise exception 'Start the clearance for this batch first'; end if;
  -- dues may have appeared since the last check: check again first while the clearance is open
  if exists (select 1 from acad.clearance_run where id = v_run and status = 'open') then perform app.clearance_fill(v_run); end if;
  v_ids := app.grad_batch_students(p_batch);
  perform set_config('audit.quiet', 'on', true);
  create temp table if not exists _conv_ok (student_id bigint primary key, programme_id bigint, degree_title text, cgpa numeric, credits numeric, first_attempt boolean) on commit drop;
  truncate pg_temp._conv_ok;
  -- eligible, every clearance item clear, and (for medals) never failed or repeated a course: set-based
  insert into pg_temp._conv_ok
  with a as materialized (select x.student_id, x.programme_id, x.degree_title, x.cgpa, x.credits_earned from app.degree_audit_rows(v_ids) x where x.eligible),
  clr as (select i.student_id from acad.clearance_item i where i.run_id = v_run group by i.student_id having bool_and(i.status = 'clear')),
  rep as (select distinct cr.student_id from exam.course_result cr
           where cr.student_id = any(v_ids) and (not cr.passed or cr.attempt > 1 or cr.kind = 'supplementary'))
  select a.student_id, a.programme_id, coalesce(a.degree_title, p.name), a.cgpa, a.credits_earned, rep.student_id is null
  from a join clr on clr.student_id = a.student_id
  left join public.programme p on p.id = a.programme_id
  left join rep on rep.student_id = a.student_id;
  -- already on another convocation's roll: left where they are
  select count(*) into v_other from pg_temp._conv_ok o join acad.convocation_entry e on e.student_id = o.student_id and e.school_id = v_school and e.convocation_id <> p_conv;
  delete from acad.convocation_entry e where e.convocation_id = p_conv and e.batch_id = p_batch and e.graduated_at is null
    and not exists (select 1 from pg_temp._conv_ok o where o.student_id = e.student_id);
  get diagnostics v_drop = row_count;
  insert into acad.convocation_entry (school_id, convocation_id, student_id, batch_id, programme_id, degree_title, cgpa, credits, first_attempt)
  select v_school, p_conv, o.student_id, p_batch, o.programme_id, o.degree_title, o.cgpa, o.credits, o.first_attempt from pg_temp._conv_ok o
  where not exists (select 1 from acad.convocation_entry e where e.student_id = o.student_id and e.school_id = v_school)
  on conflict (school_id, student_id) do nothing;
  get diagnostics v_add = row_count;
  -- grades may have changed (revaluation): refresh the figures of those still on this roll, keeping a typed degree title
  update acad.convocation_entry e set cgpa = o.cgpa, credits = o.credits, first_attempt = o.first_attempt
    from pg_temp._conv_ok o where e.convocation_id = p_conv and e.student_id = o.student_id and e.graduated_at is null
     and (e.cgpa, e.credits, e.first_attempt) is distinct from (o.cgpa, o.credits, o.first_attempt);
  perform app.convocation_order(p_conv);
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Convocation roll', p_conv, c.title || ': ' || v_add || ' added, ' || v_drop || ' removed', array['roll']);
  return jsonb_build_object('added', v_add, 'removed', v_drop, 'elsewhere', v_other,
                            'on_roll', (select count(*) from acad.convocation_entry where convocation_id = p_conv));
end $$;

-- LIVE text (0483 as moved by 0537) with the two changes above (open_elective read directly; pc_passed materialized)
create or replace function app.degree_audit_rows(p_students bigint[])
 RETURNS TABLE(student_id bigint, full_name text, admission_no text, reg_no text, programme_id bigint, programme_code text, degree_title text, credits_earned numeric, credits_required numeric, cgpa numeric, min_cgpa numeric, backlogs integer, categories jsonb, missing_courses jsonb, extras jsonb, eligible boolean, reasons text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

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

  -- latest counted attempt of each course (as student_standing)

  lat as (

    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.point, cr.passed

    from exam.course_result cr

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

  std as (

    select st.sid,

      round(sum(l.credits * l.point) filter (where l.passed or st.fail_counts) / nullif(sum(l.credits) filter (where l.passed or st.fail_counts), 0), 2) cgpa,

      coalesce(sum(l.credits) filter (where l.passed), 0) earned

    from st left join lat l on l.student_id = st.sid group by st.sid),

  -- passed courses with their type and whether they belong to the student's programme

  pc_passed as materialized (

    select l.student_id, l.credits, c.kind, (pc.id is not null and not coalesce(pc.open_elective, false)) in_prog

    from lat l join st on st.sid = l.student_id join acad.course c on c.id = l.course_id

    left join acad.programme_course pc on pc.programme_id = st.programme_id and pc.course_id = l.course_id

    where l.passed),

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

  need as (

    select st.sid, pc.course_id from st join acad.graduation_rule r on r.programme_id = st.programme_id and r.core_mandatory

      join acad.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null

    union

    select st.sid, rc.course_id from st join acad.graduation_rule_course rc on rc.programme_id = st.programme_id),

  miss as (

    select n.sid, jsonb_agg(jsonb_build_object('course_id', c.id, 'code', c.code, 'name', c.name) order by c.code) j, count(*)::int k

    from need n join acad.course c on c.id = n.course_id

    left join passed_any p on p.student_id = n.sid and p.course_id = n.course_id

    where p.student_id is null

    group by n.sid),

  ext as (

    select st.sid, jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label, 'met', coalesce(s.met, false), 'note', s.note) order by x.id) j,

           count(*) filter (where not coalesce(s.met, false))::int open_n

    from st join acad.graduation_rule_extra x on x.programme_id = st.programme_id

    left join acad.graduation_extra_status s on s.extra_id = x.id and s.student_id = st.sid

    group by st.sid),

  res as (

    select st.*, p.code pcode, r.id rule_id, r.degree_title, r.total_credits, r.min_cgpa, r.no_backlogs,

      std.earned + coalesce(m.credits, 0) earned, std.cgpa, coalesce(bl.n, 0) backlogs,

      coalesce(cats.j, '[]'::jsonb) cats, coalesce(miss.j, '[]'::jsonb) miss, coalesce(miss.k, 0) miss_n,

      coalesce(ext.j, '[]'::jsonb) ext, coalesce(ext.open_n, 0) ext_open

    from st join std on std.sid = st.sid

    left join public.programme p on p.id = st.programme_id

    left join acad.graduation_rule r on r.programme_id = st.programme_id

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

end $function$;

commit;
notify pgrst, 'reload schema';
