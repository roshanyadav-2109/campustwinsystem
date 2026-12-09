-- 0930/0931 self-test: close -> archive -> restore of a whole sample account (the sandbox's fixture Lakeview College), all in
-- one transaction that is rolled back. The archive side is played by a temporary table here; archive.sh does the same steps
-- across to the archive database (deploy/eternity-db/archive). Success is 'ARCHIVE_TEST_PASSED'.
do $$
declare
  v_school bigint; v_acc uuid; v_r jsonb; v_c bigint; v_batch uuid := gen_random_uuid(); v_m jsonb; v_copy jsonb;
  v_students bigint; v_staff bigint; v_n bigint; v_txt text; v_missing text;
begin
  -- every table with a tenant key carries the guard (a new table gets it from the event trigger)
  select string_agg(x::text, ', ') into v_missing from core.closure_tables() x
   where core.closure_pred(x, '{}'::jsonb) is not null
     and not exists (select 1 from pg_trigger g where g.tgrelid = x and g.tgname = 'aaa_closure_guard');
  if v_missing is not null then raise exception 'FAIL 1: tables without the closure guard: %', v_missing; end if;

  select s.id, o.account_id into v_school, v_acc from public.school s join core.organisation o on o.id = s.org_id where s.slug = 'lakeview';
  if v_school is null then raise exception 'SKIP: the sample college lakeview is not on this database (sandbox fixtures)'; end if;
  select count(*) into v_students from public.student where school_id = v_school;
  select count(*) into v_staff from public.staff where school_id = v_school;
  if v_students = 0 then raise exception 'SKIP: lakeview has no students here'; end if;

  -- 2. close the whole account
  v_r := core.close_institution('account', null, v_acc, 'archive self-test', 'script', null, 'test-0931');
  if v_r ? 'error' then raise exception 'FAIL 2: close refused: %', v_r; end if;
  v_c := (v_r ->> 'id')::bigint;

  -- 3. the export lists its areas and gives back exactly its rows
  if not exists (select 1 from core.closure_export_tables(v_c) where area = 'students' and tbl = 'public.student' and rows = v_students) then
    raise exception 'FAIL 3: export does not list the students'; end if;
  v_r := core.closure_export_chunk(v_c, 'public.student', '', 'csv', 5000);
  if (v_r ->> 'rows')::bigint <> least(v_students, 5000) then raise exception 'FAIL 3: export chunk has % rows', v_r ->> 'rows'; end if;

  -- 4. the archive job's steps: begin (forced: only the sandbox allows it), copy, compare, purge
  v_r := core.archive_begin(v_c, v_batch, true);
  if v_r ? 'error' then raise exception 'FAIL 4: archive refused: %', v_r; end if;
  create temp table t0931_copy as select * from core.archive_rows(v_c, v_batch);
  v_m := core.archive_manifest(v_c);
  select jsonb_object_agg(k, v) into v_copy from (select tbl || '|' || kind as k, jsonb_build_array(count(*), sum(hashtextextended(data::text, 0))::text) as v
    from t0931_copy group by tbl, kind) x;
  if v_copy is distinct from v_m then raise exception 'FAIL 4: copy and live manifest differ'; end if;
  v_r := core.archive_purge(v_c, v_batch, v_m);
  if v_r ? 'error' then raise exception 'FAIL 4: purge: %', v_r; end if;
  select count(*) into v_n from public.student where school_id = v_school;
  if v_n <> 0 then raise exception 'FAIL 4: % students left in live after the archive', v_n; end if;
  select status into v_txt from public.school where id = v_school;
  if v_txt <> 'archived' then raise exception 'FAIL 4: school status % after the archive (kept as a tombstone)', v_txt; end if;
  if (select status from core.closure where id = v_c) <> 'archived' then raise exception 'FAIL 4: closure not archived'; end if;
  if (core.restore_closure(v_c, 'script', 'test')) ->> 'error' is null then raise exception 'FAIL 4: one-click restore of an archived institution'; end if;

  -- 5. restore from the archive: same ids, same rows, statuses back
  insert into app.archive_inbox select * from t0931_copy;
  v_r := core.archive_restore(v_c, v_batch, v_m, 'test-0931');
  if v_r ? 'error' then raise exception 'FAIL 5: restore: %', v_r; end if;
  select count(*) into v_n from public.student where school_id = v_school;
  if v_n <> v_students then raise exception 'FAIL 5: % students after restore, expected %', v_n, v_students; end if;
  select count(*) into v_n from public.staff where school_id = v_school;
  if v_n <> v_staff then raise exception 'FAIL 5: % staff after restore, expected %', v_n, v_staff; end if;
  select s.status || '|' || a.status into v_txt from public.school s, core.institution_account a where s.id = v_school and a.id = v_acc;
  if v_txt <> 'active|active' then raise exception 'FAIL 5: statuses after restore %', v_txt; end if;
  if exists (select 1 from core.closure_block where closure_id = v_c) then raise exception 'FAIL 5: still blocked'; end if;
  if (select status from core.closure where id = v_c) <> 'restored_from_archive' then raise exception 'FAIL 5: closure status'; end if;
  update public.school set name = name where id = v_school;   -- writable again
  raise exception 'ARCHIVE_TEST_PASSED';
end $$;
