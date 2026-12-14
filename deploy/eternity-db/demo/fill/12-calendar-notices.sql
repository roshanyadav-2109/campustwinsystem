-- DEMO fill 12: a calendar with things coming up and notices from the last few days, relative to today (Indian date), for the three focus
-- campuses (VNU Jaipur, Udaipur college, Jaipur school). Nothing is sent: queued messages of these campuses are closed at the end.
-- Re-runnable: rows are matched by title (events also by date). Demo database only; QA campuses only.
\set ON_ERROR_STOP on
begin;
set local statement_timeout = 0;
set local lock_timeout = '20s';
do $$ begin
  if to_regclass('sandbox.marker') is null then raise exception 'demo fill: this is not the demo database, refusing'; end if;
  if (select count(*) from public.school where slug in ('qa-vnu-jaipur','qa-vcs-udaipur','qa-vps-jaipur')) <> 3 then
    raise exception 'demo fill: the QA campuses are not all there, refusing'; end if;
end $$;
create temp table qa_t on commit drop as
  select s.id, s.slug, exists (select 1 from public.programme p where p.school_id = s.id) higher,
         (select a.id from public.academic_year a where a.school_id = s.id and a.is_current) ay,
         (select st.id from public.staff st where st.school_id = s.id and st.role = 'office' order by st.id limit 1) office
    from public.school s where s.slug in ('qa-vnu-jaipur','qa-vcs-udaipur','qa-vps-jaipur');
create temp table _today on commit drop as select (now() at time zone 'Asia/Kolkata')::date d;

-- events
create temp table _ev on commit drop as
select * from (values
  ('Guest lecture: careers in the digital economy', 'Open to all students; the seminar hall, 11 am.', 'activity', 1, 1, 'h'),
  ('Sports day', 'Track and field events, then the prize distribution.', 'activity', 3, 3, 'a'),
  ('Parent-teacher meeting', 'Meet the class teacher and mentors; fee and progress discussions.', 'ptm', 5, 5, 'a'),
  ('Examinations begin', 'Hall tickets are in the Exam timetable page.', 'exam', 8, 8, 'a'),
  ('Annual cultural evening', 'Music, dance and drama by students; guests welcome.', 'activity', 19, 19, 'a'),
  ('Winter break', 'The campus reopens after the break.', 'holiday', 30, 36, 'a')
) v(title, description, event_type, off_from, off_to, who);
insert into public.event (school_id, title, description, event_type, start_date, end_date, remind_before_days, academic_year_id, created_by)
select t.id, e.title, e.description, e.event_type::event_type, d.d + e.off_from, d.d + e.off_to, 1, t.ay, t.office
  from qa_t t cross join _ev e cross join _today d
 where (e.who = 'a' or t.higher) and t.ay is not null
   and not exists (select 1 from public.event x where x.school_id = t.id and x.title = e.title);
insert into public.event (school_id, title, description, event_type, start_date, end_date, remind_before_days, academic_year_id, created_by)
select t.id, h.title, 'Public holiday.', 'holiday', h.d, h.d, 0, t.ay, t.office
  from qa_t t cross join (values ('Christmas', date '2026-12-25'), ('Republic Day', date '2027-01-26')) h(title, d)
 where t.ay is not null and not exists (select 1 from public.event x where x.school_id = t.id and x.title = h.title);

-- notices (the most recent first: today, yesterday, two days ago, five days ago)
create temp table _nt on commit drop as
select * from (values
  ('Examination timetable published', 'The timetable and hall tickets are now in the Exam timetable page. Please check your papers and report any clash to the exam office by Wednesday.', 'important', 0, 'a'),
  ('Library open till 8 pm during examinations', 'The reading room and the issue counter stay open until 8 pm from next week.', null, 1, 'a'),
  ('Placement drive: registration is open', 'Helix Robotics is visiting in January. Final-year students register through the placement cell.', 'important', 2, 'h'),
  ('Winter uniform and timings', 'Winter uniform is allowed; school timings are 9:00 am to 3:00 pm from Monday.', null, 2, 's'),
  ('Scholarship applications: last date extended', 'The last date is extended by one week. Apply from the Scholarships page.', null, 5, 'h')
) v(title, body, label, ago, who);
insert into comms.announcement (school_id, title, body, scope, academic_year_id, created_by, published_at, created_at)
select t.id, n.title, n.body, 'school', t.ay, t.office,
       now() - make_interval(days => n.ago, hours => 1 + (length(n.title) % 5)), now() - make_interval(days => n.ago, hours => 1 + (length(n.title) % 5))
  from qa_t t cross join _nt n
 where (n.who = 'a' or (n.who = 'h' and t.higher) or (n.who = 's' and not t.higher))
   and not exists (select 1 from comms.announcement x where x.school_id = t.id and x.title = n.title);
insert into comms.announcement_extra (announcement_id, school_id, label, allow_reactions, allow_comments)
select a.id, a.school_id, n.label, true, false
  from comms.announcement a join _nt n on n.title = a.title
 where a.school_id in (select id from qa_t) and not exists (select 1 from comms.announcement_extra x where x.announcement_id = a.id);

update comms.notification_outbox set processed_at = now() where processed_at is null and school_id in (select id from qa_t);
commit;
