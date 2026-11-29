-- Self-test for 0268 contact_chart() on Greenfield (8, a school), Meridian (11, a college) and Westbridge North (14). Rolled back.
--  * a student and a parent can open the whole chart, scoped to their own institution;
--  * no personal fields come back (no personal email/phone columns; photo only as a public https link);
--  * staff see their own institution's chart; another institution's people never appear; a college shows no school sections;
--  * at a university, other campuses show offices only (no academic posts), never people outside the university.
begin;
do $$ declare su uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  v_g bigint; v_m bigint; v_year bigint; k bigint; n bigint; bad bigint; cols text;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select min(student_id) into k from public.student_enrollment where school_id = 8 and academic_year_id = v_year;
  insert into auth.users (id, email, aud, role) values (su, 'qa-cc-s@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-cc-g@example.com', 'authenticated', 'authenticated'), (mu, 'qa-cc-m@example.com', 'authenticated', 'authenticated');
  insert into public.guardian (school_id, full_name, email) values (8, 'QA Parent CC', 'qa-cc-g@example.com') returning id into v_g;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (v_g, k, 8);
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Meridian CC', 'qa-cc-m@example.com', 'office') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student CC', 8, k);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gu, 'guardian', 'QA Parent CC', 8, v_g);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (mu, 'staff', 'QA Meridian CC', 11, v_m);

  select string_agg(a, ',') into cols from pg_proc p, unnest(p.proargnames) a where p.oid = 'public.contact_chart()'::regprocedure;
  if cols ~ '(^|,)(email|phone|address|aadhaar|mobile)(,|$)' then raise exception 'FAIL personal column returned: %', cols; end if;

  create temp table cc_s (staff_id bigint, tier text, photo text) on commit drop;
  create temp table cc_g (staff_id bigint) on commit drop;
  create temp table cc_m (staff_id bigint, tier text) on commit drop;
  grant insert, select on cc_s, cc_g, cc_m to authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into cc_s select staff_id, tier, photo from public.contact_chart();
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into cc_g select staff_id from public.contact_chart();
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into cc_m select staff_id, tier from public.contact_chart();
  reset role;

  select count(*) into n from cc_s;
  if n = 0 then raise exception 'FAIL student gets an empty chart'; end if;
  if not exists (select 1 from cc_s where tier = 'class') then raise exception 'FAIL student does not see the classes'; end if;
  if exists (select 1 from cc_s where photo is not null and photo not like 'https://%') then raise exception 'FAIL non-link photo returned'; end if;
  select count(*) into bad from cc_s c join public.staff s on s.id = c.staff_id where s.school_id <> 8;
  if bad > 0 then raise exception 'FAIL student sees % people from another institution', bad; end if;

  if not exists (select 1 from cc_g) then raise exception 'FAIL parent gets an empty chart'; end if;
  select count(*) into bad from cc_g c join public.staff s on s.id = c.staff_id where s.school_id <> 8;
  if bad > 0 then raise exception 'FAIL parent sees % people from another institution', bad; end if;

  if not exists (select 1 from cc_m) then raise exception 'FAIL Meridian staff gets an empty chart'; end if;
  select count(*) into bad from cc_m c join public.staff s on s.id = c.staff_id where s.school_id <> 11;
  if bad > 0 then raise exception 'FAIL Meridian sees % people from another institution', bad; end if;
  if exists (select 1 from cc_m where tier = 'class') then raise exception 'FAIL a college shows school sections'; end if;

  -- a signed-in login with no membership here gets nothing
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.contact_chart();
  reset role;
  if n > 0 then raise exception 'FAIL a non-member sees % rows', n; end if;

  -- university: other campuses' offices only, nobody outside the university
  select count(*) into bad from app.contact_chart_rows(14) r join public.staff s on s.id = r.staff_id
   join public.school hs on hs.id = s.school_id where hs.university_id is distinct from 2;
  if bad > 0 then raise exception 'FAIL Westbridge sees % people outside the university', bad; end if;
  if exists (select 1 from app.contact_chart_rows(14) where tier = 'campus' and grp = 'Academic') then raise exception 'FAIL another campus''s academic posts shown'; end if;

  raise notice 'contact chart OK';
end $$;
rollback;
