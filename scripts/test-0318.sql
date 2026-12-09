-- Self-test for 0318 (Operations library branches) on a throwaway campus "Sample — library". Rolled back.
-- Core acceptance: branch A's librarian cannot read or work branch B's loans, copies, holds, visits or checks; the
-- library head sees and runs every branch; management reads only; CampusTwin inserts land in the Main library.
begin;
-- the product's days are India days (Asia/Kolkata); between 18:30 and 24:00 UTC current_date would be the day before
set local timezone = 'Asia/Kolkata';
create or replace function pg_temp.act_as(p_user uuid, p_email text, p_slug text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true),
         set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
$$;
do $$
declare
  v_slug text := 'sample-ops-d-lib-selftest'; v_school bigint;
  u_a uuid := gen_random_uuid(); u_b uuid := gen_random_uuid(); u_head uuid := gen_random_uuid(); u_office uuid := gen_random_uuid();
  u_mgmt uuid := gen_random_uuid(); u_teacher uuid := gen_random_uuid();
  s_a bigint; s_b bigint; s_head bigint; s_office bigint; s_mgmt bigint; s_teacher bigint;
  br_a bigint; br_b bigint; v_main bigint; bk_a bigint; bk_b bigint; bk_c bigint; v_stu bigint; v_stu2 bigint; v_issue bigint; v_issue_b bigint;
  v_check bigint; v_hold bigint; j jsonb; n int; v bigint;
begin
  insert into public.school (name, slug, is_sample) values ('Sample — library', v_slug, true) returning id into v_school;
  insert into public.staff (school_id, full_name, email, role, employee_code) values (v_school, 'QA Librarian A', 'qa-opsd-la@example.com', 'support', 'QAE-LA') returning id into s_a;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Librarian B', 'qa-opsd-lb@example.com', 'support') returning id into s_b;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Library Head', 'qa-opsd-lh@example.com', 'support') returning id into s_head;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Office', 'qa-opsd-of@example.com', 'office') returning id into s_office;
  insert into public.staff (school_id, full_name, email, role) values (v_school, 'QA Management', 'qa-opsd-mg@example.com', 'management') returning id into s_mgmt;
  insert into public.staff (school_id, full_name, email, role, employee_code) values (v_school, 'QA Teacher', 'qa-opsd-t@example.com', 'subject_teacher', 'QAE-T') returning id into s_teacher;
  insert into auth.users (id, email, aud, role) values
    (u_a, 'qa-opsd-la@example.com', 'authenticated', 'authenticated'), (u_b, 'qa-opsd-lb@example.com', 'authenticated', 'authenticated'),
    (u_head, 'qa-opsd-lh@example.com', 'authenticated', 'authenticated'), (u_office, 'qa-opsd-of@example.com', 'authenticated', 'authenticated'),
    (u_mgmt, 'qa-opsd-mg@example.com', 'authenticated', 'authenticated'), (u_teacher, 'qa-opsd-t@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_a, 'staff', 'QA Librarian A', v_school, s_a), (u_b, 'staff', 'QA Librarian B', v_school, s_b), (u_head, 'staff', 'QA Library Head', v_school, s_head),
    (u_office, 'staff', 'QA Office', v_school, s_office), (u_mgmt, 'staff', 'QA Management', v_school, s_mgmt), (u_teacher, 'staff', 'QA Teacher', v_school, s_teacher);
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'library', 'Branch A') returning id into br_a;
  insert into ops.ops_unit (school_id, kind, name) values (v_school, 'library', 'Branch B') returning id into br_b;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (v_school, br_a, s_a, 'staff'), (v_school, br_b, s_b, 'head');
  insert into ops.ops_role_grant (school_id, staff_id, role) values (v_school, s_head, 'library_head');
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-LIB-1', 'QA Reader One') returning id into v_stu;
  insert into public.student (school_id, admission_no, full_name) values (v_school, 'QA-LIB-2', 'QA Reader Two') returning id into v_stu2;
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total, library_branch_id)
    values (v_school, 'QA-A1', 'QA Book A', 'Author', 'Fiction', 2, br_a) returning id into bk_a;
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total, library_branch_id)
    values (v_school, 'QA-B1', 'QA Book B', 'Author', 'Fiction', 1, br_b) returning id into bk_b;
  -- a CampusTwin insert without a branch lands in the campus Main library
  insert into ops.library_book (school_id, accession_no, title, author, category, copies_total)
    values (v_school, 'QA-M1', 'QA Book Main', 'Author', 'Science', 1) returning id into bk_c;
  v_main := (select library_branch_id from ops.library_book where id = bk_c);
  if v_main is null or (select code from ops.ops_unit where id = v_main) <> 'MAIN' then raise exception 'FAIL CampusTwin book not in Main library'; end if;
  begin insert into ops.library_book (school_id, accession_no, title, author, category, library_branch_id)
          values (v_school, 'QA-X', 'X', 'X', 'X', (select id from ops.ops_unit where kind = 'library' and school_id <> v_school limit 1));
        raise exception 'FAIL foreign branch accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  ---------------------------------------------------------------- librarian B lends B's book (so A has something not to see)
  perform pg_temp.act_as(u_b, 'qa-opsd-lb@example.com', v_slug); set local role authenticated;
  j := public.ops_lib_issue(br_b, 'student', v_stu2, 'QA-B1');
  v_issue_b := (j ->> 'issue_id')::bigint;
  if (select library_branch_id from ops.library_issue where id = v_issue_b) <> br_b then raise exception 'FAIL issue branch'; end if;
  reset role;

  ---------------------------------------------------------------- librarian A: own branch only
  perform pg_temp.act_as(u_a, 'qa-opsd-la@example.com', v_slug); set local role authenticated;
  -- tags file: two good rows, one title of branch B, one unknown, one repeated tag
  j := public.ops_lib_rfid_import(br_a, 'tags.csv', jsonb_build_array(
         jsonb_build_object('accession', 'QA-A1', 'tag', 'e200 0001'), jsonb_build_object('accession', 'QA-A1', 'tag', 'E2000002', 'barcode', 'BC-2'),
         jsonb_build_object('accession', 'QA-B1', 'tag', 'E2000003'), jsonb_build_object('accession', 'NOPE', 'tag', 'E2000004'),
         jsonb_build_object('accession', 'QA-A1', 'tag', 'E2000001')));
  if (j ->> 'ok')::int <> 2 or (j ->> 'failed')::int <> 3 then raise exception 'FAIL tag import %', j; end if;
  if (select count(*) from ops.library_copy where book_id = bk_a) <> 2 or not exists (select 1 from ops.library_copy where rfid_tag = 'E2000001' and copy_no = 1) then raise exception 'FAIL copies made'; end if;
  -- a second file re-tags copy 2 by its number
  j := public.ops_lib_rfid_import(br_a, 'tags2.csv', jsonb_build_array(jsonb_build_object('accession', 'QA-A1', 'tag', 'E2000009', 'copy_no', '2')));
  if (j ->> 'ok')::int <> 1 or not exists (select 1 from ops.library_copy where book_id = bk_a and copy_no = 2 and rfid_tag = 'E2000009') then raise exception 'FAIL re-tag %', j; end if;
  begin perform public.ops_lib_rfid_import(br_b, 'x.csv', '[{"accession":"QA-B1","tag":"E2000005"}]'::jsonb); raise exception 'FAIL A imported into B';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- scanning
  if public.ops_lib_lookup('E2000001') ->> 'kind' <> 'copy' or public.ops_lib_lookup('QA-LIB-1') ->> 'kind' <> 'member'
     or public.ops_lib_lookup('QAE-T') ->> 'member_kind' <> 'staff' or public.ops_lib_lookup('QA-A1') ->> 'kind' <> 'book' then raise exception 'FAIL lookup'; end if;
  -- lend by tag, not B's book, not twice the same copy
  j := public.ops_lib_issue(br_a, 'student', v_stu, 'e2000001');
  v_issue := (j ->> 'issue_id')::bigint;
  if (select status from ops.library_copy where rfid_tag = 'E2000001') <> 'issued' then raise exception 'FAIL copy status'; end if;
  begin perform public.ops_lib_issue(br_a, 'student', v_stu2, 'E2000001'); raise exception 'FAIL same copy lent twice';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_lib_issue(br_a, 'student', v_stu, 'QA-B1'); raise exception 'FAIL A lent B''s book';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_lib_issue(br_b, 'student', v_stu, 'QA-B1'); raise exception 'FAIL A worked at branch B';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- reads: A sees its loan, not B's; copies of A only; B's import not visible
  if (select count(*) from ops.library_issue where id = v_issue) <> 1 then raise exception 'FAIL A cannot read own loan'; end if;
  if (select count(*) from ops.library_issue where id = v_issue_b) <> 0 then raise exception 'FAIL A reads branch B loan'; end if;
  if (select count(*) from ops.library_copy where book_id = bk_b) <> 0 then raise exception 'FAIL A reads B copies'; end if;
  begin perform public.ops_lib_return(v_issue_b); raise exception 'FAIL A took back B''s loan';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_lib_renew(v_issue_b); raise exception 'FAIL A renewed B''s loan';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- A cannot add a book to B, can edit own
  begin insert into ops.library_book (accession_no, title, author, category, library_branch_id) values ('QA-A9', 'x', 'x', 'x', br_b); raise exception 'FAIL A added to B';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into ops.library_book (accession_no, title, author, category, library_branch_id) values ('QA-A2', 'QA Book A2', 'x', 'x', br_a);
  update ops.library_book set shelf = 'S1' where id = bk_b;
  if (select shelf from ops.library_book where id = bk_b) is not null then raise exception 'FAIL A edited B book'; end if;
  -- renew once, then not again (default 1)
  perform public.ops_lib_renew(v_issue);
  begin perform public.ops_lib_renew(v_issue); raise exception 'FAIL renewed beyond the rule';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- rules: A is staff, not head
  begin perform public.ops_lib_save_rule(br_a, 7, 14, 1, 3, 5, 50, 0); raise exception 'FAIL staff set a branch rule';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- door: in, out, guest
  if public.ops_lib_door(br_a, 'QA-LIB-1') ->> 'direction' <> 'in' or public.ops_lib_door(br_a, 'QA-LIB-1') ->> 'direction' <> 'out' then raise exception 'FAIL door toggle'; end if;
  perform public.ops_lib_door(br_a, null, 'Visiting scholar');
  begin perform public.ops_lib_door(br_b, 'QA-LIB-1'); raise exception 'FAIL A logged door at B';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (public.ops_lib_summary(br_a) ->> 'inside')::int <> 1 then raise exception 'FAIL summary inside %', public.ops_lib_summary(br_a); end if;
  if (public.ops_lib_summary() ->> 'out')::int <> 1 then raise exception 'FAIL A summary sees B'; end if;
  reset role;

  -- the loan goes 4 days overdue
  update ops.library_issue set due_on = (now() at time zone 'Asia/Kolkata')::date - 4, issued_on = (now() at time zone 'Asia/Kolkata')::date - 20 where id = v_issue;
  -- a student waits for book A (both copies: one out, one we mark lost below)
  insert into ops.library_hold (school_id, book_id, student_id) values (v_school, bk_b, v_stu) returning id into v_hold;

  perform pg_temp.act_as(u_a, 'qa-opsd-la@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.library_hold where id = v_hold) <> 0 then raise exception 'FAIL A reads B hold'; end if;
  begin perform public.ops_lib_hold(v_hold, 'cancelled'); raise exception 'FAIL A cancelled B hold';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_lib_issue(br_a, 'student', v_stu, 'E2000009'); raise exception 'FAIL overdue member got another book';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := public.ops_lib_return(null, 'E2000001');
  if (j ->> 'days_late')::int <> 4 or (j ->> 'fine')::numeric <> 8 then raise exception 'FAIL fine %', j; end if;
  if (select status from ops.library_copy where rfid_tag = 'E2000001') <> 'available' then raise exception 'FAIL copy back'; end if;
  begin perform public.ops_lib_fine(v_issue, 'waived', 'kind'); raise exception 'FAIL staff waived';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- stock check: one copy seen, one not
  v_check := public.ops_lib_check_start(br_a);
  j := public.ops_lib_check_scan(v_check, array['E2000001', 'UNKNOWN-1', 'QA-NOT']);
  if (j ->> 'added')::int <> 1 or (j ->> 'unknown')::int <> 2 then raise exception 'FAIL check scan %', j; end if;
  begin perform public.ops_lib_check_close(v_check, true); raise exception 'FAIL staff marked lost';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from public.ops_lib_check_missing(v_check)) <> 1 then raise exception 'FAIL missing list'; end if;
  begin perform public.ops_lib_move_book(bk_a, br_b); raise exception 'FAIL staff moved a book';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- librarian B (head of B only)
  perform pg_temp.act_as(u_b, 'qa-opsd-lb@example.com', v_slug); set local role authenticated;
  begin perform public.ops_lib_fine(v_issue, 'waived', 'kind'); raise exception 'FAIL B head waived A fine';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from ops.library_visit where branch_unit_id = br_a) <> 0 or (select count(*) from ops.library_stock_check) <> 0
     or (select count(*) from ops.library_rfid_import) <> 0 then raise exception 'FAIL B reads A logs'; end if;
  if (select count(*) from ops.library_hold where id = v_hold) <> 1 then raise exception 'FAIL B cannot read own hold'; end if;
  perform public.ops_lib_save_rule(br_b, 7, 14, 1, 3, 5, 50, 0);   -- a head sets the branch rule
  begin perform public.ops_lib_save_rule(null, 7, 14, 1, 3, 5, 50, 0); raise exception 'FAIL branch head set campus rule';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  ---------------------------------------------------------------- library head: every branch
  perform pg_temp.act_as(u_head, 'qa-opsd-lh@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.library_issue where id in (v_issue, v_issue_b)) <> 2 then raise exception 'FAIL head cannot read every loan'; end if;
  perform public.ops_lib_fine(v_issue, 'waived', 'First time');
  if not (select fine_paid and fine_waived from ops.library_issue where id = v_issue) then raise exception 'FAIL waiver'; end if;
  if not exists (select 1 from ops.ops_audit where entity = 'library_issue' and entity_id = v_issue::text and action = 'fine_waived') then raise exception 'FAIL waiver not audited'; end if;
  j := public.ops_lib_check_close(v_check, true);
  if (j ->> 'missing')::int <> 1 or (select status from ops.library_copy where rfid_tag = 'E2000009') <> 'lost' then raise exception 'FAIL close check %', j; end if;
  if (select copies_total from ops.library_book where id = bk_a) <> 1 then raise exception 'FAIL lost copy still counted'; end if;
  if (public.ops_lib_report(null, current_date - 30, current_date) ->> 'returned')::int < 1 then raise exception 'FAIL library report'; end if;
  perform public.ops_lib_save_rule(null, 10, 20, 2, 4, 1, null, 2);
  perform public.ops_lib_move_book(bk_a, br_b);
  if (select count(*) from ops.library_copy where book_id = bk_a and branch_unit_id = br_b) <> 2 then raise exception 'FAIL copies did not follow the move'; end if;
  reset role;
  -- after the move, A no longer sees the copies
  perform pg_temp.act_as(u_a, 'qa-opsd-la@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.library_copy where book_id = bk_a) <> 0 then raise exception 'FAIL A still sees moved copies'; end if;
  if (select loan_days_student from app.opsd_lib_rule(br_a)) <> 10 or (select loan_days_student from app.opsd_lib_rule(br_b)) <> 7 then raise exception 'FAIL rule fallback'; end if;
  reset role;

  ---------------------------------------------------------------- management reads, cannot lend; a teacher sees no library work
  perform pg_temp.act_as(u_mgmt, 'qa-opsd-mg@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.library_copy where school_id = v_school) <> 2 then raise exception 'FAIL management reads copies'; end if;
  begin perform public.ops_lib_issue(br_b, 'student', v_stu, 'E2000001'); raise exception 'FAIL management lent a book';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform pg_temp.act_as(u_teacher, 'qa-opsd-t@example.com', v_slug); set local role authenticated;
  if (select count(*) from ops.library_copy) <> 0 or (select count(*) from ops.library_visit) <> 0 then raise exception 'FAIL teacher reads library work'; end if;
  begin perform public.ops_lib_lookup('QA-LIB-1'); raise exception 'FAIL teacher scanned';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from ops.library_book where school_id = v_school) < 3 then raise exception 'FAIL catalogue no longer readable by campus'; end if;
  reset role;
  -- the office (CampusTwin librarian) still lends the old way
  perform pg_temp.act_as(u_office, 'qa-opsd-of@example.com', v_slug); set local role authenticated;
  insert into ops.library_issue (book_id, student_id, issued_on, due_on) values (bk_c, v_stu2, current_date, current_date + 7) returning id into v;
  if (select library_branch_id from ops.library_issue where id = v) <> v_main then raise exception 'FAIL CampusTwin issue branch'; end if;
  reset role;

  select count(*) into n from pg_trigger where tgname = 'trg_log_change' and tgrelid in ('ops.library_copy'::regclass, 'ops.library_rule'::regclass,
    'ops.library_visit'::regclass, 'ops.library_rfid_import'::regclass, 'ops.library_stock_check'::regclass, 'ops.library_stock_seen'::regclass);
  if n <> 6 then raise exception 'FAIL audit triggers %', n; end if;
  if has_function_privilege('anon', 'public.ops_lib_issue(bigint, text, bigint, text, text)', 'execute')
     or has_function_privilege('authenticated', 'app._opsd_me()', 'execute') then raise exception 'FAIL grants too wide'; end if;
  -- named lists stay scoped
  perform pg_temp.act_as(u_a, 'qa-opsd-la@example.com', v_slug); set local role authenticated;
  if exists (select 1 from public.ops_lib_loans(null, 'returned') where branch_id <> br_a) or not exists (select 1 from public.ops_lib_loans(br_a, 'returned')) then raise exception 'FAIL A loans list scope'; end if;
  if exists (select 1 from public.ops_lib_holds(null)) then raise exception 'FAIL A sees B holds list'; end if;
  if not exists (select 1 from public.ops_find_member('QA Reader') where kind = 'student') then raise exception 'FAIL member search'; end if;
  if (public.ops_lib_member(br_a, 'student', v_stu) ->> 'fines_due')::numeric <> 0 then raise exception 'FAIL member status'; end if;
  if (select count(*) from public.ops_lib_books(null)) <> 1 or (select count(*) from public.ops_lib_visits(br_a)) <> 2 then raise exception 'FAIL A books/visits %', (select count(*) from public.ops_lib_books(null)); end if;
  if exists (select 1 from public.ops_lib_visits(br_b)) then raise exception 'FAIL A sees B visits'; end if;
  if (select loan_days_student from public.ops_lib_rule_of(br_a)) <> 10 or exists (select 1 from public.ops_lib_rule_of(br_b)) then raise exception 'FAIL rule_of'; end if;
  reset role;
  perform pg_temp.act_as(u_teacher, 'qa-opsd-t@example.com', v_slug); set local role authenticated;
  begin perform public.ops_find_member('QA'); raise exception 'FAIL teacher searched members';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from public.ops_lib_loans(null, 'returned')) then raise exception 'FAIL teacher sees loans'; end if;
  reset role;
  raise notice '0318 library ok';
end $$;
rollback;
