-- Self-test for 1147 (clubs). Rolled back. Once in a school, once in a college.
begin;
create function pg_temp.act(u uuid) returns void language plpgsql as $f$ begin
  perform set_config('app.m_staff', '', true); perform set_config('app.m_mem', '', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $f$;
-- the statement must be refused
create function pg_temp.no(what text, q text) returns void language plpgsql as $f$ begin
  begin execute q; raise exception 'FAIL: %', what; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end; end $f$;
do $$
declare v_he boolean; t record; o record; v_adm uuid; v_school bigint; v_t1 uuid; v_t2 uuid; t1 bigint; t2 bigint; s1 uuid; s2 uuid; i1 bigint; i2 bigint; v_par uuid; v_out uuid;
  v_year bigint; v_prev bigint; y public.academic_year; cl bigint; cl2 bigint; m1 bigint; m2 bigint; mt bigint; po bigint; ev bigint; pr bigint; j jsonb; item bigint; d date; runs int := 0; tried int; started timestamptz; ms numeric;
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

    -- adding: the office and the head only
    perform pg_temp.act(v_t1); perform pg_temp.no('a teacher added a club', format('select public.club_add(%L, null, array[%s]::bigint[])', 'Self-test robotics', t1));
    perform pg_temp.act(s1); perform pg_temp.no('a student added a club', format('select public.club_add(%L, null, array[%s]::bigint[])', 'Self-test robotics', t1));
    perform pg_temp.act(v_adm); perform pg_temp.no('a club with no teacher', format('select public.club_add(%L, null, %L::bigint[])', 'Self-test robotics', '{}'));
    cl := public.club_add('Self-test robotics', 'We build things', array[t1]);
    perform pg_temp.no('the same name twice', format('select public.club_add(%L, null, array[%s]::bigint[])', 'self-test Robotics', t1));
    perform pg_temp.no('the office changed the page', format('select public.club_save(%s, ''x club'', null, null, true, null, null, null, null)', cl));

    -- another teacher: sees the club and who runs it, nothing about people
    perform pg_temp.act(v_t2); j := public.club_open(cl);
    if j ->> 'as' <> 'staff' or j -> 'members' <> 'null'::jsonb or j -> 'requests' <> 'null'::jsonb or j -> 'meetings' <> 'null'::jsonb or j -> 'posts' <> 'null'::jsonb then raise exception 'FAIL: another teacher sees %', j; end if;
    perform pg_temp.no('another teacher changed it', format('select public.club_save(%s, ''x club'', null, null, true, null, null, null, null)', cl));
    perform pg_temp.no('another teacher planned', format('select public.club_meeting_save(%s, null, %L, null, null, ''x'')', cl, d));
    perform pg_temp.no('another teacher posted', format('select public.club_post_add(%s, ''x'')', cl));
    perform pg_temp.no('another teacher closed', format('select public.club_close(%s)', cl));
    perform pg_temp.no('another teacher named a teacher', format('select public.club_teachers_save(%s, array[%s]::bigint[])', cl, t2));
    perform pg_temp.no('another teacher read the report', format('select public.club_report(%s, %s)', cl, v_year));

    -- joining: closed until the teacher opens it; seats
    perform pg_temp.act(s1); perform pg_temp.no('asked while closed', format('select public.club_ask(%s)', cl));
    perform pg_temp.act(v_t1); perform public.club_save(cl, 'Self-test robotics', 'We build things', 'Fridays 3 pm', true, 1, null, null, null);
    perform pg_temp.act(s1); perform public.club_ask(cl); perform public.club_ask(cl);
    perform pg_temp.act(s2); perform public.club_ask(cl);
    if public.club_open(cl) -> 'members' <> 'null'::jsonb then raise exception 'FAIL: someone waiting sees the members'; end if;
    perform pg_temp.act(v_t1); j := public.club_open(cl);
    if jsonb_array_length(j -> 'requests') <> 2 then raise exception 'FAIL: requests %', j -> 'requests'; end if;
    select id into m1 from acad.club_member where club_id = cl and student_id = i1; select id into m2 from acad.club_member where club_id = cl and student_id = i2;
    perform pg_temp.act(v_t2); perform pg_temp.no('another teacher accepted', format('select public.club_decide(%s, array[%s]::bigint[], true)', cl, m1));
    perform pg_temp.act(v_adm); perform pg_temp.no('the office accepted', format('select public.club_decide(%s, array[%s]::bigint[], true)', cl, m1));
    perform pg_temp.act(s1); perform pg_temp.no('a student accepted', format('select public.club_decide(%s, array[%s]::bigint[], true)', cl, m1));
    perform pg_temp.act(v_t1);
    perform pg_temp.no('over the seats', format('select public.club_decide(%s, array[%s, %s]::bigint[], true)', cl, m1, m2));
    perform public.club_decide(cl, array[m1], true);
    perform pg_temp.no('refused with no reason', format('select public.club_decide(%s, array[%s]::bigint[], false)', cl, m2));
    perform public.club_decide(cl, array[m2], false, 'Full for now');

    -- the portfolio
    select portfolio_item_id into item from acad.club_member where id = m1;
    if not exists (select 1 from acad.portfolio_item where id = item and student_id = i1 and section = 'activity' and title = 'Member' and organisation = 'Self-test robotics' and verified_at is not null) then raise exception 'FAIL: no portfolio entry'; end if;
    perform public.club_title(m1, 'President');
    if (select title from acad.portfolio_item where id = item) <> 'President' then raise exception 'FAIL: title not in the portfolio'; end if;

    -- an office bearer: plans and posts in colleges only
    perform pg_temp.act(s1);
    if v_he then
      mt := public.club_meeting_save(cl, null, d, '15:00', 'Lab', 'First meeting');
      po := public.club_post_add(cl, 'Bring a laptop');
    else
      perform pg_temp.no('a school office bearer planned', format('select public.club_meeting_save(%s, null, %L, null, null, ''x'')', cl, d));
      perform pg_temp.no('a school office bearer posted', format('select public.club_post_add(%s, ''x'')', cl));
      perform pg_temp.act(v_t1); mt := public.club_meeting_save(cl, null, d, '15:00', 'Lab', 'First meeting');
    end if;
    perform pg_temp.act(s1); perform pg_temp.no('a student read the register', format('select public.club_register(%s)', mt));
    perform pg_temp.no('a student marked', format('select public.club_attendance_save(%s, array[%s]::bigint[], null)', mt, i1));
    perform pg_temp.act(v_t1);
    perform pg_temp.no('a non-member marked', format('select public.club_attendance_save(%s, array[%s]::bigint[], null)', mt, i2));
    if d <= v_today then
      if (select count(*) from public.club_register(mt)) <> 1 then raise exception 'FAIL: register'; end if;
      perform public.club_attendance_save(mt, array[i1], '{}');
      if (select description from acad.portfolio_item where id = item) not like 'Attended 1 of 1 meetings%' then raise exception 'FAIL: attendance not in the portfolio'; end if;
      perform pg_temp.no('a marked meeting removed', format('select public.club_meeting_remove(%s)', mt));
    end if;
    po := public.club_post_add(cl, 'From the teacher');

    -- members see names and class only
    perform pg_temp.act(s1); j := public.club_open(cl);
    if j ->> 'as' <> 'member' or jsonb_array_length(j -> 'members') <> 1 or jsonb_array_length(j -> 'posts') < 1 or j -> 'requests' <> 'null'::jsonb then raise exception 'FAIL: member view %', j; end if;
    if (select array_agg(k order by k) from jsonb_object_keys(j -> 'members' -> 0) k) <> array['cls', 'id', 'name', 'title'] then raise exception 'FAIL: more than name and class'; end if;
    perform pg_temp.no('a member removed the teacher''s post', format('select public.club_post_remove(%s)', po));
    perform pg_temp.act(s2); j := public.club_open(cl);
    if j -> 'posts' <> 'null'::jsonb or j -> 'members' <> 'null'::jsonb or j -> 'meetings' <> 'null'::jsonb or j -> 'requests' <> 'null'::jsonb or j -> 'my' ->> 'reason' <> 'Full for now' then raise exception 'FAIL: a non-member sees %', j; end if;
    perform pg_temp.no('a non-member posted', format('select public.club_post_add(%s, ''x'')', cl));
    perform pg_temp.no('a non-member left', format('select public.club_leave(%s)', cl));
    perform pg_temp.act(v_t1); perform public.club_post_remove(po);

    -- an event of the calendar tied to the club
    perform pg_temp.act(v_adm);
    insert into public.event (title, event_type, start_date, end_date, academic_year_id, school_id) values ('Self-test show', 'activity', d, d, v_year, v_school) returning id into ev;
    perform pg_temp.act(v_t2); perform pg_temp.no('another teacher tied an event', format('select public.club_event_link(%s, %s, true)', cl, ev));
    perform pg_temp.act(v_t1); perform public.club_event_link(cl, ev, true);
    j := public.club_report(cl, v_year);
    if jsonb_array_length(j -> 'members') <> 1 or jsonb_array_length(j -> 'events') <> 1 or (d <= v_today and (j ->> 'average')::int <> 100) then raise exception 'FAIL: report %', j; end if;
    perform pg_temp.act(s1); perform pg_temp.no('a member read the report', format('select public.club_report(%s, %s)', cl, v_year));

    -- parents: their own child, schools only
    if v_par is not null then
      perform pg_temp.act(v_par);
      if public.current_school_id() = v_school and app.my_guardian_id() is not null then
        if v_he then
          if public.club_open(cl) is not null or public.club_list() is not null then raise exception 'FAIL: a college parent sees clubs'; end if;
        else
          j := public.club_open(cl);
          if j ->> 'as' <> 'parent' or j -> 'members' <> 'null'::jsonb or j -> 'posts' <> 'null'::jsonb or j -> 'requests' <> 'null'::jsonb or jsonb_array_length(j -> 'kids') <> 1 then raise exception 'FAIL: parent view %', j; end if;
          if exists (select 1 from jsonb_array_elements(j -> 'meetings') x, jsonb_array_elements(x -> 'came') z where z ->> 'name' <> (select full_name from public.student where id = i1)) then raise exception 'FAIL: a parent sees another child'; end if;
        end if;
        perform pg_temp.no('a parent asked', format('select public.club_ask(%s)', cl));
        perform pg_temp.no('a parent posted', format('select public.club_post_add(%s, ''x'')', cl));
        perform pg_temp.no('a parent read the report', format('select public.club_report(%s, %s)', cl, v_year));
      end if;
    end if;
    -- a parent whose child is not in the club
    select gm.user_id into v_out from public.person_membership gm where gm.school_id = v_school and gm.role = 'guardian' and gm.user_id is not null
       and not exists (select 1 from public.guardian_student g where g.guardian_id = gm.guardian_id and g.student_id = i1) limit 1;
    if v_out is not null then perform pg_temp.act(v_out); if public.club_open(cl) is not null then raise exception 'FAIL: another parent opens it'; end if; end if;

    -- a gate or mess device sees nothing
    perform set_config('app.m_staff', '', true); perform set_config('app.m_mem', '', true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_adm, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'app_metadata', jsonb_build_object('device_identity', 'true'))::text, true);
    if public.club_list() is not null or public.club_open(cl) is not null then raise exception 'FAIL: a device sees clubs'; end if;

    -- other institutions
    tried := 0;
    for o in select m.user_id from public.person_membership m where m.user_id is not null and m.school_id <> v_school and not exists (select 1 from public.person_membership z where z.user_id = m.user_id and z.school_id = v_school)
              order by (m.role = 'staff') desc, m.id limit 12 loop
      perform pg_temp.act(o.user_id);
      if public.club_open(cl) is not null or coalesce(public.club_list() -> 'clubs' @> jsonb_build_array(jsonb_build_object('id', cl)), false) then raise exception 'FAIL: another institution sees it'; end if;
      perform pg_temp.no('an outsider asked', format('select public.club_ask(%s)', cl));
      perform pg_temp.no('an outsider changed it', format('select public.club_save(%s, ''x club'', null, null, true, null, null, null, null)', cl));
      perform pg_temp.no('an outsider closed it', format('select public.club_close(%s)', cl));
      perform pg_temp.no('an outsider read the register', format('select public.club_register(%s)', mt));
      perform pg_temp.no('an outsider read the report', format('select public.club_report(%s, %s)', cl, v_year));
      perform pg_temp.no('an outsider posted', format('select public.club_post_add(%s, ''x'')', cl));
      tried := tried + 1;
    end loop;
    if tried < 2 then raise exception 'FAIL: only % outsiders', tried; end if;

    -- proposals: colleges only
    if v_he then
      perform pg_temp.act(s2); pr := public.club_propose('Self-test astronomy', 'Watching the sky', t2);
      perform pg_temp.act(v_t2); perform pg_temp.no('a teacher decided a proposal', format('select public.club_proposal_decide(%s, true)', pr));
      perform pg_temp.act(v_adm); perform pg_temp.no('refused with no reason', format('select public.club_proposal_decide(%s, false)', pr));
      cl2 := public.club_proposal_decide(pr, true);
      if not exists (select 1 from acad.club_teacher where club_id = cl2 and staff_id = t2) then raise exception 'FAIL: the proposed club'; end if;
    else
      perform pg_temp.act(s2); perform pg_temp.no('a school student proposed', format('select public.club_propose(''Self-test astronomy'', ''x'', %s)', t2));
    end if;

    -- a new year: asked to stay, never carried over by itself
    insert into public.academic_year (name, start_date, end_date, is_current, school_id) values ('Self-test year', y.start_date - 365, y.start_date - 1, false, v_school) returning id into v_prev;
    insert into acad.club_member (school_id, club_id, student_id, academic_year_id, state, joined_at) values (v_school, cl, i2, v_prev, 'member', now() - interval '1 year');
    delete from acad.club_member where id = m2;
    perform pg_temp.act(v_t1); perform public.club_save(cl, 'Self-test robotics', null, null, false, 10, null, null, null);
    if (public.club_open(cl) ->> 'members_count')::int <> 1 or (public.club_open(cl) ->> 'not_stayed')::int <> 1 then raise exception 'FAIL: carried over'; end if;
    perform pg_temp.act(s2);
    if not (public.club_open(cl) -> 'my' ->> 'stay')::boolean then raise exception 'FAIL: not asked to stay'; end if;
    perform public.club_stay(cl);
    if public.club_open(cl) ->> 'as' <> 'member' then raise exception 'FAIL: stay'; end if;
    perform public.club_leave(cl);
    if not exists (select 1 from acad.club_member where club_id = cl and student_id = i2 and academic_year_id = v_year and state = 'left') then raise exception 'FAIL: leave'; end if;
    perform public.club_ask_to_stay_daily();

    -- removing, and closing keeps the record
    perform pg_temp.act(v_t1);
    perform pg_temp.no('removed with no reason', format('select public.club_remove(%s, '''')', m1));
    perform public.club_remove(m1, 'Did not come');
    perform pg_temp.act(s1); perform pg_temp.no('asked again after removal', format('select public.club_ask(%s)', cl));
    perform pg_temp.act(v_adm); perform public.club_close(cl);
    perform pg_temp.act(s1); if public.club_open(cl) is not null then raise exception 'FAIL: a closed club is open to students'; end if;
    perform pg_temp.act(v_t1); perform pg_temp.no('posted to a closed club', format('select public.club_post_add(%s, ''x'')', cl));
    if jsonb_array_length(public.club_report(cl, v_year) -> 'members') < 1 then raise exception 'FAIL: the record is gone'; end if;

    -- speed: 60 clubs and 3,000 members
    insert into acad.club (school_id, name, join_open) select v_school, 'Self-test club ' || n, true from generate_series(1, 60) n;
    insert into acad.club_teacher (club_id, staff_id, school_id) select id, t1, v_school from acad.club where school_id = v_school and name like 'Self-test club %';
    insert into acad.club_member (school_id, club_id, student_id, academic_year_id, state, joined_at)
    select v_school, c.id, s.id, v_year, 'member', now() from (select id from acad.club where school_id = v_school and name like 'Self-test club %') c
      cross join (select id from public.student where school_id = v_school and status = 'active' order by (id in (i1, i2)) desc, id limit 50) s;
    select id into cl2 from acad.club where school_id = v_school and name = 'Self-test club 1';
    analyze acad.club; analyze acad.club_member; analyze acad.club_teacher;
    foreach v_out in array array[v_adm, v_t1, s1] loop
      perform pg_temp.act(v_out); started := clock_timestamp(); j := public.club_list(); ms := extract(epoch from clock_timestamp() - started) * 1000;
      raise notice 'list: % ms, % clubs', round(ms), jsonb_array_length(j -> 'clubs');
      if ms > 200 then raise exception 'FAIL: the list takes % ms', round(ms); end if;
      started := clock_timestamp(); j := public.club_open(cl2); ms := extract(epoch from clock_timestamp() - started) * 1000;
      raise notice 'open: % ms', round(ms);
      if ms > 200 then raise exception 'FAIL: opening a club takes % ms', round(ms); end if;
    end loop;
    raise notice '%: % outsiders refused, parent %', case when v_he then 'college' else 'school' end, tried, v_par is not null;
  end loop;
  if runs = 0 then raise exception 'SKIP: nobody to test with'; end if;
  if has_table_privilege('authenticated', 'acad.club_member', 'select') or has_function_privilege('anon', 'public.club_ask(bigint)', 'execute') or has_function_privilege('anon', 'public.club_list()', 'execute')
     or has_function_privilege('authenticated', 'public.club_ask_to_stay_daily()', 'execute') or has_function_privilege('authenticated', 'app._club_tell(bigint,bigint,text,text,text,boolean)', 'execute') then raise exception 'FAIL: rights'; end if;
  raise notice 'test-1147 OK';
end $$;
rollback;
