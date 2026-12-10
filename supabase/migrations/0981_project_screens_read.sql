-- =============================================================================
-- 0981: project management (0980) screens need a little more to read, for the coordinator / HoD only:
--   * each review's schedule (group, time, venue, panel, external examiner) so the schedule form opens filled in;
--   * a group's co-guide and external guide's organisation, so the guide form opens filled in;
--   * on a group page, the students of the project not yet in any group, to add them to this group.
-- Same rules as 0980 (nothing new for students, guides or panel members). Self-test: scripts/test-0981.sql. Idempotent.
-- =============================================================================
begin;

create or replace function public.project_offering_get(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare o acad.project_offering; v_staff bigint := app.my_staff_id(); v_student bigint := app.prj_me_student();
  v_mgr boolean; v_hod boolean; v_guide boolean; v_reader boolean; v_elig boolean := false; v_out jsonb; v_groups jsonb; v_counts jsonb := null;
  v_my_group bigint; v_today date := app.prj_today();
begin
  select * into o from acad.project_offering where id = p_id and school_id = public.current_school_id();
  if o.id is null or not coalesce(public.is_higher_ed(o.school_id), false) then return null; end if;
  v_mgr := app.prj_manager(o.id);
  v_hod := app.prj_hod(o.id);
  v_guide := v_staff is not null and (exists (select 1 from acad.project_guide pg where pg.offering_id = o.id and pg.staff_id = v_staff)
             or exists (select 1 from acad.project_group g where g.offering_id = o.id and v_staff in (g.guide_id, g.co_guide_id))
             or exists (select 1 from acad.project_slot sl join acad.project_group g on g.id = sl.group_id where g.offering_id = o.id and v_staff = any(sl.panel)));
  v_reader := v_staff is not null and app.reads_accreditation();
  if v_student is not null then
    select m.group_id into v_my_group from acad.project_member m where m.offering_id = o.id and m.student_id = v_student and m.state = 'member';
    v_elig := v_my_group is not null or app.prj_eligible(o.id, v_student);
  end if;
  if not (v_mgr or v_guide or v_reader or v_elig) then return null; end if;

  -- groups: staff see their groups in full (managers and readers: all); students see the list to join (no marks, no files)
  select coalesce(jsonb_agg(x.j order by x.n), '[]'::jsonb) into v_groups from (
    select g.id n, jsonb_build_object(
      'id', g.id, 'name', g.name, 'title', g.title, 'domain', g.domain, 'topic_state', g.topic_state, 'industry', g.industry, 'company', g.company,
      'guide', app.prj_staff_name(g.guide_id), 'guide_id', g.guide_id, 'guide_state', g.guide_state,
      'co_guide', app.prj_staff_name(g.co_guide_id), 'external_guide', g.external_guide,
      'co_guide_id', case when v_mgr then g.co_guide_id end, 'external_org', case when v_mgr then g.external_org end,
      'leader', (select st.full_name from public.student st where st.id = g.leader_id),
      'size', (select count(*) from acad.project_member m where m.group_id = g.id and m.state = 'member'),
      'status', app.prj_group_status(g.id),
      'mine', v_staff is not null and v_staff in (g.guide_id, g.co_guide_id),
      'members', case when v_mgr or v_reader or (v_staff is not null and (v_staff in (g.guide_id, g.co_guide_id) or app.prj_panel_of(g.id))) or v_student is not null then
        (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'adm', st.admission_no, 'leader', st.id = g.leader_id) order by st.id = g.leader_id desc, st.full_name), '[]'::jsonb)
           from acad.project_member m join public.student st on st.id = m.student_id where m.group_id = g.id and m.state = 'member') end,
      'prefs', case when v_mgr then (select coalesce(jsonb_agg(app.prj_staff_name(p.staff_id) order by p.rank), '[]'::jsonb) from acad.project_pref p where p.group_id = g.id) end,
      'similarity', case when v_mgr or v_reader or (v_staff is not null and v_staff in (g.guide_id, g.co_guide_id)) then g.similarity end,
      'late', case when v_mgr or v_reader or (v_staff is not null and v_staff in (g.guide_id, g.co_guide_id)) then
        (select count(*) from acad.project_file f where f.group_id = g.id and f.late) end)
    j
    from acad.project_group g where g.offering_id = o.id
      and (v_mgr or v_reader or v_student is not null or (v_staff is not null and (v_staff in (g.guide_id, g.co_guide_id) or app.prj_panel_of(g.id))))
  ) x;

  if v_mgr or v_reader then
    v_counts := (select jsonb_build_object(
      'eligible', (select count(*) from app.prj_eligible_set(o.id)),
      'without_group', (select count(*) from app.prj_eligible_set(o.id) e where not exists (select 1 from acad.project_member m where m.offering_id = o.id and m.student_id = e and m.state = 'member')),
      'groups', (select count(*) from acad.project_group g where g.offering_id = o.id),
      'too_small', (select count(*) from acad.project_group g where g.offering_id = o.id and (select count(*) from acad.project_member m where m.group_id = g.id and m.state = 'member') < o.min_size),
      'topics_pending', (select count(*) from acad.project_group g where g.offering_id = o.id and g.topic_state = 'proposed'),
      'no_topic', (select count(*) from acad.project_group g where g.offering_id = o.id and g.topic_state in ('none', 'returned')),
      'without_guide', (select count(*) from acad.project_group g where g.offering_id = o.id and g.guide_id is null),
      'guides_unconfirmed', (select count(*) from acad.project_group g where g.offering_id = o.id and g.guide_state = 'proposed'),
      'reviews_pending', (select count(*) from acad.project_slot sl join acad.project_review r on r.id = sl.review_id
                          where r.offering_id = o.id and sl.at < now()
                            and exists (select 1 from acad.project_member m where m.group_id = sl.group_id and m.state = 'member'
                                          and not exists (select 1 from acad.project_mark k where k.review_id = r.id and k.student_id = m.student_id))),
      'late_files', (select count(*) from acad.project_file f join acad.project_group g on g.id = f.group_id where g.offering_id = o.id and f.late),
      'missing_files', (select count(*) from acad.project_review r cross join acad.project_group g
                        where r.offering_id = o.id and g.offering_id = o.id and r.submit_kind is not null and r.submit_by < v_today
                          and not exists (select 1 from acad.project_file f where f.group_id = g.id and f.kind = r.submit_kind)),
      'over_similarity', (select count(*) from acad.project_group g where g.offering_id = o.id and g.similarity > o.similarity_limit),
      'requests', (select count(*) from acad.project_member m where m.offering_id = o.id and m.state = 'requested')));
  end if;

  v_out := jsonb_build_object(
    'id', o.id, 'title', o.title, 'status', o.status,
    'course', (select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'credits', c.credits, 'kind', c.kind) from acad.course c where c.id = o.course_id),
    'semester', (select jsonb_build_object('id', s.id, 'kind', s.kind, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'year', y.name)
                   from public.semester s join public.academic_year y on y.id = s.academic_year_id where s.id = o.semester_id),
    'department', (select jsonb_build_object('id', d.id, 'name', d.name) from public.department d where d.id = o.department_id),
    'coordinator', case when o.coordinator_id is not null then jsonb_build_object('id', o.coordinator_id, 'name', app.prj_staff_name(o.coordinator_id)) end,
    'settings', jsonb_build_object('min_size', o.min_size, 'max_size', o.max_size, 'formation', o.formation, 'topics', o.topics, 'pref_count', o.pref_count,
                  'guide_capacity', o.guide_capacity, 'groups_by', o.groups_by, 'topics_by', o.topics_by, 'prefs_by', o.prefs_by,
                  'similarity_limit', o.similarity_limit, 'log_on', o.log_on, 'section_ids', to_jsonb(o.section_ids)),
    'me', jsonb_build_object('manager', v_mgr, 'hod', v_hod, 'guide', v_guide, 'reader', v_reader, 'staff_id', v_staff, 'student_id', v_student,
                  'my_group', v_my_group, 'eligible', v_elig,
                  'requested', case when v_student is not null then (select coalesce(jsonb_agg(m.group_id), '[]'::jsonb) from acad.project_member m where m.offering_id = o.id and m.student_id = v_student and m.state = 'requested') end),
    'groups', v_groups,
    'guides', (select coalesce(jsonb_agg(jsonb_build_object('id', pg.staff_id, 'name', st.full_name, 'capacity', coalesce(pg.capacity, o.guide_capacity),
                  'load', (select count(*) from acad.project_group g where g.offering_id = o.id and g.guide_id = pg.staff_id),
                  'first_choice', (select count(*) from acad.project_pref p join acad.project_group g on g.id = p.group_id where g.offering_id = o.id and p.staff_id = pg.staff_id and p.rank = 1))
                  order by st.full_name), '[]'::jsonb)
               from acad.project_guide pg join public.staff st on st.id = pg.staff_id where pg.offering_id = o.id),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'abstract', t.abstract, 'domain', t.domain,
                  'by', app.prj_staff_name(t.staff_id), 'by_id', t.staff_id, 'taken', exists (select 1 from acad.project_group g where g.topic_id = t.id)) order by t.title), '[]'::jsonb)
               from acad.project_topic t where t.offering_id = o.id),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'seq', r.seq, 'name', r.name, 'kind', r.kind, 'held_on', r.held_on,
                  'submit_kind', r.submit_kind, 'submit_by', r.submit_by, 'criteria', r.criteria, 'max_marks', r.max_marks,
                  'assessment_type_id', case when v_mgr then r.assessment_type_id end,
                  'assessment_type', (select t.name from exam.assessment_type t where t.id = r.assessment_type_id),
                  'sent_at', r.sent_at, 'released_at', r.released_at,
                  'marks', (select count(*) from acad.project_mark k where k.review_id = r.id),
                  'unsent', r.assessment_type_id is not null and exists (select 1 from acad.project_mark k where k.review_id = r.id and (r.sent_at is null or k.updated_at > r.sent_at)),
                  'slots', case when v_mgr then (select coalesce(jsonb_agg(jsonb_build_object('group_id', sl.group_id, 'at', sl.at, 'venue', sl.venue, 'panel', to_jsonb(sl.panel),
                              'examiner', sl.examiner, 'examiner_org', sl.examiner_org)), '[]'::jsonb) from acad.project_slot sl where sl.review_id = r.id) end)
                  order by r.seq), '[]'::jsonb)
               from acad.project_review r where r.offering_id = o.id),
    'counts', v_counts);

  if v_mgr then
    v_out := v_out || jsonb_build_object(
      'without_group', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'adm', st.admission_no) order by st.full_name), '[]'::jsonb)
                          from app.prj_eligible_set(o.id) e join public.student st on st.id = e
                         where not exists (select 1 from acad.project_member m where m.offering_id = o.id and m.student_id = e and m.state = 'member')),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object('group_id', m.group_id, 'student_id', st.id, 'name', st.full_name, 'adm', st.admission_no) order by m.created_at), '[]'::jsonb)
                          from acad.project_member m join public.student st on st.id = m.student_id where m.offering_id = o.id and m.state = 'requested'),
      'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name) order by st.full_name), '[]'::jsonb)
                  from public.staff st where st.school_id = o.school_id and st.role in ('subject_teacher', 'class_teacher', 'principal')
                    and st.left_on is null),
      'assessment_types', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
                  'part', (select string_agg(distinct upper(ec.part), '/') from exam.eval_component ec where ec.assessment_type_id = t.id)) order by t.name), '[]'::jsonb)
                  from exam.assessment_type t where t.school_id = o.school_id and t.is_numeric),
      'sections', (select coalesce(jsonb_agg(jsonb_build_object('id', sec.id, 'label', c.name || ' ' || sec.name) order by c.level, sec.name), '[]'::jsonb)
                  from public.section sec join public.class c on c.id = sec.class_id where sec.school_id = o.school_id and c.programme_id is not null));
  end if;
  return v_out;
end $f$;

create or replace function public.project_group_get(p_group bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare g acad.project_group; o acad.project_offering; v_staff bigint := app.my_staff_id(); v_student bigint := app.prj_me_student();
  v_mgr boolean; v_guide boolean; v_panel boolean; v_member boolean; v_staff_reads boolean;
begin
  select * into g from acad.project_group where id = p_group and school_id = public.current_school_id();
  if g.id is null then return null; end if;
  select * into o from acad.project_offering where id = g.offering_id;
  v_mgr := app.prj_manager(o.id);
  v_guide := app.prj_guide_of(g.id);
  v_panel := app.prj_panel_of(g.id);
  v_member := app.prj_member_of(g.id);
  v_staff_reads := v_mgr or v_guide or v_panel or (v_staff is not null and app.reads_accreditation());
  if not (v_staff_reads or v_member) then return null; end if;
  return jsonb_build_object(
    'id', g.id, 'offering_id', o.id, 'offering', o.title, 'name', g.name, 'title', g.title, 'abstract', g.abstract, 'domain', g.domain,
    'topic_id', g.topic_id, 'topic_state', g.topic_state, 'topic_note', g.topic_note, 'industry', g.industry, 'company', g.company,
    'guide', case when g.guide_id is not null then jsonb_build_object('id', g.guide_id, 'name', app.prj_staff_name(g.guide_id), 'state', g.guide_state) end,
    'co_guide', case when g.co_guide_id is not null then jsonb_build_object('id', g.co_guide_id, 'name', app.prj_staff_name(g.co_guide_id)) end,
    'external_guide', g.external_guide, 'external_org', g.external_org,
    'similarity', g.similarity, 'similarity_limit', o.similarity_limit, 'similarity_file_id', g.similarity_file_id,
    'similarity_by', app.prj_staff_name(g.similarity_by), 'similarity_at', g.similarity_at,
    'closed_at', g.closed_at, 'status', app.prj_group_status(g.id), 'offering_status', o.status,
    'settings', jsonb_build_object('min_size', o.min_size, 'max_size', o.max_size, 'topics', o.topics, 'pref_count', o.pref_count,
                  'groups_by', o.groups_by, 'topics_by', o.topics_by, 'prefs_by', o.prefs_by, 'log_on', o.log_on, 'formation', o.formation),
    'me', jsonb_build_object('manager', v_mgr, 'hod', app.prj_hod(o.id), 'guide', v_guide, 'panel', v_panel, 'member', v_member,
                  'leader', coalesce(v_member and g.leader_id = v_student, false), 'student_id', v_student, 'staff_id', v_staff),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'adm', st.admission_no, 'leader', st.id = g.leader_id, 'state', m.state)
                  order by m.state, st.id = g.leader_id desc, st.full_name), '[]'::jsonb)
                from acad.project_member m join public.student st on st.id = m.student_id
                where m.group_id = g.id and (m.state = 'member' or v_mgr or coalesce(v_member and g.leader_id = v_student, false))),
    'prefs', (select coalesce(jsonb_agg(jsonb_build_object('rank', p.rank, 'id', p.staff_id, 'name', app.prj_staff_name(p.staff_id)) order by p.rank), '[]'::jsonb)
                from acad.project_pref p where p.group_id = g.id),
    'guides', (select coalesce(jsonb_agg(jsonb_build_object('id', pg.staff_id, 'name', st.full_name) order by st.full_name), '[]'::jsonb)
                from acad.project_guide pg join public.staff st on st.id = pg.staff_id where pg.offering_id = o.id),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'domain', t.domain, 'by', app.prj_staff_name(t.staff_id)) order by t.title), '[]'::jsonb)
                from acad.project_topic t where t.offering_id = o.id and not exists (select 1 from acad.project_group x where x.topic_id = t.id and x.id <> g.id)),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.file_name, 'size', f.size_bytes, 'at', f.created_at, 'late', f.late,
                  'review', (select r.name from acad.project_review r where r.id = f.review_id),
                  'by', coalesce((select st.full_name from public.student st where st.id = f.by_student), app.prj_staff_name(f.by_staff)),
                  'mine', (v_student is not null and f.by_student = v_student) or (v_staff is not null and f.by_staff = v_staff))
                  order by f.created_at desc), '[]'::jsonb)
                from acad.project_file f where f.group_id = g.id),
    'logs', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'student', st.full_name, 'student_id', l.student_id, 'week_of', l.week_of, 'done', l.done,
                  'next', l.next_steps, 'comment', l.comment, 'comment_by', app.prj_staff_name(l.comment_by), 'comment_at', l.comment_at)
                  order by l.week_of desc, st.full_name), '[]'::jsonb)
                from acad.project_log l join public.student st on st.id = l.student_id where l.group_id = g.id),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'seq', r.seq, 'name', r.name, 'kind', r.kind, 'held_on', r.held_on,
                  'submit_kind', r.submit_kind, 'submit_by', r.submit_by, 'criteria', r.criteria, 'max_marks', r.max_marks, 'released', r.released_at is not null,
                  'slot', (select jsonb_build_object('at', sl.at, 'venue', sl.venue, 'examiner', sl.examiner, 'examiner_org', sl.examiner_org,
                              'panel', (select coalesce(jsonb_agg(st.full_name order by st.full_name), '[]'::jsonb) from public.staff st where st.id = any(sl.panel)))
                           from acad.project_slot sl where sl.review_id = r.id and sl.group_id = g.id),
                  'can_mark', v_mgr or v_guide or exists (select 1 from acad.project_slot sl where sl.review_id = r.id and sl.group_id = g.id and v_staff = any(sl.panel)),
                  'marks', (select coalesce(jsonb_agg(jsonb_build_object('student_id', k.student_id, 'scores', to_jsonb(k.scores), 'total', k.total,
                              'absent', k.absent, 'remark', k.remark, 'by', app.prj_staff_name(k.entered_by), 'at', k.updated_at)), '[]'::jsonb)
                           from acad.project_mark k where k.review_id = r.id and k.group_id = g.id
                             and (v_staff_reads or (v_member and r.released_at is not null and k.student_id = v_student))))
                  order by r.seq), '[]'::jsonb)
                from acad.project_review r where r.offering_id = o.id),
    'free', case when v_mgr then (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'adm', st.admission_no) order by st.full_name), '[]'::jsonb)
                from app.prj_eligible_set(o.id) e join public.student st on st.id = e
               where not exists (select 1 from acad.project_member m where m.offering_id = o.id and m.student_id = e and m.state = 'member')) end);
end $f$;

revoke all on function public.project_offering_get(bigint), public.project_group_get(bigint) from public, anon;
grant execute on function public.project_offering_get(bigint), public.project_group_get(bigint) to authenticated;

commit;
