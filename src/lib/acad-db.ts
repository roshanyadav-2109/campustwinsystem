// The acad area (courses, CBCS registration, timetable, attendance, lessons, homework, OBE, graduation, portfolio,
// promotion...) moved from public to the `acad` schema (0537). acad(db).from("attendance_record") reads the table where
// it now lives. The result is typed as the caller's client: the public compatibility views have the same columns, so
// the generated public types still describe the rows. Untyped call sites write .schema("acad" as never) directly.
// Embeds only work inside one schema: a query that embeds public tables (student, subject, section, staff...) stays on
// the public view, using alias:table!column for any acad table it embeds.
type HasSchema = { schema: (s: never) => unknown };
export const acad = <T extends HasSchema>(db: T): T => db.schema("acad" as never) as unknown as T;
