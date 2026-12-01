-- Self-test for 0601 (institution overview screens). Rolled-back dry run; raises on failure.
-- Roles (management and head allowed; teacher and office refused), products not owned do not appear, a link off hides
-- that product's numbers, isolation between accounts, no personal data, console function for the service role only.
do $$
declare v_mgmt uuid; v_office uuid; v_teacher uuid; v_head11 uuid := gen_random_uuid(); v_st bigint;
        v_school bigint; v_acc uuid; j jsonb; s text; txt text := ''; ok boolean; r record;
begin
  select pr.id, s.school_id into v_mgmt, v_school from public.profile pr join public.staff s on s.id = pr.staff_id where s.email = 'chancellor@westbridge.kv.demo' limit 1;
  select pr.id into v_office from public.profile pr join public.staff s on s.id = pr.staff_id where s.email = 'admissions@westbridge.kv.demo' limit 1;
  select pr.id into v_teacher from public.profile pr join public.staff s on s.id = pr.staff_id
   where s.school_id = v_school and s.role = 'subject_teacher' and pr.university_id is null
     and not exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id where p.staff_id = s.id and t.access_type in ('head', 'governing', 'deputy_head'))
   limit 1;
  if v_mgmt is null or v_office is null or v_teacher is null then raise exception 'FAIL setup: demo logins missing'; end if;
  v_acc := core.account_of_school(v_school);

  -- grants
  if has_function_privilege('anon', 'public.institution_overview(text)', 'execute') then raise exception 'FAIL anon can call'; end if;
  if not has_function_privilege('authenticated', 'public.institution_overview(text)', 'execute') then raise exception 'FAIL authenticated cannot call'; end if;
  if has_function_privilege('authenticated', 'core.console_account_overview(uuid,text)', 'execute') or has_function_privilege('anon', 'core.console_account_overview(uuid,text)', 'execute') then
    raise exception 'FAIL console function open to users';
  end if;
  if not has_function_privilege('service_role', 'core.console_account_overview(uuid,text)', 'execute') then raise exception 'FAIL console function closed to the console'; end if;
  if has_function_privilege('authenticated', 'core.overview_section(uuid,bigint[],text,boolean)', 'execute') then raise exception 'FAIL overview_section open'; end if;

  -- 1. management sees every product section of the combo account, with numbers
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgmt, 'role', 'authenticated')::text, true);
  j := public.institution_overview('sections');
  if not (j -> 'sections') @> '["students", "hr", "finance", "ops", "desk", "placement", "alumni", "links"]'::jsonb then raise exception 'FAIL management sections %', j; end if;
  foreach s in array array['students', 'hr', 'finance', 'ops', 'desk', 'placement', 'alumni', 'links'] loop
    j := public.institution_overview(s);
    if not (j ->> 'shown')::boolean or j -> 'data' is null then raise exception 'FAIL management section % not shown: %', s, j; end if;
    txt := txt || ' ' || j::text;
  end loop;
  if (public.institution_overview('finance') -> 'data') -> 'fee_recon' is null then raise exception 'FAIL fee reconciliation missing with the fees link on'; end if;
  begin perform public.institution_overview('payslips'); raise exception 'FAIL unknown section accepted';
  exception when sqlstate '22023' then null; end;

  -- 2. no personal data in what management receives
  if position('@' in txt) > 0 then raise exception 'FAIL an e-mail address in the overview'; end if;
  perform set_config('request.jwt.claims', '', true);
  for r in (select e.full_name n from hr.employee e where e.org_id in (select core.account_orgs(v_acc, 'hr'))
            union select x.full_name from plc.student x where x.org_id in (select core.account_orgs(v_acc, 'placement'))
            union select m.full_name from alum.member m where m.org_id in (select core.account_orgs(v_acc, 'alumni'))
            union select x.full_name from public.student x where x.school_id in (select core.account_schools(v_acc))
            union select t.requester_name from desk.ticket t where t.org_id in (select core.account_orgs(v_acc, 'desk'))) loop
    if length(r.n) >= 6 and position(r.n in txt) > 0 then raise exception 'FAIL a person''s name in the overview: %', r.n; end if;
  end loop;

  -- 3. teacher and office are refused
  foreach v_st in array array[1, 2] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case v_st when 1 then v_teacher else v_office end, 'role', 'authenticated')::text, true);
    ok := false;
    begin perform public.institution_overview('sections'); exception when sqlstate '42501' then ok := true; end;
    if not ok then raise exception 'FAIL role % allowed', case v_st when 1 then 'teacher' else 'office' end; end if;
    ok := false;
    begin perform public.institution_overview('finance'); exception when sqlstate '42501' then ok := true; end;
    if not ok then raise exception 'FAIL role % read finance', case v_st when 1 then 'teacher' else 'office' end; end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  begin perform public.institution_overview('sections'); raise exception 'FAIL signed-out allowed';
  exception when sqlstate '42501' then null; end;

  -- 4. a link off hides that product's numbers (and only that product)
  update core.link_setting set enabled = false where account_id = v_acc and link_key in ('campustwin_finance_fees', 'campustwin_hr_staff', 'campustwin_hr_holidays');
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgmt, 'role', 'authenticated')::text, true);
  j := public.institution_overview('sections');
  if (j -> 'sections') ? 'finance' or (j -> 'sections') ? 'hr' then raise exception 'FAIL link off still lists the section %', j; end if;
  if not (j -> 'sections') ? 'desk' then raise exception 'FAIL another product hidden by the finance switch %', j; end if;
  j := public.institution_overview('finance');
  if (j ->> 'shown')::boolean or j ? 'data' and j -> 'data' <> 'null'::jsonb then raise exception 'FAIL finance numbers with the link off %', j; end if;
  if (public.institution_overview('hr') ->> 'shown')::boolean then raise exception 'FAIL hr numbers with the links off'; end if;
  perform set_config('request.jwt.claims', '', true);
  -- the console (account level, not a cross-product screen) still shows what the account owns
  if not (core.console_account_overview(v_acc, 'sections') -> 'sections') ? 'finance' then raise exception 'FAIL console lost finance'; end if;
  if not (core.console_account_overview(v_acc, 'finance') ->> 'shown')::boolean then raise exception 'FAIL console finance not shown'; end if;
  if core.console_account_overview(v_acc, 'finance') -> 'data' ? 'fee_recon' then raise exception 'FAIL console fee reconciliation with the fees link off'; end if;
  update core.link_setting set enabled = true where account_id = v_acc and link_key in ('campustwin_finance_fees', 'campustwin_hr_staff', 'campustwin_hr_holidays');

  -- 5. products not owned do not appear, and accounts are isolated: a head at another institution (CampusTwin only)
  insert into auth.users (id, email, aud, role) values (v_head11, 'qa-ov-head@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Overview Head', 'qa-ov-head@example.com', 'principal') returning id into v_st;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (v_head11, 'staff', 'QA Overview Head', 11, v_st);
  perform set_config('request.jwt.claims', json_build_object('sub', v_head11, 'role', 'authenticated')::text, true);
  j := public.institution_overview('sections');
  if (j -> 'sections') ?| array['hr', 'finance', 'desk', 'placement', 'alumni'] then raise exception 'FAIL products not owned listed %', j; end if;
  if not (j -> 'sections') ? 'students' then raise exception 'FAIL own CampusTwin section missing %', j; end if;
  foreach s in array array['hr', 'finance', 'desk', 'placement', 'alumni'] loop
    if (public.institution_overview(s) ->> 'shown')::boolean then raise exception 'FAIL % shown for an account without it', s; end if;
  end loop;
  j := public.institution_overview('students');
  if (j -> 'data' ->> 'students')::int <> (select count(*) from public.student x where x.school_id = 11 and coalesce(x.status, 'active') = 'active')
     or (j ->> 'campuses')::int <> 1 then raise exception 'FAIL isolation: other institution''s students %', j -> 'data' -> 'students'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 6. console: unknown account = null
  if core.console_account_overview(gen_random_uuid(), 'students') is not null then raise exception 'FAIL console unknown account'; end if;
  raise notice 'test-0601 OK';
end $$;
