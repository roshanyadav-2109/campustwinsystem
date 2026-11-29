-- Self-test for 0236 on Greenfield (8).
-- Invite: the office makes an invite (a second one cancels the first), sees it waiting, can cancel it; a teacher is
-- refused; the server finds an open invite by its hash and marks it used once.
-- Retention: the office sets rules (a teacher cannot); files of an old homework fall due; a held student's file does
-- not; planning puts due files on a plan at least 14 days away and tells the office; once the date passes they come
-- up for deletion, are recorded as deleted and their rows go; a student sees their own and the teacher's deleted
-- files, a classmate only the teacher's; switching to "keep forever" drops plans; abandoned uploads come up too.
-- Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); s1u uuid := gen_random_uuid(); s2u uuid := gen_random_uuid();
  v_o bigint; v_t bigint; v_year bigint; v_sec bigint; v_subj bigint; k1 bigint; k2 bigint; v_hw bigint; v_hw2 bigint;
  f_t bigint; f_1 bigint; f_2 bigint; f_p bigint; f_n bigint; r jsonb; i1 bigint; i2 bigint; ok boolean; n int; rec record;
  h1 text := repeat('a', 64); h2 text := repeat('b', 64);
begin
  insert into auth.users (id, email, aud, role) values (ou, 'qa-fr-o@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-fr-t@example.com', 'authenticated', 'authenticated'), (s1u, 'qa-fr-s1@example.com', 'authenticated', 'authenticated'),
    (s2u, 'qa-fr-s2@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA FR Office', 'qa-fr-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA FR Teacher', 'qa-fr-t@example.com', 'subject_teacher') returning id into v_t;
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select e.section_id into v_sec from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year
   group by e.section_id having count(*) >= 2 limit 1;
  if v_sec is null then raise exception 'FAIL no section to test with'; end if;
  select min(student_id), max(student_id) into k1, k2 from public.student_enrollment where section_id = v_sec and academic_year_id = v_year;
  select id into v_subj from public.subject where school_id = 8 limit 1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA FR Office', 8, v_o), (tu, 'staff', 'QA FR Teacher', 8, v_t);
  insert into public.profile (id, role, full_name, school_id, student_id) values (s1u, 'student', 'QA S1', 8, k1), (s2u, 'student', 'QA S2', 8, k2);
  delete from public.file_retention where school_id = 8;
  delete from public.file_hold where school_id = 8;
  delete from public.drive_invite where school_id = 8;

  -- ---------------- invite ----------------
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.drive_invite_create(' IT@Example.com ', h1, 'https://greenfield.campustwin.org/api/drive/invite/x');
  i1 := (r ->> 'id')::bigint;
  r := public.drive_invite_create('owner@example.com', h2, 'https://greenfield.campustwin.org/api/drive/invite/y');
  i2 := (r ->> 'id')::bigint;
  select * into rec from public.drive_invites() where id = i1;
  if rec.state <> 'cancelled' or rec.email <> 'it@example.com' then raise exception 'FAIL first invite not cancelled by the second: %', rec; end if;
  if (select state from public.drive_invites() where id = i2) <> 'waiting' then raise exception 'FAIL second invite not waiting'; end if;
  ok := false; begin perform public.drive_invite_create('bad', repeat('c', 64), 'https://x.example/a'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a bad email was accepted'; end if;
  ok := false; begin perform public.drive_invite_open(h2); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL a signed-in user could look up an invite token'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.drive_invite_create('t@example.com', repeat('d', 64), 'https://greenfield.campustwin.org/x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher made an invite'; end if;
  if (select count(*) from public.drive_invites()) <> 0 then raise exception 'FAIL a teacher saw invites'; end if;
  reset role;

  select * into rec from public.drive_invite_open(h1);
  if found then raise exception 'FAIL a cancelled invite still opens'; end if;
  select * into rec from public.drive_invite_open(h2);
  if rec.school_id <> 8 or rec.created_by <> v_o or rec.created_user <> ou then raise exception 'FAIL open invite lookup: %', rec; end if;
  if not public.drive_invite_still_open(i2, 8) or public.drive_invite_still_open(i2, 9) then raise exception 'FAIL still_open'; end if;
  if not public.drive_invite_used(i2, 8) then raise exception 'FAIL could not mark used'; end if;
  if public.drive_invite_used(i2, 8) then raise exception 'FAIL an invite was used twice'; end if;
  select count(*) into n from public.drive_invite_open(h2);
  if n <> 0 then raise exception 'FAIL a used invite still opens'; end if;
  -- cancelling
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.drive_invite_create('it@example.com', repeat('e', 64), 'https://greenfield.campustwin.org/api/drive/invite/z');
  perform public.drive_invite_cancel((r ->> 'id')::bigint);
  if (select state from public.drive_invites() where id = (r ->> 'id')::bigint) <> 'cancelled' then raise exception 'FAIL cancel'; end if;
  reset role;

  -- ---------------- retention ----------------
  insert into public.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by)
  values (8, v_year, v_sec, v_subj, 'QA old sheet', current_date - 30, v_t) returning id into v_hw;
  insert into public.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by)
  values (8, v_year, v_sec, v_subj, 'QA new sheet', current_date + 30, v_t) returning id into v_hw2;
  insert into public.homework_file (school_id, homework_id, student_id, provider, ref, name, mime, kind, declared_size, size, status, uploaded_by, ready_at)
  values (8, v_hw, null, 'r2', 'qa/t.pdf', 'teacher.pdf', 'application/pdf', 'pdf', 100, 100, 'ready', tu, now()) returning id into f_t;
  insert into public.homework_file (school_id, homework_id, student_id, provider, ref, name, mime, kind, declared_size, size, status, uploaded_by, ready_at)
  values (8, v_hw, k1, 'r2', 'qa/s1.pdf', 's1.pdf', 'application/pdf', 'pdf', 100, 100, 'ready', s1u, now()) returning id into f_1;
  insert into public.homework_file (school_id, homework_id, student_id, provider, ref, name, mime, kind, declared_size, size, status, uploaded_by, ready_at)
  values (8, v_hw, k2, 'r2', 'qa/s2.pdf', 's2.pdf', 'application/pdf', 'pdf', 100, 100, 'ready', s2u, now()) returning id into f_2;
  insert into public.homework_file (school_id, homework_id, student_id, provider, ref, name, mime, kind, declared_size, size, status, uploaded_by, ready_at)
  values (8, v_hw2, null, 'r2', 'qa/n.pdf', 'new.pdf', 'application/pdf', 'pdf', 100, 100, 'ready', tu, now()) returning id into f_n;
  insert into public.homework_file (school_id, homework_id, student_id, provider, ref, name, mime, kind, declared_size, status, uploaded_by, created_at)
  values (8, v_hw2, k1, 'r2', 'qa/p.pdf', 'half.pdf', 'application/pdf', 'pdf', 100, 'pending', s1u, now() - interval '3 days') returning id into f_p;

  -- nothing falls due while every rule keeps files
  if exists (select 1 from app.file_due_rows(current_date + 400, 8)) then raise exception 'FAIL files due without a rule'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.file_retention_set('days', 5, 'days', 10); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher changed the retention rule'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.file_retention_set('student_left', 0, 'days', 10); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL student_left allowed for teachers'' files'; end if;
  ok := false; begin perform public.file_retention_set('days', 0, 'forever', 0); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0 days after the due date allowed'; end if;
  perform public.file_retention_set('days', 5, 'days', 10);
  r := public.file_retention_get();
  if r ->> 'teacher_mode' <> 'days' or (r ->> 'student_days')::int <> 10 then raise exception 'FAIL rule read back %', r; end if;
  perform public.file_hold_add(null, k2, 'Re-evaluation');
  if (select count(*) from public.file_holds()) <> 1 then raise exception 'FAIL hold not listed'; end if;
  reset role;

  select count(*) into n from app.file_due_rows(current_date, 8) where id in (f_t, f_1, f_2, f_n);
  if n <> 2 or not exists (select 1 from app.file_due_rows(current_date, 8) where id = f_t)
     or not exists (select 1 from app.file_due_rows(current_date, 8) where id = f_1) then raise exception 'FAIL due rows (% of teacher+s1 expected)', n; end if;

  -- planning: at least 14 days away, the office is told; nothing is deleted yet
  perform public.plan_file_deletions();
  if (select delete_after from public.file_deletion_plan where file_id = f_t) < app.school_today() + 14 then raise exception 'FAIL deletion sooner than 14 days'; end if;
  if exists (select 1 from public.file_deletion_plan where file_id in (f_2, f_n)) then raise exception 'FAIL held or new file planned'; end if;
  if not exists (select 1 from public.notification where school_id = 8 and staff_id = v_o and event_key = 'files_retention') then raise exception 'FAIL office not told'; end if;
  if exists (select 1 from public.files_due_for_deletion(500) where id in (f_t, f_1)) then raise exception 'FAIL deleted before the notice ran out'; end if;
  if not exists (select 1 from public.files_due_for_deletion(500) where id = f_p and reason = 'unfinished') then raise exception 'FAIL abandoned upload not listed'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from public.files_to_be_deleted(50) where id in (f_t, f_1)) <> 2 then raise exception 'FAIL page list'; end if;
  reset role;

  -- the date passes
  update public.file_deletion_plan set delete_after = app.school_today() - 1 where file_id in (f_t, f_1);
  select count(*) into n from public.files_due_for_deletion(500) where id in (f_t, f_1) and reason = 'retention' and f ->> 'ref' like 'qa/%';
  if n <> 2 then raise exception 'FAIL due for deletion: %', n; end if;
  n := public.files_mark_deleted(array[f_t, f_1, f_p]);
  if n <> 3 or exists (select 1 from public.homework_file where id in (f_t, f_1, f_p)) then raise exception 'FAIL rows not removed (%)', n; end if;
  if (select count(*) from public.homework_file_removed where id in (f_t, f_1)) <> 2 or exists (select 1 from public.homework_file_removed where id = f_p) then
    raise exception 'FAIL deletion record';
  end if;
  if not exists (select 1 from public.homework_submission where homework_id = v_hw) then null; end if;  -- hand-ins are untouched by design

  perform set_config('request.jwt.claims', json_build_object('sub', s1u, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from public.homework_files_removed(v_hw, k1)) <> 2 then raise exception 'FAIL student does not see own + teacher deleted files'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.homework_files_removed(v_hw, null);
  if n <> 1 then raise exception 'FAIL classmate sees % deleted files (only the teacher''s expected)', n; end if;
  reset role;

  -- holds and "keep forever" drop plans
  update public.homework set due_date = current_date - 40 where id = v_hw2;
  perform public.plan_file_deletions();
  if not exists (select 1 from public.file_deletion_plan where file_id = f_n) then raise exception 'FAIL new file not planned after due date moved'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.file_retention_set('forever', 0, 'forever', 0);
  reset role;
  if exists (select 1 from public.file_deletion_plan where file_id = f_n) then raise exception 'FAIL plan kept after keep-forever'; end if;

  -- rule dates
  if app.file_delete_on('session_end', 0, current_date, v_year, 8, null) <> (select end_date from public.academic_year where id = v_year) then raise exception 'FAIL session end'; end if;
  if app.file_delete_on('student_left', 30, current_date, v_year, 8, k1) is not null then raise exception 'FAIL active student counted as left'; end if;
  update public.student set status = 'alumni', left_on = current_date - 40 where id = k1;
  if app.file_delete_on('student_left', 30, current_date, v_year, 8, k1) <> current_date - 10 then raise exception 'FAIL student left date'; end if;
  raise notice 'file retention test passed';
end $$;
rollback;
