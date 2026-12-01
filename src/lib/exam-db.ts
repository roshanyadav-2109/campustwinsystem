// The exam area (exams, marks, results, report cards, online tests...) moved from public to the `exam` schema (0536).
// exam(db).from("mark") reads the table where it now lives. The result is typed as the caller's client: the public
// compatibility views have the same columns, so the generated public types still describe the rows.
type HasSchema = { schema: (s: never) => unknown };
export const exam = <T extends HasSchema>(db: T): T => db.schema("exam" as never) as unknown as T;

// Embeds only work inside one schema, so an exam read cannot embed public tables (student, subject, section, staff...)
// or acad ones (course). Exam-to-exam embeds (session:exam_session!session_id) stay in the exam read; the others are
// filled afterwards with attachRows(db, rows, "student_id", "student", "student", "full_name"): one extra read per
// related table (pass acad(db) as db for course), null when missing, the row itself never dropped. Same helper as acad's.
export { attach as attachRows } from "./acad-db";
