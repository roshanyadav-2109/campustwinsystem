-- Self-test for 1117 (research records). Rolled back.
begin;
create function pg_temp.be(p_staff bigint) returns void language plpgsql as $$
declare u uuid := (select m.user_id from public.person_membership m where m.staff_id = p_staff and m.user_id is not null limit 1);
begin
  if u is null then raise exception 'SKIP: staff % has no sign-in', p_staff; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
end $$;
create function pg_temp.refused(q text, why text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then if sqlerrm ilike '%' || why || '%' then return; end if; raise exception 'FAIL: refused for another reason: %', sqlerrm; end;
  raise exception 'FAIL: not refused (%): %', why, q;
end $$;
do $$
declare v_school bigint; v_hod bigint; v_dept bigint; v_prof bigint; v_iqac bigint; v_head bigint; v_other bigint; v_pub bigint; v_prj bigint; v_sch bigint; p jsonb; r jsonb; o record; n int;
begin
  select sp.school_id, sp.staff_id, sp.department_id into v_school, v_hod, v_dept from public.staff_position sp join public.position_title t on t.id = sp.title_id
    where t.access_type = 'dept_head' and sp.department_id is not null and public.is_higher_ed(sp.school_id)
      and exists (select 1 from public.staff_position q join public.position_title z on z.id = q.title_id join public.person_membership m on m.staff_id = q.staff_id and m.user_id is not null where q.school_id = sp.school_id and z.access_type = 'accreditation')
      and exists (select 1 from public.person_membership m where m.staff_id = sp.staff_id and m.user_id is not null) order by sp.staff_id limit 1;
  select q.staff_id into v_iqac from public.staff_position q join public.position_title z on z.id = q.title_id join public.person_membership m on m.staff_id = q.staff_id and m.user_id is not null where q.school_id = v_school and z.access_type = 'accreditation' limit 1;
  select q.staff_id into v_head from public.staff_position q join public.position_title z on z.id = q.title_id join public.person_membership m on m.staff_id = q.staff_id and m.user_id is not null where q.school_id = v_school and z.access_type = 'head' limit 1;
  select s.id into v_prof from public.staff s join public.person_membership m on m.staff_id = s.id and m.user_id is not null
    where s.school_id = v_school and s.role::text in ('subject_teacher', 'class_teacher') and not exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id where sp.staff_id = s.id and t.access_type <> 'faculty') limit 1;
  select s.id into v_other from public.staff s join public.person_membership m on m.staff_id = s.id and m.user_id is not null
    where s.school_id = v_school and s.id <> v_prof and s.role::text in ('subject_teacher', 'class_teacher') and not exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id where sp.staff_id = s.id and t.access_type in ('dept_head', 'dean', 'accreditation', 'deputy_head', 'head', 'registrar', 'governing')) limit 1;
  if v_school is null or v_iqac is null or v_head is null or v_prof is null or v_other is null then raise exception 'SKIP: not enough people to test with'; end if;

  -- a teacher enters a paper and a project
  perform pg_temp.be(v_prof);
  if public.research_setup() is null then raise exception 'FAIL: no setup for a teacher'; end if;
  p := jsonb_build_object('kind', 'publication', 'sub', 'journal', 'title', 'Test paper zz', 'place', 'A journal', 'on_date', '2025-05-01', 'doi', 'https://doi.org/10.1000/ZZ-182', 'indexing', '["scopus"]'::jsonb, 'department_id', v_dept,
    'people', jsonb_build_array(jsonb_build_object('staff_id', v_prof), jsonb_build_object('name', 'An outsider')));
  v_pub := public.research_save(null, p);
  perform pg_temp.refused(format('select public.research_save(null, %L)', p), 'already entered');
  perform pg_temp.refused(format('select public.research_save(null, %L)', p || '{"people":[],"doi":"","title":"Another"}'), 'own name');
  perform pg_temp.refused(format('select public.research_save(null, %L)', p || '{"doi":"hello","title":"Another"}'), 'DOI looks');
  perform pg_temp.refused(format('select public.research_save(null, %L)', p || '{"link":"javascript:x","doi":"","title":"Another"}'), 'https');
  v_prj := public.research_save(null, jsonb_build_object('kind', 'project', 'sub', 'government', 'title', 'Test project zz', 'place', 'An agency', 'on_date', '2025-08-01', 'ends_on', '2027-08-01', 'status', 'ongoing', 'amount', '450000', 'department_id', v_dept,
    'people', jsonb_build_array(jsonb_build_object('staff_id', v_prof, 'role', 'lead'))));
  v_sch := public.research_save(null, jsonb_build_object('kind', 'scholar', 'sub', 'full_time', 'title', 'Test topic zz', 'scholar_name', 'A Scholar', 'on_date', '2024-01-10', 'status', 'coursework', 'department_id', v_dept, 'people', jsonb_build_array(jsonb_build_object('staff_id', v_prof))));
  select x into r from public.research_list(true) x where (x ->> 'id')::bigint = v_prj;
  if (r ->> 'amount')::numeric is distinct from 450000 then raise exception 'FAIL: the teacher does not see their own amount'; end if;
  if (select x ->> 'doi' from public.research_list(true) x where (x ->> 'id')::bigint = v_pub) <> '10.1000/zz-182' then raise exception 'FAIL: DOI form'; end if;
  perform pg_temp.refused(format('select public.research_decide(array[%s]::bigint[], true)', v_pub), 'your name is on it');
  if exists (select 1 from public.research_list(false)) then raise exception 'FAIL: a teacher reads others'' records'; end if;
  perform pg_temp.refused(format('select public.research_set_proof(%s, %L)', v_pub, 'schools/other/x.pdf'), 'Upload the file');
  perform public.research_set_proof(v_prj, public.tenant_prefix(v_school) || '/research/item-' || v_prj || '/' || gen_random_uuid() || '.pdf');

  -- another teacher: nothing
  perform pg_temp.be(v_other);
  if exists (select 1 from public.research_list(true) x where (x ->> 'id')::bigint in (v_pub, v_prj)) or public.research_proof_key(v_prj) is not null then raise exception 'FAIL: another teacher sees it'; end if;
  perform pg_temp.refused(format('select public.research_save(%s, %L)', v_pub, p), 'Only the people named');
  perform pg_temp.refused(format('select public.research_remove(%s)', v_pub), 'Only the person who entered');
  perform pg_temp.refused(format('select public.research_cell_set(%s, true)', v_other), 'names the research cell');

  -- the Head of Department: confirms the paper, sees the project without its amount or papers, cannot confirm it
  perform pg_temp.be(v_hod);
  select x into r from public.research_list(false) x where (x ->> 'id')::bigint = v_prj;
  if r is null or r ->> 'amount' is not null or (r ->> 'money')::boolean or public.research_proof_key(v_prj) is not null then raise exception 'FAIL: HoD and the amount: %', r; end if;
  perform pg_temp.refused(format('select public.research_decide(array[%s]::bigint[], true)', v_prj), 'research cell or the IQAC');
  perform pg_temp.refused(format('select public.research_decide(array[%s]::bigint[], false)', v_pub), 'needs changing');
  if public.research_decide(array[v_pub], true) <> 1 then raise exception 'FAIL: HoD could not confirm'; end if;

  -- the head of the institution: no amounts
  perform pg_temp.be(v_head);
  select x into r from public.research_list(false) x where (x ->> 'id')::bigint = v_prj;
  if r is null or r ->> 'amount' is not null or public.research_proof_key(v_prj) is not null or exists (select 1 from public.research_counts() c where c.amount is not null) then raise exception 'FAIL: the head sees project money'; end if;
  perform pg_temp.refused(format('select public.research_decide(array[%s]::bigint[], true)', v_prj), 'research cell or the IQAC');

  -- the IQAC: confirms it, sees the amount, counts it, names the research cell
  perform pg_temp.be(v_iqac);
  if public.research_decide(array[v_prj, v_sch], true) <> 2 then raise exception 'FAIL: the IQAC could not confirm'; end if;
  if not exists (select 1 from public.research_counts() c where c.year = '2025' and c.kind = 'project' and c.sub = 'government' and c.amount >= 450000) then raise exception 'FAIL: the project is not counted'; end if;
  if not exists (select 1 from public.research_counts(true) c where c.year = '2025-26' and c.kind = 'project') then raise exception 'FAIL: academic years'; end if;
  if not exists (select 1 from public.research_counts() c where c.year = '2025' and c.kind = 'publication' and c.indexed >= 1) then raise exception 'FAIL: the paper is not counted'; end if;
  perform public.research_cell_set(v_other, true);
  perform pg_temp.be(v_other);
  if not exists (select 1 from public.research_list(false) x where (x ->> 'id')::bigint = v_prj and (x ->> 'amount')::numeric = 450000) then raise exception 'FAIL: the research cell does not see the amount'; end if;

  -- a confirmed paper is fixed for its author; a project that changes waits again
  perform pg_temp.be(v_prof);
  perform pg_temp.refused(format('select public.research_save(%s, %L)', v_pub, p), 'confirmed');
  perform pg_temp.refused(format('select public.research_remove(%s)', v_pub), 'confirmed');
  perform public.research_save(v_sch, jsonb_build_object('sub', 'full_time', 'title', 'Test topic zz', 'scholar_name', 'A Scholar', 'on_date', '2024-01-10', 'ends_on', '2026-05-05', 'status', 'awarded', 'department_id', v_dept, 'people', jsonb_build_array(jsonb_build_object('staff_id', v_prof))));
  if (select x ->> 'state' from public.research_list(true) x where (x ->> 'id')::bigint = v_sch) <> 'waiting' then raise exception 'FAIL: a changed record still counts'; end if;
  perform public.research_remove(v_sch);

  -- outsiders: another institution's staff, a student, a school
  n := 0;
  for o in (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> v_school order by public.is_higher_ed(s.school_id) limit 4) union all (select m.user_id from public.person_membership m where m.student_id is not null and m.user_id is not null limit 2) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', o.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() = v_school and app.my_staff_id() is not null then continue; end if;
    if exists (select 1 from public.research_list(false) x where (x ->> 'id')::bigint in (v_pub, v_prj)) or public.research_proof_key(v_prj) is not null then raise exception 'FAIL: an outsider reads it'; end if;
    perform pg_temp.refused(format('select public.research_decide(array[%s]::bigint[], true)', v_pub), 'cannot confirm');
    begin perform public.research_save(null, p || '{"doi":"","title":"Outsider"}'); raise exception 'FAIL: an outsider wrote'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'FAIL: no outsider tried'; end if;
  if has_table_privilege('authenticated', 'acad.research_item', 'select') or has_function_privilege('anon', 'public.research_list(boolean)', 'execute') then raise exception 'FAIL: open to the browser'; end if;
  raise notice 'test-1117 OK, % outsiders refused', n;
end $$;
rollback;
