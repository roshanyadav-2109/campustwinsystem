-- Self-test for 1160 (ids beside names, for the photos). Rolled back. Any failure raises 'FAIL ...'.
-- Runs every changed function as the accounts already in the database, and checks that each name it gives has its id.
begin;
do $$
declare u record; x record; r jsonb; ran jsonb := '{}'; keyed jsonb := '{}'; q text; f text; n int;
  -- function name, how to call it ($1 = an id from the second query), ids to try, jsonpath of the objects, the key each must carry
  checks constant text[][] := array[
    ['club_list', 'select public.club_list()', 'select 0', '$.clubs[*]', 'teacher_ids'],
    ['club_open', 'select public.club_open($1)', 'select id from acad.club order by id limit 30', '$.members[*]', 'student_id'],
    ['event_sign_ups', 'select public.event_sign_ups()', 'select 0', '$.*', 'organiser_staff'],
    ['event_report', 'select public.event_report($1)', 'select event_id from acad.event_sign_up order by event_id desc limit 20', '$', 'organiser_id'],
    ['private_notices', 'select public.private_notices()', 'select 0', '$[*]', 'student_id'],
    ['project_home', 'select public.project_home()', 'select 0', '$.offerings[*]', 'coordinator_id'],
    ['project_group_get', 'select public.project_group_get($1)', 'select id from acad.project_group order by id limit 30', '$.files[*]', 'by_staff'],
    ['announcement_comments', 'select public.announcement_comments($1)', 'select distinct announcement_id from comms.announcement_comment limit 20', '$[*]', 'staff_id'],
    ['cert_home', 'select public.cert_home()', 'select 0', '$.requests[*]', 'student_id'],
    ['marks_for_approval', 'select public.marks_for_approval()', 'select 0', '$[*]', 'by_id'],
    ['he_department_detail', 'select public.he_department_detail()', 'select 0', '$.teaching[*]', 'teacher_id'],
    ['he_warden_summary', 'select public.he_warden_summary()', 'select 0', '$[*].late[*]', 'student_id'],
    ['my_semester_registration', 'select public.my_semester_registration((select student_id from acad.semester_registration where id = $1), (select semester_id from acad.semester_registration where id = $1))', 'select id from acad.semester_registration order by (approved_by is null), id limit 10', '$', 'approved_by_id'],
    ['research_list', 'select jsonb_agg(v) from public.research_list(false) v', 'select 0', '$[*]', 'entered_id'],
    ['thread_view', 'select public.thread_view($1)', 'select id from acad.course_thread order by id desc limit 20', '$', 'author_staff']];
  i int; s record; c bigint; e bigint; t bigint; a record;
begin
  -- sample rows where a new database has none, so those functions are run too (all rolled back)
  for s in select distinct on (p.school_id) p.school_id, st.id as staff, pu.id as student, app_year.id as year
             from public.profile p join public.staff st on st.school_id = p.school_id and st.left_on is null
             join public.student pu on pu.school_id = p.school_id
             join public.academic_year app_year on app_year.school_id = p.school_id order by p.school_id, st.id, pu.id, app_year.start_date desc limit 6 loop
    insert into acad.club (school_id, name) values (s.school_id, 'Sample club 1160') returning id into c;
    insert into acad.club_teacher (club_id, staff_id, school_id) values (c, s.staff, s.school_id);
    insert into acad.club_member (school_id, club_id, student_id, academic_year_id, state) values (s.school_id, c, s.student, s.year, 'member');
    insert into acad.club_post (school_id, club_id, body) values (s.school_id, c, 'Sample post');
    insert into public.event (school_id, title, start_date) values (s.school_id, 'Sample event 1160', current_date) returning id into e;
    insert into acad.event_sign_up (event_id, school_id, organiser_id) values (e, s.school_id, s.staff);
  end loop;
  for a in select distinct on (school_id) id, school_id from comms.announcement order by school_id, id desc loop
    insert into comms.announcement_comment (announcement_id, school_id, user_id, author_name, author_role, body)
      select a.id, a.school_id, p.id, 'Sample', p.role, 'Sample comment' from public.profile p where p.school_id = a.school_id limit 1;
  end loop;
  for s in select distinct on (co.school_id) co.school_id, co.id as course, se.id as sem, st.id as staff, (select pr.id from public.profile pr where pr.school_id = co.school_id order by pr.created_at limit 1) as who
             from acad.course co join public.semester se on se.school_id = co.school_id and se.is_current
             join public.staff st on st.school_id = co.school_id order by co.school_id, co.id, st.id loop
    begin
      insert into acad.course_thread (school_id, semester_id, course_id, title, body, author_staff, author_uid) values (s.school_id, s.sem, s.course, 'Sample thread', 'Sample body', s.staff, s.who) returning id into t;
      insert into acad.course_reply (school_id, thread_id, body, author_staff, author_uid) values (s.school_id, t, 'Sample reply', s.staff, s.who);
    exception when others then raise notice 'no sample thread: %', sqlerrm;
    end;
  end loop;
  for i in 1 .. array_length(checks, 1) loop
    f := checks[i][1];
    if not exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'public' and p.proname = f and p.prosecdef and p.proconfig::text like '%search_path=%') then
      raise exception 'FAIL: % lost security definer or its search_path', f; end if;
    for u in select distinct on (school_id, role) id from public.profile order by school_id, role, created_at loop
      perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      for x in execute checks[i][3] loop
        exit when coalesce((keyed ->> f)::int, 0) > 0;
        begin
          execute checks[i][2] into r using (to_jsonb(x) -> (select k from jsonb_object_keys(to_jsonb(x)) k limit 1))::bigint;
        exception when raise_exception or insufficient_privilege then continue;
        end;
        ran := jsonb_set(ran, array[f], to_jsonb(coalesce((ran ->> f)::int, 0) + 1));
        select count(*) into n from jsonb_path_query(coalesce(r, '{}'), checks[i][4]::jsonpath) o where jsonb_typeof(o) = 'object';
        if n > 0 then
          if exists (select 1 from jsonb_path_query(r, checks[i][4]::jsonpath) o where jsonb_typeof(o) = 'object' and not o ? checks[i][5]) then
            raise exception 'FAIL: % gives a row without %', f, checks[i][5]; end if;
          keyed := jsonb_set(keyed, array[f], to_jsonb(n));
        end if;
      end loop;
      exit when coalesce((keyed ->> f)::int, 0) > 0;
    end loop;
  end loop;
  raise notice 'ran: %', ran;
  raise notice 'rows checked: %', keyed;
  raise notice 'OK 1160';
end $$;
rollback;
