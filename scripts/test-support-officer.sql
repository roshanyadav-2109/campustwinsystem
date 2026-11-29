-- Self-test for 0265 (CampusTwin Support Officers) on Greenfield (8). Rolled back.
--  * an officer with no grant gets nothing; an unassigned officer can't be granted;
--  * the institution grants read-only, the console sees can_write = false;
--  * an expired grant gives nothing; a revoked grant gives nothing;
--  * a teacher can't grant; once there's a Head, the principal can't grant;
--  * the support RPCs never return medical or salary data (they only return grant info);
--  * grants, revokes, requests and views are written to the access log.
begin;
do $$ declare pu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  v_p bigint; v_t bigint; v_m bigint; v_off bigint; v_off2 bigint; v_g bigint; r record; n int; j jsonb; v_has boolean;
begin
  -- this test assumes Greenfield has no Head; skip the Head part if it already has one
  v_has := exists (select 1 from public.staff where school_id = 8 and role = 'management' and left_on is null);
  insert into auth.users (id, email, aud, role) values (pu, 'qa-so-p@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-so-t@example.com', 'authenticated', 'authenticated'), (mu, 'qa-so-m@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA SO Principal', 'qa-so-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA SO Teacher', 'qa-so-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (pu, 'staff', 'QA SO Principal', 8, v_p), (tu, 'staff', 'QA SO Teacher', 8, v_t);

  insert into public.support_officer (email, full_name, phone) values ('qa-officer@campustwin.test', 'QA Officer', '+91 90000 00000') returning id into v_off;
  insert into public.support_officer (email, full_name) values ('qa-officer2@campustwin.test', 'QA Officer Two') returning id into v_off2;
  insert into public.support_assignment (officer_id, school_id) values (v_off, 8);

  -- no grant: nothing
  select count(*) into n from public.support_access_for('qa-officer@campustwin.test', 8);
  if n <> 0 then raise exception 'FAIL officer with no grant has access'; end if;
  -- the officer sees Greenfield in "My institutions", without a grant
  select count(*) into n from public.support_my_institutions('qa-officer@campustwin.test') where school_id = 8 and grant_id is null;
  if n <> 1 then raise exception 'FAIL my institutions should list Greenfield without a grant'; end if;

  -- the officer asks; it is logged
  perform public.support_request_access('qa-officer@campustwin.test', 8, 'Fee report looks wrong');
  if not exists (select 1 from public.access_event where school_id = 8 and entity = 'support_access' and action = 'requested' and at > now() - interval '1 minute') then
    raise exception 'FAIL request not logged'; end if;

  -- a teacher can't grant
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.support_grant_access(v_off, 24, false); raise exception 'FAIL teacher granted support access';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  if not v_has then
    -- the principal grants read-only for 24 h
    perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
    j := public.support_access_info();
    if not (j ->> 'can_grant')::boolean then raise exception 'FAIL principal should be able to grant with no Head'; end if;
    if jsonb_array_length(j -> 'officers') < 1 then raise exception 'FAIL info should list the assigned officer'; end if;
    -- an officer not assigned here can't be granted
    begin perform public.support_grant_access(v_off2, 24, false); raise exception 'FAIL granted an unassigned officer';
    exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
    v_g := public.support_grant_access(v_off, 24, false);
    reset role;

    select * into r from public.support_access_for('qa-officer@campustwin.test', 8);
    if r.grant_id is distinct from v_g then raise exception 'FAIL grant not visible to the console'; end if;
    if r.can_write then raise exception 'FAIL read-only grant allows changes'; end if;
    if not exists (select 1 from public.access_event where school_id = 8 and entity = 'support_access' and action = 'added' and at > now() - interval '1 minute') then
      raise exception 'FAIL grant not logged'; end if;

    -- a view is logged once per 10 minutes, marked as support
    perform public.support_log_activity('qa-officer@campustwin.test', 8, 'view', 'Opened /console/school/8/students');
    perform public.support_log_activity('qa-officer@campustwin.test', 8, 'view', 'Opened /console/school/8/students');
    select count(*) into n from public.access_event where school_id = 8 and actor_name = 'CampusTwin Support: QA Officer' and kind = 'view' and at > now() - interval '1 minute';
    if n <> 1 then raise exception 'FAIL support view should be logged once (got %)', n; end if;

    -- expired grant: nothing
    update public.support_grant set created_at = now() - interval '2 days', expires_at = now() - interval '1 hour' where id = v_g;
    select count(*) into n from public.support_access_for('qa-officer@campustwin.test', 8);
    if n <> 0 then raise exception 'FAIL expired grant still gives access'; end if;

    -- a fresh grant, then the institution revokes it
    perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
    v_g := public.support_grant_access(v_off, 2, true);
    perform public.support_revoke(v_g);
    reset role;
    select count(*) into n from public.support_access_for('qa-officer@campustwin.test', 8);
    if n <> 0 then raise exception 'FAIL revoked grant still gives access'; end if;

    -- once a Head exists, the principal can no longer grant; the Head can
    insert into public.staff (school_id, full_name, email, role) values (8, 'QA SO Head', 'qa-so-m@example.com', 'management') returning id into v_m;
    insert into public.profile (id, role, full_name, school_id, staff_id) values (mu, 'staff', 'QA SO Head', 8, v_m);
    perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
    begin perform public.support_grant_access(v_off, 24, false); raise exception 'FAIL principal granted while a Head exists';
    exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
    perform public.support_grant_access(v_off, 24, false);
    reset role;
  end if;

  -- the support functions return grant info only: none of them read medical or salary tables
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where p.proname like 'support_%' and ns.nspname in ('public', 'app')
     and (p.prosrc ~* '(student_condition|vaccination|medical|health_visit|staff_salary|payslip|payroll|student_identity|payment_gateway)');
  if n <> 0 then raise exception 'FAIL a support function reads medical, salary, identity or gateway data'; end if;
  -- signed-in users can't reach the console-side functions or the tables
  if has_function_privilege('authenticated', 'public.support_access_for(text,bigint)', 'execute') then raise exception 'FAIL console function open to users'; end if;
  if has_table_privilege('authenticated', 'public.support_grant', 'select') then raise exception 'FAIL grant table open to users'; end if;

  raise notice 'support officer self-test passed';
end $$;
rollback;
