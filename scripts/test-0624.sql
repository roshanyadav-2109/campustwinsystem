-- Self-test for 0624 (provisional admission; register numbers across a university's campuses). Rolled back.
do $$
declare v_office uuid; s1 bigint; a bigint; b bigint; v_ok boolean := false; n int;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select p.id into v_office from public.profile p join public.staff st on st.id = p.staff_id where st.school_id = 1 and st.role = 'office' and st.left_on is null limit 1;
  select id into s1 from public.student where school_id = 1 and status = 'active' order by id limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_office, 'role', 'authenticated')::text, true);
  begin perform public.set_provisional(s1, v_today - 1, 'marksheet'); exception when others then v_ok := sqlerrm like 'Give the date%'; end;
  if not v_ok then raise exception 'FAIL past date allowed'; end if;
  perform public.set_provisional(s1, v_today + 30, 'Class 12 marksheet');
  select count(*) into n from public.provisional_students() where student_id = s1 and not overdue;
  if n <> 1 then raise exception 'FAIL provisional list'; end if;
  perform public.confirm_admission(s1);
  if (select provisional_until from public.student where id = s1) is not null then raise exception 'FAIL confirm'; end if;
  perform set_config('request.jwt.claims', '', true);
  -- two campuses of Westbridge: the same register number is refused
  select s.id into a from public.student s join public.school sc on sc.id = s.school_id where sc.university_id is not null and s.status = 'active' order by s.id limit 1;
  select s.id into b from public.student s join public.school sc on sc.id = s.school_id
   where sc.university_id = (select university_id from public.school where id = (select school_id from public.student where id = a))
     and s.school_id <> (select school_id from public.student where id = a) and s.status = 'active' order by s.id limit 1;
  if a is null or b is null then raise exception 'FAIL setup campuses'; end if;
  update public.student set university_reg_no = 'QA0624REG' where id = a;
  v_ok := false;
  begin update public.student set university_reg_no = 'QA0624REG' where id = b; exception when others then v_ok := sqlerrm like 'Register number%'; end;
  if not v_ok then raise exception 'FAIL duplicate register number across campuses'; end if;
  raise notice 'test-0624 OK';
end $$;
