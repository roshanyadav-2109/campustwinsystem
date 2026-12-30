-- The tutor also learns from pictures (owner, 30 Dec 2026): code, diagrams, tables and graphs inside a file, scanned pages, and photos of notes.
-- Our reader says which pages (or pictures) need a look; an AI looks at them one after another, once, and what it saw is kept as ordinary pieces.
alter table acad.tutor_source add column look int[] not null default '{}'; -- still to be looked at, in this order

create or replace function public.tutor_add(p_sections bigint[], p_subject bigint, p_kind text, p_title text, p_key text default null, p_link text default null) returns bigint language plpgsql security definer set search_path to '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint; v_dir text;
begin
  if coalesce(cardinality(p_sections), 0) not between 1 and 40 or not coalesce(app._tutor_teaches(p_sections, p_subject), false)
    or (select count(distinct s.id) from public.section s where s.id = any (p_sections) and s.school_id = v_school) <> (select count(distinct x) from unnest(p_sections) x)
    then raise exception 'Only the teacher of this subject can add study material'; end if;
  if (p_kind = 'file') <> (p_key is not null) then raise exception 'Upload the file first'; end if;
  v_dir := public.tenant_prefix(v_school) || '/tutor/' || p_subject || '/';
  if p_key is not null and (left(p_key, length(v_dir)) <> v_dir or substr(p_key, length(v_dir) + 1) !~ '^[0-9a-f-]{36}\.(pdf|docx|pptx|jpg|png)$') then raise exception 'Upload the file first'; end if;
  if (select count(*) from acad.tutor_source t where t.school_id = v_school and t.subject_id = p_subject and t.academic_year_id = app.current_year_id()) >= 400 then raise exception 'This subject already has 400 items. Remove some first'; end if;
  insert into acad.tutor_source (school_id, academic_year_id, subject_id, section_ids, kind, title, file_key, link, added_by)
  values (v_school, app.current_year_id(), p_subject, p_sections, p_kind, left(coalesce(nullif(btrim(p_title), ''), 'Notes'), 160), p_key, nullif(btrim(p_link), ''), app.my_staff_id()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.tutor_list(p_section bigint, p_subject bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(app.can_teach_lesson(p_section, p_subject), false) or not exists (select 1 from public.section where id = p_section and school_id = v_school) then return null; end if;
  insert into acad.tutor_source (school_id, academic_year_id, subject_id, section_ids, kind, title, file_key, material_id, added_by)
  select l.school_id, l.academic_year_id, l.subject_id, case when l.section_id is not null then array[l.section_id] end, 'file', left(m.title, 160), m.file_key, m.id, l.staff_id
    from acad.lesson_material m join acad.lesson_log l on l.id = m.lesson_id
   where l.school_id = v_school and l.subject_id = p_subject and l.academic_year_id = app.current_year_id() and (l.section_id = p_section or l.section_id is null) and m.file_key ~ '\.(pdf|docx|pptx|jpg|png)$' and btrim(m.title) <> ''
  on conflict (material_id) do nothing;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'kind', t.kind, 'state', t.state, 'note', t.note, 'pages', t.pages, 'left', cardinality(t.look), 'lesson', t.material_id is not null, 'classes', cardinality(t.section_ids), 'on', t.created_at) order by t.created_at desc, t.id desc)
    from acad.tutor_source t where t.school_id = v_school and t.subject_id = p_subject and t.academic_year_id = app.current_year_id() and (t.section_ids is null or p_section = any (t.section_ids))), '[]'::jsonb);
end $$;

create or replace function public.tutor_to_read(p_id bigint) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', t.id, 'kind', t.kind, 'key', t.file_key, 'look', to_jsonb(t.look)) from acad.tutor_source t
   where t.id = p_id and t.school_id = public.current_school_id() and app._tutor_teaches(t.section_ids, t.subject_id) $$;

-- Our server only: after the typed words were saved, what still has to be looked at. A file with nothing but pictures waits for them.
create function public.tutor_look_start(p_id bigint, p_look int[]) returns void language sql security definer set search_path to '' as $$
  update acad.tutor_source t set look = coalesce(p_look, '{}'), state = case when cardinality(p_look) > 0 and t.state = 'failed' then 'waiting' else t.state end, note = case when cardinality(p_look) > 0 then null else t.note end where t.id = p_id $$;

-- Our server only: one page or picture was looked at. p_whole: what was seen takes the place of the typed words of that page. No pieces (null): it did not work, try it last.
create function public.tutor_look_save(p_id bigint, p_n int, p_pieces jsonb, p_whole boolean) returns int language plpgsql security definer set search_path to '' as $$
declare t acad.tutor_source; v_left int[]; n int;
begin
  select * into t from acad.tutor_source where id = p_id for update;
  if t.id is null or not p_n = any (t.look) then return coalesce(cardinality(t.look), 0); end if;
  v_left := array_remove(t.look, p_n);
  if p_pieces is null then update acad.tutor_source set look = v_left || p_n where id = p_id; return cardinality(v_left) + 1; end if;
  if p_whole and jsonb_array_length(p_pieces) > 0 then delete from acad.tutor_piece where source_id = p_id and place in (select x ->> 'place' from jsonb_array_elements(p_pieces) x); end if;
  select coalesce(max(seq), 0) into n from acad.tutor_piece where source_id = p_id;
  insert into acad.tutor_piece (source_id, school_id, seq, place, body, sounds)
  select p_id, t.school_id, n + x.o, nullif(left(x.v ->> 'place', 60), ''), left(x.v ->> 'body', 4000), array(select jsonb_array_elements_text(coalesce(x.v -> 'sounds', '[]'::jsonb)) limit 600) from jsonb_array_elements(p_pieces) with ordinality x (v, o) where btrim(coalesce(x.v ->> 'body', '')) <> '' and x.o <= 60;
  -- back in the order of the pages
  update acad.tutor_piece set seq = seq + 1000000 where source_id = p_id;
  update acad.tutor_piece p set seq = o.k from (select id, row_number() over (order by case when place ~ '^(Page|Slide) \d{1,6}$' then split_part(place, ' ', 2)::int else 0 end, seq) k from acad.tutor_piece where source_id = p_id) o where p.id = o.id;
  select count(*) into n from acad.tutor_piece where source_id = p_id;
  update acad.tutor_source set look = v_left, read_at = now(), state = case when n > 0 then 'ready' when cardinality(v_left) > 0 then 'waiting' else 'failed' end,
    note = case when n = 0 and cardinality(v_left) = 0 then 'Nothing to read was found in it' end where id = p_id;
  return cardinality(v_left);
end $$;

revoke all on function public.tutor_look_start(bigint, int[]), public.tutor_look_save(bigint, int, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.tutor_look_start(bigint, int[]), public.tutor_look_save(bigint, int, jsonb, boolean) to service_role;
notify pgrst, 'reload schema';
