-- Self-test for 0836 (marks files). The file of a student is exactly what that student, or a parent, reads from the view
-- (40 students and 10 parents given a sign-in here); a changed mark on a published assessment marks only its student due,
-- an unchanged one or a mark on an unpublished assessment none; withdrawing an assessment, renaming a subject or a year marks
-- their students; take builds the file once, returns no body when nothing changed and nothing for a gone student; done
-- clears a due row only if no newer change came after the take; only the service role reaches the Worker's calls. Rolled back.
begin;
set local statement_timeout = 0;
do $$
declare v_a bigint; v_s bigint; v_m bigint; v_u bigint; v_n int; v_subj bigint; v_year bigint; j jsonb; d jsonb; r record;
  v_view jsonb; v_file jsonb; v_bad int := 0; v_checked int := 0;
begin
  if has_function_privilege('authenticated', 'public.result_files_take(int)', 'execute') or has_function_privilege('anon', 'public.result_files_take(int)', 'execute')
     or has_function_privilege('authenticated', 'public.result_files_done(jsonb)', 'execute') or has_function_privilege('authenticated', 'public.result_files_pending()', 'execute')
     or has_function_privilege('authenticated', 'app.result_file_body(bigint)', 'execute')
     or not has_function_privilege('service_role', 'public.result_files_take(int)', 'execute')
     or not has_function_privilege('service_role', 'public.result_files_done(jsonb)', 'execute')
     or has_table_privilege('authenticated', 'app.result_file_due', 'select') or has_table_privilege('authenticated', 'app.result_file_sum', 'select') then
    raise exception 'FAIL marks files reachable by the wrong roles'; end if;
  if not exists (select 1 from cron.job where jobname = 'result-files-nightly') then raise exception 'FAIL result-files-nightly not scheduled'; end if;
  delete from app.result_file_due; delete from app.result_file_sum;

  -- a mark on a published assessment
  select m.assessment_id, m.student_id, m.id into v_a, v_s, v_m from exam.mark m join exam.assessment a on a.id = m.assessment_id
   where a.is_published and m.marks_obtained is not null and a.max_marks > 1 order by m.id limit 1;
  if v_m is null then raise exception 'FAIL no published mark on this copy'; end if;
  update exam.mark set marks_obtained = marks_obtained where id = v_m;
  if exists (select 1 from app.result_file_due) then raise exception 'FAIL an unchanged mark made a file due'; end if;
  update exam.mark set marks_obtained = case when marks_obtained >= 1 then marks_obtained - 1 else 1 end where id = v_m;
  if (select array_agg(student_id) from app.result_file_due) is distinct from array[v_s] then
    raise exception 'FAIL a changed mark should make only its student due: %', (select array_agg(student_id) from app.result_file_due); end if;

  -- take: the file, once; done clears it
  j := public.result_files_take(100);
  if jsonb_array_length(j) <> 1 or (j->0->>'s')::bigint <> v_s or j->0->'body' is null
     or (j->0->'body') - 'built' <> app.result_file_body(v_s) or j->0->>'sum' <> md5(app.result_file_body(v_s)::text) then
    raise exception 'FAIL take: %', left(j::text, 300); end if;
  if not exists (select 1 from jsonb_array_elements(j->0->'body'->'trend') t where (t->>'assessment_id')::bigint = v_a
                   and (t->>'percent')::numeric = (select round(m.marks_obtained / a.max_marks * 100, 2) from exam.mark m join exam.assessment a on a.id = m.assessment_id where m.id = v_m)) then
    raise exception 'FAIL the file does not carry the changed mark'; end if;
  if jsonb_array_length(public.result_files_take(100)) <> 0 then raise exception 'FAIL a taken student handed out twice'; end if;
  d := public.result_files_done(jsonb_build_array((j->0) - 'body'));
  if exists (select 1 from app.result_file_due) or d <> '{}'::jsonb then raise exception 'FAIL done did not clear: %', d; end if;

  -- due again with nothing changed: no body (nothing written)
  perform app.result_files_mark(array[v_s]);
  if (public.result_files_pending() ->> (select school_id::text from public.student where id = v_s)) is null then raise exception 'FAIL pending does not show the school'; end if;
  j := public.result_files_take(100);
  if jsonb_array_length(j) <> 1 or j->0->'body' <> 'null'::jsonb or j->0->>'sum' is null then raise exception 'FAIL unchanged file returned a body: %', left(j::text, 200); end if;
  perform public.result_files_done(j);

  -- a newer change after the take survives the done
  update exam.mark set marks_obtained = marks_obtained + 1 where id = v_m;
  j := public.result_files_take(100);
  perform pg_sleep(0.01);
  update exam.mark set marks_obtained = marks_obtained - 1 where id = v_m;
  perform public.result_files_done(jsonb_build_array((j->0) - 'body'));
  if not exists (select 1 from app.result_file_due where student_id = v_s and taken_at is null) then raise exception 'FAIL done cleared a newer change'; end if;
  delete from app.result_file_due;

  -- a student no longer on the books: no file (the Worker deletes it)
  perform app.result_files_mark(array[-1::bigint]);
  j := public.result_files_take(100);
  if jsonb_array_length(j) <> 1 or (j->0->>'s')::bigint <> -1 or j->0->>'sum' is not null or j->0->'body' <> 'null'::jsonb then raise exception 'FAIL gone student: %', j; end if;
  perform public.result_files_done(j);
  if exists (select 1 from app.result_file_due) then raise exception 'FAIL gone student not cleared'; end if;

  -- a mark on an unpublished assessment: nothing due
  select m.id into v_u from exam.mark m join exam.assessment a on a.id = m.assessment_id where not a.is_published and m.marks_obtained is not null limit 1;
  if v_u is not null then
    update exam.mark set marks_obtained = marks_obtained + 0.5 where id = v_u;
    if exists (select 1 from app.result_file_due) then raise exception 'FAIL an unpublished mark made a file due'; end if;
  else raise notice 'test-0836 SKIP unpublished mark: none on this copy'; end if;

  -- withdrawing the assessment: all its students
  update exam.assessment set is_published = false where id = v_a;
  select count(distinct student_id) into v_n from exam.mark where assessment_id = v_a;
  if (select count(*) from app.result_file_due) <> v_n then raise exception 'FAIL withdrawal: % due, % students', (select count(*) from app.result_file_due), v_n; end if;
  update exam.assessment set is_published = true where id = v_a;
  delete from app.result_file_due;

  -- renaming the subject and the year: their students
  select subject_id, academic_year_id into v_subj, v_year from exam.assessment where id = v_a;
  update public.subject set name = name || ' (t)' where id = v_subj;
  if not exists (select 1 from app.result_file_due where student_id = v_s) then raise exception 'FAIL subject rename'; end if;
  delete from app.result_file_due;
  update public.academic_year set name = name || ' (t)' where id = v_year;
  if not exists (select 1 from app.result_file_due where student_id = v_s) then raise exception 'FAIL year rename'; end if;
  delete from app.result_file_due;
  update public.subject set code = code where id = v_subj;
  if exists (select 1 from app.result_file_due) then raise exception 'FAIL an unchanged subject made files due'; end if;

  -- the file equals the student's own view, and a parent's view of the child
  create temp table rf_pick on commit drop as
    select st.id student_id, st.school_id, gen_random_uuid() uid from public.student st
    where not exists (select 1 from public.person_membership pm where pm.student_id = st.id)
      and exists (select 1 from exam.mark m join exam.assessment a on a.id = m.assessment_id where m.student_id = st.id and a.is_published)
    order by random() limit 40;
  insert into auth.users (id, email, aud, role) select uid, 'qa-0836-' || student_id || '@example.com', 'authenticated', 'authenticated' from rf_pick;
  insert into public.profile (id, role, full_name, school_id, student_id) select uid, 'student', 'QA 0836', school_id, student_id from rf_pick;
  create temp table rf_gpick on commit drop as
    select distinct on (g.id) g.id guardian_id, g.school_id, gs.student_id, gen_random_uuid() uid from public.guardian g
    join public.guardian_student gs on gs.guardian_id = g.id
    where not exists (select 1 from public.person_membership pm where pm.guardian_id = g.id)
      and exists (select 1 from exam.mark m join exam.assessment a on a.id = m.assessment_id where m.student_id = gs.student_id and a.is_published)
    order by g.id, random() limit 10;
  insert into auth.users (id, email, aud, role) select uid, 'qa-0836g-' || guardian_id || '@example.com', 'authenticated', 'authenticated' from rf_gpick;
  insert into public.profile (id, role, full_name, school_id, guardian_id) select uid, 'guardian', 'QA 0836 G', school_id, guardian_id from rf_gpick;
  for r in select student_id, uid from rf_pick union all select student_id, uid from rf_gpick loop
    v_file := app.result_file_body(r.student_id) -> 'trend';
    perform set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    select coalesce(jsonb_agg(to_jsonb(t) order by t.assessed_on, t.assessment_id, t.subject_id), '[]'::jsonb) into v_view from (
      select subject_id, subject_name, subject_code, assessment_id, assessment_name, assessed_on, percent, delta, prev_percent, band,
             year_name, academic_year_id, is_current, term
      from exam.v_student_subject_trend where student_id = r.student_id) t;
    perform set_config('role', 'postgres', true);
    v_checked := v_checked + 1;
    if v_file is distinct from v_view or jsonb_array_length(v_view) = 0 then v_bad := v_bad + 1; end if;
  end loop;
  if v_checked < 20 or v_bad > 0 then raise exception 'FAIL file differs from the view for % of % people', v_bad, v_checked; end if;
  raise notice 'test-0836 OK: files equal the view (% people), due marking, take, done and gone students right', v_checked;
end $$;
rollback;
