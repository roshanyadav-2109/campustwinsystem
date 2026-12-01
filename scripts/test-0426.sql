-- Self-test for 0426: management gets the visitor list without phone; plain staff get nothing. Rolled back.
begin;
do $$
declare v_school bigint; u_m uuid := gen_random_uuid(); u_t uuid := gen_random_uuid(); s_m bigint; s_t bigint; v bigint;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — Ops G 0426', 'sample-opsg-0426', true) returning id into v_school;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Mgmt', 'qa-opsg-26-m@example.com', 'management') returning id into s_m;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Teacher', 'qa-opsg-26-t@example.com', 'subject_teacher') returning id into s_t;
  insert into auth.users (id, email, aud, role) values (u_m, 'qa-opsg-26-m@example.com', 'authenticated', 'authenticated'), (u_t, 'qa-opsg-26-t@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u_m, 'staff', 'QA Mgmt', v_school, s_m), (u_t, 'staff', 'QA Teacher', v_school, s_t);
  insert into public.visitor (school_id, name, phone, id_proof) values (v_school, 'QA Guest', '9999999999', 'DL') returning id into v;
  perform set_config('request.jwt.claims', json_build_object('sub', u_m, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.opsg_visitors_brief_all() where id = v and phone is null) then raise exception 'FAIL management brief list'; end if;
  if exists (select 1 from public.visitor where id = v) then raise exception 'FAIL management reads visitor rows'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_t, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.opsg_visitors_brief_all()) then raise exception 'FAIL teacher reads visitors'; end if;
  reset role;
end $$;
rollback;
