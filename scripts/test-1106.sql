-- Self-test for 1106 (lesson plans). Rolled back.
begin;
do $$
declare u record; k record; o uuid; v_id bigint; v_f bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date; tried int := 0; seen int := 0; key text;
begin
  for u in select m.user_id, st.school_id, t.section_id, t.subject_id from public.teacher_allotment t join public.person_membership m on m.staff_id = t.staff_id and m.user_id is not null join public.staff st on st.id = t.staff_id
     where exists (select 1 from public.student_enrollment e join public.person_membership sm on sm.student_id = e.student_id and sm.user_id is not null where e.section_id = t.section_id and e.status = 'active') and t.subject_id is not null limit 40 loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() is distinct from u.school_id or not coalesce(app.can_teach_lesson(u.section_id, u.subject_id), false) or not coalesce(app.not_device(), false) then continue; end if;
    if (select end_date from public.academic_year where id = app.current_year_id()) < v_today + 1 then continue; end if;
    v_id := public.save_lesson_plan(null, u.section_id, u.subject_id, v_today + 1, 19, '{}', 'Read pages 1 to 5', 'Own note', '[{"title":"","url":"https://example.org/a"}]');
    exit;
  end loop;
  if v_id is null then raise exception 'SKIP: no teacher to test with'; end if;
  begin perform public.save_lesson_plan(null, u.section_id, u.subject_id, v_today - 1, 19, '{}', 'x', null, '[]'); raise exception 'FAIL: planned in the past'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.save_lesson_plan(null, u.section_id, u.subject_id, v_today + 1, 19, '{}', 'x', null, '[]'); raise exception 'FAIL: planned twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.save_lesson_plan(null, u.section_id, u.subject_id, v_today + 1, 18, '{}', 'x', null, '[{"url":"javascript:alert(1)"}]'); raise exception 'FAIL: bad link taken'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.add_plan_file(v_id, 'x', 'other/place/file.pdf'); raise exception 'FAIL: file from elsewhere taken'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  key := public.tenant_prefix(u.school_id) || '/lessons/plan-' || v_id || '/' || gen_random_uuid() || '.pdf';
  v_f := public.add_plan_file(v_id, 'Notes', key);
  if not exists (select 1 from public.lesson_plans(u.section_id, u.subject_id) p where p.id = v_id and p.note = 'Own note' and jsonb_array_length(p.files) = 1) then raise exception 'FAIL: the teacher does not see the plan'; end if;
  -- a student of the class sees it, without the teacher's note
  for k in select sm.user_id from public.student_enrollment e join public.person_membership sm on sm.student_id = e.student_id and sm.user_id is not null where e.section_id = u.section_id and e.status = 'active' limit 10 loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', k.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if not coalesce(app.can_see_lessons(u.section_id, u.subject_id), false) then continue; end if;
    if not exists (select 1 from public.lesson_plans(u.section_id, u.subject_id) p where p.id = v_id and p.read_first is not null and p.note is null) then raise exception 'FAIL: the student does not see it, or sees the note'; end if;
    if public.plan_file_key(v_f) is distinct from key then raise exception 'FAIL: the student cannot open the file'; end if;
    begin perform public.remove_lesson_plan(v_id); raise exception 'FAIL: a student removed it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    seen := seen + 1; exit;
  end loop;
  for o in (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> u.school_id limit 2) union all (select m.user_id from public.person_membership m join public.student_enrollment e on e.student_id = m.student_id where m.user_id is not null and e.section_id <> u.section_id limit 2) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() = u.school_id and coalesce(app.can_see_lessons(u.section_id, u.subject_id), false) then continue; end if;
    if exists (select 1 from public.lesson_plans(u.section_id, u.subject_id)) or public.plan_file_key(v_f) is not null then raise exception 'FAIL: an outsider saw the plan'; end if;
    begin perform public.save_lesson_plan(v_id, u.section_id, u.subject_id, v_today + 1, 19, '{}', 'x', null, '[]'); raise exception 'FAIL: an outsider changed it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    tried := tried + 1;
  end loop;
  if tried = 0 then raise exception 'FAIL: no outsider tried'; end if;
  raise notice 'test-1106 OK: % student saw it, % outsiders refused', seen, tried;
end $$;
rollback;
