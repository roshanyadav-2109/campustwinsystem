/* eslint-disable @typescript-eslint/no-explicit-any */
// The acad area (courses, CBCS registration, timetable, attendance, lessons, homework, OBE, graduation, portfolio,
// promotion...) moved from public to the `acad` schema (0537). acad(db).from("attendance_record") reads the table where
// it now lives. The result is typed as the caller's client: the public compatibility views have the same columns, so
// the generated public types still describe the rows. Untyped call sites write .schema("acad" as never) directly.
type HasSchema = { schema: (s: never) => unknown };
export const acad = <T extends HasSchema>(db: T): T => db.schema("acad" as never) as unknown as T;

// Embeds only work inside one schema, so an acad read cannot embed public tables (student, subject, section, staff,
// programme...). attach() fills such an embed afterwards: ONE extra read of the public `table` for the distinct ids
// found in rows[key], set on each row as rows[as] (null when missing or hidden by row security, as the embed gave).
// `cols` is the embed's column list without id; nested public embeds ("name, class:class_id(name)") still work.
// Each row gets its own copy, so callers may change it. Ids go in chunks so the URL stays short.
export async function attach(db: unknown, rows: readonly object[], key: string, as: string, table: string, cols: string): Promise<void> {
  const ids = [...new Set(rows.map((r) => (r as Record<string, unknown>)[key]).filter((v) => v != null))] as (number | string)[];
  const byId = new Map<unknown, Record<string, unknown>>();
  const client = db as { from(t: string): any };
  const parts: (number | string)[][] = [];
  for (let i = 0; i < ids.length; i += 300) parts.push(ids.slice(i, i + 300));
  const got: { data: unknown }[] = await Promise.all(parts.map((p) => client.from(table).select(`id, ${cols}`).in("id", p)));
  for (const { data } of got) for (const x of (data ?? []) as Record<string, unknown>[]) byId.set(x.id, x);
  for (const r of rows) {
    const hit = byId.get((r as Record<string, unknown>)[key]);
    (r as Record<string, unknown>)[as] = hit ? { ...hit } : null;
  }
}
