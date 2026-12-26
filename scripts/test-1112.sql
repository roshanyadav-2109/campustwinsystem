-- Self-test for 1112 (events with sign-up). Rolled back. Once in a school, once in a college.
begin;
create function pg_temp.act(u uuid) returns void language plpgsql as $f$ begin
  perform set_config('app.m_staff', '', true); perform set_config('app.m_mem', '', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $f$;
do $$
declare v_he boolean; t record; o record; v_adm uuid; v_school bigint; v_org uuid; v_org_staff bigint; ev bigint; ev2 bigint; s1 uuid; s2 uuid; i1 bigint; i2 bigint; g1 bigint; g2 bigint; j jsonb; runs int := 0; tried int; v_year bigint; d date := (now() at time zone 'Asia/Kolkata')::date; v_par uuid; gp bigint;
begin
  foreach v_he in array array[false, true] loop
    v_adm := null; s1 := null; s2 := null; v_org := null;
    for t in select distinct m.user_id, s.school_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and public.is_higher_ed(s.school_id) = v_he and s.role in ('principal', 'office') loop
      perform pg_temp.act(t.user_id);
      if public.current_school_id() is distinct from t.school_id or not coalesce(app.is_admin_scope(), false) then continue; end if;
      select app.current_year_id() into v_year;
      s1 := null; s2 := null;
      for o in select m.user_id, m.student_id from public.person_membership m join public.student st on st.id = m.student_id and st.status = 'active' where m.user_id is not null and m.role = 'student' and m.school_id = t.school_id
                order by exists (select 1 from public.guardian_student g join public.person_membership gm on gm.guardian_id = g.guardian_id and gm.user_id is not null and gm.role = 'guardian' where g.student_id = m.student_id) desc, m.id limit 20 loop
        perform pg_temp.act(o.user_id);
        if not exists (select 1 from app._ev_mine() x where x = o.student_id) then continue; end if;
        if s1 is null then s1 := o.user_id; i1 := o.student_id; else s2 := o.user_id; i2 := o.student_id; exit; end if;
      end loop;
      if s2 is not null then v_adm := t.user_id; v_school := t.school_id; exit; end if;
    end loop;
    if v_adm is null then raise notice 'no % to test with', case when v_he then 'college' else 'school' end; continue; end if;
    runs := runs + 1;
    -- a teacher who runs it
    for o in select m.user_id, s.id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id = v_school and s.left_on is null and s.role not in ('principal', 'office', 'management') limit 30 loop
      perform pg_temp.act(o.user_id);
      if app.my_staff_id() = o.id and not app._ev_keeper() then v_org := o.user_id; v_org_staff := o.id; exit; end if;
    end loop;
    perform pg_temp.act(v_adm);
    insert into public.event (title, event_type, start_date, end_date, academic_year_id, school_id) values ('Self-test event', 'activity', d + 1, d + 1, v_year, v_school) returning id into ev;
    insert into public.event (title, event_type, start_date, end_date, academic_year_id, school_id) values ('Self-test holiday', 'holiday', d + 1, d + 1, v_year, v_school) returning id into ev2;
    begin perform public.event_sign_up_save(ev2, 'x', null, null, null, null, true, false, true, null); raise exception 'FAIL: sign-up on a holiday'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    if v_he then begin perform public.event_sign_up_save(ev, 'Hall', null, null, null, null, true, true, true, null); raise exception 'FAIL: parents in a college'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end; end if;
    perform public.event_sign_up_save(ev, 'Hall', '10:00', '12:00', 1, d + 1, true, not v_he, true, v_org_staff);
    -- the one seat goes once
    perform pg_temp.act(s1);
    begin perform public.event_join(ev, i2); raise exception 'FAIL: signed up somebody else'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    g1 := public.event_join(ev, i1);
    if public.event_join(ev, i1) <> g1 then raise exception 'FAIL: twice'; end if;
    if (public.event_sign_ups() -> ev::text -> 'people' -> 0 ->> 'reg')::bigint is distinct from g1 then raise exception 'FAIL: my row %', public.event_sign_ups() -> ev::text; end if;
    begin perform public.event_people(ev); raise exception 'FAIL: a student sees who signed up'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.event_mark(ev, array[g1], true); raise exception 'FAIL: a student marked'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.event_report(ev); raise exception 'FAIL: a student read the report'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    perform pg_temp.act(s2);
    begin perform public.event_join(ev, i2); raise exception 'FAIL: over the seats'; exception when others then if sqlerrm not like 'All the seats%' then raise; end if; end;
    begin perform public.event_leave(g1); raise exception 'FAIL: cancelled for somebody else'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    perform pg_temp.act(v_adm); perform public.event_sign_up_save(ev, 'Hall', '10:00', '12:00', 10, d + 1, true, not v_he, true, v_org_staff);
    begin perform public.event_mark(ev, array[g1], true); raise exception 'FAIL: marked before the day'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    perform pg_temp.act(s2); g2 := public.event_join(ev, i2); perform public.event_leave(g2); g2 := public.event_join(ev, i2);
    if public.event_remind_daily() < 1 or public.event_remind_daily() <> 0 then raise exception 'FAIL: the reminder'; end if;
    -- a parent: in schools they come themselves; in colleges they do nothing here
    select gm.user_id into v_par from public.guardian_student g join public.person_membership gm on gm.guardian_id = g.guardian_id and gm.role = 'guardian' and gm.user_id is not null and gm.school_id = v_school where g.student_id = i1 limit 1;
    gp := null;
    if v_par is not null then perform pg_temp.act(v_par);
      if app.my_guardian_id() is not null and public.current_school_id() = v_school then
        if v_he then begin perform public.event_join(ev, i1); raise exception 'FAIL: a college parent signed up'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
        else gp := public.event_join(ev, i1, true); end if;
      end if;
    end if;
    -- outsiders of other institutions
    tried := 0;
    for o in select m.user_id from public.person_membership m where m.user_id is not null and m.school_id <> v_school and not exists (select 1 from public.person_membership z where z.user_id = m.user_id and z.school_id = v_school) order by m.id limit 12 loop
      perform pg_temp.act(o.user_id);
      if public.event_sign_ups() ? ev::text then raise exception 'FAIL: another institution sees it'; end if;
      begin perform public.event_join(ev, i1); raise exception 'FAIL: an outsider joined'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
      begin perform public.event_people(ev); raise exception 'FAIL: an outsider reads names'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
      begin perform public.event_sign_up_save(ev, 'x', null, null, null, null, true, false, true, null); raise exception 'FAIL: an outsider changed it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
      tried := tried + 1;
    end loop;
    if tried < 2 then raise exception 'FAIL: only % outsiders', tried; end if;
    -- the day: the organiser marks, the student answers, the report counts
    update public.event set start_date = d, end_date = d where id = ev;
    if v_org is not null then perform pg_temp.act(v_org);
      begin perform public.event_sign_up_save(ev, 'x', null, null, null, null, true, false, true, null); raise exception 'FAIL: a teacher changed the sign-up'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    else perform pg_temp.act(v_adm); end if;
    if (select count(*) from public.event_people(ev)) < 2 then raise exception 'FAIL: names'; end if;
    perform public.event_mark(ev, array[g1], true); perform public.event_mark(ev, array[g2], false);
    perform public.event_report_save(ev, 'A guest', 'What happened');
    perform pg_temp.act(s2);
    begin perform public.event_say(g2, 5); raise exception 'FAIL: feedback from someone who did not come'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    perform pg_temp.act(s1); perform public.event_say(g1, 4, 'Good talk');
    begin perform public.event_say(g1, 5); raise exception 'FAIL: answered twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    perform pg_temp.act(v_adm); j := public.event_report(ev);
    if (j ->> 'came')::int <> 1 or (j ->> 'answers')::int <> 1 or (j ->> 'rating')::numeric <> 4 or j -> 'comments' <> '["Good talk"]'::jsonb or j ->> 'summary' <> 'What happened' or jsonb_array_length(j -> 'ratings') <> 5 then raise exception 'FAIL: report %', j; end if;
    -- the calendar itself works as before: an event with a sign-up can still be removed
    delete from public.event where id = ev; if exists (select 1 from acad.event_guest where event_id = ev) then raise exception 'FAIL: left behind'; end if;
    raise notice '%: % outsiders refused, organiser %, parent %', case when v_he then 'college' else 'school' end, tried, v_org is not null, gp is not null;
  end loop;
  if runs = 0 then raise exception 'SKIP: nobody to test with'; end if;
  if has_table_privilege('authenticated', 'acad.event_guest', 'select') or has_function_privilege('anon', 'public.event_join(bigint,bigint,boolean)', 'execute') or has_function_privilege('authenticated', 'public.event_remind_daily()', 'execute') then raise exception 'FAIL: rights'; end if;
  raise notice 'test-1112 OK';
end $$;
rollback;
