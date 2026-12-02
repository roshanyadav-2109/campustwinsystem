-- Self-test for 0621 (admission conditions). Rolled-back dry run on Demo School snm (id 1); raises on failure.
do $$
declare v_office uuid; v_next bigint; v_class bigint; v_sec bigint; v_osec bigint; e1 bigint; e2 bigint; e3 bigint; ew bigint; j jsonb; v_ok boolean; s1 bigint; n int;
begin
  select p.id into v_office from public.profile p join public.staff st on st.id = p.staff_id where st.school_id = 1 and st.role = 'office' and st.left_on is null limit 1;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (1, 'QA-2026-27', '2026-04-01', '2027-03-31', false) returning id into v_next;
  select c.id, s.id into v_class, v_sec from public.class c join public.section s on s.class_id = c.id where c.school_id = 1 order by c.level, s.id limit 1;
  select s.id into v_osec from public.section s join public.class c on c.id = s.class_id where c.school_id = 1 and c.id <> v_class limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  -- admission year
  perform public.set_admission_year(v_next);
  if public.admission_year() <> v_next then raise exception 'FAIL admission year'; end if;
  insert into public.admission_enquiry (school_id, child_name, date_of_birth, class_id, guardian_name, phone, academic_year_id, status)
  values (1, 'Qa Zeta Child', '2020-05-05', v_class, 'Qa Parent', '9876500001', v_next, 'applied') returning id into e1;
  -- status by hand cannot admit
  v_ok := false; begin update public.admission_enquiry set status = 'admitted' where id = e1; exception when others then v_ok := sqlerrm like 'Use Admit%'; end;
  if not v_ok then raise exception 'FAIL admitted by hand'; end if;
  v_ok := false; begin perform public.admit_enquiry(e1, v_osec, 'QA-0621-1'); exception when others then v_ok := sqlerrm like 'Choose a section%'; end;
  if not v_ok then raise exception 'FAIL wrong class section accepted'; end if;
  j := public.admit_enquiry(e1, v_sec, 'QA-0621-1', 7);
  s1 := (j ->> 'student_id')::bigint;
  if (select status || '/' || student_id from public.admission_enquiry where id = e1) <> 'admitted/' || s1 then raise exception 'FAIL enquiry not linked'; end if;
  if not exists (select 1 from public.student_enrollment where student_id = s1 and academic_year_id = v_next and section_id = v_sec and roll_no = 7 and status = 'active') then raise exception 'FAIL class place not in the admission year'; end if;
  if not exists (select 1 from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id where gs.student_id = s1 and g.phone = '9876500001' and gs.is_primary) then raise exception 'FAIL parent'; end if;
  if not exists (select 1 from public.student_profile where student_id = s1 and admitted_class is not null) then raise exception 'FAIL profile'; end if;
  v_ok := false; begin perform public.admit_enquiry(e1, v_sec, 'QA-0621-9'); exception when others then v_ok := sqlerrm like '%already been admitted%'; end;
  if not v_ok then raise exception 'FAIL admitted twice'; end if;
  v_ok := false; begin update public.admission_enquiry set status = 'contacted' where id = e1; exception when others then v_ok := sqlerrm like '%already admitted%'; end;
  if not v_ok then raise exception 'FAIL admitted enquiry moved by hand'; end if;
  -- the same child again: duplicate, and admission number case clash
  insert into public.admission_enquiry (school_id, child_name, date_of_birth, class_id, guardian_name, phone, academic_year_id, status)
  values (1, 'QA ZETA CHILD', '2020-05-05', v_class, 'Qa Parent', '9876500002', v_next, 'applied') returning id into e2;
  select count(*) into n from public.admission_duplicates(e2);
  if n < 2 then raise exception 'FAIL duplicates not found (%)', n; end if;
  v_ok := false; begin perform public.admit_enquiry(e2, v_sec, 'QA-0621-2'); exception when others then v_ok := sqlerrm like 'DUPLICATE%'; end;
  if not v_ok then raise exception 'FAIL duplicate admitted'; end if;
  v_ok := false; begin perform public.admit_enquiry(e2, v_sec, 'qa-0621-1', null, true); exception when others then v_ok := sqlerrm like '%already used%'; end;
  if not v_ok then raise exception 'FAIL admission number case clash'; end if;
  -- seats full: admit refused; cancellation frees the seat and offers it to the waiting list
  insert into public.admission_seat (school_id, academic_year_id, class_id, seats) values (1, v_next, v_class, 1);
  v_ok := false; begin perform public.admit_enquiry(e2, v_sec, 'QA-0621-2', null, true); exception when others then v_ok := sqlerrm like 'All 1 seats%'; end;
  if not v_ok then raise exception 'FAIL seat limit'; end if;
  insert into public.admission_enquiry (school_id, child_name, class_id, guardian_name, phone, academic_year_id, status, waitlisted_at, score)
  values (1, 'Qa Waiting Child', v_class, 'Qa Parent W', '9876500003', v_next, 'waitlisted', now(), 50) returning id into ew;
  perform public.student_leave(s1, 'cancelled', null, 'Family moved', false);
  if (select status || '/' || decision_note from public.admission_enquiry where id = e1) <> 'declined/Admission cancelled' then raise exception 'FAIL enquiry not cancelled'; end if;
  if (select status from public.admission_enquiry where id = ew) <> 'offered' then raise exception 'FAIL waiting list did not move'; end if;
  perform public.student_return(s1, 'Came back');
  if not exists (select 1 from public.student_enrollment where student_id = s1 and academic_year_id = v_next and status = 'active') then raise exception 'FAIL next-year place not reopened'; end if;
  if (select status from public.admission_enquiry where id = e1) <> 'admitted' then raise exception 'FAIL return did not restore the admission'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0621 OK';
end $$;
