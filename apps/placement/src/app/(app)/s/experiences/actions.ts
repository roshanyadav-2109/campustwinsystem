"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

// The database decides who may write what (1100).
export async function saveExperience(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const result = str(f, "selected");
  const { error } = await loose(db).rpc("experience_save", {
    p_org: org.id, p_company: Number(f.get("company")) || null, p_role: str(f, "role"), p_rounds: str(f, "rounds"), p_questions: str(f, "questions"),
    p_tips: str(f, "tips"), p_difficulty: Number(f.get("difficulty")) || null, p_selected: result === "" ? null : result === "yes", p_show_name: f.get("show_name") === "on",
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s", "layout");
  return { ok: "Sent to the placement office. It is published after they check it." };
}

export async function removeExperience(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("experience_remove", { p_org: org.id, p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s", "layout");
  return { ok: "Removed." };
}
