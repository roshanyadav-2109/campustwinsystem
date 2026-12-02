"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

export type Found = { id: number; full_name: string; batch_year: number | null; programme: string | null };

// Type-ahead for office screens: verified alumni by name or alumnus number. Runs with the signed-in person's session,
// so row security decides who may be found; the alumni office sees its own records only.
export async function findAlumni(q: string): Promise<Found[]> {
  const { db, org, isOffice } = await getCtx();
  if (!isOffice) return [];
  const t = String(q ?? "").replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  if (t.length < 2 && !/^\d+$/.test(t)) return [];
  let s = loose(db).from("member").select("id, full_name, batch_year, programme").eq("org_id", org.id).eq("status", "verified").is("merged_into", null);
  s = /^\d+$/.test(t) ? s.eq("id", Number(t)) : s.ilike("full_name", `%${t}%`);
  const { data } = await s.order("full_name").limit(8);
  return (data ?? []) as Found[];
}
