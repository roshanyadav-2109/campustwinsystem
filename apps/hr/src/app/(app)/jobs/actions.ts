"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// An employee applies for an open post. Their name, email and phone come from their own employee
// record; the database function checks they are a current employee of that organisation.
export async function applyInternal(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(String(f.get("opening") ?? ""));
  if (!Number.isInteger(id) || id <= 0) return { error: "Choose a post." };
  const cover = String(f.get("cover") ?? "").trim().slice(0, 2000);
  const { error } = await loose(ctx.db).rpc("apply_internal", { p_opening: id, p_cover: cover || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/jobs");
  return { ok: "Your application has been sent to HR." };
}
