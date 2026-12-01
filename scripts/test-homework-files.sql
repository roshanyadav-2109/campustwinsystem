-- Self-test for 0233 on Meridian (11): a teacher attaches a PDF to their homework; a student attaches a PDF to their
-- hand-in, is refused a photo (off by default) and a too-big file; the folder path runs year / programme / semester /
-- section / subject / Homework / <due title> / Submissions / <roll - name>; once ready, the student sees their own and
-- the teacher's file but not a classmate's; the office can change the policy, a teacher cannot; after the homework is
-- checked the student cannot add or remove files. Rolled back.
begin;
do $$ declare tu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); s2u uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); v_x bigint; v_other bigint;
  v_t bigint; v_o bigint; v_year bigint; v_sec bigint; v_subj bigint; k bigint; k2 bigint; v_hw bigint; r jsonb; v_f bigint; v_f2 bigint; v_tf bigint;
  ok boolean; n int; msg text;
begin
  insert into auth.users (id, email, aud, role) values (tu, 'qa-hf-t@example.com', 'authenticated', 'authenticated'),
    (su, 'qa-hf-s@example.com', 'authenticated', 'authenticated'), (s2u, 'qa-hf-s2@example.com', 'authenticated', 'authenticated'),
    (ou, 'qa-hf-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA HF Teacher', 'qa-hf-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA HF Office', 'qa-hf-o@example.com', 'office') returning id into v_o;
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select e.section_id into v_sec from public.student_enrollment e join public.section s on s.id = e.section_id join public.class c on c.id = s.class_id
   where e.school_id = 11 and e.academic_year_id = v_year and c.programme_id is not null
   group by e.section_id having count(*) >= 2 limit 1;
  if v_sec is null then raise exception 'FAIL no section to test with'; end if;
  select min(student_id), max(student_id) into k, k2 from public.student_enrollment where section_id = v_sec and academic_year_id = v_year;
  select id into v_subj from public.subject where school_id = 11 limit 1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA HF Teacher', 11, v_t), (ou, 'staff', 'QA HF Office', 11, v_o);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA S1', 11, k), (s2u, 'student', 'QA S2', 11, k2);
  insert into acad.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by)
  values (11, v_year, v_sec, v_subj, 'QA Fractions sheet', current_date + 3, v_t) returning id into v_hw;
  delete from public.file_policy where school_id = 11;

  -- teacher attaches a PDF
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.homework_file_begin(v_hw, null, 'sheet.pdf', 'application/pdf', 1000);
  v_tf := (r ->> 'id')::bigint;
  if r ->> 'provider' <> 'r2' then raise exception 'FAIL default storage should be ours: %', r; end if;
  if r -> 'path' -> -1 ->> 'label' <> 'Teacher files' then raise exception 'FAIL teacher path: %', r -> 'path'; end if;
  ok := false; begin perform public.homework_file_begin(v_hw, k, 'x.pdf', 'application/pdf', 10); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher attached to a student hand-in'; end if;
  ok := false; begin perform public.file_policy_set('campustwin', '{}'::jsonb, 5, true, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher changed the file policy'; end if;
  reset role;
  perform public.homework_file_target(v_tf, 'k/teacher.pdf', null);
  if public.homework_file_ready(v_tf, 'k/teacher.pdf', 1000, 'application/pdf') is not null then raise exception 'FAIL teacher file not ready'; end if;

  -- student hand-in
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.homework_file_begin(v_hw, k, 'my work.pdf', 'application/pdf', 2000);
  v_f := (r ->> 'id')::bigint;
  if jsonb_array_length(r -> 'path') <> 9 or r -> 'path' -> 1 ->> 'key' not like '%-%' or r -> 'path' -> 2 ->> 'label' not like 'Semester %'
     or r -> 'path' -> 6 ->> 'label' not like '% QA Fractions sheet' or r -> 'path' -> 7 ->> 'label' <> 'Submissions' then
    raise exception 'FAIL folder path: %', r -> 'path';
  end if;
  ok := false; begin perform public.homework_file_begin(v_hw, k, 'p.jpg', 'image/jpeg', 100); exception when others then ok := true; msg := sqlerrm; end;
  if not ok or msg not like 'This kind of file is not allowed%' then raise exception 'FAIL photo allowed by default (%)', msg; end if;
  ok := false; begin perform public.homework_file_begin(v_hw, k, 'big.pdf', 'application/pdf', 26 * 1048576); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL over-size file accepted'; end if;
  ok := false; begin perform public.homework_file_begin(v_hw, k2, 'x.pdf', 'application/pdf', 10); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student attached for a classmate'; end if;
  if (select count(*) from public.homework_file_pending(v_f)) <> 1 then raise exception 'FAIL own pending not visible'; end if;
  reset role;
  perform public.homework_file_target(v_f, 'k/s1.pdf', null);
  if public.homework_file_ready(v_f, 'k/other.pdf', 2000, 'application/pdf') is null then raise exception 'FAIL ready with a mismatched key'; end if;
  if public.homework_file_ready(v_f, 'k/s1.pdf', 30 * 1048576, 'application/pdf') is null then raise exception 'FAIL ready over the limit'; end if;
  if public.homework_file_ready(v_f, 'k/s1.pdf', 2000, 'application/pdf') is not null then raise exception 'FAIL student file not ready'; end if;

  -- classmate's file
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  v_f2 := (public.homework_file_begin(v_hw, k2, 'b.pdf', 'application/pdf', 300) ->> 'id')::bigint;
  reset role;
  perform public.homework_file_target(v_f2, 'k/s2.pdf', null);
  perform public.homework_file_ready(v_f2, 'k/s2.pdf', 300, 'application/pdf');

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.homework_files(v_hw, null);
  if n <> 2 then raise exception 'FAIL student should see 2 files (theirs and the teacher''s), saw %', n; end if;
  if (select count(*) from public.homework_files_many(array[v_hw], k)) <> 2 then raise exception 'FAIL many-list differs'; end if;
  if exists (select 1 from public.homework_file_get(v_f2)) then raise exception 'FAIL student opened a classmate''s file'; end if;
  if not exists (select 1 from public.homework_file_get(v_tf)) then raise exception 'FAIL student cannot open the teacher''s file'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.homework_files(v_hw, null);
  if n <> 3 then raise exception 'FAIL teacher should see all 3 files, saw %', n; end if;
  reset role;

  -- the classmate opens neither the student's file nor lists it
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.homework_file_get(v_f)) then raise exception 'FAIL classmate opened another student''s file'; end if;
  if exists (select 1 from public.homework_files(v_hw, null) where student_id = k) then raise exception 'FAIL classmate listed another student''s file'; end if;
  if not exists (select 1 from public.homework_file_get(v_tf)) then raise exception 'FAIL classmate cannot open the teacher''s file'; end if;
  reset role;

  -- the principal of another institution sees nothing
  select id into v_other from public.school where id <> 11 order by id limit 1;
  insert into auth.users (id, email, aud, role) values (xu, 'qa-hf-x@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (v_other, 'QA HF Other', 'qa-hf-x@example.com', 'principal') returning id into v_x;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (xu, 'staff', 'QA HF Other', v_other, v_x);
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.homework_file_get(v_tf)) or exists (select 1 from public.homework_file_get(v_f))
     or exists (select 1 from public.homework_files(v_hw, null)) then raise exception 'FAIL another institution saw the files'; end if;
  ok := false; begin perform public.homework_file_begin(v_hw, null, 'x.pdf', 'application/pdf', 10); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another institution attached a file'; end if;
  reset role;

  -- office changes the file rules: photos on. Where files are kept is the head's choice since 0262 (the office only where
  -- there is no head), and Meridian has one, so the storage stays as it is
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.file_policy_set('campustwin', '{"image":{"on":true,"mb":5}}'::jsonb, 3, true, true);
  if (public.file_policy_get() -> 'kinds' -> 'image' ->> 'on')::boolean is not true or public.file_policy_get() ->> 'storage' <> 'campustwin' then
    raise exception 'FAIL policy not saved: %', public.file_policy_get();
  end if;
  reset role;

  -- checked: locked
  insert into acad.homework_submission (school_id, homework_id, student_id, checked_at) values (11, v_hw, k, now());
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.homework_file_begin(v_hw, k, 'p.jpg', 'image/jpeg', 100); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL added a file after checking'; end if;
  ok := false; begin perform public.homework_file_remove(v_f); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL removed a file after checking'; end if;
  reset role;

  if not exists (select 1 from public.storage_usage(11) where provider = 'r2' and bytes >= 3300) then raise exception 'FAIL usage not counted'; end if;
  raise notice 'PASS homework files';
end $$;
rollback;
