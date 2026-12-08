-- Self-test for 0870 (outside course rule at course registration). Rolled-back dry run; raises on failure.
-- Acts as a higher-ed student who has a login and a programme this semester (any on the copy), sets the rule by hand
-- (as the office would) and walks the three rules, the compulsory list, the linked completion report and drop rules.
do $t$
declare r record; v_prog bigint; v_sem int; c1 bigint; c2 bigint; c3 bigint; reg1 bigint; reg2 bigint; j jsonb; n int; ok boolean; v_ext bigint; v_key text;
  claims text;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'acad' and table_name = 'external_credit' and column_name = 'registration_id') then
    raise exception '0870: external_credit.registration_id missing'; end if;
  if has_function_privilege('anon', 'public.register_outside_course(bigint, bigint, bigint, text, text, text, text, text, numeric)', 'EXECUTE')
     or has_function_privilege('anon', 'public.my_outside_courses(bigint, bigint)', 'EXECUTE')
     or has_function_privilege('authenticated', 'app.outside_rule(bigint, bigint)', 'EXECUTE') then
    raise exception '0870: function grants wrong'; end if;
  if has_table_privilege('authenticated', 'acad.outside_registration', 'INSERT') or has_table_privilege('authenticated', 'acad.outside_course', 'UPDATE') then
    raise exception '0870: tables writable by users'; end if;

  select sc.id school_id, sm.id sem, m.user_id, m.student_id
  into r from public.school sc join public.semester sm on sm.school_id = sc.id and sm.is_current and sm.kind in ('odd', 'even')
  join public.student_enrollment e on e.academic_year_id = sm.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id and c.programme_id is not null and c.year_no is not null
  join public.person_membership m on m.student_id = e.student_id and m.role = 'student' and m.school_id = sc.id
  join public.profile p on p.id = m.user_id and p.school_id = sc.id
  where public.is_higher_ed(sc.id)
  order by sc.id, m.student_id limit 1;
  if r.user_id is null then raise notice '0870: no higher-ed student login on this copy; schema checks only'; return; end if;

  update public.semester set registration_closes = null, add_drop_until = null, add_drop_opens = null where id = r.sem;
  claims := jsonb_build_object('sub', r.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(),
                               'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  perform set_config('request.jwt.claims', claims, true);
  if public.current_school_id() is distinct from r.school_id then raise exception '0870: acting student lands in school %, not %', public.current_school_id(), r.school_id; end if;
  select programme_id, semester_no into v_prog, v_sem from public.student_semester(r.student_id, r.sem);
  if v_prog is null then raise exception '0870: student_semester empty for the acting student'; end if;

  -- the list (as the office would keep it): one for the programme and semester, one for every programme, one for another semester.
  insert into acad.outside_course (school_id, programme_id, semester_no, platform, course_name, credits) values (r.school_id, v_prog, v_sem, 'SWAYAM', 'QZ Listed One', 3) returning id into c1;
  insert into acad.outside_course (school_id, platform, course_name, course_code, link) values (r.school_id, 'NPTEL', 'QZ Listed Any', 'noc-qz', 'https://example.org/c') returning id into c2;
  insert into acad.outside_course (school_id, programme_id, semester_no, platform, course_name) values (r.school_id, v_prog, case when v_sem = 1 then 2 else 1 end, 'MOOC', 'QZ Other Sem') returning id into c3;

  -- a student cannot set the rule or keep the list
  begin perform public.set_outside_rule('free', null); raise exception '0870: student set the rule';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  begin perform public.save_outside_course(null, null, null, 'SWAYAM', 'QZ Bad', null, null, null, null); raise exception '0870: student added to the list';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;

  -- report (default): no registration
  update public.school set cbcs_outside_rule = 'report' where id = r.school_id;
  delete from acad.outside_programme_rule where programme_id = v_prog;
  j := public.my_outside_courses(r.sem, r.student_id);
  if j ->> 'rule' <> 'report' or jsonb_array_length(j -> 'list') <> 0 then raise exception '0870: report rule wrong: %', j; end if;
  begin perform public.register_outside_course(r.sem, r.student_id, c1, null, null, null, null, null, null); raise exception '0870: registered under report';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;

  -- list: from the list only, the right programme and semester, once
  update public.school set cbcs_outside_rule = 'list' where id = r.school_id;
  j := public.my_outside_courses(r.sem, r.student_id);
  if j ->> 'rule' <> 'list' then raise exception '0870: list rule not seen'; end if;
  select count(*) into n from jsonb_array_elements(j -> 'list') x where (x ->> 'id')::bigint in (c1, c2, c3);
  if n <> 2 then raise exception '0870: list shows % of the two that apply', n; end if;
  reg1 := public.register_outside_course(r.sem, r.student_id, c1, null, null, null, null, null, null);
  begin perform public.register_outside_course(r.sem, r.student_id, c1, null, null, null, null, null, null); raise exception '0870: registered twice';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  begin perform public.register_outside_course(r.sem, r.student_id, c3, null, null, null, null, null, null); raise exception '0870: other semester accepted';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  begin perform public.register_outside_course(r.sem, r.student_id, null, 'SWAYAM', 'QZ Free Under List', null, null, null, null); raise exception '0870: free course under list';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;

  -- the completion report links to the registration; a second report of it is refused; reported = no drop
  v_key := public.tenant_prefix(r.school_id) || '/students/' || r.student_id || '/credits/' || gen_random_uuid() || '.pdf';
  v_ext := public.submit_external_credit(r.student_id, 'SWAYAM', 'QZ Listed One', null, null, 3, 'A', (now() at time zone 'Asia/Kolkata')::date, v_key, reg1);
  if (select registration_id from acad.external_credit where id = v_ext) is distinct from reg1 then raise exception '0870: report not linked'; end if;
  begin perform public.submit_external_credit(r.student_id, 'SWAYAM', 'QZ Listed One', null, null, 3, 'A', (now() at time zone 'Asia/Kolkata')::date, v_key, reg1);
    raise exception '0870: reported twice';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  begin perform public.drop_outside_course(reg1); raise exception '0870: reported course dropped';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  j := public.my_outside_courses(r.sem, r.student_id);
  if not exists (select 1 from jsonb_array_elements(j -> 'mine') x where (x ->> 'id')::bigint = reg1 and x ->> 'report' = 'pending') then raise exception '0870: report state not shown: %', j -> 'mine'; end if;

  -- free choice for this programme (programme rule over the institution's): any course, link checked; drop allowed
  insert into acad.outside_programme_rule (school_id, programme_id, rule) values (r.school_id, v_prog, 'free');
  begin perform public.register_outside_course(r.sem, r.student_id, null, 'MOOC', 'QZ Free', null, null, 'ftp://x', null); raise exception '0870: bad link accepted';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  reg2 := public.register_outside_course(r.sem, r.student_id, null, 'MOOC', 'QZ Free', 'QZ Uni', 'QZ1', 'https://example.org/f', 2);
  begin perform public.register_outside_course(r.sem, r.student_id, null, 'MOOC', 'qz free', null, null, null, null); raise exception '0870: free course twice';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  perform public.drop_outside_course(reg2);
  if (select status from acad.outside_registration where id = reg2) <> 'dropped' then raise exception '0870: drop failed'; end if;

  -- all compulsory: the applicable list is put on the registration as required, once; the student cannot drop it or add more
  update acad.outside_programme_rule set rule = 'all' where programme_id = v_prog;
  j := public.my_outside_courses(r.sem, r.student_id);
  j := public.my_outside_courses(r.sem, r.student_id);
  select count(*) into n from acad.outside_registration x where x.student_id = r.student_id and x.outside_course_id = c2 and x.required and x.status = 'registered';
  if n <> 1 then raise exception '0870: compulsory course on the registration % times', n; end if;
  if exists (select 1 from acad.outside_registration x where x.student_id = r.student_id and x.outside_course_id = c3) then raise exception '0870: other semester made compulsory'; end if;
  if (select count(*) from acad.outside_registration x where x.student_id = r.student_id and x.outside_course_id = c1) <> 1 then raise exception '0870: already registered course added again'; end if;
  begin perform public.drop_outside_course((select id from acad.outside_registration where student_id = r.student_id and outside_course_id = c2)); raise exception '0870: student dropped a compulsory course';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;
  begin perform public.register_outside_course(r.sem, r.student_id, c2, null, null, null, null, null, null); raise exception '0870: registered under all';
  exception when raise_exception then if sqlerrm like '0870:%' then raise; end if; end;

  -- the desk needs the office; a stranger sees nothing
  if exists (select 1 from public.outside_registration_board(r.sem)) then raise exception '0870: board open to a student'; end if;
  if public.outside_course_setup() is not null then raise exception '0870: setup open to a student'; end if;
  perform set_config('request.jwt.claims', '{}', true);
  if public.my_outside_courses(r.sem, r.student_id) is not null then raise exception '0870: stranger sees outside courses'; end if;
  raise notice '0870: ok';
end $t$;
