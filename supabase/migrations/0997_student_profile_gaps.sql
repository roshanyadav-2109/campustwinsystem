-- 0997 Student profile gaps (owner, 12 Dec 2026): parent occupation, admission quota, qualifying exam and permanent address.
-- New nullable columns on public.student_profile (admission quota, programme, qualifying exam, permanent address with "same as current")
-- and on public.guardian (occupation, organisation, annual income band). Both tables keep their existing restrictive RLS; the office and
-- class teachers write them through the same save paths as before. my_student_profile (0993) is re-created to carry them; private fields
-- (medical notes, BPL, disadvantaged, special-needs notes, RTE) stay out. A parent's income band is shown only to that parent and to the student.
alter table public.student_profile
  add column if not exists admission_quota     text check (admission_quota is null or char_length(admission_quota) <= 60),
  add column if not exists admission_programme text check (admission_programme is null or char_length(admission_programme) <= 120),
  add column if not exists qual_board          text check (qual_board is null or char_length(qual_board) <= 120),
  add column if not exists qual_exam           text check (qual_exam is null or char_length(qual_exam) <= 80),
  add column if not exists qual_year           smallint check (qual_year is null or qual_year between 1950 and 2100),
  add column if not exists qual_roll_no        text check (qual_roll_no is null or char_length(qual_roll_no) <= 30),
  add column if not exists qual_marks          numeric(8,2) check (qual_marks is null or qual_marks >= 0),
  add column if not exists qual_max_marks      numeric(8,2) check (qual_max_marks is null or qual_max_marks > 0),
  add column if not exists qual_cgpa           numeric(4,2) check (qual_cgpa is null or qual_cgpa between 0 and 10),
  add column if not exists qual_percent        numeric(5,2) check (qual_percent is null or qual_percent between 0 and 100),
  add column if not exists perm_same           boolean not null default true,
  add column if not exists perm_line1          text check (perm_line1 is null or char_length(perm_line1) <= 160),
  add column if not exists perm_line2          text check (perm_line2 is null or char_length(perm_line2) <= 160),
  add column if not exists perm_city           text check (perm_city is null or char_length(perm_city) <= 80),
  add column if not exists perm_district       text check (perm_district is null or char_length(perm_district) <= 80),
  add column if not exists perm_state          text check (perm_state is null or char_length(perm_state) <= 60),
  add column if not exists perm_pincode        text check (perm_pincode is null or perm_pincode ~ '^[1-9][0-9]{5}$'),
  add column if not exists perm_country        text check (perm_country is null or char_length(perm_country) <= 60);
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'student_profile_qual_marks_le_max') then
    alter table public.student_profile add constraint student_profile_qual_marks_le_max
      check (qual_marks is null or qual_max_marks is null or qual_marks <= qual_max_marks);
  end if;
end $c$;

alter table public.guardian
  add column if not exists occupation   text check (occupation is null or char_length(occupation) <= 80),
  add column if not exists organisation text check (organisation is null or char_length(organisation) <= 120),
  add column if not exists income_band  text check (income_band is null or char_length(income_band) <= 40);

create or replace function public.my_student_profile(p_student bigint)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me boolean;
  v jsonb;
begin
  if p_student is null or p_student not in (select app.my_owned_students()) then return null; end if;
  v_me := exists (select 1 from public.current_membership() m where m.role = 'student' and m.student_id = p_student);
  select jsonb_build_object(
    'id', st.id, 'name', st.full_name, 'admission_no', st.admission_no, 'dob', st.dob, 'gender', st.gender, 'status', st.status,
    'email', st.email, 'phone', st.phone, 'university_reg_no', st.university_reg_no, 'photo', st.photo_path,
    'class', (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id
                join public.class c on c.id = sec.class_id join public.academic_year y on y.id = e.academic_year_id and y.is_current
               where e.student_id = st.id limit 1),
    'roll_no', (select e.roll_no from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
                 where e.student_id = st.id limit 1),
    'year', (select y.name from public.academic_year y where y.is_current and y.school_id = st.school_id limit 1),
    'profile', (select jsonb_build_object(
        'admission_date', p.admission_date, 'admitted_class', p.admitted_class, 'previous_school', p.previous_school,
        'prev_result', p.prev_result, 'prev_percent', p.prev_percent, 'prev_attendance_days', p.prev_attendance_days,
        'mother_tongue', p.mother_tongue, 'nationality', p.nationality, 'place_of_birth', p.place_of_birth, 'blood_group', p.blood_group,
        'house', p.house, 'medium', p.medium, 'stream', p.stream, 'height_cm', p.height_cm, 'weight_kg', p.weight_kg,
        'address_line', p.address_line, 'city', p.city, 'state', p.state, 'pincode', p.pincode,
        'allergies', p.allergies, 'emergency_name', p.emergency_name, 'emergency_phone', p.emergency_phone,
        'mother_name', p.mother_name, 'father_name', p.father_name, 'facilities', p.facilities,
        'admission_quota', p.admission_quota, 'admission_programme', p.admission_programme,
        'qual_board', p.qual_board, 'qual_exam', p.qual_exam, 'qual_year', p.qual_year, 'qual_roll_no', p.qual_roll_no,
        'qual_marks', p.qual_marks, 'qual_max_marks', p.qual_max_marks, 'qual_cgpa', p.qual_cgpa, 'qual_percent', p.qual_percent,
        'perm_same', p.perm_same, 'perm_line1', p.perm_line1, 'perm_line2', p.perm_line2, 'perm_city', p.perm_city, 'perm_district', p.perm_district,
        'perm_state', p.perm_state, 'perm_pincode', p.perm_pincode, 'perm_country', p.perm_country)
        from public.student_profile p where p.student_id = st.id),
    'identity', (select jsonb_build_object('apaar_id', i.apaar_id, 'pen', i.pen, 'aadhaar_last4', i.aadhaar_last4,
        'category', i.category, 'religion', i.religion, 'minority', i.minority)
        from public.student_identity i where i.student_id = st.id),
    'guardians', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.full_name, 'relation', g.relation, 'primary', gs.is_primary,
          'occupation', g.occupation, 'organisation', g.organisation,
          'income_band', case when v_me or g.id = app.my_guardian_id() then g.income_band end,
          'phone', case when v_me or g.id = app.my_guardian_id() then g.phone end,
          'email', case when v_me or g.id = app.my_guardian_id() then g.email end) order by gs.is_primary desc, g.full_name), '[]'::jsonb)
        from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id where gs.student_id = st.id))
  into v
  from public.student st
  where st.id = p_student and st.school_id = public.current_school_id();
  return v;
end $$;
revoke all on function public.my_student_profile(bigint) from public, anon;
grant execute on function public.my_student_profile(bigint) to authenticated;
