-- 1106: lessons planned ahead, with what to read before class (Digii comparison, rows 20 and 21). Schools, colleges and
-- universities. The teacher of the subject plans; the class and its parents see the date, the topics and what to read first; the
-- teacher's own note is seen by staff only. After the class the teacher logs the lesson as before.

create table if not exists acad.lesson_plan (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  section_id bigint not null references public.section(id) on delete cascade,
  subject_id bigint not null references public.subject(id) on delete cascade,
  on_date date not null,
  period smallint check (period between 1 and 20),
  staff_id bigint references public.staff(id) on delete set null,
  topic_ids bigint[] not null default '{}',
  read_first text check (char_length(read_first) <= 1000),
  note text check (char_length(note) <= 2000),
  links jsonb not null default '[]', -- [{title, url}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists lesson_plan_one on acad.lesson_plan (section_id, subject_id, on_date, coalesce(period, 0));
create index if not exists lesson_plan_school_idx on acad.lesson_plan (school_id);
create index if not exists lesson_plan_year_idx on acad.lesson_plan (academic_year_id);
create index if not exists lesson_plan_subject_idx on acad.lesson_plan (subject_id);
create index if not exists lesson_plan_staff_idx on acad.lesson_plan (staff_id);
create table if not exists acad.lesson_plan_file (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  plan_id bigint not null references acad.lesson_plan(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  file_key text not null,
  created_at timestamptz not null default now()
);
create index if not exists lesson_plan_file_plan_idx on acad.lesson_plan_file (plan_id);
create index if not exists lesson_plan_file_school_idx on acad.lesson_plan_file (school_id);
-- both are read and written through the functions below only
alter table acad.lesson_plan enable row level security;
alter table acad.lesson_plan_file enable row level security;
revoke all on acad.lesson_plan, acad.lesson_plan_file from public, anon, authenticated;
grant all on acad.lesson_plan, acad.lesson_plan_file to service_role;
create policy tenant_isolation on acad.lesson_plan as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
create policy tenant_isolation on acad.lesson_plan_file as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));

create or replace function public.save_lesson_plan(p_id bigint, p_section bigint, p_subject bigint, p_date date, p_period int, p_topics bigint[], p_read text, p_note text, p_links jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_today date := (now() at time zone 'Asia/Kolkata')::date; v_year bigint := app.current_year_id(); v_id bigint; v_links jsonb; v_read text := nullif(btrim(coalesce(p_read, '')), '');
begin
  if not coalesce(app.not_device(), false) then raise exception 'Not from this device'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) or not exists (select 1 from public.subject where id = p_subject and school_id = v_school) then raise exception 'Unknown class'; end if;
  if not coalesce(app.can_teach_lesson(p_section, p_subject), false) then raise exception 'Only the teacher of this subject can plan its lessons'; end if;
  if p_date is null or p_date < v_today then raise exception 'A lesson is planned for today or later'; end if;
  if p_date > (select end_date from public.academic_year where id = v_year) then raise exception 'That day is after the end of the year'; end if;
  if p_period is not null and p_period not between 1 and 20 then raise exception 'The period is a number from 1 to 20'; end if;
  if coalesce(cardinality(p_topics), 0) = 0 and v_read is null and nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'Choose the topics or write the plan'; end if;
  if char_length(v_read) > 1000 or char_length(p_note) > 2000 then raise exception 'That is too long'; end if;
  if exists (select 1 from unnest(coalesce(p_topics, '{}')) x where not exists (select 1 from acad.syllabus_topic t join acad.syllabus_unit u on u.id = t.unit_id where t.id = x and u.subject_id = p_subject and u.school_id = v_school)) then
    raise exception 'A topic is not in this subject''s syllabus'; end if;
  if jsonb_typeof(coalesce(p_links, '[]')) <> 'array' or jsonb_array_length(coalesce(p_links, '[]')) > 10 then raise exception 'Up to 10 links'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_links, '[]')) l where coalesce(l ->> 'url', '') !~ '^https://\S+$' or char_length(l ->> 'url') > 1000) then raise exception 'Links start with https://'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('title', left(coalesce(nullif(btrim(l ->> 'title'), ''), 'Link'), 160), 'url', l ->> 'url')), '[]') into v_links from jsonb_array_elements(coalesce(p_links, '[]')) l;
  if exists (select 1 from acad.lesson_plan x where x.section_id = p_section and x.subject_id = p_subject and x.on_date = p_date and coalesce(x.period, 0) = coalesce(p_period, 0) and x.id is distinct from p_id) then
    raise exception 'A lesson is already planned for that day and period'; end if;
  if p_id is null then
    insert into acad.lesson_plan (school_id, academic_year_id, section_id, subject_id, on_date, period, staff_id, topic_ids, read_first, note, links)
    values (v_school, v_year, p_section, p_subject, p_date, p_period, app.my_staff_id(), coalesce(p_topics, '{}'), v_read, nullif(btrim(coalesce(p_note, '')), ''), v_links) returning id into v_id;
  else
    update acad.lesson_plan set on_date = p_date, period = p_period, staff_id = app.my_staff_id(), topic_ids = coalesce(p_topics, '{}'), read_first = v_read, note = nullif(btrim(coalesce(p_note, '')), ''), links = v_links, updated_at = now()
     where id = p_id and school_id = v_school and section_id = p_section and subject_id = p_subject returning id into v_id;
    if v_id is null then raise exception 'That plan is no longer there'; end if;
  end if;
  return v_id;
end $$;

/* the school whose storage a plan's file goes to, for whoever may change the plan */
create or replace function public.plan_upload_ok(p_plan bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select p.school_id from acad.lesson_plan p where p.id = p_plan and p.school_id = public.current_school_id() and app.not_device() and app.can_teach_lesson(p.section_id, p.subject_id);
$$;
create or replace function public.remove_lesson_plan(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_upload_ok(p_id) is null then raise exception 'Only the teacher of this subject can remove the plan'; end if;
  delete from acad.lesson_plan where id = p_id;
end $$;
create or replace function public.add_plan_file(p_plan bigint, p_title text, p_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.plan_upload_ok(p_plan); v_id bigint; v_dir text;
begin
  if v_school is null then raise exception 'Only the teacher of this subject can add files'; end if;
  v_dir := public.tenant_prefix(v_school) || '/lessons/plan-' || p_plan || '/';
  if left(coalesce(p_key, ''), length(v_dir)) <> v_dir or substr(p_key, length(v_dir) + 1) !~ '^[0-9a-f-]{36}\.(pdf|docx|pptx|xlsx|jpg|png)$' then raise exception 'Upload the file first'; end if;
  if (select count(*) from acad.lesson_plan_file where plan_id = p_plan) >= 10 then raise exception 'Up to 10 files'; end if;
  insert into acad.lesson_plan_file (school_id, plan_id, title, file_key) values (v_school, p_plan, left(coalesce(nullif(btrim(p_title), ''), 'File'), 160), p_key) returning id into v_id;
  return v_id;
end $$;
create or replace function public.remove_plan_file(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from acad.lesson_plan_file f where f.id = p_id and public.plan_upload_ok(f.plan_id) is not null) then raise exception 'Only the teacher of this subject can remove files'; end if;
  delete from acad.lesson_plan_file where id = p_id;
end $$;
create or replace function public.plan_file_key(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select f.file_key from acad.lesson_plan_file f join acad.lesson_plan p on p.id = f.plan_id
   where f.id = p_id and p.school_id = public.current_school_id() and app.not_device() and app.can_see_lessons(p.section_id, p.subject_id);
$$;

/* the plans of a class: from today on for students and parents; for staff also earlier ones of this year with no lesson logged */
create or replace function public.lesson_plans(p_section bigint, p_subject bigint)
returns table (id bigint, on_date date, period smallint, teacher text, topics jsonb, read_first text, note text, links jsonb, files jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, p.on_date, p.period, st.full_name,
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'unit', u.title) order by u.seq, t.seq) from acad.syllabus_topic t join acad.syllabus_unit u on u.id = t.unit_id where t.id = any(p.topic_ids)), '[]'::jsonb),
    p.read_first, case when app.my_staff_id() is not null then p.note end, p.links,
    coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title) order by f.id) from acad.lesson_plan_file f where f.plan_id = p.id), '[]'::jsonb)
  from acad.lesson_plan p left join public.staff st on st.id = p.staff_id
  where p.school_id = public.current_school_id() and p.section_id = p_section and p.subject_id = p_subject and p.academic_year_id = app.current_year_id()
    and app.can_see_lessons(p_section, p_subject)
    and (p.on_date >= (now() at time zone 'Asia/Kolkata')::date or app.my_staff_id() is not null)
    and not exists (select 1 from acad.lesson_log l where l.subject_id = p.subject_id and l.on_date = p.on_date and (l.section_id = p.section_id or l.section_id is null) and (p.period is null or l.period is null or l.period = p.period))
  order by p.on_date, p.period nulls last limit 200;
$$;

revoke all on function public.save_lesson_plan(bigint, bigint, bigint, date, int, bigint[], text, text, jsonb), public.plan_upload_ok(bigint), public.remove_lesson_plan(bigint), public.add_plan_file(bigint, text, text),
  public.remove_plan_file(bigint), public.plan_file_key(bigint), public.lesson_plans(bigint, bigint) from public, anon;
grant execute on function public.save_lesson_plan(bigint, bigint, bigint, date, int, bigint[], text, text, jsonb), public.plan_upload_ok(bigint), public.remove_lesson_plan(bigint), public.add_plan_file(bigint, text, text),
  public.remove_plan_file(bigint), public.plan_file_key(bigint), public.lesson_plans(bigint, bigint) to authenticated;
