-- Self-test for 1171 (the principal's emergency card). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); end $$;
do $$ declare sch bigint; yr bigint; sec bigint; sub bigint; k bigint; k2 bigint; r jsonb; ok boolean; x record;
  u jsonb := '{}'; s jsonb := '{}'; uid uuid; sid bigint;
begin
  select e.school_id, e.academic_year_id, e.section_id into sch, yr, sec from public.student_enrollment e
    join public.school sc on sc.id = e.school_id join public.academic_year y on y.id = e.academic_year_id and y.is_current
   where e.status = 'active' and not public.is_higher_ed(sc.id) group by 1, 2, 3 having count(*) >= 2 limit 1;
  select min(student_id) into k from public.student_enrollment where section_id = sec and academic_year_id = yr and status = 'active';
  select st.id into k2 from public.student st where st.school_id <> sch limit 1;
  select id into sub from public.subject where school_id = sch limit 1;
  for x in select * from (values ('p', 'principal'), ('o', 'office'), ('ct', 'class_teacher'), ('t', 'subject_teacher')) v(c, role) loop
    uid := gen_random_uuid();
    insert into auth.users (id, email, aud, role) values (uid, 'qa1171-' || x.c || '@example.com', 'authenticated', 'authenticated');
    insert into public.staff (school_id, full_name, email, role) values (sch, 'QA ' || x.c, 'qa1171-' || x.c || '@example.com', x.role::public.staff_role) returning id into sid;
    insert into public.profile (id, role, full_name, school_id, staff_id) values (uid, 'staff', 'QA ' || x.c, sch, sid);
    u := u || jsonb_build_object(x.c, uid); s := s || jsonb_build_object(x.c, sid);
  end loop;
  update public.teacher_allotment set is_class_teacher = false where section_id = sec and academic_year_id = yr and is_class_teacher;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (sch, (s ->> 'ct')::bigint, sec, sub, yr, true);
  insert into public.student_condition (school_id, student_id, kind, name, emergency_instruction) values (sch, k, 'asthma', 'QA Asthma', 'Two puffs');

  -- the principal opens the card, it is logged, and the full record stays closed
  perform pg_temp.as_user((u ->> 'p')::uuid); set local role authenticated;
  r := public.emergency_card(k);
  if not r -> 'conditions' @> '[{"name": "QA Asthma", "instruction": "Two puffs"}]' then raise exception 'FAIL 1: card %', r; end if;
  ok := false; begin r := public.medical_record(k); exception when others then ok := true; end; if not ok then raise exception 'FAIL 2: principal read the full record'; end if;
  ok := false; begin r := public.emergency_card(k2); exception when others then ok := true; end; if not ok then raise exception 'FAIL 3: a child of another institution'; end if;
  reset role;
  if not exists (select 1 from audit.access_event where actor_id = (u ->> 'p')::uuid and kind = 'view' and entity = 'emergency_card') then raise exception 'FAIL 4: opening not logged'; end if;

  -- the class teacher still can; the office and a plain teacher still cannot
  perform pg_temp.as_user((u ->> 'ct')::uuid); set local role authenticated; r := public.emergency_card(k); reset role;
  for x in select * from (values ('o'), ('t')) v(c) loop
    perform pg_temp.as_user((u ->> x.c)::uuid); set local role authenticated;
    ok := false; begin r := public.emergency_card(k); exception when others then ok := true; end; if not ok then raise exception 'FAIL 5: % opened the card', x.c; end if;
    reset role;
  end loop;

  raise notice '1171: OK';
end $$;
rollback;
