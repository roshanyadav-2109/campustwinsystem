// Demo only (Westbridge North, school 14): a published end-semester timetable with three papers, and one demo student (Student login)
// short of attendance in ONE course (Data Structures), so the hall ticket prints with that paper marked Debarred.
// Run: set -a; . ./.env.tokens.local; set +a; node scripts/demo-hall-ticket-debar.mjs   (add --remove to take it away again)
import { q } from "./schema-split/db.mjs";
const NAME = "Demo End-Semester Hall Tickets";
const SCHOOL = 14, STUDENT = 3736, SECTION = 151, CLASS = 71, YEAR = 12;
const SUBJECTS = [[91, "2026-12-10"], [92, "2026-12-12"], [90, "2026-12-14"]]; // Data Structures (short), Discrete Mathematics, Programming in C

if (process.argv.includes("--remove")) {
  await q(`delete from exam.exam_session where school_id = ${SCHOOL} and name = '${NAME}'`);
  await q(`delete from acad.attendance_record where student_id = ${STUDENT} and school_id = ${SCHOOL}`);
  console.log("removed");
  process.exit(0);
}
const [sem] = await q(`select id, starts_on from public.semester where school_id = ${SCHOOL} and is_current`);
const [ty] = await q(`select id from exam.assessment_type where school_id = ${SCHOOL} order by id limit 1`);
await q(`delete from exam.exam_session where school_id = ${SCHOOL} and name = '${NAME}'`);
const [s] = await q(`insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, published_at, shortage_rule, instructions)
  values (${SCHOOL}, ${YEAR}, '${NAME}', 1, ${ty.id}, 'regular', now(), 'withhold', 'Carry this hall ticket and your college ID card.') returning id`);
for (const [sub, d] of SUBJECTS)
  await q(`insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks) values (${SCHOOL}, ${s.id}, ${CLASS}, ${sub}, '${d}', '10:00', '13:00', 100)`);
// attendance: 6 lectures in Data Structures (1 present, 5 absent = 17%), 3 each in the others (all present)
await q(`delete from acad.attendance_record where student_id = ${STUDENT} and school_id = ${SCHOOL}`);
const rows = [];
for (let i = 0; i < 6; i++) rows.push([91, i === 0 ? "present" : "absent", 1 + i, 5 + i]);
for (const sub of [92, 90]) for (let i = 0; i < 3; i++) rows.push([sub, "present", 1 + i, 20 + i + (sub === 92 ? 0 : 3)]);
for (const [sub, st, per, day] of rows)
  await q(`insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status)
    values (${SCHOOL}, ${STUDENT}, ${SECTION}, ${YEAR}, date '2026-10-01' + ${day}, ${per}, ${sub}, '${st}')
    on conflict (student_id, on_date, period) do update set status = excluded.status, subject_id = excluded.subject_id`);
console.log("exam", s.id, "created; semester", sem.id);
