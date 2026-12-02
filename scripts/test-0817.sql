-- Self-test for 0817 (TALK group mentions and who may use them). Westbridge North (14). Rolled back.
begin;
do $$ declare
  su uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); pu uuid := gen_random_uuid();
  k1 bigint; v_t bigint; v_p bigint; v_sec bigint; v_year bigint; v_class bigint; v_course bigint; th bigint; rp bigint; j jsonb; ok boolean; n int;
begin
  if has_function_privilege('anon', 'public.talk_mention_find(text, bigint)', 'execute') or has_function_privilege('authenticated', 'app.talk_group_mentions(bigint, bigint, text, text)', 'execute')
    then raise exception 'FAIL grants'; end if;
  select y.id into v_year from public.academic_year y where y.school_id = 14 and y.is_current;
  select e.student_id, e.section_id into k1, v_sec from public.student_enrollment e join public.student s on s.id = e.student_id
   where e.school_id = 14 and e.academic_year_id = v_year and s.status = 'active' and not exists (select 1 from public.profile p where p.student_id = s.id)
     and exists (select 1 from acad.course_registration r where r.student_id = s.id and r.status = 'approved' and r.withdrawn_at is null)
     and exists (select 1 from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id where a.section_id = e.section_id and a.academic_year_id = v_year
                   and not exists (select 1 from public.profile p where p.staff_id = sf.id) and sf.role::text in ('subject_teacher', 'class_teacher'))
   order by e.student_id limit 1;
  select a.staff_id into v_t from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id
   where a.section_id = v_sec and a.academic_year_id = v_year and not exists (select 1 from public.profile p where p.staff_id = sf.id)
     and sf.role::text in ('subject_teacher', 'class_teacher') order by a.is_class_teacher desc, a.staff_id limit 1;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA817 Principal', 'qa-talk817-p@example.com', 'principal') returning id into v_p;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk817-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su, tu, pu]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA817 S', 14, k1);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA817 T', 14, v_t), (pu, 'staff', 'QA817 P', 14, v_p);

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_my_spaces();
  reset role;
  select r.id into v_class from talk.talk_room r where r.kind = 'class' and r.section_id = v_sec and r.academic_year_id = v_year;
  select r.id into v_course from talk.talk_room r join acad.programme_course pc on pc.course_id = r.course_id
    join acad.course_registration cr on cr.programme_course_id = pc.id and cr.semester_id = r.semester_id and cr.student_id = k1 and cr.status = 'approved' where r.kind = 'course' limit 1;
  set local role authenticated;
  -- a student gets no groups and cannot use them
  j := public.talk_mention_find('', v_course);
  if jsonb_array_length(j -> 'groups') <> 0 then raise exception 'FAIL student offered groups %', j; end if;
  th := public.talk_ask(v_course, null, 'QA817 doubt', 'Hello', '{}', '{}');
  ok := false; begin perform public.talk_reply_x(th, 'Hey @[g:all:' || v_course || ']'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student used @everyone'; end if;
  ok := false; begin perform public.talk_reply_x(th, 'Hey @[g:room:' || v_class || ']'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student mentioned a class'; end if;
  ok := false; begin perform public.talk_reply_x(th, 'Hey @[g:campus:14]'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student mentioned the campus'; end if;

  -- the teacher: @everyone inside their class space and @class elsewhere; not the whole campus
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true);
  j := public.talk_mention_find('', v_class);
  if not exists (select 1 from jsonb_array_elements(j -> 'groups') g where g ->> 'label' = '@everyone')
     or exists (select 1 from jsonb_array_elements(j -> 'groups') g where g ->> 'label' in ('@campus', '@all-staff')) then raise exception 'FAIL teacher groups %', j -> 'groups'; end if;
  th := public.talk_ask(v_class, null, 'QA817 notice', 'Read this @[g:all:' || v_class || ']', '{}', '{}');
  ok := false; begin perform public.talk_ask(v_class, null, 'QA817 campus', 'All @[g:campus:14]', '{}', '{}'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher mentioned the whole campus'; end if;
  j := public.talk_thread_extras(th);
  if j -> 'groups' ->> ('all:' || v_class) <> '@everyone' then raise exception 'FAIL labels %', j -> 'groups'; end if;
  reset role;
  select count(*) into n from comms.notification x where x.dedupe_key like 'talk_group:' || th || ':%';
  if n < 1 then raise exception 'FAIL class members told %', n; end if;

  -- the principal may reach the whole campus
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_mention_find('ca', null);
  if not exists (select 1 from jsonb_array_elements(j -> 'groups') g where g ->> 'label' = '@campus') then raise exception 'FAIL principal groups %', j; end if;
  reset role;
  raise notice 'test-0817 PASS';
end $$;
rollback;
