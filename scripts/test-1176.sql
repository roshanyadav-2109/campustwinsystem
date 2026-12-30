-- Self-test for 1176 (study material of the tutor). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); end $$;
do $$
declare a record; st record; ot record; other record; v bigint; v2 bigint; v3 bigint; j jsonb; k text; n int;
begin
  -- a teacher with a class whose student has a sign-in, and a student of another class in the same institution
  select ta.section_id, ta.subject_id, p.id as user_id, s.school_id into a from public.teacher_allotment ta join public.academic_year y on y.id = ta.academic_year_id and y.is_current
    join public.staff s on s.id = ta.staff_id join public.profile p on p.staff_id = s.id and p.role = 'staff' and p.school_id = s.school_id
   where ta.subject_id is not null and s.role in ('subject_teacher', 'class_teacher')
     and exists (select 1 from public.student_enrollment e join public.profile q on q.student_id = e.student_id where e.section_id = ta.section_id and e.academic_year_id = y.id and e.status = 'active')
   order by s.id limit 1;
  if a.user_id is null then raise notice 'no teacher to test with'; return; end if;
  select e.student_id, q.id as user_id into st from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current join public.profile q on q.student_id = e.student_id where e.section_id = a.section_id and e.status = 'active' order by e.student_id limit 1;
  select e.student_id, q.id as user_id into ot from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current join public.profile q on q.student_id = e.student_id where e.school_id = a.school_id and e.section_id <> a.section_id and e.status = 'active' order by e.student_id limit 1;
  perform pg_temp.as_user(a.user_id);
  v := public.tutor_add(array[a.section_id], a.subject_id, 'notes', 'QA friction notes');
  begin perform public.tutor_add(array[a.section_id], a.subject_id, 'file', 'x', 'someone-else/tutor/1/x.pdf'); raise exception 'FAIL 1: a foreign file was taken'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.tutor_add(null, a.subject_id, 'notes', 'x'); raise exception 'FAIL 2: no class'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if public.tutor_save(v, '[{"place":"Page 4","body":"Friction opposes sliding. With no push the friction is zero."},{"place":"Page 5","body":"Limiting friction is the largest static friction."},{"place":"x","body":"  "}]', 2, null) <> 2 then raise exception 'FAIL 3'; end if;
  if not public.tutor_list(a.section_id, a.subject_id) @> jsonb_build_array(jsonb_build_object('id', v, 'state', 'ready')) then raise exception 'FAIL 4'; end if;
  -- the student of the class
  perform pg_temp.as_user(st.user_id);
  j := public.tutor_find(st.student_id, 'friction zero kyun', '');
  if not (j ->> 'testing')::boolean and not exists (select 1 from jsonb_array_elements(j -> 'pieces') p where (p ->> 'source')::bigint = v and p ->> 'place' = 'Page 4') then raise exception 'FAIL 5: %', left(j::text, 300); end if;
  if public.tutor_open(v) is null then raise exception 'FAIL 6'; end if;
  if public.tutor_list(a.section_id, a.subject_id) is not null then raise exception 'FAIL 7: a student saw the teacher list'; end if;
  begin perform public.tutor_add(array[a.section_id], a.subject_id, 'notes', 'x'); raise exception 'FAIL 8: a student added material'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.tutor_remove(v); raise exception 'FAIL 9: a student removed it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if public.tutor_find(ot.student_id, 'friction', '') is not null then raise exception 'FAIL 10: asked as another student'; end if;
  -- a student of another class
  if ot.user_id is not null then
    perform pg_temp.as_user(ot.user_id);
    if exists (select 1 from jsonb_array_elements(public.tutor_find(ot.student_id, 'friction', '') -> 'pieces') p where (p ->> 'source')::bigint = v) then raise exception 'FAIL 11: another class saw it'; end if;
    if public.tutor_open(v) is not null then raise exception 'FAIL 12'; end if;
  end if;
  -- a lot of material is searched: the right piece comes first
  perform pg_temp.as_user(a.user_id);
  v2 := public.tutor_add(array[a.section_id], a.subject_id, 'lecture', 'QA long lecture', null, 'https://example.org/v');
  perform public.tutor_save(v2, (select jsonb_agg(jsonb_build_object('place', 'Minute ' || g, 'body', case when g = 77 then 'The coefficient of restitution compares speeds after and before a collision.' else repeat('Force and mass and acceleration of a body. ', 6) end)) from generate_series(1, 120) g), null, null);
  perform pg_temp.as_user(st.user_id);
  j := public.tutor_find(st.student_id, 'restitution kya hota hai', 'force and mass');
  if not (j ->> 'testing')::boolean and j -> 'pieces' -> 0 ->> 'place' <> 'Minute 77' then raise exception 'FAIL 13: %', left(j::text, 300); end if;
  if jsonb_array_length(j -> 'pieces') > 8 then raise exception 'FAIL 14'; end if;
  -- a word heard in Hindi letters is found by its sound
  j := public.tutor_find(st.student_id, 'zzzz', '', array['KFSNT']);
  if (j ->> 'testing')::boolean = false and jsonb_array_length(j -> 'pieces') <> 0 then raise exception 'FAIL 14a'; end if;
  update acad.tutor_piece set sounds = array['KFSNT'] where source_id = v2 and place = 'Minute 50';
  j := public.tutor_find(st.student_id, 'zzzz', '', array['KFSNT']);
  if not (j ->> 'testing')::boolean and j -> 'pieces' -> 0 ->> 'place' is distinct from 'Minute 50' then raise exception 'FAIL 14b: %', left(j::text, 200); end if;
  -- no help while a real test is running
  insert into exam.test_paper (school_id, academic_year_id, subject_id, section_ids, title, opens_at, closes_at, minutes) select a.school_id, y.id, a.subject_id, array[a.section_id], 'QA test', now(), now() + interval '2 hours', 60 from public.academic_year y join public.teacher_allotment ta on ta.academic_year_id = y.id where y.is_current and ta.section_id = a.section_id limit 1 returning id into v3;
  if (public.tutor_find(st.student_id, 'friction', '') ->> 'testing')::boolean is null then raise exception 'FAIL 15a'; end if;
  update exam.test_attempt set submitted_at = coalesce(submitted_at, now()) where student_id = st.student_id;
  insert into exam.test_attempt (school_id, test_id, student_id, attempt_no, started_at, deadline) values (a.school_id, v3, st.student_id, 1, now(), now() + interval '1 hour');
  get diagnostics n = row_count;
  if n = 1 and not (public.tutor_find(st.student_id, 'friction', '') ->> 'testing')::boolean then raise exception 'FAIL 15: helped during a test'; end if;
  if has_function_privilege('authenticated', 'public.tutor_save(bigint, jsonb, integer, text)', 'execute') or has_table_privilege('authenticated', 'acad.tutor_piece', 'select') or has_function_privilege('anon', 'public.tutor_find(bigint, text, text, text[])', 'execute') then raise exception 'FAIL 16: too open'; end if;
  perform pg_temp.as_user(a.user_id); perform public.tutor_remove(v);
  if exists (select 1 from acad.tutor_piece where source_id = v) then raise exception 'FAIL 17'; end if;
  raise notice 'ALL TUTOR TESTS RAN (test attempt used: %)', n;
end $$;
rollback;
