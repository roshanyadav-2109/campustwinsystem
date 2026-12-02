-- Self-test for 0676 (Placement "final and pre-final" years; completed_pending students not graduating in NIRF). Rolled back.
do $$
declare v_acc uuid; v_plc uuid; n_final int; n_both int; p bigint; v_ps bigint; v_batch int; g0 bigint; g1 bigint; nc bigint;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select x into v_plc from core.account_orgs(v_acc, 'placement') x limit 1;
  if v_plc is null then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  select count(*) into n_final from public.link_placement_eligible(15, '{"years": "final"}'::jsonb);
  select count(*) into n_both from public.link_placement_eligible(15, '{"years": "final_prefinal"}'::jsonb);
  if n_both < n_final then raise exception 'FAIL: pre-final option lost students'; end if;
  if n_both = n_final and exists (select 1 from public.student s join public.student_enrollment en on en.student_id = s.id
       join public.academic_year y on y.id = en.academic_year_id and y.is_current join public.section sec on sec.id = en.section_id
       join public.class c on c.id = sec.class_id join public.programme pg on pg.id = c.programme_id
      where s.school_id = 15 and s.status = 'active' and c.year_no = pg.years - 1) then raise exception 'FAIL: pre-final not added'; end if;

  delete from core.link_setting where account_id = v_acc and link_key = 'campustwin_placement_students';
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_placement_students', true);
  select x into p from public.link_placement_eligible(15, '{}'::jsonb) x order by x limit 1;
  perform core.link_students_emit(15, array[p], 'students.changed', 'qa');
  perform core.link_dispatch(200);
  select id, batch_year into v_ps, v_batch from plc.student where org_id = v_plc and source_product = 'campustwin' and source_ref = p::text;
  if v_ps is null then raise exception 'SETUP: not in Placement'; end if;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
  select coalesce(sum(graduating), 0) into g0 from plc.link_nirf_counts(v_plc, v_batch);
  perform set_config('request.jwt.claims', '', true);
  update public.student set status = 'completed_pending' where id = p;
  perform core.link_dispatch(200);
  if (select status from plc.student where id = v_ps) <> 'active' then raise exception 'FAIL: completed_pending should stay active in Placement'; end if;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
  select coalesce(sum(graduating), 0), coalesce(sum(not_completed), 0) into g1, nc from plc.link_nirf_counts(v_plc, v_batch);
  perform set_config('request.jwt.claims', '', true);
  if g1 <> g0 - 1 or nc < 1 then raise exception 'FAIL: graduating % -> %, not completed %', g0, g1, nc; end if;
  -- graduates later: back in the batch
  update public.student set status = 'active' where id = p;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_plc_pending where org_id = v_plc and source_ref = p::text) then raise exception 'FAIL: pending mark kept'; end if;
  raise notice 'test-0676 OK';
end $$;
