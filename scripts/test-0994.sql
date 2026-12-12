-- Self-test for 0994 (notice board upgrade). Builds its own sample school and a sample college; rolled back.
--  A. tables closed to clients, internal helpers closed, public functions open to signed-in people only;
--  B. label / switches / poll: only the sender (or the office) sets them; a student cannot;
--  C. reactions: off by default, one per person, counts, removal; college parents refused, school parents allowed;
--  D. polls: one vote only, single vs multiple, results hidden until voted (after_vote) or closed (after_close), sender sees counts, closed poll refuses votes;
--  E. comments: off by default, sender hides / shows / deletes, a hidden comment is invisible to others but flagged for its author;
--  F. read receipts: a student or a parent opening a notice counts the student once; only the sender / office sees the numbers and the unread names;
--  G. nobody sees a notice outside their audience (other section, other school);
--  H. deadlines: unpaid fee, homework not handed in; paid or handed-in items and other children are left out.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $f$;
create or replace function pg_temp.sup() returns void language plpgsql as $f$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $f$;
create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $f$
begin
  execute p_sql; return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $f$;
grant execute on function pg_temp.as_user(uuid), pg_temp.sup(), pg_temp.denied(text) to public;

do $t$
declare
  uo uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  ug uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ucg uuid := gen_random_uuid(); ucs uuid := gen_random_uuid();
  sc bigint; sc2 bigint; yr bigint; yr2 bigint; cl bigint; sa bigint; sb bigint; subj bigint; st_o bigint; st_t bigint; s1 bigint; s2 bigint; s3 bigint; gd bigint;
  c_stu bigint; c_g bigint; c_cl bigint; c_sec bigint; c_yr bigint; cs bigint; cgd bigint;
  a1 bigint; a2 bigint; a3 bigint; j jsonb; k jsonb; n int; cm bigint; cm2 bigint; opt1 bigint; opt2 bigint; opt3 bigint; stage_v public.nep_stage;
begin
  select e.enumlabel::public.nep_stage into stage_v from pg_enum e join pg_type ty on ty.oid = e.enumtypid where ty.typname = 'nep_stage' order by e.enumsortorder limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-994-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[uo, ut, u1, u2, u3, ug, uc, ucg, ucs]) x;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 994 School', 'qa-994-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 994 College', 'qa-994c-' || substr(md5(random()::text), 1, 8), true, 'college') returning id into sc2;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 994', current_date - 100, current_date + 250, true) returning id into yr;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc2, 'QA 994c', current_date - 100, current_date + 250, true) returning id into c_yr;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA 994 Class', 94, stage_v) returning id into cl;
  insert into public.section (school_id, class_id, name) values (sc, cl, 'A') returning id into sa;
  insert into public.section (school_id, class_id, name) values (sc, cl, 'B') returning id into sb;
  insert into public.subject (school_id, name, code) values (sc, 'QA Maths', 'QM994') returning id into subj;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 994 Office', 'qa-994-' || uo || '@example.com', 'office') returning id into st_o;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 994 Teacher', 'qa-994-' || ut || '@example.com', 'class_teacher') returning id into st_t;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA994-1', 'QA Student One') returning id into s1;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA994-2', 'QA Student Two') returning id into s2;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA994-3', 'QA Student Three') returning id into s3;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id) values (sc, s1, yr, sa), (sc, s2, yr, sa), (sc, s3, yr, sb);
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (sc, st_t, sa, subj, yr, true);
  insert into public.guardian (school_id, full_name, email) values (sc, 'QA Parent One', 'qa-994-' || ug || '@example.com') returning id into gd;
  insert into public.guardian_student (school_id, guardian_id, student_id) values (sc, gd, s1);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uo, 'staff', 'QA 994 Office', sc, st_o), (ut, 'staff', 'QA 994 Teacher', sc, st_t);
  insert into public.profile (id, role, full_name, school_id, student_id) values (u1, 'student', 'QA Student One', sc, s1), (u2, 'student', 'QA Student Two', sc, s2), (u3, 'student', 'QA Student Three', sc, s3);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (ug, 'guardian', 'QA Parent One', sc, gd);
  -- a college with one student and one parent
  insert into public.student (school_id, admission_no, full_name) values (sc2, 'QA994C-1', 'QA College Student') returning id into c_stu;
  insert into public.class (school_id, name, level, stage) values (sc2, 'QA 994 Year', 94, stage_v) returning id into c_cl;
  insert into public.section (school_id, class_id, name) values (sc2, c_cl, 'A') returning id into c_sec;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id) values (sc2, c_stu, c_yr, c_sec);
  insert into public.guardian (school_id, full_name, email) values (sc2, 'QA College Parent', 'qa-994-' || ucg || '@example.com') returning id into cgd;
  insert into public.guardian_student (school_id, guardian_id, student_id) values (sc2, cgd, c_stu);
  insert into public.profile (id, role, full_name, school_id, student_id) values (ucs, 'student', 'QA College Student', sc2, c_stu);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (ucg, 'guardian', 'QA College Parent', sc2, cgd);

  insert into comms.announcement (school_id, title, body, scope, created_by, academic_year_id) values (sc, 'QA whole school', 'Body one', 'school', st_o, yr) returning id into a1;
  insert into comms.announcement (school_id, title, body, scope, section_id, created_by, academic_year_id) values (sc, 'QA section A', 'Body two', 'section', sa, st_t, yr) returning id into a2;
  insert into comms.announcement (school_id, title, body, scope, created_by, academic_year_id) values (sc2, 'QA college notice', 'Body three', 'school', null, c_yr) returning id into a3;

  -- ===== A. closed doors
  if has_function_privilege('authenticated', 'app._ann_see(bigint)', 'execute') or has_function_privilege('anon', 'app._ann_see(bigint)', 'execute') or has_function_privilege('authenticated', 'app._ann_audience(bigint)', 'execute')
     or has_function_privilege('authenticated', 'app._ann_sender(bigint)', 'execute') or has_function_privilege('authenticated', 'app._ann_interact()', 'execute') then raise exception 'FAIL A1 helpers open'; end if;
  if has_function_privilege('anon', 'public.announcement_extras(bigint[])', 'execute') or has_function_privilege('anon', 'public.my_deadlines(int)', 'execute') or has_function_privilege('anon', 'public.announcement_readers(bigint)', 'execute') then raise exception 'FAIL A2 anon can call'; end if;
  if not has_function_privilege('authenticated', 'public.announcement_extras(bigint[])', 'execute') then raise exception 'FAIL A3 signed-in cannot call'; end if;
  perform pg_temp.as_user(u1);
  if not pg_temp.denied('select count(*) from comms.announcement_extra') then raise exception 'FAIL A4 extra table readable'; end if;
  if not pg_temp.denied('select count(*) from comms.announcement_read') then raise exception 'FAIL A5 read table readable'; end if;
  if not pg_temp.denied('insert into comms.announcement_comment (announcement_id, user_id, author_name, author_role, body) values (' || a1 || ', ''' || u1 || ''', ''x'', ''student'', ''x'')') then raise exception 'FAIL A6 comment table writable'; end if;
  if not pg_temp.denied('select app._ann_see(' || a1 || ')') then raise exception 'FAIL A7 helper callable'; end if;
  perform pg_temp.sup();

  -- ===== B. only the sender sets things
  perform pg_temp.as_user(u1);
  if not pg_temp.denied('select public.announcement_set_extras(' || a1 || ', ''urgent'', true, true, null)') then raise exception 'FAIL B1 a student set a label'; end if;
  perform pg_temp.sup();
  perform pg_temp.as_user(ut);
  if not pg_temp.denied('select public.announcement_set_extras(' || a1 || ', ''urgent'', true, true, null)') then raise exception 'FAIL B2 a teacher set the office notice'; end if;
  perform public.announcement_set_extras(a2, 'important', true, true, '{"options":["Yes","No","Maybe"],"multiple":true,"results":"after_close"}'::jsonb);
  if not pg_temp.denied('select public.announcement_set_extras(' || a2 || ', ''boss'', false, false, null)') then raise exception 'FAIL B3 odd label'; end if;
  if not pg_temp.denied('select public.announcement_set_extras(' || a2 || ', null, false, false, ''{"options":["Only one"]}''::jsonb)') then raise exception 'FAIL B4 one-choice poll'; end if;
  perform pg_temp.sup();
  perform pg_temp.as_user(uo);
  perform public.announcement_set_extras(a1, 'urgent', true, false, '{"options":["Blue","Green"],"multiple":false,"results":"after_vote"}'::jsonb);
  perform pg_temp.sup();

  -- ===== C. reactions
  perform pg_temp.as_user(u1);
  j := public.announcement_extras(array[a1, a2, a3]);
  if j ->> (a3::text) is not null then raise exception 'FAIL G1 saw another school''s notice'; end if;
  if j -> a1::text ->> 'label' <> 'urgent' or not (j -> a1::text ->> 'reactions')::boolean or (j -> a1::text ->> 'comments')::boolean then raise exception 'FAIL C1 flags %', j -> a1::text; end if;
  perform public.announcement_react(a1, 'like');
  perform public.announcement_react(a1, 'ack');
  j := public.announcement_extras(array[a1]);
  if (j -> a1::text ->> 'like')::int <> 0 or (j -> a1::text ->> 'ack')::int <> 1 or j -> a1::text ->> 'mine' <> 'ack' then raise exception 'FAIL C2 one reaction per person %', j -> a1::text; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u2);
  perform public.announcement_react(a1, 'like');
  j := public.announcement_extras(array[a1]);
  if (j -> a1::text ->> 'like')::int <> 1 or (j -> a1::text ->> 'ack')::int <> 1 then raise exception 'FAIL C3 counts %', j -> a1::text; end if;
  perform public.announcement_react(a1, null);
  j := public.announcement_extras(array[a1]);
  if (j -> a1::text ->> 'like')::int <> 0 or j -> a1::text ->> 'mine' is not null then raise exception 'FAIL C4 removal %', j -> a1::text; end if;
  if not pg_temp.denied('select public.announcement_react(' || a1 || ', ''love'')') then raise exception 'FAIL C5 odd reaction'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u3);
  if not pg_temp.denied('select public.announcement_react(' || a2 || ', ''like'')') then raise exception 'FAIL G2 reacted to a notice of another section'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(ug);
  perform public.announcement_react(a1, 'like');   -- a school parent may
  -- ===== college parents take no part
  perform pg_temp.as_user(uo);
  if not pg_temp.denied('select public.announcement_set_extras(' || a3 || ', null, true, true, null)') then raise exception 'FAIL G3 office changed another school''s notice'; end if;
  perform pg_temp.sup();
  insert into comms.announcement_extra (announcement_id, school_id, allow_reactions, allow_comments) values (a3, sc2, true, true);
  perform pg_temp.as_user(ucs);
  perform public.announcement_react(a3, 'like');
  perform pg_temp.sup(); perform pg_temp.as_user(ucg);
  if not pg_temp.denied('select public.announcement_react(' || a3 || ', ''like'')') then raise exception 'FAIL C6 college parent reacted'; end if;
  if not pg_temp.denied('select public.announcement_comment_add(' || a3 || ', ''hello'')') then raise exception 'FAIL C7 college parent commented'; end if;
  perform pg_temp.sup();

  -- ===== D. polls
  perform pg_temp.as_user(u1);
  j := public.announcement_extras(array[a1]) -> a1::text -> 'poll';
  if (j ->> 'show')::boolean or j -> 'options' -> 0 ->> 'count' is not null then raise exception 'FAIL D1 counts shown before voting %', j; end if;
  opt1 := (j -> 'options' -> 0 ->> 'id')::bigint; opt2 := (j -> 'options' -> 1 ->> 'id')::bigint;
  if not pg_temp.denied('select public.announcement_vote(' || a1 || ', array[' || opt1 || ',' || opt2 || ']::bigint[])') then raise exception 'FAIL D2 two answers to a single poll'; end if;
  if not pg_temp.denied('select public.announcement_vote(' || a1 || ', array[]::bigint[])') then raise exception 'FAIL D3 empty vote'; end if;
  perform public.announcement_vote(a1, array[opt1]);
  if not pg_temp.denied('select public.announcement_vote(' || a1 || ', array[' || opt2 || ']::bigint[])') then raise exception 'FAIL D4 voted twice'; end if;
  j := public.announcement_extras(array[a1]) -> a1::text -> 'poll';
  if not (j ->> 'show')::boolean or (j -> 'options' -> 0 ->> 'count')::int <> 1 or (j -> 'options' -> 1 ->> 'count')::int <> 0 then raise exception 'FAIL D5 counts after voting %', j; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u2);
  j := public.announcement_extras(array[a1]) -> a1::text -> 'poll';
  if (j ->> 'show')::boolean then raise exception 'FAIL D6 another student sees results before voting'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(uo);
  j := public.announcement_extras(array[a1]) -> a1::text -> 'poll';
  if not (j ->> 'show')::boolean or (j -> 'options' -> 0 ->> 'count')::int <> 1 then raise exception 'FAIL D7 sender does not see counts'; end if;
  perform pg_temp.sup();
  -- multiple choice, results after the poll closes
  perform pg_temp.as_user(u1);
  j := public.announcement_extras(array[a2]) -> a2::text -> 'poll';
  opt1 := (j -> 'options' -> 0 ->> 'id')::bigint; opt2 := (j -> 'options' -> 1 ->> 'id')::bigint; opt3 := (j -> 'options' -> 2 ->> 'id')::bigint;
  perform public.announcement_vote(a2, array[opt1, opt3]);
  j := public.announcement_extras(array[a2]) -> a2::text -> 'poll';
  if (j ->> 'show')::boolean then raise exception 'FAIL D8 results shown before the poll closed %', j; end if;
  if jsonb_array_length(j -> 'voted') <> 2 then raise exception 'FAIL D9 own vote not shown'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(ut);
  j := public.announcement_extras(array[a2]) -> a2::text -> 'poll';
  if not (j ->> 'show')::boolean or (j ->> 'voters')::int <> 1 then raise exception 'FAIL D10 teacher does not see counts %', j; end if;
  if not pg_temp.denied('select public.announcement_set_extras(' || a2 || ', null, true, true, ''{"options":["a","b"]}''::jsonb)') then raise exception 'FAIL D11 poll changed after votes'; end if;
  perform public.announcement_poll_close(a2);
  perform pg_temp.sup(); perform pg_temp.as_user(u2);
  j := public.announcement_extras(array[a2]) -> a2::text -> 'poll';
  if not (j ->> 'show')::boolean or not (j ->> 'closed')::boolean or (j -> 'options' -> 2 ->> 'count')::int <> 1 then raise exception 'FAIL D12 closed poll results %', j; end if;
  if not pg_temp.denied('select public.announcement_vote(' || a2 || ', array[' || opt2 || ']::bigint[])') then raise exception 'FAIL D13 voted on a closed poll'; end if;
  perform pg_temp.sup();

  -- ===== E. comments
  perform pg_temp.as_user(u1);
  if not pg_temp.denied('select public.announcement_comment_add(' || a1 || ', ''hi'')') then raise exception 'FAIL E1 comment on a notice with comments off'; end if;
  cm := public.announcement_comment_add(a2, 'Is the test open book?');
  if not pg_temp.denied('select public.announcement_comment_add(' || a2 || ', ''   '')') then raise exception 'FAIL E2 empty comment'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u2);
  cm2 := public.announcement_comment_add(a2, 'Thanks');
  if jsonb_array_length(public.announcement_comments(a2)) <> 2 then raise exception 'FAIL E3 comments not listed'; end if;
  if not pg_temp.denied('select public.announcement_comment_mod(' || cm || ', ''hide'')') then raise exception 'FAIL E4 a student moderated'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(ut);
  perform public.announcement_comment_mod(cm, 'hide');
  perform pg_temp.sup(); perform pg_temp.as_user(u2);
  if jsonb_array_length(public.announcement_comments(a2)) <> 1 then raise exception 'FAIL E5 hidden comment still visible'; end if;
  if (public.announcement_extras(array[a2]) -> a2::text ->> 'comment_count')::int <> 1 then raise exception 'FAIL E6 count includes hidden'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u1);
  k := public.announcement_comments(a2);
  if jsonb_array_length(k) <> 2 or not exists (select 1 from jsonb_array_elements(k) e where (e ->> 'hidden')::boolean and (e ->> 'mine')::boolean) then raise exception 'FAIL E7 author lost sight of the hidden comment %', k; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(ut);
  perform public.announcement_comment_mod(cm, 'show');
  perform public.announcement_comment_mod(cm2, 'delete');
  if jsonb_array_length(public.announcement_comments(a2)) <> 1 then raise exception 'FAIL E8 show / delete'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u3);
  if not pg_temp.denied('select public.announcement_comments(' || a2 || ')') then raise exception 'FAIL G4 read comments of another section'; end if;
  perform pg_temp.sup();

  -- ===== F. read receipts
  perform pg_temp.as_user(u1); perform public.announcement_mark_read(a1); perform public.announcement_mark_read(a1);
  perform pg_temp.sup(); perform pg_temp.as_user(ug); perform public.announcement_mark_read(a1);
  perform pg_temp.sup(); perform pg_temp.as_user(u3); perform public.announcement_mark_read(a2);   -- not for this person: ignored
  if not pg_temp.denied('select public.announcement_readers(' || a1 || ')') then raise exception 'FAIL F1 a student saw the readers'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(uo);
  j := public.announcement_readers(a1);
  if (j ->> 'total')::int <> 3 or (j ->> 'read')::int <> 1 or jsonb_array_length(j -> 'unread') <> 2 then raise exception 'FAIL F2 whole school counts %', j; end if;
  if exists (select 1 from jsonb_array_elements(j -> 'unread') e where (e ->> 'id')::bigint = s1) then raise exception 'FAIL F3 reader listed as unread'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u2); perform public.announcement_mark_read(a1);
  perform pg_temp.sup(); perform pg_temp.as_user(uo);
  j := public.announcement_readers(a1);
  if (j ->> 'read')::int <> 2 or jsonb_array_length(j -> 'unread') <> 1 or (j -> 'unread' -> 0 ->> 'id')::bigint <> s3 then raise exception 'FAIL F4 %', j; end if;
  j := public.announcement_readers(a2);   -- the office may see any notice of its school
  if (j ->> 'total')::int <> 2 then raise exception 'FAIL F5 section notice audience %', j; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(ut);
  if not pg_temp.denied('select public.announcement_readers(' || a1 || ')') then raise exception 'FAIL F6 a teacher saw the readers of the office notice'; end if;
  j := public.announcement_readers(a2);
  if (j ->> 'total')::int <> 2 or (j ->> 'read')::int <> 0 then raise exception 'FAIL F7 teacher''s own notice %', j; end if;
  perform pg_temp.sup();

  -- ===== H. deadlines
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, paid_amount, due_date, status) values
    (sc, s1, yr, 'QA Term fee', 1000, 0, current_date + 5, 'due'), (sc, s1, yr, 'QA Paid fee', 1000, 1000, current_date + 6, 'paid'), (sc, s2, yr, 'QA Other child fee', 500, 0, current_date + 4, 'due'),
    (sc, s1, yr, 'QA Far fee', 1000, 0, current_date + 200, 'due');
  insert into acad.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by) values
    (sc, yr, sa, subj, 'QA Essay', current_date + 3, st_t), (sc, yr, sa, subj, 'QA Done work', current_date + 2, st_t);
  insert into acad.homework_submission (school_id, homework_id, student_id) select sc, h.id, s1 from acad.homework h where h.title = 'QA Done work' and h.school_id = sc;
  perform pg_temp.as_user(u1);
  j := public.my_deadlines();
  if jsonb_array_length(j) <> 2 then raise exception 'FAIL H1 student deadlines %', j; end if;
  if j -> 0 ->> 'title' <> 'QA Essay' or j -> 1 ->> 'title' <> 'QA Term fee' then raise exception 'FAIL H2 order or content %', j; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(ug);
  if jsonb_array_length(public.my_deadlines()) <> 2 then raise exception 'FAIL H3 parent deadlines %', public.my_deadlines(); end if;
  perform pg_temp.sup(); perform pg_temp.as_user(u3);
  if public.my_deadlines() <> '[]'::jsonb then raise exception 'FAIL H4 a student sees others'' items'; end if;
  perform pg_temp.sup(); perform pg_temp.as_user(uo);
  if public.my_deadlines() <> '[]'::jsonb then raise exception 'FAIL H5 staff deadlines'; end if;
  perform pg_temp.sup();
  raise notice 'test-0994: ALL PASS';
end $t$;
rollback;
