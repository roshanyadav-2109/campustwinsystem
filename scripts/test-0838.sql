-- Self-test for 0838 (marks files, 16 students to an object). A block's text has one line per student on the books in its id
-- range, each exactly "<id><tab><0836's file>"; build returns the text once and not again until something in the block
-- changes; done clears the due rows it names in its own block only (and not a newer change); an empty block gives '' (the
-- object is deleted); more than 50 blocks are refused; only the service role reaches the Worker's calls. Rolled back.
begin;
do $$
declare v_s bigint; v_b bigint; v_m bigint; t text; j jsonb; v_lines text[]; v_other bigint; v_since timestamptz;
begin
  if has_function_privilege('authenticated', 'public.result_blocks_build(bigint[])', 'execute') or has_function_privilege('anon', 'public.result_blocks_build(bigint[])', 'execute')
     or has_function_privilege('authenticated', 'public.result_blocks_done(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'app.result_block_text(bigint)', 'execute')
     or not has_function_privilege('service_role', 'public.result_blocks_build(bigint[])', 'execute')
     or not has_function_privilege('service_role', 'public.result_blocks_done(jsonb)', 'execute')
     or has_table_privilege('authenticated', 'app.result_block_sum', 'select') then
    raise exception 'FAIL block calls reachable by the wrong roles'; end if;
  delete from app.result_file_due; delete from app.result_block_sum;

  select m.student_id, m.id into v_s, v_m from exam.mark m join exam.assessment a on a.id = m.assessment_id
   where a.is_published and m.marks_obtained is not null and a.max_marks > 1 order by m.id limit 1;
  v_b := v_s / 16;
  t := app.result_block_text(v_b);
  v_lines := string_to_array(t, E'\n');
  if cardinality(v_lines) <> (select count(*) from public.student where id between v_b * 16 and v_b * 16 + 15) then
    raise exception 'FAIL block lines: % for % students', cardinality(v_lines), (select count(*) from public.student where id between v_b * 16 and v_b * 16 + 15); end if;
  if not (v_s::text || E'\t' || app.result_file_body(v_s)::text) = any(v_lines) then raise exception 'FAIL the student''s line is not 0836''s file'; end if;
  if exists (select 1 from unnest(v_lines) l where split_part(l, E'\t', 1)::bigint / 16 <> v_b) then raise exception 'FAIL a student of another block'; end if;

  j := public.result_blocks_build(array[v_b]);
  if jsonb_array_length(j) <> 1 or j->0->>'text' <> t or j->0->>'sum' <> md5(t) or j->0->>'built' is null then raise exception 'FAIL build: %', left(j::text, 200); end if;
  perform app.result_files_mark(array[v_s]);
  select since into v_since from app.result_file_due where student_id = v_s;
  -- a due student of another block is not cleared by this block's done
  select id into v_other from public.student where id / 16 <> v_b order by id limit 1;
  perform app.result_files_mark(array[v_other]);
  perform public.result_blocks_done(jsonb_build_array(jsonb_build_object('b', v_b, 'sum', j->0->>'sum',
    'd', jsonb_build_array(jsonb_build_object('s', v_s, 'since', v_since), jsonb_build_object('s', v_other, 'since', (select since from app.result_file_due where student_id = v_other))))));
  if exists (select 1 from app.result_file_due where student_id = v_s) then raise exception 'FAIL done did not clear the student'; end if;
  if not exists (select 1 from app.result_file_due where student_id = v_other) then raise exception 'FAIL done cleared a student of another block'; end if;
  if public.result_blocks_build(array[v_b])->0->'text' <> 'null'::jsonb then raise exception 'FAIL an unchanged block returned its text'; end if;

  -- a change in the block: the text again; a done naming an older change keeps the newer one
  update exam.mark set marks_obtained = case when marks_obtained >= 1 then marks_obtained - 1 else 1 end where id = v_m;
  j := public.result_blocks_build(array[v_b]);
  if j->0->'text' = 'null'::jsonb or j->0->>'text' = t then raise exception 'FAIL a changed block not rebuilt'; end if;
  perform public.result_blocks_done(jsonb_build_array(jsonb_build_object('b', v_b, 'sum', j->0->>'sum', 'd', jsonb_build_array(jsonb_build_object('s', v_s, 'since', v_since)))));
  if not exists (select 1 from app.result_file_due where student_id = v_s) then raise exception 'FAIL done cleared a newer change'; end if;

  -- an empty block
  j := public.result_blocks_build(array[(select max(id) from public.student) / 16 + 1000]);
  if j->0->>'text' <> '' then raise exception 'FAIL empty block: %', j; end if;
  begin
    perform public.result_blocks_build(array(select generate_series(1, 51)::bigint));
    raise exception 'FAIL 51 blocks built';
  exception when others then
    if sqlerrm not like 'result_blocks_build: at most 50%' then raise; end if;
  end;
  raise notice 'test-0838 OK: block text, build once, done in its own block, empty blocks';
end $$;
rollback;
