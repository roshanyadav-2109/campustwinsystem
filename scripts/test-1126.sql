-- Self-test for 1126 (college gate pass and the parent). Rolled back; raises on failure.
begin;
do $$
declare v_stu bigint := 3736; v_su uuid; v_pu uuid; v_office uuid; v_school bigint; v_hostel bigint; v_pass bigint; v_ok boolean;
begin
  select ps.id, pg.id, s.school_id into v_su, v_pu, v_school from public.student s join public.profile ps on ps.student_id = s.id and ps.role = 'student'
    join public.guardian_student g on g.student_id = s.id join public.profile pg on pg.guardian_id = g.guardian_id where s.id = v_stu limit 1;
  select p.id into v_office from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'office' and sf.left_on is null order by p.id limit 1;
  v_hostel := app.student_hostel(v_stu);
  if v_pu is null or v_office is null or v_hostel is null then raise exception 'FAIL setup'; end if;
  if not public.is_higher_ed(v_school) then raise exception 'FAIL setup: not a college'; end if;
  delete from ops.hostel_pass where student_id = v_stu;
  update ops.hostel set parent_gate = 'none' where id = v_hostel;

  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  v_pass := public.ask_hostel_pass(v_stu, 'home', 'QA default', now() + interval '2 days', now() + interval '3 days');
  if (select needs_parent from ops.hostel_pass where id = v_pass) then raise exception 'FAIL default asks a parent'; end if;
  -- the student is not staff: the setting cannot be read or changed
  v_ok := false; begin perform public.ops_hostel_parent_gate(v_hostel, 'approve'); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL student changed the setting'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  perform public.ops_hostel_parent_gate(v_hostel, 'approve');
  if public.ops_hostel_parent_gate(v_hostel) <> 'approve' then raise exception 'FAIL not saved'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  v_pass := public.ask_hostel_pass(v_stu, 'home', 'QA approve', now() + interval '10 days', now() + interval '11 days');
  if not (select needs_parent from ops.hostel_pass where id = v_pass) then raise exception 'FAIL parent not needed'; end if;
  v_ok := false; begin perform public.hostel_pass_step(v_pass, 'parent_no'); exception when others then v_ok := sqlerrm like 'Only a parent%'; end;
  if not v_ok then raise exception 'FAIL student said no for the parent'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform public.hostel_pass_step(v_pass, 'approve'); exception when others then v_ok := sqlerrm like '%parent%'; end;
  if not v_ok then raise exception 'FAIL approved without the parent'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pu, 'role', 'authenticated')::text, true);
  perform public.hostel_pass_step(v_pass, 'parent_no');
  if (select status from ops.hostel_pass where id = v_pass) <> 'declined' then raise exception 'FAIL not declined'; end if;
  -- a school is as before: a home pass always needs the parent, whatever the hostel column says; an outing never does
  perform set_config('request.jwt.claims', '', true);
  update ops.hostel set parent_gate = 'none' where id = v_hostel;
  update public.school set university_id = null, institution_type = 'school' where id = v_school;
  if public.is_higher_ed(v_school) then raise exception 'FAIL setup: still a college'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);
  v_pass := public.ask_hostel_pass(v_stu, 'home', 'QA school', now() + interval '20 days', now() + interval '21 days');
  if not (select needs_parent from ops.hostel_pass where id = v_pass) then raise exception 'FAIL school home pass lost the parent rule'; end if;
  v_pass := public.ask_hostel_pass(v_stu, 'outing', 'QA outing', date_trunc('day', now()) + interval '30 days 5 hours', date_trunc('day', now()) + interval '30 days 7 hours');
  if (select needs_parent from ops.hostel_pass where id = v_pass) then raise exception 'FAIL school outing needs a parent'; end if;
  raise notice 'test-1126 OK';
end $$;
rollback;
