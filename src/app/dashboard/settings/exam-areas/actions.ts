"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type R = { ok: true; message: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const PATH = "/dashboard/settings/exam-areas";

export async function saveZone(id: number | null, name: string, lat: number, lng: number, radius: number): Promise<R> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, error: "Give the centre: use your location here, or paste it from a map (like 28.6139, 77.2090)." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_geo_zone" as never, { p_id: id, p_name: name, p_lat: lat, p_lng: lng, p_radius: Math.round(radius) } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the area.") };
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}
export async function removeZone(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_geo_zone" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove it.") };
  revalidatePath(PATH);
  return { ok: true, message: "Removed. Tests that chose it now use the other areas." };
}
