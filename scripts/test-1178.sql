-- Self-test for 1178 (the tutor learns from pictures). Rolled back.
begin;
do $$
declare a record; v bigint; w bigint; r acad.tutor_source; n int; j jsonb;
begin
  select ta.section_id, ta.subject_id, p.id as user_id, s.school_id into a from public.teacher_allotment ta join public.academic_year y on y.id = ta.academic_year_id and y.is_current
    join public.staff s on s.id = ta.staff_id join public.profile p on p.staff_id = s.id and p.role = 'staff' and p.school_id = s.school_id
   where ta.subject_id is not null and s.role in ('subject_teacher', 'class_teacher') order by s.id limit 1;
  if a.user_id is null then raise notice 'no teacher to test with'; return; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a.user_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  -- a photo may be added; other kinds may not
  v := public.tutor_add(array[a.section_id], a.subject_id, 'file', 'QA photo', public.tenant_prefix(a.school_id) || '/tutor/' || a.subject_id || '/' || gen_random_uuid() || '.jpg');
  begin perform public.tutor_add(array[a.section_id], a.subject_id, 'file', 'x', public.tenant_prefix(a.school_id) || '/tutor/' || a.subject_id || '/' || gen_random_uuid() || '.exe'); raise exception 'FAIL 1'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- only pictures: waits, then ready
  perform public.tutor_save(v, '[]', 1, null); perform public.tutor_look_start(v, array[1]);
  select * into r from acad.tutor_source where id = v; if r.state <> 'waiting' or r.note is not null then raise exception 'FAIL 2: %', r.state; end if;
  j := public.tutor_to_read(v); if j -> 'look' <> '[1]' then raise exception 'FAIL 3: %', j; end if;
  if public.tutor_look_save(v, 1, null, true) <> 1 then raise exception 'FAIL 4'; end if;
  if public.tutor_look_save(v, 1, '[{"place":"Page 1","body":"A photo of notes about friction."}]', true) <> 0 then raise exception 'FAIL 5'; end if;
  select * into r from acad.tutor_source where id = v; if r.state <> 'ready' then raise exception 'FAIL 6'; end if;
  -- typed words and pictures: the looked page takes the place of its typed words, in the order of the pages
  w := public.tutor_add(array[a.section_id], a.subject_id, 'file', 'QA file', public.tenant_prefix(a.school_id) || '/tutor/' || a.subject_id || '/' || gen_random_uuid() || '.pdf');
  perform public.tutor_save(w, '[{"place":"Page 1","body":"one"},{"place":"Page 2","body":"two typed"},{"place":"Page 10","body":"ten"}]', 10, null); perform public.tutor_look_start(w, array[2, 10]);
  if public.tutor_look_save(w, 2, null, true) <> 2 then raise exception 'FAIL 7'; end if;
  select * into r from acad.tutor_source where id = w; if r.look <> array[10, 2] then raise exception 'FAIL 7a: %', r.look; end if;
  perform public.tutor_look_save(w, 2, '[{"place":"Page 2","body":"two seen"},{"place":"Page 2","body":"two more"}]', true); perform public.tutor_look_save(w, 10, '[{"place":"Page 10","body":"ten picture"}]', false);
  if (select string_agg(body, ',' order by seq) from acad.tutor_piece where source_id = w) <> 'one,two seen,two more,ten,ten picture' then raise exception 'FAIL 8: %', (select string_agg(body, ',' order by seq) from acad.tutor_piece where source_id = w); end if;
  -- nothing seen keeps the typed words; a page looked at twice changes nothing
  perform public.tutor_look_start(w, array[1]); perform public.tutor_look_save(w, 1, '[]', true); perform public.tutor_look_save(w, 1, '[{"place":"Page 1","body":"again"}]', true);
  select count(*) into n from acad.tutor_piece where source_id = w; if n <> 5 then raise exception 'FAIL 9: %', n; end if;
  if not public.tutor_list(a.section_id, a.subject_id) @> jsonb_build_array(jsonb_build_object('id', w, 'left', 0, 'state', 'ready')) then raise exception 'FAIL 10'; end if;
  if has_function_privilege('authenticated', 'public.tutor_look_save(bigint, integer, jsonb, boolean)', 'execute') or has_function_privilege('anon', 'public.tutor_look_start(bigint, integer[])', 'execute') then raise exception 'FAIL 11'; end if;
  raise notice '1178 OK';
end $$;
rollback;
