-- 0300: in a college/university with TALK, an office staff member gets no TALK access; a teacher does (when staff are on).
do $$
declare r record; v_school bigint; v_slug text; v_off uuid; v_tea uuid;
begin
  select s.id, s.slug into v_school, v_slug from public.school s
   where exists (select 1 from public.talk_space ts where ts.school_id = s.id or ts.university_id = s.university_id)
     and exists (select 1 from public.person_membership m join public.staff st on st.id = m.staff_id where m.school_id = s.id and m.role = 'staff' and st.role in ('office','support','transport')
                 and not exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id where p.staff_id = st.id and t.access_type in ('head','deputy_head','dean','dept_head','programme_coord','faculty','advisor','student_affairs','exams_head','exams_deputy','accreditation','evaluator','moderator')))
     and exists (select 1 from public.person_membership m join public.staff st on st.id = m.staff_id where m.school_id = s.id and m.role = 'staff' and st.role in ('subject_teacher','class_teacher'))
   limit 1;
  if v_school is null then raise exception 'FAIL: no institution with TALK, office and teacher logins to test'; end if;
  select m.user_id into v_off from public.person_membership m join public.staff st on st.id = m.staff_id
   where m.school_id = v_school and m.role = 'staff' and st.role in ('office','support','transport') and not exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id where p.staff_id = st.id and t.access_type in ('head','deputy_head','dean','dept_head','programme_coord','faculty','advisor','student_affairs','exams_head','exams_deputy','accreditation','evaluator','moderator')) limit 1;
  select m.user_id into v_tea from public.person_membership m join public.staff st on st.id = m.staff_id
   where m.school_id = v_school and m.role = 'staff' and st.role in ('subject_teacher','class_teacher') limit 1;
  perform set_config('request.headers', json_build_object('x-campustwin-school', v_slug)::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method','oauth')))::text, true);
  select * into r from app.talk_me();
  if coalesce(r.can_read, false) or coalesce(r.can_post, false) then raise exception 'FAIL: office staff can use TALK'; end if;
  if r.reason is distinct from 'TALK is for students and academic staff.' then raise exception 'FAIL: office reason %', r.reason; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tea, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method','oauth')))::text, true);
  select * into r from app.talk_me();
  if r.reason = 'TALK is for students and academic staff.' then raise exception 'FAIL: teacher refused as non-academic'; end if;
  raise notice 'test-0300 OK at % (teacher can_read=%)', v_slug, r.can_read;
end $$;
