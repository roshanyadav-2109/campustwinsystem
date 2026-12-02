-- Self-test for 0652 (who may pick up a child). Rolled-back dry run on the Westbridge North demo campus; raises on failure.
do $$
declare v_school bigint := 14; v_stu bigint := 3736; v_par uuid; v_prin uuid; v_gate uuid; v_unit bigint := 317; v_tok text; v_pp bigint; v_gp bigint; j jsonb; v_ok boolean; v_guard text;
begin
  select pg.id into v_par from public.guardian_student g join public.profile pg on pg.guardian_id = g.guardian_id where g.student_id = v_stu limit 1;
  select p.id into v_prin from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'principal' and sf.left_on is null limit 1;
  select p.id into v_gate from ops.ops_unit_staff us join public.profile p on p.staff_id = us.staff_id where us.unit_id = v_unit and us.ends_on is null limit 1;
  select g.full_name into v_guard from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id where gs.student_id = v_stu limit 1;
  if v_par is null or v_prin is null or v_gate is null then raise exception 'FAIL setup: logins missing'; end if;
  -- the demo campus belongs to a university; gate passes are a school rule, so treat it as a school here
  update public.school set university_id = null where id = v_school;
  insert into public.id_card (school_id, student_id, academic_year_id) values (v_school, v_stu, (select id from public.academic_year where school_id = v_school and is_current limit 1)) returning verify_token into v_tok;

  -- 1. the parent adds an uncle to the pick-up list; another parent's child is refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_par, 'role', 'authenticated')::text, true);
  v_pp := public.ops_pickup_save(v_stu, 'QA  Uncle Ravi', 'Uncle', '9800000000');
  v_ok := false;
  begin perform public.ops_pickup_save((select s.id from public.student s where s.school_id = v_school and s.id <> v_stu and not app.owns_student(s.id) limit 1), 'QA Someone'); exception when others then v_ok := sqlerrm like '%Only a parent%'; end;
  if not v_ok then raise exception 'FAIL parent changed another child''s list'; end if;
  -- 3. passes record who picks up
  insert into ops.gate_pass (student_id, reason, pickup_name, leave_at, requested_by, ops_unit_id) values (v_stu, 'QA dentist', 'qa uncle ravi', now() + interval '30 minutes', v_par, v_unit) returning id into v_gp;
  if (select pickup_check from ops.gate_pass where id = v_gp) <> 'listed' then raise exception 'FAIL listed person not recognised'; end if;
  insert into ops.gate_pass (student_id, reason, pickup_name, leave_at, requested_by, ops_unit_id) values (v_stu, 'QA guardian', v_guard, now() + interval '2 days', v_par, v_unit) returning id into v_gp;
  if (select pickup_check from ops.gate_pass where id = v_gp) <> 'guardian' then raise exception 'FAIL guardian not recognised'; end if;
  insert into ops.gate_pass (student_id, reason, pickup_name, leave_at, requested_by, ops_unit_id) values (v_stu, 'QA stranger', 'QA Driver Unknown', now() + interval '30 minutes', v_par, v_unit) returning id into v_gp;
  if (select pickup_check from ops.gate_pass where id = v_gp) <> 'not_listed' then raise exception 'FAIL stranger not flagged'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- at the gate: not listed needs a written check; listed or checked goes through
  update ops.gate_pass set status = 'cancelled' where student_id = v_stu and pickup_name <> 'QA Driver Unknown' and status = 'requested';
  perform set_config('request.jwt.claims', json_build_object('sub', v_prin, 'role', 'authenticated')::text, true);
  update ops.gate_pass set status = 'approved' where id = v_gp;
  perform set_config('request.jwt.claims', json_build_object('sub', v_gate, 'role', 'authenticated')::text, true);
  j := public.ops_gate_scan(v_unit, v_tok, 'out');
  if not coalesce((j ->> 'need_reason')::boolean, false) then raise exception 'FAIL not-listed person let through without a check: %', j; end if;
  j := public.ops_gate_scan(v_unit, v_tok, 'out', true, 'Aadhaar seen, mother called');
  if not coalesce((j ->> 'ok')::boolean, false) or (select status from ops.gate_pass where id = v_gp) <> 'left' then raise exception 'FAIL checked person not let through: %', j; end if;
  if not exists (select 1 from ops.gate_log where gate_pass_id = v_gp and note like '%checked: Aadhaar%') then raise exception 'FAIL check not written in the gate log'; end if;

  -- 2. the principal bars a person: the list entry goes, passes are refused, the gate refuses an approved pass
  perform set_config('request.jwt.claims', json_build_object('sub', v_par, 'role', 'authenticated')::text, true);
  insert into ops.gate_pass (student_id, reason, pickup_name, leave_at, requested_by, ops_unit_id) values (v_stu, 'QA late', 'QA Uncle Ravi', now() + interval '20 minutes', v_par, v_unit) returning id into v_gp;
  perform set_config('request.jwt.claims', json_build_object('sub', v_prin, 'role', 'authenticated')::text, true);
  update ops.gate_pass set status = 'approved' where id = v_gp;
  -- (bar set directly so the approved pass stays, to test the gate)
  insert into ops.release_block (school_id, student_id, person_name, note) values (v_school, v_stu, 'qa uncle ravi', 'QA court order');
  perform set_config('request.jwt.claims', json_build_object('sub', v_gate, 'role', 'authenticated')::text, true);
  j := public.ops_gate_scan(v_unit, v_tok, 'out', true, 'anything');
  if coalesce((j ->> 'ok')::boolean, true) or (select status from ops.gate_pass where id = v_gp) <> 'approved' then raise exception 'FAIL barred person let through: %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_par, 'role', 'authenticated')::text, true);
  v_ok := false;
  begin insert into ops.gate_pass (student_id, reason, pickup_name, leave_at, requested_by, ops_unit_id) values (v_stu, 'QA again', 'QA Uncle Ravi', now() + interval '3 days', v_par, v_unit);
  exception when others then v_ok := sqlerrm like '%may not take%'; end;
  if not v_ok then raise exception 'FAIL pass for a barred person accepted'; end if;
  v_ok := false;
  begin perform public.ops_release_block_set(v_stu, 'Someone', 'parent tries'); exception when others then v_ok := sqlerrm like '%principal or management%'; end;
  if not v_ok then raise exception 'FAIL parent set a bar'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_prin, 'role', 'authenticated')::text, true);
  perform public.ops_release_block_set(v_stu, 'QA Uncle Ravi', 'QA order 2');
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from ops.pickup_person where id = v_pp and active) then raise exception 'FAIL barred person still on the pick-up list'; end if;
  raise notice 'test-0652 OK';
end $$;
