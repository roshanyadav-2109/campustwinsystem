-- 1150: the rest of the student's and the staff member's own form, from an import.
--   ct_import_students_more: profile, identity, university number and father, mother and guardian as linked parents.
--     One parent record is shared by brothers and sisters. A blank value never wipes what is saved.
--   ct_import_staff_more: qualification, appointment and date of joining.
-- The students function is SECURITY DEFINER with the tables' own rules written out at the top (who may write parents,
-- profile and identity) and the institution on every lookup: row rules checked row by row took over 8 seconds a part.
-- What this person may not write is handed back as "unsaved" so the caller can keep it as an extra detail.

-- a name without titles, spaces and dots, to tell whether two spellings are one person
create or replace function app.ct_plain_name(p text) returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(regexp_replace(btrim(coalesce(p, '')), '^((mr|mrs|ms|dr|shri|shree|smt|sri|late)\M\.?\s*)+', '', 'i'), '[\s.]+', '', 'g'))
$$;
revoke all on function app.ct_plain_name(text) from public, anon;
grant execute on function app.ct_plain_name(text) to authenticated;

create or replace function public.ct_import_students_more(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id();
  v_profile boolean := coalesce(app.is_admin_scope(), false);
  v_identity boolean;
  x jsonb; p jsonb; g jsonb; v_sid bigint; v_gid bigint; v_rel text; v_name text; v_phone text; v_email text;
  cur public.student_profile; nu public.student_profile; ic public.student_identity; iu public.student_identity;
  unsaved text[]; notes text[]; changed boolean; n int; out jsonb := '[]'::jsonb;
begin
  if v_school is null or not coalesce(app.can_set_up(), false) or not coalesce(app.not_device(), false) then
    raise exception 'Only the office or the IT coordinator can do this' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Send at most 500 students at a time'; end if;
  v_identity := coalesce(app.is_office(), false) or (v_profile and public.is_higher_ed(v_school));

  for x in select value from jsonb_array_elements(p_rows) loop
    unsaved := '{}'; notes := '{}'; changed := false;
    select s.id into v_sid from public.student s where s.school_id = v_school and upper(s.admission_no) = upper(btrim(x ->> 'admission_no'));
    if v_sid is null then
      out := out || jsonb_build_object('line', x -> 'line', 'found', false);
      continue;
    end if;

    if nullif(btrim(x ->> 'university_reg_no'), '') is not null then
      begin
        update public.student set university_reg_no = btrim(x ->> 'university_reg_no')
         where id = v_sid and university_reg_no is distinct from btrim(x ->> 'university_reg_no');
        get diagnostics n = row_count; changed := changed or n > 0;
      exception when others then unsaved := unsaved || 'university_reg_no'::text; notes := notes || 'University number not saved'::text;
      end;
    end if;

    p := coalesce(x -> 'profile', '{}'::jsonb) - array['student_id', 'school_id', 'updated_at'];
    if p <> '{}'::jsonb then
      if not v_profile then
        unsaved := unsaved || 'profile'::text; notes := notes || 'Address and other profile details kept as extra details: only the office can save them'::text;
      else
        begin
          select * into cur from public.student_profile where student_id = v_sid;
          if cur.student_id is null then
            cur.student_id := v_sid; cur.school_id := v_school; cur.perm_same := true; cur.facilities := '{}'; cur.updated_at := now();
            nu := jsonb_populate_record(cur, p);
            insert into public.student_profile select nu.*;
            changed := true;
          else
            nu := jsonb_populate_record(cur, p);
            if nu is distinct from cur then
              update public.student_profile t set (admission_date, admitted_class, previous_school, mother_tongue, nationality, place_of_birth,
                  blood_group, house, address_line, city, state, pincode, allergies, medical_notes, emergency_name, emergency_phone,
                  mother_name, father_name, height_cm, weight_kg, medium, stream, prev_result, prev_percent, prev_attendance_days, facilities,
                  admission_quota, admission_programme, qual_board, qual_exam, qual_year, qual_roll_no, qual_marks, qual_max_marks, qual_cgpa,
                  qual_percent, perm_same, perm_line1, perm_line2, perm_city, perm_district, perm_state, perm_pincode, perm_country)
                = (nu.admission_date, nu.admitted_class, nu.previous_school, nu.mother_tongue, nu.nationality, nu.place_of_birth,
                  nu.blood_group, nu.house, nu.address_line, nu.city, nu.state, nu.pincode, nu.allergies, nu.medical_notes, nu.emergency_name,
                  nu.emergency_phone, nu.mother_name, nu.father_name, nu.height_cm, nu.weight_kg, nu.medium, nu.stream, nu.prev_result,
                  nu.prev_percent, nu.prev_attendance_days, nu.facilities, nu.admission_quota, nu.admission_programme, nu.qual_board,
                  nu.qual_exam, nu.qual_year, nu.qual_roll_no, nu.qual_marks, nu.qual_max_marks, nu.qual_cgpa, nu.qual_percent, nu.perm_same,
                  nu.perm_line1, nu.perm_line2, nu.perm_city, nu.perm_district, nu.perm_state, nu.perm_pincode, nu.perm_country)
               where t.student_id = v_sid;
              changed := true;
            end if;
          end if;
        exception when others then
          unsaved := unsaved || 'profile'::text; notes := notes || 'Profile details did not pass the checks and are kept as extra details'::text;
        end;
      end if;
    end if;

    p := coalesce(x -> 'identity', '{}'::jsonb) - array['student_id', 'school_id', 'updated_at'];
    if p <> '{}'::jsonb then
      if not v_identity then
        unsaved := unsaved || 'identity'::text; notes := notes || 'Identity and category kept for the office only'::text;
      else
        begin
          select * into ic from public.student_identity where student_id = v_sid;
          if ic.student_id is null then
            ic.student_id := v_sid; ic.school_id := v_school; ic.special_needs := false; ic.bpl := false; ic.disadvantaged := false;
            ic.aay := false; ic.rte_admission := false; ic.updated_at := now();
            iu := jsonb_populate_record(ic, p);
            insert into public.student_identity select iu.*;
            changed := true;
          else
            iu := jsonb_populate_record(ic, p);
            if iu is distinct from ic then
              update public.student_identity t set (apaar_id, pen, aadhaar_last4, category, religion, special_needs, special_needs_note, bpl,
                  aadhaar_name, minority, disadvantaged, aay, disability_type, udid_no, rte_admission)
                = (iu.apaar_id, iu.pen, iu.aadhaar_last4, iu.category, iu.religion, iu.special_needs, iu.special_needs_note, iu.bpl,
                  iu.aadhaar_name, iu.minority, iu.disadvantaged, iu.aay, iu.disability_type, iu.udid_no, iu.rte_admission)
               where t.student_id = v_sid;
              changed := true;
            end if;
          end if;
        exception when others then
          unsaved := unsaved || 'identity'::text;
          notes := notes || case when sqlstate = '23505' then 'Another student already has this APAAR ID or PEN; kept for the office as an extra detail'
                                 else 'Identity details did not pass the checks and are kept for the office' end;
        end;
      end if;
    end if;

    for g in select value from jsonb_array_elements(coalesce(x -> 'parents', '[]'::jsonb)) loop
      v_rel := nullif(btrim(g ->> 'relation'), ''); v_name := nullif(btrim(g ->> 'full_name'), '');
      v_phone := nullif(btrim(g ->> 'phone'), ''); v_email := lower(nullif(btrim(g ->> 'email'), ''));
      continue when v_name is null or v_rel is null;
      begin
        v_gid := null;
        -- already this student's: the same relation, else the same name
        select gd.id into v_gid from public.guardian_student gs join public.guardian gd on gd.id = gs.guardian_id
         where gs.student_id = v_sid and (lower(gd.relation) = lower(v_rel)
                or (lower(gd.full_name) = lower(v_name) and (gd.relation is null or v_rel = 'Guardian')))
         order by (lower(gd.relation) = lower(v_rel)) desc nulls last, gs.is_primary desc, gd.id limit 1;
        -- another person is on file in this place: neither is changed, the file's one is kept for the office to look at
        if v_gid is not null and (select app.ct_plain_name(gd.full_name) <> app.ct_plain_name(v_name) from public.guardian gd where gd.id = v_gid) then
          unsaved := unsaved || ('parent.' || lower(v_rel)); notes := notes || ('Another ' || lower(v_rel) || ' is on file; the one in this file is kept as an extra detail');
          continue;
        end if;
        if v_gid is null then
          -- on file through a brother or sister: the same name with the same phone or email
          if v_phone is not null or v_email is not null then
            select gd.id into v_gid from public.guardian gd
             where gd.school_id = v_school and lower(gd.full_name) = lower(v_name)
               and (gd.phone = v_phone or lower(gd.email) = v_email)
               and (gd.relation is null or lower(gd.relation) = lower(v_rel) or v_rel = 'Guardian')
             order by gd.id limit 1;
          end if;
          if v_gid is null then
            insert into public.guardian (full_name, relation, phone, email, occupation, organisation, income_band)
            values (left(v_name, 120), v_rel, v_phone, v_email, left(nullif(btrim(g ->> 'occupation'), ''), 80),
                    left(nullif(btrim(g ->> 'organisation'), ''), 120), left(nullif(btrim(g ->> 'income_band'), ''), 40))
            returning id into v_gid;
            changed := true;
          end if;
          if not exists (select 1 from public.guardian_student gs where gs.student_id = v_sid and gs.guardian_id = v_gid) then
            insert into public.guardian_student (guardian_id, student_id, is_primary)
            values (v_gid, v_sid, not exists (select 1 from public.guardian_student gs where gs.student_id = v_sid and gs.is_primary));
            changed := true;
          end if;
        end if;
        update public.guardian gd set
               relation = coalesce(gd.relation, v_rel), phone = coalesce(v_phone, gd.phone), email = coalesce(v_email, gd.email),
               occupation = coalesce(left(nullif(btrim(g ->> 'occupation'), ''), 80), gd.occupation),
               organisation = coalesce(left(nullif(btrim(g ->> 'organisation'), ''), 120), gd.organisation),
               income_band = coalesce(left(nullif(btrim(g ->> 'income_band'), ''), 40), gd.income_band)
         where gd.id = v_gid
           and (gd.relation, gd.phone, gd.email, gd.occupation, gd.organisation, gd.income_band) is distinct from
               (coalesce(gd.relation, v_rel), coalesce(v_phone, gd.phone), coalesce(v_email, gd.email),
                coalesce(left(nullif(btrim(g ->> 'occupation'), ''), 80), gd.occupation),
                coalesce(left(nullif(btrim(g ->> 'organisation'), ''), 120), gd.organisation),
                coalesce(left(nullif(btrim(g ->> 'income_band'), ''), 40), gd.income_band));
        get diagnostics n = row_count; changed := changed or n > 0;
      exception when others then
        unsaved := unsaved || ('parent.' || lower(v_rel)); notes := notes || (v_rel || ' details could not be saved and are kept as extra details');
      end;
    end loop;

    out := out || jsonb_build_object('line', x -> 'line', 'found', true, 'changed', changed, 'unsaved', to_jsonb(unsaved), 'notes', to_jsonb(notes));
  end loop;
  return out;
end $$;

create or replace function public.ct_import_staff_more(p_rows jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n int;
begin
  if v_school is null or not coalesce(app.can_set_up(), false) then raise exception 'Only the office or the IT coordinator can do this' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Send at most 1000 staff at a time'; end if;
  with x as (
    select coalesce(
             (select s.id from public.staff s where s.school_id = v_school and upper(s.employee_code) = upper(btrim(e ->> 'employee_code')) limit 1),
             (select s.id from public.staff s where s.school_id = v_school and lower(s.email) = lower(btrim(e ->> 'email')) order by s.id limit 1),
             (select s.id from public.staff s where s.school_id = v_school and lower(s.full_name) = lower(btrim(e ->> 'full_name'))
                 and s.phone is not distinct from nullif(e ->> 'phone', '') order by s.id desc limit 1)) id,
           case when e ->> 'qualification' in ('phd', 'mphil', 'net', 'set', 'pg', 'ug', 'diploma', 'other') then e ->> 'qualification' end q,
           case when e ->> 'appointment' in ('permanent', 'contract', 'guest', 'visiting', 'adhoc') then e ->> 'appointment' end a,
           public.ct_parse_date(e ->> 'joined_on') j
      from jsonb_array_elements(p_rows) e),
  u as (
    update public.staff s set qualification = coalesce(x.q, s.qualification), appointment = coalesce(x.a, s.appointment), joined_on = coalesce(x.j, s.joined_on)
      from x where s.id = x.id
       and (s.qualification, s.appointment, s.joined_on) is distinct from (coalesce(x.q, s.qualification), coalesce(x.a, s.appointment), coalesce(x.j, s.joined_on))
    returning 1)
  select count(*) into n from u;
  return jsonb_build_object('changed', n);
end $$;

revoke all on function public.ct_import_students_more(jsonb), public.ct_import_staff_more(jsonb) from public, anon;
grant execute on function public.ct_import_students_more(jsonb), public.ct_import_staff_more(jsonb) to authenticated;

notify pgrst, 'reload schema';
