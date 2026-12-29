-- 1171: the principal opens a child's emergency card in a school (owner, 29 Dec 2026). Every opening is written to the access
-- log, as before. The full medical record stays with the nurse and the family.
CREATE OR REPLACE FUNCTION public.emergency_card(p_student bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text; v jsonb;
begin
  select st.full_name into v_name from public.student st where st.id = p_student and st.school_id = public.current_school_id();
  if v_name is null then raise exception 'Unknown student' using errcode = 'P0001'; end if;
  if not app.is_school_edition() or not (app.is_medical_officer() or app.owns_student(p_student) or p_student in (select app.my_ct_students()) or app.is_principal()) then
    raise exception 'Only the school nurse, the principal, the family and the class teacher can see the emergency card.' using errcode = 'P0001';
  end if;
  perform public.log_access('view', 'emergency_card', p_student::text, v_name);
  select jsonb_build_object(
    'name', v_name, 'class', app.student_class_label(p_student), 'admission_no', (select admission_no from public.student where id = p_student),
    'blood_group', p.blood_group, 'allergies', p.allergies,
    'conditions', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'kind', c.kind, 'instruction', c.emergency_instruction) order by c.created_at)
                    from public.student_condition c where c.student_id = p_student and c.active), '[]'),
    'emergency_name', p.emergency_name, 'emergency_phone', p.emergency_phone,
    'guardians', coalesce((select jsonb_agg(jsonb_build_object('name', g.full_name, 'relation', g.relation, 'phone', g.phone))
                    from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id where gs.student_id = p_student), '[]'),
    'fitness', (select jsonb_build_object('fit', f.fit, 'valid_until', f.valid_until) from public.student_sports_fitness f where f.student_id = p_student)
  ) into v
  from (select 1) one left join public.student_profile p on p.student_id = p_student;
  return v;
end $function$;
