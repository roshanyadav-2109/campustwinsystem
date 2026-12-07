-- 0847: Library OPAC and e-library (build-later #5). Plan and competitor comparison: eternity-plans/library-opac.md.
--   - The catalogue (ops.library_book) gains subject, type of material, year, rack and a short summary, so members can search and filter
--     by them. Search is one database function (title, author, subject, publisher, ISBN; type, language, subject, available now),
--     paged, with the copies and the shelf shown on the item page. Only a count of copies and the due date of a copy that is out are
--     shown, never who has it.
--   - Reserve (hold) a book that is out: the existing hold queue (ops.library_hold, the family is told when the copy is back, 3 days to
--     collect) is used as it is. A student reserves for self and a parent for the child (opac_hold); staff browse and borrow but do
--     not reserve (holds and their notices are kept per student, as in Operations).
--   - E-library: ops.library_link (the digital links) gains subject, provider, how it is reached (open / on the campus network /
--     login given by the library), who may see it (all / staff / one programme), an optional external file link and an on/off switch.
--     Links only: no file is stored here.
--   - A public, read-only catalogue per institution (/opac), switched on by the library (ops.library_opac_setting). The page reads
--     through functions only the server can call (service role), which refuse when the switch is off and return the catalogue and
--     availability only. Paged and size-limited.
--   - Usage counts for NAAC 4.2 (ops.library_usage_day): one counter row per day, kind, audience (student, staff, parent, public) and
--     e-resource, so the table cannot grow with traffic; the report function adds loans, borrowers and door visits.
-- Every table has school_id and a restrictive school rule; every write goes through a function (no direct write grant), as the
-- other library tables. scripts/test-0847.sql: the flow, the refusals and that one school never sees another's rows.
-- Undo: drop ops.library_opac_setting and ops.library_usage_day, the functions public.opac_* / public.library_opac_* /
-- public.library_resource_save / public.library_usage_report / app.opac_*, and the added columns (nothing else uses them).

-- ---------------------------------------------------------------------------------------------------------------------
-- Catalogue columns
-- ---------------------------------------------------------------------------------------------------------------------
alter table ops.library_book
  add column if not exists subject text check (subject is null or char_length(subject) <= 120),
  add column if not exists material_type text not null default 'book' check (material_type in ('book', 'reference', 'journal', 'thesis', 'audio_visual', 'other')),
  add column if not exists publication_year smallint check (publication_year is null or publication_year between 1000 and 2200),
  add column if not exists rack text check (rack is null or char_length(rack) <= 40),
  add column if not exists summary text check (summary is null or char_length(summary) <= 600);

create index if not exists library_book_title_trgm on ops.library_book using gin (title public.gin_trgm_ops);
create index if not exists library_book_author_trgm on ops.library_book using gin (author public.gin_trgm_ops);
create index if not exists library_book_subject_trgm on ops.library_book using gin (subject public.gin_trgm_ops);
create index if not exists library_book_new on ops.library_book (school_id, created_at desc) where is_active;

-- the stock view keeps its first columns as they were; the new ones follow
create or replace view ops.library_book_stock with (security_invoker = true) as
select
  b.id, b.accession_no, b.title, b.author, b.publisher, b.isbn, b.category,
  b.language, b.shelf, b.copies_total, b.is_active, b.created_at,
  coalesce(o.out_count, 0)::int                               as copies_out,
  greatest(b.copies_total - coalesce(o.out_count, 0), 0)::int as copies_available,
  b.subject, b.material_type, b.publication_year, b.rack, b.summary
from ops.library_book b
left join app.library_out_counts() o on o.book_id = b.id;

-- ---------------------------------------------------------------------------------------------------------------------
-- E-library: the digital links grow
-- ---------------------------------------------------------------------------------------------------------------------
alter table ops.library_link
  add column if not exists subject text check (subject is null or char_length(subject) <= 120),
  add column if not exists provider text check (provider is null or char_length(provider) <= 120),
  add column if not exists access text not null default 'open' check (access in ('open', 'campus', 'login')),
  add column if not exists audience text not null default 'all' check (audience in ('all', 'staff', 'program')),
  add column if not exists programme_id bigint references public.programme(id) on delete set null,
  add column if not exists file_url text check (file_url is null or (file_url ~ '^https://' and char_length(file_url) <= 1000)),
  add column if not exists description text check (description is null or char_length(description) <= 400),
  add column if not exists active boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'library_link_program_needs_programme' and conrelid = 'ops.library_link'::regclass) then
    alter table ops.library_link add constraint library_link_program_needs_programme check (audience <> 'program' or programme_id is not null);
  end if;
end $$;
create index if not exists library_link_programme on ops.library_link (programme_id) where programme_id is not null;
create index if not exists library_link_school on ops.library_link (school_id, active);

-- the programmes of the students this person owns (a student, or a parent's children), this year
create or replace function app.opac_my_programmes() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select distinct c.programme_id
    from public.student_enrollment e
    join public.academic_year y on y.id = e.academic_year_id and y.is_current
    join public.section s on s.id = e.section_id
    join public.class c on c.id = s.class_id
   where c.programme_id is not null and e.student_id in (select app.my_owned_students());
$$;
revoke all on function app.opac_my_programmes() from public, anon;
grant execute on function app.opac_my_programmes() to authenticated;

-- may this person see a link that is for this audience (and programme)? Staff see all of them; a student or parent sees
-- "all" and the links of their own programme.
create or replace function app.opac_link_visible(p_audience text, p_programme bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_audience
    when 'all' then true
    when 'staff' then app.my_staff_id() is not null
    when 'program' then app.my_staff_id() is not null or p_programme in (select app.opac_my_programmes())
    else false end;
$$;
revoke all on function app.opac_link_visible(text, bigint) from public, anon;
grant execute on function app.opac_link_visible(text, bigint) to authenticated;

-- Who runs the library desk side (e-resources, the public switch, usage). It lives in Eternity Operations (Library area), so it
-- follows Operations access (0314): p_write = false -> may read (library head or librarian, office, principal and management who read
-- every area); p_write = true -> may change (office, Operations Head, library head, librarian). Staff who only work in one branch
-- (unit staff) use the Operations Library screens for lending and do not change library-wide settings.
create or replace function app.opac_desk(p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.ops_manages('library'), false) or (not p_write and (coalesce(app.ops_head('library'), false)
    or coalesce(app.is_library(), false) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)))
$$;
revoke all on function app.opac_desk(boolean) from public, anon;
grant execute on function app.opac_desk(boolean) to authenticated;

drop policy if exists ll_read on ops.library_link;
create policy ll_read on ops.library_link for select to authenticated
  using ((select app.opac_desk(false))
         or (active and (select app.opac_link_visible(audience, programme_id))));

-- ---------------------------------------------------------------------------------------------------------------------
-- Public catalogue switch and usage counters
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists ops.library_opac_setting (
  school_id bigint primary key references public.school(id) on delete cascade,
  public_enabled boolean not null default false,
  public_intro text check (public_intro is null or char_length(public_intro) <= 400),
  updated_by bigint references public.staff(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists library_opac_setting_by on ops.library_opac_setting (updated_by);

create table if not exists ops.library_usage_day (
  school_id bigint not null references public.school(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('search', 'search_empty', 'item_view', 'resource_open', 'hold')),
  audience text not null check (audience in ('student', 'staff', 'parent', 'public')),
  resource_id bigint not null default 0,
  n integer not null default 0,
  primary key (school_id, day, kind, audience, resource_id)
);

do $$
declare t text;
begin
  foreach t in array array['library_opac_setting', 'library_usage_day'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('drop policy if exists %1$s_tenant on ops.%1$s', t);
    execute format('create policy %1$s_tenant on ops.%1$s as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists %1$s_read on ops.%1$s', t);
    execute format('create policy %1$s_read on ops.%1$s for select to authenticated using ((select app.opac_desk(false)))', t);
    execute format('revoke all on ops.%I from anon, authenticated', t);
    execute format('grant select on ops.%I to authenticated', t);
    execute format('grant all on ops.%I to service_role', t);
  end loop;
end $$;

create or replace function app.opac_count(p_school bigint, p_kind text, p_audience text, p_resource bigint default 0) returns void
language sql security definer set search_path = '' as $$
  insert into ops.library_usage_day (school_id, day, kind, audience, resource_id, n)
  values (p_school, (now() at time zone 'Asia/Kolkata')::date, p_kind, p_audience, coalesce(p_resource, 0), 1)
  on conflict (school_id, day, kind, audience, resource_id) do update set n = ops.library_usage_day.n + 1;
$$;
revoke all on function app.opac_count(bigint, text, text, bigint) from public, anon, authenticated;

create or replace function app.opac_audience() returns text
language sql stable security definer set search_path = '' as $$
  select case when app.my_staff_id() is not null then 'staff' when app.me_student() is not null then 'student' else 'parent' end;
$$;
revoke all on function app.opac_audience() from public, anon;
grant execute on function app.opac_audience() to authenticated;

create or replace function app.opac_public_on(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ops.library_opac_setting s join public.school sc on sc.id = s.school_id
                  where s.school_id = p_school and s.public_enabled and sc.status = 'active');
$$;
revoke all on function app.opac_public_on(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Search, filters, item page (shared by the signed-in catalogue and the public one)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function app.opac_search(p_school bigint, p_audience text, p_q text, p_type text, p_language text, p_subject text,
                                           p_available boolean, p_sort text, p_limit int, p_offset int, p_max_offset int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_terms text[];
  v_lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_off int := least(greatest(coalesce(p_offset, 0), 0), p_max_offset);
  v_type text := nullif(btrim(coalesce(p_type, '')), '');
  v_lang text := lower(nullif(btrim(coalesce(p_language, '')), ''));
  v_sub text := lower(nullif(btrim(coalesce(p_subject, '')), ''));
  v_sort text := case when p_sort in ('new', 'year', 'title') then p_sort else 'title' end;
  v_avail boolean := coalesce(p_available, false);
  v_res jsonb;
begin
  -- at most 6 words of at most 40 letters; % _ and \ are matched as they are typed
  select array_agg(t) into v_terms from (
    select left(regexp_replace(x, '([%_\\])', '\\\1', 'g'), 40) as t
      from unnest(string_to_array(btrim(regexp_replace(left(coalesce(p_q, ''), 200), '\s+', ' ', 'g')), ' ')) x
     where x <> '' limit 6) s;

  with m as (
    select b.id, b.title, b.author, b.publisher, b.isbn, b.category, b.subject, b.language, b.material_type, b.publication_year,
           b.shelf, b.rack, b.summary, b.copies_total, b.created_at, b.library_branch_id,
           greatest(b.copies_total - coalesce(o.n, 0) - coalesce(r.n, 0), 0) as avail
      from ops.library_book b
      left join (select i.book_id, count(*) n from ops.library_issue i where i.school_id = p_school and i.returned_on is null group by i.book_id) o on o.book_id = b.id
      left join (select h.book_id, count(*) n from ops.library_hold h where h.school_id = p_school and h.status = 'ready' group by h.book_id) r on r.book_id = b.id
     where b.school_id = p_school and b.is_active
       and (v_type is null or b.material_type = v_type)
       and (v_lang is null or lower(b.language) = v_lang)
       and (v_sub is null or lower(b.subject) = v_sub or lower(b.category) = v_sub)
       and (v_terms is null or not exists (
             select 1 from unnest(v_terms) t
              where not (b.title ilike '%' || t || '%' or b.author ilike '%' || t || '%' or coalesce(b.subject, '') ilike '%' || t || '%'
                      or coalesce(b.publisher, '') ilike '%' || t || '%' or b.category ilike '%' || t || '%'
                      or coalesce(b.isbn, '') ilike '%' || t || '%' or replace(coalesce(b.isbn, ''), '-', '') ilike '%' || replace(t, '-', '') || '%'))
           )
  ), f as (
    select * from m where not v_avail or avail > 0
  ), pg as (
    select f.*, row_number() over (order by
             (case when v_sort = 'new' then f.created_at end) desc nulls last,
             (case when v_sort = 'year' then f.publication_year end) desc nulls last,
             lower(f.title), f.id) as rn
      from f
     order by rn limit v_lim offset v_off
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce(jsonb_agg(jsonb_build_object(
        'id', pg.id, 'title', pg.title, 'author', pg.author, 'publisher', pg.publisher, 'isbn', pg.isbn, 'category', pg.category,
        'subject', pg.subject, 'language', pg.language, 'type', pg.material_type, 'year', pg.publication_year, 'shelf', pg.shelf,
        'rack', pg.rack, 'summary', pg.summary, 'copies', pg.copies_total, 'available', pg.avail,
        'branch', (select u.name from ops.ops_unit u where u.id = pg.library_branch_id), 'added', pg.created_at) order by pg.rn), '[]'::jsonb))
    into v_res from pg;

  if v_off = 0 and v_terms is not null then
    perform app.opac_count(p_school, case when (v_res ->> 'total')::int = 0 then 'search_empty' else 'search' end, p_audience);
  end if;
  return v_res;
end $$;
revoke all on function app.opac_search(bigint, text, text, text, text, text, boolean, text, int, int, int) from public, anon, authenticated;

create or replace function app.opac_facets(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'types', coalesce((select jsonb_agg(x order by x) from (select distinct material_type x from ops.library_book where school_id = p_school and is_active) a), '[]'::jsonb),
    'languages', coalesce((select jsonb_agg(x order by x) from (select distinct language x from ops.library_book where school_id = p_school and is_active and language is not null limit 60) a), '[]'::jsonb),
    'subjects', coalesce((select jsonb_agg(x order by lower(x)) from (
        select distinct x from (select subject x from ops.library_book where school_id = p_school and is_active and subject is not null
                                union select category from ops.library_book where school_id = p_school and is_active) u limit 200) a), '[]'::jsonb));
$$;
revoke all on function app.opac_facets(bigint) from public, anon, authenticated;

-- one title: where it is, the copies and whether each is in; for a member also their own reservation and loan of it
create or replace function app.opac_book(p_school bigint, p_id bigint, p_audience text, p_student bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b ops.library_book; v_out int; v_ready int; v_wait int; v_res jsonb;
begin
  select * into b from ops.library_book where id = p_id and school_id = p_school and is_active;
  if b.id is null then return null; end if;
  select count(*) into v_out from ops.library_issue i where i.book_id = b.id and i.returned_on is null;
  select count(*) filter (where h.status = 'ready'), count(*) filter (where h.status = 'waiting') into v_ready, v_wait from ops.library_hold h where h.book_id = b.id and h.status in ('ready', 'waiting');
  v_res := jsonb_build_object(
    'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher, 'isbn', b.isbn, 'category', b.category, 'subject', b.subject,
    'language', b.language, 'type', b.material_type, 'year', b.publication_year, 'shelf', b.shelf, 'rack', b.rack, 'summary', b.summary,
    'copies', b.copies_total, 'out', v_out, 'available', greatest(b.copies_total - v_out - v_ready, 0), 'waiting', v_wait,
    'branch', (select u.name from ops.ops_unit u where u.id = b.library_branch_id),
    'expected_back', (select min(i.due_on) from ops.library_issue i where i.book_id = b.id and i.returned_on is null),
    'copy_list', coalesce((select jsonb_agg(jsonb_build_object('no', c.copy_no, 'status', c.status,
         'due_on', (select min(i.due_on) from ops.library_issue i where i.copy_id = c.id and i.returned_on is null)) order by c.copy_no)
       from ops.library_copy c where c.book_id = b.id and c.status not in ('lost', 'withdrawn')), '[]'::jsonb));
  if p_student is not null then
    v_res := v_res || jsonb_build_object(
      'with_me', exists (select 1 from ops.library_issue i where i.book_id = b.id and i.student_id = p_student and i.returned_on is null),
      'mine', (select jsonb_build_object('id', h.id, 'status', h.status,
                 'position', (select count(*) from ops.library_hold x where x.book_id = h.book_id and x.status = 'waiting' and (x.created_at, x.id) <= (h.created_at, h.id)))
                 from ops.library_hold h where h.book_id = b.id and h.student_id = p_student and h.status in ('waiting', 'ready')));
  end if;
  perform app.opac_count(p_school, 'item_view', p_audience);
  return v_res;
end $$;
revoke all on function app.opac_book(bigint, bigint, text, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Signed-in members (students, parents, staff)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.opac_search(p_q text default null, p_type text default null, p_language text default null, p_subject text default null,
                                              p_available boolean default false, p_sort text default 'title', p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or auth.uid() is null then raise exception 'Sign in again'; end if;
  return app.opac_search(v_school, app.opac_audience(), p_q, p_type, p_language, p_subject, p_available, p_sort, p_limit, p_offset, 100000);
end $$;

create or replace function public.opac_facets() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or auth.uid() is null then raise exception 'Sign in again'; end if;
  return app.opac_facets(v_school);
end $$;

-- p_student: the child a parent is looking for (a student's own id is used for a student; staff pass nothing)
create or replace function public.opac_book(p_id bigint, p_student bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_stu bigint;
begin
  if v_school is null or auth.uid() is null then raise exception 'Sign in again'; end if;
  v_stu := coalesce(app.me_student(), case when coalesce(app.owns_student(p_student), false) then p_student end);
  return app.opac_book(v_school, p_id, app.opac_audience(), v_stu);
end $$;

-- the newest titles (new arrivals)
create or replace function public.opac_new_arrivals(p_limit int default 12) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or auth.uid() is null then raise exception 'Sign in again'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'author', x.author, 'type', x.material_type, 'added', x.created_at) order by x.created_at desc, x.id desc)
    from (select b.id, b.title, b.author, b.material_type, b.created_at from ops.library_book b
           where b.school_id = v_school and b.is_active order by b.created_at desc, b.id desc limit least(greatest(coalesce(p_limit, 12), 1), 30)) x), '[]'::jsonb);
end $$;

-- reserve a book that is out: a student for self, a parent for the child
create or replace function public.opac_hold(p_book bigint, p_student bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_stu bigint := app.me_student(); v_id bigint; v_free int;
begin
  if v_school is null or auth.uid() is null then raise exception 'Sign in again'; end if;
  if v_stu is null then
    if p_student is null or not coalesce(app.owns_student(p_student), false) then raise exception 'Only a student or a parent can reserve a book'; end if;
    v_stu := p_student;
  end if;
  if not exists (select 1 from public.student st where st.id = v_stu and st.school_id = v_school) then raise exception 'That student could not be found'; end if;
  if not exists (select 1 from ops.library_book where id = p_book and school_id = v_school and is_active) then raise exception 'Unknown book'; end if;
  if exists (select 1 from ops.library_issue i where i.book_id = p_book and i.student_id = v_stu and i.returned_on is null) then raise exception 'This book is already issued to this student'; end if;
  select b.copies_total - (select count(*) from ops.library_issue i where i.book_id = b.id and i.returned_on is null)
                        - (select count(*) from ops.library_hold x where x.book_id = b.id and x.status = 'ready') into v_free
    from ops.library_book b where b.id = p_book;
  if v_free > 0 then raise exception 'A copy is on the shelf: ask at the library'; end if;
  if (select count(*) from ops.library_hold where student_id = v_stu and status in ('waiting', 'ready')) >= 3 then raise exception 'Up to 3 reservations at a time'; end if;
  insert into ops.library_hold (school_id, book_id, student_id) values (v_school, p_book, v_stu) returning id into v_id;
  perform app.opac_count(v_school, 'hold', app.opac_audience());
  return v_id;
exception when unique_violation then raise exception 'This book is already reserved';
end $$;

-- the e-resource a person opens: returns its link when they may see it, and counts the opening
create or replace function public.opac_resource_open(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); l ops.library_link;
begin
  if v_school is null or auth.uid() is null then raise exception 'Sign in again'; end if;
  select * into l from ops.library_link where id = p_id and school_id = v_school and active;
  if l.id is null or not app.opac_link_visible(l.audience, l.programme_id) then return null; end if;
  perform app.opac_count(v_school, 'resource_open', app.opac_audience(), l.id);
  return l.url;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Public catalogue (only the server's service role can call these; they refuse when the library has not switched it on)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.opac_public_info(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.opac_public_on(p_school) then jsonb_build_object('enabled', true,
      'intro', (select s.public_intro from ops.library_opac_setting s where s.school_id = p_school),
      'facets', app.opac_facets(p_school)) else jsonb_build_object('enabled', false) end;
$$;

create or replace function public.opac_public_search(p_school bigint, p_q text default null, p_type text default null, p_language text default null,
                                                     p_subject text default null, p_available boolean default false, p_sort text default 'title',
                                                     p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.opac_public_on(p_school) then return jsonb_build_object('enabled', false); end if;
  return app.opac_search(p_school, 'public', p_q, p_type, p_language, p_subject, p_available, p_sort, least(coalesce(p_limit, 20), 25), p_offset, 2000)
         || jsonb_build_object('enabled', true);
end $$;

create or replace function public.opac_public_book(p_school bigint, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.opac_public_on(p_school) then return null; end if;
  return app.opac_book(p_school, p_id, 'public', null);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- The library: public switch, e-resources, usage report
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.library_opac_settings_save(p_enabled boolean, p_intro text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or not app.opac_desk(true) then raise exception 'Only the library can change this'; end if;
  insert into ops.library_opac_setting (school_id, public_enabled, public_intro, updated_by, updated_at)
  values (v_school, coalesce(p_enabled, false), nullif(left(btrim(coalesce(p_intro, '')), 400), ''), app.my_staff_id(), now())
  on conflict (school_id) do update set public_enabled = excluded.public_enabled, public_intro = excluded.public_intro,
         updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function public.library_resource_save(p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; v_title text := btrim(coalesce(p ->> 'title', ''));
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'ebook'); v_url text := btrim(coalesce(p ->> 'url', ''));
  v_file text := nullif(btrim(coalesce(p ->> 'file_url', '')), ''); v_access text := coalesce(nullif(p ->> 'access', ''), 'open');
  v_aud text := coalesce(nullif(p ->> 'audience', ''), 'all'); v_prog bigint := nullif(p ->> 'programme_id', '')::bigint;
  v_active boolean := coalesce((p ->> 'active')::boolean, true);
begin
  if v_school is null or not app.opac_desk(true) then raise exception 'Only the library can change e-resources'; end if;
  if char_length(v_title) < 1 then raise exception 'Give the resource a title'; end if;
  if v_kind not in ('ebook', 'journal', 'video', 'lab', 'database', 'other') then raise exception 'Choose the kind of resource'; end if;
  if v_url !~ '^https://[^[:space:]]+$' or char_length(v_url) > 1000 then raise exception 'Links start with https://'; end if;
  if v_file is not null and (v_file !~ '^https://[^[:space:]]+$' or char_length(v_file) > 1000) then raise exception 'The file link must start with https://'; end if;
  if v_access not in ('open', 'campus', 'login') then raise exception 'Choose how it is reached'; end if;
  if v_aud not in ('all', 'staff', 'program') then raise exception 'Choose who may see it'; end if;
  if v_aud = 'program' then
    if v_prog is null or not exists (select 1 from public.programme pr where pr.id = v_prog and pr.school_id = v_school) then raise exception 'Choose the programme from the list'; end if;
  else v_prog := null; end if;
  if v_id is null then
    insert into ops.library_link (school_id, kind, title, url, note, subject, provider, access, audience, programme_id, file_url, description, active)
    values (v_school, v_kind, left(v_title, 160), v_url, nullif(left(btrim(coalesce(p ->> 'note', '')), 300), ''), nullif(left(btrim(coalesce(p ->> 'subject', '')), 120), ''),
            nullif(left(btrim(coalesce(p ->> 'provider', '')), 120), ''), v_access, v_aud, v_prog, v_file, nullif(left(btrim(coalesce(p ->> 'description', '')), 400), ''), v_active)
    returning id into v_id;
  else
    update ops.library_link set kind = v_kind, title = left(v_title, 160), url = v_url, note = nullif(left(btrim(coalesce(p ->> 'note', '')), 300), ''),
           subject = nullif(left(btrim(coalesce(p ->> 'subject', '')), 120), ''), provider = nullif(left(btrim(coalesce(p ->> 'provider', '')), 120), ''),
           access = v_access, audience = v_aud, programme_id = v_prog, file_url = v_file,
           description = nullif(left(btrim(coalesce(p ->> 'description', '')), 400), ''), active = v_active, updated_at = now()
     where id = v_id and school_id = v_school;
    if not found then raise exception 'That resource could not be found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.library_resource_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.current_school_id() is null or not app.opac_desk(true) then raise exception 'Only the library can change e-resources'; end if;
  delete from ops.library_link where id = p_id and school_id = public.current_school_id();
  if not found then raise exception 'That resource could not be found'; end if;
end $$;

-- the report for NAAC 4.2 (use of the library): counts by month, kind and audience; clicks per e-resource; loans, borrowers, visits
create or replace function public.library_usage_report(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id();
  v_to date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date);
  v_from date := coalesce(p_from, coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date) - 364);
begin
  if v_school is null or not (app.opac_desk(false)) then
    raise exception 'Only the library and the head can see this';
  end if;
  if v_from > v_to then raise exception 'The start date is after the end date'; end if;
  if v_to - v_from > 800 then raise exception 'Choose a period of at most two years'; end if;
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'kind', k, 'audience', a, 'n', n) order by m, k, a) from (
        select to_char(u.day, 'YYYY-MM') m, u.kind k, u.audience a, sum(u.n)::int n from ops.library_usage_day u
         where u.school_id = v_school and u.day between v_from and v_to
         group by 1, 2, 3) x), '[]'::jsonb),
    'resources', coalesce((select jsonb_agg(jsonb_build_object('id', r.resource_id, 'title', l.title, 'kind', l.kind, 'provider', l.provider, 'n', r.n) order by r.n desc, l.title) from (
        select u.resource_id, sum(u.n)::int n from ops.library_usage_day u
         where u.school_id = v_school and u.kind = 'resource_open' and u.day between v_from and v_to group by u.resource_id order by 2 desc limit 300) r
        left join ops.library_link l on l.id = r.resource_id), '[]'::jsonb),
    'resources_by_audience', coalesce((select jsonb_object_agg(a, n) from (select u.audience a, sum(u.n)::int n from ops.library_usage_day u
         where u.school_id = v_school and u.kind = 'resource_open' and u.day between v_from and v_to group by u.audience) y), '{}'::jsonb),
    'loans', (select count(*) from ops.library_issue i where i.school_id = v_school and i.issued_on between v_from and v_to),
    'borrowers', (select count(distinct coalesce('s' || i.student_id, 't' || i.staff_id)) from ops.library_issue i where i.school_id = v_school and i.issued_on between v_from and v_to),
    'visits', (select count(*) from ops.library_visit v where v.school_id = v_school and v.in_at >= (v_from::timestamp at time zone 'Asia/Kolkata') and v.in_at < ((v_to + 1)::timestamp at time zone 'Asia/Kolkata')),
    'titles', (select count(*) from ops.library_book b where b.school_id = v_school and b.is_active),
    'resources_listed', (select count(*) from ops.library_link l where l.school_id = v_school and l.active));
end $$;

revoke all on function public.opac_search(text, text, text, text, boolean, text, int, int), public.opac_facets(), public.opac_book(bigint, bigint),
  public.opac_new_arrivals(int), public.opac_hold(bigint, bigint), public.opac_resource_open(bigint),
  public.library_opac_settings_save(boolean, text), public.library_resource_save(jsonb), public.library_resource_remove(bigint), public.library_usage_report(date, date) from public, anon;
grant execute on function public.opac_search(text, text, text, text, boolean, text, int, int), public.opac_facets(), public.opac_book(bigint, bigint),
  public.opac_new_arrivals(int), public.opac_hold(bigint, bigint), public.opac_resource_open(bigint),
  public.library_opac_settings_save(boolean, text), public.library_resource_save(jsonb), public.library_resource_remove(bigint), public.library_usage_report(date, date) to authenticated;
revoke all on function public.opac_public_info(bigint), public.opac_public_search(bigint, text, text, text, text, boolean, text, int, int),
  public.opac_public_book(bigint, bigint) from public, anon, authenticated;
grant execute on function public.opac_public_info(bigint), public.opac_public_search(bigint, text, text, text, text, boolean, text, int, int),
  public.opac_public_book(bigint, bigint) to service_role;

notify pgrst, 'reload schema';
