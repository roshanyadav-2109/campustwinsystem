-- 0993 A student's (and parent's) own full profile, read-only (owner, 12 Dec 2026).
-- public.my_student_profile(p_student): everything the office holds about ONE student that the student / parent may see:
-- admission, personal, address, family, identity (APAAR, PEN, last 4 of Aadhaar, category, religion) and allergies.
-- Left out on purpose: medical notes, below-poverty-line, disadvantaged, special-needs notes, RTE: the office only.
-- Security definer; answers NULL unless p_student is the caller's own record (a student) or a child of the caller (a parent)
-- in the caller's current school. A parent sees only their own phone and email; a student sees every parent's contact.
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
        'mother_name', p.mother_name, 'father_name', p.father_name, 'facilities', p.facilities)
        from public.student_profile p where p.student_id = st.id),
    'identity', (select jsonb_build_object('apaar_id', i.apaar_id, 'pen', i.pen, 'aadhaar_last4', i.aadhaar_last4,
        'category', i.category, 'religion', i.religion, 'minority', i.minority)
        from public.student_identity i where i.student_id = st.id),
    'guardians', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.full_name, 'relation', g.relation, 'primary', gs.is_primary,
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
