-- =============================================================================
-- 0491: indirect attainment (surveys), final attainment with targets, and the data behind the
-- NAAC / NBA exports. Colleges and universities only. Builds on 0270 and 0490.
--   Surveys (CO-wise for a course, PO-wise for a programme), rated on a Likert scale (default 1-5):
--   * course exit     - the course's students answer in CampusTwin (Course surveys);
--   * programme exit  - final-year students of the programme answer in CampusTwin;
--   * alumni, employer - they have no CampusTwin sign-in: a public link (and QR) per survey, or one
--     single-use invite link per person; nothing is created for them; name and organisation optional.
--     Rate-limited per link and per (hashed) address. Responses collected elsewhere (Google Forms,
--     paper) come in by CSV import. source = 'alumni_product' is kept for the Eternity Alumni
--     product to hand responses in later (no link to it yet).
--   Why not the Forms feature (0210): save_form deletes and re-inserts questions on every edit (an
--   item-to-CO link would not survive), form_response needs a signed-in user, and forms go to
--   sections, not to a course's registered students.
--   Anonymity: who answered (obe_survey_done) is kept apart from what was answered
--   (obe_survey_response, no person, day only); neither table is readable directly; staff see
--   counts and averages only; the change log records row counts only.
--   Indirect level = average rating / scale maximum x 3. A CO's indirect comes from course-exit
--   surveys; a PO's from programme-exit, alumni and employer surveys (each survey weighs the same).
--   final = (w x direct + (100 - w) x indirect) / 100 with w = school.obe_direct_weight; final = direct
--   when nobody answered. Met = final >= target (the CO's / PO's own, else the institution's).
-- =============================================================================
begin;

create table if not exists public.obe_survey (
  id               bigint generated always as identity primary key,
  school_id        bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  kind             text not null check (kind in ('course_exit', 'programme_exit', 'alumni', 'employer')),
  course_id        bigint references public.course(id) on delete cascade,
  programme_id     bigint references public.programme(id) on delete cascade,
  title            text not null check (char_length(title) between 1 and 160),
  scale_max        smallint not null default 5 check (scale_max between 3 and 10),
  status           text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  closes_at        timestamptz,
  link_token       text unique check (link_token is null or link_token ~ '^[a-f0-9]{48,64}$'),
  max_responses    int not null default 1000 check (max_responses between 1 and 5000),
  created_by       bigint references public.staff(id) on delete set null,
  created_at       timestamptz not null default now(),
  opened_at        timestamptz,
  check ((kind = 'course_exit') = (course_id is not null)),
  check ((kind <> 'course_exit') = (programme_id is not null))
);
create index if not exists idx_obe_survey_year on public.obe_survey (school_id, academic_year_id);
create index if not exists idx_obe_survey_course on public.obe_survey (course_id) where course_id is not null;
create index if not exists idx_obe_survey_programme on public.obe_survey (programme_id) where programme_id is not null;
create index if not exists idx_fk_obe_survey_created_by on public.obe_survey (created_by) where created_by is not null;

create table if not exists public.obe_survey_item (
  id        bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  survey_id bigint not null references public.obe_survey(id) on delete cascade,
  seq       smallint not null,
  co_id     bigint references public.course_outcome(id) on delete cascade,
  po_id     bigint references public.programme_outcome(id) on delete cascade,
  prompt    text not null check (char_length(prompt) between 1 and 700),
  check (num_nonnulls(co_id, po_id) = 1),
  unique (survey_id, seq)
);
create index if not exists idx_obe_survey_item_co on public.obe_survey_item (co_id) where co_id is not null;
create index if not exists idx_obe_survey_item_po on public.obe_survey_item (po_id) where po_id is not null;

create table if not exists public.obe_survey_invite (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  survey_id  bigint not null references public.obe_survey(id) on delete cascade,
  token      text not null unique check (token ~ '^[a-f0-9]{48,64}$'),
  label      text check (label is null or char_length(label) <= 120),
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_obe_survey_invite_survey on public.obe_survey_invite (survey_id);

-- what was answered: no person, no invite, the day only
create table if not exists public.obe_survey_response (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
  survey_id       bigint not null references public.obe_survey(id) on delete cascade,
  source          text not null check (source in ('student', 'link', 'invite', 'import', 'alumni_product')),
  respondent_name text check (respondent_name is null or char_length(respondent_name) <= 120),
  organisation    text check (organisation is null or char_length(organisation) <= 160),
  ratings         jsonb not null,
  answered_on     date not null default current_date
);
create index if not exists idx_obe_survey_response_survey on public.obe_survey_response (survey_id);

-- who answered (students), so nobody answers twice; no time kept
create table if not exists public.obe_survey_done (
  school_id  bigint not null references public.school(id) on delete cascade,
  survey_id  bigint not null references public.obe_survey(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  primary key (survey_id, student_id)
);
create index if not exists idx_obe_survey_done_student on public.obe_survey_done (student_id);

-- public-link hits, for the rate limit (hashed address, kept 2 days)
create table if not exists public.obe_survey_hit (
  id        bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  survey_id bigint not null references public.obe_survey(id) on delete cascade,
  ip_hash   text not null check (char_length(ip_hash) between 8 and 128),
  at        timestamptz not null default now()
);
create index if not exists idx_obe_survey_hit on public.obe_survey_hit (survey_id, at);

alter table public.obe_survey enable row level security;
alter table public.obe_survey_item enable row level security;
alter table public.obe_survey_invite enable row level security;
alter table public.obe_survey_response enable row level security;
alter table public.obe_survey_done enable row level security;
alter table public.obe_survey_hit enable row level security;
do $$
declare t text;
begin
  foreach t in array array['obe_survey', 'obe_survey_item', 'obe_survey_invite', 'obe_survey_response', 'obe_survey_done', 'obe_survey_hit'] loop
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
  end loop;
end $$;

-- may run this survey: the course's teachers for a course exit, HoD / programme coordinator for the rest, and the IQAC
create or replace function app.obe_survey_writer(p_kind text, p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_kind = 'course_exit' then app.obe_course_writer(p_course) else app.obe_programme_writer() end;
$$;
create or replace function app.obe_survey_reader(p_kind text, p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.obe_survey_writer(p_kind, p_course) or (coalesce(public.is_higher_ed(public.current_school_id()), false) and app.reads_accreditation());
$$;
revoke all on function app.obe_survey_writer(text, bigint), app.obe_survey_reader(text, bigint) from public, anon;
grant execute on function app.obe_survey_writer(text, bigint), app.obe_survey_reader(text, bigint) to authenticated;

drop policy if exists obe_survey_read on public.obe_survey;
create policy obe_survey_read on public.obe_survey for select to authenticated using (app.obe_survey_reader(kind, course_id));
drop policy if exists obe_survey_item_read on public.obe_survey_item;
create policy obe_survey_item_read on public.obe_survey_item for select to authenticated
  using (exists (select 1 from public.obe_survey s where s.id = survey_id and app.obe_survey_reader(s.kind, s.course_id)));
drop policy if exists obe_survey_invite_read on public.obe_survey_invite;
create policy obe_survey_invite_read on public.obe_survey_invite for select to authenticated
  using (exists (select 1 from public.obe_survey s where s.id = survey_id and app.obe_survey_writer(s.kind, s.course_id)));
grant select on public.obe_survey, public.obe_survey_item, public.obe_survey_invite to authenticated;
revoke insert, update, delete, truncate on public.obe_survey, public.obe_survey_item, public.obe_survey_invite from authenticated;
-- answers, who answered and hits: only through the functions below
revoke all on public.obe_survey_response, public.obe_survey_done, public.obe_survey_hit from authenticated, anon;
revoke all on public.obe_survey, public.obe_survey_item, public.obe_survey_invite from anon;

do $$
declare t record;
begin
  for t in select * from (values ('obe_survey', 'Outcome survey'), ('obe_survey_item', 'Outcome survey question'), ('obe_survey_invite', 'Outcome survey invite')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;
drop trigger if exists trg_obe_log_ins on public.obe_survey_response;
drop trigger if exists trg_obe_log_del on public.obe_survey_response;
create trigger trg_obe_log_ins after insert on public.obe_survey_response referencing new table as new_rows for each statement execute function app.obe_log_batch();
create trigger trg_obe_log_del after delete on public.obe_survey_response referencing old table as old_rows for each statement execute function app.obe_log_batch();

insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('obe_survey', 'A course or programme survey to answer', false, '{}', 930)
on conflict (key) do nothing;

-- ---- who is asked ---------------------------------------------------------------------------
-- course exit: the course's registered students that year where registration is used, else the students
-- of the sections the course is taught in; programme exit: students of the programme's final year
create or replace function app.obe_survey_students(p_survey bigint) returns setof bigint
language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  select * into s from public.obe_survey where id = p_survey;
  if s.kind = 'course_exit' then
    if exists (select 1 from public.course_registration cr join public.semester sm on sm.id = cr.semester_id join public.programme_course pc on pc.id = cr.programme_course_id
                where pc.course_id = s.course_id and sm.academic_year_id = s.academic_year_id and cr.school_id = s.school_id) then
      return query select distinct cr.student_id from public.course_registration cr join public.semester sm on sm.id = cr.semester_id
        join public.programme_course pc on pc.id = cr.programme_course_id
       where pc.course_id = s.course_id and sm.academic_year_id = s.academic_year_id and cr.school_id = s.school_id
         and cr.withdrawn_at is null and cr.status not in ('dropped', 'rejected', 'withdrawn', 'cancelled');
    else
      return query select distinct e.student_id from public.student_enrollment e
       where e.academic_year_id = s.academic_year_id and e.status = 'active' and e.school_id = s.school_id
         and e.section_id in (select ta.section_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
                               where sb.course_id = s.course_id and ta.academic_year_id = s.academic_year_id and ta.school_id = s.school_id);
    end if;
  elsif s.kind = 'programme_exit' then
    return query select distinct e.student_id from public.student_enrollment e join public.section sec on sec.id = e.section_id
      join public.class cl on cl.id = sec.class_id join public.programme p on p.id = cl.programme_id
     where p.id = s.programme_id and cl.year_no = p.years and e.academic_year_id = s.academic_year_id and e.status = 'active' and e.school_id = s.school_id;
  end if;
end $$;
revoke all on function app.obe_survey_students(bigint) from public, anon, authenticated;

-- the answers kept: known questions, whole numbers on the scale; at least one
create or replace function app.obe_clean_ratings(p_survey bigint, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_max int;
begin
  select scale_max into v_max from public.obe_survey where id = p_survey;
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'No answers'; end if;
  if exists (select 1 from jsonb_each(p) e where e.value <> 'null'::jsonb and not (
       e.key ~ '^\d{1,18}$' and exists (select 1 from public.obe_survey_item i where i.id = e.key::bigint and i.survey_id = p_survey)
       and jsonb_typeof(e.value) = 'number' and (e.value #>> '{}') ~ '^\d{1,2}$' and (e.value #>> '{}')::int between 1 and v_max)) then
    raise exception 'An answer is not on the scale (1 to %)', v_max;
  end if;
  select coalesce(jsonb_object_agg(e.key, (e.value #>> '{}')::int), '{}') into v from jsonb_each(p) e where e.value <> 'null'::jsonb;
  if v = '{}'::jsonb then raise exception 'Answer at least one question'; end if;
  return v;
end $$;
revoke all on function app.obe_clean_ratings(bigint, jsonb) from public, anon, authenticated;

create or replace function app.obe_token() returns text language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 24);
$$;
revoke all on function app.obe_token() from public, anon, authenticated;

-- ---- staff: make, open, close ------------------------------------------------------------------
-- p: {kind, course_id | programme_id, title, scale_max, closes_at, max_responses}; the questions come from the COs / POs
create or replace function public.obe_save_survey(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := p_id; s record; v_kind text; v_course bigint; v_prog bigint; v_answered boolean := false;
begin
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Outcome surveys are for colleges and universities'; end if;
  if v_id is not null then
    select * into s from public.obe_survey where id = v_id and school_id = public.current_school_id();
    if s.id is null then raise exception 'Unknown survey'; end if;
    v_kind := s.kind; v_course := s.course_id; v_prog := s.programme_id;
    v_answered := exists (select 1 from public.obe_survey_response r where r.survey_id = v_id);
  else
    v_kind := p ->> 'kind'; v_course := nullif(p ->> 'course_id', '')::bigint; v_prog := nullif(p ->> 'programme_id', '')::bigint;
    if v_kind is null or v_kind not in ('course_exit', 'programme_exit', 'alumni', 'employer') then raise exception 'Choose the kind of survey'; end if;
    if v_kind = 'course_exit' then
      v_prog := null;
      if not exists (select 1 from public.course c where c.id = v_course and c.school_id = public.current_school_id()) then raise exception 'Choose the course'; end if;
    else
      v_course := null;
      if not exists (select 1 from public.programme x where x.id = v_prog and x.school_id = public.current_school_id()) then raise exception 'Choose the programme'; end if;
    end if;
  end if;
  if not app.obe_survey_writer(v_kind, v_course) then
    raise exception 'Only the IQAC, the course''s teachers (course exit) or the HoD and programme coordinator (programme surveys) run these surveys';
  end if;
  if nullif(btrim(p ->> 'title'), '') is null then raise exception 'Give the survey a title'; end if;
  if nullif(p ->> 'closes_at', '') is not null and (p ->> 'closes_at')::timestamptz <= now() then raise exception 'The closing date is in the past'; end if;
  if v_id is null then
    insert into public.obe_survey (school_id, academic_year_id, kind, course_id, programme_id, title, scale_max, closes_at, max_responses, created_by)
    values (public.current_school_id(), app.current_year_id(), v_kind, v_course, v_prog, left(btrim(p ->> 'title'), 160),
            coalesce(nullif(p ->> 'scale_max', '')::smallint, 5), nullif(p ->> 'closes_at', '')::timestamptz,
            coalesce(nullif(p ->> 'max_responses', '')::int, 1000), app.my_staff_id())
    returning id into v_id;
  else
    update public.obe_survey set title = left(btrim(p ->> 'title'), 160), closes_at = nullif(p ->> 'closes_at', '')::timestamptz,
      max_responses = coalesce(nullif(p ->> 'max_responses', '')::int, max_responses),
      scale_max = case when v_answered then scale_max else coalesce(nullif(p ->> 'scale_max', '')::smallint, scale_max) end
     where id = v_id;
  end if;
  -- the questions follow the outcomes until the first answer
  if not v_answered then
    delete from public.obe_survey_item where survey_id = v_id;
    if v_kind = 'course_exit' then
      insert into public.obe_survey_item (school_id, survey_id, seq, co_id, prompt)
      select public.current_school_id(), v_id, row_number() over (order by co.sort, co.code), co.id, left(co.code || ': ' || co.statement, 700)
        from public.course_outcome co where co.course_id = v_course;
    else
      insert into public.obe_survey_item (school_id, survey_id, seq, po_id, prompt)
      select public.current_school_id(), v_id, row_number() over (order by po.kind, po.sort, po.code), po.id, left(po.code || ': ' || po.statement, 700)
        from public.programme_outcome po where po.programme_id = v_prog;
    end if;
  end if;
  return v_id;
end $$;
revoke all on function public.obe_save_survey(bigint, jsonb) from public, anon;
grant execute on function public.obe_save_survey(bigint, jsonb) to authenticated;

create or replace function public.obe_survey_status(p_id bigint, p_status text) returns text
language plpgsql security definer set search_path = '' as $$
declare s record; v_sid bigint; v_label text;
begin
  select * into s from public.obe_survey where id = p_id and school_id = public.current_school_id();
  if s.id is null then raise exception 'Unknown survey'; end if;
  if not app.obe_survey_writer(s.kind, s.course_id) then raise exception 'Only the people who run this survey can open or close it'; end if;
  if p_status not in ('open', 'closed', 'draft') then raise exception 'Unknown status'; end if;
  if p_status = 'open' then
    if not exists (select 1 from public.obe_survey_item i where i.survey_id = p_id) then raise exception 'Add the outcomes first: the survey asks about each one'; end if;
    if s.closes_at is not null and s.closes_at <= now() then raise exception 'Move the closing date to the future first'; end if;
    update public.obe_survey set status = 'open', opened_at = coalesce(opened_at, now()),
      link_token = case when kind in ('alumni', 'employer') then coalesce(link_token, app.obe_token()) end where id = p_id;
    -- students are told once, in the app
    if s.kind in ('course_exit', 'programme_exit') and s.opened_at is null then
      v_label := case when s.kind = 'course_exit' then (select c.code || ' ' || c.name from public.course c where c.id = s.course_id)
                      else (select x.code from public.programme x where x.id = s.programme_id) end;
      for v_sid in select x from app.obe_survey_students(p_id) x limit 3000 loop
        perform public.notify_safe(s.school_id, 'obe_survey', 'obe_survey:' || p_id || ':' || v_sid, null, null, v_sid, '{}'::jsonb,
          'Survey: ' || left(coalesce(v_label, s.title), 80), 'How well did ' || left(coalesce(v_label, 'your programme'), 80) || ' meet its outcomes? A few ratings, anonymous.',
          '/dashboard/outcomes/surveys');
      end loop;
    end if;
  else
    update public.obe_survey set status = p_status where id = p_id;
  end if;
  return (select link_token from public.obe_survey where id = p_id);
end $$;
revoke all on function public.obe_survey_status(bigint, text) from public, anon;
grant execute on function public.obe_survey_status(bigint, text) to authenticated;

create or replace function public.obe_delete_survey(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  select * into s from public.obe_survey where id = p_id and school_id = public.current_school_id();
  if s.id is null then raise exception 'Unknown survey'; end if;
  if not app.obe_survey_writer(s.kind, s.course_id) then raise exception 'Only the people who run this survey can remove it'; end if;
  if exists (select 1 from public.obe_survey_response r where r.survey_id = p_id) and not app.does_accreditation() then
    raise exception 'People have answered; only the IQAC can remove it now';
  end if;
  delete from public.obe_survey where id = p_id;
end $$;
revoke all on function public.obe_delete_survey(bigint) from public, anon;
grant execute on function public.obe_delete_survey(bigint) to authenticated;

-- single-use invite links (alumni and employer surveys): one per label (a name or address the office keeps), up to 500 at a time
create or replace function public.obe_make_invites(p_id bigint, p_labels jsonb)
returns table (id bigint, token text, label text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare s record;
begin
  select * into s from public.obe_survey x where x.id = p_id and x.school_id = public.current_school_id();
  if s.id is null then raise exception 'Unknown survey'; end if;
  if s.kind not in ('alumni', 'employer') then raise exception 'Invite links are for alumni and employer surveys; students answer in CampusTwin'; end if;
  if not app.obe_survey_writer(s.kind, s.course_id) then raise exception 'Only the people who run this survey can make invite links'; end if;
  if jsonb_typeof(p_labels) is distinct from 'array' or jsonb_array_length(p_labels) not between 1 and 500 then raise exception 'Make 1 to 500 links at a time'; end if;
  return query
  with ins as (insert into public.obe_survey_invite (school_id, survey_id, token, label)
               select s.school_id, s.id, app.obe_token(), left(nullif(btrim(l), ''), 120) from jsonb_array_elements_text(p_labels) l
               returning obe_survey_invite.id i, obe_survey_invite.token t, obe_survey_invite.label lb)
  select ins.i, ins.t, ins.lb from ins order by ins.i;
end $$;
revoke all on function public.obe_make_invites(bigint, jsonb) from public, anon;
grant execute on function public.obe_make_invites(bigint, jsonb) to authenticated;

-- responses collected elsewhere: [{name, organisation, ratings: {item_id: n}}], up to 2000 rows
create or replace function public.obe_import_responses(p_id bigint, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare s record; n int; v_bad int;
begin
  select * into s from public.obe_survey x where x.id = p_id and x.school_id = public.current_school_id();
  if s.id is null then raise exception 'Unknown survey'; end if;
  if not app.obe_survey_writer(s.kind, s.course_id) then raise exception 'Only the people who run this survey can import answers'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2000 then raise exception 'Import 1 to 2000 rows at a time'; end if;
  if (select count(*) from public.obe_survey_response r where r.survey_id = p_id) + jsonb_array_length(p_rows) > s.max_responses then
    raise exception 'That would pass the survey''s limit of % answers', s.max_responses;
  end if;
  -- each row is checked like a typed answer; a bad row stops the import and says which
  select min(o) into v_bad from jsonb_array_elements(p_rows) with ordinality x(r, o)
   where jsonb_typeof(r -> 'ratings') is distinct from 'object'
      or exists (select 1 from jsonb_each(r -> 'ratings') e where e.value <> 'null'::jsonb and not (
           e.key ~ '^\d{1,18}$' and exists (select 1 from public.obe_survey_item i where i.id = e.key::bigint and i.survey_id = p_id)
           and jsonb_typeof(e.value) = 'number' and (e.value #>> '{}') ~ '^\d{1,2}$' and (e.value #>> '{}')::int between 1 and s.scale_max))
      or not exists (select 1 from jsonb_each(r -> 'ratings') e where e.value <> 'null'::jsonb);
  if v_bad is not null then raise exception 'Row %: ratings must be whole numbers from 1 to % for this survey''s outcomes', v_bad, s.scale_max; end if;
  insert into public.obe_survey_response (school_id, survey_id, source, respondent_name, organisation, ratings)
  select s.school_id, s.id, 'import', left(nullif(btrim(r ->> 'name'), ''), 120), left(nullif(btrim(r ->> 'organisation'), ''), 160),
         (select jsonb_object_agg(e.key, (e.value #>> '{}')::int) from jsonb_each(r -> 'ratings') e where e.value <> 'null'::jsonb)
    from jsonb_array_elements(p_rows) r;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.obe_import_responses(bigint, jsonb) from public, anon;
grant execute on function public.obe_import_responses(bigint, jsonb) to authenticated;

-- the surveys of a year with their counts
create or replace function public.obe_surveys(p_year bigint default null)
returns table (id bigint, kind text, course_id bigint, programme_id bigint, target text, title text, status text, scale_max smallint, closes_at timestamptz,
               link_token text, items int, responses int, asked int, answered int, invites int, invites_used int, can_edit boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.course_id, s.programme_id,
    coalesce((select c.code || ' ' || c.name from public.course c where c.id = s.course_id), (select x.code || ' ' || x.name from public.programme x where x.id = s.programme_id)),
    s.title, s.status, s.scale_max, s.closes_at,
    case when app.obe_survey_writer(s.kind, s.course_id) then s.link_token end,
    (select count(*)::int from public.obe_survey_item i where i.survey_id = s.id),
    (select count(*)::int from public.obe_survey_response r where r.survey_id = s.id),
    case when s.kind in ('course_exit', 'programme_exit') then (select count(*)::int from app.obe_survey_students(s.id)) end,
    case when s.kind in ('course_exit', 'programme_exit') then (select count(*)::int from public.obe_survey_done d where d.survey_id = s.id) end,
    (select count(*)::int from public.obe_survey_invite v where v.survey_id = s.id),
    (select count(*)::int from public.obe_survey_invite v where v.survey_id = s.id and v.used_at is not null),
    app.obe_survey_writer(s.kind, s.course_id)
  from public.obe_survey s
  where s.school_id = public.current_school_id() and s.academic_year_id = coalesce(p_year, app.current_year_id())
    and app.obe_survey_reader(s.kind, s.course_id)
  order by s.kind, s.created_at desc;
$$;
revoke all on function public.obe_surveys(bigint) from public, anon;
grant execute on function public.obe_surveys(bigint) to authenticated;

-- results per question: count, average, level (0-3) and the spread of ratings
create or replace function public.obe_survey_results(p_id bigint)
returns table (item_id bigint, seq smallint, prompt text, co_id bigint, po_id bigint, answers int, average numeric, level numeric, spread int[])
language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  select * into s from public.obe_survey x where x.id = p_id and x.school_id = public.current_school_id();
  if s.id is null or not app.obe_survey_reader(s.kind, s.course_id) then raise exception 'Unknown survey'; end if;
  return query
  with v as (select (e.key)::bigint iid, (e.value #>> '{}')::int val from public.obe_survey_response r, jsonb_each(r.ratings) e where r.survey_id = p_id)
  select i.id, i.seq, i.prompt, i.co_id, i.po_id, count(v.val)::int, round(avg(v.val), 2), round(avg(v.val)::numeric / s.scale_max * 3, 2),
    array(select (select count(*)::int from v v2 where v2.iid = i.id and v2.val = g) from generate_series(1, s.scale_max::int) g order by g)
  from public.obe_survey_item i left join v on v.iid = i.id
  where i.survey_id = p_id
  group by i.id, i.seq, i.prompt, i.co_id, i.po_id order by i.seq;
end $$;
revoke all on function public.obe_survey_results(bigint) from public, anon;
grant execute on function public.obe_survey_results(bigint) to authenticated;

-- ---- students answer in CampusTwin --------------------------------------------------------------
create or replace function public.obe_my_surveys()
returns table (id bigint, kind text, title text, target text, closes_at timestamptz, questions int, done boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.title,
    coalesce((select c.code || ' ' || c.name from public.course c where c.id = s.course_id), (select x.code || ' ' || x.name from public.programme x where x.id = s.programme_id)),
    s.closes_at, (select count(*)::int from public.obe_survey_item i where i.survey_id = s.id),
    exists (select 1 from public.obe_survey_done d where d.survey_id = s.id and d.student_id = app.me_student())
  from public.obe_survey s
  where app.me_student() is not null and s.school_id = public.current_school_id() and public.is_higher_ed(s.school_id)
    and s.kind in ('course_exit', 'programme_exit') and s.status = 'open' and (s.closes_at is null or s.closes_at > now())
    and app.me_student() in (select app.obe_survey_students(s.id))
  order by s.closes_at nulls last, s.id;
$$;
revoke all on function public.obe_my_surveys() from public, anon;
grant execute on function public.obe_my_surveys() to authenticated;

create or replace function public.obe_student_survey(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record; v_me bigint := app.me_student();
begin
  select * into s from public.obe_survey x where x.id = p_id and x.school_id = public.current_school_id() and x.kind in ('course_exit', 'programme_exit');
  if s.id is null or v_me is null or not (v_me in (select app.obe_survey_students(p_id))) then raise exception 'This survey is not for you'; end if;
  return jsonb_build_object('id', s.id, 'title', s.title, 'scale_max', s.scale_max, 'open', s.status = 'open' and (s.closes_at is null or s.closes_at > now()),
    'done', exists (select 1 from public.obe_survey_done d where d.survey_id = p_id and d.student_id = v_me),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'prompt', i.prompt) order by i.seq) from public.obe_survey_item i where i.survey_id = p_id), '[]'));
end $$;
revoke all on function public.obe_student_survey(bigint) from public, anon;
grant execute on function public.obe_student_survey(bigint) to authenticated;

create or replace function public.obe_submit_student_survey(p_id bigint, p_ratings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s record; v_me bigint := app.me_student(); v jsonb;
begin
  select * into s from public.obe_survey x where x.id = p_id and x.school_id = public.current_school_id() and x.kind in ('course_exit', 'programme_exit');
  if s.id is null or v_me is null or not (v_me in (select app.obe_survey_students(p_id))) then raise exception 'This survey is not for you'; end if;
  if s.status <> 'open' or (s.closes_at is not null and s.closes_at <= now()) then raise exception 'This survey is closed'; end if;
  v := app.obe_clean_ratings(p_id, p_ratings);
  insert into public.obe_survey_done (school_id, survey_id, student_id) values (s.school_id, p_id, v_me) on conflict do nothing;
  if not found then raise exception 'You have already answered this survey'; end if;
  insert into public.obe_survey_response (school_id, survey_id, source, ratings) values (s.school_id, p_id, 'student', v);
end $$;
revoke all on function public.obe_submit_student_survey(bigint, jsonb) from public, anon;
grant execute on function public.obe_submit_student_survey(bigint, jsonb) to authenticated;

-- ---- alumni and employers: public links (called by CampusTwin's server only) ----------------------
create or replace function public.obe_public_survey(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record; v_invite record;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48,64}$' then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  select * into s from public.obe_survey x where x.link_token = p_token;
  if s.id is null then
    select v.survey_id, v.used_at into v_invite from public.obe_survey_invite v where v.token = p_token;
    if v_invite.survey_id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
    if v_invite.used_at is not null then return jsonb_build_object('ok', false, 'reason', 'used'); end if;
    select * into s from public.obe_survey x where x.id = v_invite.survey_id;
  end if;
  if s.kind not in ('alumni', 'employer') or not public.is_higher_ed(s.school_id) then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if s.status <> 'open' or (s.closes_at is not null and s.closes_at <= now())
     or (select count(*) from public.obe_survey_response r where r.survey_id = s.id) >= s.max_responses then
    return jsonb_build_object('ok', false, 'reason', 'closed', 'institution', (select sc.name from public.school sc where sc.id = s.school_id));
  end if;
  return jsonb_build_object('ok', true, 'kind', s.kind, 'title', s.title, 'scale_max', s.scale_max,
    'institution', (select sc.name from public.school sc where sc.id = s.school_id),
    'programme', (select x.name from public.programme x where x.id = s.programme_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'prompt', i.prompt) order by i.seq) from public.obe_survey_item i where i.survey_id = s.id), '[]'));
end $$;
revoke all on function public.obe_public_survey(text) from public, anon, authenticated;
grant execute on function public.obe_public_survey(text) to service_role;

-- p_ip_hash: a salted hash of the visitor's address, made by CampusTwin's server
create or replace function public.obe_public_submit(p_token text, p_ratings jsonb, p_name text, p_org text, p_ip_hash text) returns text
language plpgsql security definer set search_path = '' as $$
declare s record; v_source text := 'link'; v_inv bigint; v jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48,64}$' then raise exception 'This link is not valid'; end if;
  if p_ip_hash is null or char_length(p_ip_hash) not between 8 and 128 then raise exception 'This link is not valid'; end if;
  select * into s from public.obe_survey x where x.link_token = p_token for update;
  if s.id is null then
    select * into s from public.obe_survey x where x.id = (select v2.survey_id from public.obe_survey_invite v2 where v2.token = p_token) for update;
    v_source := 'invite';
  end if;
  if s.id is null or s.kind not in ('alumni', 'employer') or not public.is_higher_ed(s.school_id) then raise exception 'This link is not valid'; end if;
  if s.status <> 'open' or (s.closes_at is not null and s.closes_at <= now()) then raise exception 'This survey is closed'; end if;
  if (select count(*) from public.obe_survey_response r where r.survey_id = s.id) >= s.max_responses then raise exception 'This survey is closed'; end if;
  -- rate limits: 5 answers an hour from one address, 200 an hour per survey
  delete from public.obe_survey_hit where survey_id = s.id and at < now() - interval '2 days';
  if (select count(*) from public.obe_survey_hit h where h.survey_id = s.id and h.ip_hash = p_ip_hash and h.at > now() - interval '1 hour') >= 5
     or (select count(*) from public.obe_survey_hit h where h.survey_id = s.id and h.at > now() - interval '1 hour') >= 200 then
    raise exception 'Too many answers just now. Please try again in an hour.';
  end if;
  v := app.obe_clean_ratings(s.id, p_ratings);
  insert into public.obe_survey_hit (school_id, survey_id, ip_hash) values (s.school_id, s.id, p_ip_hash);
  if v_source = 'invite' then
    -- single use, atomically
    update public.obe_survey_invite set used_at = now() where token = p_token and used_at is null returning id into v_inv;
    if v_inv is null then raise exception 'This link has already been used'; end if;
  end if;
  insert into public.obe_survey_response (school_id, survey_id, source, respondent_name, organisation, ratings)
  values (s.school_id, s.id, v_source, left(nullif(btrim(p_name), ''), 120), left(nullif(btrim(p_org), ''), 160), v);
  return 'ok';
end $$;
revoke all on function public.obe_public_submit(text, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.obe_public_submit(text, jsonb, text, text, text) to service_role;

-- ---- indirect, final, targets -------------------------------------------------------------------
create or replace function app.obe_co_indirect(p_courses bigint[], p_year bigint)
returns table (co_id bigint, indirect numeric, answers int)
language sql stable security definer set search_path = '' as $$
  select i.co_id, round(avg((e.value #>> '{}')::numeric / s.scale_max) * 3, 2), count(*)::int
  from public.obe_survey s join public.obe_survey_item i on i.survey_id = s.id
  join public.obe_survey_response r on r.survey_id = s.id
  cross join lateral jsonb_each(r.ratings) e
  where s.kind = 'course_exit' and s.course_id = any(p_courses) and s.academic_year_id = p_year
    and s.school_id = public.current_school_id() and e.key = i.id::text
  group by i.co_id;
$$;
create or replace function app.obe_po_indirect(p_programme bigint, p_year bigint)
returns table (po_id bigint, indirect numeric, answers int, surveys int)
language sql stable security definer set search_path = '' as $$
  with per as (
    select i.po_id, s.id sid, avg((e.value #>> '{}')::numeric / s.scale_max) * 3 lvl, count(*) n
    from public.obe_survey s join public.obe_survey_item i on i.survey_id = s.id
    join public.obe_survey_response r on r.survey_id = s.id
    cross join lateral jsonb_each(r.ratings) e
    where s.kind in ('programme_exit', 'alumni', 'employer') and s.programme_id = p_programme and s.academic_year_id = p_year
      and s.school_id = public.current_school_id() and e.key = i.id::text
    group by i.po_id, s.id)
  select per.po_id, round(avg(per.lvl), 2), sum(per.n)::int, count(*)::int from per group by per.po_id;
$$;
create or replace function app.obe_co_full(p_courses bigint[], p_year bigint)
returns table (co_id bigint, course_id bigint, measures int, students int, reached int, pct numeric, direct smallint,
               indirect numeric, answers int, final numeric, target numeric)
language sql stable security definer set search_path = '' as $$
  with cfg as (select s.obe_direct_weight wt, s.obe_target_level tl from public.school s where s.id = public.current_school_id())
  select d.co_id, d.course_id, d.measures, d.students, d.reached, d.pct, d.level, i.indirect, coalesce(i.answers, 0),
    case when d.level is null then null when i.indirect is null then d.level::numeric
         else round(((select wt from cfg) * d.level + (100 - (select wt from cfg)) * i.indirect) / 100, 2) end,
    coalesce(co.target_level, (select tl from cfg))
  from app.obe_co_direct(p_courses, p_year) d join public.course_outcome co on co.id = d.co_id
  left join app.obe_co_indirect(p_courses, p_year) i on i.co_id = d.co_id;
$$;
revoke all on function app.obe_co_indirect(bigint[], bigint), app.obe_po_indirect(bigint, bigint), app.obe_co_full(bigint[], bigint) from public, anon, authenticated;

create or replace function public.obe_course_attainment(p_course bigint, p_year bigint default null)
returns table (co_id bigint, code text, statement text, bloom text, measures int, students int, reached int, pct numeric,
               direct smallint, indirect numeric, answers int, final numeric, target numeric, met boolean, open_actions int)
language plpgsql stable security definer set search_path = '' as $$
declare v_year bigint := coalesce(p_year, app.current_year_id());
begin
  if not exists (select 1 from public.course c where c.id = p_course and c.school_id = public.current_school_id()) then raise exception 'Unknown course'; end if;
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Outcomes are for colleges and universities'; end if;
  if not (app.reads_accreditation() or app.teaches_course_now(p_course) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the IQAC, the head or this course''s teachers can see its outcomes'; end if;
  return query
  select co.id, co.code, co.statement, co.bloom, f.measures, f.students, f.reached, f.pct, f.direct, f.indirect, f.answers, f.final, f.target,
    case when f.final is null then null else f.final >= f.target end,
    (select count(*)::int from public.obe_action a where a.co_id = co.id and a.status = 'open')
  from public.course_outcome co join app.obe_co_full(array[p_course], v_year) f on f.co_id = co.id
  order by co.sort, co.code;
end $$;
revoke all on function public.obe_course_attainment(bigint, bigint) from public, anon;
grant execute on function public.obe_course_attainment(bigint, bigint) to authenticated;

create or replace function app.obe_programme_reader() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_higher_ed(public.current_school_id()), false) and (app.reads_accreditation() or app.my_access_types() && array['dept_head', 'programme_coord']);
$$;
revoke all on function app.obe_programme_reader() from public, anon;
grant execute on function app.obe_programme_reader() to authenticated;

-- POs: direct from the mapped COs' DIRECT levels (as 0270), indirect from programme surveys, final, target
create or replace function public.obe_programme_attainment(p_programme bigint, p_year bigint default null)
returns table (po_id bigint, kind text, code text, statement text, mapped_cos int, measured_cos int, direct numeric,
               indirect numeric, answers int, final numeric, target numeric, met boolean, open_actions int)
language plpgsql stable security definer set search_path = '' as $$
declare v_year bigint := coalesce(p_year, app.current_year_id()); v_courses bigint[]; v_w numeric; v_t numeric;
begin
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = public.current_school_id()) then raise exception 'Unknown programme'; end if;
  if not app.obe_programme_reader() then raise exception 'Only the IQAC, the head, the HoD or the programme coordinator can see programme attainment'; end if;
  select coalesce(array_agg(pc.course_id), '{}') into v_courses from public.programme_course pc where pc.programme_id = p_programme;
  select s.obe_direct_weight, s.obe_target_level into v_w, v_t from public.school s where s.id = public.current_school_id();
  return query
  with lv as (select * from app.obe_co_direct(v_courses, v_year)),
  dir as (select po.id, po.kind, po.code, po.statement, po.sort, po.target_level,
            count(m.co_id)::int mapped, count(lv.level)::int measured,
            round(sum(m.level * lv.level)::numeric / nullif(sum(m.level) filter (where lv.level is not null), 0), 2) d
          from public.programme_outcome po
          left join public.co_po_map m on m.po_id = po.id
          left join lv on lv.co_id = m.co_id
          where po.programme_id = p_programme
          group by po.id, po.kind, po.code, po.statement, po.sort, po.target_level)
  select dir.id, dir.kind, dir.code, dir.statement, dir.mapped, dir.measured, dir.d, ind.indirect, coalesce(ind.answers, 0),
    case when dir.d is null then null when ind.indirect is null then dir.d else round((v_w * dir.d + (100 - v_w) * ind.indirect) / 100, 2) end,
    coalesce(dir.target_level, v_t),
    case when dir.d is null then null
         else (case when ind.indirect is null then dir.d else round((v_w * dir.d + (100 - v_w) * ind.indirect) / 100, 2) end) >= coalesce(dir.target_level, v_t) end,
    (select count(*)::int from public.obe_action a where a.po_id = dir.id and a.status = 'open')
  from dir left join app.obe_po_indirect(p_programme, v_year) ind on ind.po_id = dir.id
  order by dir.kind, dir.sort, dir.code;
end $$;
revoke all on function public.obe_programme_attainment(bigint, bigint) from public, anon;
grant execute on function public.obe_programme_attainment(bigint, bigint) to authenticated;

-- every CO of the programme's courses with its attainment (NBA SAR: CO attainment of all courses)
create or replace function public.obe_programme_cos(p_programme bigint, p_year bigint default null)
returns table (course_id bigint, course_code text, course_name text, semester_no smallint, co_id bigint, co_code text, statement text,
               measures int, direct smallint, indirect numeric, final numeric, target numeric, met boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_year bigint := coalesce(p_year, app.current_year_id()); v_courses bigint[];
begin
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = public.current_school_id()) then raise exception 'Unknown programme'; end if;
  if not app.obe_programme_reader() then raise exception 'Only the IQAC, the head, the HoD or the programme coordinator can see programme attainment'; end if;
  select coalesce(array_agg(pc.course_id), '{}') into v_courses from public.programme_course pc where pc.programme_id = p_programme;
  return query
  select c.id, c.code, c.name, (select min(pc.semester_no) from public.programme_course pc where pc.programme_id = p_programme and pc.course_id = c.id),
    co.id, co.code, co.statement, f.measures, f.direct, f.indirect, f.final, f.target, case when f.final is null then null else f.final >= f.target end
  from app.obe_co_full(v_courses, v_year) f join public.course_outcome co on co.id = f.co_id join public.course c on c.id = f.course_id
  order by 4 nulls last, c.code, co.sort, co.code;
end $$;
revoke all on function public.obe_programme_cos(bigint, bigint) from public, anon;
grant execute on function public.obe_programme_cos(bigint, bigint) to authenticated;

-- the programme's course-PO matrix: each course's average mapping strength to each PO (NBA SAR)
create or replace function public.obe_programme_matrix(p_programme bigint)
returns table (course_id bigint, course_code text, course_name text, semester_no smallint, po_id bigint, po_code text, strength numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = public.current_school_id()) then raise exception 'Unknown programme'; end if;
  if not app.obe_programme_reader() then raise exception 'Only the IQAC, the head, the HoD or the programme coordinator can see programme attainment'; end if;
  return query
  select c.id, c.code, c.name, min(pc.semester_no), po.id, po.code, round(avg(m.level), 2)
  from public.programme_course pc join public.course c on c.id = pc.course_id
  join public.course_outcome co on co.course_id = c.id
  join public.co_po_map m on m.co_id = co.id
  join public.programme_outcome po on po.id = m.po_id and po.programme_id = p_programme
  where pc.programme_id = p_programme
  group by c.id, c.code, c.name, po.id, po.code
  order by 4 nulls last, c.code, po.code;
end $$;
revoke all on function public.obe_programme_matrix(bigint) from public, anon;
grant execute on function public.obe_programme_matrix(bigint) to authenticated;

-- what OBE data the institution holds this year (NAAC / NBA readiness and the missing-data list)
create or replace function public.obe_summary(p_year bigint default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.reads_accreditation() then jsonb_build_object(
    'year_id', coalesce(p_year, app.current_year_id()),
    'year', (select y.name from public.academic_year y where y.id = coalesce(p_year, app.current_year_id())),
    'direct_weight', (select s.obe_direct_weight from public.school s where s.id = public.current_school_id()),
    'target_level', (select s.obe_target_level from public.school s where s.id = public.current_school_id()),
    'tests_with_questions', (select count(distinct p.assessment_id) from public.obe_part p join public.assessment a on a.id = p.assessment_id
                              where p.school_id = public.current_school_id() and a.academic_year_id = coalesce(p_year, app.current_year_id()) and p.co_id is not null),
    'courses_with_questions', (select count(distinct sb.course_id) from public.obe_part p join public.assessment a on a.id = p.assessment_id join public.subject sb on sb.id = a.subject_id
                                where p.school_id = public.current_school_id() and a.academic_year_id = coalesce(p_year, app.current_year_id()) and p.co_id is not null),
    'rubrics', (select count(*) from public.obe_rubric r where r.school_id = public.current_school_id() and r.academic_year_id = coalesce(p_year, app.current_year_id())),
    'courses_with_rubrics', (select count(distinct sb.course_id) from public.obe_rubric r join public.subject sb on sb.id = r.subject_id
                              where r.school_id = public.current_school_id() and r.academic_year_id = coalesce(p_year, app.current_year_id())),
    'surveys', (select coalesce(jsonb_object_agg(k.kind, jsonb_build_object('surveys', k.n, 'answers', k.answers)), '{}') from (
                  select s.kind, count(*) n, (select count(*) from public.obe_survey_response r join public.obe_survey s2 on s2.id = r.survey_id
                                               where s2.kind = s.kind and s2.school_id = s.school_id and s2.academic_year_id = coalesce(p_year, app.current_year_id())) answers
                  from public.obe_survey s where s.school_id = public.current_school_id() and s.academic_year_id = coalesce(p_year, app.current_year_id())
                  group by s.kind, s.school_id) k),
    'courses_with_exit_survey', (select count(distinct s.course_id) from public.obe_survey s where s.school_id = public.current_school_id()
                                   and s.kind = 'course_exit' and s.academic_year_id = coalesce(p_year, app.current_year_id())
                                   and exists (select 1 from public.obe_survey_response r where r.survey_id = s.id)),
    'actions_open', (select count(*) from public.obe_action a where a.school_id = public.current_school_id() and a.status = 'open'),
    'actions_done', (select count(*) from public.obe_action a where a.school_id = public.current_school_id() and a.status = 'done'
                       and a.academic_year_id = coalesce(p_year, app.current_year_id())),
    'actions', (select count(*) from public.obe_action a where a.school_id = public.current_school_id() and a.academic_year_id = coalesce(p_year, app.current_year_id())),
    'pos_with_target', (select count(*) from public.programme_outcome po where po.school_id = public.current_school_id() and po.target_level is not null),
    'cos_mapped', (select count(distinct m.co_id) from public.co_po_map m where m.school_id = public.current_school_id()),
    'cos', (select count(*) from public.course_outcome co where co.school_id = public.current_school_id()),
    'can_edit', app.does_accreditation())
  end;
$$;
revoke all on function public.obe_summary(bigint) from public, anon;
grant execute on function public.obe_summary(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';
