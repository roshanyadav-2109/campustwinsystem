// Ops tables live in the `ops` schema (0534) and staff/student stay in public, so an ops query cannot embed
// them (`by:by_staff(full_name)`): PostgREST only follows links inside one schema. Read the ops rows with their
// id columns, then attach the people with one query per table (ids in chunks below the 1000-row reply cap).
// Row security on staff/student still applies, exactly as it did for the embed: a person you cannot see is null.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type PersonLink = { col: string; as: string; table: "staff" | "student"; cols: string };

type Db = { from: (t: never) => any };
const CHUNK = 800;
const split = (cols: string) => cols.split(",").map((c) => c.trim()).filter(Boolean);

export async function attachPeople<R extends Record<string, any>, A = Record<string, any>>(
  db: unknown, rows: R[], links: PersonLink[],
): Promise<(R & A)[]> {
  if (!rows.length || !links.length) return rows as (R & A)[];
  const tables = [...new Set(links.map((l) => l.table))];
  const found = new Map<string, Map<number, Record<string, unknown>>>();
  await Promise.all(tables.map(async (table) => {
    const mine = links.filter((l) => l.table === table);
    const cols = [...new Set(mine.flatMap((l) => split(l.cols)))];
    const ids = [...new Set(rows.flatMap((r) => mine.map((l) => r[l.col])).filter((x): x is number => typeof x === "number"))];
    const parts: number[][] = [];
    for (let i = 0; i < ids.length; i += CHUNK) parts.push(ids.slice(i, i + CHUNK));
    const replies = await Promise.all(parts.map((p) => (db as Db).from(table as never).select(["id", ...cols].join(", ")).in("id", p)));
    const byId = new Map<number, Record<string, unknown>>();
    for (const { data, error } of replies) {
      if (error) throw new Error(error.message);
      for (const p of (data ?? []) as Record<string, unknown>[]) byId.set(p.id as number, p);
    }
    found.set(table, byId);
  }));
  return rows.map((r) => {
    const out: Record<string, unknown> = { ...r };
    for (const l of links) {
      const p = r[l.col] != null ? found.get(l.table)?.get(r[l.col]) : undefined;
      out[l.as] = p ? Object.fromEntries(split(l.cols).map((c) => [c, p[c] ?? null])) : null;
    }
    return out as R & A;
  });
}

export const staffLink = (col: string, as: string, cols = "full_name"): PersonLink => ({ col, as, table: "staff", cols });
export const studentLink = (col: string, as: string, cols = "full_name"): PersonLink => ({ col, as, table: "student", cols });

/** Await an ops query (list or maybeSingle) and attach the people to its rows; errors pass through untouched. */
export async function withPeople<T = any>(db: unknown, query: PromiseLike<{ data: any; error: any }>, links: PersonLink[]): Promise<{ data: T; error: any }> {
  const r = await query;
  if (r.error || r.data == null) return r as { data: T; error: any };
  const many = Array.isArray(r.data);
  const out = await attachPeople(db, many ? r.data : [r.data], links);
  return { ...r, data: (many ? out : out[0]) as T };
}
