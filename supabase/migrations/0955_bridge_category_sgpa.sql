-- =============================================================================
-- 0955: two more bridge-course settings per programme (owner, 10 Dec: colleges decide). Next to 0943's two switches on
--   Graduation > Lateral entry:
--   * "Bridge courses fill a course category": which of the programme's credit categories their credits go into, or none
--     (default none = 0943: a bridge course sits outside the programme's own course types). Only course-type and open
--     elective categories can be chosen. Independent of "count towards degree credits" (that is the total).
--   * "Include bridge courses in semester SGPA": default yes (today: the semester's line lists every course taken that
--     semester). No = the SGPA of a semester leaves the bridge courses out (credits of the line still list them).
--   * acad.bridge_setting gets fill_category_id and in_sgpa; no row = none and yes.
--   * app.bridge_rows_full(): bridge_rows with the two new settings.
--   * Degree audit: a passed bridge course adds its credits to the chosen category.
--   * SGPA: refresh_cgpa() (run by every result writer after the semester line: publishing, university import,
--     supplementary, revaluation, revision) first sets the SGPA of semester lines that hold a bridge course of a lateral
--     entrant, by the setting; changing a setting, a bridge course or who is a lateral entrant refreshes it the same way.
-- Who: graduation admins change the settings (save_bridge_setting with five values); anyone on the staff reads them.
-- =============================================================================
begin;

alter table acad.bridge_setting add column if not exists fill_category_id bigint references acad.graduation_rule_category(id) on delete set null;
alter table acad.bridge_setting add column if not exists in_sgpa boolean not null default true;
create index if not exists idx_bridge_setting_fill on acad.bridge_setting (fill_category_id);

create or replace function app.bridge_setting_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Lateral entry and credit transfer are for colleges and universities'; end if;
  if not exists (select 1 from public.programme p where p.id = new.programme_id and p.school_id = new.school_id) then raise exception 'That programme is not at this institution'; end if;
  if new.fill_category_id is not null and not exists (
       select 1 from acad.graduation_rule_category g where g.id = new.fill_category_id and g.programme_id = new.programme_id and g.match in ('kinds', 'open')) then
    raise exception 'Choose a course-type or open elective category of this programme';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function app.bridge_setting_guard() from public, anon, authenticated;

-- bridge courses of lateral entrants with every setting: (student, course, in credits, in CGPA, category filled, in SGPA)
create or replace function app.bridge_rows_full(p_students bigint[])
returns table (student_id bigint, course_id bigint, in_credits boolean, in_cgpa boolean, fill_category_id bigint, in_sgpa boolean)
language sql stable security definer set search_path = '' as $$
  select e.student_id, b.course_id, coalesce(bs.in_credits, false), coalesce(bs.in_cgpa, false), bs.fill_category_id, coalesce(bs.in_sgpa, true)
  from acad.student_entry e
  cross join lateral (
    select c.programme_id from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
    where en.student_id = e.student_id and c.programme_id is not null
    order by (en.status = 'active') desc, en.academic_year_id desc limit 1) pe
  join acad.bridge_course b on b.programme_id = pe.programme_id
  left join acad.bridge_setting bs on bs.programme_id = pe.programme_id
  where e.student_id = any(p_students) and e.kind = 'lateral';
$$;
revoke all on function app.bridge_rows_full(bigint[]) from public, anon, authenticated;

-- ---- SGPA of semester lines holding a bridge course (as refresh_semester_line, less bridge courses not in SGPA) -------
create or replace function app.bridge_sgpa(p_students bigint[]) returns void
language sql security definer set search_path = '' as $$
  with b as materialized (select * from app.bridge_rows_full(p_students)),
  x as (
    select sr.id, round(sum(cr.credits * cr.point) filter (where (cr.passed or fc.fail_counts) and coalesce(b.in_sgpa, true))
                        / nullif(sum(cr.credits) filter (where (cr.passed or fc.fail_counts) and coalesce(b.in_sgpa, true)), 0), 2) sgpa
    from exam.semester_result sr
    join exam.course_result cr on cr.student_id = sr.student_id and cr.semester_id = sr.semester_id and cr.attempt = 1 and cr.grade <> 'W'
    left join b on b.student_id = cr.student_id and b.course_id = cr.course_id
    cross join lateral (
      select coalesce((select es.fail_counts_in_gpa from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                        join public.programme p on p.id = c.programme_id join exam.eval_scheme es on es.id = p.eval_scheme_id
                        where e.student_id = sr.student_id order by (e.status = 'active') desc limit 1), true) fail_counts) fc
    where sr.student_id in (select b2.student_id from b b2) and sr.withheld_reason is null
      and exists (select 1 from exam.course_result z join b b3 on b3.student_id = z.student_id and b3.course_id = z.course_id
                  where z.student_id = sr.student_id and z.semester_id = sr.semester_id and z.attempt = 1)
    group by sr.id)
  update exam.semester_result sr set sgpa = x.sgpa from x where sr.id = x.id and sr.sgpa is distinct from x.sgpa;
$$;
revoke all on function app.bridge_sgpa(bigint[]) from public, anon, authenticated;

-- ---- CGPA on every published semester (0943), after the SGPA of bridge semesters -----------------------------------
create or replace function public.refresh_cgpa(p_students bigint[]) returns void
language sql security definer set search_path = '' as $$
  select app.bridge_sgpa(p_students);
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

-- set_bridge_course / set_student_entries (0943) end in refresh_cgpa for the students touched, so the SGPA follows too.
-- A student made regular is no longer in bridge_rows: their bridge semesters go back to the ordinary SGPA here.
create or replace function app.bridge_refresh(p_programme bigint, p_course bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v bigint[];
begin
  select array_agg(distinct cr.student_id) into v
  from exam.course_result cr join acad.student_entry e on e.student_id = cr.student_id and e.kind = 'lateral'
  where cr.course_id in (select b.course_id from acad.bridge_course b where b.programme_id = p_programme and (p_course is null or b.course_id = p_course)
                         union select p_course where p_course is not null);
  if v is null then return; end if;
  perform public.refresh_cgpa(v);
  -- a course just taken off the bridge list: its semesters back to the ordinary SGPA
  if p_course is not null and not exists (select 1 from acad.bridge_course b where b.programme_id = p_programme and b.course_id = p_course) then
    perform app.plain_sgpa(v, p_course);
  end if;
end $$;
revoke all on function app.bridge_refresh(bigint, bigint) from public, anon, authenticated;

-- the ordinary SGPA (as refresh_semester_line) for the semester lines of these students that hold this course (null = any)
create or replace function app.plain_sgpa(p_students bigint[], p_course bigint) returns void
language sql security definer set search_path = '' as $$
  update exam.semester_result sr set sgpa = x.sgpa
  from (
    select sr2.id, round(sum(cr.credits * cr.point) filter (where cr.passed or fc.fail_counts) / nullif(sum(cr.credits) filter (where cr.passed or fc.fail_counts), 0), 2) sgpa
    from exam.semester_result sr2
    join exam.course_result cr on cr.student_id = sr2.student_id and cr.semester_id = sr2.semester_id and cr.attempt = 1 and cr.grade <> 'W'
    cross join lateral (
      select coalesce((select es.fail_counts_in_gpa from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                        join public.programme p on p.id = c.programme_id join exam.eval_scheme es on es.id = p.eval_scheme_id
                        where e.student_id = sr2.student_id order by (e.status = 'active') desc limit 1), true) fail_counts) fc
    where sr2.student_id = any(p_students) and sr2.withheld_reason is null
      and exists (select 1 from exam.course_result z where z.student_id = sr2.student_id and z.semester_id = sr2.semester_id and z.attempt = 1
                  and (p_course is null or z.course_id = p_course))
      and not exists (select 1 from app.bridge_rows_full(array[sr2.student_id]) b
                      join exam.course_result z on z.student_id = b.student_id and z.course_id = b.course_id and z.semester_id = sr2.semester_id and z.attempt = 1
                      where not b.in_sgpa)
    group by sr2.id) x
  where sr.id = x.id and sr.sgpa is distinct from x.sgpa;
$$;
revoke all on function app.plain_sgpa(bigint[], bigint) from public, anon, authenticated;

-- as 0943, and a student made regular (or a transfer) gets the ordinary SGPA back on every semester
create or replace function public.set_student_entries(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); r jsonb; v_sid bigint; v_kind text; v_sem int; n int := 0; v_err text[] := '{}'; v_line int := 0;
  v_ids bigint[] := '{}'; v_reg bigint[];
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
  -- only students with a result in some bridge course can have a different CGPA or SGPA
  select array_agg(distinct cr.student_id) into v_ids from exam.course_result cr
   where cr.student_id = any(v_ids) and exists (select 1 from acad.bridge_course b where b.course_id = cr.course_id and b.school_id = v_school);
  if v_ids is not null then
    perform public.refresh_cgpa(v_ids);
    -- made regular (or a transfer): every semester back to the ordinary SGPA
    select array_agg(x) into v_reg from unnest(v_ids) x where not exists (select 1 from acad.student_entry e where e.student_id = x and e.kind = 'lateral');
    if v_reg is not null then perform app.plain_sgpa(v_reg, null); end if;
  end if;
  return jsonb_build_object('saved', n, 'errors', to_jsonb(v_err));
end $$;
revoke all on function public.set_student_entries(jsonb) from public, anon;
grant execute on function public.set_student_entries(jsonb) to authenticated;

-- ---- the four settings at once (0943's three-value save stays: it leaves the new two as they are) ---------------------
create or replace function public.save_bridge_setting(p_programme bigint, p_in_credits boolean, p_in_cgpa boolean, p_fill_category bigint, p_in_sgpa boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change bridge courses'; end if;
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = v_school) then raise exception 'Unknown programme'; end if;
  insert into acad.bridge_setting (programme_id, school_id, in_credits, in_cgpa, fill_category_id, in_sgpa)
  values (p_programme, v_school, coalesce(p_in_credits, false), coalesce(p_in_cgpa, false), p_fill_category, coalesce(p_in_sgpa, true))
  on conflict (programme_id) do update set in_credits = excluded.in_credits, in_cgpa = excluded.in_cgpa,
    fill_category_id = excluded.fill_category_id, in_sgpa = excluded.in_sgpa;
  perform app.bridge_refresh(p_programme, null);
end $$;
revoke all on function public.save_bridge_setting(bigint, boolean, boolean, bigint, boolean) from public, anon;
grant execute on function public.save_bridge_setting(bigint, boolean, boolean, bigint, boolean) to authenticated;

-- ---- the degree audit (0943, and a bridge course may fill a category) -------------------------------------------------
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
  -- bridge courses of lateral entrants: must be passed; counted in credits / CGPA / a category only when the programme says so
  brg as materialized (select b.student_id, b.course_id, b.in_credits, b.in_cgpa, b.fill_category_id from app.bridge_rows_full($1) b),
  -- latest counted attempt of each course (as student_standing)
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.point, cr.passed,
           (brg.course_id is not null) is_bridge, coalesce(brg.in_credits, true) in_credits, coalesce(brg.in_cgpa, true) in_cgpa, brg.fill_category_id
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
  -- bridge courses only go into the category the programme chose for them, below)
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
    select u.student_id, u.gid, sum(u.credits) earned from (
      select x.student_id, g.id gid, x.credits
      from pc_passed x join st on st.sid = x.student_id
      join acad.graduation_rule_category g on g.programme_id = st.programme_id
        and ((g.match = 'open' and not x.in_prog) or (g.match = 'kinds' and x.in_prog and x.kind = any(g.kinds)))
      union all
      select l.student_id, l.fill_category_id, l.credits from lat l where l.passed and l.is_bridge and l.fill_category_id is not null) u
    group by u.student_id, u.gid),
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
commit;
notify pgrst, 'reload schema';
