-- 13 final-year project management (0980), colleges and university campuses only. Per programme: a Major Project course in the final year's
-- current (odd) semester, an offering, faculty guides and topics, groups of 3-4 final-year students, guide allotment (confirmed, one co-guide,
-- one industry project with an external guide), two reviews with marks (Review 1 released) and a viva planned, weekly logs with guide comments.
-- All through the project functions, signed in (by claims) as the campus principal, who holds admin scope. Re-runnable: an offering that exists is left alone.
do $$ begin if not (select higher from qa_s) then raise notice 'school campus: nothing to do'; end if; end $$;

-- the project course in the curriculum of each programme's final year (no subject / class link: no timetable or attendance is run on it)
insert into acad.course (school_id, department_id, code, name, kind, lecture, tutorial, practical, credits)
select p.school_id, p.department_id, left(p.code, 10) || 'PRJ', 'Major Project (' || p.name || ')', 'project', 0, 0, 8, 6
  from public.programme p where p.school_id = pg_temp.qa_id() and (select higher from qa_s)
   and not exists (select 1 from acad.course c where c.school_id = p.school_id and c.code = left(p.code, 10) || 'PRJ');
insert into acad.programme_course (school_id, programme_id, course_id, semester_no)
select p.school_id, p.id, c.id, 2 * p.years - 1
  from public.programme p join acad.course c on c.school_id = p.school_id and c.code = left(p.code, 10) || 'PRJ'
 where p.school_id = pg_temp.qa_id() and (select higher from qa_s)
   and not exists (select 1 from acad.programme_course x where x.programme_id = p.id and x.course_id = c.id);

create temp table _pp on commit drop as
select p.id programme_id, p.code, p.name pname, p.department_id, p.years, c.id course_id, k.id class_id,
       (select array_agg(s.id order by s.id) from public.section s where s.class_id = k.id) sections,
       (select id from public.semester where school_id = p.school_id and is_current) sem,
       null::bigint offering_id
  from public.programme p join acad.course c on c.school_id = p.school_id and c.code = left(p.code, 10) || 'PRJ'
  join public.class k on k.programme_id = p.id and k.year_no = p.years
 where p.school_id = pg_temp.qa_id() and (select higher from qa_s);

-- sign in as the campus principal
select set_config('request.jwt.claims', json_build_object('sub', pr.id, 'role', 'authenticated', 'email', 'qa-fill@qa.campustwin.test')::text, true)
  from public.profile pr join public.staff s on s.id = pr.staff_id
 where s.school_id = pg_temp.qa_id() and s.role = 'principal' and (select higher from qa_s) order by s.id limit 1;

do $$
declare
  q record; v_off bigint; v_grp bigint; v_rev bigint; gr record; n int; gi int; v_dom text[]; v_guides bigint[]; v_coord bigint;
  v_crit jsonb; v_type bigint; v_students bigint[]; v_topics bigint[]; v_k int; v_titles text[];
begin
  if not (select higher from qa_s) then return; end if;
  if public.current_school_id() is distinct from pg_temp.qa_id() then raise exception 'qa-fill: principal session is not of this campus'; end if;
  select id into v_type from exam.assessment_type where school_id = pg_temp.qa_id() and code = 'periodic_test';
  for q in select * from _pp order by programme_id loop
    -- already there: leave it alone
    if exists (select 1 from acad.project_offering o where o.course_id = q.course_id and o.semester_id = q.sem) then continue; end if;
    select array_agg(sp.staff_id order by sp.title_id desc, sp.staff_id) into v_guides
      from public.staff_position sp where sp.school_id = pg_temp.qa_id() and sp.department_id = q.department_id and sp.ends_on is null;
    if coalesce(cardinality(v_guides), 0) < 3 then
      select array_agg(id order by id) into v_guides from (select id from public.staff where school_id = pg_temp.qa_id() and role = 'subject_teacher' order by id limit 5) z;
    end if;
    v_coord := v_guides[1];
    v_dom := case when q.code ilike '%CS%' or q.code ilike '%CA%' or q.code ilike '%ECE%' then array['Machine learning','Web application','IoT and embedded','Data analytics','Mobile application']
                  when q.code ilike '%AG%' then array['Soil health','Crop yield study','Water management','Organic farming','Agri-marketing']
                  when q.code ilike '%PHY%' then array['Optics experiment','Material science','Computational physics','Electronics','Astronomy data']
                  else array['Consumer behaviour','Financial analysis','Marketing study','Startup feasibility','Retail operations'] end;

    v_off := public.project_save_offering(null, jsonb_build_object('course_id', q.course_id, 'semester_id', q.sem, 'department_id', q.department_id,
      'title', 'Major Project - ' || q.pname, 'coordinator_id', v_coord, 'section_ids', to_jsonb(q.sections), 'min_size', 3, 'max_size', 4,
      'formation', 'students', 'topics', 'both', 'pref_count', 3, 'guide_capacity', 4, 'groups_by', '2026-08-15', 'topics_by', '2026-08-31', 'prefs_by', '2026-08-31',
      'similarity_limit', 10, 'log_on', true));
    perform public.project_set_guides(v_off, (select jsonb_agg(jsonb_build_object('staff_id', x, 'capacity', 4)) from unnest(v_guides[1:4]) x));

    -- faculty topics
    v_topics := '{}';
    for gi in 1 .. 4 loop
      v_topics := v_topics || public.project_save_topic(null, v_off, 'A study of ' || lower(v_dom[gi]) || ' in the region', 'Scope, method and expected outcome of a final-year project on ' || lower(v_dom[gi]) || '.', v_dom[gi]);
    end loop;

    -- groups: the final-year students taken four at a time (the last group may be three)
    select array_agg(student_id order by student_id) into v_students
      from (select e.student_id from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
             where e.school_id = pg_temp.qa_id() and e.section_id = any(q.sections) and e.status = 'active') z;
    n := coalesce(cardinality(v_students), 0);
    gi := 0;
    for gr in select ((i - 1) / 4) grp, array_agg(s order by i) members from unnest(v_students) with ordinality u(s, i) group by 1 order by 1 loop
      gi := gi + 1;
      if cardinality(gr.members) < 2 then continue; end if;
      v_grp := public.project_create_group(v_off, 'Group ' || gi, gr.members);
      -- topic: groups 1-2 take a faculty topic, 3 proposes its own (approved), 4 is waiting, 5 returned, the rest approved own topics
      if gi <= 2 then
        perform public.project_send_topic(v_grp, v_topics[gi], null, null, null, false, null);
      elsif gi in (4, 5) then
        perform public.project_send_topic(v_grp, null, 'Impact of ' || lower(v_dom[1 + gi % 5]) || ' on small businesses', 'Own proposal of the group.', v_dom[1 + gi % 5], false, null);
        -- what a student sends: waiting for the guide (4) or returned with a note (5)
        update acad.project_group set topic_state = case when gi = 4 then 'proposed' else 'returned' end,
               topic_note = case when gi = 5 then 'Narrow the scope and add the method before resubmitting' end where id = v_grp;
      else
        perform public.project_send_topic(v_grp, null, 'Analysis of ' || lower(v_dom[1 + gi % 5]) || ' for a local firm', 'Own proposal of the group.', v_dom[1 + gi % 5], gi = 3, case when gi = 3 then 'Rajasthan Tech Solutions Pvt Ltd, Jaipur' end);
      end if;
      -- guide: round robin over the guides; one group has a co-guide, the industry group an outside guide
      perform public.project_set_prefs(v_grp, v_guides[1:3]);
      perform public.project_set_guide(v_grp, v_guides[1 + (gi - 1) % least(4, cardinality(v_guides))],
        case when gi = 2 then v_guides[1 + gi % least(4, cardinality(v_guides))] end,
        case when gi = 3 then 'Mr. Ankit Rawat' end, case when gi = 3 then 'Rajasthan Tech Solutions Pvt Ltd' end);
      if gi <= 4 then perform public.project_set_similarity(v_grp, round((4 + pg_temp.hz(v_grp::text, 90) / 10.0)::numeric, 1), null); end if;
    end loop;
    perform public.project_confirm_guides(v_off, null);

    -- reviews
    v_crit := '[{"label":"Problem definition","max":10},{"label":"Literature and plan","max":10},{"label":"Presentation","max":10}]';
    v_rev := public.project_save_review(null, v_off, jsonb_build_object('name', 'Review 1 - Synopsis', 'kind', 'review', 'held_on', '2026-09-22', 'submit_kind', 'synopsis', 'submit_by', '2026-09-15', 'criteria', v_crit, 'assessment_type_id', v_type));
    perform public.project_schedule(v_rev, (select jsonb_agg(jsonb_build_object('group_id', g2.id, 'at', ('2026-09-22 ' || (10 + g2.rn) || ':00+05:30'), 'venue', 'Seminar hall', 'panel', jsonb_build_array(coalesce(g2.guide_id, v_coord), v_guides[1])))
                                      from (select x.*, row_number() over (order by x.id) rn from acad.project_group x where x.offering_id = v_off) g2));
    for gr in select id from acad.project_group where offering_id = v_off order by id loop
      perform public.project_save_marks(v_rev, gr.id, (select jsonb_agg(jsonb_build_object('student_id', m.student_id, 'scores',
          jsonb_build_array(5 + pg_temp.hz(m.student_id::text || 'r1a', 5), 5 + pg_temp.hz(m.student_id::text || 'r1b', 5), 5 + pg_temp.hz(m.student_id::text || 'r1c', 5)),
          'remark', case when pg_temp.hz(m.student_id::text || 'rm', 4) = 0 then 'Good clarity of the problem' end))
        from acad.project_member m where m.group_id = gr.id and m.state = 'member'));
    end loop;
    perform public.project_release(v_rev, true);

    v_crit := '[{"label":"Progress against plan","max":20},{"label":"Implementation / analysis","max":20},{"label":"Presentation and questions","max":10}]';
    v_rev := public.project_save_review(null, v_off, jsonb_build_object('name', 'Review 2 - Progress', 'kind', 'review', 'held_on', '2026-11-24', 'submit_kind', 'presentation', 'submit_by', '2026-11-20', 'criteria', v_crit, 'assessment_type_id', v_type));
    perform public.project_schedule(v_rev, (select jsonb_agg(jsonb_build_object('group_id', g2.id, 'at', ('2026-11-24 ' || (10 + g2.rn) || ':00+05:30'), 'venue', 'Seminar hall', 'panel', jsonb_build_array(coalesce(g2.guide_id, v_coord), v_guides[2])))
                                      from (select x.*, row_number() over (order by x.id) rn from acad.project_group x where x.offering_id = v_off) g2));
    for gr in select id from acad.project_group where offering_id = v_off order by id loop
      perform public.project_save_marks(v_rev, gr.id, (select jsonb_agg(jsonb_build_object('student_id', m.student_id,
          'absent', pg_temp.hz(m.student_id::text || 'ab2', 40) = 0,
          'scores', jsonb_build_array(10 + pg_temp.hz(m.student_id::text || 'r2a', 10), 10 + pg_temp.hz(m.student_id::text || 'r2b', 10), 5 + pg_temp.hz(m.student_id::text || 'r2c', 5))))
        from acad.project_member m where m.group_id = gr.id and m.state = 'member'));
    end loop;   -- Review 2 stays unreleased

    v_rev := public.project_save_review(null, v_off, jsonb_build_object('name', 'Final viva voce', 'kind', 'viva', 'held_on', '2027-03-18', 'submit_kind', 'report', 'submit_by', '2027-03-08',
      'criteria', '[{"label":"Report","max":30},{"label":"Viva","max":20}]'::jsonb, 'assessment_type_id', v_type));
    perform public.project_schedule(v_rev, (select jsonb_agg(jsonb_build_object('group_id', g2.id, 'at', ('2027-03-18 ' || (10 + g2.rn) || ':00+05:30'), 'venue', 'Conference room', 'panel', jsonb_build_array(v_coord),
        'examiner', 'Dr. R. K. Mathur', 'examiner_org', 'MBM University, Jodhpur')) from (select x.*, row_number() over (order by x.id) rn from acad.project_group x where x.offering_id = v_off) g2));

    -- weekly diary (written by the students; a student sign-in is not needed for the data) with the guide's comments on the older weeks
    insert into acad.project_log (school_id, group_id, student_id, week_of, done, next_steps, comment, comment_by, comment_at, created_at)
    select pg_temp.qa_id(), m.group_id, m.student_id, w.d,
           (array['Collected reference papers and listed the objectives','Prepared the questionnaire and the plan of work','Gathered data from the first set of sources','Cleaned the data and drew first charts','Wrote the methodology chapter'])[w.n],
           'Continue with the next section and share the draft',
           case when w.n <= 3 and pg_temp.hz(m.student_id::text || w.n::text || 'c', 3) > 0 then 'Good progress. Keep the log specific.' end,
           case when w.n <= 3 and pg_temp.hz(m.student_id::text || w.n::text || 'c', 3) > 0 then g.guide_id end,
           case when w.n <= 3 and pg_temp.hz(m.student_id::text || w.n::text || 'c', 3) > 0 then (w.d + 5)::timestamptz end,
           (w.d + 4)::timestamptz
      from acad.project_member m join acad.project_group g on g.id = m.group_id
      cross join (select wk n, date '2026-11-02' + 7 * (wk - 1) d from generate_series(1, 5) wk) w
     where m.offering_id = v_off and m.state = 'member'
    on conflict (group_id, student_id, week_of) do nothing;
  end loop;
end $$;
select set_config('request.jwt.claims', '', true);
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
