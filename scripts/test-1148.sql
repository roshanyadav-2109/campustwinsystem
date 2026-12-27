-- Self-test for 1148 (clubs: adding students directly, opening a closed club again). Rolled back. Once in a school, once in a college.
begin;
create function pg_temp.act(u uuid) returns void language plpgsql as $f$ begin
  perform set_config('app.m_staff', '', true); perform set_config('app.m_mem', '', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $f$;
-- the statement must be refused
create function pg_temp.no(what text, q text) returns void language plpgsql as $f$ begin
  begin execute q; raise exception 'FAIL: %', what; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end; end $f$;
do $$
declare v_he boolean; t record; o record; v_adm uuid; v_school bigint; v_t1 uuid; v_t2 uuid; t1 bigint; t2 bigint; s1 uuid; s2 uuid; i1 bigint; i2 bigint; v_par uuid;
  v_year bigint; y public.academic_year; cl bigint; j jsonb; other bigint; d date; runs int := 0; tried int;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  foreach v_he in array array[false, true] loop
    v_adm := null; v_t1 := null; v_t2 := null; s1 := null; s2 := null; v_par := null;
    for t in select distinct m.user_id, s.school_id from public.person_membership m join public.staff s on s.id = m.staff_id
              where m.user_id is not null and public.is_higher_ed(s.school_id) = v_he and s.role in ('principal', 'office') and s.left_on is null loop
      perform pg_temp.act(t.user_id);
      if public.current_school_id() is distinct from t.school_id or not app._club_manager() then continue; end if;
      v_year := app.current_year_id(); v_t1 := null; v_t2 := null; s1 := null; s2 := null;
      for o in select m.user_id, m.student_id from public.person_membership m join public.student st on st.id = m.student_id and st.status = 'active'
                 join public.student_enrollment e on e.student_id = st.id and e.academic_year_id = v_year and e.status = 'active'
                where m.user_id is not null and m.role = 'student' and m.school_id = t.school_id
                order by exists (select 1 from public.guardian_student g join public.person_membership gm on gm.guardian_id = g.guardian_id and gm.user_id is not null and gm.role = 'guardian' where g.student_id = m.student_id) desc, m.id limit 30 loop
        perform pg_temp.act(o.user_id);
        if app._club_me() is distinct from o.student_id then continue; end if;
        if s1 is null then s1 := o.user_id; i1 := o.student_id; elsif o.student_id <> i1 then s2 := o.user_id; i2 := o.student_id; exit; end if;
      end loop;
      for o in select m.user_id, s.id from public.person_membership m join public.staff s on s.id = m.staff_id
                where m.user_id is not null and s.school_id = t.school_id and s.left_on is null and s.role in ('subject_teacher', 'class_teacher') order by s.id limit 40 loop
        perform pg_temp.act(o.user_id);
        if app._club_staff() is distinct from o.id or app._club_all() or public.current_school_id() <> t.school_id then continue; end if;
        if v_t1 is null then v_t1 := o.user_id; t1 := o.id; elsif o.id <> t1 then v_t2 := o.user_id; t2 := o.id; exit; end if;
      end loop;
      if s2 is not null and v_t2 is not null then v_adm := t.user_id; v_school := t.school_id; exit; end if;
    end loop;
    if v_adm is null then raise notice 'no % to test with', case when v_he then 'college' else 'school' end; continue; end if;
    runs := runs + 1;
    select * into y from public.academic_year where id = v_year;
    d := least(greatest(v_today, y.start_date), y.end_date);
    select gm.user_id into v_par from public.guardian_student g join public.person_membership gm on gm.guardian_id = g.guardian_id and gm.role = 'guardian' and gm.user_id is not null and gm.school_id = v_school where g.student_id = i1 limit 1;

    perform pg_temp.act(v_adm); cl := public.club_add('Self-test chess', null, array[t1]);
    perform pg_temp.act(v_t1); perform public.club_save(cl, 'Self-test chess', null, null, true, 1, null, null, null);
    select id into other from public.student where school_id <> v_school and status = 'active' limit 1;

    -- who may not add or look
    perform pg_temp.act(v_t2); perform pg_temp.no('another teacher added', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, i1));
    perform pg_temp.no('another teacher listed students', format('select public.club_students(%s)', cl));
    perform pg_temp.act(s1); perform pg_temp.no('a student added', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, i1));
    perform pg_temp.no('a student listed students', format('select public.club_students(%s)', cl));
    if v_par is not null then perform pg_temp.act(v_par); perform pg_temp.no('a parent added', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, i1)); end if;
    tried := 0;
    for o in select m.user_id from public.person_membership m where m.user_id is not null and m.school_id <> v_school and not exists (select 1 from public.person_membership z where z.user_id = m.user_id and z.school_id = v_school)
              order by (m.role = 'staff') desc, m.id limit 12 loop
      perform pg_temp.act(o.user_id);
      perform pg_temp.no('an outsider added', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, i1));
      perform pg_temp.no('an outsider listed students', format('select public.club_students(%s)', cl));
      perform pg_temp.no('an outsider opened it again', format('select public.club_reopen(%s)', cl));
      tried := tried + 1;
    end loop;
    if tried < 2 then raise exception 'FAIL: only % outsiders', tried; end if;

    -- the list: name and class only, this institution only
    perform pg_temp.act(v_t1); j := public.club_students(cl, null, null, (select full_name from public.student where id = i1));
    if not j -> 'students' @> jsonb_build_array(jsonb_build_object('id', i1)) or (j ->> 'free')::int <> 1 then raise exception 'FAIL: the list %', j; end if;
    if (select array_agg(k order by k) from jsonb_object_keys(j -> 'students' -> 0) k) <> array['cls', 'id', 'name'] then raise exception 'FAIL: more than name and class'; end if;
    if exists (select 1 from jsonb_array_elements(public.club_students(cl) -> 'students') x join public.student s on s.id = (x ->> 'id')::bigint where s.school_id <> v_school) then raise exception 'FAIL: another institution in the list'; end if;

    perform pg_temp.no('another institution''s student added', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, other));
    perform pg_temp.no('over the seats', format('select public.club_add_members(%s, array[%s, %s]::bigint[])', cl, i1, i2));
    -- a student already asking becomes a member; one already in is passed over
    perform pg_temp.act(s1); perform public.club_ask(cl);
    perform pg_temp.act(v_t1);
    if public.club_add_members(cl, array[i1, i1]) <> 1 then raise exception 'FAIL: not added'; end if;
    if public.club_add_members(cl, array[i1]) <> 0 then raise exception 'FAIL: added twice'; end if;
    if not exists (select 1 from acad.club_member m join acad.portfolio_item p on p.id = m.portfolio_item_id where m.club_id = cl and m.student_id = i1 and m.state = 'member') then raise exception 'FAIL: no member or portfolio'; end if;
    if not exists (select 1 from comms.notification where school_id = v_school and student_id = i1 and event_key = 'club' and title = 'Added to Self-test chess') then raise exception 'FAIL: not told'; end if;
    perform pg_temp.no('over the seats one at a time', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, i2));
    -- "who may join" holds for adding too
    perform public.club_save(cl, 'Self-test chess', null, null, false, 10, array(select k.id from public.class k where k.school_id = v_school and not exists
        (select 1 from public.student_enrollment e join public.section sec on sec.id = e.section_id where e.student_id = i2 and e.academic_year_id = v_year and sec.class_id = k.id) limit 1), null, null);
    perform pg_temp.no('added outside who may join', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, i2));
    perform public.club_save(cl, 'Self-test chess', null, null, false, 10, null, null, null);
    -- the office adds too; joining being closed does not stop it
    perform pg_temp.act(v_adm); if public.club_add_members(cl, array[i2]) <> 1 then raise exception 'FAIL: the office'; end if;
    -- leaving still works
    perform pg_temp.act(s2); perform public.club_leave(cl);
    if not exists (select 1 from acad.club_member where club_id = cl and student_id = i2 and state = 'left') then raise exception 'FAIL: leave'; end if;

    -- closing and opening again keeps the record
    perform pg_temp.act(v_adm); perform public.club_close(cl);
    perform pg_temp.no('added to a closed club', format('select public.club_add_members(%s, array[%s]::bigint[])', cl, i2));
    perform pg_temp.act(v_t1); perform pg_temp.no('a teacher opened it again', format('select public.club_reopen(%s)', cl));
    perform pg_temp.act(s1); perform pg_temp.no('a student opened it again', format('select public.club_reopen(%s)', cl));
    perform pg_temp.act(v_adm); perform public.club_add('Self-test chess', null, array[t1]);
    perform pg_temp.no('two open clubs of one name', format('select public.club_reopen(%s)', cl));
    update acad.club set name = 'Self-test chess two' where school_id = v_school and name = 'Self-test chess' and closed_at is null;
    perform public.club_reopen(cl);
    j := public.club_open(cl);
    if (j ->> 'closed')::boolean or (j ->> 'join_open')::boolean or (j ->> 'members_count')::int <> 1 then raise exception 'FAIL: opened again %', j; end if;
    raise notice '%: % outsiders refused', case when v_he then 'college' else 'school' end, tried;
  end loop;
  if runs = 0 then raise exception 'SKIP: nobody to test with'; end if;
  if has_function_privilege('anon', 'public.club_add_members(bigint,bigint[])', 'execute') or has_function_privilege('anon', 'public.club_students(bigint,bigint,bigint,text)', 'execute')
     or has_function_privilege('anon', 'public.club_reopen(bigint)', 'execute') then raise exception 'FAIL: rights'; end if;
  raise notice 'test-1148 OK';
end $$;
rollback;
