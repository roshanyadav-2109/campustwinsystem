-- Self-test for 0698 on Meridian (11, college) and Greenfield (8, school): per-paper debar on the hall ticket. Rolled back; raises on failure.
insert into core.official_domain (account_id, domain) select distinct core.account_of_school(x), 'example.com' from unnest(array[8, 11, 14]) x where core.account_of_school(x) is not null on conflict do nothing;  -- fixture: the official-email rule (0988)
do $$
declare of uuid := gen_random_uuid(); v_staff bigint; v_sem public.semester; v_sec bigint; v_cls bigint; k bigint; a bigint; b bigint; v_type bigint; v_sess bigint;
  r record; d date := (now() at time zone 'Asia/Kolkata')::date; v_tok text; v_aname text;
begin
  insert into auth.users (id, email, aud, role) values (of, 'qa-0698-office@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 0698', 'qa-0698-office@example.com', 'office') returning id into v_staff;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (of, 'staff', 'QA 0698', 11, v_staff);
  insert into public.staff_position (school_id, staff_id, title_id) select 11, v_staff, id from public.position_title where school_id = 11 and access_type = 'exams_head' and scope_level in ('campus', 'university') limit 1;
  select * into v_sem from public.semester where school_id = 11 and is_current;
  update public.semester set starts_on = least(starts_on, d - 20), ends_on = greatest(ends_on, d) where id = v_sem.id;
  select * into v_sem from public.semester where id = v_sem.id;
  -- a student registered for at least two courses of the class, and the two subjects
  select x.student_id, x.section_id, x.class_id, x.s[1], x.s[2] into k, v_sec, v_cls, a, b from (
    select r2.student_id, e.section_id, sec.class_id, array_agg(distinct sb.id) s
    from acad.course_registration r2 join public.student_enrollment e on e.student_id = r2.student_id and e.status = 'active' and e.academic_year_id = v_sem.academic_year_id
    join public.section sec on sec.id = e.section_id
    join acad.programme_course pc on pc.id = r2.programme_course_id join public.subject sb on sb.course_id = pc.course_id
    join public.class_subject cs on cs.class_id = sec.class_id and cs.subject_id = sb.id
    where r2.semester_id = v_sem.id and r2.status not in ('dropped', 'withdrawn') and r2.school_id = 11
    group by r2.student_id, e.section_id, sec.class_id having count(distinct sb.id) >= 2 limit 1) x;
  if k is null then raise exception 'FAIL no student with two courses to test with'; end if;
  select name into v_aname from public.subject where id = a;
  select id into v_type from exam.assessment_type where school_id = 11 and code = 'annual';
  -- attendance: all present, then absent in every lecture of course a (b stays fine)
  update acad.attendance_record set status = 'present' where student_id = k and period is not null and on_date between v_sem.starts_on and v_sem.ends_on;
  delete from acad.attendance_condonation where student_id = k and semester_id = v_sem.id;
  insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status)
  select 11, k, v_sec, v_sem.academic_year_id, v_sem.starts_on + 2, g, case when g <= 4 then a else b end, (case when g <= 4 then 'absent' else 'present' end)::public.attendance_status from generate_series(1, 8) g
  on conflict (student_id, on_date, period) do update set status = excluded.status, subject_id = excluded.subject_id;
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind)
  values (11, v_sem.academic_year_id, 'QA 0698 exam', case when v_sem.kind = 'odd' then 1 else 2 end, v_type, 'regular') returning id into v_sess;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks)
  values (11, v_sess, v_cls, a, d + 20, '10:00', '13:00', 100), (11, v_sess, v_cls, b, d + 21, '10:00', '13:00', 100);
  if public.attendance_shortage(k, v_sem.id) is null then raise exception 'FAIL the student is not short'; end if;
  if exists (select 1 from app.short_items(v_sem.id, array[k]) where subject_id = b) then raise exception 'FAIL course b is short too'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', of, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- 1. short in ONE paper, rule withhold: the card prints, paper a barred with its reason, paper b not
  perform public.set_shortage_rule(v_sess, 'withhold');
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  if r.withheld then raise exception 'FAIL one paper short: card withheld (%)', r.reason; end if;
  if r.verify_token is null then raise exception 'FAIL no token'; end if;
  if jsonb_array_length(r.barred) <> 1 or (r.barred -> 0 ->> 'subject_id')::bigint <> a then raise exception 'FAIL barred list %', r.barred; end if;
  if (r.barred -> 0 ->> 'reason') not like '%: debarred, attendance %' then raise exception 'FAIL reason text %', r.barred -> 0 ->> 'reason'; end if;
  if not (b = any(r.subject_ids)) then raise exception 'FAIL paper b missing from the card'; end if;
  v_tok := r.verify_token;
  -- the exam department's list shows which paper and why
  if not exists (select 1 from public.exam_short_list(v_sess) l where l.student_id = k and l.whole is false and l.barred like '%debarred%') then raise exception 'FAIL short list'; end if;
  reset role;
  -- the door check shows the barred paper (name only)
  set local role anon;
  select * into r from public.verify_admit_card(v_tok);
  reset role;
  if r.debarred is null or cardinality(r.debarred) <> 1 or r.debarred[1] <> v_aname then raise exception 'FAIL door check %', r.debarred; end if;
  -- seating: no seat for the barred paper, a seat for the other
  if exists (select 1 from public.slot_candidates(v_sess, d + 20, '10:00') where student_id = k) then raise exception 'FAIL seated for the barred paper'; end if;
  if not exists (select 1 from public.slot_candidates(v_sess, d + 21, '10:00') where student_id = k) then raise exception 'FAIL not seated for the other paper'; end if;

  -- 2. a condoned course: nothing barred
  insert into acad.attendance_condonation (school_id, semester_id, student_id, subject_id, reason) values (11, v_sem.id, k, a, 'QA medical');
  set local role authenticated;
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  if r.withheld or r.barred is not null then raise exception 'FAIL condoned: % %', r.withheld, r.barred; end if;
  reset role;
  delete from acad.attendance_condonation where student_id = k and semester_id = v_sem.id;

  -- 3. short in ALL papers: the whole card is withheld
  update acad.attendance_record set status = 'absent' where student_id = k and period is not null and on_date between v_sem.starts_on and v_sem.ends_on;
  set local role authenticated;
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  if not r.withheld or r.reason not like 'Attendance short in%' or r.verify_token is not null or r.barred is not null then raise exception 'FAIL all short: %', r; end if;
  perform public.set_shortage_rule(v_sess, 'withhold');
  reset role;
  if exists (select 1 from public.slot_candidates(v_sess, d + 21, '10:00') where student_id = k) then raise exception 'FAIL seated when every paper is barred'; end if;

  -- 4. the allow rule prints everything as before
  set local role authenticated;
  perform public.set_shortage_rule(v_sess, 'allow');
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  if r.withheld or r.barred is not null then raise exception 'FAIL allow rule: % %', r.withheld, r.barred; end if;
  -- 5. the approve rule: whole card held (even for one short paper) until the exam department allows the student
  perform public.set_shortage_rule(v_sess, 'approve');
  reset role;
  update acad.attendance_record set status = 'present' where student_id = k and period is not null and on_date between v_sem.starts_on and v_sem.ends_on and subject_id = b;
  set local role authenticated;
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  if not r.withheld or r.reason not like '%can allow it%' then raise exception 'FAIL approve before allowing: %', r; end if;
  perform public.allow_short_student(v_sess, k, 'QA allowed');
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  if r.withheld or r.barred is not null then raise exception 'FAIL allowed student: % %', r.withheld, r.barred; end if;
  perform public.revoke_short_student(v_sess, k);

  -- 6. one paper short again (withhold) but an overdue fee: the whole card is withheld for the fee
  perform public.set_shortage_rule(v_sess, 'withhold');
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  if r.withheld or r.barred is null then raise exception 'FAIL expected a printable card with one barred paper before the fee hold: %', r; end if;
  reset role;
  update exam.exam_session set withhold_fee_dues = true where id = v_sess;
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values (11, k, v_sem.academic_year_id, 'QA overdue', 1000, 0, d - 5, 'due');
  set local role authenticated;
  select * into r from public.prepare_admit_cards(v_sess, v_sec, k);
  reset role;
  if not r.withheld or r.verify_token is not null or r.reason not like 'Fees overdue%' then raise exception 'FAIL fee hold: %', r; end if;

  -- 7. a school (Greenfield, 8): nothing changes, no barred papers
  declare so uuid := gen_random_uuid(); v_st bigint; v_sy bigint; v_sx bigint; v_sc bigint; v_sk bigint; v_sj bigint; v_ty bigint; v_se bigint;
  begin
    insert into auth.users (id, email, aud, role) values (so, 'qa-0698-school@example.com', 'authenticated', 'authenticated');
    insert into public.staff (school_id, full_name, email, role) values (8, 'QA 0698 school', 'qa-0698-school@example.com', 'office') returning id into v_st;
    insert into public.profile (id, role, full_name, school_id, staff_id) values (so, 'staff', 'QA 0698 school', 8, v_st);
    select id into v_sy from public.academic_year where school_id = 8 and is_current;
    select e.student_id, e.section_id, sec.class_id into v_sk, v_sx, v_sc from public.student_enrollment e join public.section sec on sec.id = e.section_id
      where e.school_id = 8 and e.academic_year_id = v_sy and e.status = 'active' limit 1;
    select subject_id into v_sj from public.class_subject where class_id = v_sc limit 1;
    select id into v_ty from exam.assessment_type where school_id = 8 and code = 'annual';
    insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind) values (8, v_sy, 'QA 0698 school exam', 1, v_ty, 'regular') returning id into v_se;
    insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks) values (8, v_se, v_sc, v_sj, d + 20, '10:00', '13:00', 100);
    perform set_config('request.jwt.claims', json_build_object('sub', so, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select * into r from public.prepare_admit_cards(v_se, v_sx, v_sk);
    reset role;
    if r.withheld or r.barred is not null or r.verify_token is null then raise exception 'FAIL school changed: %', r; end if;
  end;
  raise notice 'test-0698 OK';
end $$;
