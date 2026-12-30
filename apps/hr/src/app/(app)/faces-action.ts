"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

/** The photo and default picture of the staff named on a page, asked once for all of them. The database gives back only people this person may open. */
export type Faces = Record<string, [photo: string | null, gender: string | null]>;
export async function faces(keys: (number | string)[]): Promise<Faces> {
  const all = [...new Set(keys)].slice(0, 500), out: Faces = {};
  const ids = all.filter((x) => Number.isInteger(x)), codes = all.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 60);
  if (!ids.length && !codes.length) return out;
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("faces", { p_org: org.id, p_ids: ids, p_codes: codes });
  for (const r of (data ?? []) as { id: number; code: string; own: boolean; photo: string | null; gender: string | null }[]) out[r.id] = out[`c:${r.code}`] = [r.own ? `/employees/${r.id}/photo` : r.photo, r.gender];
  // a database without this read yet: the staff table itself (row security decides who comes back)
  if (error) for (const [col, list] of [["id", ids], ["code", codes]] as const) {
    if (!list.length) continue;
    const t = await loose(db).from("employee").select("id, code, photo_key, gender").eq("org_id", org.id).in(col, list);
    for (const r of (t.data ?? []) as { id: number; code: string; photo_key: string | null; gender: string | null }[]) out[r.id] = out[`c:${r.code}`] = [r.photo_key ? `/employees/${r.id}/photo` : null, r.gender];
  }
  return out;
}
