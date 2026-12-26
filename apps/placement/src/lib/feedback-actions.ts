"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

// The company's recruiter or the placement cell; the database decides (1104).
export async function saveDriveFeedback(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const drive = Number(f.get("drive"));
  const { error } = await loose(db).rpc("drive_feedback_save", { p_org: org.id, p_drive: drive, p_rating: Number(f.get("rating")) || null, p_strengths: str(f, "strengths"), p_gaps: str(f, "gaps") });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/r/drives/${drive}`);
  revalidatePath(`/office/drives/${drive}`);
  return { ok: "Feedback saved." };
}
