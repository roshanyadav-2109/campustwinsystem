-- Ids beside the names that some functions give, so the person's photo can show there (owner, 27 Dec 2026).
-- Each function is its current definition with only id keys added to what it already returns: the same people, the same rows.

CREATE OR REPLACE FUNCTION public.club_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as materialized (
    select public.current_school_id() as school, app.current_year_id() as year, app._club_staff() as staff, app._club_me() as student,
           app._club_all() as sees_all, app._club_manager() as manager, public.is_higher_ed(public.current_school_id()) as he, app._club_last_year() as last_year),
  kids as materialized (select s.id, s.full_name from public.student s where s.id in (select app._club_kids())),
  cnt as materialized (
    select m.club_id, count(*) filter (where m.state = 'member')::int as members, count(*) filter (where m.state = 'asked')::int as asked
      from acad.club_member m, me where m.school_id = me.school and m.academic_year_id = me.year group by m.club_id),
  mine as materialized (select m.club_id, m.state, m.title from acad.club_member m, me where m.student_id = me.student and m.academic_year_id = me.year),
  stay as materialized (
    select m.club_id from acad.club_member m, me where m.student_id = me.student and m.academic_year_id = me.last_year and m.state = 'member'
       and not exists (select 1 from mine x where x.club_id = m.club_id)),
  theirs as materialized (
    select m.club_id, jsonb_agg(jsonb_build_object('name', k.full_name, 'title', m.title) order by k.full_name) as kids
      from acad.club_member m join kids k on k.id = m.student_id, me where m.academic_year_id = me.year and m.state = 'member' group by m.club_id),
  teach as materialized (
    select t.club_id, jsonb_agg(s.full_name order by s.full_name, s.id) as names, jsonb_agg(s.id order by s.full_name, s.id) as ids, bool_or(t.staff_id = me.staff) as runs
      from acad.club_teacher t join public.staff s on s.id = t.staff_id cross join me where t.school_id = me.school group by t.club_id),
  list as (
    select c.id, c.name, c.meets, coalesce(teach.names, '[]'::jsonb) as teachers, coalesce(teach.ids, '[]'::jsonb) as teacher_ids, coalesce(cnt.members, 0) as members, c.closed_at is not null as closed,
           coalesce(teach.runs, false) as runs, case when coalesce(teach.runs, false) then coalesce(cnt.asked, 0) end as waiting,
           mine.state, mine.title, stay.club_id is not null and app._club_fits(c.id, me.student) as stay, theirs.kids,
           case when me.student is not null then c.join_open and mine.state is distinct from 'member' and app._club_fits(c.id, me.student) end as open
      from acad.club c cross join me
      left join cnt on cnt.club_id = c.id left join teach on teach.club_id = c.id
      left join mine on mine.club_id = c.id left join stay on stay.club_id = c.id left join theirs on theirs.club_id = c.id
     where c.school_id = me.school
       and case
         when me.staff is not null then c.closed_at is null or me.sees_all or coalesce(teach.runs, false)
         when me.student is not null then c.closed_at is null and (mine.state in ('member', 'asked', 'refused') or app._club_fits(c.id, me.student))
         else c.closed_at is null and theirs.club_id is not null end)
  select jsonb_build_object(
    'can_add', me.manager, 'higher_ed', me.he, 'staff', me.staff is not null, 'student', me.student is not null,
    'can_propose', me.he and me.student is not null,
    'clubs', coalesce((select jsonb_agg(to_jsonb(list) order by (list.runs or coalesce(list.state, '') = 'member' or list.kids is not null) desc, list.closed, lower(list.name)) from list), '[]'::jsonb),
    'proposals', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'purpose', p.purpose, 'state', p.state, 'reason', p.reason, 'teacher_id', p.teacher_id,
                        'teacher', t.full_name, 'student', case when me.manager then s.full_name end, 'student_id', case when me.manager then s.id end, 'cls', case when me.manager then app._club_class(s.id, me.year) end) order by p.created_at desc)
                  from acad.club_proposal p join public.student s on s.id = p.student_id left join public.staff t on t.id = p.teacher_id
                 where p.school_id = me.school and me.he and ((me.manager and p.state = 'asked') or p.student_id = me.student)), '[]'::jsonb),
    'teachers', case when me.manager or (me.he and me.student is not null) then
                  coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from public.staff s
                             where s.school_id = me.school and s.left_on is null and s.role in ('subject_teacher', 'class_teacher', 'principal')), '[]'::jsonb) end)
  from me where me.school is not null and (me.staff is not null or me.student is not null or exists (select 1 from kids))
$function$;

CREATE OR REPLACE FUNCTION public.club_open(p_club bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c acad.club; v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_staff bigint := app._club_staff();
  v_me bigint := app._club_me(); v_runs boolean; v_all boolean; v_mgr boolean; v_he boolean; v_kids bigint[]; m acad.club_member; v_as text; v_inside boolean; v_full boolean; v_stay boolean := false;
  v_members int; v_viewers bigint[];
begin
  select * into c from acad.club where id = p_club and school_id = v_school;
  if c.id is null then return null; end if;
  v_runs := app._club_runs(p_club); v_all := app._club_all(); v_mgr := app._club_manager(); v_he := public.is_higher_ed(v_school);
  v_kids := array(select x.student_id from acad.club_member x where x.club_id = p_club and x.academic_year_id = v_year and x.state = 'member' and x.student_id in (select app._club_kids()));
  if v_me is not null then select * into m from acad.club_member where club_id = p_club and student_id = v_me and academic_year_id = v_year; end if;
  if v_runs then v_as := 'runs';
  elsif v_all then v_as := 'manager';
  elsif v_staff is not null then v_as := 'staff';
  elsif v_me is not null and c.closed_at is null and m.state = 'member' then v_as := 'member';
  elsif v_me is not null and c.closed_at is null and (m.id is not null or app._club_fits(p_club, v_me)) then v_as := 'student';
  elsif cardinality(v_kids) > 0 and c.closed_at is null then v_as := 'parent';
  else return null;
  end if;
  v_full := v_as in ('runs', 'manager');
  v_inside := v_full or v_as = 'member';
  select count(*) into v_members from acad.club_member where club_id = p_club and academic_year_id = v_year and state = 'member';
  if v_me is not null and m.id is null and c.closed_at is null then
    v_stay := exists (select 1 from acad.club_member x where x.club_id = p_club and x.student_id = v_me and x.academic_year_id = app._club_last_year() and x.state = 'member') and app._club_fits(p_club, v_me);
  end if;
  v_viewers := case when v_as = 'parent' then v_kids when v_as in ('member', 'student') then array[v_me] end;
  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'about', c.about, 'meets', c.meets, 'closed', c.closed_at is not null, 'as', v_as, 'higher_ed', v_he,
    'join_open', c.join_open, 'seats', c.seats, 'members_count', v_members,
    'can_manage', v_mgr, 'can_write', (v_runs or app._club_bearer(p_club)) and c.closed_at is null,
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from acad.club_teacher t join public.staff s on s.id = t.staff_id where t.club_id = p_club), '[]'::jsonb),
    'staff', case when v_mgr then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from public.staff s
                 where s.school_id = v_school and s.left_on is null and s.role in ('subject_teacher', 'class_teacher', 'principal')), '[]'::jsonb) end,
    'for_classes', to_jsonb(c.for_classes), 'for_programmes', to_jsonb(c.for_programmes), 'for_years', to_jsonb(c.for_years),
    'who', jsonb_build_object(
      'classes', coalesce((select jsonb_agg(k.name order by k.level) from public.class k where k.id = any(c.for_classes) and k.school_id = v_school), '[]'::jsonb),
      'programmes', coalesce((select jsonb_agg(p.name order by p.name) from public.programme p where p.id = any(c.for_programmes) and p.school_id = v_school), '[]'::jsonb),
      'years', to_jsonb(c.for_years)),
    'choices', case when v_runs then jsonb_build_object(
      'classes', case when not v_he then coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.level) from public.class k where k.school_id = v_school), '[]'::jsonb) else '[]'::jsonb end,
      'programmes', case when v_he then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from public.programme p where p.school_id = v_school), '[]'::jsonb) else '[]'::jsonb end,
      'years', case when v_he then coalesce((select jsonb_agg(distinct k.year_no order by k.year_no) from public.class k where k.school_id = v_school and k.year_no is not null), '[]'::jsonb) else '[]'::jsonb end) end,
    'my', case when v_me is not null then jsonb_build_object('state', m.state, 'reason', m.reason, 'title', m.title, 'stay', v_stay,
      'can_ask', c.closed_at is null and c.join_open and coalesce(m.state, 'none') in ('none', 'refused', 'left') and not v_stay and app._club_fits(p_club, v_me),
      'full', c.seats is not null and v_members >= c.seats) end,
    'kids', case when v_as = 'parent' then coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'title', x.title) order by s.full_name) from acad.club_member x join public.student s on s.id = x.student_id
                  where x.club_id = p_club and x.academic_year_id = v_year and x.student_id = any(v_kids)), '[]'::jsonb) end,
    'members', case when v_inside then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'student_id', s.id, 'name', s.full_name, 'cls', app._club_class(s.id, v_year), 'title', x.title) order by x.title is null, x.title, s.full_name)
                 from acad.club_member x join public.student s on s.id = x.student_id where x.club_id = p_club and x.academic_year_id = v_year and x.state = 'member'), '[]'::jsonb) end,
    'requests', case when v_full then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'student_id', s.id, 'name', s.full_name, 'cls', app._club_class(s.id, v_year), 'asked', x.asked_at) order by x.asked_at)
                 from acad.club_member x join public.student s on s.id = x.student_id where x.club_id = p_club and x.academic_year_id = v_year and x.state = 'asked'), '[]'::jsonb) end,
    'not_stayed', case when v_full then (select count(*) from acad.club_member x join public.student s on s.id = x.student_id and s.status = 'active'
                 where x.club_id = p_club and x.academic_year_id = app._club_last_year() and x.state = 'member'
                   and not exists (select 1 from acad.club_member y where y.club_id = p_club and y.student_id = x.student_id and y.academic_year_id = v_year)) end,
    'meetings', case when v_as in ('runs', 'manager', 'member', 'parent') then coalesce((
        select jsonb_agg(jsonb_build_object('id', t.id, 'date', t.on_date, 'time', to_char(t.starts_at, 'HH24:MI'), 'place', t.place, 'topic', t.topic, 'taken', t.taken_at is not null,
            'present', case when v_full then (select count(*) from acad.club_attendance a where a.meeting_id = t.id and a.present) end,
            'total', case when v_full then (select count(*) from acad.club_attendance a where a.meeting_id = t.id) end,
            'came', case when v_viewers is not null then coalesce((select jsonb_agg(jsonb_build_object('student_id', s.id, 'name', s.full_name, 'present', a.present) order by s.full_name)
                      from acad.club_attendance a join public.student s on s.id = a.student_id where a.meeting_id = t.id and a.student_id = any(v_viewers)), '[]'::jsonb) end)
          order by t.on_date desc, t.starts_at desc nulls last, t.id desc)
          from acad.club_meeting t where t.club_id = p_club and t.academic_year_id = v_year), '[]'::jsonb) end,
    'posts', case when v_inside then coalesce((
        select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'at', q.posted_at, 'by', coalesce(st.full_name, su.full_name), 'by_staff', st.id, 'by_student', su.id,
            'can_remove', coalesce(v_runs or q.by_staff = v_staff or (q.by_student = v_me and app._club_bearer(p_club)), false)) order by q.posted_at desc)
          from (select * from acad.club_post where club_id = p_club and removed_at is null order by posted_at desc limit 100) q
          left join public.staff st on st.id = q.by_staff left join public.student su on su.id = q.by_student), '[]'::jsonb) end,
    -- an event kept to a class or section is shown only to those it is for
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'date', e.start_date) order by e.start_date desc)
        from acad.club_event l join public.event e on e.id = l.event_id
       where l.club_id = p_club and (v_full or (e.class_id is null and e.section_id is null)
          or exists (select 1 from unnest(v_viewers) w where app._ev_fits(e.id, w)))), '[]'::jsonb),
    'pick_events', case when v_full and c.closed_at is null then coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'date', q.start_date) order by q.start_date)
        from (select e.id, e.title, e.start_date from public.event e where e.school_id = v_school and e.academic_year_id = v_year and e.event_type <> 'holiday'
                 and coalesce(e.end_date, e.start_date) >= app._ev_today() - 30 and not exists (select 1 from acad.club_event l where l.event_id = e.id)
               order by e.start_date limit 100) q), '[]'::jsonb) end,
    'years', case when v_full then coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name) order by y.start_date desc) from public.academic_year y
        where y.school_id = v_school and (y.id = v_year or exists (select 1 from acad.club_member x where x.club_id = p_club and x.academic_year_id = y.id))), '[]'::jsonb) end);
end $function$;

CREATE OR REPLACE FUNCTION public.event_sign_ups()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as materialized (select app._ev_keeper() as keeper, app.my_staff_id() as staff, app.my_guardian_id() as guardian, app.is_management() as mgmt),
  mine as materialized (select s.id, s.full_name from public.student s where s.id in (select app._ev_mine())),
  ev as materialized (
    select u.*, e.title, e.start_date, coalesce(e.end_date, e.start_date) as last_day,
           (me.keeper or (u.organiser_id is not null and u.organiser_id = me.staff)) as runs,
           (select count(*)::int from acad.event_guest g where g.event_id = u.event_id) as taken
      from acad.event_sign_up u join public.event e on e.id = u.event_id cross join me
     where u.school_id = public.current_school_id() and app.not_device()
       and (me.keeper or u.organiser_id = me.staff or me.mgmt or (e.class_id is null and e.section_id is null)
         or (e.class_id is not null and app.sees_class(e.class_id)) or (e.section_id is not null and app.sees_section(e.section_id))))
  select coalesce(jsonb_object_agg(ev.event_id::text, jsonb_build_object(
    'place', ev.place, 'starts', to_char(ev.starts_at, 'HH24:MI'), 'ends', to_char(ev.ends_at, 'HH24:MI'), 'seats', ev.seats, 'taken', case when ev.seats is not null or ev.runs then ev.taken end, 'join_by', ev.join_by,
    'students', ev.for_students, 'parents', ev.for_parents, 'open', ev.is_open and app._ev_today() <= coalesce(ev.join_by, ev.start_date), 'is_open', ev.is_open, 'over', ev.last_day < app._ev_today(), 'begun', ev.start_date <= app._ev_today(),
    'organiser', (select st.full_name from public.staff st where st.id = ev.organiser_id), 'organiser_id', case when ev.runs then ev.organiser_id end, 'organiser_staff', ev.organiser_id, 'runs', ev.runs, 'keeper', (select keeper from me),
    'people', coalesce((select jsonb_agg(jsonb_build_object('student_id', m.id, 'name', m.full_name, 'reg', g.id, 'came', g.came, 'said', g.said_at is not null) order by m.full_name)
                from mine m left join acad.event_guest g on g.event_id = ev.event_id and g.student_id = m.id and g.guardian_id is null
               where ev.for_students and (g.id is not null or app._ev_fits(ev.event_id, m.id))), '[]'::jsonb),
    'parent', case when ev.for_parents and (select guardian from me) is not null and exists (select 1 from mine m where app._ev_fits(ev.event_id, m.id))
                then coalesce((select jsonb_build_object('reg', g.id, 'came', g.came, 'said', g.said_at is not null) from acad.event_guest g where g.event_id = ev.event_id and g.guardian_id = (select guardian from me)), '{"reg": null}'::jsonb) end)), '{}'::jsonb)
  from ev
$function$;

CREATE OR REPLACE FUNCTION public.event_report(p_event bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app._ev_runs(p_event) then raise exception 'Only the person who runs the event sees its report'; end if;
  return (select jsonb_build_object('title', e.title, 'about', e.description, 'from', e.start_date, 'to', coalesce(e.end_date, e.start_date), 'place', u.place, 'starts', to_char(u.starts_at, 'HH24:MI'), 'ends', to_char(u.ends_at, 'HH24:MI'),
      'organiser', (select st.full_name from public.staff st where st.id = u.organiser_id), 'organiser_id', u.organiser_id, 'guests', u.guests, 'summary', u.summary, 'seats', u.seats,
      'for', case when e.section_id is not null then (select c.name || '-' || sec.name from public.section sec join public.class c on c.id = sec.class_id where sec.id = e.section_id) when e.class_id is not null then (select c.name from public.class c where c.id = e.class_id) end,
      'signed', (select count(*) from acad.event_guest g where g.event_id = p_event), 'came', (select count(*) from acad.event_guest g where g.event_id = p_event and g.came), 'parents_came', (select count(*) from acad.event_guest g where g.event_id = p_event and g.came and g.guardian_id is not null),
      'marked', (select count(*) from acad.event_guest g where g.event_id = p_event and g.came is not null),
      'answers', (select count(*) from acad.event_guest g where g.event_id = p_event and g.said_at is not null), 'rating', (select round(avg(g.rating), 1) from acad.event_guest g where g.event_id = p_event and g.said_at is not null),
      'ratings', (select jsonb_agg((select count(*) from acad.event_guest g where g.event_id = p_event and g.said_at is not null and g.rating = r) order by r desc) from generate_series(1, 5) r),
      -- words without names, in no order that gives the person away
      'comments', coalesce((select jsonb_agg(g.comment order by md5(g.comment)) from acad.event_guest g where g.event_id = p_event and g.comment is not null), '[]'::jsonb))
    from public.event e join acad.event_sign_up u on u.event_id = e.id where e.id = p_event);
end $function$;

CREATE OR REPLACE FUNCTION public.private_notices()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'as', q.me, 'title', q.title, 'body', q.body, 'sent', q.sent_at, 'parents', q.to_parents, 'taken_back', q.taken_back_at is not null,
      'student', s.full_name, 'number', case when q.me in ('sender', 'head') then coalesce(s.university_reg_no, s.admission_no) end, 'from', st.full_name, 'student_id', s.id, 'from_id', st.id,
      'read', case when q.me in ('student', 'guardian') then exists (select 1 from comms.private_notice_read r where r.notice_id = q.id and r.user_id = auth.uid()) end,
      'student_read', case when q.me in ('sender', 'head') then (select min(r.read_at) from comms.private_notice_read r where r.notice_id = q.id and r.as_role = 'student') end,
      'parent_read', case when q.me in ('sender', 'head') then (select min(r.read_at) from comms.private_notice_read r where r.notice_id = q.id and r.as_role = 'guardian') end) order by q.sent_at desc, q.id desc), '[]'::jsonb)
  from (select n.*, app._pn_as(n) as me from comms.private_notice n
         where n.school_id = public.current_school_id()
           and (n.sent_by = app.my_staff_id() or (app.my_staff_id() is not null and coalesce(app.is_head(), false)) or n.student_id in (select app.my_owned_students()))
         order by n.sent_at desc limit 300) q
  join public.student s on s.id = q.student_id left join public.staff st on st.id = q.sent_by
  where q.me is not null
$function$;

CREATE OR REPLACE FUNCTION public.project_home()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_student bigint := app.prj_me_student();
  v_list jsonb; v_create jsonb := null; v_can boolean;
begin
  if v_school is null or not coalesce(public.is_higher_ed(v_school), false) then return jsonb_build_object('on', false); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id, 'title', o.title, 'course', c.code || ' ' || c.name, 'credits', c.credits,
      'semester', s.kind, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'department', d.name, 'status', o.status,
      'coordinator', app.prj_staff_name(o.coordinator_id), 'coordinator_id', o.coordinator_id,
      'groups', (select count(*) from acad.project_group g where g.offering_id = o.id),
      'role', case when app.prj_manager(o.id) then 'manager'
                   when v_staff is not null and (exists (select 1 from acad.project_guide pg where pg.offering_id = o.id and pg.staff_id = v_staff)
                        or exists (select 1 from acad.project_group g where g.offering_id = o.id and v_staff in (g.guide_id, g.co_guide_id))) then 'guide'
                   when v_staff is not null and exists (select 1 from acad.project_slot sl join acad.project_group g on g.id = sl.group_id where g.offering_id = o.id and v_staff = any(sl.panel)) then 'panel'
                   when v_staff is not null then 'reader'
                   else 'student' end,
      'my_group', case when v_student is not null then (select m.group_id from acad.project_member m where m.offering_id = o.id and m.student_id = v_student and m.state = 'member') end)
      order by s.starts_on desc, o.title), '[]'::jsonb)
    into v_list
  from acad.project_offering o
  join acad.course c on c.id = o.course_id
  join public.semester s on s.id = o.semester_id
  left join public.department d on d.id = o.department_id
  where o.school_id = v_school and (
    app.prj_manager(o.id)
    or (v_staff is not null and (app.reads_accreditation()
        or exists (select 1 from acad.project_guide pg where pg.offering_id = o.id and pg.staff_id = v_staff)
        or exists (select 1 from acad.project_group g where g.offering_id = o.id and v_staff in (g.guide_id, g.co_guide_id))
        or exists (select 1 from acad.project_slot sl join acad.project_group g on g.id = sl.group_id where g.offering_id = o.id and v_staff = any(sl.panel))))
    or (v_student is not null and (exists (select 1 from acad.project_member m where m.offering_id = o.id and m.student_id = v_student) or app.prj_eligible(o.id, v_student))));

  v_can := v_staff is not null and (coalesce(app.is_admin_scope(), false) or exists (select 1 from app.my_headed_departments()) or exists (select 1 from app.my_dean_departments()));
  if v_can then
    v_create := jsonb_build_object(
      'courses', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.code || ' ' || c.name, 'kind', c.kind, 'department_id', c.department_id)
                    order by (c.kind = 'project') desc, c.code), '[]'::jsonb) from acad.course c where c.school_id = v_school),
      'semesters', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', y.name || ', ' || app.term_label(s.kind), 'current', s.is_current)
                    order by s.starts_on desc), '[]'::jsonb)
                    from public.semester s join public.academic_year y on y.id = s.academic_year_id
                    where s.school_id = v_school and s.ends_on >= app.prj_today() - 400),
      'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by d.name), '[]'::jsonb)
                    from public.department d where d.school_id = v_school and app.prj_creator(d.id)),
      'any_department', coalesce(app.is_admin_scope(), false));
  end if;
  return jsonb_build_object('on', true, 'offerings', v_list, 'create', v_create, 'staff', v_staff is not null, 'student', v_student is not null,
    'export', v_staff is not null and (coalesce(app.is_admin_scope(), false) or app.reads_accreditation() or exists (select 1 from app.my_headed_departments())));
end $function$;

CREATE OR REPLACE FUNCTION public.project_group_get(p_group bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'similarity_by', app.prj_staff_name(g.similarity_by), 'similarity_by_id', g.similarity_by, 'similarity_at', g.similarity_at,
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
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'domain', t.domain, 'by', app.prj_staff_name(t.staff_id), 'by_id', t.staff_id) order by t.title), '[]'::jsonb)
                from acad.project_topic t where t.offering_id = o.id and not exists (select 1 from acad.project_group x where x.topic_id = t.id and x.id <> g.id)),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.file_name, 'size', f.size_bytes, 'at', f.created_at, 'late', f.late,
                  'review', (select r.name from acad.project_review r where r.id = f.review_id),
                  'by', coalesce((select st.full_name from public.student st where st.id = f.by_student), app.prj_staff_name(f.by_staff)), 'by_student', f.by_student, 'by_staff', f.by_staff,
                  'mine', (v_student is not null and f.by_student = v_student) or (v_staff is not null and f.by_staff = v_staff))
                  order by f.created_at desc), '[]'::jsonb)
                from acad.project_file f where f.group_id = g.id),
    'logs', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'student', st.full_name, 'student_id', l.student_id, 'week_of', l.week_of, 'done', l.done,
                  'next', l.next_steps, 'comment', l.comment, 'comment_by', app.prj_staff_name(l.comment_by), 'comment_by_id', l.comment_by, 'comment_at', l.comment_at)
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
end $function$;

CREATE OR REPLACE FUNCTION public.announcement_comments(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := auth.uid(); v_sender boolean;
begin
  if v_uid is null or not app._ann_see(p_id) then raise exception 'Not allowed'; end if;
  v_sender := app._ann_sender(p_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.author_name, 'staff_id', p.staff_id, 'student_id', p.student_id, 'role', c.author_role, 'body', c.body, 'at', c.created_at,
                     'hidden', c.hidden, 'mine', c.user_id = v_uid) order by c.created_at)
                   from (select * from comms.announcement_comment where announcement_id = p_id and (v_sender or not hidden or user_id = v_uid)
                          order by created_at limit 200) c
                   left join public.profile p on p.id = c.user_id), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.cert_home()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c record; v_ids bigint[]; v_kind text; v_ed text; v_org uuid;
begin
  select array_agg(m.student_id), min(m.kind), min(m.edition), (array_agg(m.org_id))[1] into v_ids, v_kind, v_ed, v_org from desk._cert_mine() m;
  if v_ids is null then
    select * into c from desk._grv_me();
    return jsonb_build_object('can', false, 'reason', case when c.me_kind = 'parent' then 'parents' end);
  end if;
  return jsonb_build_object('can', true, 'on', v_org is not null, 'kind', v_kind, 'edition', v_ed,
    'writable', v_org is not null and desk.writable(v_org),
    'kinds', (select jsonb_agg(jsonb_build_object('key', k, 'label', desk._cert_label(k)) order by o) from unnest(desk._cert_kinds(v_ed)) with ordinality x(k, o)),
    'students', (select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name) order by st.full_name) from public.student st where st.id = any (v_ids)),
    'requests', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'student', st.full_name, 'student_id', st.id, 'kind', r.kind, 'label', desk._cert_label(r.kind), 'copies', r.copies, 'purpose', r.purpose,
        'status', r.status, 'fee', r.fee, 'fee_paid', case when r.bill_id is not null then (select b.status = 'paid' from fees.bill b where b.id = r.bill_id) end,
        'reply', r.reply, 'created_at', r.created_at, 'decided_at', r.decided_at,
        'ref', (select t.ref from desk.ticket t where t.id = r.ticket_id)) order by r.created_at desc)
      from (select * from desk.cert_request x where x.student_id = any (v_ids) order by x.created_at desc limit 50) r
      join public.student st on st.id = r.student_id), '[]'::jsonb),
    'certificates', coalesce((select jsonb_agg(jsonb_build_object(
        'id', ce.id, 'student', st.full_name, 'student_id', st.id, 'kind', ce.kind, 'label', desk._cert_label(ce.kind), 'number', ce.number, 'issued_on', ce.issued_on,
        'has_file', ce.file_key is not null, 'token', ce.verify_token) order by ce.issued_on desc, ce.id desc)
      from public.certificate ce join public.student st on st.id = ce.student_id
     where ce.student_id = any (v_ids) and ce.status = 'issued'), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.marks_for_approval()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when not app.is_principal() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'date', a.assessed_on, 'max', a.max_marks,
             'section', app.section_label(a.section_id), 'section_id', a.section_id, 'subject', sj.name,
             'by', sf.full_name, 'by_id', sf.id, 'at', a.submitted_at,
             'entered', (select count(*) from exam.mark m where m.assessment_id = a.id and (m.marks_obtained is not null or m.is_absent or m.grade is not null)),
             'size', (select count(*) from public.student_enrollment e where e.section_id = a.section_id and e.academic_year_id = a.academic_year_id))
             order by a.submitted_at)
      from exam.assessment a join public.subject sj on sj.id = a.subject_id
      left join public.staff sf on sf.id = a.submitted_by
     where a.school_id = public.current_school_id() and a.approval = 'submitted' and not a.is_published), '[]'::jsonb) end;
$function$;

CREATE OR REPLACE FUNCTION public.he_department_detail()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_school bigint := public.current_school_id(); v_sem bigint := app.he_current_semester(); v_res bigint := app.he_results_semester();
  v_year bigint := app.current_year_id(); v_min numeric; v_from date; v_to date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_secs bigint[] := array(select app.my_scope_sections());
begin
  if cardinality(v_secs) = 0 or v_sem is null then return null; end if;
  select attendance_minimum into v_min from public.school where id = v_school;
  select starts_on, least(ends_on, v_today) into v_from, v_to from public.semester where id = v_sem;
  return (
    with per as (   -- each student's attendance over every period marked this semester in the area's sections
      select a.student_id, min(a.section_id) section_id, count(*) n, 100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*) pct
        from acad.attendance_record a
       where a.school_id = v_school and a.section_id = any(v_secs) and a.on_date between v_from and v_to and a.period is not null
       group by a.student_id),
    low as (
      select p.*, st.full_name, coalesce(st.university_reg_no, st.admission_no) roll,
             (select btrim(coalesce(c.name, '') || ' ' || s.name) from public.section s left join public.class c on c.id = s.class_id where s.id = p.section_id) section
        from per p join public.student st on st.id = p.student_id
       where p.pct < coalesce(v_min, 75)),
    pr as (
      select r.course_id, count(*) n, count(*) filter (where r.passed) passed
        from exam.course_result r
       where r.school_id = v_school and r.semester_id = v_res and r.published_at is not null and r.counts and r.grade not like 'Audit%'
         and r.course_id in (select pc.course_id from acad.programme_course pc where pc.programme_id in (
               select distinct c.programme_id from public.section s join public.class c on c.id = s.class_id where s.id = any(v_secs)))
       group by r.course_id),
    teach as (
      select st.id teacher_id, st.full_name teacher, jsonb_agg(distinct jsonb_build_object(
               'subject', coalesce(co.code || ' ', '') || sb.name,
               'section', (select btrim(coalesce(c.name, '') || ' ' || s.name) from public.section s left join public.class c on c.id = s.class_id where s.id = ta.section_id),
               'part', ta.component)) items
        from public.teacher_allotment ta
        join public.staff st on st.id = ta.staff_id and st.left_on is null
        join public.subject sb on sb.id = ta.subject_id
        left join acad.course co on co.id = sb.course_id
       where ta.academic_year_id = v_year and ta.section_id = any(v_secs) and not ta.is_class_teacher
       group by st.id, st.full_name)
    select jsonb_build_object(
      'minimum', coalesce(v_min, 75),
      'students', (select count(*) from per),
      'average', (select round(avg(pct), 1) from per),
      'short_total', (select count(*) from low),
      'short', coalesce((select jsonb_agg(jsonb_build_object('id', l.student_id, 'name', l.full_name, 'roll', l.roll, 'section', l.section, 'pct', round(l.pct, 1))
                                          order by l.pct, l.full_name) from (select * from low order by pct, full_name limit 20) l), '[]'::jsonb),
      'results', case when exists (select 1 from pr) then jsonb_build_object(
          'appeared', (select sum(n) from pr), 'passed', (select sum(passed) from pr),
          'pass_pct', (select round(100.0 * sum(passed) / nullif(sum(n), 0), 1) from pr),
          'weakest', coalesce((select jsonb_agg(w order by w ->> 'pass_pct') from (
              select jsonb_build_object('label', coalesce(co.code || ' ', '') || co.name, 'pass_pct', round(100.0 * pr.passed / nullif(pr.n, 0), 1), 'failed', pr.n - pr.passed) w
                from pr join acad.course co on co.id = pr.course_id order by 100.0 * pr.passed / nullif(pr.n, 0), co.name limit 3) x), '[]'::jsonb)) end,
      'teaching', coalesce((select jsonb_agg(jsonb_build_object('teacher_id', t.teacher_id, 'teacher', t.teacher, 'items', t.items) order by t.teacher) from teach t), '[]'::jsonb))
  );
end $function$;

CREATE OR REPLACE FUNCTION public.he_warden_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'hostel', h.name,
      'beds', (select coalesce(sum(r.beds), 0) from ops.hostel_room r where r.hostel_id = h.id),
      'occupied', (select count(*) from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id
                    where r.hostel_id = h.id and a.from_date <= v_today and (a.to_date is null or a.to_date >= v_today)),
      'out_now', (select count(*) from ops.hostel_pass p where p.hostel_id = h.id and p.status = 'out'),
      'late', (select coalesce(jsonb_agg(jsonb_build_object('student_id', st.id, 'name', st.full_name, 'back_by', p.back_by) order by p.back_by), '[]'::jsonb)
                from ops.hostel_pass p join public.student st on st.id = p.student_id where p.hostel_id = h.id and p.status = 'out' and p.back_by < now()),
      'pending', (select count(*) from ops.hostel_pass p where p.hostel_id = h.id and p.status = 'pending')) order by h.name)
    from ops.hostel h where h.school_id = public.current_school_id() and coalesce(app.runs_hostel(h.id), false)
      and (h.warden_staff_id = app.my_staff_id() or app.has_access('hostel') or app.has_access('student_affairs'))), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.my_semester_registration(p_student bigint, p_semester bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('status', r.status, 'holds', r.holds, 'office_hold', r.office_hold, 'late', r.late, 'late_fine', r.late_fine, 'fine_charged', r.fine_invoice_id is not null,
    'registered_at', r.registered_at, 'approved_at', r.approved_at,
    'semester_no', r.semester_no, 'opens', s.registration_opens, 'closes', s.registration_closes, 'late_until', s.late_until, 'fine', s.late_fine, 'add_drop_until', s.add_drop_until,
    'blockers', case when r.status in ('open', 'held') then public.semester_reg_blockers(p_student, p_semester) end,
    'approved_by', (select full_name from public.staff where id = r.approved_by), 'approved_by_id', r.approved_by)
  from acad.semester_registration r join public.semester s on s.id = r.semester_id
  where r.semester_id = p_semester and r.student_id = p_student and r.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.runs_registration() or app.approves_registration(r.section_id));
$function$;

CREATE OR REPLACE FUNCTION public.research_list(p_mine boolean DEFAULT true)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_all boolean; v_money boolean; v_d bigint[]; v_me bigint := app.my_staff_id();
begin
  if not app.research_on() then return; end if;
  v_all := app.research_all(); v_money := app.research_money();
  v_d := array(select app.my_headed_departments() union select app.my_dean_departments());
  return query
  select (to_jsonb(i) - 'school_id' - 'proof_key' - 'amount' - 'decided_by' - 'entered_by' - 'student_id' - 'updated_at')
    || jsonb_build_object('department', d.name, 'has_proof', i.proof_key is not null, 'mine', m.mine, 'can_decide', app.research_can_decide(i.id),
        'can_change', m.mine and (i.state <> 'confirmed' or i.kind in ('project', 'consultancy', 'scholar', 'patent')),
        'money', v_money or m.mine, 'amount', case when v_money or m.mine then i.amount end,
        'entered', e.full_name, 'entered_id', e.id, 'decided', b.full_name, 'decided_id', b.id,
        'people', coalesce((select jsonb_agg(jsonb_build_object('staff_id', p.staff_id, 'name', coalesce(s.full_name, p.name), 'role', p.role) order by p.seq, p.id)
                            from acad.research_person p left join public.staff s on s.id = p.staff_id where p.item_id = i.id), '[]'::jsonb))
  from acad.research_item i
  cross join lateral (select i.entered_by = v_me or exists (select 1 from acad.research_person p where p.item_id = i.id and p.staff_id = v_me) mine) m
  left join public.department d on d.id = i.department_id left join public.staff e on e.id = i.entered_by left join public.staff b on b.id = i.decided_by
  where i.school_id = public.current_school_id()
    and case when p_mine then coalesce(m.mine, false) else v_all or i.department_id = any(v_d) end
  order by (i.state = 'waiting') desc, i.on_date desc, i.id desc limit 3000;
end $function$;

CREATE OR REPLACE FUNCTION public.thread_view(p_thread bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me record; t acad.course_thread; v_uid uuid := auth.uid(); v_mod boolean; v_locked boolean; v_out jsonb;
begin
  select * into me from app.board_thread(p_thread) limit 1;
  if me.role is null then raise exception 'You cannot open this thread'; end if;
  select * into t from acad.course_thread where id = p_thread;
  v_mod := me.role in ('teacher', 'lead', 'admin');
  v_locked := t.locked_until is not null and t.locked_until > now();
  select jsonb_build_object(
    'id', t.id, 'semester_id', t.semester_id, 'course_id', t.course_id,
    'course', (select c.code || ' ' || c.name from acad.course c where c.id = t.course_id),
    'title', t.title, 'body', t.body, 'kind', t.kind, 'week', t.week, 'tags', to_jsonb(t.tags),
    'author', app.board_name(t.author_student, t.author_staff, t.anonymous, me.role, t.author_uid = v_uid,
                exists (select 1 from acad.course_ta x where x.semester_id = t.semester_id and x.course_id = t.course_id and x.student_id = t.author_student)),
    'author_staff', case when not t.anonymous then t.author_staff end, 'author_student', case when not t.anonymous then t.author_student end,
    'mine', t.author_uid = v_uid, 'anonymous', t.anonymous, 'section_only', t.section_id is not null,
    'student_id', case when v_mod then t.author_student end,
    'pinned', t.pinned, 'closed', t.closed, 'hidden', t.hidden, 'hidden_reason', case when v_mod or t.author_uid = v_uid then t.hidden_reason end,
    'locked_until', t.locked_until, 'locked', v_locked, 'upvotes', t.upvotes, 'accepted_reply_id', t.accepted_reply_id,
    'voted', exists (select 1 from acad.course_vote v where v.uid = v_uid and v.thread_id = t.id),
    'created_at', t.created_at, 'role', me.role,
    'can_accept', t.author_uid = v_uid or me.role in ('teacher', 'ta'),
    'can_moderate', v_mod,
    'can_reply', not t.closed and not t.hidden and (v_mod or not v_locked),
    'flags', case when v_mod then (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'reply_id', f.reply_id, 'reason', f.reason, 'at', f.created_at) order by f.created_at), '[]'::jsonb)
                                   from acad.course_flag f where f.thread_id = t.id and f.resolved_at is null) else '[]'::jsonb end,
    'replies', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'body', case when r.hidden and not (v_mod or r.author_uid = v_uid) then null else r.body end,
        'author', app.board_name(r.author_student, r.author_staff, r.anonymous, me.role, r.author_uid = v_uid,
                    exists (select 1 from acad.course_ta x where x.semester_id = t.semester_id and x.course_id = t.course_id and x.student_id = r.author_student)),
        'author_staff', case when not r.anonymous then r.author_staff end, 'author_student', case when not r.anonymous then r.author_student end,
        'staff', r.author_staff is not null, 'mine', r.author_uid = v_uid, 'hidden', r.hidden,
        'student_id', case when v_mod then r.author_student end,
        'hidden_reason', case when v_mod or r.author_uid = v_uid then r.hidden_reason end,
        'upvotes', r.upvotes, 'voted', exists (select 1 from acad.course_vote v where v.uid = v_uid and v.reply_id = r.id),
        'accepted', r.id = t.accepted_reply_id, 'created_at', r.created_at)
        order by (r.id = t.accepted_reply_id) desc, r.created_at), '[]'::jsonb)
      from acad.course_reply r
      where r.thread_id = t.id and (not v_locked or v_mod or r.author_uid = v_uid)
        and (not r.hidden or v_mod or r.author_uid = v_uid)),
    'replies_held', case when v_locked and not v_mod then (select count(*) from acad.course_reply r where r.thread_id = t.id and r.author_uid <> v_uid) else 0 end)
  into v_out;
  return v_out;
end $function$;
