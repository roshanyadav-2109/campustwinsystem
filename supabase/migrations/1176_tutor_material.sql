-- Study material for the voice call's tutor (owner, 30 Dec 2026). A teacher adds a file, notes or a lecture transcript for their class; files shared
-- with a lesson join by themselves. Our server reads each one once into pieces that know their page or minute, so an answer can say where it came
-- from. People reach these tables only through the functions below, which use the same rules as lessons (app.can_see_lessons, app.can_teach_lesson).
create table acad.tutor_source (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school (id) on delete cascade,
  academic_year_id bigint not null references public.academic_year (id) on delete cascade,
  subject_id bigint not null references public.subject (id) on delete cascade,
  section_ids bigint[], -- null: everyone who takes the course
  kind text not null check (kind in ('file', 'notes', 'lecture')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  file_key text, link text check (link is null or (link ~ '^https://\S{4,}$' and char_length(link) <= 1000)),
  material_id bigint unique references acad.lesson_material (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'ready', 'failed')), note text, pages int,
  added_by bigint references public.staff (id) on delete set null, created_at timestamptz not null default now(), read_at timestamptz);
create index tutor_source_find on acad.tutor_source (school_id, academic_year_id, subject_id);
create index tutor_source_subject on acad.tutor_source (subject_id); create index tutor_source_year on acad.tutor_source (academic_year_id); create index tutor_source_by on acad.tutor_source (added_by);
create table acad.tutor_piece (
  id bigint generated always as identity primary key,
  source_id bigint not null references acad.tutor_source (id) on delete cascade,
  school_id bigint not null references public.school (id) on delete cascade,
  seq int not null, place text, body text not null check (char_length(body) between 1 and 4000),
  sounds text[] not null default '{}', -- how its words sound (src/lib/tutor.ts), so a word heard in Hindi letters finds the English one
  words tsvector generated always as (to_tsvector('english'::regconfig, body)) stored,
  unique (source_id, seq));
create index tutor_piece_words on acad.tutor_piece using gin (words); create index tutor_piece_school on acad.tutor_piece (school_id);
alter table acad.tutor_source enable row level security; alter table acad.tutor_piece enable row level security;
revoke all on acad.tutor_source, acad.tutor_piece from public, anon, authenticated;
grant all on acad.tutor_source, acad.tutor_piece to service_role;

create function app._tutor_teaches(p_sections bigint[], p_subject bigint) returns boolean language sql stable security definer set search_path to '' as $$
  select case when p_sections is null then app.can_teach_lesson(null, p_subject) else (select bool_and(app.can_teach_lesson(x, p_subject)) from unnest(p_sections) x) end $$;

-- A teacher adds something for one or more of their own classes. A file is uploaded first, into the class's own folder.
create function public.tutor_add(p_sections bigint[], p_subject bigint, p_kind text, p_title text, p_key text default null, p_link text default null) returns bigint language plpgsql security definer set search_path to '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint; v_dir text;
begin
  if coalesce(cardinality(p_sections), 0) not between 1 and 40 or not coalesce(app._tutor_teaches(p_sections, p_subject), false)
    or (select count(distinct s.id) from public.section s where s.id = any (p_sections) and s.school_id = v_school) <> (select count(distinct x) from unnest(p_sections) x)
    then raise exception 'Only the teacher of this subject can add study material'; end if;
  if (p_kind = 'file') <> (p_key is not null) then raise exception 'Upload the file first'; end if;
  v_dir := public.tenant_prefix(v_school) || '/tutor/' || p_subject || '/';
  if p_key is not null and (left(p_key, length(v_dir)) <> v_dir or substr(p_key, length(v_dir) + 1) !~ '^[0-9a-f-]{36}\.(pdf|docx|pptx)$') then raise exception 'Upload the file first'; end if;
  if (select count(*) from acad.tutor_source t where t.school_id = v_school and t.subject_id = p_subject and t.academic_year_id = app.current_year_id()) >= 400 then raise exception 'This subject already has 400 items. Remove some first'; end if;
  insert into acad.tutor_source (school_id, academic_year_id, subject_id, section_ids, kind, title, file_key, link, added_by)
  values (v_school, app.current_year_id(), p_subject, p_sections, p_kind, left(coalesce(nullif(btrim(p_title), ''), 'Notes'), 160), p_key, nullif(btrim(p_link), ''), app.my_staff_id()) returning id into v_id;
  return v_id;
end $$;

-- What a class has; lesson files that can be read join here the first time the teacher opens the list.
create function public.tutor_list(p_section bigint, p_subject bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(app.can_teach_lesson(p_section, p_subject), false) or not exists (select 1 from public.section where id = p_section and school_id = v_school) then return null; end if;
  insert into acad.tutor_source (school_id, academic_year_id, subject_id, section_ids, kind, title, file_key, material_id, added_by)
  select l.school_id, l.academic_year_id, l.subject_id, case when l.section_id is not null then array[l.section_id] end, 'file', left(m.title, 160), m.file_key, m.id, l.staff_id
    from acad.lesson_material m join acad.lesson_log l on l.id = m.lesson_id
   where l.school_id = v_school and l.subject_id = p_subject and l.academic_year_id = app.current_year_id() and (l.section_id = p_section or l.section_id is null) and m.file_key ~ '\.(pdf|docx|pptx)$' and btrim(m.title) <> ''
  on conflict (material_id) do nothing;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'kind', t.kind, 'state', t.state, 'note', t.note, 'pages', t.pages, 'lesson', t.material_id is not null, 'classes', cardinality(t.section_ids), 'on', t.created_at) order by t.created_at desc, t.id desc)
    from acad.tutor_source t where t.school_id = v_school and t.subject_id = p_subject and t.academic_year_id = app.current_year_id() and (t.section_ids is null or p_section = any (t.section_ids))), '[]'::jsonb);
end $$;

create function public.tutor_remove(p_id bigint) returns void language plpgsql security definer set search_path to '' as $$
declare t acad.tutor_source;
begin
  select * into t from acad.tutor_source where id = p_id and school_id = public.current_school_id();
  if t.id is null or not coalesce(app._tutor_teaches(t.section_ids, t.subject_id), false) then raise exception 'Only the teacher of this subject can remove it'; end if;
  if t.material_id is not null then raise exception 'This file belongs to a lesson. Remove it in Lessons'; end if;
  delete from acad.tutor_source where id = p_id;
end $$;

-- For the teacher who may have it read (again): what to read.
create function public.tutor_to_read(p_id bigint) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', t.id, 'kind', t.kind, 'key', t.file_key) from acad.tutor_source t
   where t.id = p_id and t.school_id = public.current_school_id() and app._tutor_teaches(t.section_ids, t.subject_id) $$;

-- Our server only: the pieces of one item, replacing what was read before; or why it could not be read.
create function public.tutor_save(p_id bigint, p_pieces jsonb, p_pages int, p_error text) returns int language plpgsql security definer set search_path to '' as $$
declare t acad.tutor_source; n int := 0;
begin
  select * into t from acad.tutor_source where id = p_id for update;
  if t.id is null then return 0; end if;
  if p_error is not null then update acad.tutor_source set state = 'failed', note = left(p_error, 200), read_at = now() where id = p_id; delete from acad.tutor_piece where source_id = p_id; return 0; end if;
  delete from acad.tutor_piece where source_id = p_id;
  insert into acad.tutor_piece (source_id, school_id, seq, place, body, sounds)
  select p_id, t.school_id, x.o, nullif(left(x.v ->> 'place', 60), ''), left(x.v ->> 'body', 4000), array(select jsonb_array_elements_text(coalesce(x.v -> 'sounds', '[]'::jsonb)) limit 600) from jsonb_array_elements(p_pieces) with ordinality x (v, o) where btrim(coalesce(x.v ->> 'body', '')) <> '' and x.o <= 3000;
  get diagnostics n = row_count;
  update acad.tutor_source set state = case when n > 0 then 'ready' else 'failed' end, note = case when n = 0 then 'Nothing to read was found in it' end, pages = p_pages, read_at = now() where id = p_id;
  return n;
end $$;

-- What a call may use for one question: only items of the student's own classes (or the teacher's own). A little material is given whole; a lot is
-- searched, rare words counting more, and the words just said counting more than the ones before.
create function public.tutor_find(p_student bigint, p_said text, p_before text, p_sounds text[] default '{}') returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_ids bigint[]; v_size bigint; v_n numeric; r jsonb;
begin
  if p_student is not null and not coalesce(app.owns_student(p_student), false) then return null; end if;
  if p_student is not null and exists (select 1 from exam.test_attempt a join exam.test_paper p on p.id = a.test_id
      where a.student_id = p_student and a.submitted_at is null and coalesce(p.practice, false) = false and coalesce(a.deadline, p.closes_at, a.started_at + interval '4 hours') > now()) then
    return jsonb_build_object('testing', true, 'items', '[]'::jsonb, 'pieces', '[]'::jsonb); end if;
  select array_agg(t.id) into v_ids from acad.tutor_source t
   where t.school_id = v_school and t.academic_year_id = v_year and t.state = 'ready'
     and case when p_student is null then app._tutor_teaches(t.section_ids, t.subject_id)
         when t.section_ids is null then app.can_see_lessons(null, t.subject_id)
         else exists (select 1 from public.student_enrollment e where e.student_id = p_student and e.status = 'active' and e.academic_year_id = v_year and e.section_id = any (t.section_ids)) end;
  if v_ids is null then return jsonb_build_object('testing', false, 'items', '[]'::jsonb, 'pieces', '[]'::jsonb); end if;
  select coalesce(sum(char_length(body)), 0), count(*) into v_size, v_n from acad.tutor_piece where source_id = any (v_ids);
  if v_size <= 12000 then
    select jsonb_agg(jsonb_build_object('source', p.source_id, 'title', t.title, 'subject', s.name, 'opens', t.file_key is not null or t.link is not null, 'place', p.place, 'body', p.body) order by p.source_id, p.seq) into r from acad.tutor_piece p join acad.tutor_source t on t.id = p.source_id join public.subject s on s.id = t.subject_id where p.source_id = any (v_ids);
  else
    with w as (select u.lexeme, 1.0 f from unnest(to_tsvector('english', left(coalesce(p_said, ''), 1000))) u
        union all select u.lexeme, 0.35 from unnest(to_tsvector('english', left(coalesce(p_before, ''), 3000))) u),
      one as (select lexeme, max(f) f from w where char_length(lexeme) > 1 group by lexeme limit 80),
      hit as (select o.lexeme, o.f, p.id from one o join acad.tutor_piece p on p.source_id = any (v_ids) and p.words @@ to_tsquery('simple', quote_literal(o.lexeme))
        union all select '~' || x.k, 0.8, p.id from (select distinct k from unnest(p_sounds[1:40]) k where char_length(k) >= 3) x join acad.tutor_piece p on p.source_id = any (v_ids) and x.k = any (p.sounds)),
      rare as (select lexeme, ln(1 + v_n / count(*)) k from hit group by lexeme),
      top as (select h.id, sum(h.f * x.k) s from hit h join rare x using (lexeme) group by h.id order by 2 desc, 1 limit 8)
    select jsonb_agg(jsonb_build_object('source', p.source_id, 'title', t.title, 'subject', s.name, 'opens', t.file_key is not null or t.link is not null, 'place', p.place, 'body', p.body) order by top.s desc, p.id) into r from top join acad.tutor_piece p on p.id = top.id join acad.tutor_source t on t.id = p.source_id join public.subject s on s.id = t.subject_id;
  end if;
  return jsonb_build_object('testing', false, 'pieces', coalesce(r, '[]'::jsonb),
    'items', (select jsonb_agg(jsonb_build_object('title', t.title, 'subject', s.name) order by s.name, t.id) from (select * from acad.tutor_source where id = any (v_ids) order by id desc limit 60) t join public.subject s on s.id = t.subject_id));
end $$;

-- Opening the source of an answer: the same people.
create function public.tutor_open(p_id bigint) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('key', t.file_key, 'link', t.link) from acad.tutor_source t
   where t.id = p_id and t.school_id = public.current_school_id() and t.state = 'ready' and (app._tutor_teaches(t.section_ids, t.subject_id)
     or (t.section_ids is null and app.can_see_lessons(null, t.subject_id))
     or exists (select 1 from public.student_enrollment e where e.status = 'active' and e.academic_year_id = t.academic_year_id and e.section_id = any (t.section_ids) and app.owns_student(e.student_id))) $$;

revoke all on function app._tutor_teaches(bigint[], bigint), public.tutor_add(bigint[], bigint, text, text, text, text), public.tutor_list(bigint, bigint), public.tutor_remove(bigint), public.tutor_to_read(bigint),
  public.tutor_save(bigint, jsonb, int, text), public.tutor_find(bigint, text, text, text[]), public.tutor_open(bigint) from public, anon, authenticated;
grant execute on function public.tutor_add(bigint[], bigint, text, text, text, text), public.tutor_list(bigint, bigint), public.tutor_remove(bigint), public.tutor_to_read(bigint), public.tutor_find(bigint, text, text, text[]), public.tutor_open(bigint) to authenticated;
grant execute on function public.tutor_save(bigint, jsonb, int, text) to service_role;
notify pgrst, 'reload schema';
