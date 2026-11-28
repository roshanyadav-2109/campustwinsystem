-- Forms and surveys for the institution (not tied to a subject): a cleanliness survey, a canteen or hostel feedback, an
-- event sign-up, a parents' meeting slot. Sent to a group: students and/or parents of chosen classes (or all), and/or
-- staff (all or chosen roles). Anyone in the group opens it from Forms or from its link. Optionally anonymous (who
-- answered what is never shown, only that the group responded and the summary).
-- Who creates: the office and principal for anyone; the examinations department, Deans, Heads of Department,
-- programme coordinators and class teachers for the students and parents of the sections in their area.
begin;

create table if not exists public.form (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 160),
  description text check (description is null or char_length(description) <= 2000),
  to_students boolean not null default false,
  to_guardians boolean not null default false,
  to_staff    boolean not null default false,
  section_ids bigint[] not null default '{}',          -- students/parents of these sections (empty: all)
  staff_roles text[] not null default '{}',             -- staff with these roles (empty: all staff)
  anonymous   boolean not null default false,
  editable    boolean not null default true,            -- a response can be changed until the form closes
  opens_at    timestamptz not null default now(),
  closes_at   timestamptz,
  published   boolean not null default false,
  done_message text check (done_message is null or char_length(done_message) <= 1000),
  created_by  bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (to_students or to_guardians or to_staff),
  check (closes_at is null or closes_at > opens_at)
);
create index if not exists idx_form_school on public.form (school_id, published);
create index if not exists idx_fk_form_created_by on public.form (created_by) where created_by is not null;

create table if not exists public.form_question (
  id        bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  form_id   bigint not null references public.form(id) on delete cascade,
  seq       int not null,
  kind      text not null check (kind in ('single', 'multi', 'dropdown', 'text', 'paragraph', 'number', 'date', 'scale', 'grid')),
  prompt    text not null check (char_length(prompt) between 1 and 4000),
  hint      text check (hint is null or char_length(hint) <= 1000),
  options   jsonb not null default '[]'::jsonb,
  config    jsonb not null default '{}'::jsonb,
  required  boolean not null default false,
  section_title text check (section_title is null or char_length(section_title) <= 200),
  section_note  text check (section_note is null or char_length(section_note) <= 1000),
  image_url text check (image_url is null or (image_url ~ '^https://' and char_length(image_url) <= 500))
);
create index if not exists idx_form_question_form on public.form_question (form_id, seq);

create table if not exists public.form_response (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  form_id     bigint not null references public.form(id) on delete cascade,
  user_id     uuid not null,
  role        text not null check (role in ('student', 'guardian', 'staff')),
  section_id  bigint references public.section(id) on delete set null,
  answers     jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (form_id, user_id)
);
create index if not exists idx_fk_form_response_section on public.form_response (section_id) where section_id is not null;

do $$ declare t text; begin
  foreach t in array array['form', 'form_question', 'form_response'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- who I am here, for forms: role and the sections of my students (my own, or my children's)
create or replace function app.form_me() returns table (role text, sections bigint[], staff_role text)
language sql stable security definer set search_path = '' as $$
  select case when app.my_staff_id() is not null then 'staff' when app.my_guardian_id() is not null then 'guardian' when app.me_student() is not null then 'student' end,
    array(select e.section_id from public.student_enrollment e where e.student_id in (select app.my_owned_students()) and e.status = 'active' and e.academic_year_id = app.current_year_id()),
    (select s.role::text from public.staff s where s.id = app.my_staff_id());
$$;

-- the sections a member of staff may send forms to (empty array: may send to anyone)
create or replace function app.form_reach() returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case when coalesce(app.is_admin_scope(), false) then '{}'::bigint[]
    else array(select x from (select app.my_scope_sections() x
                              union select ta.section_id from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.is_class_teacher and ta.academic_year_id = app.current_year_id()
                              union select s.id from public.section s where coalesce(app.is_exams(), false) and s.school_id = public.current_school_id()) y where x is not null) end;
$$;

create or replace function app.can_manage_form(p_form bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.form f where f.id = p_form and f.school_id = public.current_school_id()
                 and (coalesce(app.is_admin_scope(), false) or (f.created_by = app.my_staff_id() and app.my_staff_id() is not null)));
$$;

-- is this form for me (and open now)
create or replace function app.form_for_me(p_form bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.form f cross join app.form_me() m
    where f.id = p_form and f.school_id = public.current_school_id() and f.published
      and ((m.role = 'staff' and f.to_staff and (cardinality(f.staff_roles) = 0 or m.staff_role = any(f.staff_roles)))
        or (m.role = 'student' and f.to_students and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids))
        or (m.role = 'guardian' and f.to_guardians and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids))));
$$;
revoke all on function app.form_me(), app.form_reach(), app.can_manage_form(bigint), app.form_for_me(bigint) from public, anon;
grant execute on function app.form_me(), app.form_reach(), app.can_manage_form(bigint), app.form_for_me(bigint) to authenticated;

-- an answer that fits a form question
create or replace function app.form_answer_ok(p_kind text, p_options jsonb, p_config jsonb, v jsonb) returns boolean
language sql immutable as $$
  select case
    when v is null or v = 'null'::jsonb then true
    when p_kind in ('text', 'paragraph') then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= case when p_kind = 'text' then 300 else 5000 end
    when p_kind = 'date' then jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'
    when p_kind in ('single', 'dropdown', 'multi', 'number') then app.answer_ok(p_kind, p_options, v)
    when p_kind in ('scale', 'grid') then app.answer_ok(p_kind, p_options, v, p_config)
    else false end;
$$;

create or replace function public.save_form(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint := p_id; v_reach bigint[] := app.form_reach(); q jsonb; i int := 0; v_kind text; v_cfg jsonb; v_min int; v_max int;
  v_secs bigint[] := array(select jsonb_array_elements_text(coalesce(p -> 'section_ids', '[]'::jsonb))::bigint);
  v_roles text[] := array(select jsonb_array_elements_text(coalesce(p -> 'staff_roles', '[]'::jsonb)));
  v_st boolean := coalesce((p ->> 'to_students')::boolean, false); v_gu boolean := coalesce((p ->> 'to_guardians')::boolean, false); v_sf boolean := coalesce((p ->> 'to_staff')::boolean, false);
  v_admin boolean := coalesce(app.is_admin_scope(), false);
begin
  if app.my_staff_id() is null then raise exception 'Only staff can make forms'; end if;
  if v_id is not null and not app.can_manage_form(v_id) then raise exception 'Unknown form'; end if;
  if not v_admin then
    if cardinality(v_reach) = 0 then raise exception 'Forms are made by the office, the principal, the examinations department, Deans, Heads of Department and class teachers'; end if;
    if v_sf then raise exception 'Only the office or the principal can send a form to staff'; end if;
    if cardinality(v_secs) = 0 then raise exception 'Choose the sections it goes to'; end if;
    if not (v_secs <@ v_reach) then raise exception 'You can send forms only to the sections in your area'; end if;
  end if;
  if not (v_st or v_gu or v_sf) then raise exception 'Choose who it goes to: students, parents or staff'; end if;
  if exists (select 1 from unnest(v_secs) s where not exists (select 1 from public.section x where x.id = s and x.school_id = v_school)) then raise exception 'Unknown section'; end if;
  if jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) = 0 then raise exception 'Add at least one question'; end if;
  if v_id is null then
    insert into public.form (school_id, title, to_students, to_guardians, to_staff, created_by) values (v_school, left(btrim(coalesce(p ->> 'title', '')), 160), v_st, v_gu, v_sf, app.my_staff_id()) returning id into v_id;
  end if;
  update public.form set title = left(btrim(coalesce(p ->> 'title', '')), 160), description = left(nullif(btrim(coalesce(p ->> 'description', '')), ''), 2000),
    to_students = v_st, to_guardians = v_gu, to_staff = v_sf, section_ids = v_secs, staff_roles = v_roles,
    anonymous = case when exists (select 1 from public.form_response r where r.form_id = v_id) then anonymous else coalesce((p ->> 'anonymous')::boolean, false) end,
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
    if v_kind in ('single', 'multi', 'dropdown', 'grid') and (jsonb_typeof(q -> 'options') is distinct from 'array' or jsonb_array_length(q -> 'options') < 2 or jsonb_array_length(q -> 'options') > 50) then
      raise exception 'Question %: give at least two choices', i;
    end if;
    if v_kind = 'scale' then
      v_min := coalesce(nullif(q -> 'config' ->> 'min', '')::int, 1); v_max := coalesce(nullif(q -> 'config' ->> 'max', '')::int, 5);
      if v_min not in (0, 1) or v_max not between 2 and 10 then raise exception 'Question %: the scale runs from 0 or 1 up to 2 to 10', i; end if;
      v_cfg := jsonb_build_object('min', v_min, 'max', v_max, 'low', left(coalesce(q -> 'config' ->> 'low', ''), 60), 'high', left(coalesce(q -> 'config' ->> 'high', ''), 60));
    elsif v_kind = 'grid' then
      if jsonb_typeof(q -> 'config' -> 'rows') is distinct from 'array' or jsonb_array_length(q -> 'config' -> 'rows') not between 1 and 20 then raise exception 'Question %: give 1 to 20 rows', i; end if;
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

create or replace function public.publish_form(p_id bigint, p_publish boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_form(p_id) then raise exception 'Unknown form'; end if;
  update public.form set published = p_publish where id = p_id;
end $$;

create or replace function public.delete_form(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_form(p_id) then raise exception 'Unknown form'; end if;
  delete from public.form where id = p_id;
end $$;

-- the forms for me: open ones first, with whether I have answered
create or replace function public.my_forms()
returns table (id bigint, title text, description text, opens_at timestamptz, closes_at timestamptz, answered boolean, editable boolean, anonymous boolean, open boolean)
language sql stable security definer set search_path = '' as $$
  select f.id, f.title, f.description, f.opens_at, f.closes_at, exists (select 1 from public.form_response r where r.form_id = f.id and r.user_id = (select auth.uid())),
    f.editable, f.anonymous, now() >= f.opens_at and (f.closes_at is null or now() <= f.closes_at)
  from public.form f where f.school_id = public.current_school_id() and f.published and app.form_for_me(f.id)
    and (f.closes_at is null or f.closes_at > now() - interval '30 days')
  order by (now() >= f.opens_at and (f.closes_at is null or now() <= f.closes_at)) desc, f.opens_at desc limit 100;
$$;

-- one form to fill (its questions, my earlier answers)
create or replace function public.open_form(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.form;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id();
  if f.id is null or not (app.form_for_me(p_id) or app.can_manage_form(p_id)) then raise exception 'This form is not for you'; end if;
  return to_jsonb(f) - 'section_ids' - 'staff_roles' - 'created_by' || jsonb_build_object(
    'open', f.published and now() >= f.opens_at and (f.closes_at is null or now() <= f.closes_at),
    'mine', (select r.answers from public.form_response r where r.form_id = p_id and r.user_id = (select auth.uid())),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'hint', q.hint, 'options', q.options, 'config', q.config, 'required', q.required,
                 'section_title', q.section_title, 'section_note', q.section_note, 'image_url', q.image_url) order by q.seq) from public.form_question q where q.form_id = p_id), '[]'::jsonb));
end $$;

create or replace function public.submit_form(p_id bigint, p_answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.form; m record; q public.form_question; v jsonb; v_clean jsonb := '{}'::jsonb; v_old public.form_response;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id();
  if f.id is null or not app.form_for_me(p_id) then raise exception 'This form is not for you'; end if;
  if now() < f.opens_at or (f.closes_at is not null and now() > f.closes_at) then raise exception 'This form is not open'; end if;
  select * into v_old from public.form_response where form_id = p_id and user_id = (select auth.uid());
  if v_old.id is not null and not f.editable then raise exception 'You have already answered this form'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' or octet_length(p_answers::text) > 100000 then raise exception 'The answers are too long'; end if;
  for q in select * from public.form_question where form_id = p_id order by seq loop
    v := p_answers -> q.id::text;
    if v is not null and (v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0)) then v := null; end if;
    if v is not null and not app.form_answer_ok(q.kind, q.options, q.config, v) then raise exception 'Question % has an answer that does not fit', q.seq; end if;
    if q.required and (v is null or (q.kind = 'grid' and exists (select 1 from jsonb_array_elements(v) x where x = 'null'::jsonb))) then raise exception 'Question % is required', q.seq; end if;
    if v is not null then v_clean := v_clean || jsonb_build_object(q.id::text, v); end if;
  end loop;
  select * into m from app.form_me();
  insert into public.form_response (school_id, form_id, user_id, role, section_id, answers)
  values (f.school_id, p_id, (select auth.uid()), m.role, case when m.role in ('student', 'guardian') then m.sections[1] end, v_clean)
  on conflict (form_id, user_id) do update set answers = excluded.answers, updated_at = now();
end $$;

-- the forms a member of staff made (all of them for the office), with how many answered
create or replace function public.forms_i_run()
returns table (id bigint, title text, published boolean, opens_at timestamptz, closes_at timestamptz, responses int, anonymous boolean, audience text)
language sql stable security definer set search_path = '' as $$
  select f.id, f.title, f.published, f.opens_at, f.closes_at, (select count(*)::int from public.form_response r where r.form_id = f.id), f.anonymous,
    concat_ws(', ', case when f.to_students then 'students' end, case when f.to_guardians then 'parents' end, case when f.to_staff then 'staff' end)
    || case when cardinality(f.section_ids) > 0 then ' of ' || cardinality(f.section_ids) || ' section' || case when cardinality(f.section_ids) > 1 then 's' else '' end else '' end
  from public.form f where f.school_id = public.current_school_id() and app.can_manage_form(f.id) order by f.created_at desc limit 200;
$$;

-- the form as its maker sees it (to edit)
create or replace function public.form_for_editing(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(f) || jsonb_build_object('locked', exists (select 1 from public.form_response r where r.form_id = f.id),
    'questions', coalesce((select jsonb_agg(to_jsonb(q) - 'school_id' - 'form_id' order by q.seq) from public.form_question q where q.form_id = f.id), '[]'::jsonb))
  from public.form f where f.id = p_id and app.can_manage_form(p_id);
$$;

-- the summary and the responses: an anonymous form never says who answered what
create or replace function public.form_results(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.form; v jsonb;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id();
  if f.id is null or not app.can_manage_form(p_id) then raise exception 'Unknown form'; end if;
  with r as (select x.*, row_number() over (order by x.submitted_at, x.id) n from public.form_response x where x.form_id = p_id)
  select jsonb_build_object(
    'responses', (select count(*) from r),
    'by_role', coalesce((select jsonb_object_agg(role, n) from (select role, count(*) n from r group by role) x), '{}'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'config', q.config,
        'answered', (select count(*) from r where r.answers ? q.id::text),
        'counts', case when q.kind in ('single', 'dropdown', 'multi') then
            (select jsonb_agg((select count(*) from r where case when q.kind = 'multi' then coalesce(r.answers -> q.id::text, '[]'::jsonb) @> to_jsonb(g.i) else r.answers -> q.id::text = to_jsonb(g.i) end) order by g.i)
             from generate_series(0, jsonb_array_length(q.options) - 1) g(i))
          when q.kind = 'scale' then
            (select jsonb_agg((select count(*) from r where r.answers -> q.id::text = to_jsonb(g.i)) order by g.i) from generate_series(coalesce((q.config ->> 'min')::int, 1), coalesce((q.config ->> 'max')::int, 5)) g(i))
          when q.kind = 'grid' then
            (select jsonb_agg((select jsonb_agg((select count(*) from r where r.answers -> q.id::text -> (w.i - 1) = to_jsonb(c.i)) order by c.i) from generate_series(0, jsonb_array_length(q.options) - 1) c(i)) order by w.i)
             from generate_series(1, jsonb_array_length(coalesce(q.config -> 'rows', '[]'::jsonb))) w(i)) end,
        'average', case when q.kind in ('scale', 'number') then (select round(avg((r.answers ->> q.id::text)::numeric), 2) from r where r.answers ? q.id::text) end,
        'texts', case when q.kind in ('text', 'paragraph', 'number', 'date') then (select jsonb_agg(r.answers ->> q.id::text order by r.n desc) from (select * from r where r.answers ? q.id::text order by r.n desc limit 200) r) end
      ) order by q.seq) from public.form_question q where q.form_id = p_id), '[]'::jsonb),
    'rows', case when f.anonymous then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(p.full_name, 'Unknown'), 'role', r.role,
        'section', (select c.name || '-' || s.name from public.section s join public.class c on c.id = s.class_id where s.id = r.section_id), 'at', r.updated_at, 'answers', r.answers) order by r.n)
      from r left join public.profile p on p.id = r.user_id), '[]'::jsonb) end)
  into v;
  return v;
end $$;

revoke all on function public.save_form(bigint, jsonb), public.publish_form(bigint, boolean), public.delete_form(bigint), public.my_forms(), public.open_form(bigint),
  public.submit_form(bigint, jsonb), public.forms_i_run(), public.form_for_editing(bigint), public.form_results(bigint) from public, anon;
grant execute on function public.save_form(bigint, jsonb), public.publish_form(bigint, boolean), public.delete_form(bigint), public.my_forms(), public.open_form(bigint),
  public.submit_form(bigint, jsonb), public.forms_i_run(), public.form_for_editing(bigint), public.form_results(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
