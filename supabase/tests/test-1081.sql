-- Self-test for 1081 (assignment marks to the marks register). Rolled back.
begin;
do $$
declare a record; o uuid; hw bigint; aid bigint; r jsonb; st bigint[]; k text; v_type bigint; n int; done int := 0; t smallint;
begin
  for k in select unnest(array['school', 'higher']) loop
    select ta.*, m.user_id as uid, s.school_id as sch into a from public.teacher_allotment ta
      join public.section s on s.id = ta.section_id join public.person_membership m on m.staff_id = ta.staff_id
      join public.academic_year y on y.id = ta.academic_year_id and y.is_current
     where ta.subject_id is not null and m.user_id is not null and public.is_higher_ed(s.school_id) = (k = 'higher')
       and (select count(*) from public.student_enrollment e where e.section_id = ta.section_id and e.academic_year_id = ta.academic_year_id and e.status = 'active') >= 4
       and exists (select 1 from exam.assessment_type x where x.school_id = s.school_id)
       and not exists (select 1 from exam.cia_signoff c where c.section_id = ta.section_id and c.subject_id = ta.subject_id)
     order by ta.id limit 1;
    if a.uid is null then raise notice 'SKIP %', k; continue; end if;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a.uid, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if public.current_school_id() is distinct from a.sch or app.my_staff_id() is distinct from a.staff_id then raise notice 'SKIP % (other active institution)', k; continue; end if;
    select id into v_type from exam.assessment_type where school_id = a.sch order by id limit 1;
    select array_agg(q.student_id) into st from (select e.student_id from public.student_enrollment e where e.section_id = a.section_id and e.academic_year_id = a.academic_year_id and e.status = 'active' order by e.student_id limit 4) q;
    insert into acad.homework (academic_year_id, section_id, subject_id, title, instructions, due_date, max_marks, created_by, school_id)
      values (a.academic_year_id, a.section_id, a.subject_id, 'Self-test 1081', 'x', app.school_today() - 1, 20, a.staff_id, a.sch) returning id into hw;
    begin r := public.homework_send_marks(hw, v_type, 1::smallint); raise exception 'FAIL %: sent with nothing handed in', k;
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    insert into acad.homework_submission (homework_id, student_id, submitted_at, is_late, school_id) values (hw, st[1], now(), false, a.sch), (hw, st[2], now(), false, a.sch);
    update acad.homework_submission set marks = 15, checked_at = now(), checked_by = a.staff_id where homework_id = hw and student_id = st[1];
    begin r := public.homework_send_marks(hw, v_type, 1::smallint); raise exception 'FAIL %: sent with unchecked work', k;
    exception when others then if sqlerrm not like 'Check the remaining%' then raise; end if; end;
    update acad.homework_submission set marks = 20, checked_at = now(), checked_by = a.staff_id where homework_id = hw and student_id = st[2];
    r := public.homework_send_marks(hw, v_type, 1::smallint, 10, null, 'leave'); aid := (r->>'assessment')::bigint;
    if (select marks_obtained from exam.mark where assessment_id = aid and student_id = st[1]) is distinct from 7.5 then raise exception 'FAIL %: not scaled', k; end if;
    if (select count(*) from exam.mark where assessment_id = aid) <> 2 then raise exception 'FAIL %: leave wrote others', k; end if;
    if (select term from exam.assessment where id = aid) is distinct from 1 then raise exception 'FAIL %: no term', k; end if;
    r := public.homework_send_marks(hw, v_type, 1::smallint, 10, null, 'leave');
    if (r->>'changed')::int <> 0 or (r->>'assessment')::bigint <> aid then raise exception 'FAIL %: a second send changed things: %', k, r; end if;
    r := public.homework_send_marks(hw, v_type, 1::smallint, 10, null, 'zero');
    if (select marks_obtained from exam.mark where assessment_id = aid and student_id = st[3]) is distinct from 0 then raise exception 'FAIL %: zero', k; end if;
    r := public.homework_send_marks(hw, v_type, 1::smallint, 10, null, 'absent');
    if not (select is_absent from exam.mark where assessment_id = aid and student_id = st[3]) then raise exception 'FAIL %: absent', k; end if;
    if (public.homework_marks_form(hw)->>'type')::bigint is distinct from v_type then raise exception 'FAIL %: form', k; end if;
    if k = 'higher' then
      t := app.marks_term_on(a.sch, a.academic_year_id, app.school_today());
      if t is null and exists (select 1 from public.semester s where s.school_id = a.sch and s.academic_year_id = a.academic_year_id and s.is_current and s.kind in ('odd','even')) then raise exception 'FAIL: no semester found'; end if;
    end if;
    -- a student, a teacher who does not teach it, and another institution are refused
    n := 0;
    for o in (select m.user_id from public.person_membership m where m.user_id is not null and m.student_id = st[1] limit 1)
      union all (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id = a.sch
                   and not exists (select 1 from public.teacher_allotment x where x.staff_id = m.staff_id and x.section_id = a.section_id) limit 1)
      union all (select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> a.sch limit 1) loop
      perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
      begin r := public.homework_send_marks(hw, v_type, 1::smallint, 10, null, 'zero'); raise exception 'FAIL %: an outsider sent marks', k;
      exception when others then if sqlerrm not like 'Only the teacher%' then raise; end if; end;
      if public.homework_marks_form(hw) is not null then raise exception 'FAIL %: an outsider read the form', k; end if;
      n := n + 1;
    end loop;
    if n < 2 then raise exception 'FAIL %: only % outsiders tried', k, n; end if;
    done := done + 1;
  end loop;
  if done = 0 then raise exception 'SKIP: no teacher to test with'; end if;
  raise notice 'test-1081 OK: % kinds of institution', done;
end $$;
rollback;
