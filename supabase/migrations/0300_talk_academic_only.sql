-- 0300: TALK is for students and academic staff only; office and administrative staff are not part of it.
CREATE OR REPLACE FUNCTION app.talk_me()
 RETURNS TABLE(space_id bigint, is_uni boolean, kind text, campus_id bigint, staff_id bigint, student_id bigint, can_read boolean, can_post boolean, mod_all boolean, mod_campus bigint, is_admin boolean, reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); s public.school; sp public.talk_space; v_role text; v_staff bigint; v_stu bigint;
  v_types text[]; v_all boolean := false; v_campus bigint; v_admin boolean := false; v_kind text; v_read boolean := false; v_post boolean := false;
  v_reason text; v_app_all boolean; v_app_campus bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_school is null then return; end if;
  select * into s from public.school x where x.id = v_school;
  select * into sp from public.talk_space x
   where (s.university_id is not null and x.university_id = s.university_id) or (s.university_id is null and x.school_id = s.id);
  if sp.id is null then return; end if;   -- schools have no TALK (talk_ensure never makes one)
  v_role := app.my_role()::text;
  if v_role = 'staff' then
    v_staff := app.my_staff_id();
    if v_staff is null then return; end if;
    v_kind := 'staff';
    -- TALK is for students and academic people only (owner, 30 Nov 2026): teachers, the principal,
    -- and academic positions. Office, accounts, transport, support, management and other
    -- administrative staff are not part of TALK, even if named moderator.
    if not exists (select 1 from public.staff st where st.id = v_staff and st.role::text in ('subject_teacher', 'class_teacher', 'principal'))
       and not (coalesce(app.my_access_types(), '{}') && array['head', 'deputy_head', 'dean', 'dept_head', 'programme_coord', 'faculty',
                'advisor', 'student_affairs', 'exams_head', 'exams_deputy', 'accreditation', 'evaluator', 'moderator']) then
      return query select sp.id, s.university_id is not null, 'staff'::text, v_school, v_staff, null::bigint, false, false, false, null::bigint, false,
        'TALK is for students and academic staff.'::text;
      return;
    end if;
  elsif v_role = 'student' then
    select m.student_id into v_stu from public.current_membership() m where m.role = 'student' limit 1;
    v_stu := coalesce(v_stu, app.me_student());
    if v_stu is null or not exists (select 1 from public.student st where st.id = v_stu and st.school_id = v_school and coalesce(st.status, 'active') = 'active') then return; end if;
    v_kind := 'student';
  else
    return;   -- parents are not part of TALK
  end if;

  if v_kind = 'staff' then
    v_types := coalesce(app.my_access_types(), '{}');
    if coalesce(app.is_admin_scope(), false) or v_types && array['governing', 'head', 'deputy_head', 'registrar', 'student_affairs', 'dean', 'dept_head'] then
      v_campus := v_school;
    end if;
    if s.university_id is null then
      v_all := v_campus is not null;
      v_admin := coalesce(app.is_admin_scope(), false) or v_types && array['governing', 'head', 'deputy_head', 'registrar'];
    else
      -- the university's central admins, and university-wide positions, act for every campus
      if exists (select 1 from public.profile p where p.id = auth.uid() and p.university_id = s.university_id)
         and (coalesce(app.is_admin_scope(), false) or v_types && array['governing', 'head', 'deputy_head', 'registrar']) then
        v_all := true; v_admin := true;
      end if;
      if exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id join public.school ps on ps.id = p.school_id
                 where p.staff_id = v_staff and t.scope_level = 'university' and ps.university_id = s.university_id
                   and p.starts_on <= v_today and (p.ends_on is null or p.ends_on >= v_today)
                   and t.access_type in ('governing', 'head', 'deputy_head', 'registrar', 'student_affairs', 'dean')) then
        v_all := true;
        if exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id join public.school ps on ps.id = p.school_id
                   where p.staff_id = v_staff and t.scope_level = 'university' and ps.university_id = s.university_id
                     and p.starts_on <= v_today and (p.ends_on is null or p.ends_on >= v_today)
                     and t.access_type in ('governing', 'head', 'registrar')) then
          v_admin := true;
        end if;
      end if;
    end if;
  end if;

  -- moderators the admin named
  select bool_or(m.campus_id is null), min(m.campus_id) into v_app_all, v_app_campus from public.talk_moderator m
   where m.space_id = sp.id and ((v_staff is not null and m.staff_id = v_staff) or (v_stu is not null and m.student_id = v_stu));
  if coalesce(v_app_all, false) then v_all := true;
  elsif v_app_campus is not null and v_campus is null then v_campus := v_app_campus; end if;

  if v_kind = 'staff' then v_read := sp.staff_on or v_all or v_campus is not null or v_admin;
  elsif v_kind = 'student' then v_read := sp.students_on or v_all or v_campus is not null;
  end if;
  v_post := v_read;
  v_reason := case when v_read then null
    when v_kind = 'student' then 'TALK is not open to students here.'
    else 'TALK is not open to staff here.' end;
  return query select sp.id, s.university_id is not null, v_kind, v_school, v_staff, v_stu, v_read, v_post, v_all, v_campus, v_admin, v_reason;
end $function$
;
