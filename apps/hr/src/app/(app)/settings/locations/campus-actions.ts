"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Which campus a work location is at (0891), for organisations serving two or more campuses. The database checks the campus
// is one this organisation serves; row rules decide who may change locations.
export async function setLocationCampus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isAdmin) return { error: "Only HR can change locations." };
  const id = Number(f.get("id"));
  const campus = Number(f.get("campus_id"));
  if (!Number.isSafeInteger(id) || id <= 0) return { error: "Location not found." };
  const { error } = await loose(ctx.db).from("location").update({ campus_id: Number.isSafeInteger(campus) && campus > 0 ? campus : null })
    .eq("org_id", ctx.org.id).eq("id", id);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Campus saved." };
}
