-- Self-test for 0418: erasing a student queues offer and internship letters and clears the keys.
--   python scripts/dry-run.py supabase/migrations/0418_plc_e_erase_letters.sql scripts/test-0418.sql
do $$
declare o1 uuid := gen_random_uuid(); c1 bigint; s1 bigint; of bigint; it bigint;
begin
  insert into core.organisation (id, name) values (o1, 'Sample — plc E5');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into plc.company (org_id, name, status) values (o1, 'Acme E5', 'active') returning id into c1;
  insert into plc.student (org_id, roll_number, full_name) values (o1, 'E51', 'Erase Me') returning id into s1;
  insert into plc.offer (org_id, student_id, company_id, kind, title) values (o1, s1, c1, 'offer', 'Dev') returning id into of;
  update plc.offer set letter_key = 'placement/' || o1 || '/offer/' || of || '/letter.pdf' where id = of;
  insert into plc.internship (org_id, student_id, company_id, title) values (o1, s1, c1, 'Intern') returning id into it;
  update plc.internship set completion_letter_key = 'placement/' || o1 || '/internship/' || it || '/done.pdf' where id = it;
  perform plc._erase_student(o1, s1);
  if (select count(*) from plc.file_purge where org_id = o1) <> 2 then raise exception 'FAIL: letters not queued'; end if;
  if (select letter_key from plc.offer where id = of) is not null then raise exception 'FAIL: key kept'; end if;
  if (select full_name from plc.student where id = s1) <> 'Erased student' then raise exception 'FAIL: not erased'; end if;
  raise notice 'test-0418 passed';
end $$;
