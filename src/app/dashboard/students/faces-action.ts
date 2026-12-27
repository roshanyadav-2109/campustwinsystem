"use server";
// The photo and gender of the students named on a list (owner, 26 Dec 2026), asked once for all the names on screen.
// Read under the person's own sign-in: row security decides whose photo comes back, the same as everywhere else.
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

export type Faces = Record<number, [photo: string | null, gender: string | null]>;

export async function studentFaces(ids: number[]): Promise<Faces> {
  if (!(await getSession())) return {};
  const want = [...new Set(ids.filter((x) => Number.isInteger(x) && x > 0))].slice(0, 500);
  if (!want.length) return {};
  const { data } = await (await createClient()).from("student").select("id, photo_path, gender").in("id", want);
  const out: Faces = {};
  for (const r of (data ?? []) as { id: number; photo_path: string | null; gender: string | null }[]) out[r.id] = [r.photo_path, r.gender];
  return out;
}
