-- Self-test for 0847 (library OPAC and e-library). Builds two schools of its own (no sample data needed) and checks:
-- search (words, ISBN, filters, available now, paging, new arrivals) and that no borrower is ever shown; the item page and copies;
-- reserve by a student and by a parent for the child, and the refusals (shelf copy, staff, a stranger's child, a fourth hold);
-- e-resources (who sees what: all / staff / one programme, switched off, the click count, the https rule); the public catalogue
-- (off by default, on by the library, never for another school, size limits, counted as public); the usage report and who may read it;
-- and that one school never sees or touches another's rows. Rolled back.
begin;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  s1 bigint; s2 bigint; y1 bigint; st1 bigint; st1b bigint; st2 bigint; o1 bigint; o2 bigint; t1 bigint; g1 bigint; pr bigint; cl bigint; sec bigint;
  uo1 uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); ut1 uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us1b uuid := gen_random_uuid();
  us2 uuid := gen_random_uuid(); ug1 uuid := gen_random_uuid();
  b_out bigint; b_in bigint; b_old bigint; b_other bigint; b_x1 bigint; b_x2 bigint; b_x3 bigint; b_x4 bigint;
  t2 bigint; ut2 uuid := gen_random_uuid(); l_head bigint; l_all bigint; l_staff bigint; l_prog bigint; l_off bigint; h1 bigint; h2 bigint; res jsonb; r text; n int; u text; v jsonb;
begin
  -- two schools; school one has an office person, a teacher, two students (one with a parent) and a programme
  insert into public.school (name, slug, is_sample, institution_type) values ('Sample - QA 0847 One', 'sample-qa-0847-one', true, 'college') returning id into s1;  -- programmes need a college
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0847 Two', 'sample-qa-0847-two', true) returning id into s2;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QA 0847', current_date - 100, current_date + 250, true) returning id into y1;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-847-1', 'QA Reader One') returning id into st1;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-847-2', 'QA Reader Two') returning id into st1b;
  insert into public.student (school_id, admission_no, full_name) values (s2, 'QA-847-3', 'QA Other School') returning id into st2;
  insert into auth.users (id, email, aud, role) values
    (uo1, 'qa-0847-o1@example.com', 'authenticated', 'authenticated'), (uo2, 'qa-0847-o2@example.com', 'authenticated', 'authenticated'),
    (ut1, 'qa-0847-t1@example.com', 'authenticated', 'authenticated'), (us1, 'qa-0847-s1@example.com', 'authenticated', 'authenticated'),
    (us1b, 'qa-0847-s1b@example.com', 'authenticated', 'authenticated'), (us2, 'qa-0847-s2@example.com', 'authenticated', 'authenticated'),
    (ug1, 'qa-0847-g1@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Office One', 'qa-0847-o1@example.com', 'office') returning id into o1;
  insert into public.staff (school_id, full_name, email, role) values (s2, 'QA Office Two', 'qa-0847-o2@example.com', 'office') returning id into o2;
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Teacher One', 'qa-0847-t1@example.com', 'subject_teacher') returning id into t1;
  -- a teacher who the Operations side made Library Head (0314 grant): runs the desk without being office
  insert into auth.users (id, email, aud, role) values (ut2, 'qa-0847-t2@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QA Library Head', 'qa-0847-t2@example.com', 'subject_teacher') returning id into t2;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ut2, 'staff', 'QA Library Head', s1, t2);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uo1, 'staff', 'QA Office One', s1, o1), (uo2, 'staff', 'QA Office Two', s2, o2), (ut1, 'staff', 'QA Teacher One', s1, t1);
  insert into public.profile (id, role, full_name, school_id, student_id) values (us1, 'student', 'QA Reader One', s1, st1), (us1b, 'student', 'QA Reader Two', s1, st1b), (us2, 'student', 'QA Other School', s2, st2);
  insert into public.guardian (school_id, full_name, email) values (s1, 'QA Parent One', 'qa-0847-g1@example.com') returning id into g1;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (g1, st1, s1);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (ug1, 'guardian', 'QA Parent One', s1, g1);
  -- student one is in a programme this year
  insert into public.programme (school_id, code, name, years, semesters) values (s1, 'QA47', 'QA Programme 0847', 3, 6) returning id into pr;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (s1, 'QA 47', 47, (select stage from public.class limit 1), pr, 1) returning id into cl;
  insert into public.section (school_id, class_id, name) values (s1, cl, 'A') returning id into sec;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id) values (s1, st1, y1, sec);

  -- the catalogue (the library's own tables, filled directly as a fixture)
  insert into ops.library_book (school_id, accession_no, title, author, publisher, isbn, category, language, shelf, rack, subject, material_type, publication_year, copies_total)
    values (s1, 'QA47-1', 'QA Gardens of Rain', 'Asha Rao', 'QA Press', '978-81-00000-01-1', 'Fiction', 'English', 'F-3', 'R2', 'Weather', 'book', 2021, 1) returning id into b_out;
  insert into ops.library_book (school_id, accession_no, title, author, category, language, subject, material_type, copies_total)
    values (s1, 'QA47-2', 'QA Rain Atlas', 'B Singh', 'Reference', 'Hindi', 'Weather', 'reference', 2) returning id into b_in;
  insert into ops.library_book (school_id, accession_no, title, author, category, publication_year, copies_total)
    values (s1, 'QA47-3', 'QA Old Algebra', 'C Iyer', 'Maths', 1990, 1) returning id into b_old;
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total)
    values (s2, 'QA47-9', 'QA Rain Other School', 'D Khan', 'Fiction', 1) returning id into b_other;
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total) values (s1, 'QA47-4', 'QA Fill One', 'E', 'Fill', 1) returning id into b_x1;
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total) values (s1, 'QA47-5', 'QA Fill Two', 'E', 'Fill', 1) returning id into b_x2;
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total) values (s1, 'QA47-6', 'QA Fill Three', 'E', 'Fill', 1) returning id into b_x3;
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total) values (s1, 'QA47-7', 'QA Fill Four', 'E', 'Fill', 1) returning id into b_x4;
  update ops.library_book set is_active = false where id = b_old;
  -- every copy of Fill One..Four is out (to the second student), the one copy of Gardens of Rain is out (to the teacher), Atlas has one of two out
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on) select s1, id, st1b, current_date - 5, current_date + 9 from ops.library_book where id in (b_x1, b_x2, b_x3, b_x4);
  insert into ops.library_issue (school_id, book_id, staff_id, issued_on, due_on) values (s1, b_out, t1, current_date - 3, current_date + 11);
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on) values (s1, b_in, st1b, current_date - 1, current_date + 13);

  -- ---- a student searches
  perform pg_temp.act(us1);
  res := public.opac_search('rain');
  if (res ->> 'total')::int <> 2 then raise exception 'FAIL search "rain" total is %', res ->> 'total'; end if;
  if res::text like '%Other School%' then raise exception 'FAIL a title of another school shows'; end if;
  if res::text ~* 'QA Reader|QA Teacher|student_id|staff_id|issued_by' then raise exception 'FAIL a borrower shows in the search: %', res; end if;
  res := public.opac_search('gardens asha');
  if (res ->> 'total')::int <> 1 then raise exception 'FAIL two words (title and author) total is %', res ->> 'total'; end if;
  res := public.opac_search('9788100000011');
  if (res ->> 'total')::int <> 1 then raise exception 'FAIL ISBN without hyphens total is %', res ->> 'total'; end if;
  res := public.opac_search('978-81-00000-01-1');
  if (res ->> 'total')::int <> 1 then raise exception 'FAIL ISBN with hyphens total is %', res ->> 'total'; end if;
  res := public.opac_search('weather');
  if (res ->> 'total')::int <> 2 then raise exception 'FAIL subject search total is %', res ->> 'total'; end if;
  res := public.opac_search('qa', 'reference');
  if (res ->> 'total')::int <> 1 or (res -> 'rows' -> 0 ->> 'title') <> 'QA Rain Atlas' then raise exception 'FAIL type filter: %', res; end if;
  res := public.opac_search('qa', null, 'Hindi');
  if (res ->> 'total')::int <> 1 then raise exception 'FAIL language filter total is %', res ->> 'total'; end if;
  res := public.opac_search('qa', null, null, 'Fiction');
  if (res ->> 'total')::int <> 1 then raise exception 'FAIL subject-or-category filter total is %', res ->> 'total'; end if;
  res := public.opac_search('rain', null, null, null, true);
  if (res ->> 'total')::int <> 1 or (res -> 'rows' -> 0 ->> 'title') <> 'QA Rain Atlas' then raise exception 'FAIL available-now filter: %', res; end if;
  if (res -> 'rows' -> 0 ->> 'available')::int <> 1 then raise exception 'FAIL Atlas availability: %', res; end if;
  res := public.opac_search('QA Old');
  if (res ->> 'total')::int <> 0 then raise exception 'FAIL a withdrawn title shows'; end if;
  res := public.opac_search('percent%_');
  if (res ->> 'total')::int <> 0 then raise exception 'FAIL wildcard characters matched everything'; end if;
  res := public.opac_search('qa', null, null, null, false, 'title', 3, 0);
  if jsonb_array_length(res -> 'rows') <> 3 or (res ->> 'total')::int <> 6 then raise exception 'FAIL paging: % rows of %', jsonb_array_length(res -> 'rows'), res ->> 'total'; end if;
  res := public.opac_search('qa', null, null, null, false, 'title', 4, 4);
  if jsonb_array_length(res -> 'rows') <> 2 then raise exception 'FAIL the last page has % rows', jsonb_array_length(res -> 'rows'); end if;
  res := public.opac_search('qa', null, null, null, false, 'title', 500, 0);
  if jsonb_array_length(res -> 'rows') > 50 then raise exception 'FAIL one page held % rows', jsonb_array_length(res -> 'rows'); end if;
  v := public.opac_new_arrivals(3);
  if jsonb_array_length(v) <> 3 or v::text like '%Other School%' or v::text like '%QA Old%' then raise exception 'FAIL new arrivals: %', v; end if;
  v := public.opac_facets();
  if not (v -> 'languages') ? 'Hindi' or not (v -> 'subjects') ? 'Weather' or v::text like '%Other School%' then raise exception 'FAIL facets: %', v; end if;

  -- ---- the item page: copies, no borrower
  v := public.opac_book(b_out);
  if (v ->> 'available')::int <> 0 or (v ->> 'copies')::int <> 1 or (v ->> 'rack') <> 'R2' or v ->> 'expected_back' is null then raise exception 'FAIL item page of a book that is out: %', v; end if;
  if v::text ~* 'QA Teacher|staff_id|student_id' then raise exception 'FAIL the item page shows who has it: %', v; end if;
  if public.opac_book(b_other) is not null then raise exception 'FAIL the item page of another school opened'; end if;
  if public.opac_book(b_old) is not null then raise exception 'FAIL the item page of a withdrawn title opened'; end if;

  -- ---- reserve
  r := pg_temp.try(format('select public.opac_hold(%s)', b_in));
  if r not like '%on the shelf%' then raise exception 'FAIL reserved a book with a copy on the shelf: %', r; end if;
  h1 := public.opac_hold(b_out);
  r := pg_temp.try(format('select public.opac_hold(%s)', b_out));
  if r not like '%already reserved%' then raise exception 'FAIL reserved the same book twice: %', r; end if;
  v := public.opac_book(b_out);
  if (v -> 'mine' ->> 'position')::int <> 1 or (v ->> 'waiting')::int <> 1 or (v -> 'mine' ->> 'status') <> 'waiting' then raise exception 'FAIL my reservation on the item page: %', v; end if;
  perform public.opac_hold(b_x1); perform public.opac_hold(b_x2);
  r := pg_temp.try(format('select public.opac_hold(%s)', b_x3));
  if r not like '%Up to 3%' then raise exception 'FAIL a fourth reservation was allowed: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(us1b);
  r := pg_temp.try(format('select public.opac_hold(%s)', b_x1));
  if r not like '%already issued%' then raise exception 'FAIL reserved a book already issued to the same student: %', r; end if;
  if exists (select 1 from ops.library_hold) then raise exception 'FAIL another student sees a reservation'; end if;
  v := public.opac_book(b_out);
  if (v ->> 'waiting')::int <> 1 or jsonb_typeof(v -> 'mine') <> 'null' then raise exception 'FAIL the queue shows the other student''s place: %', v; end if;
  perform pg_temp.su();

  -- a parent reserves for the child, and only for the child
  perform pg_temp.act(ug1);
  r := pg_temp.try(format('select public.opac_hold(%s)', b_in));
  if r not like '%Only a student or a parent%' then raise exception 'FAIL a parent reserved with no child chosen: %', r; end if;
  r := pg_temp.try(format('select public.opac_hold(%s, %s)', b_out, st1b));
  if r not like '%Only a student or a parent%' then raise exception 'FAIL a parent reserved for another family''s child: %', r; end if;
  r := pg_temp.try(format('select public.opac_hold(%s, %s)', b_x3, st1));
  if r not like '%Up to 3%' then raise exception 'FAIL the parent went past the child''s three reservations: %', r; end if;
  v := public.opac_book(b_out, st1);
  if (v -> 'mine' ->> 'position')::int <> 1 then raise exception 'FAIL the parent does not see the child''s place: %', v; end if;
  perform public.cancel_hold(h1);
  if exists (select 1 from ops.library_hold where id = h1 and status <> 'cancelled') then raise exception 'FAIL the parent could not cancel the child''s reservation'; end if;
  h2 := public.opac_hold(b_x3, st1);
  perform pg_temp.su();

  -- staff browse but do not reserve
  perform pg_temp.act(ut1);
  r := pg_temp.try(format('select public.opac_hold(%s)', b_in));
  if r not like '%Only a student or a parent%' then raise exception 'FAIL staff reserved: %', r; end if;
  if (public.opac_search('rain') ->> 'total')::int <> 2 then raise exception 'FAIL staff cannot search'; end if;
  perform pg_temp.su();

  -- the library sees the whole queue
  perform pg_temp.act(uo1);
  select count(*) into n from ops.library_hold; if n <> 4 then raise exception 'FAIL the library sees % reservations (4 of student one)', n; end if;
  perform pg_temp.su();

  -- ---- e-resources
  perform pg_temp.act(uo1);
  l_all := public.library_resource_save(jsonb_build_object('kind', 'database', 'title', 'QA N-LIST', 'url', 'https://example.com/nlist', 'subject', 'All subjects',
            'provider', 'INFLIBNET', 'access', 'login', 'note', 'Login is with the library', 'audience', 'all'));
  l_staff := public.library_resource_save(jsonb_build_object('kind', 'journal', 'title', 'QA Staff Journal', 'url', 'https://example.com/j', 'audience', 'staff', 'access', 'campus', 'file_url', 'https://example.com/j.pdf'));
  l_prog := public.library_resource_save(jsonb_build_object('kind', 'ebook', 'title', 'QA Programme Books', 'url', 'https://example.com/p', 'audience', 'program', 'programme_id', pr));
  l_off := public.library_resource_save(jsonb_build_object('kind', 'video', 'title', 'QA Switched Off', 'url', 'https://example.com/o', 'active', false));
  r := pg_temp.try($q$select public.library_resource_save('{"kind":"ebook","title":"Bad","url":"http://example.com"}')$q$);
  if r not like '%https://%' then raise exception 'FAIL a plain http link was accepted: %', r; end if;
  r := pg_temp.try($q$select public.library_resource_save('{"kind":"ebook","title":"Bad","url":"https://x.example","audience":"program"}')$q$);
  if r not like '%programme%' then raise exception 'FAIL a programme link without a programme was accepted: %', r; end if;
  r := pg_temp.try(format($q$select public.library_resource_save('{"kind":"ebook","title":"Bad","url":"https://x.example","audience":"program","programme_id":%s}')$q$, 0));
  if r not like '%programme%' then raise exception 'FAIL an unknown programme was accepted: %', r; end if;
  r := pg_temp.try($q$insert into ops.library_link (school_id, kind, title, url) values (1, 'ebook', 'Direct', 'https://x.example')$q$);
  if r not like '%row-level security%' and r not like '%permission denied%' then raise exception 'FAIL a direct write was allowed: %', r; end if;
  select count(*) into n from ops.library_link where school_id = s1; if n <> 4 then raise exception 'FAIL the library sees % links of 4', n; end if;
  perform pg_temp.su();

  perform pg_temp.act(us1);    -- student one is in the programme
  select count(*) into n from ops.library_link; if n <> 2 then raise exception 'FAIL a student of the programme sees % links (all + programme)', n; end if;
  if exists (select 1 from ops.library_link where id in (l_staff, l_off)) then raise exception 'FAIL a student sees a staff-only or a switched-off link'; end if;
  u := public.opac_resource_open(l_all);
  if u <> 'https://example.com/nlist' then raise exception 'FAIL the link did not open: %', u; end if;
  if public.opac_resource_open(l_staff) is not null or public.opac_resource_open(l_off) is not null then raise exception 'FAIL a link the student may not see opened'; end if;
  perform pg_temp.su();
  perform pg_temp.act(us1b);   -- not in the programme
  select count(*) into n from ops.library_link; if n <> 1 then raise exception 'FAIL a student outside the programme sees % links (all only)', n; end if;
  if public.opac_resource_open(l_prog) is not null then raise exception 'FAIL a student outside the programme opened its link'; end if;
  perform pg_temp.su();
  perform pg_temp.act(ut1);
  select count(*) into n from ops.library_link; if n <> 3 then raise exception 'FAIL a teacher sees % links (all, staff, programme)', n; end if;
  if public.opac_resource_open(l_staff) is null then raise exception 'FAIL staff could not open a staff link'; end if;
  r := pg_temp.try($q$select public.library_resource_save('{"kind":"ebook","title":"Mine","url":"https://x.example"}')$q$);
  if r not like '%Only the library%' then raise exception 'FAIL a teacher added an e-resource: %', r; end if;
  perform pg_temp.su();
  perform pg_temp.act(ug1);
  select count(*) into n from ops.library_link; if n <> 2 then raise exception 'FAIL a parent of a programme student sees % links', n; end if;
  perform pg_temp.su();

  -- ---- the public catalogue: off until the library switches it on
  if (public.opac_public_search(s1, 'rain') ->> 'enabled')::boolean then raise exception 'FAIL the public catalogue is on by default'; end if;
  if public.opac_public_book(s1, b_out) is not null then raise exception 'FAIL a public item page opened while the switch is off'; end if;
  perform pg_temp.act(ut1);
  r := pg_temp.try($q$select public.library_opac_settings_save(true, 'x')$q$);
  if r not like '%Only the library%' then raise exception 'FAIL a teacher switched the public catalogue on: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(us1);
  r := pg_temp.try($q$select public.opac_public_search(1)$q$);
  if r not like '%permission denied%' then raise exception 'FAIL a signed-in user called the public search directly: %', r; end if;
  perform pg_temp.su();
  perform pg_temp.act(uo1);
  perform public.library_opac_settings_save(true, 'Search our library');
  perform pg_temp.su();
  res := public.opac_public_search(s1, 'rain');
  if not (res ->> 'enabled')::boolean or (res ->> 'total')::int <> 2 then raise exception 'FAIL the public search once on: %', res; end if;
  if res::text ~* 'student|staff_id|QA Reader|QA Teacher|due_on' then raise exception 'FAIL borrower data in the public search: %', res; end if;
  res := public.opac_public_search(s1, 'qa', null, null, null, false, 'title', 500, 0);
  if jsonb_array_length(res -> 'rows') > 25 then raise exception 'FAIL a public page held % rows (25 at most)', jsonb_array_length(res -> 'rows'); end if;
  res := public.opac_public_search(s1, 'qa', null, null, null, false, 'title', 5, 900000);
  if (res ->> 'enabled')::boolean is not true then raise exception 'FAIL a deep public page: %', res; end if;
  if (public.opac_public_search(s2, 'rain') ->> 'enabled')::boolean then raise exception 'FAIL school two (switch off) shows its catalogue'; end if;
  if (public.opac_public_search(s1, 'Other School') ->> 'total')::int <> 0 then raise exception 'FAIL the public search of school one shows a title of school two'; end if;
  if public.opac_public_book(s1, b_other) is not null then raise exception 'FAIL a public item page of school two opened through school one'; end if;
  v := public.opac_public_book(s1, b_out);
  if v is null or v ? 'mine' or v::text ~* 'QA Teacher|staff_id|student_id' then raise exception 'FAIL the public item page: %', v; end if;
  if (public.opac_public_info(s1) -> 'facets' -> 'subjects') is null then raise exception 'FAIL public facets missing'; end if;
  update public.school set status = 'suspended' where id = s1;
  if (public.opac_public_search(s1, 'rain') ->> 'enabled')::boolean then raise exception 'FAIL a suspended institution still shows its catalogue'; end if;
  update public.school set status = 'active' where id = s1;

  -- ---- usage counts and the report
  perform pg_temp.act(uo1);
  v := public.library_usage_report();
  if not exists (select 1 from jsonb_array_elements(v -> 'months') m where m ->> 'kind' = 'search' and m ->> 'audience' = 'student') then raise exception 'FAIL student searches not counted: %', v; end if;
  if not exists (select 1 from jsonb_array_elements(v -> 'months') m where m ->> 'kind' = 'search' and m ->> 'audience' = 'public') then raise exception 'FAIL public searches not counted: %', v; end if;
  if not exists (select 1 from jsonb_array_elements(v -> 'months') m where m ->> 'kind' = 'search_empty') then raise exception 'FAIL empty searches not counted: %', v; end if;
  if not exists (select 1 from jsonb_array_elements(v -> 'months') m where m ->> 'kind' = 'hold' and m ->> 'audience' = 'parent') then raise exception 'FAIL the parent''s reservation not counted: %', v; end if;
  if not exists (select 1 from jsonb_array_elements(v -> 'resources') m where (m ->> 'id')::bigint = l_all and (m ->> 'n')::int = 1) then raise exception 'FAIL e-resource opening not counted: %', v; end if;
  if (v -> 'resources_by_audience' ->> 'staff')::int <> 1 or (v -> 'resources_by_audience' ->> 'student')::int <> 1 then raise exception 'FAIL e-resource openings by audience: %', v; end if;
  if (v ->> 'loans')::int <> 6 or (v ->> 'borrowers')::int <> 2 or (v ->> 'titles')::int <> 6 then raise exception 'FAIL loans/borrowers/titles in the report: %', v; end if;
  select count(*) into n from ops.library_usage_day; if n = 0 then raise exception 'FAIL the library cannot read the counters'; end if;
  r := pg_temp.try($q$insert into ops.library_usage_day (school_id, day, kind, audience, n) values (1, current_date, 'search', 'staff', 99)$q$);
  if r not like '%permission denied%' and r not like '%row-level security%' then raise exception 'FAIL a direct write to the counters was allowed: %', r; end if;
  r := pg_temp.try($q$select public.library_usage_report(current_date, current_date - 5)$q$);
  if r not like '%start date%' then raise exception 'FAIL a reversed period was accepted: %', r; end if;
  r := pg_temp.try($q$select public.library_usage_report(current_date - 1000, current_date)$q$);
  if r not like '%two years%' then raise exception 'FAIL a long period was accepted: %', r; end if;
  perform pg_temp.su();
  perform pg_temp.act(ut1);
  r := pg_temp.try($q$select public.library_usage_report()$q$);
  if r not like '%Only the library%' then raise exception 'FAIL a teacher read the usage report: %', r; end if;
  if exists (select 1 from ops.library_usage_day) then raise exception 'FAIL a teacher reads the counters'; end if;
  perform pg_temp.su();
  perform pg_temp.act(us1);
  if exists (select 1 from ops.library_opac_setting) then raise exception 'FAIL a student reads the library settings'; end if;
  perform pg_temp.su();

  -- ---- the desk follows Operations access (app.opac_desk): a teacher is refused; the same teacher with a library_head grant runs it
  perform pg_temp.act(ut1);
  r := pg_temp.try(format('select public.library_resource_remove(%s)', l_off));
  if r not like '%Only the library%' then raise exception 'FAIL a teacher removed an e-resource: %', r; end if;
  perform pg_temp.su();
  insert into ops.ops_role_grant (school_id, staff_id, role) values (s1, t2, 'library_head');
  perform pg_temp.act(ut2);
  l_head := public.library_resource_save('{"kind":"ebook","title":"QA Head Added","url":"https://example.com/h"}');
  perform public.library_opac_settings_save(true, 'Open from nine');
  v := public.library_usage_report();
  if (v ->> 'resources_listed')::int < 1 then raise exception 'FAIL the library head cannot read the usage report: %', v; end if;
  perform public.library_resource_remove(l_head);
  r := pg_temp.try(format('select public.library_resource_remove(%s)', l_head));
  if r not like '%could not be found%' then raise exception 'FAIL a removed e-resource was removed twice: %', r; end if;
  perform pg_temp.su();
  perform pg_temp.act(uo2);
  r := pg_temp.try(format('select public.library_resource_remove(%s)', l_all));
  if r not like '%could not be found%' then raise exception 'FAIL school two removed school one''s e-resource: %', r; end if;
  perform pg_temp.su();

  -- ---- the other school sees and touches nothing of school one
  perform pg_temp.act(uo2);
  if exists (select 1 from ops.library_link) or exists (select 1 from ops.library_hold) or exists (select 1 from ops.library_usage_day)
     or exists (select 1 from ops.library_opac_setting) then raise exception 'FAIL school two sees school one''s rows'; end if;
  v := public.library_usage_report();
  if jsonb_array_length(v -> 'months') <> 0 or (v ->> 'loans')::int <> 0 or (v ->> 'titles')::int <> 1 then raise exception 'FAIL school two''s report holds school one''s figures: %', v; end if;
  r := pg_temp.try(format($q$select public.library_resource_save('{"id":%s,"kind":"ebook","title":"Taken over","url":"https://x.example"}')$q$, l_all));
  if r not like '%could not be found%' then raise exception 'FAIL school two edited school one''s resource: %', r; end if;
  if (public.opac_search('rain') ->> 'total')::int <> 1 then raise exception 'FAIL school two''s search is not its own'; end if;
  if public.opac_book(b_out) is not null then raise exception 'FAIL school two opened school one''s item page'; end if;
  r := pg_temp.try(format('select public.opac_hold(%s)', b_out));
  if r not like '%Only a student or a parent%' then raise exception 'FAIL school two''s office reserved a book: %', r; end if;
  if public.opac_resource_open(l_all) is not null then raise exception 'FAIL school two opened school one''s e-resource'; end if;
  perform pg_temp.su();
  perform pg_temp.act(us2);
  r := pg_temp.try(format('select public.opac_hold(%s)', b_out));
  if r not like '%Unknown book%' then raise exception 'FAIL a student of school two reserved school one''s book: %', r; end if;
  perform pg_temp.su();

  raise notice 'test-0847 OK: search, item page, holds, e-resources, public catalogue, usage report, school isolation';
end $$;
rollback;
