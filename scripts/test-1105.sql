-- Self-test for 1105 (topic outcomes, vision and mission, syllabus keeps its topics). Rolled back.
begin;
do $$
declare u record; o uuid; a bigint; b bigint; c bigint; v_co bigint; n int := 0; tried int := 0; v_done boolean := false; v_t bigint;
begin
  for u in select m.user_id, st.school_id, t.section_id, t.subject_id, s.class_id, sb.course_id, public.is_higher_ed(st.school_id) he from public.teacher_allotment t join public.person_membership m on m.staff_id = t.staff_id and m.user_id is not null
      join public.staff st on st.id = t.staff_id join public.section s on s.id = t.section_id join public.subject sb on sb.id = t.subject_id
     where not exists (select 1 from acad.syllabus_unit x where x.subject_id = t.subject_id) order by (sb.course_id is not null) desc limit 60 loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() is distinct from u.school_id or not coalesce(app.can_teach_lesson(u.section_id, u.subject_id), false) or not coalesce(app.not_device(), false) then continue; end if;
    if (n > 0 and u.he) or (v_done and not u.he) then continue; end if;
    perform public.save_syllabus(u.subject_id, u.class_id, '[{"title":"One","topics":["Alpha","Beta"]},{"title":"Two","topics":["Gamma"]}]');
    select x.id into a from acad.syllabus_topic x join acad.syllabus_unit y on y.id = x.unit_id where y.subject_id = u.subject_id and x.title = 'Alpha';
    select x.id into b from acad.syllabus_topic x join acad.syllabus_unit y on y.id = x.unit_id where y.subject_id = u.subject_id and x.title = 'Beta';
    select x.id into c from acad.syllabus_topic x join acad.syllabus_unit y on y.id = x.unit_id where y.subject_id = u.subject_id and x.title = 'Gamma';
    -- another order, Gamma moves units, Beta is renamed in its place, one new
    perform public.save_syllabus(u.subject_id, u.class_id, '[{"title":"One","topics":["Gamma","Beta two","Alpha","New"]}]');
    if (select title from acad.syllabus_topic where id = a) is distinct from 'Alpha' or (select title from acad.syllabus_topic where id = c) is distinct from 'Gamma' then raise exception 'FAIL: topics lost their ids'; end if;
    if (select title from acad.syllabus_topic where id = b) is distinct from 'Beta two' then raise exception 'FAIL: a renamed topic lost its id'; end if;
    if (select count(*) from public.syllabus_progress(u.section_id, u.subject_id)) <> 4 then raise exception 'FAIL: wrong syllabus'; end if;
    if u.he then
      if u.course_id is not null then insert into acad.course_outcome (school_id, course_id, code, statement) values (u.school_id, u.course_id, 'CO97', 'Self-test') returning id into v_co; end if;
      perform public.save_topic_outcome(a, 'Explain alpha', v_co);
      if not exists (select 1 from public.topic_outcomes(u.section_id, u.subject_id) z where z.topic_id = a and z.outcome = 'Explain alpha' and (v_co is null or z.co_code = 'CO97')) then raise exception 'FAIL: outcome not kept'; end if;
      perform public.save_syllabus(u.subject_id, u.class_id, '[{"title":"One","topics":["Beta two","Alpha"]}]');
      if (select outcome from acad.syllabus_topic where id = a) is distinct from 'Explain alpha' then raise exception 'FAIL: the outcome did not follow its topic'; end if;
      begin perform public.save_topic_outcome(a, 'x', (select id from acad.course_outcome where course_id is distinct from u.course_id limit 1)); if exists (select 1 from acad.course_outcome where course_id is distinct from u.course_id) then raise exception 'FAIL: outcome of another course taken'; end if;
      exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
      n := n + 1; v_t := a;
    else
      begin perform public.save_topic_outcome(a, 'x', null); raise exception 'FAIL: topic outcome in a school';
      exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
      v_done := true;
    end if;
    exit when n > 0 and v_done;
  end loop;
  if n = 0 then raise exception 'SKIP: no college teacher to test with'; end if;
  -- vision: the head writes it, students read it and cannot write
  for u in select m.user_id, st.school_id from public.person_membership m join public.staff st on st.id = m.staff_id where m.user_id is not null and public.is_higher_ed(st.school_id) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() is distinct from u.school_id or not coalesce(public.can_write_vision(null), false) then continue; end if;
    perform public.save_vision(null, 'To test', 'M1 one' || chr(10) || 'M2 two'); perform public.save_vision(null, 'To test again', 'M1 one');
    if (select vision from acad.vision_mission where school_id = u.school_id and department_id is null) <> 'To test again' then raise exception 'FAIL: vision not kept'; end if;
    v_done := true; exit;
  end loop;
  for o in (select m.user_id from public.person_membership m where m.user_id is not null and m.student_id is not null limit 2) union all (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> (select school_id from acad.syllabus_topic where id = v_t) limit 2) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    begin perform public.save_topic_outcome(v_t, 'x', null); raise exception 'FAIL: an outsider wrote an outcome';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    if app.my_staff_id() is null and coalesce(public.can_write_vision(null), false) then raise exception 'FAIL: a student may write the vision'; end if;
    tried := tried + 1;
  end loop;
  if tried < 2 then raise exception 'FAIL: only % outsiders tried', tried; end if;
  raise notice 'test-1105 OK: school tried %, % outsiders refused', v_done, tried;
end $$;
rollback;
