-- 08b Library: loan rules, catalogue (about 240 titles at schools, 420 at colleges and universities, one to four copies each with barcodes),
-- loans (open, returned, overdue, with fines paid and unpaid), reservations (holds), door visits, online resources, public catalogue switch.
-- Run after 08-ops-setup.sql (needs the main library unit).
create temp table _lib on commit drop as
select app.ops_main_unit(pg_temp.qa_id(), 'library') unit_id,
       (select id from public.staff where school_id = pg_temp.qa_id() and role = 'office' order by id limit 1) clerk,
       (select higher from qa_s) higher;

insert into ops.library_rule (school_id, branch_unit_id, loan_days_student, loan_days_staff, max_books_student, max_books_staff, fine_per_day, fine_cap, renewals_max, max_unpaid_fine)
select pg_temp.qa_id(), l.unit_id, 14, 30, case when l.higher then 4 else 3 end, 6, 2, 200, 2, 100 from _lib l
 where not exists (select 1 from ops.library_rule r where r.school_id = pg_temp.qa_id() and r.branch_unit_id = l.unit_id);
insert into ops.library_opac_setting (school_id, public_enabled, public_intro, updated_by)
select pg_temp.qa_id(), true, 'Search our catalogue and see what is on the shelf before you visit the library.', clerk from _lib
on conflict (school_id) do nothing;

-- ---------------------------------------------------------------- catalogue
create temp table _subj on commit drop as
select * from (values
  -- (category, subject word, school, higher)
  ('Mathematics', 'Mathematics', true, true), ('Science', 'Physics', true, true), ('Science', 'Chemistry', true, true), ('Science', 'Biology', true, false),
  ('Social Science', 'History', true, true), ('Social Science', 'Geography', true, false), ('Languages', 'English Grammar', true, true), ('Languages', 'Hindi Literature', true, true),
  ('Computer Science', 'Computer Science', true, true), ('Fiction', 'Short Stories', true, true), ('Biography', 'Great Lives', true, true),
  ('Commerce', 'Accountancy', false, true), ('Commerce', 'Business Law', false, true), ('Economics', 'Economics', false, true), ('Management', 'Management', false, true),
  ('Statistics', 'Statistics', false, true), ('Reference', 'General Knowledge', true, true), ('Law', 'Constitutional Law', false, true)) v(cat, subj, sch, hed);
create temp table _pat on commit drop as
select * from (values (1, 'Introduction to %s'), (2, 'Fundamentals of %s'), (3, 'A Textbook of %s'), (4, 'Advanced %s'), (5, '%s: Problems and Solutions'),
                      (6, 'Essentials of %s'), (7, '%s Made Easy'), (8, 'Concepts in %s'), (9, 'Handbook of %s'), (10, '%s Through Examples'),
                      (11, 'Principles of %s'), (12, 'Modern %s'), (13, 'Practical %s'), (14, '%s Workbook'), (15, 'Studies in %s')) v(i, p);
create temp table _auth on commit drop as
select row_number() over () i, a from unnest(array['R. K. Narayan','S. Chand','A. P. J. Abdul Kalam','Meena Gupta','H. C. Verma','D. K. Jain','P. Sharma','N. Iyer','Kavita Joshi','V. S. Rao',
  'Anita Desai','B. R. Singh','S. K. Mehta','L. Bhatt','T. Krishnan','M. Agarwal','Sunita Rathore','G. Kapoor','R. D. Sharma','J. Kulkarni','F. Khan','O. P. Gupta','Neha Mathur','C. Banerjee']) a;
create temp table _pub on commit drop as
select row_number() over () i, p from unnest(array['Oxford University Press','Pearson India','S. Chand and Company','McGraw Hill Education','Cengage Learning','NCERT','Tata McGraw Hill','Sultan Chand','Wiley India','Arihant']) p;

insert into ops.library_book (school_id, accession_no, title, author, publisher, isbn, category, language, shelf, copies_total, is_active, added_by, library_branch_id, subject, material_type, publication_year, rack)
select pg_temp.qa_id(), 'ACC-' || lpad(g::text, 5, '0'),
       format(p.p, s.subj) || case when g > 150 then ' (Vol. ' || (1 + g % 3) || ')' else '' end,
       a.a, pb.p, '978' || lpad((pg_temp.hz('isbn' || pg_temp.qa_id() || g, 900000000) + 100000000)::text, 9, '0') || (g % 10),
       s.cat, case when s.subj = 'Hindi Literature' then 'Hindi' else 'English' end,
       'Shelf ' || chr(65 + pg_temp.hz('sh' || g, 8)), 1, true, l.clerk, l.unit_id, s.subj,
       case when s.cat = 'Reference' then 'reference' else 'book' end, 2005 + pg_temp.hz('yr' || g, 21), 'Rack ' || (1 + pg_temp.hz('rk' || g, 12))
  from _lib l cross join generate_series(1, case when (select higher from qa_s) then 420 else 240 end) g
  join lateral (select * from (select *, row_number() over (order by subj) rn, count(*) over () n from _subj where case when l.higher then hed else sch end) z where rn = 1 + (g % n)) s on true
  join _pat p on p.i = 1 + ((g / 3) % 15)
  join _auth a on a.i = 1 + pg_temp.hz('au' || g, 24)
  join _pub pb on pb.i = 1 + pg_temp.hz('pb' || g, 10)
on conflict (school_id, accession_no) do nothing;

-- copies: one to four per title, barcode = accession + copy number
insert into ops.library_copy (school_id, book_id, branch_unit_id, copy_no, barcode, status)
select b.school_id, b.id, b.library_branch_id, n, b.accession_no || '-' || n, 'available'
  from ops.library_book b cross join generate_series(1, 4) n
 where b.school_id = pg_temp.qa_id() and n <= 1 + pg_temp.hz('cp' || b.id, 4)
on conflict (book_id, copy_no) do nothing;

-- ---------------------------------------------------------------- loans
-- students borrow from the copies; loan period 14 days, staff 30. returned loans over six weeks, a share of them late with fines.
create temp table _bk on commit drop as
select c.id copy_id, c.book_id, row_number() over (order by pg_temp.hz('cc' || c.id, 100000)) rn
  from ops.library_copy c where c.school_id = pg_temp.qa_id() and c.status = 'available';
create temp table _stu on commit drop as
select s.id student_id, row_number() over (order by pg_temp.hz('ls' || s.id, 100000)) rn
  from public.student s where s.school_id = pg_temp.qa_id() and s.status = 'active';
create temp table _tch on commit drop as
select id staff_id, row_number() over (order by id) rn from public.staff where school_id = pg_temp.qa_id() and role = 'subject_teacher';

-- already returned: 70 loans, issued 2026-10-20 .. 2026-11-30, returned on time or late (fine 2 a day, some paid)
insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on, returned_on, fine_amount, fine_paid, issued_by, returned_to, copy_id, library_branch_id, renewals)
select pg_temp.qa_id(), k.book_id, s.student_id, d.iss, d.iss + 14, d.iss + 14 + d.late - case when d.late = 0 then pg_temp.hz('early' || k.rn, 10) else 0 end,
       d.late * 2, d.late > 0 and pg_temp.hz('fp' || k.rn, 3) > 0, l.clerk, l.clerk, k.copy_id, l.unit_id, case when pg_temp.hz('rn' || k.rn, 6) = 0 then 1 else 0 end
  from _lib l join generate_series(1, 70) g on true
  join _bk k on k.rn = g join _stu s on s.rn = 1 + (g * 7 % 100)
  cross join lateral (select date '2026-10-20' + pg_temp.hz('iss' || g, 42) iss, case when pg_temp.hz('late' || g, 4) = 0 then 1 + pg_temp.hz('ld' || g, 12) else 0 end late) d
 where not exists (select 1 from ops.library_issue i where i.school_id = pg_temp.qa_id() and i.copy_id = k.copy_id and i.student_id = s.student_id and i.issued_on = d.iss);
-- fine on a late return is settled when paid
update ops.library_issue set fine_settled_at = returned_on + 1, fine_settled_by = (select clerk from _lib)
 where school_id = pg_temp.qa_id() and fine_paid and fine_amount > 0 and fine_settled_at is null;

-- open loans: 36 student loans, the older ones overdue (due before today)
insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on, issued_by, copy_id, library_branch_id)
select pg_temp.qa_id(), k.book_id, s.student_id, d.iss, d.iss + 14, l.clerk, k.copy_id, l.unit_id
  from _lib l join generate_series(71, 106) g on true
  join _bk k on k.rn = g join _stu s on s.rn = 1 + ((g - 70) * 11 % 100)
  cross join lateral (select date '2026-12-12' - (case when g < 82 then 18 + pg_temp.hz('ov' || g, 20) else 1 + pg_temp.hz('cu' || g, 13) end) iss) d
 where not exists (select 1 from ops.library_issue i where i.school_id = pg_temp.qa_id() and i.copy_id = k.copy_id and i.returned_on is null)
   and not exists (select 1 from ops.library_issue i where i.school_id = pg_temp.qa_id() and i.student_id = s.student_id and i.returned_on is null);
-- teachers hold a few books for a month
insert into ops.library_issue (school_id, book_id, staff_id, issued_on, due_on, issued_by, copy_id, library_branch_id)
select pg_temp.qa_id(), k.book_id, t.staff_id, date '2026-12-01' - t.rn::int, date '2026-12-31' - t.rn::int, l.clerk, k.copy_id, l.unit_id
  from _lib l join _tch t on t.rn <= 5 join _bk k on k.rn = 110 + t.rn
 where not exists (select 1 from ops.library_issue i where i.school_id = pg_temp.qa_id() and i.copy_id = k.copy_id and i.returned_on is null)
   and not exists (select 1 from ops.library_issue i where i.school_id = pg_temp.qa_id() and i.staff_id = t.staff_id and i.returned_on is null);
-- one book lost with a charge
update ops.library_issue set lost_at = timestamptz '2026-12-09 12:00+05:30', lost_charge = 350
 where id = (select min(id) from ops.library_issue where school_id = pg_temp.qa_id() and returned_on is null and student_id is not null and issued_on < date '2026-11-20' and lost_at is null)
   and not exists (select 1 from ops.library_issue where school_id = pg_temp.qa_id() and lost_at is not null);
update ops.library_copy c set status = case when exists (select 1 from ops.library_issue i where i.copy_id = c.id and i.lost_at is not null) then 'lost' else 'issued' end
 where c.school_id = pg_temp.qa_id() and exists (select 1 from ops.library_issue i where i.copy_id = c.id and i.returned_on is null) and c.status = 'available';
-- copies recounted by the trigger above; two copies in repair
update ops.library_copy set status = 'repair', note = 'Torn binding, sent for repair'
 where id in (select id from ops.library_copy where school_id = pg_temp.qa_id() and status = 'available' order by pg_temp.hz('rp' || id, 1000) limit 2);

-- ---------------------------------------------------------------- reservations: books whose every copy is out
insert into ops.library_hold (school_id, book_id, student_id, status, created_at)
select pg_temp.qa_id(), b.book_id, s.student_id, 'waiting', timestamptz '2026-12-08 11:00+05:30' + (b.n || ' hours')::interval
  from (select i.book_id, row_number() over (order by i.book_id) n
          from ops.library_issue i join ops.library_book bk on bk.id = i.book_id
         where i.school_id = pg_temp.qa_id() and i.returned_on is null and bk.copies_total = 1 and i.student_id is not null limit 8) b
  join _stu s on s.rn = 40 + b.n
 where not exists (select 1 from ops.library_hold h where h.book_id = b.book_id and h.student_id = s.student_id)
   and not exists (select 1 from ops.library_issue i where i.book_id = b.book_id and i.student_id = s.student_id and i.returned_on is null);
update ops.library_hold set status = 'ready', ready_at = timestamptz '2026-12-11 10:00+05:30'
 where id = (select min(id) from ops.library_hold where school_id = pg_temp.qa_id() and status = 'waiting') and not exists (select 1 from ops.library_hold where school_id = pg_temp.qa_id() and status = 'ready');

-- ---------------------------------------------------------------- door visits (last five working days) and online resources
insert into ops.library_visit (school_id, branch_unit_id, student_id, in_at, out_at, source, by_staff)
select pg_temp.qa_id(), l.unit_id, s.student_id, d::date + time '09:00' - interval '5.5 hours' + (pg_temp.hz(s.student_id::text || d::text, 360) || ' minutes')::interval,
       d::date + time '09:00' - interval '5.5 hours' + ((20 + pg_temp.hz(s.student_id::text || d::text, 360) + pg_temp.hz(s.student_id::text || d::text || 'o', 120)) || ' minutes')::interval, 'scan', l.clerk
  from _lib l cross join _stu s cross join generate_series(date '2026-12-07', date '2026-12-11', interval '1 day') d
 where s.rn <= 30 and pg_temp.hz(s.student_id::text || d::text || 'v', 100) < 35
   and not exists (select 1 from ops.library_visit v where v.school_id = pg_temp.qa_id() and v.student_id = s.student_id and v.in_at::date = d::date);
insert into ops.library_link (school_id, kind, title, url, note, subject, provider, access, audience, description, active)
select pg_temp.qa_id(), x.k, x.t, x.u, null, x.s, x.p, x.a, 'all', x.d, true
  from (values ('database', 'National Digital Library of India', 'https://ndl.iitkgp.ac.in', 'All subjects', 'IIT Kharagpur', 'open', 'Millions of books, articles and lecture videos for students.'),
               ('video', 'NPTEL Video Lectures', 'https://nptel.ac.in', 'Engineering and Science', 'NPTEL', 'open', 'Recorded lectures from the IITs and IISc.'),
               ('ebook', 'Project Gutenberg', 'https://www.gutenberg.org', 'Literature', 'Project Gutenberg', 'open', 'Free classic books in digital form.'),
               ('journal', 'DOAJ: Directory of Open Access Journals', 'https://doaj.org', 'Research', 'DOAJ', 'open', 'Open access research journals.')) x(k, t, u, s, p, a, d)
 where not exists (select 1 from ops.library_link z where z.school_id = pg_temp.qa_id() and z.title = x.t);

update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
