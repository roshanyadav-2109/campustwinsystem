"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

/** The photo and default picture of the students named on a page, asked once for all of them. The database gives back only people this person may open. */
export type Faces = Record<string, [photo: string | null, gender: string | null]>;
export async function faces(keys: (number | string)[]): Promise<Faces> {
  const all = [...new Set(keys)].slice(0, 500), out: Faces = {};
  const ids = all.filter((x) => Number.isInteger(x)), codes = all.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 60);
  if (!ids.length && !codes.length) return out;
  const { db, org } = await getCtx();
  const { data } = await loose(db).rpc("payer_faces", { p_org: org.id, p_ids: ids, p_codes: codes });
  for (const r of (data ?? []) as { id: number; code: string; photo: string | null; gender: string | null }[]) out[r.id] = out[`c:${r.code}`] = [r.photo, r.gender];
  return out;
}
