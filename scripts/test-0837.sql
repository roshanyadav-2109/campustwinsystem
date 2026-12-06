-- Self-test for 0837 (marks files through the queue). claim marks due students taken and hands each out once, oldest first;
-- build returns exactly the file 0836 builds, without touching what is due, and refuses more than 500; take is still the two
-- in one; only the service role reaches them. Rolled back.
begin;
do $$
declare v_s bigint[]; j jsonb; b jsonb;
begin
  if has_function_privilege('authenticated', 'public.result_files_claim(int)', 'execute') or has_function_privilege('anon', 'public.result_files_claim(int)', 'execute')
     or has_function_privilege('authenticated', 'public.result_files_build(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.result_files_claim(int)', 'execute')
     or not has_function_privilege('service_role', 'public.result_files_build(jsonb)', 'execute') then
    raise exception 'FAIL claim or build reachable by the wrong roles'; end if;
  delete from app.result_file_due; delete from app.result_file_sum;
  select array_agg(s) into v_s from (select distinct m.student_id s from exam.mark m join exam.assessment a on a.id = m.assessment_id
                                     where a.is_published order by 1 limit 3) x;
  perform app.result_files_mark(v_s[1:1]); perform pg_sleep(0.01); perform app.result_files_mark(v_s[2:3]);

  j := public.result_files_claim(2);
  if jsonb_array_length(j) <> 2 or (j->0->>'s')::bigint <> v_s[1] or j->0 ? 'body' then raise exception 'FAIL claim (oldest first, ids only): %', j; end if;
  if (select count(*) from app.result_file_due where taken_at is not null) <> 2 then raise exception 'FAIL claim did not mark taken'; end if;
  if jsonb_array_length(public.result_files_claim(10)) <> 1 or jsonb_array_length(public.result_files_claim(10)) <> 0 then
    raise exception 'FAIL a claimed student handed out twice'; end if;

  b := public.result_files_build(j);
  if jsonb_array_length(b) <> 2 or (b->0->'body') - 'built' <> app.result_file_body((b->0->>'s')::bigint)
     or b->0->>'sum' <> md5(app.result_file_body((b->0->>'s')::bigint)::text) or b->0->>'since' is null then
    raise exception 'FAIL build: %', left(b::text, 300); end if;
  if (select count(*) from app.result_file_due) <> 3 then raise exception 'FAIL build changed what is due'; end if;
  perform public.result_files_done(jsonb_build_array((b->0) - 'body', (b->1) - 'body'));
  if (select count(*) from app.result_file_due) <> 1 then raise exception 'FAIL done after build'; end if;
  -- built again with nothing changed: no body
  b := public.result_files_build(j);
  if b->0->'body' <> 'null'::jsonb then raise exception 'FAIL unchanged file returned a body'; end if;

  begin
    perform public.result_files_build((select jsonb_agg(jsonb_build_object('s', g, 'since', now())) from generate_series(1, 501) g));
    raise exception 'FAIL build took 501';
  exception when others then
    if sqlerrm not like 'result_files_build: an array of at most 500%' then raise; end if;
  end;

  delete from app.result_file_due; perform app.result_files_mark(v_s);
  j := public.result_files_take(100);
  if jsonb_array_length(j) <> 3 or j->0->'body' is null then raise exception 'FAIL take: %', left(j::text, 200); end if;
  raise notice 'test-0837 OK: claim, build and take';
end $$;
rollback;
