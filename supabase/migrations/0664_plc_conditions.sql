-- 0664 Conditions check, area 06 (Placement).
-- 1. Stale corrections: a CGPA or backlog count the office approved as a student correction no longer pins the value
--    for ever. Results that CampusTwin sends (published results) always replace it; an office sheet import still keeps
--    the student's approved correction.
-- 2. A student who left the institution (CampusTwin "transferred") gets the new status "left" instead of "opted out".
--    "left" cannot apply, is not counted in batch reports (NIRF, NAAC, placement %), and existing records are moved.
--    If the same student reappears from another campus of the university (same roll / university registration number),
--    the record is moved to the new campus record and becomes active again (offers and applications stay with it).
-- 3. An office "allow" override lifts marks rules but not debarred / opted-out / graduated / left status ("placed" is
--    its own rule and can still be allowed by the head).
-- 4. One outcome per student in reports: "entrepreneur" only when the student has no accepted job.
-- 5. Debarred or left: open applications (registered / shortlisted) are withdrawn with that reason; an on-campus offer
--    cannot be recorded for a debarred student (off-campus offers still can, with a note).
-- 6. A cancelled drive withdraws its open applications ("Drive cancelled").
-- 7. "Joined" can be undone by the office (marked by mistake), with a reason: the offer goes back to accepted.
begin;

alter table plc.student drop constraint if exists student_status_check;
alter table plc.student add constraint student_status_check
  check (status = any (array['active', 'placed', 'opted_out', 'debarred', 'graduated', 'left']));

update plc.student set status = 'left'
 where status = 'opted_out' and status_reason like 'Left the institution (CampusTwin)%';

CREATE OR REPLACE FUNCTION plc._stu_import_core(p_org uuid, p_product text, p_rows jsonb, p_apply boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_n int; v_ins int := 0; v_upd int := 0; v_match int; v_err jsonb; v_errc int; v_ids jsonb; v_trusted boolean := coalesce(auth.role(), '') = 'service_role';
  v_num text := '^[0-9]{1,3}(\.[0-9]{1,2})?$';
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Rows must be a list'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n = 0 then raise exception 'There are no rows to import'; end if;
  if v_n > 500 then raise exception 'Import at most 500 rows at a time'; end if;
  drop table if exists pg_temp._plc_imp;
  create temp table _plc_imp on commit drop as
  select o.ord::int ord,
         nullif(left(btrim(x ->> 'roll_number'), 41), '') roll_number, nullif(left(btrim(x ->> 'full_name'), 151), '') full_name,
         nullif(lower(btrim(x ->> 'email')), '') email, nullif(btrim(x ->> 'phone'), '') phone, nullif(btrim(x ->> 'dob'), '') raw_dob,
         nullif(lower(btrim(x ->> 'gender')), '') gender, nullif(left(btrim(x ->> 'campus'), 81), '') campus,
         nullif(left(btrim(x ->> 'department'), 121), '') department, nullif(left(btrim(x ->> 'programme'), 121), '') programme,
         nullif(left(btrim(x ->> 'branch'), 121), '') branch, nullif(btrim(x ->> 'batch_year'), '') raw_batch,
         nullif(btrim(x ->> 'tenth_pct'), '') raw_10, nullif(btrim(x ->> 'twelfth_pct'), '') raw_12, nullif(btrim(x ->> 'diploma_pct'), '') raw_dip,
         nullif(btrim(x ->> 'ug_pct'), '') raw_ug, nullif(btrim(x ->> 'cgpa'), '') raw_cgpa, nullif(btrim(x ->> 'active_backlogs'), '') raw_ab,
         nullif(btrim(x ->> 'history_backlogs'), '') raw_hb, nullif(btrim(x ->> 'gap_months'), '') raw_gap,
         nullif(left(btrim(x ->> 'source_ref'), 121), '') source_ref,
         null::date dob, null::smallint batch_year, null::numeric tenth_pct, null::numeric twelfth_pct, null::numeric diploma_pct, null::numeric ug_pct,
         null::numeric cgpa, null::smallint active_backlogs, null::smallint history_backlogs, null::smallint gap_months,
         null::bigint sid, null::text err, null::text action
  from jsonb_array_elements(p_rows) with ordinality o(x, ord);

  update _plc_imp set err = case
      when full_name is null then 'no name'
      when roll_number is null then 'no roll number'
      when char_length(roll_number) > 40 then 'roll number too long'
      when char_length(full_name) > 150 then 'name too long'
      when email is not null and email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'email does not look right'
      when phone is not null and char_length(phone) > 20 then 'phone too long'
      when raw_dob is not null and raw_dob !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then 'date of birth must be YYYY-MM-DD'
      when gender is not null and gender not in ('female', 'male', 'other', 'undisclosed') then 'gender must be female, male, other or undisclosed'
      when raw_batch is not null and (raw_batch !~ '^[0-9]{4}$' or raw_batch::int not between 1990 and 2100) then 'batch must be a year like 2026'
      when raw_10 is not null and (raw_10 !~ v_num or raw_10::numeric > 100) then '10th % must be 0 to 100'
      when raw_12 is not null and (raw_12 !~ v_num or raw_12::numeric > 100) then '12th % must be 0 to 100'
      when raw_dip is not null and (raw_dip !~ v_num or raw_dip::numeric > 100) then 'diploma % must be 0 to 100'
      when raw_ug is not null and (raw_ug !~ v_num or raw_ug::numeric > 100) then 'graduation % must be 0 to 100'
      when raw_cgpa is not null and (raw_cgpa !~ v_num or raw_cgpa::numeric > 10) then 'CGPA must be 0 to 10'
      when raw_ab is not null and raw_ab !~ '^[0-9]{1,2}$' then 'active backlogs must be a whole number'
      when raw_hb is not null and raw_hb !~ '^[0-9]{1,2}$' then 'backlog history must be a whole number'
      when raw_gap is not null and (raw_gap !~ '^[0-9]{1,3}$' or raw_gap::int > 240) then 'gap must be months, up to 240'
      when p_product is not null and source_ref is null then 'missing source_ref'
      when source_ref is not null and char_length(source_ref) > 120 then 'source_ref too long' end
  where true;
  -- dates that look right but are not real dates
  update _plc_imp set err = 'date of birth is not a real date' where err is null and raw_dob is not null
    and coalesce(plc._stu_try_date(raw_dob) between date '1940-01-01' and date '2015-12-31', false) is false;
  update _plc_imp set dob = raw_dob::date, batch_year = raw_batch::smallint, tenth_pct = raw_10::numeric, twelfth_pct = raw_12::numeric,
         diploma_pct = raw_dip::numeric, ug_pct = raw_ug::numeric, cgpa = raw_cgpa::numeric, active_backlogs = raw_ab::smallint,
         history_backlogs = raw_hb::smallint, gap_months = raw_gap::smallint
  where err is null;
  update _plc_imp i set err = 'repeated in this file' where i.err is null and exists (
    select 1 from _plc_imp j where j.err is null and j.ord < i.ord
      and (lower(j.roll_number) = lower(i.roll_number) or (i.email is not null and j.email = i.email)
           or (p_product is not null and j.source_ref = i.source_ref)));
  -- match: by (product, source_ref), then by roll number
  update _plc_imp i set sid = coalesce(
      case when p_product is not null then (select s.id from plc.student s where s.org_id = p_org and s.source_product = p_product and s.source_ref = i.source_ref) end,
      (select s.id from plc.student s where s.org_id = p_org and lower(btrim(s.roll_number)) = lower(i.roll_number)))
  where i.err is null;
  update _plc_imp i set err = 'roll number belongs to a record from another source' where i.err is null and p_product is not null and i.sid is not null
    and exists (select 1 from plc.student s where s.id = i.sid and s.source_ref is not null and (s.source_product is distinct from p_product or s.source_ref <> i.source_ref));
  update _plc_imp i set err = 'roll number already used by another record' where i.err is null and i.sid is not null
    and exists (select 1 from plc.student s where s.org_id = p_org and lower(btrim(s.roll_number)) = lower(i.roll_number) and s.id <> i.sid);
  update _plc_imp i set err = 'email already belongs to another student' where i.err is null and i.email is not null
    and exists (select 1 from plc.student s where s.org_id = p_org and lower(s.email) = i.email and s.id is distinct from i.sid);
  -- scope (an office person importing; the service role is unscoped)
  if not v_trusted then
    update _plc_imp i set err = 'outside your scope' where i.err is null and (
      not plc._stu_office_ok(p_org, i.campus, i.department, i.programme)
      or (i.sid is not null and not exists (select 1 from plc.student s where s.id = i.sid and plc._stu_office_ok(p_org, s.campus, s.department, s.programme))));
  end if;
  update _plc_imp set action = case when err is not null then 'error' when sid is null then 'insert' else 'update' end where true;
  select count(*) filter (where action = 'insert'), count(*) filter (where action = 'update') into v_ins, v_match from _plc_imp;
  select coalesce(jsonb_agg(jsonb_build_object('row', ord, 'reason', err) order by ord), '[]'), count(*) into v_err, v_errc
    from (select ord, err from _plc_imp where action = 'error' order by ord limit 50) z;
  select count(*) into v_errc from _plc_imp where action = 'error';
  if not p_apply then
    return jsonb_build_object('preview', true, 'inserted', v_ins, 'would_update', v_match, 'error_count', v_errc, 'errors', v_err);
  end if;

  perform set_config('plc.quiet', 'on', true);
  -- a value present in the row replaces the record's value unless the student corrected that field (edited_by_student)
  with u as (
    update plc.student s set
      full_name = case when i.full_name is not null and not 'full_name' = any (s.edited_by_student) then i.full_name else s.full_name end,
      roll_number = coalesce(i.roll_number, s.roll_number),
      email = coalesce(i.email, s.email),
      phone = case when i.phone is not null and not 'phone' = any (s.edited_by_student) then i.phone else s.phone end,
      dob = case when i.dob is not null and not 'dob' = any (s.edited_by_student) then i.dob else s.dob end,
      gender = case when i.gender is not null and not 'gender' = any (s.edited_by_student) then i.gender else s.gender end,
      campus = coalesce(i.campus, s.campus), department = coalesce(i.department, s.department), programme = coalesce(i.programme, s.programme),
      branch = case when i.branch is not null and not 'branch' = any (s.edited_by_student) then i.branch else s.branch end,
      batch_year = coalesce(i.batch_year, s.batch_year),
      tenth_pct = case when i.tenth_pct is not null and not 'tenth_pct' = any (s.edited_by_student) then i.tenth_pct else s.tenth_pct end,
      twelfth_pct = case when i.twelfth_pct is not null and not 'twelfth_pct' = any (s.edited_by_student) then i.twelfth_pct else s.twelfth_pct end,
      diploma_pct = case when i.diploma_pct is not null and not 'diploma_pct' = any (s.edited_by_student) then i.diploma_pct else s.diploma_pct end,
      ug_pct = case when i.ug_pct is not null and not 'ug_pct' = any (s.edited_by_student) then i.ug_pct else s.ug_pct end,
      cgpa = case when i.cgpa is not null and (p_product is not null or not 'cgpa' = any (s.edited_by_student)) then i.cgpa else s.cgpa end,   -- 0664: published results win
      active_backlogs = case when i.active_backlogs is not null and (p_product is not null or not 'active_backlogs' = any (s.edited_by_student)) then i.active_backlogs else s.active_backlogs end,
      history_backlogs = case when i.history_backlogs is not null and (p_product is not null or not 'history_backlogs' = any (s.edited_by_student)) then i.history_backlogs else s.history_backlogs end,
      gap_months = case when i.gap_months is not null and not 'gap_months' = any (s.edited_by_student) then i.gap_months else s.gap_months end,
      source_product = case when s.source_ref is null and p_product is not null then p_product else s.source_product end,
      source_ref = case when s.source_ref is null and p_product is not null then i.source_ref else s.source_ref end,
      verified_via = case when p_product is not null then 'institution_record' else coalesce(s.verified_via, 'office') end,
      verified_at = now(), verified_by = auth.uid()
    from _plc_imp i
    where i.sid = s.id and i.action = 'update'
      and (s.full_name, s.roll_number, s.email, s.phone, s.dob, s.gender, s.campus, s.department, s.programme, s.branch, s.batch_year, s.tenth_pct,
           s.twelfth_pct, s.diploma_pct, s.ug_pct, s.cgpa, s.active_backlogs, s.history_backlogs, s.gap_months, s.source_product, s.source_ref)
          is distinct from (
           case when i.full_name is not null and not 'full_name' = any (s.edited_by_student) then i.full_name else s.full_name end,
           coalesce(i.roll_number, s.roll_number), coalesce(i.email, s.email),
           case when i.phone is not null and not 'phone' = any (s.edited_by_student) then i.phone else s.phone end,
           case when i.dob is not null and not 'dob' = any (s.edited_by_student) then i.dob else s.dob end,
           case when i.gender is not null and not 'gender' = any (s.edited_by_student) then i.gender else s.gender end,
           coalesce(i.campus, s.campus), coalesce(i.department, s.department), coalesce(i.programme, s.programme),
           case when i.branch is not null and not 'branch' = any (s.edited_by_student) then i.branch else s.branch end,
           coalesce(i.batch_year, s.batch_year),
           case when i.tenth_pct is not null and not 'tenth_pct' = any (s.edited_by_student) then i.tenth_pct else s.tenth_pct end,
           case when i.twelfth_pct is not null and not 'twelfth_pct' = any (s.edited_by_student) then i.twelfth_pct else s.twelfth_pct end,
           case when i.diploma_pct is not null and not 'diploma_pct' = any (s.edited_by_student) then i.diploma_pct else s.diploma_pct end,
           case when i.ug_pct is not null and not 'ug_pct' = any (s.edited_by_student) then i.ug_pct else s.ug_pct end,
           case when i.cgpa is not null and (p_product is not null or not 'cgpa' = any (s.edited_by_student)) then i.cgpa else s.cgpa end,
           case when i.active_backlogs is not null and (p_product is not null or not 'active_backlogs' = any (s.edited_by_student)) then i.active_backlogs else s.active_backlogs end,
           case when i.history_backlogs is not null and (p_product is not null or not 'history_backlogs' = any (s.edited_by_student)) then i.history_backlogs else s.history_backlogs end,
           case when i.gap_months is not null and not 'gap_months' = any (s.edited_by_student) then i.gap_months else s.gap_months end,
           case when s.source_ref is null and p_product is not null then p_product else s.source_product end,
           case when s.source_ref is null and p_product is not null then i.source_ref else s.source_ref end)
    returning s.id)
  select count(*), coalesce(jsonb_agg(id), '[]') into v_upd, v_ids from u;

  with ins as (
    insert into plc.student (org_id, roll_number, full_name, email, phone, dob, gender, campus, department, programme, branch, batch_year,
                             tenth_pct, twelfth_pct, diploma_pct, ug_pct, cgpa, active_backlogs, history_backlogs, gap_months,
                             verified_via, verified_by, verified_at, source_product, source_ref)
    select p_org, i.roll_number, i.full_name, i.email, i.phone, i.dob, i.gender, i.campus, i.department, i.programme, i.branch, i.batch_year,
           i.tenth_pct, i.twelfth_pct, i.diploma_pct, i.ug_pct, i.cgpa, coalesce(i.active_backlogs, 0), coalesce(i.history_backlogs, 0), coalesce(i.gap_months, 0),
           case when p_product is not null then 'institution_record' else 'office' end, auth.uid(), now(), p_product,
           case when p_product is not null then i.source_ref end
    from _plc_imp i where i.action = 'insert' order by i.ord
    returning id)
  select v_ids || coalesce(jsonb_agg(id), '[]'), count(*) into v_ids, v_ins from ins;
  perform set_config('plc.quiet', 'off', true);
  perform plc.audit_event(p_org, 'approval', case when p_product is null then 'students imported' else 'students imported from ' || p_product end,
                          'student', null, coalesce(p_product, 'sheet'), jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'errors', v_errc, 'rows', v_n));
  return jsonb_build_object('preview', false, 'inserted', v_ins, 'updated', v_upd, 'skipped', v_match - v_upd, 'error_count', v_errc,
                            'errors', v_err, 'ids', v_ids);
end $function$;


CREATE OR REPLACE FUNCTION plc.link_take_students(p_org uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_active jsonb; v_res jsonb := '{}'::jsonb; v_claims text := current_setting('request.jwt.claims', true); n_terms int := 0; n_status int := 0; r record;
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
  end if;
  for r in
    select st.id, case x ->> 'status' when 'alumni' then 'graduated' else 'left' end to_status,   -- 0664: its own status
           case x ->> 'status' when 'alumni' then 'Graduated (CampusTwin)' else 'Left the institution (CampusTwin)' end reason
      from jsonb_array_elements(p_rows) x
      join plc.student st on st.org_id = p_org and st.source_product = 'campustwin' and st.source_ref = x ->> 'source_ref'
     where x ->> 'status' in ('alumni', 'transferred')
       and st.status not in ('placed', 'debarred', 'graduated', 'left')
  loop
    perform plc._d_set_student_status(p_org, r.id, r.to_status, r.reason);
    n_status := n_status + 1;
  end loop;
  return jsonb_build_object('inserted', coalesce((v_res ->> 'inserted')::int, 0), 'updated', coalesce((v_res ->> 'updated')::int, 0),
                            'errors', coalesce(v_res -> 'errors', '[]'::jsonb), 'terms', n_terms, 'status', n_status);
end $function$;


CREATE OR REPLACE FUNCTION plc._c_eval(p_org uuid, p_rules jsonb, p_job bigint, p_student bigint DEFAULT NULL::bigint)
 RETURNS TABLE(student_id bigint, ok boolean, failed_rules text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb := coalesce(p_rules, '{}'); j plc.job; v_ctc numeric; v_kind text; v_pol boolean; v_blocked bigint[] := '{}';
begin
  if p_job is not null then select * into j from plc.job where id = p_job and org_id = p_org; end if;
  v_ctc := coalesce(j.ctc_max, j.ctc_min, j.stipend * 12);
  v_kind := case j.kind when 'internship' then 'internship' when 'ppo_conversion' then 'ppo' else 'offer' end;
  v_pol := coalesce((r ->> 'apply_policy')::boolean, false);

  if v_pol and p_student is not null and to_regprocedure('plc.policy_check(bigint,numeric,text,bigint,bigint)') is not null then
    execute 'select case when coalesce((select c.allowed from plc.policy_check($1, $2, $3, null, null) c limit 1), true) then ''{}''::bigint[] else array[$1] end'
      into v_blocked using p_student, v_ctc, v_kind;
  elsif v_pol and p_student is null and to_regprocedure('plc.policy_block_set(uuid,numeric,text)') is not null then
    execute 'select coalesce(array_agg(distinct b.student_id), ''{}'') from plc.policy_block_set($1, $2, $3) b where not b.allowed'
      into v_blocked using p_org, v_ctc, v_kind;
  end if;

  return query
  with s as (
    select st.* from plc.student st where st.org_id = p_org and (p_student is null or st.id = p_student)
  ), f as (
    select s.id,
      array_remove(array[
        case when s.status in ('debarred', 'opted_out', 'graduated', 'left') then 'status' when s.status = 'placed' and not v_pol then 'placed' end,
        case when r ? 'min_cgpa' and coalesce(s.cgpa, -1) < (r ->> 'min_cgpa')::numeric then 'min_cgpa' end,
        case when r ? 'min_tenth' and coalesce(s.tenth_pct, -1) < (r ->> 'min_tenth')::numeric then 'min_tenth' end,
        case when r ? 'min_twelfth' and not (coalesce(s.twelfth_pct, -1) >= (r ->> 'min_twelfth')::numeric
              or (coalesce((r ->> 'twelfth_or_diploma')::boolean, false) and coalesce(s.diploma_pct, -1) >= (r ->> 'min_twelfth')::numeric)) then 'min_twelfth' end,
        case when r ? 'min_diploma' and coalesce(s.diploma_pct, -1) < (r ->> 'min_diploma')::numeric then 'min_diploma' end,
        case when r ? 'min_ug_pct' and coalesce(s.ug_pct, -1) < (r ->> 'min_ug_pct')::numeric then 'min_ug_pct' end,
        case when r ? 'max_active_backlogs' and s.active_backlogs > (r ->> 'max_active_backlogs')::int then 'max_active_backlogs' end,
        case when r ? 'max_history_backlogs' and s.history_backlogs > (r ->> 'max_history_backlogs')::int then 'max_history_backlogs' end,
        case when r ? 'max_gap_months' and s.gap_months > (r ->> 'max_gap_months')::int then 'max_gap_months' end,
        case when jsonb_array_length(coalesce(r -> 'programmes', '[]')) > 0 and not coalesce((r -> 'programmes') ? s.programme, false) then 'programmes' end,
        case when jsonb_array_length(coalesce(r -> 'branches', '[]')) > 0 and not coalesce((r -> 'branches') ? s.branch, false) then 'branches' end,
        case when jsonb_array_length(coalesce(r -> 'campuses', '[]')) > 0 and not coalesce((r -> 'campuses') ? s.campus, false) then 'campuses' end,
        case when jsonb_array_length(coalesce(r -> 'batch_years', '[]')) > 0 and not coalesce((r -> 'batch_years') @> to_jsonb(s.batch_year::int), false) then 'batch_years' end,
        case when jsonb_array_length(coalesce(r -> 'flags', '[]')) > 0 and exists (
               select 1 from jsonb_array_elements_text(r -> 'flags') need
               where not exists (select 1 from plc.student_flag sf where sf.org_id = p_org and sf.student_id = s.id and sf.flag_key = need)) then 'flags' end,
        case when v_pol and s.id = any (v_blocked) then 'policy' end,
        case when o.kind = 'block' then 'blocked' end
      ], null) fr,
      o.kind ok_kind
    from s left join plc.eligibility_override o on o.org_id = p_org and o.job_id = p_job and o.student_id = s.id
  )
  -- 0664: an "allow" override lifts marks rules, never debarred / opted-out / graduated / left
  select f.id, ((coalesce(f.ok_kind = 'allow', false) and not ('status' = any (f.fr))) or cardinality(f.fr) = 0), f.fr from f;
end $function$;


CREATE OR REPLACE FUNCTION plc._d_pop(p_org uuid, p_batch integer)
 RETURNS TABLE(id bigint, full_name text, roll_number text, campus text, department text, programme text, branch text, batch_year smallint, status text, gender text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare svc boolean := coalesce(auth.role(), '') = 'service_role'; all_ boolean := svc or plc._d_report_all(p_org);
begin
  -- office roles, or the service role (the outbound contract other products call)
  if not svc and plc.role(p_org) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select s.id, s.full_name, s.roll_number, s.campus, s.department, s.programme, s.branch, s.batch_year, s.status, s.gender
    from plc.student s
   where s.org_id = p_org and (p_batch is null or s.batch_year = p_batch) and s.status <> 'left'   -- 0664: left the institution: not in the batch
     and (all_ or plc._stu_scope_ok(p_org, s.campus, s.department, s.programme));
end $function$;


CREATE OR REPLACE FUNCTION plc._d_student_outcomes(p_org uuid, p_batch integer)
 RETURNS TABLE(id bigint, full_name text, roll_number text, campus text, department text, programme text, branch text, status text, gender text, placed boolean, higher_studies boolean, entrepreneur boolean, offers integer, accepted integer, best_ctc numeric, best_verified_ctc numeric, best_company text, best_offer_id bigint, tier text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb := plc._d_full((plc.active_policy(p_org)).rules);
begin
  return query
  with p as (select * from plc._d_pop(p_org, p_batch)),
  o as (
    select o.student_id,
           count(*)::int offers,
           count(*) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo'))::int accepted,
           max(o.ctc_total) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo')) best,
           max(o.ctc_total) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo') and o.verified_at is not null) best_v,
           (array_agg(o.id order by o.ctc_total desc nulls last, o.id) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo')))[1] best_id
      from plc.offer o join p on p.id = o.student_id
     where o.org_id = p_org and o.kind <> 'internship'
     group by o.student_id)
  select p.id, p.full_name, p.roll_number, p.campus, p.department, p.programme, p.branch, p.status, p.gender,
         coalesce(o.accepted, 0) > 0 or coalesce(oc.kind = 'placed', false), coalesce(oc.kind = 'higher_studies', false) and coalesce(o.accepted, 0) = 0,
         coalesce(oc.kind = 'entrepreneur', false) and coalesce(o.accepted, 0) = 0, coalesce(o.offers, 0), coalesce(o.accepted, 0), coalesce(o.best, oc.package_inr),
         coalesce(o.best_v, case when oc.kind = 'placed' and oc.verified then oc.package_inr end),
         coalesce(c.name, case when oc.kind = 'placed' then oc.employer end), o.best_id,
         case when coalesce(o.accepted, 0) > 0 or oc.kind = 'placed'
              then coalesce(nullif(bo.accept_check ->> 'tier', ''), plc.policy_tier(r, coalesce(o.best, oc.package_inr))) end
    from p
    left join o on o.student_id = p.id
    left join plc.offer bo on bo.id = o.best_id
    left join plc.company c on c.id = bo.company_id
    left join plc.outcome oc on oc.org_id = p_org and oc.student_id = p.id;
end $function$;


CREATE OR REPLACE FUNCTION plc.set_student_status(p_org uuid, p_student bigint, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s plc.student; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_status not in ('active', 'placed', 'opted_out', 'debarred', 'graduated', 'left') then raise exception 'Unknown status'; end if;
  select * into s from plc.student where id = p_student and org_id = p_org for update;
  if not found or not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then raise exception 'Student not found'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if p_status = 'debarred' and not plc._stu_head(p_org) then raise exception 'Only the placement head can debar a student'; end if;
  if p_status <> 'active' and char_length(coalesce(v_reason, '')) < 3 then raise exception 'Give a reason'; end if;
  if s.status = p_status then return; end if;
  update plc.student set status = p_status, status_reason = left(v_reason, 300), status_by = auth.uid(), status_at = now() where id = p_student;
  insert into plc.student_status_log (org_id, student_id, from_status, to_status, reason) values (p_org, p_student, s.status, p_status, left(v_reason, 300));
  perform plc.notify(p_org, s.user_id, 'student_status', 'student:' || p_student);
end $function$;


CREATE OR REPLACE FUNCTION plc._d_insert_offer(p_org uuid, p_student bigint, p_company bigint, p_application bigint, p_job bigint, p_internship bigint, p_kind text, p_title text, p_ctc numeric, p_breakup jsonb, p_location text, p_joining date, p_offered_on date, p_accept_by date, p_source text, p_note text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id bigint; snap jsonb; k text;
begin
  if p_kind not in ('offer', 'ppo', 'internship') then raise exception 'Unknown offer kind' using errcode = '22023'; end if;
  if coalesce(p_source, '') <> 'off_campus' and exists (select 1 from plc.student s where s.org_id = p_org and s.id = p_student and s.status = 'debarred') then
    raise exception 'This student is debarred from campus placements (an off-campus offer can still be recorded)' using errcode = '22023';   -- 0664
  end if;
  if char_length(btrim(coalesce(p_title, ''))) = 0 then raise exception 'Give the role or title' using errcode = '22023'; end if;
  if p_ctc is not null and p_ctc < 0 then raise exception 'The CTC cannot be negative' using errcode = '22023'; end if;
  if p_breakup is not null and jsonb_typeof(p_breakup) <> 'object' then raise exception 'The CTC breakup is not valid' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(coalesce(p_breakup, '{}'::jsonb)) loop
    if k not in ('fixed', 'variable', 'joining_bonus', 'retention_bonus', 'stock', 'relocation', 'benefits', 'other') then
      raise exception 'Unknown CTC part %', k using errcode = '22023'; end if;
    if k <> 'benefits' and jsonb_typeof(p_breakup->k) not in ('number', 'null') then raise exception 'CTC part % must be an amount', k using errcode = '22023'; end if;
  end loop;
  snap := plc._d_snapshot(p_org, p_student, p_ctc, p_kind, null);
  insert into plc.offer (org_id, student_id, company_id, application_id, job_id, internship_id, kind, title, ctc_total, ctc_breakup, location,
    joining_date, offered_on, accept_by, source, policy_id, policy_check, note, created_by)
  values (p_org, p_student, p_company, p_application, p_job, p_internship, p_kind, btrim(p_title), p_ctc, coalesce(jsonb_strip_nulls(p_breakup), '{}'::jsonb),
    nullif(btrim(coalesce(p_location, '')), ''), p_joining, coalesce(p_offered_on, (now() at time zone 'Asia/Kolkata')::date), p_accept_by, p_source,
    nullif(snap->>'policy_id', '')::bigint, snap, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  -- the application moves to 'offered' (package C's table; best effort if its status set differs)
  if p_application is not null then
    begin
      execute 'update plc.application set status = ''offered'', status_by = auth.uid(), status_at = now() where org_id = $1 and id = $2 and status not in (''offered'', ''joined'')' using p_org, p_application;
    exception when others then raise warning 'application status not changed: %', sqlerrm;
    end;
  end if;
  perform plc._d_notify_student(p_org, p_student, 'offer_issued', 'offer:' || v_id);
  return v_id;
exception when unique_violation then raise exception 'This application already has a live offer' using errcode = '23505';
end $function$;


-- debarred or left: open applications are withdrawn
create or replace function plc._g_student_status_apps() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update plc.application set status = 'withdrawn', status_reason = case new.status when 'debarred' then 'Debarred' else 'Left the institution' end,
         status_at = now(), status_by = auth.uid()
   where org_id = new.org_id and student_id = new.id and status in ('registered', 'shortlisted');
  return null;
end $$;
revoke all on function plc._g_student_status_apps() from public, anon, authenticated;
drop trigger if exists zz_student_status_apps on plc.student;
create trigger zz_student_status_apps after update of status on plc.student
  for each row when (new.status in ('debarred', 'left') and old.status is distinct from new.status) execute function plc._g_student_status_apps();

CREATE OR REPLACE FUNCTION plc.drive_set_status(p_drive bigint, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d plc.drive;
begin
  select * into d from plc.drive where id = p_drive for update;
  if d.id is null or not plc._c_company_write(d.org_id, d.company_id) then raise exception 'You cannot change this drive' using errcode = '42501'; end if;
  if d.status = p_status then return; end if;
  if d.status in ('completed', 'cancelled') then raise exception 'This drive is closed'; end if;
  if p_status not in ('planned', 'registration_open', 'in_progress', 'completed', 'cancelled') then raise exception 'Unknown status'; end if;
  if p_status = 'registration_open' then
    if exists (select 1 from plc.company c where c.id = d.company_id and c.status = 'blacklisted') then raise exception 'This company is blacklisted'; end if;
    if d.registration_deadline is null or d.registration_deadline <= now() then raise exception 'Set a registration deadline in the future first'; end if;
    if not exists (select 1 from plc.job j where j.drive_id = d.id and j.status = 'open') then raise exception 'Open at least one job of this drive first'; end if;
  end if;
  if p_status = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the reason for cancelling'; end if;
  update plc.drive set status = p_status, cancel_reason = case when p_status = 'cancelled' then left(btrim(p_reason), 500) end, updated_at = now() where id = d.id;
  if p_status = 'cancelled' then
    update plc.round set status = 'cancelled' where drive_id = d.id and status = 'scheduled';
    update plc.application a set status = 'withdrawn', status_reason = 'Drive cancelled', status_at = now(), status_by = auth.uid()   -- 0664
      from plc.job j where j.id = a.job_id and j.drive_id = d.id and a.org_id = d.org_id and a.status in ('registered', 'shortlisted');
    update plc.slot s set status = 'cancelled' from plc.round r where r.id = s.round_id and r.drive_id = d.id and s.status = 'scheduled';
    perform plc._c_notify_drive(d.org_id, d.id, 'drive_cancelled', 'drive:' || d.id);
  elsif p_status = 'registration_open' then
    perform plc.notify_office(d.org_id, 'drive_open', 'drive:' || d.id);
  end if;
end $function$;


CREATE OR REPLACE FUNCTION plc.offer_set_status(p_offer bigint, p_status text, p_reason text DEFAULT NULL::text, p_joined_on date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o plc.offer; s_status text;
begin
  select * into o from plc.offer where id = p_offer for update;
  if o.id is null or not plc._d_offer_office(o.org_id, o.student_id) then
    -- a recruiter may revoke an offer of its own company with a reason
    if not (o.id is not null and p_status = 'revoked' and plc._d_is_recruiter(o.org_id, o.company_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  end if;
  perform plc._d_writable(o.org_id);
  if p_status = 'revoked' and o.status not in ('issued', 'accepted', 'released') then raise exception 'Only an open, accepted or released offer can be revoked' using errcode = '22023';
  elsif p_status = 'joined' and o.status <> 'accepted' then raise exception 'Only an accepted offer can be marked joined' using errcode = '22023';
  elsif p_status = 'reneged' and o.status <> 'accepted' then raise exception 'Only an accepted offer can be marked as not joined' using errcode = '22023';
  elsif p_status = 'accepted' and o.status <> 'joined' then raise exception 'Only a joined offer can be set back to accepted' using errcode = '22023';
  elsif p_status = 'accepted' and not plc._d_offer_office(o.org_id, o.student_id) then raise exception 'Not allowed' using errcode = '42501';
  elsif p_status not in ('revoked', 'joined', 'reneged', 'accepted') then raise exception 'Unknown status' using errcode = '22023';
  end if;
  if p_status in ('revoked', 'reneged', 'accepted') and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason' using errcode = '22023'; end if;
  if p_status = 'accepted' then   -- 0664: "joined" marked by mistake
    update plc.offer set status = 'accepted', joined_on = null, status_reason = left('Joining undone: ' || btrim(p_reason), 500), updated_at = now() where id = o.id;
    if o.application_id is not null then
      update plc.application set status = 'offered', status_by = auth.uid(), status_at = now() where org_id = o.org_id and id = o.application_id and status = 'joined';
    end if;
    perform plc.audit_event(o.org_id, 'approval', 'joining undone', 'offer', o.id::text, left(btrim(p_reason), 160));
    return;
  end if;
  update plc.offer set status = p_status, status_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         joined_on = case when p_status = 'joined' then coalesce(p_joined_on, joining_date, (now() at time zone 'Asia/Kolkata')::date) else joined_on end,
         updated_at = now() where id = o.id;
  if p_status = 'joined' and o.application_id is not null then
    begin execute 'update plc.application set status = ''joined'', status_by = auth.uid(), status_at = now() where org_id = $1 and id = $2' using o.org_id, o.application_id;
    exception when others then raise warning 'application status not changed: %', sqlerrm; end;
  end if;
  if p_status in ('revoked', 'reneged') and o.kind <> 'internship' then
    select status into s_status from plc.student where org_id = o.org_id and id = o.student_id;
    if s_status = 'placed' and not exists (select 1 from plc.offer x where x.org_id = o.org_id and x.student_id = o.student_id and x.id <> o.id
                                              and x.kind <> 'internship' and x.status in ('accepted', 'joined')) then
      perform plc._d_set_student_status(o.org_id, o.student_id, 'active', 'Offer #' || o.id || ' ' || p_status || ': ' || btrim(p_reason));
    end if;
  end if;
  perform plc._d_notify_student(o.org_id, o.student_id, 'offer_' || p_status, 'offer:' || o.id);
end $function$;


commit;
