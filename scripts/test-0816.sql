-- Self-test for 0816 (asking in spaces, link previews, attachments with storage off). Westbridge North (14). Rolled back.
begin;
do $$ declare
  su uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  k1 bigint; k2 bigint; k3 bigint; v_t bigint; v_sec bigint; v_year bigint; v_class bigint; v_course bigint; th bigint; th2 bigint; rp bigint; j jsonb; ok boolean; v_att bigint;
begin
  if has_function_privilege('authenticated', 'public.talk_embed_put(text, boolean, jsonb)', 'execute') or not has_function_privilege('service_role', 'public.talk_embed_put(text, boolean, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.talk_ask(bigint, bigint, text, text, text[], bigint[], jsonb, jsonb)', 'execute')
     or has_table_privilege('authenticated', 'talk.talk_attachment', 'select') or has_table_privilege('authenticated', 'talk.talk_embed', 'insert') then raise exception 'FAIL grants'; end if;
  select y.id into v_year from public.academic_year y where y.school_id = 14 and y.is_current;
  select e.student_id, e.section_id into k1, v_sec from public.student_enrollment e join public.student s on s.id = e.student_id
   where e.school_id = 14 and e.academic_year_id = v_year and s.status = 'active' and not exists (select 1 from public.profile p where p.student_id = s.id)
     and exists (select 1 from acad.course_registration r where r.student_id = s.id and r.status = 'approved' and r.withdrawn_at is null)
     and exists (select 1 from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id where a.section_id = e.section_id and a.academic_year_id = v_year
                   and not exists (select 1 from public.profile p where p.staff_id = sf.id) and sf.role::text in ('subject_teacher', 'class_teacher'))
   order by e.student_id limit 1;
  select e.student_id into k2 from public.student_enrollment e join public.student s on s.id = e.student_id
   where e.school_id = 14 and e.academic_year_id = v_year and e.section_id <> v_sec and s.status = 'active'
     and not exists (select 1 from public.profile p where p.student_id = s.id) order by e.student_id limit 1;
  select a.staff_id into v_t from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id
   where a.section_id = v_sec and a.academic_year_id = v_year and not exists (select 1 from public.profile p where p.staff_id = sf.id)
     and sf.role::text in ('subject_teacher', 'class_teacher') order by a.is_class_teacher desc, a.staff_id limit 1;
  select st.id into k3 from public.student st where st.school_id = 15 and st.status = 'active' order by st.id limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk816-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su, ou, tu]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA816 S', 14, k1), (ou, 'student', 'QA816 O', 14, k2);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA816 T', 14, v_t);

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_my_spaces();
  reset role;
  select r.id into v_class from talk.talk_room r where r.kind = 'class' and r.section_id = v_sec and r.academic_year_id = v_year;
  select r.id into v_course from talk.talk_room r join acad.programme_course pc on pc.course_id = r.course_id
    join acad.course_registration cr on cr.programme_course_id = pc.id and cr.semester_id = r.semester_id and cr.student_id = k1 and cr.status = 'approved' where r.kind = 'course' limit 1;
  set local role authenticated;

  -- class space = notices: the student cannot start a topic, the teacher can
  ok := false; begin perform public.talk_ask(v_class, null, 'QA816 student notice', 'x', '{}', '{}'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student started a notice'; end if;
  -- course forum: the student asks; previews trimmed to 3 https links; a link from someone outside the space is refused
  ok := false; begin perform public.talk_ask(v_course, null, 'QA816 mention outside', 'cc @[st:' || k3 || ']', '{}', '{}'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL mentioned someone outside the course'; end if;
  th := public.talk_ask(v_course, null, 'QA816 doubt in course', 'See these', '{}', '{}',
    '[{"url":"https://youtu.be/a","kind":"video","title":"A"},{"url":"http://bad.example/x","kind":"site"},{"url":"https://b.example/","kind":"evil"},{"url":"https://c.example/"},{"url":"https://d.example/"}]'::jsonb,
    '[{"kind":"drive","name":"Notes","url":"https://docs.google.com/document/d/abc"}]'::jsonb);
  j := public.talk_thread_extras(th);
  if jsonb_array_length(j -> 'embeds') <> 3 or j -> 'embeds' -> 1 ->> 'kind' <> 'site' or exists (select 1 from jsonb_array_elements(j -> 'embeds') e where e ->> 'url' like 'http:%')
    then raise exception 'FAIL embeds cleaned %', j -> 'embeds'; end if;
  if jsonb_array_length(j -> 'atts') <> 1 or j -> 'atts' -> 0 ->> 'kind' <> 'drive' then raise exception 'FAIL drive link %', j -> 'atts'; end if;
  v_att := (j -> 'atts' -> 0 ->> 'id')::bigint;
  -- storage is off: photos, files and voice are refused; links must be Drive or OneDrive; at most 5 files
  ok := false; begin perform public.talk_reply_x(th, 'photo', '[]', '[{"kind":"photo","name":"a.jpg","object_key":"x/y"}]'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL photo accepted with storage off'; end if;
  ok := false; begin perform public.talk_reply_x(th, 'voice', '[]', '[{"kind":"voice","name":"v","object_key":"x/v"}]'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL voice accepted with storage off'; end if;
  ok := false; begin perform public.talk_reply_x(th, 'link', '[]', '[{"kind":"drive","name":"x","url":"https://evil.example/drive"}]'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL non-Drive link accepted'; end if;
  ok := false; begin perform public.talk_reply_x(th, 'six', '[]', (select jsonb_agg(jsonb_build_object('kind', 'onedrive', 'name', 'f' || i, 'url', 'https://1drv.ms/x' || i)) from generate_series(1, 6) i)); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL six files accepted'; end if;
  rp := public.talk_reply_x(th, 'My sheet', '[{"url":"https://docs.google.com/spreadsheets/d/x","kind":"sheet","title":"Marks"}]'::jsonb, '[{"kind":"onedrive","name":"Deck","url":"https://1drv.ms/p/abc"}]'::jsonb);
  j := public.talk_thread_extras(th);
  if j -> 'replies' -> (rp::text) -> 0 ->> 'kind' <> 'sheet' or jsonb_array_length(j -> 'atts') <> 2 then raise exception 'FAIL reply extras %', j; end if;
  if jsonb_array_length(public.talk_space_files(v_course)) < 3 then raise exception 'FAIL files tab %', public.talk_space_files(v_course); end if;
  if (public.talk_media_status() ->> 'storage') is not null then raise exception 'FAIL storage should be off'; end if;
  perform public.talk_embed_get(array['https://youtu.be/a']);
  -- someone else cannot remove the student's attachment; the writer can
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.talk_attachment_remove(v_att, 'no'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher who is not a moderator removed an attachment'; end if;
  th2 := public.talk_ask(v_class, null, 'QA816 notice', 'Lab moved to Room 4.', '{}', '{}');
  reset role;
  if (select room_id from talk.talk_thread where id = th2) is distinct from v_class then raise exception 'FAIL notice not in the class space'; end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true);
  if public.talk_attachment_remove(v_att, null) is not true then raise exception 'FAIL writer removes'; end if;
  -- the class space shows the notice; the other section cannot open it
  if not exists (select 1 from jsonb_array_elements(public.talk_space_topics(v_class, null)) x where (x ->> 'id')::bigint = th2) then raise exception 'FAIL notice in cards'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.talk_thread_extras(th2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL extras leak to another section'; end if;
  reset role;
  raise notice 'test-0816 PASS';
end $$;
rollback;
