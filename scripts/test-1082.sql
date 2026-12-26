-- Self-test for 1082 (degree certificates). Rolled back.
begin;
do $$
declare u record; o uuid; cv bigint; st bigint[]; r jsonb; d record; n int; pr bigint; tried int := 0;
begin
  for u in select distinct m.user_id, s.school_id from public.person_membership m join public.staff s on s.id = m.staff_id
            where m.user_id is not null and public.is_higher_ed(s.school_id) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() is distinct from u.school_id or not coalesce(app.grad_admin(), false) or not coalesce(app.not_device(), false) then continue; end if;
    select p.id into pr from public.programme p where p.school_id = u.school_id and not coalesce(app.university_runs_exams(u.school_id, p.id), false) order by p.id limit 1;
    select array_agg(q.id) into st from (select s.id from public.student s where s.school_id = u.school_id and s.status = 'active'
      and not exists (select 1 from acad.convocation_entry e where e.student_id = s.id) order by s.id limit 3) q;
    exit when pr is not null and cardinality(st) = 3;
  end loop;
  if pr is null or cardinality(st) is distinct from 3 then raise exception 'SKIP: no college to test with'; end if;
  insert into acad.convocation (school_id, title, held_on, status) values (u.school_id, 'Self-test 1082', current_date, 'final') returning id into cv;
  begin r := public.issue_degree_certificates(cv); raise exception 'FAIL: issued before the convocation was held';
  exception when others then if sqlerrm not like 'Mark the students%' then raise; end if; end;
  insert into acad.convocation_entry (school_id, convocation_id, student_id, programme_id, degree_title, division, cgpa, credits, first_attempt, attendance, graduated_at)
    values (u.school_id, cv, st[1], pr, 'Bachelor of Testing', 'First', 8, 100, true, 'in_person', now()), (u.school_id, cv, st[2], pr, 'Diploma in Testing', 'Second', 6, 100, true, 'in_person', now()),
           (u.school_id, cv, st[3], pr, 'Bachelor of Testing', 'First', 8, 100, true, 'in_person', null);
  update acad.convocation set status = 'done', graduated_at = now() where id = cv;
  r := public.issue_degree_certificates(cv);
  if (r->>'issued')::int <> 2 then raise exception 'FAIL: expected 2, got %', r; end if;
  if (public.issue_degree_certificates(cv)->>'issued')::int <> 0 then raise exception 'FAIL: issued twice'; end if;
  if (select count(distinct x.number) from public.degree_certificates(cv) x) <> 2 or not exists (select 1 from public.degree_certificates(cv) x where x.kind = 'diploma') then raise exception 'FAIL: numbers or kinds'; end if;
  select * into d from public.degree_certificates(cv) x where x.student_id = st[1];
  if not (select valid from public.verify_degree(d.verify_token)) then raise exception 'FAIL: a good certificate does not check'; end if;
  if exists (select 1 from public.verify_degree('x')) then raise exception 'FAIL: a wrong code checks'; end if;
  if public.degree_duplicate(d.id, 'Lost in a flood') <> 1 or public.degree_duplicate(d.id, 'Lost again') <> 2 then raise exception 'FAIL: duplicate numbers'; end if;
  begin n := public.degree_duplicate(d.id, ' '); raise exception 'FAIL: duplicate without a reason';
  exception when others then if sqlerrm not like 'Give the reason%' then raise; end if; end;
  -- a teacher, a student and another institution are refused
  for o in (select m.user_id from public.person_membership m where m.user_id is not null and m.student_id is not null limit 1)
    union all (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> u.school_id limit 3)
    union all (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id join public.teacher_allotment ta on ta.staff_id = s.id where m.user_id is not null and s.school_id = u.school_id limit 1) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() = u.school_id and coalesce(app.grad_admin(), false) then continue; end if;
    begin n := public.degree_duplicate(d.id, 'Not allowed'); raise exception 'FAIL: an outsider made a duplicate';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin r := public.issue_degree_certificates(cv); raise exception 'FAIL: an outsider issued';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    tried := tried + 1;
  end loop;
  if tried < 2 then raise exception 'FAIL: only % outsiders tried', tried; end if;
  update acad.convocation_entry set revoked_at = now(), revoke_reason = 'x', revoke_order = 'y' where student_id = st[1] and convocation_id = cv;
  if (select valid from public.verify_degree(d.verify_token)) then raise exception 'FAIL: a revoked degree still checks'; end if;
  delete from acad.convocation_entry where student_id = st[2] and convocation_id = cv;
  if exists (select 1 from acad.degree_certificate c, public.verify_degree(c.verify_token) v where c.student_id = st[2] and v.valid) then raise exception 'FAIL: an undone graduation still checks'; end if;
  raise notice 'test-1082 OK: % outsiders refused', tried;
end $$;
rollback;
