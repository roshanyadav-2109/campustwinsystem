-- 0617 Links: merge with Placement's 0664 and close a roll-over hole in 0616.
-- * plc.link_take_students: 0664 (Placement conditions) and 0616 (links) both rebuilt it from the same older text; 0664 applied
--   last. This keeps BOTH: 0664's campus-move re-link and its "left" status for leavers, plus 0616's rules:
--     transferred / discontinued / expelled / deceased -> "left" (Left the institution (CampusTwin)), as 0664 decided;
--     suspended -> opted_out "Suspended (CampusTwin)"; no longer final year -> opted_out "No longer in the final year (CampusTwin)";
--     back on the rolls -> active again, only when the link itself had set left/opted_out (own opt-outs, placed, debarred and
--     graduated are never touched); terms CampusTwin no longer sends (held results) are removed.
-- * public.link_placement_rows: a student on the rolls with NO enrolment in the current year (after the year rolls over, a
--   final-year student waiting for convocation) is left untouched in Placement, not marked "no longer in the final year".
--   Only a current-year enrolment that fails the year or programme rule counts as not eligible.
-- * plc.link_nirf_counts: left students are already outside Placement's batch (0664 _d_pop); the "who left" figure now counts
--   status "left" too.

begin;

create or replace function plc.link_take_students(p_org uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_active jsonb; v_res jsonb := '{}'::jsonb; v_claims text := current_setting('request.jwt.claims', true); n_terms int := 0; n_status int := 0; n_drop int := 0; r record;
begin
  -- 0664: a student who moved to another campus of the university comes back as a new CampusTwin record with the same
  -- roll number: the Placement record that "left" moves to the new record and is active again
  for r in
    select st.id, x ->> 'source_ref' as new_ref
      from jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.status = 'left'
       and lower(btrim(st.roll_number)) = lower(btrim(x ->> 'roll_number')) and st.source_ref is distinct from x ->> 'source_ref'
     where x ->> 'status' = 'active' and nullif(btrim(x ->> 'roll_number'), '') is not null
       and not exists (select 1 from plc.student o where o.org_id = p_org and o.source_product = 'campustwin' and o.source_ref = x ->> 'source_ref')
  loop
    update plc.student set source_ref = r.new_ref where id = r.id;
    perform plc._d_set_student_status(p_org, r.id, 'active', 'Moved to another campus (CampusTwin)');
  end loop;
  select coalesce(jsonb_agg(x - 'status' - 'terms'), '[]'::jsonb) into v_active from jsonb_array_elements(p_rows) x where x ->> 'status' = 'active';
  if jsonb_array_length(v_active) > 0 then
    -- Placement's own import, as the trusted service (the dispatcher has no signed-in person)
    perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
    v_res := plc._stu_import_core(p_org, 'campustwin', v_active, true);
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    insert into plc.academic_term (org_id, student_id, term, label, sgpa, credits, backlogs)
    select p_org, st.id, (t ->> 'term')::smallint, left(t ->> 'label', 40), (t ->> 'sgpa')::numeric, (t ->> 'credits')::numeric, coalesce((t ->> 'backlogs')::smallint, 0)
      from jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.source_ref = x ->> 'source_ref'
      cross join jsonb_array_elements(coalesce(x -> 'terms', '[]'::jsonb)) t
     where x ->> 'status' = 'active'
    on conflict (student_id, term) do update set label = excluded.label, sgpa = excluded.sgpa, credits = excluded.credits, backlogs = excluded.backlogs, updated_at = now()
      where (plc.academic_term.label, plc.academic_term.sgpa, plc.academic_term.credits, plc.academic_term.backlogs)
            is distinct from (excluded.label, excluded.sgpa, excluded.credits, excluded.backlogs);
    get diagnostics n_terms = row_count;
    -- 0616: a term CampusTwin no longer sends (held back, withdrawn) leaves Placement too
    delete from plc.academic_term a
     using jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.source_ref = x ->> 'source_ref'
     where x ->> 'status' = 'active' and a.org_id = p_org and a.student_id = st.id
       and not exists (select 1 from jsonb_array_elements(coalesce(x -> 'terms', '[]'::jsonb)) t where (t ->> 'term')::smallint = a.term);
    get diagnostics n_drop = row_count;
  end if;
  for r in
    select st.id, z.to_status, z.reason
      from jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.source_ref = x ->> 'source_ref'
      cross join lateral (select
          case when x ->> 'status' = 'alumni' then 'graduated'
               when x ->> 'status' = 'active' then 'active'
               when x ->> 'status' in ('suspended', 'not_eligible') then 'opted_out'
               else 'left' end as to_status,
          case x ->> 'status' when 'alumni' then 'Graduated (CampusTwin)'
                             when 'active' then 'Back on the rolls (CampusTwin)'
                             when 'suspended' then 'Suspended (CampusTwin)'
                             when 'not_eligible' then 'No longer in the final year (CampusTwin)'
                             else 'Left the institution (CampusTwin)' end as reason) z
     where st.status not in ('placed', 'debarred', 'graduated')
       and (   (x ->> 'status' = 'alumni' and st.status <> 'left')
            or (x ->> 'status' in ('transferred', 'discontinued', 'expelled', 'deceased') and st.status <> 'left'
                and (st.status = 'active' or (st.status = 'opted_out' and st.status_reason like '%(CampusTwin)')))
            or (x ->> 'status' in ('suspended', 'not_eligible')
                and (st.status = 'active' or (st.status = 'opted_out' and st.status_reason like '%(CampusTwin)' and st.status_reason is distinct from z.reason)))
            or (x ->> 'status' = 'active' and st.status in ('opted_out', 'left') and st.status_reason like '%(CampusTwin)'
                and st.status_reason <> 'Moved to another campus (CampusTwin)'))
  loop
    perform plc._d_set_student_status(p_org, r.id, r.to_status, r.reason);
    n_status := n_status + 1;
  end loop;
  return jsonb_build_object('inserted', coalesce((v_res ->> 'inserted')::int, 0), 'updated', coalesce((v_res ->> 'updated')::int, 0),
                            'errors', coalesce(v_res -> 'errors', '[]'::jsonb), 'terms', n_terms, 'terms_removed', n_drop, 'status', n_status);
end $$;

create or replace function public.link_placement_rows(p_school bigint, p_ids bigint[], p_settings jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with base as (
    select s.id, s.status, s.full_name, s.email, s.phone, s.dob, s.gender::text gender,
           coalesce(nullif(btrim(s.university_reg_no), ''), s.admission_no) roll, sc.name campus,
           p.id programme_id, p.name programme, p.years, c.year_no, d.name department, y.end_date, en.id enrolment_id
    from public.student s
    join public.school sc on sc.id = s.school_id
    left join public.academic_year y on y.school_id = s.school_id and y.is_current
    left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = y.id
    left join public.section sec on sec.id = en.section_id
    left join public.class c on c.id = sec.class_id
    left join public.programme p on p.id = c.programme_id
    left join public.department d on d.id = p.department_id
    where s.school_id = p_school and s.id = any (p_ids)),
  pick as (
    select b.*, case when b.status not in ('active', 'completed_pending') then b.status
                     when b.enrolment_id is null then 'skip'            -- 0617: no current-year enrolment: leave Placement as it is
                     when b.programme_id is not null
                          and (coalesce(p_settings ->> 'years', 'final') = 'all' or b.year_no >= b.years)
                          and (coalesce(jsonb_array_length(p_settings -> 'programmes'), 0) = 0
                               or (p_settings -> 'programmes') @> to_jsonb(b.programme_id)) then 'active'
                     else 'not_eligible' end as send
    from base b),
  ok as (
    select r.* from exam.semester_result r
     where r.student_id in (select k.id from pick k where k.send = 'active') and r.published_at is not null and r.withheld_reason is null
       and not exists (select 1 from exam.exam_incident i join exam.exam_session es on es.id = i.session_id join public.semester sm on sm.id = r.semester_id
                        where i.student_id = r.student_id and es.academic_year_id = sm.academic_year_id
                          and (es.term = case sm.kind when 'odd' then 1 when 'even' then 2 end or es.for_semester_id = sm.id)
                          and (i.status = 'open' or (i.status = 'penalised' and i.penalty in ('cancel_all', 'debar')))))
  select coalesce(jsonb_agg(
    case when k.send <> 'active' then jsonb_build_object('source_ref', k.id::text, 'status', k.send)
    else jsonb_build_object(
      'source_ref', k.id::text, 'status', 'active', 'roll_number', left(k.roll, 40), 'full_name', left(k.full_name, 150),
      'email', k.email, 'phone', left(k.phone, 20),
      'dob', case when k.dob between date '1940-01-01' and date '2015-12-31' then k.dob::text end, 'gender', k.gender,
      'campus', left(k.campus, 80), 'department', left(k.department, 120), 'programme', left(k.programme, 120),
      'batch_year', case when k.end_date is not null then (extract(year from k.end_date)::int + greatest(k.years - k.year_no, 0))::text end,
      'cgpa', (select least(r.cgpa, 10)::text from ok r where r.student_id = k.id and r.cgpa is not null order by r.semester_no desc limit 1),
      'active_backlogs', (select least(coalesce(r.backlogs, 0), 99)::text from ok r where r.student_id = k.id order by r.semester_no desc limit 1),
      'history_backlogs', (select least(count(distinct cr.course_id), 99)::text from exam.course_result cr where cr.student_id = k.id and cr.published_at is not null and not cr.passed
                              and exists (select 1 from ok r where r.student_id = k.id and r.semester_id = cr.semester_id)),
      'terms', coalesce((select jsonb_agg(jsonb_build_object('term', r.semester_no, 'label', 'Semester ' || r.semester_no,
                                  'sgpa', least(r.sgpa, 10), 'credits', least(r.credits_earned, 100), 'backlogs', least(coalesce(r.backlogs, 0), 30)) order by r.semester_no)
                         from ok r where r.student_id = k.id and r.semester_no between 1 and 14), '[]'::jsonb))
    end), '[]'::jsonb)
  from pick k where k.send <> 'skip'
$$;

create or replace function plc.link_nirf_counts(p_org uuid, p_year integer)
returns table(programme text, graduating bigint, placed bigint, placed_unverified bigint, higher_studies bigint, higher_unverified bigint,
              entrepreneurs bigint, left_excluded bigint, median_salary numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_year is null then raise exception 'Give the graduating year' using errcode = '22023'; end if;
  return query
  with s as (select x.* from plc._d_student_outcomes(p_org, p_year) x),
  st as (select s.*, coalesce(ps.status = 'opted_out' and ps.status_reason = 'Left the institution (CampusTwin)', false) as left_inst
           from s join plc.student ps on ps.id = s.id and ps.org_id = p_org),
  v as (
    select st.*,
           exists (select 1 from plc.offer o where o.org_id = p_org and o.student_id = st.id and o.kind in ('offer', 'ppo')
                     and o.status in ('accepted', 'joined') and o.verified_at is not null)
           or exists (select 1 from plc.outcome oc where oc.org_id = p_org and oc.student_id = st.id and oc.kind = 'placed' and oc.verified) as placed_v,
           exists (select 1 from plc.outcome oc where oc.org_id = p_org and oc.student_id = st.id and oc.kind = 'higher_studies' and oc.verified) as higher_v
      from st),
  agg as (
    select coalesce(v.programme, 'Not set') prog,
           count(*) filter (where not v.left_inst) g,
           count(*) filter (where not v.left_inst and v.placed_v) pl,
           count(*) filter (where not v.left_inst and v.placed and not v.placed_v) plu,
           count(*) filter (where not v.left_inst and v.higher_v and not v.placed) hs,
           count(*) filter (where not v.left_inst and v.higher_studies and not v.higher_v) hsu,
           count(*) filter (where not v.left_inst and v.entrepreneur) en,
           count(*) filter (where v.left_inst) lf,
           round((percentile_cont(0.5) within group (order by v.best_verified_ctc)
                  filter (where not v.left_inst and v.placed_v and v.best_verified_ctc is not null))::numeric, 0) med
      from v group by 1),
  gone as (   -- 0664 "left": outside the batch already; counted here only to say how many were left out
    select coalesce(ps.programme, 'Not set') prog, count(*) n from plc.student ps
     where ps.org_id = p_org and ps.batch_year = p_year and ps.status = 'left' group by 1)
  select coalesce(a.prog, g.prog), coalesce(a.g, 0), coalesce(a.pl, 0), coalesce(a.plu, 0), coalesce(a.hs, 0), coalesce(a.hsu, 0), coalesce(a.en, 0),
         coalesce(a.lf, 0) + coalesce(g.n, 0), a.med
    from agg a full join gone g on g.prog = a.prog
   order by 1;
end $$;

revoke all on function plc.link_take_students(uuid, jsonb), public.link_placement_rows(bigint, bigint[], jsonb) from public, anon, authenticated, service_role;
revoke all on function plc.link_nirf_counts(uuid, integer) from public, anon, authenticated;
grant execute on function plc.link_nirf_counts(uuid, integer) to service_role;

notify pgrst, 'reload schema';

commit;
