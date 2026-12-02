-- 0616 Conditions check (links, 09-links.md §1-§2), on the student status contract (0620, conditions/student-status-contract.md).
-- Graduates -> Alumni:
--   * A graduation that is undone (a student_exit row from 'alumni' to anything else: returned, re-decided promotion,
--     corrected status) sends students.graduation_withdrawn; Alumni puts the member back to pending and writes a
--     verification log line "Graduation withdrawn in CampusTwin". Trigger core.links_on_student_exit on public.student_exit.
--   * Colleges and universities: only degree-conferred graduates (a convocation entry marked graduated) go to Alumni.
--     Setting college_source: "convocation" (default) or "any". Schools: Promotion "Passed out" (final class only, 0620).
-- Students -> Placement:
--   * On the rolls = active or completed_pending (studies over, backlogs pending): full profile.
--   * transferred, discontinued, expelled, deceased: Placement "opted_out" with "Left the institution (CampusTwin)" (NIRF/NAAC
--     leave them out of the graduating batch, 0611). Suspended: "opted_out", "Suspended (CampusTwin)".
--   * Back on the rolls (returned, suspension ended): a student the link had opted out is active again. Students who opted
--     out themselves, were placed, debarred or graduated are never touched.
--   * No longer in the final year (held back, programme changed, link years setting): "opted_out", "No longer in the final
--     year (CampusTwin)". The nightly sync also re-sends students the link put in Placement who are no longer eligible.
--   * Results under a hold (withheld by the office, or an open or penalised malpractice case for that term) are not sent, and a
--     term Placement holds that is now held back (or gone) is removed. Results are re-sent when a hold is set or lifted.
-- Rebased on the LIVE definitions of 0573/0574/0576 (and 0615 for alum.link_ct_graduates).

begin;

update core.link_def set default_settings = default_settings || '{"college_source": "convocation"}'::jsonb
 where key = 'campustwin_alumni_graduates' and not (default_settings ? 'college_source');

-- ================================================================ Alumni
create or replace function core.links_on_student_exit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select n.school_id, array_agg(distinct n.student_id) ids from new_rows n
            where n.from_status = 'alumni' and n.to_status is distinct from 'alumni' group by n.school_id loop
    if core.link_on_school(r.school_id, 'campustwin_alumni_graduates') then
      perform core.link_students_emit(r.school_id, r.ids, 'students.graduation_withdrawn', 'exit');
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'links_on_student_exit: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_links_on_student_exit on public.student_exit;
create trigger zz_links_on_student_exit after insert on public.student_exit referencing new table as new_rows
  for each statement execute function core.links_on_student_exit();

create or replace function public.link_graduation_state(p_school bigint, p_ids bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('source_ref', s.id::text, 'status', s.status)), '[]'::jsonb)
  from public.student s where s.school_id = p_school and s.id = any (p_ids)
$$;

create or replace function alum.link_ct_graduation_withdrawn(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[]; v_state jsonb; n int := 0;
begin
  if p_event.school_id is null or p_event.school_id not in (select core.account_schools(p_event.account_id)) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  select array_agg(x::bigint) into v_ids from jsonb_array_elements_text(p_event.payload -> 'student_ids') x;
  -- only students who are (still) not alumni now: a graduation given back since then is left alone
  v_state := public.link_graduation_state(p_event.school_id, v_ids);
  perform set_config('alum.trusted', 'on', true);
  with st as (select x ->> 'source_ref' ref, x ->> 'status' status from jsonb_array_elements(v_state) x where x ->> 'status' <> 'alumni'),
  m as (
    update alum.member m set status = 'pending', verified_via = null, verified_at = null, verified_by = null
      from st
     where m.org_id in (select core.account_orgs(p_event.account_id, 'alumni')) and m.source_product = 'campustwin' and m.source_ref = st.ref
       and m.status <> 'rejected' and m.merged_into is null
    returning m.id, m.org_id, st.status)
  insert into alum.verification_log (org_id, member_id, decision, via, reason, by_user)
  select m.org_id, m.id, 'pending', null,
         left('Graduation withdrawn in CampusTwin (the student is now ' || replace(m.status, '_', ' ') || '). Check before verifying again.', 500), null
    from m;
  get diagnostics n = row_count;
  perform set_config('alum.trusted', 'off', true);
  return jsonb_build_object('withdrawn', n);
end $$;

create or replace function public.link_graduate_conferred(p_school bigint, p_ids bigint[]) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.id), '{}') from public.student s
   where s.school_id = p_school and s.id = any (p_ids)
     and (not public.is_higher_ed(p_school)
          or exists (select 1 from acad.convocation_entry e where e.student_id = s.id and e.graduated_at is not null))
$$;

create or replace function alum.link_ct_graduates(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_set jsonb := core.link_settings(p_event.account_id, 'campustwin_alumni_graduates'); v_org uuid; v_ids bigint[]; v_rows jsonb; v_res jsonb; n_clear int := 0;
begin
  if p_event.school_id is null or p_event.school_id not in (select core.account_schools(p_event.account_id)) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  select o into v_org from core.account_orgs(p_event.account_id, 'alumni') o
   order by (o::text = coalesce(v_set ->> 'alumni_org', '')) desc, o limit 1;
  if v_org is null then return jsonb_build_object('skipped', 'no Alumni org'); end if;
  select array_agg(x::bigint) into v_ids from jsonb_array_elements_text(p_event.payload -> 'student_ids') x;
  -- 0616: colleges and universities send only degree-conferred graduates (convocation) unless the institution says otherwise
  if coalesce(v_set ->> 'college_source', 'convocation') <> 'any' then
    v_ids := public.link_graduate_conferred(p_event.school_id, v_ids);
  end if;
  v_rows := public.link_graduate_rows(p_event.school_id, v_ids);
  if jsonb_array_length(v_rows) = 0 then return jsonb_build_object('skipped', 'no graduates'); end if;
  v_res := alum.link_take_graduates(v_org, v_rows, coalesce(v_set ->> 'verify', 'office') <> 'auto');
  -- consent withdrawn (or not given yet): clear what CampusTwin supplied, unless the member claimed the record or edited it (0615)
  perform set_config('alum.trusted', 'on', true);
  update alum.member m set
         email = case when x ->> 'clear_email' is not null and m.email is not null and md5(lower(btrim(m.email))) = x ->> 'clear_email'
                       and not ('email' = any (coalesce(m.edited_by_member, '{}'))) then null else m.email end,
         phone = case when x ->> 'clear_phone' is not null and m.phone is not null and md5(btrim(m.phone)) = x ->> 'clear_phone'
                       and not ('phone' = any (coalesce(m.edited_by_member, '{}'))) then null else m.phone end
    from jsonb_array_elements(v_rows) x
   where m.org_id = v_org and m.source_product = 'campustwin' and m.source_ref = x ->> 'source_ref' and m.user_id is null
     and (x ? 'clear_email' or x ? 'clear_phone')
     and ((x ->> 'clear_email' is not null and m.email is not null and md5(lower(btrim(m.email))) = x ->> 'clear_email' and not ('email' = any (coalesce(m.edited_by_member, '{}'))))
       or (x ->> 'clear_phone' is not null and m.phone is not null and md5(btrim(m.phone)) = x ->> 'clear_phone' and not ('phone' = any (coalesce(m.edited_by_member, '{}')))));
  get diagnostics n_clear = row_count;
  perform set_config('alum.trusted', 'off', true);
  return v_res || jsonb_build_object('contacts_cleared', n_clear);
end $$;

-- ================================================================ Placement
create or replace function public.link_placement_eligible(p_school bigint, p_settings jsonb) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s.id from public.student s
  join public.academic_year y on y.school_id = s.school_id and y.is_current
  join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = y.id
  join public.section sec on sec.id = en.section_id
  join public.class c on c.id = sec.class_id
  join public.programme p on p.id = c.programme_id
  where s.school_id = p_school and s.status in ('active', 'completed_pending')
    and (coalesce(p_settings ->> 'years', 'final') = 'all' or c.year_no >= p.years)
    and (coalesce(jsonb_array_length(p_settings -> 'programmes'), 0) = 0 or (p_settings -> 'programmes') @> to_jsonb(p.id))
$$;

create or replace function public.link_placement_rows(p_school bigint, p_ids bigint[], p_settings jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with base as (
    select s.id, s.status, s.full_name, s.email, s.phone, s.dob, s.gender::text gender,
           coalesce(nullif(btrim(s.university_reg_no), ''), s.admission_no) roll, sc.name campus,
           p.id programme_id, p.name programme, p.years, c.year_no, d.name department, y.end_date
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
                     when b.programme_id is not null
                          and (coalesce(p_settings ->> 'years', 'final') = 'all' or b.year_no >= b.years)
                          and (coalesce(jsonb_array_length(p_settings -> 'programmes'), 0) = 0
                               or (p_settings -> 'programmes') @> to_jsonb(b.programme_id)) then 'active'
                     else 'not_eligible' end as send
    from base b),
  -- terms Placement may show: published, not withheld by the office, no open or penalised malpractice case for that term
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
  from pick k
$$;

create or replace function plc.link_take_students(p_org uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_active jsonb; v_res jsonb := '{}'::jsonb; v_claims text := current_setting('request.jwt.claims', true); n_terms int := 0; n_status int := 0; n_drop int := 0; r record;
begin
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
    select st.id,
           case when x ->> 'status' = 'alumni' then 'graduated' when x ->> 'status' = 'active' then 'active' else 'opted_out' end to_status,
           case x ->> 'status' when 'alumni' then 'Graduated (CampusTwin)'
                              when 'active' then 'Back on the rolls (CampusTwin)'
                              when 'suspended' then 'Suspended (CampusTwin)'
                              when 'not_eligible' then 'No longer in the final year (CampusTwin)'
                              else 'Left the institution (CampusTwin)' end reason
      from jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.source_ref = x ->> 'source_ref'
     where st.status not in ('placed', 'debarred', 'graduated')
       and (   (x ->> 'status' = 'alumni')
            or (x ->> 'status' in ('transferred', 'discontinued', 'expelled', 'deceased', 'suspended', 'not_eligible')
                and (st.status = 'active' or (st.status = 'opted_out' and st.status_reason like '%(CampusTwin)'
                                              and st.status_reason is distinct from case x ->> 'status' when 'suspended' then 'Suspended (CampusTwin)'
                                                   when 'not_eligible' then 'No longer in the final year (CampusTwin)' else 'Left the institution (CampusTwin)' end)))
            or (x ->> 'status' = 'active' and st.status = 'opted_out' and st.status_reason like '%(CampusTwin)'))
  loop
    perform plc._d_set_student_status(p_org, r.id, r.to_status, r.reason);
    n_status := n_status + 1;
  end loop;
  return jsonb_build_object('inserted', coalesce((v_res ->> 'inserted')::int, 0), 'updated', coalesce((v_res ->> 'updated')::int, 0),
                            'errors', coalesce(v_res -> 'errors', '[]'::jsonb), 'terms', n_terms, 'terms_removed', n_drop, 'status', n_status);
end $$;

-- students the link put in Placement and that are still active there (the nightly sync re-checks them)
create or replace function plc.link_ct_refs(p_org uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select s.source_ref from plc.student s where s.org_id = p_org and s.source_product = 'campustwin' and s.status = 'active'
$$;

create or replace function core.link_placement_send(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_set jsonb := core.link_settings(p_account, 'campustwin_placement_students'); n int := 0; v_ids bigint[];
begin
  if not core.link_on(p_account, 'campustwin_placement_students') then return 0; end if;
  for v_school in select core.account_schools(p_account) loop
    select array_agg(x) into v_ids from (
      select x from public.link_placement_eligible(v_school, v_set) x
      union
      -- 0616: in Placement through the link but no longer eligible (held back, left without a status event): sent so Placement updates
      select s.id from public.student s
       where s.school_id = v_school
         and s.id::text in (select r from core.account_orgs(p_account, 'placement') o cross join lateral plc.link_ct_refs(o) r where r ~ '^[0-9]+$')
      limit 5000) z;
    n := n + coalesce(core.link_students_emit(v_school, v_ids, 'students.changed', 'sync'), 0);
  end loop;
  return n;
end $$;

-- results: a hold set or lifted re-sends too (the rows decide what Placement may show)
create or replace function public.link_people_results_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select n.school_id, array_agg(distinct n.student_id) ids from new_rows n
            where n.published_at is not null group by n.school_id loop
    if core.link_on_school(r.school_id, 'campustwin_placement_students') then
      perform core.link_students_emit(r.school_id, r.ids, 'students.changed', 'results');
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'link events for results not stored: %', sqlerrm;
  return null;
end $$;

revoke all on function core.links_on_student_exit(), public.link_graduation_state(bigint, bigint[]), alum.link_ct_graduation_withdrawn(core.link_event),
  public.link_graduate_conferred(bigint, bigint[]), alum.link_ct_graduates(core.link_event), public.link_placement_eligible(bigint, jsonb),
  public.link_placement_rows(bigint, bigint[], jsonb), plc.link_take_students(uuid, jsonb), plc.link_ct_refs(uuid), core.link_placement_send(uuid),
  public.link_people_results_emit()
  from public, anon, authenticated, service_role;

select core.link_register_handler('students.graduation_withdrawn', 'campustwin_alumni_graduates', 'alumni', 'alum.link_ct_graduation_withdrawn');

commit;
