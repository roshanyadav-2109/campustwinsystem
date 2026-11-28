-- After review of 0210: a form's anonymity is fixed once it is published; anonymous results only from 5 responses,
-- with written answers in a shuffled order (never lined up by person); counting in one pass; responses in pages (the
-- spreadsheet reads them directly); answers to a form that changed meanwhile are refused (reload); a creator keeps the
-- sections already on their form; a form not yet open cannot be read early; responses lock against a save; a form
-- with responses is hidden, not deleted; choices and rows are short texts; a parent is counted under the class the
-- form went to.
begin;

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
  if v_id is not null then perform 1 from public.form where id = v_id for update; end if;
  if nullif(p ->> 'closes_at', '') is not null and (nullif(p ->> 'closes_at', '')::timestamptz) <= coalesce(nullif(p ->> 'opens_at', '')::timestamptz, now()) then raise exception 'The closing time must be after the opening time'; end if;
  if exists (select 1 from unnest(v_roles) x where x not in ('subject_teacher', 'class_teacher', 'principal', 'office', 'transport')) then raise exception 'Unknown staff role'; end if;
  if jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) > 100 then raise exception 'Up to 100 questions'; end if;
  if not v_admin then
    if cardinality(v_reach) = 0 then raise exception 'Forms are made by the office, the principal, the examinations department, Deans, Heads of Department and class teachers'; end if;
    if v_sf and not coalesce((select to_staff from public.form where id = v_id), false) then raise exception 'Only the office or the principal can send a form to staff'; end if;
    if cardinality(v_secs) = 0 then raise exception 'Choose the sections it goes to'; end if;
    -- sections already on the form stay allowed (the creator's area may have changed since)
    if not (v_secs <@ (v_reach || coalesce((select section_ids from public.form where id = v_id), '{}'))) then raise exception 'You can send forms only to the sections in your area'; end if;
  end if;
  if not (v_st or v_gu or v_sf) then raise exception 'Choose who it goes to: students, parents or staff'; end if;
  if exists (select 1 from unnest(v_secs) s where not exists (select 1 from public.section x where x.id = s and x.school_id = v_school)) then raise exception 'Unknown section'; end if;
  if jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) = 0 then raise exception 'Add at least one question'; end if;
  if v_id is null then
    insert into public.form (school_id, title, to_students, to_guardians, to_staff, created_by) values (v_school, left(btrim(coalesce(p ->> 'title', '')), 160), v_st, v_gu, v_sf, app.my_staff_id()) returning id into v_id;
  end if;
  update public.form set title = left(btrim(coalesce(p ->> 'title', '')), 160), description = left(nullif(btrim(coalesce(p ->> 'description', '')), ''), 2000),
    to_students = v_st, to_guardians = v_gu, to_staff = v_sf, section_ids = v_secs, staff_roles = v_roles,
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

create or replace function public.delete_form(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_form(p_id) then raise exception 'Unknown form'; end if;
  if exists (select 1 from public.form_response where form_id = p_id) then raise exception 'People have answered this form: hide it instead'; end if;
  delete from public.form where id = p_id;
end $$;

-- the forms for me: who I am worked out once
create or replace function public.my_forms()
returns table (id bigint, title text, description text, opens_at timestamptz, closes_at timestamptz, answered boolean, editable boolean, anonymous boolean, open boolean)
language sql stable security definer set search_path = '' as $$
  with m as (select * from app.form_me())
  select f.id, f.title, f.description, f.opens_at, f.closes_at, exists (select 1 from public.form_response r where r.form_id = f.id and r.user_id = (select auth.uid())),
    f.editable, f.anonymous, now() >= f.opens_at and (f.closes_at is null or now() <= f.closes_at)
  from public.form f cross join m
  where f.school_id = public.current_school_id() and f.published and (f.closes_at is null or f.closes_at > now() - interval '30 days')
    and ((m.role = 'staff' and f.to_staff and (cardinality(f.staff_roles) = 0 or m.staff_role = any(f.staff_roles)))
      or (m.role = 'student' and f.to_students and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids))
      or (m.role = 'guardian' and f.to_guardians and (cardinality(f.section_ids) = 0 or m.sections && f.section_ids)))
  order by (now() >= f.opens_at and (f.closes_at is null or now() <= f.closes_at)) desc, f.opens_at desc limit 100;
$$;

create or replace function public.open_form(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.form;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id();
  if f.id is null or not (app.form_for_me(p_id) or app.can_manage_form(p_id)) then raise exception 'This form is not for you'; end if;
  if now() < f.opens_at and not app.can_manage_form(p_id) then raise exception 'This form opens on %', to_char(f.opens_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'); end if;
  return to_jsonb(f) - 'section_ids' - 'staff_roles' - 'created_by' || jsonb_build_object(
    'open', f.published and now() >= f.opens_at and (f.closes_at is null or now() <= f.closes_at), 'not_yet', now() < f.opens_at, 'preview', not f.published or not app.form_for_me(p_id),
    'mine', (select r.answers from public.form_response r where r.form_id = p_id and r.user_id = (select auth.uid())),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'hint', q.hint, 'options', q.options, 'config', q.config, 'required', q.required,
                 'section_title', q.section_title, 'section_note', q.section_note, 'image_url', q.image_url) order by q.seq) from public.form_question q where q.form_id = p_id), '[]'::jsonb));
end $$;
create or replace function public.submit_form(p_id bigint, p_answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.form; m record; q public.form_question; v jsonb; v_clean jsonb := '{}'::jsonb; v_old public.form_response;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id() for share;
  if f.id is null or not app.form_for_me(p_id) then raise exception 'This form is not for you'; end if;
  if now() < f.opens_at or (f.closes_at is not null and now() > f.closes_at) then raise exception 'This form is not open'; end if;
  select * into v_old from public.form_response where form_id = p_id and user_id = (select auth.uid());
  if v_old.id is not null and not f.editable then raise exception 'You have already answered this form'; end if;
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
  select * into m from app.form_me();
  insert into public.form_response (school_id, form_id, user_id, role, section_id, answers)
  values (f.school_id, p_id, (select auth.uid()), m.role, case when m.role in ('student', 'guardian') then coalesce((select x from unnest(m.sections) x where x = any(f.section_ids) limit 1), m.sections[1]) end, v_clean)
  on conflict (form_id, user_id) do update set answers = excluded.answers, updated_at = now();
end $$;

-- results: counted in one pass; anonymous only from 5 responses, written answers shuffled, no names, no per-role split
create or replace function public.form_results(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fm public.form; v_out jsonb; v_n int;
begin
  select * into fm from public.form where id = p_id and school_id = public.current_school_id();
  if fm.id is null or not app.can_manage_form(p_id) then raise exception 'Unknown form'; end if;
  select count(*) into v_n from public.form_response where form_id = p_id;
  if fm.anonymous and v_n < 5 then return jsonb_build_object('responses', v_n, 'hidden', true, 'questions', '[]'::jsonb, 'rows', '[]'::jsonb, 'by_role', '{}'::jsonb); end if;
  with flat as (select e.key k, e.value v, r.id rid from public.form_response r cross join jsonb_each(r.answers) e where r.form_id = p_id),
  ans as (select k, count(*) n from flat group by k),
  c1 as (select k, v, count(*) n from flat where jsonb_typeof(v) <> 'array' group by k, v),
  cm as (select f2.k, x.value v, count(*) n from flat f2 cross join jsonb_array_elements(case when jsonb_typeof(f2.v) = 'array' then f2.v else '[]'::jsonb end) x group by f2.k, x.value),
  cg as (select f2.k, x.i, x.value v, count(*) n from flat f2 cross join jsonb_array_elements(case when jsonb_typeof(f2.v) = 'array' then f2.v else '[]'::jsonb end) with ordinality x(value, i) group by f2.k, x.i, x.value),
  tx as (select k, jsonb_agg(v order by md5(rid::text || k)) vs from (select k, v, rid, row_number() over (partition by k order by md5(rid::text || k)) rn from flat where jsonb_typeof(v) in ('string', 'number')) y where rn <= 300 group by k),
  avgs as (select k, round(avg((v #>> '{}')::numeric), 2) a from flat where jsonb_typeof(v) = 'number' group by k)
  select jsonb_build_object(
    'responses', v_n,
    'by_role', case when fm.anonymous then '{}'::jsonb else coalesce((select jsonb_object_agg(role, c) from (select role, count(*) c from public.form_response where form_id = p_id group by role) x), '{}'::jsonb) end,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'config', q.config,
        'answered', coalesce((select a.n from ans a where a.k = q.id::text), 0),
        'counts', case when q.kind in ('single', 'dropdown') then (select jsonb_agg(coalesce((select c.n from c1 c where c.k = q.id::text and c.v = to_jsonb(g.i)), 0) order by g.i) from generate_series(0, jsonb_array_length(q.options) - 1) g(i))
          when q.kind = 'multi' then (select jsonb_agg(coalesce((select c.n from cm c where c.k = q.id::text and c.v = to_jsonb(g.i)), 0) order by g.i) from generate_series(0, jsonb_array_length(q.options) - 1) g(i))
          when q.kind = 'scale' then (select jsonb_agg(coalesce((select c.n from c1 c where c.k = q.id::text and c.v = to_jsonb(g.i)), 0) order by g.i) from generate_series(coalesce((q.config ->> 'min')::int, 1), coalesce((q.config ->> 'max')::int, 5)) g(i))
          when q.kind = 'grid' then (select jsonb_agg((select jsonb_agg(coalesce((select c.n from cg c where c.k = q.id::text and c.i = w.i and c.v = to_jsonb(cc.i)), 0) order by cc.i) from generate_series(0, jsonb_array_length(q.options) - 1) cc(i)) order by w.i)
                                     from generate_series(1, jsonb_array_length(coalesce(q.config -> 'rows', '[]'::jsonb))) w(i)) end,
        'average', case when q.kind in ('scale', 'number') then (select a.a from avgs a where a.k = q.id::text) end,
        'texts', case when q.kind in ('text', 'paragraph', 'number', 'date') then coalesce((select t.vs from tx t where t.k = q.id::text), '[]'::jsonb) end
      ) order by q.seq) from public.form_question q where q.form_id = p_id), '[]'::jsonb),
    'rows', '[]'::jsonb)
  into v_out;
  return v_out;
end $$;

-- each person's answers, a page at a time (not for an anonymous form)
create or replace function public.form_rows(p_id bigint, p_offset int default 0, p_limit int default 200)
returns table (name text, role text, section text, at timestamptz, answers jsonb, total int)
language plpgsql stable security definer set search_path = '' as $$
declare f public.form;
begin
  select * into f from public.form where id = p_id and school_id = public.current_school_id();
  if f.id is null or not app.can_manage_form(p_id) or f.anonymous then return; end if;
  return query
  select coalesce(p.full_name, 'Unknown'), r.role, (select c.name || '-' || s.name from public.section s join public.class c on c.id = s.class_id where s.id = r.section_id), r.updated_at, r.answers,
    (count(*) over ())::int
  from public.form_response r left join public.profile p on p.id = r.user_id
  where r.form_id = p_id order by r.submitted_at, r.id offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;
revoke all on function public.form_rows(bigint, int, int) from public, anon;
grant execute on function public.form_rows(bigint, int, int) to authenticated;

-- the sections a member of staff may send a form to: their area worked out once
create or replace function public.form_sections()
returns table (id bigint, label text)
language sql stable security definer set search_path = '' as $$
  with me as (select coalesce(app.is_admin_scope(), false) admin, app.form_reach() reach, app.my_staff_id() staff)
  select s.id, c.name || '-' || s.name from public.section s join public.class c on c.id = s.class_id cross join me
  where s.school_id = public.current_school_id() and me.staff is not null and (me.admin or s.id = any(me.reach))
  order by c.level, c.name, s.name;
$$;
commit;
notify pgrst, 'reload schema';
