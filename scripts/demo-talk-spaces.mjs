// Demo for TALK spaces (0812–0818) on Westbridge (talkwestbridge.campustwin.org). Owner rule: demo logins + demo data
// for every role. It makes the demo "Moderator (Head of Department)" login a TALK moderator of Westbridge North (the
// sign-in page already calls it that), and writes a few posts in the demo student's own class and course spaces: a class
// notice from the class teacher, course doubts (one answered and solved, one waiting), a reply with a link preview and a
// Drive link, likes. Everything it writes is marked (a zero-width space at the end of each text, a fixed named_by for the
// moderator) and --remove deletes only that.
// Usage (repo root):
//   node scripts/demo-talk-spaces.mjs           add (safe to run twice)
//   node scripts/demo-talk-spaces.mjs --remove  remove only what this script added
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 1200));
  return JSON.parse(t);
}
const MARK = "chr(8203)";
const NAMED_BY = "00000000-0000-4000-8000-000000000812";

if (process.argv.includes("--remove")) {
  const a = await sql(`delete from talk.talk_thread where space_id = 3 and right(body, 1) = ${MARK} returning id;`);
  const b = await sql(`delete from talk.talk_reply where space_id = 3 and right(body, 1) = ${MARK} returning id;`);
  const c = await sql(`delete from talk.talk_moderator where space_id = 3 and named_by = '${NAMED_BY}' returning id;`);
  const d = await sql(`delete from acad.leave_application where school_id = 14 and right(reason, 1) = ${MARK} returning id;`);
  const e = await sql(`delete from public.staff_leave where school_id = 14 and right(reason, 1) = ${MARK} returning id;`);
  console.log(`Removed ${a.length} topics, ${b.length} replies, ${c.length} moderator, ${d.length} student leave, ${e.length} staff leave.`);
  process.exit(0);
}

const out = await sql(`
do $$ declare
  v_space bigint := 3; v_stu bigint; v_stu_uid uuid; v_sec bigint; v_year bigint; v_class bigint; v_course bigint; v_course_id bigint; v_sem bigint;
  v_ct bigint; v_ct_uid uuid; v_tch bigint; v_tch_uid uuid; v_cat_acad bigint; v_cat_ann bigint; th bigint; rp bigint; k2 bigint; k3 bigint; m text := ${MARK};
begin
  -- the HoD login moderates Westbridge North
  insert into talk.talk_moderator (space_id, staff_id, campus_id, named_by)
  select v_space, p.staff_id, 14, '${NAMED_BY}' from public.profile p join auth.users u on u.id = p.id
   where u.email = 'hod@westbridge.kv.demo' and not exists (select 1 from talk.talk_moderator x where x.space_id = v_space and x.staff_id = p.staff_id);
  -- "Waiting on you": student leave for the class teacher login's section, staff leave for the HoD to recommend
  if not exists (select 1 from acad.leave_application where school_id = 14 and right(reason, 1) = m) then
    insert into acad.leave_application (school_id, student_id, section_id, academic_year_id, from_date, to_date, reason, status, kind)
    select 14, e.student_id, e.section_id, e.academic_year_id, current_date + x.d1, current_date + x.d2, x.r || m, 'pending', x.k
      from (select e0.*, row_number() over (order by e0.student_id) n from public.student_enrollment e0 join public.academic_year y on y.id = e0.academic_year_id and y.is_current
             where e0.section_id = (select a.section_id from public.teacher_allotment a join public.profile p on p.staff_id = a.staff_id join auth.users u on u.id = p.id
                                     where u.email = 'classteacher@westbridge.kv.demo' and a.is_class_teacher limit 1)) e
      join (values (1, 1, 2, 'Fever, the doctor advised two days of rest.', 'medical'), (2, 5, 5, 'Inter-college debate at Westbridge City campus.', 'on_duty'),
                   (3, 8, 9, 'Sister''s wedding in Lucknow.', 'leave')) x(n, d1, d2, r, k) on x.n = e.n;
  end if;
  -- the Faculty login is also in charge of a section (teacher_allotment 1112, section 152): student leave waiting for them too
  if not exists (select 1 from acad.leave_application where section_id = 152 and right(reason, 1) = m) then
    insert into acad.leave_application (school_id, student_id, section_id, academic_year_id, from_date, to_date, reason, status, kind)
    select 14, e.student_id, e.section_id, e.academic_year_id, current_date + x.d1, current_date + x.d2, x.r || m, 'pending', x.k
      from (select e0.*, row_number() over (order by e0.student_id) n from public.student_enrollment e0 join public.academic_year y on y.id = e0.academic_year_id and y.is_current
             where e0.section_id = 152) e
      join (values (1, 2, 3, 'Viral fever, doctor advised rest.', 'medical'), (2, 6, 6, 'Representing the college at the inter-university hackathon.', 'on_duty')) x(n, d1, d2, r, k) on x.n = e.n;
  end if;
  if exists (select 1 from talk.talk_thread where space_id = v_space and right(body, 1) = m) then return; end if;

  select p.student_id, p.id into v_stu, v_stu_uid from public.profile p join auth.users u on u.id = p.id where u.email = 'student@westbridge.kv.demo';
  select y.id into v_year from public.academic_year y join public.student s on s.school_id = y.school_id where s.id = v_stu and y.is_current;
  select e.section_id into v_sec from public.student_enrollment e where e.student_id = v_stu and e.academic_year_id = v_year;
  perform app.talk_rooms_ensure(v_space, null, v_stu);
  select r.id into v_class from talk.talk_room r where r.kind = 'class' and r.section_id = v_sec and r.academic_year_id = v_year;
  select r.id, r.course_id, r.semester_id into v_course, v_course_id, v_sem from talk.talk_room r
    join acad.programme_course pc on pc.course_id = r.course_id
    join acad.course_registration cr on cr.programme_course_id = pc.id and cr.semester_id = r.semester_id and cr.student_id = v_stu and cr.status = 'approved'
   where r.kind = 'course' order by (exists (select 1 from public.subject sb join public.teacher_allotment a on a.subject_id = sb.id join public.profile pr on pr.staff_id = a.staff_id
                                             where sb.course_id = r.course_id)) desc, r.id limit 1;
  -- class teacher (or any teacher of the section) and the course teacher; their sign-in if they have one
  select a.staff_id into v_ct from public.teacher_allotment a where a.section_id = v_sec and a.academic_year_id = v_year order by a.is_class_teacher desc, a.staff_id limit 1;
  select p.id into v_ct_uid from public.profile p where p.staff_id = v_ct limit 1;
  select a.staff_id into v_tch from public.subject sb join public.teacher_allotment a on a.subject_id = sb.id where sb.course_id = v_course_id
   order by (exists (select 1 from public.profile p where p.staff_id = a.staff_id)) desc, a.staff_id limit 1;
  select p.id into v_tch_uid from public.profile p where p.staff_id = v_tch limit 1;
  select cr.student_id into k2 from acad.course_registration cr join acad.programme_course pc on pc.id = cr.programme_course_id
   where pc.course_id = v_course_id and cr.semester_id = v_sem and cr.status = 'approved' and cr.student_id <> v_stu order by cr.student_id limit 1;
  select cr.student_id into k3 from acad.course_registration cr join acad.programme_course pc on pc.id = cr.programme_course_id
   where pc.course_id = v_course_id and cr.semester_id = v_sem and cr.status = 'approved' and cr.student_id not in (v_stu, k2) order by cr.student_id limit 1;
  select c.id into v_cat_acad from talk.talk_category c where c.space_id = v_space and not c.archived and c.answers order by c.sort limit 1;
  select c.id into v_cat_ann from talk.talk_category c where c.space_id = v_space and not c.archived order by (c.name ilike '%announce%') desc, c.sort limit 1;

  -- a class notice
  insert into talk.talk_thread (space_id, category_id, author_uid, author_school, author_staff, title, body, room_id, pinned, created_at, last_activity_at)
  values (v_space, v_cat_ann, coalesce(v_ct_uid, gen_random_uuid()), 14, v_ct, 'Lab moved to Room 214 this Thursday',
          'The Thursday lab is in Room 214 this week because of the mid-semester invigilation. Bring your lab record.' || m, v_class, true, now() - interval '2 days', now() - interval '2 days');
  -- a solved course doubt from the demo student, with the teacher's accepted answer and a classmate's reply
  insert into talk.talk_thread (space_id, category_id, author_uid, author_school, author_student, title, body, room_id, created_at, last_activity_at)
  values (v_space, v_cat_acad, v_stu_uid, 14, v_stu, 'Is 3NF always lossless? Confused after the lab',
          'In today''s lab we were told decomposing to 3NF is always lossless-join, but my decomposition lost rows when I joined it back. What did I do wrong?' || m,
          v_course, now() - interval '3 hours', now() - interval '20 minutes') returning id into th;
  insert into talk.talk_reply (space_id, thread_id, author_uid, author_school, author_staff, body, created_at)
  values (v_space, th, coalesce(v_tch_uid, gen_random_uuid()), 14, v_tch,
          'The 3NF synthesis is lossless only if one of the new tables holds a key of the original table. Add a third table with that key and the join gives every row back. This video explains it well: https://www.youtube.com/watch?v=UrYLYV7WSHM' || m,
          now() - interval '1 hour') returning id into rp;
  update talk.talk_reply set embeds = jsonb_build_array(jsonb_build_object('url', 'https://www.youtube.com/watch?v=UrYLYV7WSHM', 'kind', 'video', 'title', 'Lossless join decomposition', 'site', 'YouTube')) where id = rp;
  update talk.talk_thread set accepted_reply_id = rp, reply_count = 2 where id = th;
  insert into talk.talk_reply (space_id, thread_id, author_uid, author_school, author_student, body, created_at)
  values (v_space, th, gen_random_uuid(), 14, k2, 'Same thing happened to me. My group''s sheet is here.' || m, now() - interval '20 minutes') returning id into rp;
  insert into talk.talk_attachment (space_id, thread_id, reply_id, kind, name, url, by_uid)
  values (v_space, th, rp, 'drive', 'Lab 4 group answers', 'https://docs.google.com/spreadsheets/d/demo-lab-4', gen_random_uuid());
  insert into talk.talk_vote (uid, thread_id) values (gen_random_uuid(), th) on conflict do nothing;
  insert into talk.talk_watch (thread_id, uid, school_id, student_id) values (th, v_stu_uid, 14, v_stu) on conflict do nothing;
  -- a doubt still waiting for an answer (shows in the teacher's insights and the student's "without an answer")
  insert into talk.talk_thread (space_id, category_id, author_uid, author_school, author_student, title, body, room_id, created_at, last_activity_at)
  values (v_space, v_cat_acad, gen_random_uuid(), 14, k3, 'Can we use window functions in the end-sem SQL paper?',
          'The syllabus says "advanced SQL". Are ROW_NUMBER and RANK allowed in answers?' || m, v_course, now() - interval '26 hours', now() - interval '26 hours');
  insert into talk.talk_thread (space_id, category_id, author_uid, author_school, author_student, title, body, room_id, created_at, last_activity_at)
  values (v_space, v_cat_acad, v_stu_uid, 14, v_stu, 'Is there a lab on Saturday?', 'The timetable shows one but nobody mentioned it.' || m, v_course, now() - interval '9 hours', now() - interval '9 hours');
end $$;
select r.kind, r.name from talk.talk_room r join talk.talk_thread t on t.room_id = r.id where right(t.body, 1) = ${MARK} group by 1, 2;`);
console.log("TALK demo ready. Spaces with demo posts:", JSON.stringify(out));
console.log("Sign in at https://talkwestbridge.campustwin.org/login as Student, Faculty or Moderator (Head of Department).");
