-- Self-test for 0271: a teacher who is also a parent at the same school switches to the parent view and back, with
-- the website's institution header set as the app sends it. Rolled back.
begin;
do $$ declare u uuid := gen_random_uuid(); v_school bigint; v_slug text; v_g bigint; v_child bigint; v_st bigint; r text; ok boolean;
begin
  select g.school_id, g.id, gs.student_id, s.slug into v_school, v_g, v_child, v_slug
  from public.guardian g join public.guardian_student gs on gs.guardian_id = g.id join public.school s on s.id = g.school_id
  where s.institution_type = 'school' and not exists (select 1 from public.profile p where p.guardian_id = g.id)
    and not exists (select 1 from public.person_membership m where m.guardian_id = g.id) limit 1;
  if v_g is null then raise exception 'FAIL no parent to test with'; end if;
  insert into auth.users (id, email, aud, role) values (u, 'qa-switch@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Switch', 'qa-switch@example.com', 'subject_teacher') returning id into v_st;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', 'QA Switch', v_school, v_st);
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (u, v_school, 'guardian', v_g);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', v_slug)::text, true);
  set local role authenticated;
  if app.my_role()::text <> 'staff' then raise exception 'FAIL starts as staff: %', app.my_role(); end if;
  if app.owns_student(v_child) then raise exception 'FAIL staff view must not own the child'; end if;
  if public.switch_role('student') then raise exception 'FAIL switched to a role not held'; end if;
  if not public.switch_role('guardian') then raise exception 'FAIL switch to parent'; end if;
  if app.my_role()::text <> 'guardian' then raise exception 'FAIL parent view role: %', app.my_role(); end if;
  if app.my_guardian_id() is distinct from v_g then raise exception 'FAIL parent id'; end if;
  if app.my_staff_id() is not null then raise exception 'FAIL parent view still acts as staff'; end if;
  if not app.owns_student(v_child) then raise exception 'FAIL parent view sees own child'; end if;
  if not public.switch_role('staff') then raise exception 'FAIL switch back'; end if;
  if app.my_staff_id() is distinct from v_st then raise exception 'FAIL back to staff'; end if;
  reset role;
  raise notice 'role switch OK';
end $$;
rollback;
