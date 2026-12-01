-- Self-test for 0403 (resume builder, uploaded resumes, approval, defaults, access). Run through:
--   python scripts/dry-run.py supabase/migrations/0402_plc_students_import.sql supabase/migrations/0403_plc_resume.sql scripts/test-0403.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uh uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; r1 bigint; r2 bigint; f1 bigint; f2 bigint; f3 bigint; n int; j jsonb; k text;
begin
  insert into auth.users (id, email, aud, role, email_confirmed_at) values
    (uh, 'qa-plcb3-head@example.com', 'authenticated', 'authenticated', now()), (uf, 'qa-plcb3-fac@example.com', 'authenticated', 'authenticated', now()),
    (us, 'qa-plcb3-s1@example.com', 'authenticated', 'authenticated', now()), (us2, 'qa-plcb3-s2@example.com', 'authenticated', 'authenticated', now()),
    (ux, 'qa-plcb3-x@example.com', 'authenticated', 'authenticated', now());
  insert into core.organisation (id, name) values (o1, 'Sample — placement B3'), (o2, 'Sample — placement B3 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id) values (o1), (o2);
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uh, 'tpo_head', '{}'), (o1, uf, 'faculty_coordinator', '{"departments":["ECE"]}'), (o2, ux, 'tpo_head', '{}');
  insert into plc.student (org_id, roll_number, full_name, email, department, programme, cgpa, user_id) values
    (o1, 'R1', 'Stu One', 'qa-plcb3-s1@example.com', 'CSE', 'B.Tech', 8.4, us) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, email, department, programme, user_id) values
    (o1, 'R2', 'Stu Two', 'qa-plcb3-s2@example.com', 'CSE', 'B.Tech', us2) returning id into s2;
  insert into plc.academic_term (org_id, student_id, term, sgpa) values (o1, s1, 1, 8.2), (o1, s1, 2, 8.6);

  -- 1. student builds resumes; data validated; education not stored in data
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r1 := plc.save_resume(o1, null, 'Software', 'classic', '{"summary":"Backend dev","skills":["Go","SQL"],"projects":[{"title":"Placement bot","link":"https://example.com/p"}]}');
  if not (select is_default from plc.resume where id = r1) then raise exception 'FAIL 1: first resume not default'; end if;
  begin perform plc.save_resume(o1, null, 'X', 'classic', '{"education":[{"cgpa":"10"}]}'); raise exception 'FAIL 1: education section accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_resume(o1, null, 'X', 'classic', '{"links":[{"label":"x","url":"javascript:alert(1)"}]}'); raise exception 'FAIL 1: unsafe link accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_resume(o1, null, 'X', 'fancy', '{}'); raise exception 'FAIL 1: unknown template';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_resume(o1, null, 'X', 'classic', '{}', true); raise exception 'FAIL 1: photo while photos are off';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  r2 := plc.save_resume(o1, null, 'Data', 'modern', '{}');
  for n in 3..5 loop perform plc.save_resume(o1, null, 'More ' || n, 'compact', '{}'); end loop;
  begin perform plc.save_resume(o1, null, 'Sixth', 'compact', '{}'); raise exception 'FAIL 1: sixth built resume';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := plc.resume_view(o1, r1);
  if (j #>> '{education,cgpa}')::numeric <> 8.4 or jsonb_array_length(j #> '{education,terms}') <> 2 then raise exception 'FAIL 1: verified education missing %', j -> 'education'; end if;
  -- uploads: PDF only, 2 MB, key of own org and student, 3 at most
  begin perform plc.add_resume_file(o1, 'Big', 'placement/' || o1 || '/resume/' || s1 || '/a.pdf', 3000000); raise exception 'FAIL 1: 3 MB resume';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.add_resume_file(o1, 'Theirs', 'placement/' || o1 || '/resume/' || s2 || '/a.pdf', 1000); raise exception 'FAIL 1: key of another student';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.add_resume_file(o1, 'Doc', 'placement/' || o1 || '/resume/' || s1 || '/a.docx', 1000); raise exception 'FAIL 1: non-pdf key';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  f1 := plc.add_resume_file(o1, 'One', 'placement/' || o1 || '/resume/' || s1 || '/1.pdf', 1000);
  f2 := plc.add_resume_file(o1, 'Two', 'placement/' || o1 || '/resume/' || s1 || '/2.pdf', 1000);
  f3 := plc.add_resume_file(o1, 'Three', 'placement/' || o1 || '/resume/' || s1 || '/3.pdf', 1000);
  begin perform plc.add_resume_file(o1, 'Four', 'placement/' || o1 || '/resume/' || s1 || '/4.pdf', 1000); raise exception 'FAIL 1: fourth upload';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- one default across both kinds
  perform plc.set_default_resume(o1, 'file', f2);
  if (select count(*) from plc.resume where student_id = s1 and is_default) + (select count(*) from plc.resume_file where student_id = s1 and is_default) <> 1
     or not (select is_default from plc.resume_file where id = f2) then raise exception 'FAIL 1: default not single'; end if;
  begin update plc.resume set approval = 'approved' where id = r1; if found then raise exception 'FAIL 1: student self-approved by table'; end if;
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.my_resumes(o1);
  if n <> 8 then raise exception 'FAIL 1: my_resumes %', n; end if;
  if plc.resume_file_key(o1, f1) is null then raise exception 'FAIL 1: own file key'; end if;
  reset role;

  -- 2. another student and other org see nothing; out-of-scope faculty sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from plc.resume) + (select count(*) from plc.resume_file) <> 0 then raise exception 'FAIL 2: classmate reads resumes'; end if;
  if plc.resume_view(o1, r1) is not null or plc.resume_file_key(o1, f1) is not null then raise exception 'FAIL 2: classmate opens a resume'; end if;
  begin perform plc.save_resume(o1, r1, 'Hijack', 'classic', '{}'); raise exception 'FAIL 2: classmate edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.set_default_resume(o1, 'built', r1); raise exception 'FAIL 2: classmate set default';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from plc.resume where org_id = o1) <> 0 or plc.resume_view(o1, r1) is not null then raise exception 'FAIL 2: other org'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if plc.resume_view(o1, r1) is not null then raise exception 'FAIL 2: ECE faculty opened a CSE resume'; end if;
  begin perform plc.review_resume(o1, 'built', r1, true); raise exception 'FAIL 2: out-of-scope review';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 3. approval: office turns it on; resume unusable until approved; an edit returns it to draft; access logged
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.save_student_settings(o1, true, false, true);
  reset role;
  if plc.resume_usable(o1, s1, 'built', r1) then raise exception 'FAIL 3: draft usable with approval on'; end if;
  if plc.resume_usable(o1, s2, 'built', r1) then raise exception 'FAIL 3: usable for another student'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.submit_resume(o1, r1);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.resume_review_queue(o1);
  if n <> 4 then raise exception 'FAIL 3: queue % (1 built + 3 files)', n; end if;
  begin perform plc.review_resume(o1, 'built', r1, false); raise exception 'FAIL 3: changes asked without a note';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.review_resume(o1, 'built', r1, true);
  perform plc.review_resume(o1, 'file', f1, false, 'Use one page');
  if plc.resume_view(o1, r1) is null then raise exception 'FAIL 3: head cannot view'; end if;
  if plc.resume_file_key(o1, f1) is null then raise exception 'FAIL 3: head cannot open the file'; end if;
  reset role;
  if not plc.resume_usable(o1, s1, 'built', r1) then raise exception 'FAIL 3: approved not usable'; end if;
  if plc.resume_usable(o1, s1, 'file', f1) then raise exception 'FAIL 3: changes-asked file usable'; end if;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'resume' and entity_id = r1::text) then raise exception 'FAIL 3: view not logged'; end if;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'resume_file' and entity_id = f1::text) then raise exception 'FAIL 3: download not logged'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.save_resume(o1, r1, 'Software', 'classic', '{"summary":"Changed"}');
  if (select approval from plc.resume where id = r1) <> 'draft' then raise exception 'FAIL 3: edit kept approval'; end if;
  perform plc.save_resume(o1, r2, 'Data', 'modern', '{}');  -- no change: stays as it was
  -- delete returns the key; the purge queue refuses keys still in use
  k := plc.delete_resume_file(o1, f3);
  if k is null then raise exception 'FAIL 3: delete key'; end if;
  perform plc.queue_file_delete(o1, 'placement/' || o1 || '/resume/' || s1 || '/1.pdf', 'test');
  perform plc.queue_file_delete(o1, k, 'test');
  reset role;
  if exists (select 1 from plc.file_purge where storage_key like '%/1.pdf') then raise exception 'FAIL 3: in-use key queued'; end if;
  if not exists (select 1 from plc.file_purge where storage_key = k) then raise exception 'FAIL 3: removed key not queued'; end if;

  -- 4. audit trail on both tables
  for k in select unnest(array['resume', 'resume_file']) loop
    if not exists (select 1 from pg_trigger tg where tg.tgrelid = ('plc.' || k)::regclass and not tg.tgisinternal and tg.tgfoid::regproc::text like 'plc.audit%') then
      raise exception 'FAIL 4: plc.% has no audit trigger', k;
    end if;
  end loop;

  delete from core.organisation where id in (o1, o2);
  delete from auth.users where id in (uh, uf, us, us2, ux);
  raise notice 'test-0403 OK';
end $$;
