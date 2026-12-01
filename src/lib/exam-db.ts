// The exam area (exams, marks, results, report cards, online tests...) moved from public to the `exam` schema (0536).
// exam(db).from("mark") reads the table where it now lives. The result is typed as the caller's client: the public
// compatibility views have the same columns, so the generated public types still describe the rows.
// Embeds only work inside one schema: a query that embeds public tables (student, subject, section, staff...) stays on
// the public view, using alias:table!column for any exam table it embeds.
type HasSchema = { schema: (s: never) => unknown };
export const exam = <T extends HasSchema>(db: T): T => db.schema("exam" as never) as unknown as T;
