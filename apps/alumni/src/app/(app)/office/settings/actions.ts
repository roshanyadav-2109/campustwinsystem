"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Name and colour shown to everyone in the institution's alumni network. Row security (alum.settings_write) decides who may.
export async function saveBranding(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isOfficeAdmin) return { error: "Only the account owner or an office admin can change this." };
  const name = String(f.get("brand_name") ?? "").trim();
  const colour = String(f.get("colour") ?? "").trim();
  if (!name || name.length > 120) return { error: "Enter the name to show (up to 120 letters)." };
  if (!/^#[0-9a-fA-F]{6}$/.test(colour)) return { error: "Choose a colour." };
  const { error } = await loose(ctx.db).from("settings").update({ brand_name: name, colour }).eq("org_id", ctx.org.id);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
