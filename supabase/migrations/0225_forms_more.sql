-- Forms, more:
--   1. One response per child: a parent with two children in the group answers once for each (the response carries the
--      child; results show the child's name and class). A student's own response carries them too.
--   2. Forms belong to an academic year (the current one by default); the forms a member of staff runs are listed by
--      year, and an old year's forms stay readable with their results.
--   3. Staff by job position: besides staff roles, a form can go to the holders of chosen positions (Dean, Head of
--      Department, Warden ... the institution's own titles), in schools and colleges alike.
begin;

alter table public.form add column if not exists academic_year_id bigint references public.academic_year(id) on delete set null;
alter table public.form add column if not exists staff_titles bigint[] not null default '{}';
alter table public.form_response add column if not exists student_id bigint references public.student(id) on delete cascade;
create index if not exists idx_form_year on public.form (school_id, academic_year_id);
create index if not exists idx_fk_form_response_student on public.form_response (student_id) where student_id is not null;

-- the year of the forms made so far: the year they were made in
update public.form f set academic_year_id = (
  select y.id from public.academic_year y where y.school_id = f.school_id
  order by (f.created_at::date between y.start_date and y.end_date) desc, y.is_current desc, y.start_date desc limit 1)
where f.academic_year_id is null;

-- the child of earlier responses: a student's own record; a parent's child in the class the response was counted under
update public.form_response r set student_id = p.student_id from public.profile p where p.id = r.user_id and r.role = 'student' and r.student_id is null and p.student_id is not null;
update public.form_response r set student_id = (
  select gs.student_id from public.profile p join public.guardian_student gs on gs.guardian_id = p.guardian_id
  join public.student_enrollment e on e.student_id = gs.student_id and e.section_id = r.section_id
  where p.id = r.user_id order by e.status = 'active' desc limit 1)
where r.role = 'guardian' and r.student_id is null and r.section_id is not null;

alter table public.form_response drop constraint if exists form_response_form_id_user_id_key;
create unique index if not exists uq_form_response_person on public.form_response (form_id, user_id, (coalesce(student_id, 0)));

-- who I am here, for forms: role, my students' sections, my staff role and my positions
drop function if exists app.form_me();
create function app.form_me() returns table (role text, sections bigint[], staff_role text, staff_titles bigint[])
language sql stable security definer set search_path = '' as $$
  select case when app.my_staff_id() is not null then 'staff' when app.my_guardian_id() is not null then 'guardian' when app.me_student() is not null then 'student' end,
    array(select e.section_id from public.student_enrollment e where e.student_id in (select app.my_owned_students()) and e.status = 'active' and e.academic_year_id = app.current_year_id()),
    (select s.role::text from public.staff s where s.id = app.my_staff_id()),
    array(select sp.title_id from public.staff_position sp join public.position_title t on t.id = sp.title_id and t.active
          where sp.staff_id = app.my_staff_id() and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date
            and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date));
$$;

-- a member of staff is in the form's staff group
create or replace function app.form_staff_in(p_roles text[], p_titles bigint[], p_role text, p_mine bigint[]) returns boolean
language sql immutable as $$
  select (cardinality(p_roles) = 0 and cardinality(p_titles) = 0) or p_role = any(p_roles) or p_mine && p_titles;
$$;

-- a parent's children the form is for (on the rolls this year, in the form's sections)
create or replace function app.form_children(p_form bigint) returns table (student_id bigint, full_name text, section_id bigint)
language sql stable security definer set search_path = '' as $$
  select distinct on (st.id) st.id, st.full_name, e.section_id
  from public.form f
  join public.guardian_student gs on gs.guardian_id = app.my_guardian_id()
  join public.student st on st.id = gs.student_id
  join public.student_enrollment e on e.student_id = st.id and e.status = 'active' and e.academic_year_id = app.current_year_id()
  where f.id = p_form and f.school_id = public.current_school_id() and f.to_guardians and app.my_staff_id() is null
    and (cardinality(f.section_ids) = 0 or e.section_id = any(f.section_ids))
  order by st.id;
$$;

create or replace function app.form_for_me(p_form bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.form f cross join app.form_me() m
    where f.id = p_form and f.school_id = public.current_school_id() and f.published
      and ((m.role = 'staff' and f.to_staff and app.form_staff_in(f.staff_roles, f.staff_titles, m.staff_role, m.staff_titles))
        or (m.role = 'student' and f.to_students and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids))
        or (m.role = 'guardian' and f.to_guardians and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids))));
$$;
revoke all on function app.form_me(), app.form_children(bigint), app.form_for_me(bigint) from public, anon;
grant execute on function app.form_me(), app.form_children(bigint), app.form_for_me(bigint), app.form_staff_in(text[], bigint[], text, bigint[]) to authenticated;

-- the positions a form can go to (the form builder)
create or replace function public.form_positions() returns table (id bigint, name text)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name from public.position_title t
  where t.school_id = public.current_school_id() and t.active and coalesce(app.is_admin_scope(), false)
  order by t.sort, t.name;
$$;
revoke all on function public.form_positions() from public, anon;
grant execute on function public.form_positions() to authenticated;

create or replace function public.save_form(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint := p_id; v_reach bigint[] := app.form_reach(); q jsonb; i int := 0; v_kind text; v_cfg jsonb; v_min int; v_max int;
  v_secs bigint[] := array(select jsonb_array_elements_text(coalesce(p -> 'section_ids', '[]'::jsonb))::bigint);
  v_roles text[] := array(select jsonb_array_elements_text(coalesce(p -> 'staff_roles', '[]'::jsonb)));
  v_titles bigint[] := array(select distinct jsonb_array_elements_text(coalesce(p -> 'staff_titles', '[]'::jsonb))::bigint);
  v_year bigint := nullif(p ->> 'academic_year_id', '')::bigint;
  v_st boolean := coalesce((p ->> 'to_students')::boolean, false); v_gu boolean := coalesce((p ->> 'to_guardians')::boolean, false); v_sf boolean := coalesce((p ->> 'to_staff')::boolean, false);
  v_admin boolean := coalesce(app.is_admin_scope(), false);
begin
  if app.my_staff_id() is null then raise exception 'Only staff can make forms'; end if;
  if v_id is not null and not app.can_manage_form(v_id) then raise exception 'Unknown form'; end if;
  if v_id is not null then perform 1 from public.form where id = v_id for update; end if;
  if nullif(p ->> 'closes_at', '') is not null and (nullif(p ->> 'closes_at', '')::timestamptz) <= coalesce(nullif(p ->> 'opens_at', '')::timestamptz, now()) then raise exception 'The closing time must be after the opening time'; end if;
  if exists (select 1 from unnest(v_roles) x where x not in ('subject_teacher', 'class_teacher', 'principal', 'office', 'transport')) then raise exception 'Unknown staff role'; end if;
  if exists (select 1 from unnest(v_titles) x where not exists (select 1 from public.position_title t where t.id = x and t.school_id = v_school)) then raise exception 'Unknown position'; end if;
  if v_year is not null and not exists (select 1 from public.academic_year y where y.id = v_year and y.school_id = v_school) then raise exception 'Unknown academic year'; end if;
  if jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) > 100 then raise exception 'Up to 100 questions'; end if;
  if not v_admin then
    if cardinality(v_reach) = 0 then raise exception 'Forms are made by the office, the principal, the examinations department, Deans, Heads of Department and class teachers'; end if;
    if v_sf and not coalesce((select to_staff from public.form where id = v_id), false) then raise exception 'Only the office or the principal can send a form to staff'; end if;
    if cardinality(v_secs) = 0 then raise exception 'Choose the sections it goes to'; end if;
    -- sections already on the form stay allowed (the creator's area may have changed since)
    if not (v_secs <@ (v_reach || coalesce((select section_ids from public.form where id = v_id), '{}'))) then raise exception 'You can send forms only to the sections in your area'; end if;
    -- positions are chosen by the office or the principal; a form already going to them keeps them
    if cardinality(v_titles) > 0 and not (v_titles <@ coalesce((select staff_titles from public.form where id = v_id), '{}')) then raise exception 'Only the office or the principal can send a form to positions'; end if;
  end if;
  if not (v_st or v_gu or v_sf) then raise exception 'Choose who it goes to: students, parents or staff'; end if;
  if exists (select 1 from unnest(v_secs) s where not exists (select 1 from public.section x where x.id = s and x.school_id = v_school)) then raise exception 'Unknown section'; end if;
  if jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) = 0 then raise exception 'Add at least one question'; end if;
  if v_id is null then
    insert into public.form (school_id, title, to_students, to_guardians, to_staff, created_by, academic_year_id)
    values (v_school, left(btrim(coalesce(p ->> 'title', '')), 160), v_st, v_gu, v_sf, app.my_staff_id(), coalesce(v_year, app.current_year_id())) returning id into v_id;
  end if;
  update public.form set title = left(btrim(coalesce(p ->> 'title', '')), 160), description = left(nullif(btrim(coalesce(p ->> 'description', '')), ''), 2000),
    to_students = v_st, to_guardians = v_gu, to_staff = v_sf, section_ids = v_secs, staff_roles = v_roles, staff_titles = case when v_sf then v_titles else '{}' end,
    academic_year_id = coalesce(v_year, academic_year_id, app.current_year_id()),
    anonymous = case when published or exists (select 1 from public.form_response r where r.form_id = v_id) then anonymous else coalesce((p ->> 'anonymous')::boolean, false) end,
    editable = coalesce((p ->> 'editable')::boolean, true), opens_at = coalesce(nullif(p ->> 'opens_at', '')::timestamptz, now()), closes_at = nullif(p ->> 'closes_at', '')::timestamptz,
    done_message = left(nullif(btrim(coalesce(p ->> 'done_message', '')), ''), 1000)
  where id = v_id;
  if (select title from public.form where id = v_id) = '' then raise exception 'Give the form a title'; end if;
  if exists (select 1 from public.form_response where form_id = v_id) then return v_id; end if;   -- answered: the questions stay
  delete from public.form_question where form_id = v_id;
  for q in select * from jsonb_array_elements(p -> 'questions') loop
    i := i + 1; v_kind := q ->> 'kind'; v_cfg := '{}'::jsonb;
    if v_kind is null or v_kind not in ('single', 'multi', 'dropdown', 'text', 'paragraph', 'number', 'date', 'scale', 'grid') then raise exception 'Question %: unknown kind', i; end if;
    if nullif(btrim(q ->> 'prompt'), '') is null then raise exception 'Question %: write the question', i; end if;
    if v_kind in ('single', 'multi', 'dropdown', 'grid') and (jsonb_typeof(q -> 'options') is distinct from 'array' or jsonb_array_length(q -> 'options') < 2 or jsonb_array_length(q -> 'options') > 50
        or exists (select 1 from jsonb_array_elements(q -> 'options') x where jsonb_typeof(x) <> 'string' or btrim(x #>> '{}') = '' or char_length(x #>> '{}') > 300)) then
      raise exception 'Question %: give 2 to 50 choices (each a short text)', i;
    end if;
    if v_kind = 'scale' then
      v_min := coalesce(nullif(q -> 'config' ->> 'min', '')::int, 1); v_max := coalesce(nullif(q -> 'config' ->> 'max', '')::int, 5);
      if v_min not in (0, 1) or v_max not between 2 and 10 then raise exception 'Question %: the scale runs from 0 or 1 up to 2 to 10', i; end if;
      v_cfg := jsonb_build_object('min', v_min, 'max', v_max, 'low', left(coalesce(q -> 'config' ->> 'low', ''), 60), 'high', left(coalesce(q -> 'config' ->> 'high', ''), 60));
    elsif v_kind = 'grid' then
      if jsonb_typeof(q -> 'config' -> 'rows') is distinct from 'array' or jsonb_array_length(q -> 'config' -> 'rows') not between 1 and 20
         or exists (select 1 from jsonb_array_elements(q -> 'config' -> 'rows') x where jsonb_typeof(x) <> 'string' or btrim(x #>> '{}') = '' or char_length(x #>> '{}') > 200) then raise exception 'Question %: give 1 to 20 rows (each a short text)', i; end if;
      v_cfg := jsonb_build_object('rows', q -> 'config' -> 'rows');
    end if;
    if not app.test_image_ok(v_school, nullif(q ->> 'image_url', '')) then raise exception 'Question %: the picture did not upload; add it again', i; end if;
    insert into public.form_question (school_id, form_id, seq, kind, prompt, hint, options, config, required, section_title, section_note, image_url)
    values (v_school, v_id, i, v_kind, left(btrim(q ->> 'prompt'), 4000), left(nullif(btrim(coalesce(q ->> 'hint', '')), ''), 1000),
            case when v_kind in ('single', 'multi', 'dropdown', 'grid') then q -> 'options' else '[]'::jsonb end, v_cfg, coalesce((q ->> 'required')::boolean, false),
            left(nullif(btrim(coalesce(q ->> 'section_title', '')), ''), 200), left(nullif(btrim(coalesce(q ->> 'section_note', '')), ''), 1000), nullif(q ->> 'image_url', ''));
  end loop;
  return v_id;
end $$;

-- the forms for me; a parent sees, per form, each child and whether they have answered for them
drop function if exists public.my_forms();
create function public.my_forms()
returns table (id bigint, title text, description text, opens_at timestamptz, closes_at timestamptz, answered boolean, editable boolean, anonymous boolean, open boolean, children jsonb)
language sql stable security definer set search_path = '' as $$
  with m as (select * from app.form_me()),
  fs as (
    select f.* from public.form f cross join m
    where f.school_id = public.current_school_id() and f.published and (f.closes_at is null or f.closes_at > now() - interval '30 days')
      and ((m.role = 'staff' and f.to_staff and app.form_staff_in(f.staff_roles, f.staff_titles, m.staff_role, m.staff_titles))
        or (m.role = 'student' and f.to_students and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids))
        or (m.role = 'guardian' and f.to_guardians and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids)))),
  kids as (
    select fs.id fid, jsonb_agg(jsonb_build_object('id', c.student_id, 'name', c.full_name,
             'answered', exists (select 1 from public.form_response r where r.form_id = fs.id and r.user_id = (select auth.uid()) and r.student_id = c.student_id)) order by c.full_name) ch
    from fs cross join m cross join lateral app.form_children(fs.id) c where m.role = 'guardian' group by fs.id)
  select fs.id, fs.title, fs.description, fs.opens_at, fs.closes_at,
    case when k.ch is not null then not exists (select 1 from jsonb_array_elements(k.ch) x where not (x ->> 'answered')::boolean)
         else exists (select 1 from public.form_response r where r.form_id = fs.id and r.user_id = (select auth.uid())) end,
    fs.editable, fs.anonymous, now() >= fs.opens_at and (fs.closes_at is null or now() <= fs.closes_at), k.ch
  from fs left join kids k on k.fid = fs.id
  order by (now() >= fs.opens_at and (fs.closes_at is null or now() <= fs.closes_at)) desc, fs.opens_at desc limit 100;
$$;

-- one form to fill; for a parent, for one child (the first not answered when none is named)
drop function if exists public.open_form(bigint);
create function public.open_form(p_id bigint, p_student bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.form; v_kids jsonb; v_child bigint;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id();
  if f.id is null or not (app.form_for_me(p_id) or app.can_manage_form(p_id)) then raise exception 'This form is not for you'; end if;
  if now() < f.opens_at and not app.can_manage_form(p_id) then raise exception 'This form opens on %', to_char(f.opens_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'); end if;
  if (select role from app.form_me()) = 'guardian' then
    select jsonb_agg(jsonb_build_object('id', c.student_id, 'name', c.full_name,
             'answered', exists (select 1 from public.form_response r where r.form_id = p_id and r.user_id = (select auth.uid()) and r.student_id = c.student_id)) order by c.full_name)
      into v_kids from app.form_children(p_id) c;
    select (x ->> 'id')::bigint into v_child from jsonb_array_elements(coalesce(v_kids, '[]'::jsonb)) x
     order by ((x ->> 'id')::bigint = p_student) desc, (x ->> 'answered')::boolean, x ->> 'name' limit 1;
  elsif (select role from app.form_me()) = 'student' then
    v_child := app.me_student();
  end if;
  return to_jsonb(f) - 'section_ids' - 'staff_roles' - 'staff_titles' - 'created_by' || jsonb_build_object(
    'open', f.published and now() >= f.opens_at and (f.closes_at is null or now() <= f.closes_at), 'not_yet', now() < f.opens_at, 'preview', not f.published or not app.form_for_me(p_id),
    'children', v_kids, 'child', case when v_kids is not null then v_child end,
    'mine', (select r.answers from public.form_response r where r.form_id = p_id and r.user_id = (select auth.uid()) and coalesce(r.student_id, 0) = coalesce(case when v_kids is not null or v_child is not null then v_child end, 0)),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'hint', q.hint, 'options', q.options, 'config', q.config, 'required', q.required,
                 'section_title', q.section_title, 'section_note', q.section_note, 'image_url', q.image_url) order by q.seq) from public.form_question q where q.form_id = p_id), '[]'::jsonb));
end $$;

drop function if exists public.submit_form(bigint, jsonb);
create function public.submit_form(p_id bigint, p_answers jsonb, p_student bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.form; m record; q public.form_question; v jsonb; v_clean jsonb := '{}'::jsonb; v_old public.form_response; v_child bigint; v_sec bigint; v_n int;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id() for share;
  if f.id is null or not app.form_for_me(p_id) then raise exception 'This form is not for you'; end if;
  if now() < f.opens_at or (f.closes_at is not null and now() > f.closes_at) then raise exception 'This form is not open'; end if;
  select * into m from app.form_me();
  if m.role = 'guardian' then
    select count(*) into v_n from app.form_children(p_id);
    select c.student_id, c.section_id into v_child, v_sec from app.form_children(p_id) c where c.student_id = p_student or (p_student is null and v_n = 1);
    if v_child is null then raise exception '%', case when v_n > 1 then 'Choose which child this answer is for' else 'This form is not for your child' end; end if;
  elsif m.role = 'student' then
    v_child := app.me_student();
    v_sec := coalesce((select x from unnest(m.sections) x where x = any(f.section_ids) limit 1), m.sections[1]);
  end if;
  select * into v_old from public.form_response where form_id = p_id and user_id = (select auth.uid()) and coalesce(student_id, 0) = coalesce(v_child, 0);
  if v_old.id is not null and not f.editable then raise exception 'You have already answered this form%', case when m.role = 'guardian' then ' for this child' else '' end; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' or octet_length(p_answers::text) > 100000 then raise exception 'The answers are too long'; end if;
  if exists (select 1 from jsonb_object_keys(coalesce(p_answers, '{}'::jsonb)) k where not exists (select 1 from public.form_question fq where fq.form_id = p_id and fq.id::text = k)) then
    raise exception 'This form was changed after you opened it: reload the page and answer again';
  end if;
  for q in select * from public.form_question where form_id = p_id order by seq loop
    v := p_answers -> q.id::text;
    if v is not null and (v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0)) then v := null; end if;
    if v is not null and (not app.form_answer_ok(q.kind, q.options, q.config, v)
        or (q.kind = 'multi' and (select count(*) <> count(distinct x) from jsonb_array_elements(v) x))
        or (q.kind = 'number' and abs((v #>> '{}')::numeric) > 1e12)
        or (q.kind = 'date' and (v #>> '{}') !~ '^(19|20)\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$')) then raise exception 'Question % has an answer that does not fit', q.seq; end if;
    if q.required and (v is null or (q.kind = 'grid' and exists (select 1 from jsonb_array_elements(v) x where x = 'null'::jsonb))) then raise exception 'Question % is required', q.seq; end if;
    if v is not null then v_clean := v_clean || jsonb_build_object(q.id::text, v); end if;
  end loop;
  insert into public.form_response (school_id, form_id, user_id, role, section_id, student_id, answers)
  values (f.school_id, p_id, (select auth.uid()), m.role, v_sec, v_child, v_clean)
  on conflict (form_id, user_id, (coalesce(student_id, 0))) do update set answers = excluded.answers, section_id = excluded.section_id, updated_at = now();
end $$;

-- the forms a member of staff made, by academic year (the current one unless named)
drop function if exists public.forms_i_run();
create function public.forms_i_run(p_year bigint default null)
returns table (id bigint, title text, published boolean, opens_at timestamptz, closes_at timestamptz, responses int, anonymous boolean, audience text, academic_year_id bigint)
language sql stable security definer set search_path = '' as $$
  select f.id, f.title, f.published, f.opens_at, f.closes_at, (select count(*)::int from public.form_response r where r.form_id = f.id), f.anonymous,
    concat_ws(', ', case when f.to_students then 'students' end, case when f.to_guardians then 'parents' end,
              case when f.to_staff then 'staff' || case when cardinality(f.staff_titles) > 0 then ' (' || cardinality(f.staff_titles) || ' position' || case when cardinality(f.staff_titles) > 1 then 's' else '' end || ')' else '' end end)
    || case when cardinality(f.section_ids) > 0 then ' of ' || cardinality(f.section_ids) || ' section' || case when cardinality(f.section_ids) > 1 then 's' else '' end else '' end,
    f.academic_year_id
  from public.form f
  where f.school_id = public.current_school_id() and app.can_manage_form(f.id)
    and coalesce(f.academic_year_id, 0) = coalesce(p_year, app.current_year_id(), 0)
  order by f.created_at desc limit 200;
$$;

-- each response a page at a time, with the child a parent answered for (not for an anonymous form)
drop function if exists public.form_rows(bigint, int, int);
create function public.form_rows(p_id bigint, p_offset int default 0, p_limit int default 200)
returns table (name text, role text, section text, child text, at timestamptz, answers jsonb, total int)
language plpgsql stable security definer set search_path = '' as $$
declare f public.form;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id();
  if f.id is null or not app.can_manage_form(p_id) or f.anonymous then return; end if;
  return query
  select coalesce(p.full_name, 'Unknown'), r.role, (select c.name || '-' || s.name from public.section s join public.class c on c.id = s.class_id where s.id = r.section_id),
    case when r.role = 'guardian' then (select st.full_name from public.student st where st.id = r.student_id) end, r.updated_at, r.answers,
    (count(*) over ())::int
  from public.form_response r left join public.profile p on p.id = r.user_id
  where r.form_id = p_id order by r.submitted_at, r.id offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;

revoke all on function public.save_form(bigint, jsonb), public.my_forms(), public.open_form(bigint, bigint), public.submit_form(bigint, jsonb, bigint),
  public.forms_i_run(bigint), public.form_rows(bigint, int, int) from public, anon;
grant execute on function public.save_form(bigint, jsonb), public.my_forms(), public.open_form(bigint, bigint), public.submit_form(bigint, jsonb, bigint),
  public.forms_i_run(bigint), public.form_rows(bigint, int, int) to authenticated;
commit;
notify pgrst, 'reload schema';
